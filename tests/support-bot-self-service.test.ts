import assert from "node:assert/strict";

import type { SupabaseClient } from "@supabase/supabase-js";

import { findOrphanedRequests } from "../src/lib/approvals/orphaned-requests.ts";
import { temporaryPasswordSignInGate } from "../src/lib/auth/temporary-password.ts";
import { hrIdLookupKeys } from "../src/lib/hr-id.ts";
import { getSupabaseAdmin } from "../src/lib/supabase/server.ts";
import {
  SUPPORT_REQUESTS_KEPT,
  supportAccountFrom,
  supportActiveNames,
  supportCairoDay,
  supportLatestRequestLines,
  supportLineTextAllowed,
  supportLinesOf,
  supportLockedUntilIso,
  supportOwnRequestsClient,
  supportProductManagersOnly,
  supportRequestLineFrom,
  supportSignInStateFrom,
  supportStuckRequest,
  supportTemporaryPasswordExpired,
  supportWaitsOnAnApprover,
  type SupportReadClient,
  type SupportRequestSource,
  type SupportStrandedRequest,
} from "../src/lib/support-bot/self-service-live.ts";
import {
  SUPPORT_REQUESTS_SHOWN,
  supportLeaveDaysLabel,
  supportManagerLines,
  supportRequestLines,
  supportSignInLocked,
  type SupportSignInState,
} from "../src/lib/support-bot/self-service.ts";
import { outboundCalls, withPostgrestStandIn, type StandIn } from "./support/postgrest-stand-in.ts";

// ─────────────────────────────────────────────────────────────────────────────
// PHOENIX SUPPORT — the everyday questions the bot answers by itself (Phase 2): the rules that need no
// database, and the one read that is narrowed to a person, run against the in-memory stand-in
// (tests/support/postgrest-stand-in.ts). Every person, HR ID, product and pharmacy below is made up.
//
// Pinned here:
//   A. A lock that has ended, or a lock time that cannot be read, is not a lock. A temporary password is
//      "expired" exactly when the sign-in route's own rule would refuse it, and a test account or a login
//      switched off is never the account read.
//   B. A leave balance is said as a person reads it, and never below zero.
//   C. 🔴 A line about a request never carries an amount of money, an HR ID or somebody else's name —
//      whatever a module's own title or status comes to hold.
//   D. A request is "stuck" only when it is one of the person's OWN and waits on an approver who has left;
//      the stranded-request detector is asked about that one person, and still decides by its own rules.
//   E. Product and medical knowledge belong to the Product Manager, never the Training Manager; only
//      somebody still employed is named, by name, never by HR ID.
// ─────────────────────────────────────────────────────────────────────────────

const NOW = new Date("2026-12-06T10:00:00.000Z");
const A_MINUTE_AGO = "2026-12-06T09:59:00.000Z";
const IN_HALF_AN_HOUR = "2026-12-06T10:30:00.000Z";

function testALockAndATemporaryPassword() {
  const state = (lockedUntil: string | null): SupportSignInState => ({ lockedUntil, mustChoosePassword: false, temporaryPasswordExpired: false });
  assert.equal(supportSignInLocked(state(IN_HALF_AN_HOUR), NOW), true, "a lock that ends later is still running");
  assert.equal(supportSignInLocked(state(A_MINUTE_AGO), NOW), false, "a lock that has ended is no lock — the row keeps the old time until the next sign-in");
  assert.equal(supportSignInLocked(state(NOW.toISOString()), NOW), false, "a lock ending this instant is over");
  assert.equal(supportSignInLocked(state("not a time"), NOW), false, "a lock time that cannot be read is not a lock");
  assert.equal(supportSignInLocked(state(null), NOW), false);

  assert.equal(supportLockedUntilIso("2026-12-06T10:30:00+00:00"), IN_HALF_AN_HOUR, "the database's spelling of a time is handed over as an ISO time");
  assert.equal(supportLockedUntilIso("not a time"), null);
  assert.equal(supportLockedUntilIso("   "), null);
  assert.equal(supportLockedUntilIso(null), null);

  const accounts = [
    { expired: false, forcePasswordReset: false, temporaryPasswordExpiresAt: A_MINUTE_AGO, why: "no reset is waiting, so an old marker left on the row means nothing" },
    { expired: false, forcePasswordReset: false, temporaryPasswordExpiresAt: null, why: "an ordinary account" },
    { expired: true, forcePasswordReset: true, temporaryPasswordExpiresAt: A_MINUTE_AGO, why: "the temporary password ran out a minute ago" },
    { expired: true, forcePasswordReset: true, temporaryPasswordExpiresAt: NOW.toISOString(), why: "it runs out at the instant itself, as the sign-in route counts it" },
    { expired: false, forcePasswordReset: true, temporaryPasswordExpiresAt: IN_HALF_AN_HOUR, why: "🔴 a temporary password still in its time is NOT expired — the person only has to choose their own" },
    { expired: false, forcePasswordReset: true, temporaryPasswordExpiresAt: null, why: "a reset with no marker is a setup link still waiting, not an expired temporary password" },
    { expired: true, forcePasswordReset: true, temporaryPasswordExpiresAt: "not a time", why: "a marker that cannot be read is refused at sign-in, so it is said as expired" },
  ];
  for (const account of accounts) {
    assert.equal(supportTemporaryPasswordExpired(account, NOW), account.expired, account.why);
    assert.equal(
      supportTemporaryPasswordExpired(account, NOW),
      temporaryPasswordSignInGate(account, NOW) === "temporary_password_expired",
      "the bot and the sign-in route never disagree about an expired temporary password",
    );
  }

  const rows = [
    { force_password_reset: false, hr_id: "ZZ-9001", is_active: true, is_test_persona: true, locked_until: null, login_id: "test.account.one", role: "Medical Rep", temporary_password_expires_at: null },
    { force_password_reset: false, hr_id: "ZZ-9001", is_active: false, is_test_persona: false, locked_until: IN_HALF_AN_HOUR, login_id: "old.login.one", role: "Employee", temporary_password_expires_at: null },
    { force_password_reset: true, hr_id: "ZZ-9001", is_active: true, is_test_persona: false, locked_until: "2026-12-06T10:30:00+00:00", login_id: "test.person.one", role: "Medical Rep", temporary_password_expires_at: A_MINUTE_AGO },
  ];
  const account = supportAccountFrom(rows);
  assert.deepEqual(account, {
    forcePasswordReset: true,
    lockedUntil: "2026-12-06T10:30:00+00:00",
    loginId: "test.person.one",
    role: "Medical Rep",
    temporaryPasswordExpiresAt: A_MINUTE_AGO,
  });
  assert.equal(supportAccountFrom(rows.slice(0, 2)), null, "🔴 a test account and a login switched off are never the account the bot reads");
  assert.equal(supportAccountFrom([]), null, "no account is no reading, never an account with nothing wrong");
  assert.ok(account);
  assert.deepEqual(supportSignInStateFrom(account, NOW), { lockedUntil: IN_HALF_AN_HOUR, mustChoosePassword: true, temporaryPasswordExpired: true });
  assert.deepEqual(
    supportSignInStateFrom({ forcePasswordReset: false, lockedUntil: A_MINUTE_AGO, loginId: "test.person.one", role: "Medical Rep", temporaryPasswordExpiresAt: null }, NOW),
    { lockedUntil: A_MINUTE_AGO, mustChoosePassword: false, temporaryPasswordExpired: false },
    "an ended lock is handed over as the time it ended — whether it still runs is supportSignInLocked's to say",
  );
}

function testALeaveBalanceAsAPersonReadsIt() {
  assert.equal(supportLeaveDaysLabel(0), "0");
  assert.equal(supportLeaveDaysLabel(21), "21");
  assert.equal(supportLeaveDaysLabel(2.5), "2.5", "a half day is said as it is, never rounded to a whole one");
  assert.equal(supportLeaveDaysLabel(7.333333), "7.33");
  assert.equal(supportLeaveDaysLabel(Number.NaN), "0", "a figure that is not a number is never printed");
  assert.equal(supportLeaveDaysLabel(Number.POSITIVE_INFINITY), "0");
  assert.equal(supportLeaveDaysLabel(-3), "0", "a balance is never said as less than nothing");
}

function request(over: Partial<SupportRequestSource> = {}): SupportRequestSource {
  return {
    id: "leave:vac-mine",
    module: "leave",
    statusLabel: "Pending Manager",
    statusTone: "pending",
    submittedAt: "2026-12-01T09:00:00.000Z",
    title: "Annual Vacation · 3 days",
    ...over,
  };
}

/** What each module's own title and status look like today (src/lib/action-center/service.ts). */
const AS_THE_PAGE_PRINTS: SupportRequestSource[] = [
  request(),
  request({ id: "excuse:ex-1", module: "excuse", title: "Morning excuse · 2026-12-02" }),
  request({ id: "outstation:out-1", module: "outstation", statusLabel: "Submitted", title: "Outstation · 2026-11-30" }),
  request({ id: "weekly_plan:plan-1", module: "weekly_plan", statusLabel: "Final Approved", statusTone: "approved", title: "Weekly plan · 2026-W49" }),
  request({ id: "resignation:res-1", module: "resignation", statusLabel: "Under Review", title: "Resignation · effective 2026-12-31" }),
];

/** Text no line may carry: an amount in every spelling the app prints one, and an HR ID in either case. */
const NEVER_SENT = ["12,500 EGP", "EGP 900", "300 LE", "L.E 300", "$40", "500 جنيه", "500 ج.م", "1,200.50", "ZZ-9002", "zz-9002"];

function testARequestLineNeverCarriesMoneyOrAnotherPerson() {
  for (const item of AS_THE_PAGE_PRINTS) {
    assert.deepEqual(
      supportRequestLineFrom(item),
      { status: item.statusLabel, submittedOn: "2026-12-01", title: item.title },
      `${item.module}: a title and a status that hold nothing private are sent exactly as the page prints them`,
    );
  }
  for (const harmless of ["Annual Vacation · 2.5 days", "Compensatory Day · 1 day", "Awaiting District Sales Manager", "Pending HR", "Returned To Employee"]) {
    assert.equal(supportLineTextAllowed(harmless), true, `"${harmless}" holds no money and no HR ID`);
  }
  for (const text of NEVER_SENT) assert.equal(supportLineTextAllowed(`Pending ${text}`), false, `"${text}" is never sent`);

  // The day a request was sent is Cairo's day, not the server's.
  assert.equal(supportCairoDay("2026-12-05T22:30:00.000Z"), "2026-12-06", "half past midnight in Cairo is already the next day");
  assert.equal(supportCairoDay("2026-12-05T21:30:00.000Z"), "2026-12-05");
  assert.equal(supportCairoDay("not a time"), null);
  assert.equal(supportCairoDay(null), null);
  assert.equal(supportRequestLineFrom(request({ submittedAt: null })).submittedOn, null, "a record with no time carries no day, never today's");

  // 🔴 An outstation claim is a money record. Its title is sent only in the one shape known to hold none.
  const claim = supportRequestLineFrom(request({ id: "outstation:out-2", module: "outstation", title: "Outstation · 2026-11-30 · Claimed 1,250 EGP" }));
  assert.equal(claim.title, "Outstation request", "🔴 an outstation title that carries the amount is replaced by a fixed label");
  assert.doesNotMatch(JSON.stringify(claim), /EGP|1,250/, "🔴 no amount of money leaves in a request line");
  assert.equal(
    supportRequestLineFrom(request({ module: "outstation", title: "Outstation · 2026-11-30 · 950" })).title,
    "Outstation request",
    "🔴 an amount with no currency beside it is dropped too: the title is held to its known shape, not searched for money words",
  );

  // 🔴 A direct order's title names the pharmacy — a customer, often a person's name. It never leaves.
  const order = request({ id: "direct_order:do-mine", module: "direct_order", statusLabel: "Awaiting SFE Manager", title: "Direct order · Test Product One → Test Pharmacy One" });
  assert.deepEqual(supportRequestLineFrom(order), { status: "Awaiting SFE Manager", submittedOn: "2026-12-01", title: "Direct order · Test Product One" });
  assert.equal(
    supportRequestLineFrom({ ...order, statusLabel: "Awaiting Unresolved manager (ZZ-9002)" }).status,
    "Waiting for approval",
    "🔴 a step labelled with an HR ID is said in fixed words",
  );
  assert.equal(supportRequestLineFrom({ ...order, title: "Direct order · Test Product One 1,500 EGP → Test Pharmacy One" }).title, "Direct order");
  assert.equal(supportRequestLineFrom({ ...order, title: "Direct order for Test Pharmacy One" }).title, "Direct order", "a title in a shape this file does not know is never sent");
  assert.equal(supportRequestLineFrom({ ...order, title: "Direct order ·  → Test Pharmacy One" }).title, "Direct order");

  // A kind of request this file has not been taught is never titled from its own row.
  assert.equal(supportRequestLineFrom(request({ module: "marketing", title: "Test campaign for Test Person Two" })).title, "Request");
  assert.equal(supportRequestLineFrom(request({ statusLabel: "Pending ZZ-9002", statusTone: "mystery" })).status, "In progress");

  // 🔴 The sweep: whatever a module's title or status comes to hold, none of it reaches the line.
  const modules = [...AS_THE_PAGE_PRINTS, order, request({ module: "marketing", title: "Test campaign" })];
  for (const item of modules) {
    for (const text of NEVER_SENT) {
      const title = item.module === "direct_order" ? `Direct order · Test Product One ${text} → Test Pharmacy One ${text}` : `${item.title} · ${text}`;
      const line = supportRequestLineFrom({ ...item, statusLabel: `${item.statusLabel} ${text}`, title });
      const sent = `${line.title} — ${line.status}`;
      assert.equal(sent.includes(text), false, `🔴 ${item.module}: "${text}" must never reach a request line, got "${sent}"`);
      assert.equal(supportLineTextAllowed(sent), true, `🔴 ${item.module}: "${sent}" still carries money or an HR ID`);
      assert.equal(sent.includes("Test Pharmacy One"), false, "🔴 a customer's name never reaches a request line");
    }
  }

  // The port keeps the latest ten; one message shows the first five of them, newest first as the page lists them.
  const many = Array.from({ length: 14 }, (_unused, index) => request({ id: `leave:vac-${index}`, title: `Annual Vacation · ${index + 1} days` }));
  const kept = supportLatestRequestLines(many);
  assert.equal(SUPPORT_REQUESTS_KEPT, 10);
  assert.equal(kept.length, SUPPORT_REQUESTS_KEPT, "the port hands over at most ten");
  assert.equal(kept[0]?.title, "Annual Vacation · 1 days", "the page's own order is kept");
  const message = supportRequestLines(kept).split("\n");
  assert.equal(message.length, SUPPORT_REQUESTS_SHOWN, "one message lists five; the page behind the link holds the rest");
  assert.equal(message[0], "• Annual Vacation · 1 days — Pending Manager (2026-12-01)");
  assert.equal(supportRequestLines([{ status: "Approved", submittedOn: null, title: "Weekly plan" }]), "• Weekly plan — Approved", "a request with no day prints none");
  assert.equal(supportRequestLines([]), "");
}

function stranded(over: Partial<SupportStrandedRequest> = {}): SupportStrandedRequest {
  return { actorHrId: "ZZ-9100", actorName: "Test Approver One", actorRole: "approver", module: "vacation", requestKey: "vac-mine", ...over };
}

function testWhichRequestIsStuck() {
  const order = request({ id: "direct_order:do-mine", module: "direct_order", statusLabel: "Awaiting Manager", title: "Direct order · Test Product One → Test Pharmacy One" });
  const mine = [order, request()];

  assert.equal(supportWaitsOnAnApprover([]), false);
  assert.equal(supportWaitsOnAnApprover([request({ statusLabel: "Approved", statusTone: "approved" })]), false, "a decided request waits on nobody, so the detector is not asked");
  assert.equal(supportWaitsOnAnApprover([request({ statusLabel: "Returned", statusTone: "returned" })]), false, "a request sent back waits on the person themself");
  assert.equal(supportWaitsOnAnApprover([request({ id: "excuse:ex-1", module: "excuse" })]), false, "the detector judges leave and direct orders; an excuse is not asked about");
  assert.equal(supportWaitsOnAnApprover([request()]), true);
  assert.equal(supportWaitsOnAnApprover([order]), true);

  assert.deepEqual(supportStuckRequest(mine, [stranded()]), { title: "Annual Vacation · 3 days", waitingOn: "Test Approver One" });
  assert.deepEqual(
    supportStuckRequest(mine, [stranded({ module: "direct-order", requestKey: "do-mine" })]),
    { title: "Direct order · Test Product One", waitingOn: "Test Approver One" },
    "🔴 the stuck request is named as its line is — never with the pharmacy",
  );
  assert.equal(supportStuckRequest(mine, []), null);
  assert.equal(supportStuckRequest(mine, [stranded({ requestKey: "vac-other" })]), null, "🔴 somebody else's stranded request is never this person's");
  assert.equal(supportStuckRequest(mine, [stranded({ actorRole: "requester" })]), null, "a request waiting on its own requester is not waiting on an approver");
  assert.equal(supportStuckRequest(mine, [stranded({ module: "direct-order" })]), null, "the same id in another module is another request");
  assert.equal(supportStuckRequest(mine, [stranded({ module: "marketing" })]), null, "a marketing request is on nobody's My requests list, so it is never matched");
  assert.deepEqual(
    supportStuckRequest(mine, [stranded({ actorName: "zz-9100" })]),
    { title: "Annual Vacation · 3 days", waitingOn: null },
    "🔴 when the record holds no name the detector falls back to the HR ID — that is handed over as no name, never as the ID",
  );
  assert.deepEqual(
    supportStuckRequest(mine, [stranded(), stranded({ actorName: "Test Approver Two", module: "direct-order", requestKey: "do-mine" })]),
    { title: "Direct order · Test Product One", waitingOn: "Test Approver Two" },
    "with two stuck, the first on the person's own list is the one named",
  );
}

async function testTheDetectorIsAskedAboutOnePerson() {
  const at = "2026-11-20T08:00:00.000Z";
  const standIn: StandIn = {
    tables: {
      direct_order_approval_steps: [
        { approver_hr_id: "ZZ-9100", id: "do-step-1", request_id: "do-mine", status: "pending", step_order: 1 },
        { approver_hr_id: "ZZ-9100", id: "do-step-2", request_id: "do-other", status: "pending", step_order: 1 },
      ],
      direct_order_requests: [
        { id: "do-mine", requester_hr_id: "zz-9001", status: "pending_approval", updated_at: at },
        { id: "do-other", requester_hr_id: "ZZ-9002", status: "pending_approval", updated_at: at },
      ],
      employees: [
        { employment_status: "active", full_name: "Test Person One", hr_id: "ZZ-9001" },
        { employment_status: "active", full_name: "Test Person Two", hr_id: "ZZ-9002" },
        { employment_status: "resigned", full_name: "Test Approver One", hr_id: "ZZ-9100" },
      ],
      marketing_request_approval_steps: [{ assigned_hr_id: "ZZ-9100", id: "mk-step-1", is_cc: false, request_id: "mk-other", status: "current" }],
      marketing_requests: [{ id: "mk-other", requester_hr_id: "ZZ-9002", status: "in_review", updated_at: at }],
      v2_vacation_approval_steps: [
        { approver_hr_id: "ZZ-9100", id: "vac-step-1", request_id: "vac-mine", status: "pending", step_order: 1 },
        { approver_hr_id: "ZZ-9100", id: "vac-step-2", request_id: "vac-other", status: "pending", step_order: 1 },
      ],
      v2_vacation_requests: [
        { employee_hr_id: "ZZ-9001", id: "vac-mine", status: "pending_manager", updated_at: at },
        { employee_hr_id: "ZZ-9002", id: "vac-other", status: "pending_manager", updated_at: at },
      ],
    },
  };
  const keyOf = (found: { module: string; requestKey: string }) => `${found.module}:${found.requestKey}`;
  const mine = [request(), request({ id: "direct_order:do-mine", module: "direct_order", statusLabel: "Awaiting Manager", title: "Direct order · Test Product One → Test Pharmacy One" })];

  // The real detector and the real database client, answered from memory by the house stand-in.
  const recorded = await withPostgrestStandIn(standIn, async (seen) => {
    // The control: read as the board reads it, the detector finds everybody's.
    const everyone = await findOrphanedRequests();
    assert.deepEqual(everyone.map(keyOf).sort(), ["direct-order:do-mine", "direct-order:do-other", "marketing:mk-other", "vacation:vac-mine", "vacation:vac-other"]);
    const askedForEveryone = seen.length;

    // Asked about one person — every spelling of their HR ID — it reads only their requests, and still decides them itself.
    const keys = hrIdLookupKeys("ZZ-9001");
    assert.deepEqual([...keys].sort(), ["ZZ-9001", "zz-9001"]);
    const own = await findOrphanedRequests(supportOwnRequestsClient(getSupabaseAdmin() as unknown as SupportReadClient, keys) as unknown as SupabaseClient);
    assert.deepEqual(own.map(keyOf).sort(), ["direct-order:do-mine", "vacation:vac-mine"], "🔴 only the person's own requests are read, in whichever case their HR ID was stored");

    const asked = seen.slice(askedForEveryone);
    const requesterFilters = (table: string, column: string) => asked.filter((entry) => entry.table === table).map((entry) => entry.params.get(column));
    for (const [table, column] of [
      ["direct_order_requests", "requester_hr_id"],
      ["marketing_requests", "requester_hr_id"],
      ["v2_vacation_requests", "employee_hr_id"],
    ] as const) {
      const filters = requesterFilters(table, column);
      assert.equal(filters.length > 0, true, `${table} is still read`);
      for (const filter of filters) assert.match(filter ?? "", /^in\.\(.*ZZ-9001.*\)$/, `🔴 every read of ${table} is narrowed to the person's own HR ID`);
      for (const entry of asked.filter((candidate) => candidate.table === table)) assert.match(entry.params.get("status") ?? "", /^not\.in\./, "the detector's own status rule still rides on the same read");
    }
    const employeeReads = asked.filter((entry) => entry.table === "employees");
    assert.equal(employeeReads.length > 0, true);
    assert.equal(employeeReads.some((entry) => entry.params.has("hr_id")), false, "the employee master is never narrowed — the approver is somebody else");
    assert.equal(asked.some((entry) => entry.table === "marketing_request_approval_steps"), false, "with no marketing request of their own, its steps are not read at all");
    assert.equal(asked.length <= askedForEveryone, true, "asking about one person never costs more reads than asking about everybody");
    assert.equal(seen.every((entry) => entry.kind === "read"), true, "🔴 the check only reads — it writes nothing");

    assert.deepEqual(supportStuckRequest(mine, own), { title: "Annual Vacation · 3 days", waitingOn: "Test Approver One" });
    assert.deepEqual(
      supportStuckRequest(mine, everyone),
      { title: "Annual Vacation · 3 days", waitingOn: "Test Approver One" },
      "🔴 the match to the person's own list is the guard: even an answer about everybody names only their own request",
    );
    assert.equal(supportStuckRequest([request({ id: "leave:vac-none" })], everyone), null);
  });
  assert.equal(outboundCalls(recorded).length, 0, "nothing leaves the machine");
}

function testTheProductManagersOfALine() {
  const offered = [
    { hrId: "ZZ-9201", role: "Product Manager" },
    { hrId: "ZZ-9202", role: "Training Manager" },
    { hrId: "ZZ-9203", role: "Group Product Manager" },
    { hrId: "zz-9201", role: "Product Manager" },
    { hrId: "ZZ-9204", role: "Marketing Manager" },
    { hrId: "ZZ-9205", role: "District Manager" },
    { hrId: "  ", role: "Product Manager" },
  ];
  assert.deepEqual(
    supportProductManagersOnly(offered).map((person) => person.hrId),
    ["ZZ-9201", "ZZ-9203", "ZZ-9204"],
    "🔴 product and medical knowledge belong to the Product Manager, never the Training Manager — and each person is named once",
  );
  assert.deepEqual(supportProductManagersOnly([{ hrId: "ZZ-9202", role: "Training Manager" }]), [], "a line offered only the Training Manager has no Product Manager on record");

  assert.deepEqual(
    supportLinesOf([
      { lineCode: "line-one", lineName: "Test Line One" },
      { lineCode: "line-one", lineName: " test line one " },
      { lineCode: null, lineName: null },
      { lineCode: "line-two", lineName: "Test Line Two" },
    ]),
    [
      { lineCode: "line-one", lineName: "Test Line One" },
      { lineCode: "line-two", lineName: "Test Line Two" },
    ],
  );
  assert.deepEqual(supportLinesOf([]), [], "somebody with no seat has no line, and so no Product Manager to name");

  const employees = [
    { employment_status: "active", full_name: "Test Manager One", hr_id: "zz-9201", nickname: null },
    { employment_status: "on_leave", full_name: "Test Manager Three", hr_id: "ZZ-9203", nickname: "Test Nickname Three" },
    { employment_status: "resigned", full_name: "Test Manager Four", hr_id: "ZZ-9204", nickname: null },
    { employment_status: "active", full_name: "   ", hr_id: "ZZ-9206", nickname: null },
    { employment_status: "active", full_name: "Test Manager One", hr_id: "ZZ-9207", nickname: null },
  ];
  const people = [{ hrId: "ZZ-9201" }, { hrId: "ZZ-9203" }, { hrId: "ZZ-9204" }, { hrId: "ZZ-9205" }, { hrId: "ZZ-9206" }, { hrId: "ZZ-9207" }];
  const names = supportActiveNames(people, employees);
  assert.deepEqual(names, ["Test Manager One", "Test Nickname Three"], "🔴 only somebody still employed is named, by the name the company shows, each name once");
  assert.equal(names.join(" ").includes("ZZ-"), false, "🔴 somebody with no record or no name is left out — an HR ID is never sent in a name's place");
  assert.deepEqual(supportActiveNames(people, []), []);

  assert.equal(supportManagerLines(["Test Manager One", " Test Manager One ", "", "Test Manager Two"]), "• Test Manager One\n• Test Manager Two", "a name is listed once, however it was spaced");
  assert.equal(supportManagerLines([]), "");
}

export async function runSupportBotSelfServiceTests(): Promise<void> {
  testALockAndATemporaryPassword();
  testALeaveBalanceAsAPersonReadsIt();
  testARequestLineNeverCarriesMoneyOrAnotherPerson();
  testWhichRequestIsStuck();
  await testTheDetectorIsAskedAboutOnePerson();
  testTheProductManagersOfALine();
}
