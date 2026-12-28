import { strict as assert } from "node:assert";

import { createAccessContext, type PhoenixRole } from "../src/lib/auth/permissions.ts";
import { listDirectOrderOperationalPage } from "../src/lib/direct-orders/service.ts";
import { filterRows, withPostgrestStandIn, type Failure, type Row, type Seen, type StandIn } from "./support/postgrest-stand-in.ts";

// 28 Dec 2026, "Fix the old links". An Orders link kept with its page number outlives the list it was cut from: once
// fewer orders match, that page is past the end. PostgREST refuses it and the whole page was an error; when the page
// starts exactly at the end it answers no rows, and the list looked empty. Both now show the last real page.

const order = (n: number, hrId: string): Row => ({
  id: `${"2".repeat(8)}-0000-4000-8000-${String(n).padStart(12, "0")}`, requester_hr_id: hrId, requester_role: "District Manager", status: n % 2 ? "approved" : "returned", sales_month: n % 2 ? "2026-01" : null,
  line: "Pedia", product_code: "IV001", product_name: "Ivyronc", family_code: "IV", deal_type: "bonus", qty: 10, bonus: 1, sales_value: 100, pharmacy_id: "venue-1", created_at: new Date(Date.UTC(2026, 0, 1) + n * 3_600_000).toISOString(),
});
// 60 of his and 40 of a colleague's: three pages of 25 for him, exactly four for everyone.
const orders = Array.from({ length: 100 }, (_, n) => order(n, n < 60 ? "T-0002" : "T-0009"));

/** PostgREST's own refusal: a page that starts beyond the total. One that starts AT the total is an empty 200. */
function refusePastTheEnd(seen: Seen): Failure | null {
  const uncut = new URLSearchParams([...seen.params].filter(([key]) => key !== "limit" && key !== "offset"));
  const total = filterRows(orders, uncut).length;
  return Number(seen.params.get("offset") ?? 0) > total ? { body: { code: "PGRST103", details: null, hint: null, message: "Requested range not satisfiable" }, status: 416 } : null;
}

const database = (failure: (seen: Seen) => Failure | null = refusePastTheEnd): StandIn => ({
  failReads: { direct_order_requests: failure },
  tables: { direct_order_pharmacies: [{ id: "venue-1", phoenix_pharmacy_code: "DOP-1", pharmacy_name: "Test shop", active: true }], direct_order_requests: orders },
});
const as = (hrId: string, role: PhoenixRole) => createAccessContext({ hrId, loginId: hrId, role, source: "session" });

export async function runDirectOrdersPagePastTheEndTests() {
  const finance = as("T-0001", "Finance Manager");
  const manager = as("T-0002", "District Manager");
  await withPostgrestStandIn(database(), async (seen) => {
    const pageReads = () => seen.filter((entry) => entry.table === "direct_order_requests" && entry.params.has("limit")).length;

    // Refused by the database: the last page, named as the page it really is.
    const mine = await listDirectOrderOperationalPage(manager, { filters: { scopeFilter: "mine" }, page: 9 });
    assert.deepEqual([mine.page, mine.rows.length, mine.totalCount], [3, 10, 60]);
    assert.ok(mine.rows.every((row) => row.requesterHrId === "T-0002"), "the last page is read inside the same scope");

    // Starting exactly at the end: no rows and no error, which looked like an empty list.
    const exact = await listDirectOrderOperationalPage(finance, { filters: { scopeFilter: "all" }, page: 5 });
    assert.deepEqual([exact.page, exact.rows.length, exact.totalCount], [4, 25, 100]);

    // The filter that made the list shorter still holds on the page shown.
    const returned = await listDirectOrderOperationalPage(finance, { filters: { scopeFilter: "all", statusGroup: "returned" }, page: 4 });
    assert.deepEqual([returned.page, returned.totalCount], [2, 50]);
    assert.ok(returned.rows.length === 25 && returned.rows.every((row) => row.status === "returned"));

    // Nothing matches at all: an honest empty first page.
    const none = await listDirectOrderOperationalPage(finance, { filters: { scopeFilter: "all", status: "cancelled" }, page: 2 });
    assert.deepEqual([none.page, none.rows.length, none.totalCount], [1, 0, 0]);

    // A page that exists is still one read of the list.
    const before = pageReads();
    const third = await listDirectOrderOperationalPage(manager, { filters: { scopeFilter: "mine" }, page: 3 });
    assert.deepEqual([third.page, third.rows.length, pageReads() - before], [3, 10, 1]);
  });

  // Any other failure is a real fault: thrown, once, and never answered from another query.
  let asked = 0;
  await withPostgrestStandIn(
    database((seen) => (seen.params.has("limit") ? ((asked += 1), { body: { code: "42703", message: "column does not exist" }, status: 400 }) : null)),
    async () => {
      await assert.rejects(listDirectOrderOperationalPage(finance, { filters: { scopeFilter: "all" }, page: 2 }), (error: { code?: string }) => error.code === "42703");
      assert.equal(asked, 1);
    },
  );
}
