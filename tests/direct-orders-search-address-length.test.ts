import { strict as assert } from "node:assert";

import { createAccessContext, type PhoenixRole } from "../src/lib/auth/permissions.ts";
import { listDirectOrderOperationalPage } from "../src/lib/direct-orders/service.ts";
import { filterRows, withPostgrestStandIn, type Row, type RpcAnswer, type StandIn } from "./support/postgrest-stand-in.ts";

// 28 Dec 2026: the letter "h" in the Orders search matched 208 pharmacies, their ids went into the request address
// (16,150 characters) and the page did not open. "p" matched all 437 and was refused outright. The search now goes in
// the request body and the database matches the pharmacies. Pinned here: no request grows with the number of matches,
// a broad search answers, and the order, the count, the filters and the viewer's scope still hold.

const SEARCH = "phx_search_direct_order_requests";
const SHOPS = 450;
const id = (kind: number, n: number) => `${String(kind).repeat(8)}-0000-4000-8000-${String(n).padStart(12, "0")}`;
const day = (n: number) => new Date(Date.UTC(2026, 0, 1) + n * 3_600_000).toISOString();

const shops: Row[] = Array.from({ length: SHOPS }, (_, n) => ({ id: id(1, n), pharmacy_name: `Shop h ${n}`, phoenix_pharmacy_code: `DOP-${n}`, active: true }));
// One order a shop, saved oldest first so the newest-first order is the query's doing. Every third is a colleague's.
const orders: Row[] = shops.map((shop, n) => ({
  id: id(2, n), requester_hr_id: n % 3 === 0 ? "T-0009" : "T-0002", requester_role: "District Manager", status: n % 2 === 0 ? "approved" : "returned", sales_month: n % 2 === 0 ? "2026-01" : null,
  line: "Pedia", product_code: "IV001", product_name: "Ivyronc", family_code: "IV", deal_type: "bonus", qty: 10, bonus: 1, sales_value: 100, pharmacy_id: shop.id, created_at: day(n),
}));

/** The database's half, as the migration writes it. */
function matching(args: Record<string, unknown>): Row[] {
  const typed = typeof args.p_pattern === "string" ? args.p_pattern.replaceAll("%", "").toLowerCase() : null;
  const has = (value: unknown) => typed !== null && String(value ?? "").toLowerCase().includes(typed);
  const people = (args.p_requester_hr_ids ?? []) as string[];
  const shopIds = new Set(shops.filter((shop) => has(shop.pharmacy_name) || has(shop.phoenix_pharmacy_code)).map((shop) => shop.id));
  return orders.filter((row) => has(row.product_name) || has(row.product_code) || row.id === args.p_order_id || people.includes(String(row.requester_hr_id)) || shopIds.has(row.pharmacy_id));
}

const database = (): StandIn => ({
  rpc: { [SEARCH]: (args) => ({ body: matching(args), status: 200 }) satisfies RpcAnswer },
  tables: {
    direct_order_pharmacies: shops,
    direct_order_requests: orders,
    employees: [
      { hr_id: "T-0002", full_name: "Manager Two", is_active: true, employment_status: "Active", base_role: "District Manager" },
      { hr_id: "T-0009", full_name: "Colleague Nine", is_active: true, employment_status: "Active", base_role: "District Manager" },
    ],
  },
});
const as = (hrId: string, role: PhoenixRole) => createAccessContext({ hrId, loginId: hrId, role, source: "session" });

/**
 * PostgREST filters, orders, counts and cuts a function's rows by the same address it uses for a table; the shared
 * stand-in returns them whole. This answers the search the way PostgREST does and notes the length of every address.
 */
async function asPostgrest<T>(run: () => Promise<T>): Promise<{ value: T; longest: number }> {
  const inner = globalThis.fetch;
  let longest = 0;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    longest = Math.max(longest, url.href.length);
    const answer = await inner(input, init);
    if (!url.pathname.endsWith(`/rpc/${SEARCH}`)) return answer;
    const rows = (await answer.json()) as Row[];
    const uncut = new URLSearchParams([...url.searchParams].filter(([key]) => key !== "limit" && key !== "offset"));
    const page = filterRows(rows, url.searchParams);
    return new Response(JSON.stringify(page), { headers: { "content-range": `0-${page.length}/${filterRows(rows, uncut).length}`, "content-type": "application/json" }, status: 200 });
  }) as typeof fetch;
  try {
    const value = await run();
    return { longest, value };
  } finally {
    globalThis.fetch = inner;
  }
}

export async function runDirectOrdersSearchAddressLengthTests() {
  await withPostgrestStandIn(database(), async (seen) => {
    const finance = as("T-0001", "Finance Manager");
    const newest = (n: number) => id(2, SHOPS - 1 - n);

    // A letter in every shop's name: 450 matches, past both the address limit and the old 400 refusal.
    const broad = await asPostgrest(() => listDirectOrderOperationalPage(finance, { filters: { q: "h", scopeFilter: "all" }, page: 2 }));
    assert.ok(broad.longest < 8_000, `no address may grow with the matches; the longest was ${broad.longest} characters`);
    assert.equal(broad.value.totalCount, SHOPS, "the count is every match, not the page");
    assert.deepEqual(broad.value.rows.map((row) => row.id), Array.from({ length: 25 }, (_, n) => newest(25 + n)), "page 2 is the 26th to the 50th newest");

    // The chip still narrows the search, in the count too.
    const returned = await asPostgrest(() => listDirectOrderOperationalPage(finance, { filters: { q: "h", scopeFilter: "all", statusGroup: "returned" } }));
    assert.equal(returned.value.totalCount, SHOPS / 2);
    assert.ok(returned.value.rows.every((row) => row.status === "returned"));

    // A viewer who sees only his own never reaches a colleague's order through a search.
    const mine = await asPostgrest(() => listDirectOrderOperationalPage(as("T-0002", "District Manager"), { filters: { q: "h", scopeFilter: "mine" } }));
    assert.equal(mine.value.totalCount, orders.filter((row) => row.requester_hr_id === "T-0002").length);
    assert.ok(mine.value.rows.every((row) => row.requesterHrId === "T-0002"), "the scope is applied to what the search answers");

    // By person, by the order's own id, and by a word nobody has.
    const person = await asPostgrest(() => listDirectOrderOperationalPage(finance, { filters: { q: "colleague", scopeFilter: "all" } }));
    assert.equal(person.value.totalCount, SHOPS / 3);
    const one = await asPostgrest(() => listDirectOrderOperationalPage(finance, { filters: { q: ` ${id(2, 7)} `, scopeFilter: "all" } }));
    assert.deepEqual(one.value.rows.map((row) => row.id), [id(2, 7)]);
    const none = await asPostgrest(() => listDirectOrderOperationalPage(finance, { filters: { q: "zzzz", scopeFilter: "all" } }));
    assert.equal(none.value.totalCount, 0);

    // An ordinary word is never sent as an order id: Postgres refuses the cast and the whole read with it.
    const sent = seen.filter((entry) => entry.rpc === SEARCH).map((entry) => entry.body as Record<string, unknown>);
    assert.ok(sent.length > 0 && sent.every((body) => body.p_order_id === null || body.p_order_id === id(2, 7)));

    // Only wildcards is not a search: the whole scoped list, straight from the table.
    const calls = seen.filter((entry) => entry.rpc === SEARCH).length;
    const wild = await asPostgrest(() => listDirectOrderOperationalPage(finance, { filters: { q: "%", scopeFilter: "all" } }));
    assert.equal(wild.value.totalCount, SHOPS);
    assert.equal(seen.filter((entry) => entry.rpc === SEARCH).length, calls);
  });
}
