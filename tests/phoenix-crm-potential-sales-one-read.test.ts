import { strict as assert } from "node:assert";
import { readdirSync, readFileSync } from "node:fs";

import { companyRowsOf, loadPotentialSalesOfCustomers } from "../src/lib/phoenix-crm/server/potential-sales.ts";
import { forgetPotentialSalesBasis } from "../src/lib/phoenix-crm/server/potential-sales-basis-cache.ts";
import { CLOSING_PAIRS_PER_CALL, loadClosingCustomerProducts } from "../src/lib/sales/closing-customer-products.ts";
import { rpcCalls, withPostgrestStandIn, type StandIn } from "./support/postgrest-stand-in.ts";

// 25 Dec 2026, "Fix Potential vs sales". A fresh open took a national sales manager 16 to 20 seconds: the company's
// potentials and pharmacy links came a thousand at a time, their customers in 52 more requests, and the sales of their
// pharmacies in six requests that each went through the same months. Pinned here: one request for the company, one for
// the sales, every code of a pharmacy still reaching them, and an answer cut short never read as "nothing bought".

const COMPANY = "phoenix_crm_potential_sales_rows";
const CLOSING = "phx_closing_customer_products_for_pairs";
const TODAY = "2026-08-20";
const VENUE = "venue-1";

/** Two reps' customers share the venue; the second also has a marketing pharmacy and a Phoenix CRM one. */
const company = () => ({
  customers: [["c1", "Customer One", "SEAT-1"], ["c2", "Customer Two", "SEAT-2"]],
  potentials: [["c1", "SEAT-1", "Saginkgo", 6], ["c2", "SEAT-2", "Saginkgo", 2], ["c2", "SEAT-2", "Royafloxacin", 5]],
  links: [
    ["c1", "dop:1", "Shared shop", "direct_order", null, null, null, null, true, VENUE, "DOP-1"],
    ["c2", "dop:1", "Shared shop", "direct_order", null, null, null, null, true, VENUE, "DOP-1"],
    ["c2", "mkt:1", "Marketing shop", "marketing_pharmacy", "mp-1", null, null, null, false, null, null],
    ["c2", "crm:1", "CRM shop", "crm_pharmacy", "crm-1", "0000777", null, null, false, null, null],
  ],
  crm_links: [["crm-1", "MC", "4040"]],
  crm_codes: [["crm-1", "ibn_sina", "888"]],
  marketing: [["mp-1", "PS", "555", null]],
  venue_codes: [[VENUE, "PS", "100", null], ["venue-old", "SF", "200", null], ["venue-older", "RM", "300", null]],
  merged: [["venue-old", VENUE, "DOP-11"]],
  merged_twice: [["venue-older", "venue-old", "DOP-12"]],
});

const database = (answer: () => unknown = company): StandIn => ({
  rpc: {
    [COMPANY]: answer,
    // 8 boxes of Saginkgo on the oldest venue's code: the shared shop's, split 6 to 2.
    [CLOSING]: () => [{ area_code: "CA1", brick_id: null, code_key: "300", distributor_code: "RM", period: "2026-07", product_code: "SG001", units: 8, value: 800 }],
    phx_pharmacy_record_codes: () => ({ body: [], status: 200 }),
  },
  tables: {
    au_v_org_tree: ["SEAT-1", "SEAT-2"].map((seat_id, at) => ({ area_code: "CA1", area_name: "Nasr City", line_code: "anti_infective", line_name: "Anti Infective", occupant_hr_id: `T-000${at + 1}`, parent_seat_id: null, path: seat_id, region_code: "CA", region_name: "Cairo", seat_id, seat_tier: "REP" })),
    employees: [1, 2].map((n) => ({ employment_status: "Active", full_name: `Rep ${n}`, hr_id: `T-000${n}`, is_active: true })),
    monthly_closing_publications: [{ line: "anti_infective", period: "2026-07", unpublished_at: null }],
    phoenix_crm_places: [],
    source_of_sales_products: [{ family: "Saginkgo", product_code: "SG001" }, { family: "Royafloxacin", product_code: "RF001" }],
  },
  unknownRpc: () => ({ body: [], status: 200 }),
});
const probe = { marketingPharmacyIds: new Set<string>(), pairKeys: new Set<string>(), venueIds: new Set<string>() };
const read = (over: Partial<typeof probe> = {}, customerIds: string[] = ["c1", "c2"]) => loadPotentialSalesOfCustomers({ cairoToday: TODAY, customerIds, probe: { ...probe, ...over } });

async function theCompanyIsOneRequest() {
  forgetPotentialSalesBasis();
  await withPostgrestStandIn(database(), async (seen) => {
    const { customers } = await read();
    assert.equal(rpcCalls(seen, COMPANY).length, 1, "RED the company is one request");
    for (const table of ["phoenix_crm_customers", "phoenix_crm_customer_potentials", "phoenix_crm_customer_pharmacy_links", "phoenix_crm_pharmacy_distributor_links", "phoenix_crm_pharmacy_codes", "marketing_pharmacy_distributor_codes", "direct_order_pharmacy_distributor_codes", "direct_order_pharmacies"]) {
      assert.ok(!seen.some((entry) => entry.table === table), `RED ${table} is not read again on its own`);
    }

    // Every code of a shop still reaches the closing, the codes of venues merged into it included.
    const asked = rpcCalls(seen, CLOSING);
    assert.equal(asked.length, 1, "RED and their sales are one request");
    const pairs = (asked[0].body as { p_pairs: Array<{ client_code: string; distributor_code: string }> }).p_pairs.map((pair) => `${pair.distributor_code}:${pair.client_code}`);
    for (const pair of ["PS:100", "SF:200", "RM:300", "DIRECTREQ:dop-1", "DIRECTREQ:dop-11", "DIRECTREQ:dop-12", "PS:555", "PS:777", "MC:4040", "IS:888", "IS-S:888", "IS-L:888"]) assert.ok(pairs.includes(pair), `RED ${pair} reaches the closing (${pairs.join(" ")})`);

    const saginkgo = (id: string) => customers.find((entry) => entry.customer.customerId === id)?.customer.products.find((product) => product.family === "Saginkgo")?.months["2026-07"].boxes;
    assert.deepEqual([saginkgo("c1"), saginkgo("c2")], [6, 2], "RED the shared shop's 8 boxes are split by prescriptions");
    const one = customers.find((entry) => entry.customer.customerId === "c1")?.customer;
    assert.deepEqual([one?.customerName, one?.repName, one?.lineName, one?.pharmacies.map((pharmacy) => [pharmacy.name, pharmacy.sharedWith])], ["Customer One", "Rep 1", "Anti Infective", [["Shared shop", 1]]]);
    assert.equal(customers.find((entry) => entry.customer.customerId === "c2")?.customer.pharmacies.length, 3, "and the other two are still his");

    await read();
    assert.equal(rpcCalls(seen, COMPANY).length, 1, "a second open within five minutes reads nothing again");
    // The approval window finds an order's shop by the venue its link is filed under.
    const box = await read({ venueIds: new Set([VENUE]) }, []);
    assert.deepEqual(box.customers.map((entry) => [entry.customer.customerId, entry.onProbe]).sort(), [["c1", true], ["c2", true]], "RED the venue still finds its customers");
  });
}

async function aShortAnswerIsNeverNothingBought() {
  forgetPotentialSalesBasis();
  let answer: unknown = { body: { message: "canceling statement due to statement timeout" }, status: 500 };
  await withPostgrestStandIn(database(() => answer), async () => {
    await assert.rejects(read(), /statement timeout/, "RED a failed read fails");
    const { links: _links, ...withoutLinks } = company();
    answer = withoutLinks;
    await assert.rejects(read(), /no list of links/, "RED a missing list fails");
    answer = { ...company(), potentials: [["c1", "SEAT-1", "Saginkgo"]] };
    await assert.rejects(read(), /a row of potentials is not 4 cells/, "RED a short row fails");
    answer = company();
    assert.equal((await read()).customers.length, 2, "RED and no failure is kept: the next open reads again");
  });
  forgetPotentialSalesBasis();
}

/** The function names its columns once, in SQL, and the reader once, in TypeScript: a swap would file a code as a name. */
function theTwoOrdersAreOne() {
  const folder = new URL("../supabase/migrations/", import.meta.url);
  const sql = readdirSync(folder).filter((name) => name.endsWith(".sql")).sort()
    .map((name) => readFileSync(new URL(name, folder), "utf8")).filter((text) => text.includes(`create or replace function public.${COMPANY}(`)).at(-1) ?? "";
  const body = sql.split("$$")[1] ?? "";
  const lists = [...body.matchAll(/'(\w+)', \(\s*select coalesce\(\s*json_agg\(\s*json_build_array\(([^)]+)\)/g)].map(([, list, columns]) => [list, [columns.split(",").map((column) => column.trim().replace(/^\w+\./, ""))]] as const);
  assert.equal(lists.length, 9, "all nine lists are found in the function");
  for (const [list, rows] of Object.entries(companyRowsOf(Object.fromEntries(lists)))) {
    for (const [column, cell] of Object.entries(rows[0])) assert.equal(cell, column, `RED ${list}: the function sends ${String(cell)} where the reader takes ${column}`);
  }
  // Only what the app read before: real rows, in force, of active PM customers.
  for (const condition of ["c.list_type = 'PM' and c.status = 'active' and not c.is_test", "p.customer_id from public.phoenix_crm_customer_potentials p where not p.is_test", "not l.is_test and l.removed_at is null and l.customer_id in (select c.id from customers c)", "where not p.is_test and p.customer_id in", "where d.active and", "where k.active and"]) {
    assert.ok(body.includes(condition), `RED the function still asks: ${condition}`);
  }
}

async function manyPharmaciesAreOneRequest() {
  const pairs = Array.from({ length: CLOSING_PAIRS_PER_CALL + 1 }, (_, at) => ({ brickId: null, clientCode: String(at + 1), distributorCode: "PS" }));
  await withPostgrestStandIn(database(), async (seen) => {
    await loadClosingCustomerProducts("CNS", ["2026-07"], pairs.slice(0, 9000));
    assert.equal(rpcCalls(seen, CLOSING).length, 1, "RED a line manager's 9,000 codes are one request, not six");
    seen.length = 0;
    await loadClosingCustomerProducts("CNS", ["2026-07"], pairs);
    const asked = rpcCalls(seen, CLOSING).flatMap((call) => (call.body as { p_pairs: Array<{ client_code: string }> }).p_pairs.map((pair) => pair.client_code));
    assert.deepEqual([rpcCalls(seen, CLOSING).length, asked.length, new Set(asked).size], [2, pairs.length, pairs.length], "RED past the limit every code is asked for once");
  });
}

export async function runPhoenixCrmPotentialSalesOneReadTests() {
  theTwoOrdersAreOne();
  await theCompanyIsOneRequest();
  await aShortAnswerIsNeverNothingBought();
  await manyPharmaciesAreOneRequest();
}
