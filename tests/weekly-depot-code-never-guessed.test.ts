import assert from "node:assert/strict";

import ExcelJS from "exceljs";

import type { SalesReferenceData } from "../src/lib/sales/monthly-distributor-import.ts";
import { loadBranchRegionIndex, type WeeklyBranchRegionIndex } from "../src/lib/sales/weekly/branch-region-map.ts";
import { isShortDepotCode, normalizeCode, normalizeKey, normalizeSoft } from "../src/lib/sales/weekly/mapping-normalize.ts";
import { parseWeeklyWorkbookBuffer } from "../src/lib/sales/weekly/parser.ts";
import type { WeeklyProductAliasIndex } from "../src/lib/sales/weekly/product-aliases.ts";
import type { WeeklyParsedRow, WeeklySalesValidationResult } from "../src/lib/sales/weekly/types.ts";
import { withPostgrestStandIn, type Row } from "./support/postgrest-stand-in.ts";

// A depot the branch map has never seen BLOCKS the weekly upload, so somebody says where it belongs.
//
// Ibn Sina's "A2" (Assiut 2 Warehouse) had no row on the Sato feed and did not block. The upload fell
// back to a softened name that drops a trailing number, "A2" became "a", the same as "A3" (Cairo
// Central Warehouse), and an Upper Egypt depot was filed under Cairo from July to December 2026 with
// no warning. The fallback was written for Overseas branch NAMES that drift ("Mansoura2"). It stays
// for those, and a short depot CODE never reaches it.
//
// A name can be just as unsure: on 24 Dec 2026 Overseas "القباري" 1 and 2 were mapped to Alexandria and 3
// to Delta, and a new "القباري 4" was filed under whichever row the database answered first. So a softened name resolves
// only when every mapped branch behind it is in the same place.
//
// The index is built by the real loader over an in-memory table and read by the real parser, so both
// halves of the lookup are under test.

const PRODUCT = "SA001";

function references(): SalesReferenceData {
  return {
    distributors: ["IS", "IS-S", "IS-L", "PS"].map((code) => ({ code, name: code })),
    products: [{ productCode: PRODUCT, productName: "Saginko", line: "CNS", factoryPrice: 10 }],
    regions: [
      ["CA", "Cairo"],
      ["UE", "Upper Egypt"],
      ["D2", "Delta (2)"],
      ["AB", "Alexandria"],
      ["D1", "Delta (1)"],
    ].map(([regionCode, regionName]) => ({ areaCode: `${regionCode}1`, areaName: regionName, regionCode, regionName })),
  } as unknown as SalesReferenceData;
}

function aliases(distributorCode: string): WeeklyProductAliasIndex {
  return new Map([[distributorCode, { byCode: new Map([[normalizeCode("ITEM-1"), PRODUCT]]), byName: new Map<string, string>() }]]);
}

const REGION_NAMES: Record<string, string> = { CA: "Cairo", UE: "Upper Egypt", D2: "Delta (2)", AB: "Alexandria", D1: "Delta (1)" };

function mapRow(
  distributor: string,
  rawBranch: string,
  region: string,
  fileType: "sales" | "stock" | "any" = "any",
  place: { area?: string; excluded?: boolean } = {},
): Row {
  return {
    area_code: place.area ?? null,
    branch_column_index: null,
    branch_header_raw: null,
    distributor_code: distributor,
    excluded: place.excluded ?? false,
    normalized_branch: normalizeKey(rawBranch),
    raw_branch: rawBranch,
    region_code: region,
    region_name: REGION_NAMES[region],
    source_file_type: fileType,
  };
}

/** The index exactly as an upload builds it: the real loader, over these map rows. */
async function indexFor(distributor: string, rows: Row[]): Promise<WeeklyBranchRegionIndex> {
  let index: WeeklyBranchRegionIndex | null = null;
  await withPostgrestStandIn({ tables: { weekly_sales_branch_region_map: rows } }, async () => {
    index = await loadBranchRegionIndex(distributor);
  });
  assert.ok(index, `${distributor}: the loader answers an index`);
  return index;
}

async function workbook(sheetName: string, rows: unknown[][]): Promise<ExcelJS.Buffer> {
  const wb = new ExcelJS.Workbook();
  const sheet = wb.addWorksheet(sheetName);
  for (const row of rows) sheet.addRow(row);
  return wb.xlsx.writeBuffer();
}

type Depot = { code: string; name: string; stock: number; sales: number };

/** The Ibn Sina workbook: the outsourced feed (IS) and the two supplier exports (IS-S, IS-L) differ in layout. */
async function ibnSinaWorkbook(feed: "IS" | "IS-S" | "IS-L", depots: Depot[]): Promise<ExcelJS.Buffer> {
  if (feed === "IS") {
    return workbook("Sheet2", [
      ["", "", "Item Code", "Item name", "Branch Code", "Branch Name", "Stock", "", "Sales Quantity", "Free Unit"],
      ...depots.map((depot) => ["", "", "ITEM-1", "SAGINKO", depot.code, depot.name, depot.stock, "", depot.sales, 0]),
    ]);
  }
  const date = new Date(Date.UTC(2026, 6, 4));
  return workbook("SalesAndStockReport2_DataHub", [
    ["Weekly Sales and Stock"],
    ["Date", "", "", "Item Code", "Item name", "Branch Code", "Branch Name", "Stock", "", "Sales Quantity"],
    ...depots.map((depot) => [date, "", "", "ITEM-1", "SAGINKO", depot.code, depot.name, depot.stock, "", depot.sales]),
  ]);
}

async function parseIbnSina(feed: "IS" | "IS-S" | "IS-L", depots: Depot[], branchMapIndex: WeeklyBranchRegionIndex) {
  const parsed = await parseWeeklyWorkbookBuffer({
    buffer: await ibnSinaWorkbook(feed, depots),
    distributorCode: feed,
    distributorName: "Ibn Sina",
    fileName: `${feed}.xlsx`,
    references: references(),
    aliasIndex: aliases(feed),
    branchMapIndex,
    periodDate: feed === "IS" ? "2026-07-04" : null,
  });
  assert.equal(parsed.ok, true, `${feed}: the workbook parses`);
  if (!parsed.ok) throw new Error("unreachable");
  return parsed;
}

const CAIRO_DEPOT: Depot = { code: "A3", name: "Cairo Central Warehouse", stock: 30, sales: 8 };
const ASSIUT_DEPOT: Depot = { code: "A2", name: "Assiut 2 Warehouse", stock: 20, sales: 5 };

async function anUnmappedDepotCodeBlocks() {
  for (const feed of ["IS", "IS-S", "IS-L"] as const) {
    const index = await indexFor(feed, [mapRow(feed, "A3", "CA"), mapRow(feed, "M2", "CA"), mapRow(feed, "AS", "CA")]);
    const parsed = await parseIbnSina(feed, [CAIRO_DEPOT, ASSIUT_DEPOT], index);
    assert.equal(parsed.result.status, "blocked", `${feed}: an unmapped A2 beside a mapped A3 blocks the upload`);

    const assiut = parsed.rows.find((row) => row.branchCode === "A2");
    assert.ok(assiut, `${feed}: the A2 row is reported, not dropped`);
    assert.equal(assiut.regionCode, "", `${feed}: A2 is never filed under A3's region`);
    assert.equal(assiut.validationState, "failed", `${feed}: the A2 row fails`);
    assert.ok(
      assiut.validationIssues.some((issue) => /Assiut 2 Warehouse" is not mapped to a master region/.test(issue.message)),
      `${feed}: the message names the depot, so the owner can say where it belongs`,
    );

    const cairo = parsed.rows.find((row) => row.branchCode === "A3");
    assert.equal(cairo?.regionCode, "CA", `${feed}: the mapped A3 still resolves exactly`);
    assert.notEqual(cairo?.validationState, "failed", `${feed}: only the unmapped depot fails`);
    assert.deepEqual([...index.bySoftName.keys()], [], `${feed}: the index never offers a short depot code as a softened name`);

    const mapped = await indexFor(feed, [mapRow(feed, "A3", "CA"), mapRow(feed, "A2", "UE")]);
    const accepted = await parseIbnSina(feed, [CAIRO_DEPOT, ASSIUT_DEPOT], mapped);
    assert.equal(accepted.result.status, "validated", `${feed}: once A2 has its own row the same file goes in`);
    assert.equal(accepted.rows.find((row) => row.branchCode === "A2")?.regionCode, "UE", `${feed}: under its own region`);
  }
}

async function theParserNeverAsksForACode() {
  // An index that does offer the softened letter, as every one did until 24 Dec 2026.
  const cairo = { regionCode: "CA", regionName: "Cairo", areaCode: null, excluded: false };
  const index: WeeklyBranchRegionIndex = {
    byBranch: new Map([["any|a3", cairo]]),
    byColumnIndex: new Map(),
    bySoftName: new Map([["any|a", cairo]]),
  };
  const parsed = await parseIbnSina("IS-S", [ASSIUT_DEPOT], index);
  assert.equal(parsed.result.status, "blocked", "the parser refuses a code on its own, whatever the index holds");
}

type ParsedWeek = { rows: WeeklyParsedRow[]; result: WeeklySalesValidationResult };

/** The Overseas sales matrix with these branch columns, read against this index. */
async function parseOverseasSales(branchMapIndex: WeeklyBranchRegionIndex, headers: string[]): Promise<ParsedWeek> {
  const sales = await workbook("Data", [
    ["", "", "Mat. Code", "Mat. Desc.", ...headers, "Total Qty."],
    ["", "", "ITEM-1", "SAGINKO", ...headers.map(() => 2), headers.length * 2],
  ]);
  const stock = await workbook("Data", [
    ["", "", "Mat. Code", "Mat. Desc.", "Total val.", "Total Qty."],
    ["", "", "ITEM-1", "SAGINKO", 0, 0],
  ]);
  const parsed = await parseWeeklyWorkbookBuffer({
    salesBuffer: sales,
    stockBuffer: stock,
    distributorCode: "PS",
    distributorName: "Overseas",
    fileName: "PS.xlsx",
    references: references(),
    aliasIndex: aliases("PS"),
    branchMapIndex,
    periodDate: "2026-07-04",
  });
  assert.equal(parsed.ok, true, "PS: the workbook parses");
  if (!parsed.ok) throw new Error("unreachable");
  return parsed;
}

async function aDriftedOverseasNameStillResolves() {
  const index = await indexFor("PS", [
    mapRow("PS", "Mansoura", "D2", "sales"),
    mapRow("PS", "قنا", "UE", "sales"),
    mapRow("PS", "Retail Cairo", "CA", "sales"),
  ]);
  const outlets: [header: string, region: string][] = [
    ["Mansoura2", "D2"],
    ["قنا 2_ك", "UE"],
    ["Retail Cairo_ك", "CA"],
    ["Retail Cairo (New)", "CA"],
  ];
  const parsed = await parseOverseasSales(index, outlets.map(([header]) => header));
  for (const [header, region] of outlets) {
    const row: WeeklyParsedRow | undefined = parsed.rows.find((candidate) => candidate.branchCode === header);
    assert.equal(row?.regionCode, region, `PS: "${header}" is the branch already mapped under its plain name`);
  }
  assert.equal(parsed.result.status, "validated", "PS: a drifted name does not block the week");
}

async function aNameThatCoversTwoPlacesBlocks() {
  const conflicts: { what: string; mapped: Row[]; fresh: string }[] = [
    {
      what: "two regions",
      mapped: [
        mapRow("PS", "القباري", "AB", "sales", { area: "AB3" }),
        mapRow("PS", "القبارى 2", "AB", "sales", { area: "AB3" }),
        mapRow("PS", "القبارى 3", "D1", "sales"),
      ],
      fresh: "القباري 4",
    },
    {
      what: "two areas of one region",
      mapped: [
        mapRow("PS", "كفر الشيخ_ك", "D1", "sales", { area: "D16" }),
        mapRow("PS", "كفر الشيخ 2_ك", "D1", "sales", { area: "D17" }),
      ],
      fresh: "كفر الشيخ 3_ك",
    },
    {
      what: "an area and no area",
      mapped: [
        mapRow("PS", "الشرقية 1_ك", "D2", "sales", { area: "D24" }),
        mapRow("PS", "الشرقية 3_ك", "D2", "sales"),
      ],
      fresh: "الشرقية 4_ك",
    },
    {
      what: "one counted and one excluded",
      mapped: [mapRow("PS", "طنطا", "D2", "sales"), mapRow("PS", "طنطا 2", "D2", "sales", { excluded: true })],
      fresh: "طنطا 3",
    },
  ];
  for (const { what, mapped, fresh } of conflicts) {
    // The loader's read has no order, so the answer may not depend on which row comes first.
    for (const rows of [mapped, [...mapped].reverse()]) {
      const index: WeeklyBranchRegionIndex = await indexFor("PS", rows);
      const parsed: ParsedWeek = await parseOverseasSales(index, [...rows.map((row) => String(row.raw_branch)), fresh]);
      assert.equal(parsed.result.status, "blocked", `${what}: the new "${fresh}" blocks the upload`);
      const row: WeeklyParsedRow | undefined = parsed.rows.find((candidate) => candidate.branchCode === fresh);
      assert.ok(row, `${what}: "${fresh}" is reported, not dropped`);
      assert.equal(row.regionCode, "", `${what}: "${fresh}" is filed nowhere`);
      assert.equal(row.validationState, "failed", `${what}: "${fresh}" fails`);
      assert.ok(
        row.validationIssues.some((issue) => issue.message.startsWith(`Branch "${fresh}" is not mapped to a master region`)),
        `${what}: the message names the branch`,
      );
      for (const known of rows.filter((candidate) => !candidate.excluded)) {
        const mappedRow: WeeklyParsedRow | undefined = parsed.rows.find((candidate) => candidate.branchCode === known.raw_branch);
        assert.equal(mappedRow?.regionCode, known.region_code, `${what}: "${known.raw_branch}" still resolves by its own row`);
        assert.equal(mappedRow?.areaCode, known.area_code, `${what}: "${known.raw_branch}" keeps its area`);
        assert.notEqual(mappedRow?.validationState, "failed", `${what}: "${known.raw_branch}" does not fail`);
      }
    }
  }
}

async function aNameWhoseBranchesAgreeStillResolves() {
  const index = await indexFor("PS", [
    mapRow("PS", "القباري", "AB", "sales", { area: "AB3" }),
    mapRow("PS", "القبارى 2", "AB", "sales", { area: "AB3" }),
    mapRow("PS", "طنطا", "D2", "sales", { excluded: true }),
    mapRow("PS", "طنطا 2", "D2", "sales", { excluded: true }),
  ]);
  const parsed = await parseOverseasSales(index, ["القباري 4", "طنطا 3"]);
  assert.equal(parsed.result.status, "validated", "branches that agree do not block a new number");
  const row = parsed.rows.find((candidate) => candidate.branchCode === "القباري 4");
  assert.equal(row?.regionCode, "AB", "it takes the region they share");
  assert.equal(row?.areaCode, "AB3", "and the area they share");
  assert.equal(parsed.rows.some((candidate) => candidate.branchCode === "طنطا 3"), false, "and stays out when they are all excluded");
}

async function eachSideAnswersForItself() {
  // The sales rows disagree and the shared row matches one of them. The parser asks for the side's key,
  // then the "any" key, so a name left out of the first may not be answered by the second.
  const split = await indexFor("PS", [
    mapRow("PS", "القباري", "AB", "sales"),
    mapRow("PS", "القبارى 2", "D1", "sales"),
    mapRow("PS", "القبارى 3", "AB", "any"),
  ]);
  const blocked = await parseOverseasSales(split, ["القباري 4"]);
  assert.equal(blocked.result.status, "blocked", "a shared row does not answer for sales rows that disagree");
  assert.equal(split.bySoftName.get("stock|القباري")?.regionCode, "AB", "a stock file sees only the shared row, so it still resolves");

  const against = await indexFor("PS", [mapRow("PS", "القباري", "AB", "sales"), mapRow("PS", "القبارى 2", "D1", "any")]);
  const mixed = await parseOverseasSales(against, ["القباري 4"]);
  assert.equal(mixed.result.status, "blocked", "a sales row and a shared row that disagree block too");

  // A branch mapped for both is read the way the exact lookup reads it: the sales row wins.
  const overridden = await indexFor("PS", [
    mapRow("PS", "القباري", "AB", "sales"),
    mapRow("PS", "القبارى 2", "D1", "any"),
    mapRow("PS", "القبارى 2", "AB", "sales"),
  ]);
  const accepted = await parseOverseasSales(overridden, ["القباري 4"]);
  assert.equal(accepted.rows.find((row) => row.branchCode === "القباري 4")?.regionCode, "AB", "the row a sales file never reads is not a disagreement");
}

function codesAndNamesAreToldApart() {
  for (const code of ["A2", "a3", "A4", "M5", "T8", "AS", "AS2", "B-1", "A 2", "A2_ك", "A2 (New)", "03", "3", "0201", "ALX2"]) {
    assert.equal(isShortDepotCode(code), true, `"${code}" is a depot code`);
    assert.equal(normalizeSoft(code), "", `"${code}" has no softened form to match by`);
  }
  const names: [name: string, softened: string][] = [
    ["Mansoura2", "mansoura"],
    ["Mansoura Branch 2", "mansoura branch"],
    ["Retail Cairo  _ك", "retail cairo"],
    ["6 October Branch", "6 october branch"],
    ["Qus 2", "qus"],
    ["قنا", "قنا"],
    ["قنا 2_ك", "قنا"],
    ["طنطا2", "طنطا"],
    ["شرق", "شرق"],
  ];
  for (const [name, softened] of names) {
    assert.equal(isShortDepotCode(name), false, `"${name}" is a branch name`);
    assert.equal(normalizeSoft(name), softened, `"${name}" keeps the fallback`);
  }
  assert.equal(isShortDepotCode(""), false, "a blank cell is not a code");
  assert.equal(normalizeSoft(null), "", "and has nothing to match by");
}

export async function runWeeklyDepotCodeNeverGuessedTests() {
  await anUnmappedDepotCodeBlocks();
  await theParserNeverAsksForACode();
  await aDriftedOverseasNameStillResolves();
  await aNameThatCoversTwoPlacesBlocks();
  await aNameWhoseBranchesAgreeStillResolves();
  await eachSideAnswersForItself();
  codesAndNamesAreToldApart();
}
