import assert from "node:assert/strict";

import ExcelJS from "exceljs";

import type { SalesReferenceData } from "../src/lib/sales/monthly-distributor-import.ts";
import { loadBranchRegionIndex, type WeeklyBranchRegionIndex } from "../src/lib/sales/weekly/branch-region-map.ts";
import { isShortDepotCode, normalizeCode, normalizeKey, normalizeSoft } from "../src/lib/sales/weekly/mapping-normalize.ts";
import { parseWeeklyWorkbookBuffer } from "../src/lib/sales/weekly/parser.ts";
import type { WeeklyProductAliasIndex } from "../src/lib/sales/weekly/product-aliases.ts";
import type { WeeklyParsedRow } from "../src/lib/sales/weekly/types.ts";
import { withPostgrestStandIn, type Row } from "./support/postgrest-stand-in.ts";

// A depot the branch map has never seen BLOCKS the weekly upload, so somebody says where it belongs.
//
// Ibn Sina's "A2" (Assiut 2 Warehouse) had no row on the Sato feed and did not block. The upload fell
// back to a softened name that drops a trailing number, "A2" became "a", the same as "A3" (Cairo
// Central Warehouse), and an Upper Egypt depot was filed under Cairo from July to December 2026 with
// no warning. The fallback was written for Overseas branch NAMES that drift ("Mansoura2"). It stays
// for those, and a short depot CODE never reaches it.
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
    ].map(([regionCode, regionName]) => ({ areaCode: `${regionCode}1`, areaName: regionName, regionCode, regionName })),
  } as unknown as SalesReferenceData;
}

function aliases(distributorCode: string): WeeklyProductAliasIndex {
  return new Map([[distributorCode, { byCode: new Map([[normalizeCode("ITEM-1"), PRODUCT]]), byName: new Map<string, string>() }]]);
}

const REGION_NAMES: Record<string, string> = { CA: "Cairo", UE: "Upper Egypt", D2: "Delta (2)" };

function mapRow(distributor: string, rawBranch: string, region: string, fileType: "sales" | "stock" | "any" = "any"): Row {
  return {
    area_code: null,
    branch_column_index: null,
    branch_header_raw: null,
    distributor_code: distributor,
    excluded: false,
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
  const sales = await workbook("Data", [
    ["", "", "Mat. Code", "Mat. Desc.", ...outlets.map(([header]) => header), "Total Qty."],
    ["", "", "ITEM-1", "SAGINKO", ...outlets.map(() => 2), outlets.length * 2],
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
    branchMapIndex: index,
    periodDate: "2026-07-04",
  });
  assert.equal(parsed.ok, true, "PS: the workbook parses");
  if (!parsed.ok) return;
  for (const [header, region] of outlets) {
    const row: WeeklyParsedRow | undefined = parsed.rows.find((candidate) => candidate.branchCode === header);
    assert.equal(row?.regionCode, region, `PS: "${header}" is the branch already mapped under its plain name`);
  }
  assert.equal(parsed.result.status, "validated", "PS: a drifted name does not block the week");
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
  codesAndNamesAreToldApart();
}
