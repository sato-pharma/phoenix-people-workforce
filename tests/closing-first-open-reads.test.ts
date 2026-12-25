import { strict as assert } from "node:assert";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { systemAccessContext } from "../src/lib/auth/permissions.ts";
import { buildOfficeRespread } from "../src/lib/sales/closing-office-respread.ts";
import { loadClosingEpdaUnits, loadClosingStoreSplit } from "../src/lib/sales/closing-store-split-net.ts";
import { loadMonthlyClosingDetails, readImportRowsFrom } from "../src/lib/sales/monthly-closing-details.ts";
import { stripComments } from "./support/comment-strip.ts";
import { withPostgrestStandIn, type Row, type Seen, type StandIn } from "./support/postgrest-stand-in.ts";

// 25 Dec 2026, "Fix Monthly Closing". The first open of a published closing after every release read the month's sales
// rows again: on Anti Infective and Pedia for figures only the downloads print, on CNS whole rows (names, addresses,
// invoice references) for a rule that reads areas, products and values. These run the REAL loaders on the shared stand-in.

const MONTH = "2026-11";
const ROWS = "source_of_sales_import_rows";

const sale = (id: number, line: string, distributor: string, area: string, product: string, qty: number, extra: Row = {}): Row => ({
  area_code: area, area_name: `Area ${area}`, batch_id: "b1", block_code: null, bonus_qty: 0, brick_id: null, client_address: "1 Test St",
  client_code: `C-${id}`, client_name: `Test Pharmacy ${id}`, discount: 0, distributor_code: distributor, id, invoice_date: null,
  invoice_period: MONTH, is_direct: false, official_line: line, product_code: product, product_name: product, qty, region_code: "R1",
  region_name: "Region 1", row_number: id, validation_state: "valid", value: qty * 10, ...extra,
});

const product = (code: string, price: number): Row => ({ active: true, factory_price: price, family: code, line: "x", product_code: code, product_name: code });

function database(published = true): StandIn {
  const net = (line: string, area: string, code: string, qty: number): Row => ({ area_code: area, line_code: line, net_effective_units: qty, net_qty: qty, product_code: code });
  return {
    rpc: {
      phx_monthly_store_split_net: () => [
        net("anti_infective", "A1", "SA001", 5), net("anti_infective", "A2", "SA001", -5),
        net("cns", "A1", "CN001", 7), net("cns", "A2", "CN001", -7),
      ],
      phx_sos_geography_version: () => 41,
    },
    tables: {
      au_v_line_area_map: [], au_v_line_area_map_all: [], au_v_regions: [{ region_code: "R1", region_name: "Region 1" }],
      monthly_closing_publications: published
        ? [{ id: 1, normalized_line: "anti infective", period: MONTH, unpublished_at: null }, { id: 2, normalized_line: "cns", period: MONTH, unpublished_at: null }]
        : [],
      sos_even_split_customers: [{ active: true, client_code: "C-23", official_line: "CNS" }],
      sos_even_split_roster: ["A1", "A3"].map((area) => ({ area_code: area, client_code: "C-23", official_line: "CNS", period: MONTH, weight: 1 })),
      source_of_sales_areas: ["A1", "A2", "A3"].map((area) => ({ active: true, area_code: area, area_name: `Area ${area}`, region_code: "R1" })),
      source_of_sales_blocks: [],
      // A brick outranks the area on the sheet, so a read that forgot it would weigh C-22 on the wrong area.
      source_of_sales_bricks: [{ active: true, area_code: "A3", block_code: "K1", brick_id: "B1", brick_name: "Brick 1", region_code: "R1" }],
      source_of_sales_customer_map: [],
      source_of_sales_distributors: [],
      source_of_sales_import_batches: [{ id: "b1", period: MONTH, status: "validated" }],
      [ROWS]: [
        sale(1, "Anti Infective", "PS", "A1", "SA001", 30), sale(2, "Anti Infective", "PS", "A2", "SA001", 10),
        sale(3, "Anti Infective", "EP-BK", "A1", "SA001", 8),
        sale(21, "CNS", "PS", "A1", "CN001", 60), sale(22, "CNS", "PS", "A2", "CN001", 25, { brick_id: "B1" }), sale(23, "CNS", "PS", "A2", "CN002", 40),
        sale(24, "CNS", "Office", "A1", "CN001", 90), sale(25, "CNS", "Office", "A2", "CN002", 50),
        sale(26, "CNS", "PS", "A2", "CN001", 500, { is_direct: true }),
      ],
      source_of_sales_product_price_history: [],
      source_of_sales_products: [product("SA001", 12), product("CN001", 20), product("CN002", 35)],
      source_of_sales_regions: [{ active: true, region_code: "R1", region_name: "Region 1" }],
    },
  };
}

const salesReads = (seen: Seen[]) => seen.filter((entry) => entry.kind === "read" && entry.table === ROWS);
const cells = (map: ReadonlyMap<string, unknown> | null | undefined) => [...(map ?? [])].sort(([a], [b]) => a.localeCompare(b));

/** The real database sends only the columns asked for; the stand-in sends whole rows. Here a forgotten column is missing. */
async function sendingOnlyWhatWasAsked<T>(body: () => Promise<T>): Promise<T> {
  const answer = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const response = await answer(input, init);
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    if (!url.pathname.endsWith(`/${ROWS}`) || !response.ok) return response;
    const asked = new Set((url.searchParams.get("select") ?? "").split(","));
    const rows = (await response.json()) as Row[];
    return new Response(JSON.stringify(rows.map((row) => Object.fromEntries(Object.entries(row).filter(([column]) => asked.has(column))))), {
      headers: { "content-type": "application/json" }, status: response.status,
    });
  }) as typeof fetch;
  try {
    return await body();
  } finally {
    globalThis.fetch = answer;
  }
}

async function aScreenNeverReadsForTheDownloads(): Promise<void> {
  await withPostgrestStandIn(database(), async (seen) => {
    const screen = await loadClosingStoreSplit("Anti Infective", MONTH, { epdaUnits: false });
    assert.equal(screen.net.size, 2, "the published month's own net");
    assert.deepEqual(salesReads(seen), [], "RED a published Anti Infective closing opens without reading one sales row");

    const download = await loadClosingStoreSplit("Anti Infective", MONTH);
    assert.deepEqual(cells(download.net), cells(screen.net), "the same net either way");
    assert.ok((download.epdaUnits?.size ?? 0) > 0, "and a download still gets its EPDA figures");
    assert.ok(salesReads(seen).length > 0, "read live, as they always were");
    assert.deepEqual(cells(await loadClosingEpdaUnits("Anti Infective", MONTH)), cells(download.epdaUnits), "asked for alone, they are the same figures");
  });
}

async function theOfficeShareIsTheSameFromFewerColumns(): Promise<void> {
  let whole: ReturnType<typeof cells> = [];
  await withPostgrestStandIn(database(), async () => {
    const details = await loadMonthlyClosingDetails({
      access: systemAccessContext, availableLines: ["CNS"], availablePeriods: [MONTH], includeConfidential: false, line: "CNS", period: MONTH, unpaged: true,
    });
    whole = cells(buildOfficeRespread(details.rows, MONTH, "CNS").net);
  });
  assert.ok(whole.length >= 4, "the Office units really move in this month");
  await withPostgrestStandIn(database(), async (seen) => {
    const screen = await sendingOnlyWhatWasAsked(() => loadClosingStoreSplit("CNS", MONTH, { epdaUnits: false }));
    assert.deepEqual(cells(screen.officeNet), whole, "RED to the last decimal, the Office share taken from the whole rows");
    assert.equal(screen.net.get("A1|CN001")?.qty, 7, "beside the published month's own net");
    const asked = salesReads(seen).map((entry) => entry.params.get("select") ?? "");
    assert.ok(asked.length > 0 && asked.every((columns) => !/client_name|client_address|raw_row|invoice_date/.test(columns)), "RED no name, address or invoice reference is read for it");
    assert.ok(!seen.some((entry) => entry.table === "source_of_sales_customer_map"), "and no address is looked up");
  });
}

async function anOpenMonthIsWorkedOutInFull(): Promise<void> {
  await withPostgrestStandIn(database(false), async (seen) => {
    const split = await loadClosingStoreSplit("CNS", MONTH, { epdaUnits: false });
    assert.ok(split.officeNet.size > 0 && split.net.size > 0, "an unpublished month is still worked out live");
    assert.ok(salesReads(seen).every((entry) => /client_name/.test(entry.params.get("select") ?? "")), "from whole rows: the city split knows a store by its name");
  });
}

async function aFailedReadKeepsThePublishedNet(): Promise<void> {
  await withPostgrestStandIn({ ...database(), failReads: { [ROWS]: { body: { code: "57014", message: "timed out" }, status: 500 } } }, async () => {
    const screen = await loadClosingStoreSplit("CNS", MONTH, { epdaUnits: false });
    assert.equal(screen.net.size, 2, "the announced figures still show");
    assert.equal(screen.officeNet.size, 0, "without an Office share, exactly as before");
    await assert.rejects(loadClosingEpdaUnits("Anti Infective", MONTH), "a download is told, and leaves its tab out");
  });
}

async function aCappedPageNeverLosesRows(): Promise<void> {
  const data = Array.from({ length: 2350 }, (_, n) => ({ id: n + 1, official_line: "CNS", row_number: n + 1 }));
  let after = 0;
  const query = {
    eq: () => query, ilike: () => query, limit: () => query, order: () => query, select: () => query,
    gt: (_column: string, value: number) => { after = value; return query; },
    // The database answers 1,000 rows at most, whatever was asked.
    then: (resolve: (answer: unknown) => void) => resolve({ data: data.filter((row) => row.row_number > after).slice(0, 1000), error: null }),
  };
  const client = { from: () => query } as unknown as Parameters<typeof readImportRowsFrom>[0];
  assert.equal((await readImportRowsFrom(client, ["b1"], "CNS", 5000)).length, 2350, "RED a page the database cut short is not the end of the batch");
}

function everyFileFor(folder: string): string[] {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? everyFileFor(path.join(folder, entry.name)) : /\.tsx?$/.test(entry.name) ? [path.join(folder, entry.name)] : []);
}

function whoAsksForWhat(): void {
  const code = (file: string) => stripComments(readFileSync(path.join(process.cwd(), file), "utf8"));
  const parts = code("src/lib/sales/monthly-closing-with-store-split.ts");
  assert.match(parts, /const splitOptions = \{ \.\.\.NO_EPDA_TAB, officeShare: officeGrid \};/);
  assert.equal(parts.match(/loadClosingStoreSplit\([^)]*splitOptions\)/g)?.length, 2, "both of the screen loader's reads leave the download's figures out");
  assert.match(code("src/lib/sales/closing-export-payload.ts"), /loadClosingEpdaUnits\(matrix\.line, matrix\.period\)/, "RED the premium download asks for its EPDA tab itself");
  const users = everyFileFor(path.join(process.cwd(), "src")).filter((file) => /figuresOnly: true/.test(readFileSync(file, "utf8"))).map((file) => path.basename(file));
  assert.deepEqual(users, ["closing-store-split-net.ts"], "rows without a customer name serve the Office share and nothing else");
}

export async function runClosingFirstOpenReadsTests(): Promise<void> {
  await aScreenNeverReadsForTheDownloads();
  await theOfficeShareIsTheSameFromFewerColumns();
  await anOpenMonthIsWorkedOutInFull();
  await aFailedReadKeepsThePublishedNet();
  await aCappedPageNeverLosesRows();
  whoAsksForWhat();
}
