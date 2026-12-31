import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

import type { AccessContext } from "../src/lib/auth/permissions.ts";
import {
  collectionMatchesExpected,
  directOrderCollectionDbError,
  parseExpectedDirectOrderCollection,
} from "../src/lib/direct-orders/collection-rules.ts";
import { recordDirectOrderCollection } from "../src/lib/direct-orders/service.ts";
import { stripComments, stripSqlComments } from "./support/comment-strip.ts";

/**
 * Two writes that raced their own siblings (enterprise audit, November 2026).
 *
 * F-MKT-005 — recording a direct-order collection read the order with no lock, read the offset total
 * in a second query, derived remaining_amount in TypeScript and wrote it back with a plain update.
 * The marketing-offset functions lock the same order row and rewrite remaining_amount too, so the two
 * writers could overwrite each other, and a second Finance save silently won over the first. Now
 * phx_record_direct_order_collection takes the order lock, compare-and-sets the paid amount and date
 * the caller read, sums the offsets under the lock and writes everything in one UPDATE.
 *
 * F-MKT-006 — phx_decide_marketing_request_step compare-and-set only the STEP; its writes to
 * marketing_requests carried no status condition, and cancel left the request's `current` rung open.
 * A decision could write a cancelled request back to approved. Now the decision locks the request
 * and refuses unless it is still pending_approval, and cancel closes the open rungs in the same
 * transaction that flips the status.
 */

const MIGRATIONS = new URL("../supabase/migrations/", import.meta.url);
const COLLECTION_MIGRATION = "20261113161617_direct_order_collection_atomic.sql";
const DECIDE_MIGRATION = "20261113161619_marketing_decide_requires_pending_request.sql";
const PREVIOUS_DECIDE_MIGRATION = "20260829180000_marketing_finance_requirement_on_approval.sql";
const RECORDS_MIGRATION = "20261119145916_direct_order_collection_and_marketing_cancel_write_records.sql";
const DROP_EARLIER_FORMS_MIGRATION = "20261119153902_drop_superseded_collection_and_cancel_forms.sql";

const readMigration = (name: string) => readFileSync(new URL(name, MIGRATIONS), "utf8");
const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const squash = (text: string) => text.replace(/\s+/g, " ").trim();

/** The text of one exported function, from its signature to the first `}` in column 0. */
function functionBody(source: string, signature: string): string {
  const start = source.indexOf(signature);
  assert.ok(start >= 0, `${signature} must exist`);
  const end = source.indexOf("\n}\n", start);
  assert.ok(end > start, `could not find the end of ${signature}`);
  return source.slice(start, end);
}

/** One `create or replace function public.<name>(` … `$function$;` block, comments stripped. */
function sqlFunction(sql: string, name: string): string {
  const match = new RegExp(`create or replace function public\\.${name}\\(`, "i").exec(sql);
  assert.ok(match, `${name} must be defined`);
  const end = sql.indexOf("$function$;", match.index);
  assert.ok(end > match.index, `could not find the end of ${name}`);
  return sql.slice(match.index, end);
}

type Captured = { method: string; path: string; body: unknown };

/**
 * Runs `body` against the REAL admin client with a stand-in project URL and key and a global fetch
 * that answers from `respond`. Every request is recorded. Both are restored afterwards; the client
 * memo is keyed on URL and key, so nothing downstream keeps talking to the stand-in.
 */
async function withFakeSupabase(
  respond: (request: Captured) => { status: number; json: unknown },
  body: () => Promise<void>,
): Promise<Captured[]> {
  const requests: Captured[] = [];
  const realFetch = globalThis.fetch;
  const realUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const realKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  process.env.NEXT_PUBLIC_SUPABASE_URL = "http://127.0.0.1:54398";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "stand-in-key-never-sent";
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    const method = String(init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
    const parsed: unknown = typeof init?.body === "string" && init.body ? JSON.parse(init.body) : null;
    const captured = { method, path: url.pathname, body: parsed };
    requests.push(captured);
    const { status, json } = respond(captured);
    return new Response(json === undefined ? null : JSON.stringify(json), {
      status,
      headers: { "Content-Type": "application/json" },
    });
  }) as typeof fetch;
  try {
    await body();
  } finally {
    globalThis.fetch = realFetch;
    if (realUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = realUrl;
    if (realKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = realKey;
  }
  return requests;
}

const FINANCE = {
  hrId: "B-10",
  loginId: "B-10",
  role: "Super Admin",
  scope: "system",
  source: "session",
} as unknown as AccessContext;

const ORDER_ID = "6f1c2d3e-4b5a-4c6d-8e9f-0a1b2c3d4e5f";
const ORDER_ROW = {
  id: ORDER_ID,
  request_code: "DO-TEST-1",
  requester_hr_id: "PD-0001",
  requester_role: "Medical Rep",
  status: "approved",
  line: "Pedia",
  product_code: "P1",
  product_name: "Product One",
  qty: 10,
  bonus: 0,
  sales_value: 1000,
  pharmacy_id: "11111111-2222-4333-8444-555555555555",
  sales_month: "2026-10",
  paid_amount: 200,
  payment_date: "2026-11-01",
  remaining_amount: 800,
  created_at: "2026-10-01T08:00:00Z",
  updated_at: "2026-11-01T08:00:00Z",
};

const RPC_PATH = "/rest/v1/rpc/phx_record_direct_order_collection";

export async function runDirectOrdersAndMarketingAtomicTests() {
  // ── 1. The collection function: locked, compare-and-set, offsets under the lock ────────────────
  const collectionSql = stripSqlComments(readMigration(COLLECTION_MIGRATION));
  const collectionFn = sqlFunction(collectionSql, "phx_record_direct_order_collection");
  const lockAt = collectionFn.search(/from public\.direct_order_requests where id = p_order_id for update/);
  assert.ok(lockAt > 0, "THE HEADLINE: the order row is locked FOR UPDATE before anything is read or written");
  const casAt = collectionFn.indexOf("v_order.paid_amount is distinct from p_expected_paid_amount");
  assert.ok(casAt > lockAt, "compare-and-set on the paid amount the caller read, after the lock");
  assert.ok(
    collectionFn.includes("v_order.payment_date is distinct from p_expected_payment_date"),
    "compare-and-set on the payment date the caller read",
  );
  assert.ok(
    collectionFn.includes("raise exception 'direct_order_collection_conflict"),
    "a stale caller loses with its own exception code, which the service maps to a 409",
  );
  const offsetsAt = collectionFn.indexOf("from public.direct_order_marketing_offsets");
  assert.ok(offsetsAt > lockAt, "the offsets are summed UNDER the lock, so an offset recorded a moment ago is counted");
  // The same rules collection-rules.ts and offset-rules.ts apply — not a second opinion.
  for (const rule of [
    "if coalesce(v_order.status, '') <> 'approved' then",
    "if p_paid_amount <= 0 then",
    "v_value := round(coalesce(v_order.sales_value, 0)::numeric, 2);",
    "if v_value <= 0 then",
    "v_paid := round(p_paid_amount, 2);",
    "if v_paid > v_value then",
    "if v_offsets > 0 and round(v_paid + v_offsets, 2) > v_value then",
    "v_remaining := round(v_value - v_paid - v_offsets, 2);",
    "if v_offsets <= 0 then v_remaining := null;",
    "v_remaining := greatest(0, round(v_value - v_offsets, 2));",
  ]) {
    assert.ok(squash(collectionFn).includes(rule), `the function must apply the TypeScript rule: ${rule}`);
  }
  assert.ok(
    squash(collectionFn).includes(
      "set paid_amount = v_paid, payment_date = p_payment_date, remaining_amount = v_remaining, updated_at = now() where id = p_order_id",
    ),
    "the amount, the date and the remainder are written together in ONE update",
  );
  assert.ok(
    squash(collectionFn).includes("set paid_amount = null, payment_date = null, remaining_amount = v_remaining"),
    "clearing resets the amount and the date together — a date left behind reads as proof money arrived",
  );
  assert.ok(!/sales_month/.test(collectionFn), "a collection is not a sales event: the function never touches sales_month");
  const collectionSig = "phx_record_direct_order_collection(uuid, numeric, date, numeric, date)";
  assert.ok(
    collectionSql.includes(`revoke execute on function public.${collectionSig} from public, anon, authenticated;`),
    "closed to the browser roles",
  );
  assert.ok(collectionSql.includes(`grant execute on function public.${collectionSig} to service_role;`), "open to the service role");
  assert.match(collectionFn, /security definer/i);
  assert.match(collectionFn, /set search_path = public/i);

  // ── 2. The service calls it, and no longer writes the order itself ─────────────────────────────
  const service = stripComments(read("../src/lib/direct-orders/service.ts"));
  const recordBody = functionBody(service, "export async function recordDirectOrderCollection(");
  assert.ok(
    recordBody.includes('supabase.rpc("phx_record_direct_order_collection"'),
    "THE HEADLINE: recordDirectOrderCollection writes through the locked function",
  );
  assert.ok(
    !squash(recordBody).replace(/\s/g, "").includes('.from("direct_order_requests").update('),
    "and never with its own unlocked update of the order",
  );
  assert.ok(!recordBody.includes(".update("), "no direct update of any table inside recordDirectOrderCollection");
  assert.ok(
    recordBody.includes("p_expected_paid_amount: expected.paidAmount") &&
      recordBody.includes("p_expected_payment_date: expected.paymentDate"),
    "the function is compared against the EXPECTED collection",
  );
  assert.ok(
    recordBody.indexOf("deriveDirectOrderCollection(") < recordBody.indexOf('supabase.rpc("phx_record_direct_order_collection"'),
    "the TypeScript rules (the Cairo future-date check included) still run first",
  );
  assert.ok(recordBody.includes("directOrderCollectionDbError(rpcError)"), "the function's refusals are turned into words");

  // ── 3. The words ───────────────────────────────────────────────────────────────────────────────
  const conflict = directOrderCollectionDbError({ message: "direct_order_collection_conflict: the collection on order x changed" });
  assert.equal(conflict?.kind, "conflict", "a compare-and-set loss is a conflict, never a validation error");
  assert.equal(
    conflict?.message,
    "Conflict: this order's collection was changed by someone else a moment ago; refresh and try again.",
  );
  assert.equal(directOrderCollectionDbError(new Error("direct_order_collection_not_approved"))?.kind, "validation");
  assert.equal(
    directOrderCollectionDbError(new Error("direct_order_collection_exceeds_net_value"))?.code,
    "direct_order_collection_exceeds_net_value",
    "the net-of-offsets refusal is not mistaken for the plain over-value one",
  );
  assert.equal(directOrderCollectionDbError(new Error("direct_order_collection_exceeds_value"))?.code, "direct_order_collection_exceeds_value");
  assert.equal(directOrderCollectionDbError({ message: "connection reset" }), null, "an error that is not ours is left alone");

  // ── 3b. What the screen showed travels with the save ───────────────────────────────────────────
  // A compare-and-set against a value the server read in the same request only closes a gap of
  // milliseconds: two Finance saves minutes apart each read the other's result and both "won". Only
  // the figures on the screen the person was looking at can tell that the order moved under them.
  assert.deepEqual(
    parseExpectedDirectOrderCollection({ paidAmount: 5 }),
    { ok: true, expected: null },
    "an older open tab sends no expectation: the service falls back to its own read",
  );
  assert.deepEqual(
    parseExpectedDirectOrderCollection({ expectedPaidAmount: 200, expectedPaymentDate: "2026-11-01" }),
    { ok: true, expected: { paidAmount: 200, paymentDate: "2026-11-01" } },
  );
  assert.deepEqual(
    parseExpectedDirectOrderCollection({ expectedPaidAmount: null, expectedPaymentDate: null }),
    { ok: true, expected: { paidAmount: null, paymentDate: null } },
    "\"nothing collected yet\" is a real expectation, not an absent one",
  );
  for (const bad of [
    { expectedPaidAmount: 200 },
    { expectedPaymentDate: "2026-11-01" },
    { expectedPaidAmount: "200", expectedPaymentDate: "2026-11-01" },
    { expectedPaidAmount: -1, expectedPaymentDate: "2026-11-01" },
    { expectedPaidAmount: 200, expectedPaymentDate: "01/11/2026" },
  ]) {
    assert.equal(parseExpectedDirectOrderCollection(bad).ok, false, `refused, never guessed at: ${JSON.stringify(bad)}`);
  }
  assert.equal(
    collectionMatchesExpected({ paidAmount: 200, paymentDate: "2026-11-01" }, { paidAmount: 200.001, paymentDate: "2026-11-01" }),
    true,
    "money is compared to the piastre",
  );
  assert.equal(
    collectionMatchesExpected({ paidAmount: 300, paymentDate: "2026-11-05" }, { paidAmount: 200, paymentDate: "2026-11-01" }),
    false,
  );
  assert.equal(
    collectionMatchesExpected({ paidAmount: null, paymentDate: null }, { paidAmount: 0, paymentDate: null }),
    false,
    "nothing recorded is not zero recorded",
  );

  const route = stripComments(read("../app/api/direct-orders/[id]/collection/route.ts"));
  assert.ok(route.includes("parseExpectedDirectOrderCollection(body)"), "the route reads the screen's expectation");
  assert.ok(route.includes("throw validationError(expected.message)"), "and refuses a malformed one");
  assert.ok(route.includes("expected: expected.expected,"), "and hands it to the service unchanged");
  const control = stripComments(read("../src/components/direct-orders/direct-order-collection-control.tsx"));
  assert.ok(
    control.includes("JSON.stringify({ ...next, expectedPaidAmount: paidAmount, expectedPaymentDate: paymentDate })"),
    "the screen sends the collection it LOADED with every save",
  );

  // ── 4. Through the real client: a lost compare-and-set writes nothing else ─────────────────────
  let thrown: unknown = null;
  const lost = await withFakeSupabase(
    (request) => {
      if (request.path === RPC_PATH) {
        return {
          status: 400,
          json: {
            code: "P0001",
            details: null,
            hint: null,
            message: `direct_order_collection_conflict: the collection on order ${ORDER_ID} changed since it was read`,
          },
        };
      }
      if (request.method === "GET" && request.path.endsWith("/direct_order_requests")) return { status: 200, json: [ORDER_ROW] };
      if (request.method === "GET") return { status: 200, json: [] };
      return { status: 201, json: undefined };
    },
    async () => {
      try {
        await recordDirectOrderCollection(FINANCE, { requestId: ORDER_ID, paidAmount: 500, paymentDate: "2026-11-02" });
      } catch (error) {
        thrown = error;
      }
    },
  );
  assert.ok(thrown, "a lost compare-and-set must throw, never report success");
  assert.equal((thrown as { status?: number }).status, 409, "and it is a 409 conflict");
  assert.ok(String((thrown as Error).message).startsWith("Conflict: this order's collection was changed"), "in words");
  assert.equal(lost.filter((r) => r.path === RPC_PATH).length, 1, "the locked function was asked exactly once");
  assert.deepEqual(
    lost.filter((r) => r.method !== "GET" && r.path !== RPC_PATH),
    [],
    "NO audit row, NO direct_order_events row and no other write follows a lost compare-and-set",
  );
  const lostRpc = lost.find((r) => r.path === RPC_PATH)?.body as Record<string, unknown>;
  assert.deepEqual(
    lostRpc,
    {
      p_audit: { actor_login_id: "B-10", summary: "Direct order collection of 500 EGP recorded by B-10." },
      p_event: {
        actor_hr_id: "B-10",
        event_type: "collection_recorded",
        message: "Collected 500 EGP on 02 Nov 2026 — paid in full.",
        message_outstanding: "Collected 500 EGP on 02 Nov 2026; {remaining} EGP still outstanding.",
      },
      p_expected_paid_amount: 200,
      p_expected_payment_date: "2026-11-01",
      p_order_id: ORDER_ID,
      p_paid_amount: 500,
      p_payment_date: "2026-11-02",
    },
    "an older tab (no expectation sent): the function is compared against the server's own read, and the collection's records travel with the one call",
  );

  // ── 4b. A save from a screen opened before someone else's save: 409, and nothing is written ────
  // Finance opened the order at 200 / 1 November. Meanwhile a colleague recorded 300 / 5 November.
  // Finance now saves 500 from the old screen: it must lose, not replace the 300 with 500.
  // The stand-in function behaves as the real one does: it refuses when the stored collection is not
  // the one it is told to expect, and writes otherwise.
  let staleThrown: unknown = null;
  const stale = await withFakeSupabase(
    (request) => {
      if (request.path === RPC_PATH) {
        const args = request.body as Record<string, unknown>;
        if (args.p_expected_paid_amount !== 300 || args.p_expected_payment_date !== "2026-11-05") {
          return {
            status: 400,
            json: { code: "P0001", details: null, hint: null, message: "direct_order_collection_conflict: stale" },
          };
        }
        return {
          status: 200,
          json: {
            paidAmount: 500,
            paymentDate: "2026-11-06",
            previousPaidAmount: 300,
            previousPaymentDate: "2026-11-05",
            remainingAmount: 500,
          },
        };
      }
      if (request.method === "GET" && request.path.endsWith("/direct_order_requests")) {
        return { status: 200, json: [{ ...ORDER_ROW, paid_amount: 300, payment_date: "2026-11-05", remaining_amount: 700 }] };
      }
      if (request.method === "GET") return { status: 200, json: [] };
      return { status: 201, json: undefined };
    },
    async () => {
      try {
        await recordDirectOrderCollection(FINANCE, {
          expected: { paidAmount: 200, paymentDate: "2026-11-01" },
          paidAmount: 500,
          paymentDate: "2026-11-06",
          requestId: ORDER_ID,
        });
      } catch (error) {
        staleThrown = error;
      }
    },
  );
  assert.ok(staleThrown, "THE STALE SCREEN: a save from a page that showed 200 must not replace the 300 recorded since");
  assert.equal((staleThrown as { status?: number }).status, 409, "it is the 409 conflict");
  assert.equal(
    (staleThrown as Error).message,
    "Conflict: this order's collection was changed by someone else a moment ago; refresh and try again.",
  );
  assert.deepEqual(
    stale.filter((r) => r.method !== "GET" && r.path !== RPC_PATH),
    [],
    "nothing is written: no audit row, no event",
  );
  const staleRpc = stale.find((r) => r.path === RPC_PATH)?.body as Record<string, unknown> | undefined;
  assert.ok(
    staleRpc === undefined || staleRpc.p_expected_paid_amount === 200,
    "if the function is asked at all, it is asked to expect what the screen showed",
  );
  assert.ok(
    squash(recordBody).includes(
      "const expected: ExpectedDirectOrderCollection = input.expected ?? { paidAmount: before.paidAmount, paymentDate: before.paymentDate, };",
    ),
    "the expectation is what the screen showed when it sent one, and the server's own read only when it did not",
  );

  // A fresh screen's figures are the values the locked function is compared against.
  const fresh = await withFakeSupabase(
    (request) => {
      if (request.path === RPC_PATH) {
        return {
          status: 400,
          json: { code: "P0001", details: null, hint: null, message: "direct_order_collection_conflict: changed under the lock" },
        };
      }
      if (request.method === "GET" && request.path.endsWith("/direct_order_requests")) return { status: 200, json: [ORDER_ROW] };
      if (request.method === "GET") return { status: 200, json: [] };
      return { status: 201, json: undefined };
    },
    async () => {
      await assert.rejects(
        recordDirectOrderCollection(FINANCE, {
          expected: { paidAmount: 200, paymentDate: "2026-11-01" },
          paidAmount: 500,
          paymentDate: "2026-11-02",
          requestId: ORDER_ID,
        }),
        (error: unknown) => (error as { status?: number }).status === 409,
      );
    },
  );
  const freshRpc = fresh.find((r) => r.path === RPC_PATH)?.body as Record<string, unknown>;
  assert.equal(freshRpc.p_expected_paid_amount, 200, "the screen's paid amount is passed through as the expected value");
  assert.equal(freshRpc.p_expected_payment_date, "2026-11-01", "and its payment date");
  assert.deepEqual(
    fresh.filter((r) => r.method !== "GET" && r.path !== RPC_PATH),
    [],
    "a loss under the lock writes nothing else",
  );

  // ── 4c. "Add a payment" (19 Nov 2026): the total is the screen's total plus this payment ────────
  // Finance saw 200 collected on 1 November and adds a 300 instalment received on 2 November. The function is
  // asked to write 500 — compared against the 200 the screen showed — and the order's records name the payment
  // and the new total. A stale page therefore loses the compare-and-set; it never adds 300 to a total that moved.
  const added = await withFakeSupabase(
    (request) => {
      if (request.path === RPC_PATH) {
        return {
          status: 200,
          json: { paidAmount: 500, paymentDate: "2026-11-02", previousPaidAmount: 200, previousPaymentDate: "2026-11-01", remainingAmount: 500 },
        };
      }
      if (request.method === "GET" && request.path.endsWith("/direct_order_requests")) return { status: 200, json: [ORDER_ROW] };
      if (request.method === "GET") return { status: 200, json: [] };
      return { status: 201, json: undefined };
    },
    async () => {
      const after = await recordDirectOrderCollection(FINANCE, {
        addAmount: 300,
        expected: { paidAmount: 200, paymentDate: "2026-11-01" },
        paidAmount: null,
        paymentDate: "2026-11-02",
        requestId: ORDER_ID,
      });
      assert.equal(after.paidAmount, 500, "the caller gets the new total");
    },
  );
  const addedRpc = added.find((r) => r.path === RPC_PATH)?.body as Record<string, unknown>;
  assert.equal(addedRpc.p_paid_amount, 500, "THE HEADLINE: an added payment of 300 on 200 already collected writes the total 500");
  assert.equal(addedRpc.p_expected_paid_amount, 200, "compared against the total the screen showed");
  assert.equal(
    (addedRpc.p_event as Record<string, unknown>).message_outstanding,
    "Payment of 300 EGP received on 02 Nov 2026; 500 EGP collected in total, {remaining} EGP still outstanding.",
    "the order's timeline names the payment and the new total",
  );
  // A payment above what is still owed is refused before the call, in words, and nothing is asked of the database.
  const tooMuch = await withFakeSupabase(
    (request) => {
      if (request.method === "GET" && request.path.endsWith("/direct_order_requests")) return { status: 200, json: [ORDER_ROW] };
      if (request.method === "GET") return { status: 200, json: [] };
      return { status: 201, json: undefined };
    },
    async () => {
      await assert.rejects(
        recordDirectOrderCollection(FINANCE, {
          addAmount: 900,
          expected: { paidAmount: 200, paymentDate: "2026-11-01" },
          paidAmount: null,
          paymentDate: "2026-11-02",
          requestId: ORDER_ID,
        }),
        /more than the 800\.00 EGP still outstanding/,
      );
      // Sending a payment AND a corrected total is refused: the two meanings never share one save.
      await assert.rejects(
        recordDirectOrderCollection(FINANCE, {
          addAmount: 100,
          paidAmount: 500,
          paymentDate: "2026-11-02",
          requestId: ORDER_ID,
        }),
        /either the payment to add or the corrected total, not both/,
      );
    },
  );
  assert.equal(tooMuch.filter((r) => r.path === RPC_PATH).length, 0, "a refused payment never reaches the database");
  const addRoute = stripComments(read("../app/api/direct-orders/[id]/collection/route.ts"));
  assert.ok(addRoute.includes("addAmount: body.addAmount ?? null,"), "the route hands the payment to the service");
  const addControl = stripComments(read("../src/components/direct-orders/direct-order-collection-control.tsx"));
  assert.ok(
    addControl.includes("save({ addAmount: Number(payment), paymentDate: paymentOn })"),
    "the screen's Add a payment sends the payment alone, never a total it added up itself",
  );

  // ── 5. And a win records what the FUNCTION wrote, not what TypeScript guessed ──────────────────
  // TypeScript read no offsets; by the time the lock was taken, a 100 EGP settlement had landed.
  // The remainder the function computed under the lock (400) is the one recorded everywhere.
  const won = await withFakeSupabase(
    (request) => {
      if (request.path === RPC_PATH) {
        return {
          status: 200,
          json: {
            paidAmount: 500,
            paymentDate: "2026-11-02",
            previousPaidAmount: 200,
            previousPaymentDate: "2026-11-01",
            previousRemainingAmount: 800,
            remainingAmount: 400,
          },
        };
      }
      if (request.method === "GET" && request.path.endsWith("/direct_order_requests")) {
        return { status: 200, json: [ORDER_ROW] };
      }
      if (request.method === "GET") return { status: 200, json: [] };
      return { status: 201, json: undefined };
    },
    async () => {
      const after = await recordDirectOrderCollection(FINANCE, { requestId: ORDER_ID, paidAmount: 500, paymentDate: "2026-11-02" });
      assert.equal(after.paidAmount, 500);
      assert.equal(after.remainingAmount, 400, "the caller gets the remainder written under the lock");
      assert.equal(after.salesMonth, "2026-10", "and the sales month is untouched");
    },
  );
  // Since REC-038 (19 Nov 2026) a won write's records travel INSIDE the one call: the function writes the event (with
  // the remainder it computed under the lock) and the audit row. What the rows contain is checked against a model of
  // the function in tests/direct-orders-marketing-rollback-and-race.test.ts (collectionRecordsLandWithIt).
  const wonCall = won.find((r) => r.path === RPC_PATH)?.body as Record<string, unknown> | undefined;
  assert.equal((wonCall?.p_event as Record<string, unknown> | undefined)?.event_type, "collection_recorded", "a won write hands its event to the call");
  assert.ok((wonCall?.p_audit as Record<string, unknown> | undefined)?.summary, "and its audit row");
  assert.deepEqual(
    won.filter((r) => r.method !== "GET" && r.path !== RPC_PATH),
    [],
    "and writes no table of its own — no event row and no audit row after the call",
  );

  // ── 6. The decision: request locked, still pending, both request writes guarded ────────────────
  const decideRaw = readMigration(DECIDE_MIGRATION);
  const decideSql = stripSqlComments(decideRaw);
  const decideFn = sqlFunction(decideSql, "phx_decide_marketing_request_step");
  const requestLockAt = squash(decideFn).search(
    /SELECT r\.status INTO v_request_status FROM marketing_requests r WHERE r\.id = p_request_id FOR UPDATE;/,
  );
  assert.ok(requestLockAt > 0, "THE HEADLINE: the decision locks the request row FOR UPDATE");
  assert.ok(
    requestLockAt < squash(decideFn).indexOf("UPDATE marketing_request_approval_steps SET decision_at"),
    "before the step is stamped — so the request lock is taken first, the order cancel, reopen and resubmit use",
  );
  assert.ok(
    squash(decideFn).includes(
      "IF v_request_status IS DISTINCT FROM 'pending_approval' THEN RAISE EXCEPTION 'marketing_request_not_pending",
    ),
    "a request that is no longer pending approval is refused",
  );
  const requestUpdates = squash(decideFn).match(/UPDATE marketing_requests SET .*? RETURNING \* INTO v_request;/g) ?? [];
  assert.equal(requestUpdates.length, 2, "two writes to the request: reject/return, and final approval");
  for (const update of requestUpdates) {
    assert.ok(update.includes("WHERE id = p_request_id AND status = 'pending_approval'"), `the request write is guarded: ${update.slice(0, 60)}`);
  }
  assert.equal(
    (squash(decideFn).match(/RETURNING \* INTO v_request; (?:\w+ )?IF NOT FOUND THEN RAISE EXCEPTION 'marketing_request_not_pending/g) ?? [])
      .length,
    2,
    "and each one refuses when no row was updated",
  );
  // VERBATIM: every line of the previous definition is still there, in order.
  const previous = readMigration(PREVIOUS_DECIDE_MIGRATION);
  const previousBody = previous
    .slice(previous.indexOf("CREATE OR REPLACE FUNCTION public.phx_decide_marketing_request_step("), previous.indexOf("  to service_role;") + 18)
    .split("\n");
  const currentLines = decideRaw.split("\n");
  let cursor = 0;
  for (const line of previousBody) {
    const found = currentLines.indexOf(line, cursor);
    assert.ok(found >= 0, `the previous definition's line is missing or out of order: ${JSON.stringify(line)}`);
    cursor = found + 1;
  }
  // No later migration redefines it.
  const redefiners = readdirSync(MIGRATIONS)
    .filter((name) => name.endsWith(".sql"))
    .sort()
    .filter((name) => /create\s+or\s+replace\s+function\s+public\.phx_decide_marketing_request_step\(/i.test(readMigration(name)));
  assert.equal(redefiners.at(-1), DECIDE_MIGRATION, "this is the latest definition of phx_decide_marketing_request_step");
  const decideSig = "phx_decide_marketing_request_step(uuid, uuid, text, text, text, timestamptz)";
  assert.ok(squash(decideSql).includes(`revoke execute on function public.${decideSig} from public, anon, authenticated;`));
  assert.ok(squash(decideSql).includes(`grant execute on function public.${decideSig} to service_role;`));

  // ── 7. Cancel: one transaction, open rungs closed ──────────────────────────────────────────────
  const cancelFn = squash(sqlFunction(decideSql, "phx_cancel_marketing_request"));
  assert.ok(/from marketing_requests r where r\.id = p_request_id for update;/.test(cancelFn), "cancel locks the request");
  assert.ok(cancelFn.includes("if v_status is distinct from p_expected_status then"), "compare-and-set on the status the caller read");
  assert.ok(
    cancelFn.includes(
      "update marketing_request_approval_steps set status = 'skipped', updated_at = p_cancelled_at where request_id = p_request_id and status in ('current', 'pending') and is_cc = false;",
    ),
    "the rungs still open are closed as skipped — the status a reject gives the rungs it ends",
  );
  const cancelSig = "phx_cancel_marketing_request(uuid, text, text, timestamptz)";
  assert.ok(squash(decideSql).includes(`revoke execute on function public.${cancelSig} from public, anon, authenticated;`));
  assert.ok(squash(decideSql).includes(`grant execute on function public.${cancelSig} to service_role;`));

  const cancel = stripComments(read("../src/lib/marketing-requests/cancel.ts"));
  const cancelBody = functionBody(cancel, "export async function cancelMarketingRequest(");
  assert.ok(cancelBody.includes('supabase.rpc("phx_cancel_marketing_request"'), "cancel goes through the one-transaction function");
  assert.ok(cancelBody.includes("p_expected_status: request.status"), "with the status it read as the expected one");
  assert.ok(!cancelBody.includes(".update("), "and no longer flips the status with its own update");
  assert.ok(cancelBody.includes('"marketing_cancel_conflict"'), "a lost cancel is still the same 409");

  // ── 8. The service maps the decision's refusal to the pre-check's own 409 ──────────────────────
  const marketing = stripComments(read("../src/lib/marketing-requests/service.ts"));
  assert.match(
    marketing,
    /rpcErr\.message\?\.includes\("marketing_request_not_pending"\)\) \{\s*throw conflictError\("This marketing request is no longer pending approval\."\);/,
    "the database refusal reads exactly like the application's own pending-approval pre-check",
  );
  assert.match(
    marketing,
    /if \(request\.status !== "pending_approval"\) \{\s*throw conflictError\("This marketing request is no longer pending approval\."\);/,
    "and that pre-check is still there",
  );

  // ── 9. The forms that write their own records (REC-038 close-out, 19 Nov 2026) ───────────────────
  // The collection and the cancel each gained a form that writes the act's audit row (and, for the collection, the
  // order's event) inside its own transaction. The new forms keep every lock, compare-and-set and money rule of the
  // forms above, line for line, and the app writes no record of its own after the call any more.
  const recordsSql = stripSqlComments(readMigration(RECORDS_MIGRATION));
  const recordsCollection = squash(sqlFunction(recordsSql, "phx_record_direct_order_collection"));
  for (const rule of [
    "select * into v_order from public.direct_order_requests where id = p_order_id for update;",
    "if v_order.paid_amount is distinct from p_expected_paid_amount or v_order.payment_date is distinct from p_expected_payment_date then raise exception 'direct_order_collection_conflict",
    "from public.direct_order_marketing_offsets where direct_order_id = p_order_id;",
    "v_value := round(coalesce(v_order.sales_value, 0)::numeric, 2);",
    "if v_offsets <= 0 then v_remaining := null; else v_remaining := greatest(0, round(v_value - v_offsets, 2));",
    "if coalesce(v_order.status, '') <> 'approved' then",
    "if p_paid_amount <= 0 then",
    "if v_value <= 0 then",
    "v_paid := round(p_paid_amount, 2);",
    "if v_paid > v_value then",
    "if v_offsets > 0 and round(v_paid + v_offsets, 2) > v_value then",
    "if p_payment_date is null then",
    "v_remaining := round(v_value - v_paid - v_offsets, 2);",
    "set paid_amount = v_paid, payment_date = v_date, remaining_amount = v_remaining, updated_at = now() where id = p_order_id;",
  ]) {
    assert.ok(recordsCollection.includes(rule), `the record-writing collection keeps the earlier form's rule: ${rule}`);
  }
  const updateAt = recordsCollection.indexOf("update public.direct_order_requests");
  const auditAt = recordsCollection.indexOf("insert into public.audit_logs");
  const eventAt = recordsCollection.indexOf("insert into public.direct_order_events");
  assert.ok(updateAt > 0 && auditAt > updateAt && eventAt > auditAt, "HEADLINE: the collection, then its audit row, then its event — one transaction");
  assert.ok(!/update public\.direct_order_requests[^;]*sales_month/.test(recordsCollection), "a collection still never writes sales_month");
  const recordsCancel = squash(sqlFunction(recordsSql, "phx_cancel_marketing_request"));
  for (const rule of [
    "from marketing_requests r where r.id = p_request_id for update;",
    "if v_status is distinct from p_expected_status then",
    "update marketing_request_approval_steps set status = 'skipped', updated_at = p_cancelled_at where request_id = p_request_id and status in ('current', 'pending') and is_cc = false;",
  ]) {
    assert.ok(recordsCancel.includes(rule), `the record-writing cancel keeps the earlier form's rule: ${rule}`);
  }
  assert.ok(
    recordsCancel.indexOf("insert into audit_logs") > recordsCancel.indexOf("update marketing_request_approval_steps"),
    "HEADLINE: the cancel's audit row is written after the rungs are closed, inside the same transaction",
  );
  for (const sig of [
    "phx_record_direct_order_collection(uuid, numeric, date, numeric, date, jsonb, jsonb)",
    "phx_cancel_marketing_request(uuid, text, text, timestamptz, jsonb)",
  ]) {
    assert.ok(squash(recordsSql).includes(`revoke execute on function public.${sig} from public, anon, authenticated;`), `${sig}: closed to the browser roles`);
    assert.ok(squash(recordsSql).includes(`grant execute on function public.${sig} to service_role;`), `${sig}: open to the service role`);
  }
  assert.ok(recordBody.includes("p_audit: {") && recordBody.includes("p_event: {"), "the collection hands its records to the one call");
  assert.ok(
    !recordBody.includes("writeRequiredAuditLog(") && !recordBody.includes("insertEvent("),
    "HEADLINE: recordDirectOrderCollection writes no audit row and no event of its own after the call",
  );
  assert.ok(cancelBody.includes("p_audit: {"), "the cancel hands its audit row to the one call");
  assert.ok(!cancelBody.includes("writeRequiredAuditLog("), "HEADLINE: cancelMarketingRequest writes no audit row of its own after the call");

  // ── 10. The earlier forms are DROPPED, not left beside the record-writing ones ──────────────────
  // PostgreSQL overloads on the argument list, so `create or replace` of a longer form leaves the shorter one in place,
  // still executable by the service role — a way to collect or cancel without writing the record. Once #614 was live
  // nothing called them, and 20261119153902 drops both; no later migration may bring either back.
  const dropSql = squash(stripSqlComments(readMigration(DROP_EARLIER_FORMS_MIGRATION)));
  // `params` is each earlier form's exact argument count: the record-writing collection takes 7 and the record-writing
  // cancel 5, and a later redefinition of THOSE must stay possible.
  const earlierForms = [
    { name: "phx_record_direct_order_collection", params: 5, sig: "phx_record_direct_order_collection(uuid, numeric, date, numeric, date)" },
    { name: "phx_cancel_marketing_request", params: 4, sig: "phx_cancel_marketing_request(uuid, text, text, timestamptz)" },
  ];
  for (const form of earlierForms) {
    assert.ok(dropSql.includes(`drop function if exists public.${form.sig};`), `HEADLINE: the earlier form is dropped: ${form.sig}`);
  }
  const laterFiles = readdirSync(MIGRATIONS)
    .filter((name) => name.endsWith(".sql") && name > DROP_EARLIER_FORMS_MIGRATION)
    .sort();
  for (const name of laterFiles) {
    const later = squash(stripSqlComments(readMigration(name)));
    for (const form of earlierForms) {
      const argument = "\\s*p_\\w+ \\w+\\s*";
      const recreated = new RegExp(
        `create (or replace )?function public\\.${form.name}\\(${Array.from({ length: form.params }, () => argument).join(",")}\\)`,
        "i",
      );
      assert.ok(!recreated.test(later), `${name} must not bring back the dropped ${form.sig}`);
    }
  }

  console.log("  direct-order collection and marketing decision: locked, compare-and-set, guarded");
}
