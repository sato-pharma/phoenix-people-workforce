import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";

import { createAccessContext } from "../src/lib/auth/permissions.ts";
import { NO_REP_LABEL } from "../src/lib/sales/customer-count-build.ts";
import type { CustomerCountPayload } from "../src/lib/sales/customer-count-dashboard.ts";
import { loadAdminCustomerCount } from "../src/lib/sales/customer-count-loader.ts";
import {
  CLOSING_COUNTING_ROWS_RPC,
  CLOSING_PHARMACY_ROWS_RPC,
  COUNTING_ROW_SELECT,
  loadMonthlyClosingDetails,
  PHARMACY_ROW_SELECT,
} from "../src/lib/sales/monthly-closing-details.ts";
import { loadPortalPharmacyActions } from "../src/lib/sales/sos-pharmacy-actions-loader.ts";
import { reviewDatabase, REVIEW_LINE, REVIEW_MONTHS } from "./support/performance-review-database.ts";
import { withPostgrestStandIn, type Row, type Seen, type StandIn } from "./support/postgrest-stand-in.ts";

// 25 Dec 2026, "Fix Customer Count". The page took 8 to 16 seconds: each of five months asked for every distributor file
// apart, 95 requests for a Pedia view, 63 of them empty, and read the same lists again. A month is one request now. It
// must hand over the very rows the pages did, or throw: a short month reads as pharmacies that stopped buying.
// 31 Dec 2026, "Fix the bricks answer". The pharmacy lists (Fino's four answers, the Source of Sales page and its sheet)
// read four months the same slow way, 75 requests: they take the same rows, and the address, in one request a month.

const ROWS = "source_of_sales_import_rows";
const COLUMNS = COUNTING_ROW_SELECT.split(",");
const PHARMACY_COLUMNS = PHARMACY_ROW_SELECT.split(",");
const MONTH = REVIEW_MONTHS[3];

const row = (id: number, line: string, distributor: string, client: string, name: string, area: string, extra: Row = {}): Row => ({
  area_code: area, area_name: `Sheet ${area}`, batch_id: `b-${MONTH}`, block_code: "K9", bonus_qty: 4, brick_id: "B1", client_address: "1 Test St", client_code: client,
  client_name: name, discount: 0, distributor_code: distributor, id, invoice_date: "2026-11-05", invoice_period: MONTH, is_direct: false, official_line: line,
  product_code: line === "CNS" ? "CN001" : "PE001", product_name: "Sheet product", qty: 6, region_code: "R1", region_name: "Sheet region", row_number: id, validation_state: "valid", value: 60, ...extra,
});

function database(rpc: boolean): StandIn {
  const base = reviewDatabase();
  const tables: Record<string, Row[]> = {
    ...base.tables,
    // A1's own rep, and A2 looked after from A1's seat from October only: a month is resolved at its own end.
    au_v_line_area_map_all: [
      { area_code: "CA5", dm_seat_id: null, effective_from: "2026-07-01", effective_to: null, line_code: "pedia", operational_region_code: "OT", rep_seat_id: null },
      { area_code: "A2", dm_seat_id: null, effective_from: "2026-10-01", effective_to: null, line_code: "cns", operational_region_code: "R1", rep_seat_id: "S1" },
    ],
    au_v_org_tree: [{ area_code: "A1", is_other_pseudo_dm: false, line_code: "cns", line_name: "CNS", occupant_hr_id: "T-0002", parent_seat_id: null, seat_id: "S1", seat_tier: "REP" }],
    employees: [{ base_role: "Medical Rep", employment_status: "Active", full_name: "Rep One", hr_id: "T-0002", is_active: true, job_title: "Medical Representative", line_name: "CNS", manager_hr_id: null }],
    source_of_sales_areas: ["A1", "A2", "CA1", "CA2", "CA5"].map((area) => ({ active: true, area_code: area, area_name: `Area ${area}`, region_code: "R1" })),
    source_of_sales_bricks: [{ active: true, area_code: "A2", block_code: "K1", brick_id: "B1", brick_name: "Brick 1", region_code: "R1" }],
    // The fixture's own sales carry no address: the customer master gives C-31's.
    source_of_sales_customer_map: [{ active: true, address: "9 Map St", customer_code: "C-31", distributor_code: "PS" }],
    [ROWS]: [
      ...base.tables[ROWS],
      // Out of id order, padded and in capitals: the id decides the order and the caller decides the line.
      row(902, " cns ", "PS", "C-1", "Pharmacy One", "A1"), row(901, "CNS", "PS", "C-1", "Pharmacy One", "A1", { product_code: "CN777" }),
      row(903, "CNS extra", "PS", "C-3", "Not this line", "A1"), row(904, "CNS", "PS", "C-4", "A direct one", "A1", { is_direct: true }),
      row(905, "Pedia", "QM", "Q-1", "مخزن أدوية تجريبي", "CA1", { brick_id: null, qty: 60 }), row(906, "Pedia", "PS", "C-6", "Pharmacy Six", "CA2", { brick_id: null }),
      row(908, "Pedia", "PS", "C-8", "Pharmacy Eight", "CA5", { brick_id: null }), row(907, "Pedia", "PS", "S-1", "مخزن تجريبي", "CA1", { brick_id: null, qty: 30 }),
    ],
  };
  const month = (columns: readonly string[]) => (args: Record<string, unknown>) => {
    const wanted = String(args.p_line_pattern).replaceAll("%", "").toLowerCase();
    return tables[ROWS].filter((entry) => (args.p_batch_ids as string[]).includes(String(entry.batch_id)) && String(entry.official_line).toLowerCase().includes(wanted))
      .sort((a, b) => Number(a.id) - Number(b.id)).map((entry) => columns.map((column) => entry[column] ?? null));
  };
  return { rpc: { ...base.rpc, phx_pharmacy_record_codes: () => ({ body: [], status: 200 }), ...(rpc ? { [CLOSING_COUNTING_ROWS_RPC]: month(COLUMNS), [CLOSING_PHARMACY_ROWS_RPC]: month(PHARMACY_COLUMNS) } : {}) }, tables };
}

const asked = (seen: Seen[], rpc = CLOSING_COUNTING_ROWS_RPC) => seen.filter((entry) => entry.rpc === rpc);
const walked = (seen: Seen[]) => seen.filter((entry) => entry.table === ROWS);
const access = (role: "CEO" | "Super Admin") => createAccessContext({ hrId: "T-0001", loginId: "T-0001", role, source: "session" });
const view = () => loadAdminCustomerCount({ access: access("Super Admin"), fresh: true, lines: [REVIEW_LINE] });

async function aMonthIsOneRequestAndTheSameCount(): Promise<void> {
  let paged: unknown;
  await withPostgrestStandIn(database(false), async (seen) => {
    paged = await view();
    assert.ok(walked(seen).length > 0, "RED a database without the function pages through the files, never answers short");
  });
  const { payload } = paged as { payload: CustomerCountPayload };
  assert.ok(payload.facts.length >= 8, "the fixture really counts pharmacies");
  const repsOf = (area: string) => payload.months.map((_, month) => [...new Set(payload.facts.filter((fact) => fact[0] === month && payload.areas[fact[3]].code === area).map((fact) => payload.reps[fact[6]]))].join());
  assert.deepEqual(repsOf("A1"), REVIEW_MONTHS.map(() => "Rep One"), "RED the rep on the seat");
  assert.deepEqual(repsOf("A2").slice(1, 3), [NO_REP_LABEL, "Rep One"], "RED each month names who looked after the area at its own end");
  await withPostgrestStandIn(database(true), async (seen) => {
    assert.deepEqual(await view(), paged, "RED every pharmacy, area, brick, product and rep the paged read gives");
    assert.deepEqual([asked(seen).length, walked(seen).length], [REVIEW_MONTHS.length, 0], "RED one request a month, and no file is paged");

    const times = (table: string) => seen.filter((entry) => entry.table === table).length;
    for (const list of ["au_v_regions", "au_v_seat_occupancy_all", "sos_even_split_customers", "source_of_sales_areas", "source_of_sales_blocks", "source_of_sales_bricks", "source_of_sales_distributors", "source_of_sales_regions"]) {
      assert.equal(times(list), 1, `RED ${list} is the same for every month: read once, not once a month`);
    }
    for (const list of ["source_of_sales_product_price_history", "au_v_line_area_map_all", "au_v_org_tree"]) assert.ok(times(list) <= 2, `RED ${list}: two readers, once each, whatever the months`);
    const at = (match: (entry: Seen) => boolean) => seen.map((entry, index) => (match(entry) ? index : -1)).filter((index) => index >= 0);
    const firstMonth = at((entry) => entry.rpc === CLOSING_COUNTING_ROWS_RPC)[0];
    assert.ok(at((entry) => entry.table === "au_v_seat_occupancy_all")[0] < firstMonth, "RED the seats start beside the months, not after the last");
    const batches = at((entry) => entry.table === "source_of_sales_import_batches" && entry.params.has("period") && (entry.params.get("select") ?? "") === "id");
    assert.deepEqual([batches.length, batches.every((index) => index < firstMonth)], [REVIEW_MONTHS.length, true], "RED the months start together");
  });
}

/** Everything but the six fields the option says it leaves out, for a reader who also gets the store split's rows. */
async function onlyTheSixNamedFieldsAreMissing(): Promise<void> {
  const LEFT_OUT = new Set(["blockCode", "bonusQty", "clientAddress", "invoiceDate", "invoiceRef", "validationState"]);
  for (const line of ["CNS", "Pedia"]) {
    const read = (countingOnly: boolean) => loadMonthlyClosingDetails({ access: access("CEO"), availableLines: [line], availablePeriods: [MONTH], countingOnly, line, period: MONTH, unpaged: true });
    const kept = (rows: object[]) => rows.map((entry) => Object.fromEntries(Object.entries(entry).filter(([field]) => !LEFT_OUT.has(field))));
    await withPostgrestStandIn(database(true), async (seen) => {
      const [whole, counting] = [await read(false), await read(true)];
      assert.equal(asked(seen).length, 1);
      assert.ok(whole.rows.length >= 3, `the ${line} fixture has rows to compare`);
      assert.deepEqual(kept(counting.rows), kept(whole.rows), `RED the ${line} rows keep every name, area and figure`);
      assert.deepEqual(counting.totals, whole.totals);
      const shares = counting.rows.filter((entry) => entry.clientCode === "S-1" || !entry.clientCode).map((entry) => entry.areaCode);
      if (line === "Pedia") assert.deepEqual([shares.includes("CA2"), shares.includes("CA5")], [true, false], "RED a store is shared over its city, and never to an area the line keeps in Others");
      assert.ok(!seen.some((entry) => entry.kind === "write"));
    });
  }
}

/** The pharmacy lists: the same rows and the address, one request a month, and the whole sheet unchanged. */
async function thePharmacyListsAskOnceAMonth(): Promise<void> {
  const LEFT_OUT = new Set(["blockCode", "bonusQty", "invoiceDate", "invoiceRef", "validationState"]);
  for (const line of ["CNS", "Pedia"]) {
    const read = (pharmacyLists: boolean) => loadMonthlyClosingDetails({ access: access("CEO"), availableLines: [line], availablePeriods: [MONTH], line, period: MONTH, pharmacyLists, unpaged: true });
    const kept = (rows: object[]) => rows.map((entry) => Object.fromEntries(Object.entries(entry).filter(([field]) => !LEFT_OUT.has(field))));
    await withPostgrestStandIn(database(true), async () => {
      const [whole, lists] = [await read(false), await read(true)];
      assert.ok(whole.rows.some((entry) => entry.clientAddress === "1 Test St"), `the ${line} fixture has an address to lose`);
      assert.deepEqual(kept(lists.rows), kept(whole.rows), `RED the ${line} rows keep every name, area, figure and ADDRESS: the lists print it`);
    });
  }

  const sheet = () => loadPortalPharmacyActions({ access: access("CEO"), forExport: true, requestedLine: REVIEW_LINE });
  let paged: Awaited<ReturnType<typeof sheet>> | null = null;
  await withPostgrestStandIn(database(false), async (seen) => {
    paged = await sheet();
    assert.ok(walked(seen).length > 0, "RED a database without the function pages through the files, never answers short");
  });
  const said = JSON.stringify(paged);
  assert.ok(said.includes("1 Test St") && said.includes("9 Map St"), "the sheet prints each pharmacy's address, its own or the customer master's");
  await withPostgrestStandIn(database(true), async (seen) => {
    assert.deepEqual(await sheet(), paged, "RED every list, count and address the paged read gives");
    assert.deepEqual([asked(seen, CLOSING_PHARMACY_ROWS_RPC).length, walked(seen).length], [REVIEW_MONTHS.length, 0], "RED one request a month, and no file is paged");
    assert.ok(seen.filter((entry) => entry.table === "source_of_sales_product_price_history").length <= 2, "RED the prices are the same list for every month");
  });
  const base = database(true);
  await withPostgrestStandIn({ ...base, rpc: { ...base.rpc, [CLOSING_PHARMACY_ROWS_RPC]: () => ({ body: { code: "57014", message: "canceling statement" }, status: 500 }) } }, async (seen) => {
    await assert.rejects(sheet(), "RED a month that could not be read is never a list of pharmacies that stopped buying");
    assert.equal(walked(seen).length, 0);
  });
}

async function aBrokenAnswerThrows(): Promise<void> {
  const base = database(true);
  for (const [why, answer] of [
    ["the database timed out", { body: { code: "57014", message: "canceling statement due to statement timeout" }, status: 500 }],
    ["the answer is not a list", { rows: [] }],
    ["a row is short of a column", [COLUMNS.slice(1).map(() => null)]],
  ] as const) {
    await withPostgrestStandIn({ ...base, rpc: { ...base.rpc, [CLOSING_COUNTING_ROWS_RPC]: () => answer } }, async (seen) => {
      await assert.rejects(view(), `RED ${why}: a month short of its rows is never shown`);
      assert.equal(walked(seen).length, 0);
    });
  }
}

function theFunctionHandsOverTheseColumns(): void {
  const sql = readFileSync(new URL("../supabase/migrations/20261225145614_phx_closing_counting_rows.sql", import.meta.url), "utf8");
  const listed = /json_build_array\(([\s\S]*?)\)/.exec(sql)?.[1].split(",").map((column) => column.trim().replace(/^r\./, ""));
  assert.deepEqual(listed, COLUMNS, "RED the function's columns are the reader's, in the reader's order");
  assert.match(sql, /order by r\.id/);

  // The lists' own function: the same body with the address last, for the server alone.
  const lists = readFileSync(new URL("../supabase/migrations/20261231113903_phx_pharmacy_lists_in_few_requests.sql", import.meta.url), "utf8");
  const bodyOf = (text: string, name: string) => text.split(`function public.${name}(`)[1].split("$$;")[0].split("as $$")[1].replace(/\s+/g, " ").trim();
  assert.equal(bodyOf(lists, CLOSING_PHARMACY_ROWS_RPC), bodyOf(sql, CLOSING_COUNTING_ROWS_RPC).replace("r.product_name )", "r.product_name, r.client_address )"));
  assert.deepEqual(PHARMACY_COLUMNS, [...COLUMNS, "client_address"], "RED the reader's columns are the function's, in its order");
  assert.match(lists, /revoke execute on function public\.phx_closing_pharmacy_rows\(uuid\[\], text\) from public, anon, authenticated;/);
  // The account links: the register is looked up by its own cleaned code, never cleaned whole on every call.
  const links = bodyOf(lists, "phx_pharmacy_record_codes");
  assert.match(links, /join public\.pharmacy_register_codes c on c\.code_key = a\.code_key/);
  assert.equal(links.split("pharmacy_register_codes").length - 1, 2, "RED the register is read by code and then by pharmacy, never whole");
}

export async function runCustomerCountOneRequestAMonthTests(): Promise<void> {
  await aMonthIsOneRequestAndTheSameCount();
  await onlyTheSixNamedFieldsAreMissing();
  await thePharmacyListsAskOnceAMonth();
  await aBrokenAnswerThrows();
  theFunctionHandsOverTheseColumns();
}
