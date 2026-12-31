import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { decideRequestHold } from "../src/lib/approvals/fake-location-hold-decision.ts";
import { heldNotice, howLinked, ON_HOLD_SENTENCE, whatIsOnRecord } from "../src/lib/approvals/fake-location-hold-words.ts";
import { assertNotOnHold, countRequestHolds, isOnHoldError, listRequestHolds, loadRequestHold, requestsOnHold, tellAdministratorOfHolds } from "../src/lib/approvals/fake-location-holds.ts";
import type { AccessContext } from "../src/lib/auth/permissions.ts";
import type { FinanceCommandCenterData } from "../src/lib/finance/command-center.ts";
import { withoutRequestsOnHold } from "../src/lib/finance/requests-on-hold.ts";
import { toApiError } from "../src/lib/http/api-errors.ts";
import { needsYouAdapters } from "../src/lib/needs-you/sources.ts";
import { noticeAsk } from "../src/lib/notifications/notice-asks.ts";
import { noticesStillWaiting } from "../src/lib/notifications/notice-open-requests.ts";
import { clearTelegramGovernanceCache } from "../src/lib/notifications/telegram-governance.ts";
import { stripComments } from "./support/comment-strip.ts";
import { withPostgrestStandIn, type Row, type StandIn } from "./support/postgrest-stand-in.ts";
import { getSupabaseAdmin } from "../src/lib/supabase/server.ts";

// ─────────────────────────────────────────────────────────────────────────────
// A marketing request or a direct order whose customer a rep used a fake location on waits for the administrator, who
// releases it or cancels it, and he alone is told why (owner, 26 Dec 2026). Rule: .claude/rules/fake-location-holds.md.
// ─────────────────────────────────────────────────────────────────────────────

const ADMIN = "SA-0001";
const REP = "MR-0412";
const HOLD = "11111111-1111-4111-8111-111111111111";
const ORDER_HOLD = "22222222-2222-4222-8222-222222222222";
const REQUEST = "33333333-3333-4333-8333-333333333333";
const ORDER = "44444444-4444-4444-8444-444444444444";
const FREE = "55555555-5555-4555-8555-555555555555";

const as = (role: string, hrId = ADMIN) => ({ role, hrId, loginId: hrId, scope: "all" }) as unknown as AccessContext;

function world(): StandIn {
  const holds: Row[] = [
    { id: HOLD, marketing_request_id: REQUEST, direct_order_request_id: null, held_at: "2026-12-26T08:00:00.000Z", told_at: null, outcome: null },
    { id: ORDER_HOLD, marketing_request_id: null, direct_order_request_id: ORDER, held_at: "2026-12-26T09:00:00.000Z", told_at: null, outcome: null },
  ];
  return {
    tables: {
      fake_location_request_holds: holds,
      marketing_requests: [{ id: REQUEST, request_code: "MKT-REQ-1", requester_hr_id: REP, estimated_cost: "12000", status: "pending_approval", customer: { display_name: "Doctor One" } }],
      direct_order_requests: [{ id: ORDER, product_name: "Product A", requester_hr_id: REP, sales_value: 3500.4, status: "pending_approval", pharmacy: { pharmacy_name: "Pharmacy One" } }],
      direct_order_approval_steps: [],
      direct_order_pharmacies: [],
      marketing_request_approval_steps: [{ id: "step-1", request_id: REQUEST, status: "current", is_cc: false, step_code: "finance_execution", assigned_hr_id: "FM-0002", request: { estimated_cost: "12000" } }],
      employees: [
        { hr_id: ADMIN, full_name: "Test Administrator", nickname: null, status: "active" },
        { hr_id: REP, full_name: "Test Rep", nickname: null, status: "active" },
      ],
      app_auth_users: [
        { login_id: "admin", hr_id: ADMIN, role: "Super Admin", is_active: true, is_test_persona: false },
        { login_id: "test-admin", hr_id: "TEST-ADMIN", role: "Super Admin", is_active: true, is_test_persona: true },
      ],
      audit_logs: [],
      notification_events: [],
      notification_deliveries: [],
      notifications: [],
    },
    rpc: {
      // As the database answers it: the open hold's id, or null when the request is free to go on.
      phx_hold_for_fake_location: (args, standIn) => {
        const open = standIn.tables.fake_location_request_holds!.find(
          (row) => row.outcome === null && (row.marketing_request_id ?? row.direct_order_request_id) === (args.p_marketing_request_id ?? args.p_direct_order_request_id),
        );
        return { status: 200, body: open?.id ?? null };
      },
      phx_fake_location_hold_reasons: (args) => ({
        status: 200,
        body: (args.p_hold_ids as string[]).map((id) => ({
          hold_id: id, customer_id: "c-1", customer_name: "Doctor One", list_type: "PM", links: ["linked_pharmacy", "customer"], rep_hr_id: REP, fake_visits: 3, refused_tries: 1, first_on: "2026-11-03", last_on: "2026-12-21",
        })),
      }),
      phx_decide_fake_location_hold: (args, standIn) => {
        const row = standIn.tables.fake_location_request_holds!.find((entry) => entry.id === args.p_hold_id)!;
        Object.assign(row, { outcome: args.p_action === "release" ? "released" : "cancelled", decided_by_hr_id: args.p_actor_hr_id, decision_note: args.p_note });
        return { status: 200, body: { holdId: row.id } };
      },
    },
  };
}

const down = { status: 500, body: { message: "down" } };

function runWords(): void {
  assert.equal(whatIsOnRecord(1, 0), "1 visit with a fake location");
  assert.equal(whatIsOnRecord(3, 2), "3 visits with a fake location, 2 tries Phoenix refused");
  assert.equal(howLinked(["linked_pharmacy", "customer"]), "The customer of this request", "the closest link is the one said");
  assert.equal(howLinked(["something new"]), "A customer of this request");
  const reason = { customer: "Doctor One", how: "", person: "Test Rep", what: whatIsOnRecord(1, 1), when: "3 Nov 2026" };
  const notice = heldNotice({ title: "Marketing request MKT-REQ-1", requester: "Test Rep", customer: "Doctor One", amount: "EGP 12,000", reasons: [reason, reason, reason, reason, reason] });
  assert.equal(notice.title, "On hold for you: Marketing request MKT-REQ-1");
  assert.match(notice.message, /Test Rep at Doctor One: 1 visit with a fake location, 1 try Phoenix refused, 3 Nov 2026\..* And 2 more\. Release it or cancel it\.$/);
}

async function runReading(): Promise<void> {
  await withPostgrestStandIn(world(), async () => {
    assert.deepEqual([...(await requestsOnHold("marketing"))], [REQUEST]);
    assert.deepEqual([...(await requestsOnHold("direct_order"))], [ORDER], "each kind is asked for its own");
    assert.equal(await countRequestHolds(), 2);

    // 🔴 WHY IS HIS ALONE. Everybody else reads that it is on hold, and nothing is on the page to find.
    const his = await loadRequestHold(as("Super Admin"), "marketing", REQUEST);
    assert.deepEqual(his?.reasons, [{ customer: "Doctor One", how: "The customer of this request", person: "Test Rep", what: "3 visits with a fake location, 1 try Phoenix refused", when: "03 Nov 2026 to 21 Dec 2026" }]);
    for (const role of ["CEO", "SFE Manager", "Finance Manager", "National Sales Manager", "District Manager", "Medical Rep", "HR Operations"]) {
      const theirs = await loadRequestHold(as(role, REP), "marketing", REQUEST);
      assert.equal(theirs?.reasons, null, `🔴 ${role} is never told why`);
      assert.doesNotMatch(JSON.stringify(theirs), /Doctor One|Test Rep|fake/i);
      await assert.rejects(() => listRequestHolds(as(role, REP)), /only the administrator/);
    }
    assert.equal(await loadRequestHold(as("Super Admin"), "marketing", FREE), null);

    const list = await listRequestHolds(as("Super Admin"));
    assert.deepEqual(list.map((held) => [held.title, held.amount, held.requester, held.customer, held.href]), [
      ["Marketing request MKT-REQ-1", "EGP 12,000", "Test Rep", "Doctor One", `/marketing-requests/${REQUEST}`],
      ["Direct order, Product A", "EGP 3,500", "Test Rep", "Pharmacy One", `/admin/direct-orders/${ORDER}`],
    ]);
    assert.ok(list.every((held) => held.reasons.length === 1), "each with why");
  });

  // A list that cannot ask still opens; a count that cannot be read is never a zero, and why is said to be unread.
  await withPostgrestStandIn({ ...world(), failReads: { fake_location_request_holds: down } }, async () => {
    assert.equal((await requestsOnHold("marketing")).size, 0);
    await assert.rejects(() => countRequestHolds());
    assert.equal(await loadRequestHold(as("Super Admin"), "marketing", REQUEST), null);
  });
  const unread = world();
  unread.rpc!.phx_fake_location_hold_reasons = () => down;
  await withPostgrestStandIn(unread, async () => {
    assert.deepEqual((await loadRequestHold(as("Super Admin"), "marketing", REQUEST))?.reasons, [], "the band still stands, with its two buttons");
  });
}

async function runTheDoor(): Promise<void> {
  const held = world();
  await withPostgrestStandIn(held, async () => {
    await assert.doesNotReject(() => assertNotOnHold("marketing", FREE));
    await assert.rejects(
      () => assertNotOnHold("marketing", REQUEST),
      (error: unknown) => {
        assert.ok(isOnHoldError(error));
        assert.deepEqual([toApiError(error, "no").status, (error as Error).message], [409, ON_HOLD_SENTENCE]);
        return true;
      },
    );
  });
  assert.doesNotMatch(ON_HOLD_SENTENCE, /fake|location|customer|visit/i, "🔴 an approver is told it is on hold, never why");
  assert.ok(isOnHoldError({ message: "request_on_hold_with_administrator: request x waits" }), "and the database's own refusal is the same one");
  assert.equal(isOnHoldError(new Error("timeout")), false);
  // 🔴 A decision fails closed: a hold that cannot be read is an error, never "free to go on".
  const blind = world();
  blind.rpc!.phx_hold_for_fake_location = () => down;
  await withPostgrestStandIn(blind, async () => {
    await assert.rejects(
      () => assertNotOnHold("marketing", FREE),
      (error: unknown) => !isOnHoldError(error),
    );
  });
}

const eventsOf = (standIn: StandIn) => standIn.tables.notification_events!.map((row) => ({ message: String((row.metadata as Row).message), to: String(row.employee_hr_id), type: String(row.event_type) }));

async function runTelling(): Promise<void> {
  const told = world();
  const calls = await withPostgrestStandIn(told, async () => {
    await tellAdministratorOfHolds();
    await tellAdministratorOfHolds();
  });
  const events = eventsOf(told);
  assert.deepEqual(events.map((event) => [event.type, event.to]), [["request_on_hold", ADMIN], ["request_on_hold", ADMIN]], "🔴 one notice a hold, once, to the administrator alone: no test login");
  assert.ok(events.every((event) => event.message.includes("Test Rep at Doctor One: 3 visits with a fake location")), "with why");
  const [first] = told.tables.notification_events!;
  assert.deepEqual(noticeAsk({ metadata: first!.metadata as Row, module: String(first!.module), type: String(first!.event_type) }, { hrId: ADMIN, role: "Super Admin", today: "2026-12-26" }), { asks: true, leaves: false, open: { id: HOLD, source: "request_hold" } }, "and it asks him until that hold is answered");
  assert.equal(calls.filter((call) => call.kind === "outbound" && /resend|brevo/.test(call.target)).length, 0, "and no email");

  // Nobody to tell: the claim is given back, so the next one tells him.
  const nobody = world();
  nobody.tables.app_auth_users = [];
  await withPostgrestStandIn(nobody, async () => {
    await tellAdministratorOfHolds();
    assert.ok(nobody.tables.fake_location_request_holds!.every((row) => row.told_at === null), "🔴 a notice nobody got is never marked as told");
  });
}

async function runDeciding(): Promise<void> {
  const refused = world();
  await withPostgrestStandIn(refused, async (seen) => {
    for (const role of ["CEO", "SFE Manager", "Finance Manager", "District Manager", "Medical Rep"]) {
      await assert.rejects(() => decideRequestHold(as(role, REP), { action: "release", holdId: HOLD }), /only the administrator/, role);
    }
    // 🔴 And no job decides one: the system scope passes nobody.
    await assert.rejects(() => decideRequestHold({ ...as("CEO"), scope: "system" } as unknown as AccessContext, { action: "release", holdId: HOLD }), /only the administrator/);
    await assert.rejects(() => decideRequestHold(as("Super Admin"), { action: "cancel", holdId: HOLD, note: "  " }), /Write the reason first/);
    await assert.rejects(() => decideRequestHold(as("Super Admin"), { action: "approve" as "release", holdId: HOLD }), /Choose release or cancel/);
    await assert.rejects(() => decideRequestHold(as("Super Admin"), { action: "release", holdId: FREE }), /not found/);
    refused.tables.fake_location_request_holds![0]!.outcome = "released";
    await assert.rejects(() => decideRequestHold(as("Super Admin"), { action: "cancel", holdId: HOLD, note: "x" }), /no longer on hold/);
    assert.equal(seen.filter((call) => call.rpc === "phx_decide_fake_location_hold").length, 0, "nothing reached the database");
  });

  const cancelled = world();
  const calls = await withPostgrestStandIn(cancelled, async () => {
    assert.deepEqual(await decideRequestHold(as("Super Admin"), { action: "cancel", holdId: HOLD, note: "Never seen this doctor" }), { kind: "marketing", outcome: "cancelled", requestId: REQUEST });
  });
  const sent = calls.find((call) => call.rpc === "phx_decide_fake_location_hold")!.body as Record<string, unknown>;
  assert.deepEqual([sent.p_action, sent.p_actor_hr_id, sent.p_note], ["cancel", ADMIN, "Never seen this doctor"]);
  assert.match(String((sent.p_audit as Row).summary), /cancelled while on hold .* Reason: Never seen this doctor$/, "his reason is on the audit row");
  assert.deepEqual(eventsOf(cancelled), [{ message: "MKT-REQ-1 was cancelled by the administrator.", to: REP, type: "request_cancelled" }], "🔴 the requester is told who, never why");
}

/** What the lists, the bell and the money figures do with one on hold: it still stands at its step, and asks nobody. */
async function runTheRestOfTheApp(): Promise<void> {
  const reader = { hrId: ADMIN, role: "Super Admin", today: "2026-12-26" };
  const facts = { metadata: {}, module: "marketing_requests", type: "request_on_hold" };
  const bell = world();
  await withPostgrestStandIn(bell, async () => {
    const mine = [{ facts, id: "n-1", open: { id: HOLD, source: "request_hold" as const } }];
    const approver = { hrId: "FM-0002", role: "Finance Manager", today: "2026-12-26" };
    const theirs = [{ facts: { metadata: {}, module: "marketing_requests", type: "request_assigned" }, id: "n-2", open: { id: REQUEST, source: "marketing" as const } }];
    assert.deepEqual([...(await noticesStillWaiting(getSupabaseAdmin(), mine, reader))], ["n-1"]);
    assert.deepEqual([...(await noticesStillWaiting(getSupabaseAdmin(), theirs, approver))], [], "🔴 while his approver's no longer does");
    bell.tables.fake_location_request_holds![0]!.outcome = "released";
    assert.deepEqual([...(await noticesStillWaiting(getSupabaseAdmin(), mine, reader))], []);
    assert.deepEqual([...(await noticesStillWaiting(getSupabaseAdmin(), theirs, approver))], ["n-2"], "and asks again once released");
  });

  // His Needs You board says how many wait, and nobody else's board says a word of it.
  await withPostgrestStandIn(world(), async () => {
    const board = needsYouAdapters.find((adapter) => adapter.id === "fake-location-holds")!;
    const his = await board.load(as("Super Admin"), new Date("2026-12-26T10:00:00.000Z"));
    assert.ok(his.status === "ok");
    assert.deepEqual(his.items.map((item) => [item.count, item.lane, item.href]), [[2, "yours", "/admin/approvals/on-hold"]]);
    assert.equal((await board.load(as("CEO"), new Date())).status, "not-applicable");
  });

  const desk = { marketing: { awaitingMyStep: 4, toPayCount: 3, toPayValue: 50000 } } as unknown as FinanceCommandCenterData;
  await withPostgrestStandIn(world(), async () => {
    assert.deepEqual((await withoutRequestsOnHold(desk, "fm-0002")).marketing, { awaitingMyStep: 3, toPayCount: 2, toPayValue: 38000 }, "neither his turn nor money to pay");
    assert.equal((await withoutRequestsOnHold(desk, ADMIN)).marketing.awaitingMyStep, 4);
  });
}

/** The database holds the line whichever code sends the decision. Proven on staging; pinned here by its own words. */
function runTheMigration(): void {
  const sql = readFileSync(new URL("../supabase/migrations/20261226054939_fake_location_request_holds.sql", import.meta.url), "utf8").replace(/\r\n/g, "\n").replace(/--[^\n]*/g, "");
  const triggers = [...sql.matchAll(/create trigger (\w+) (before|after) ([^;]*?) on public\.(\w+)/g)].map((match) => `${match[1]} ${match[2]} ${match[4]}`).sort();
  assert.deepEqual(triggers, [
    "fake_location_hold_ask after direct_order_requests",
    "fake_location_hold_ask after marketing_requests",
    "fake_location_hold_end after direct_order_requests",
    "fake_location_hold_end after marketing_requests",
    "fake_location_hold_guard before direct_order_approval_steps",
    "fake_location_hold_guard before direct_order_requests",
    "fake_location_hold_guard before marketing_request_approval_steps",
    "fake_location_hold_guard before marketing_requests",
    "fake_location_hold_sweep after marketing_customers",
    "fake_location_hold_sweep after phoenix_crm_refused_readings",
    "fake_location_hold_sweep after phoenix_crm_visits_left_out",
  ]);
  const functions = [...sql.matchAll(/create or replace function public\.(\w+)/g)].map((match) => match[1]!);
  for (const name of functions) {
    assert.match(sql, new RegExp(`revoke execute on function public\\.${name}\\([^)]*\\) from public, anon, authenticated;`), `${name} is the server's alone`);
  }
  // 🔴 The timeline is read by the requester: it says who, never why.
  const timeline = sql.slice(sql.indexOf("insert into direct_order_events"), sql.indexOf("return jsonb_build_object("));
  assert.ok(timeline.length > 100);
  assert.doesNotMatch(timeline, /fake|p_note|p_audit/i);
}

/** Each of these asks an approver to act, and each leaves a held request out. */
function runEveryQueueAsks(): void {
  const code = (path: string) => stripComments(readFileSync(new URL(`../${path}`, import.meta.url), "utf8"));
  for (const [path, times] of [
    ["src/lib/marketing-requests/service.ts", 4],
    ["src/lib/direct-orders/service.ts", 2],
    ["src/lib/approvals/waiting-by-approver.ts", 2],
    ["src/lib/marketing-requests/finance-ageing-service.ts", 1],
    ["src/lib/finance/requests-on-hold.ts", 1],
  ] as const) {
    assert.equal(code(path).match(/\brequestsOnHold\(/g)?.length, times, `${path} leaves the held requests out of every list and count that asks an approver`);
  }
  assert.equal(code("src/lib/marketing-requests/service.ts").match(/\bassertNotOnHold\(/g)?.length, 2, "the decision and the page that asks for it");
  assert.equal(code("src/lib/direct-orders/service.ts").match(/\bassertNotOnHold\(/g)?.length, 1);
}

export async function runFakeLocationHoldsTests(): Promise<void> {
  runWords();
  await runReading();
  await runTheDoor();
  await runTelling();
  await runDeciding();
  await runTheRestOfTheApp();
  runTheMigration();
  runEveryQueueAsks();
  // What this pretend database said about Telegram is not left for the next test.
  clearTelegramGovernanceCache();
}
