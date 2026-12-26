import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { countAwaitingMyActionItems } from "../src/lib/action-center/service.ts";
import { badgeCountsBrowserKey, badgeCountsViewerKey } from "../src/lib/approvals-hub/badge-counts-cache.ts";
import { getPlanAwaitingBadge, getVacationApprovalsForResponder, getVacationAwaitingBadge } from "../src/lib/approvals-hub/service.ts";
import { createAccessContext, type AccessContext, type PhoenixRole } from "../src/lib/auth/permissions.ts";
import { countOpenDeductionsDisputes } from "../src/lib/deductions/comments.ts";
import { getMarketingApproverBadge } from "../src/lib/marketing-requests/service.ts";
import { BADGE_MEMORY_MAX_AGE_MS, BADGE_MEMORY_STORAGE_KEY, recallBadges, rememberBadges } from "../src/lib/nav-badge-memory.ts";
import { showRememberedNavBadges, subscribeNavBadge, _resetNavBadgeChannels } from "../src/lib/nav-badge-store.ts";
import { stripComments } from "./support/comment-strip.ts";
import { withPostgrestStandIn, type Row, type Seen } from "./support/postgrest-stand-in.ts";

/**
 * 26 Dec 2026, "Speed up menu numbers". Every question the menu numbers ask is answered by the database in
 * under a millisecond; what took 1.4 s was asking them one after another, and loading the whole staff list
 * and the whole leave history to count the few requests still open. These run the REAL counts on the shared
 * stand-in: the same numbers, in fewer steps, and never a number that belongs to somebody else.
 */

const access = (hrId: string, role: PhoenixRole): AccessContext => createAccessContext({ hrId, loginId: hrId.toLowerCase(), role, source: "session" });
const MANAGER = access("DM-7", "District Manager");
const OTHER_MANAGER = access("DM-8", "District Manager");
const REP = access("MR-41", "Medical Rep");
const ADMIN = access("SA-1", "Super Admin");

const person = (hrId: string, managerHrId: string | null, title: string): Row => ({
  employment_status: "active",
  full_name: `Stand-in ${hrId}`,
  hire_date: "2024-01-15",
  hr_id: hrId,
  id: `00000000-0000-4000-8000-0000000000${hrId.replace(/\D/g, "").padStart(2, "0")}`,
  job_title: title,
  manager_hr_id: managerHrId,
});

const step = (requestId: string, key: string, order: number, approver: string, status = "pending"): Row => ({
  approver_hr_id: approver,
  approver_user_id: null,
  created_at: "2026-11-10T08:00:00+00:00",
  decided_at: null,
  decision_comment: null,
  id: `${requestId}-${key}`,
  overridden_at: null,
  overridden_by_hr_id: null,
  request_id: requestId,
  status,
  step_key: key,
  step_order: order,
});

function request(id: string, employeeHrId: string, overrides: Row, steps: Row[]): Row {
  return {
    created_at: `2026-11-10T08:00:0${id.slice(-1)}+00:00`,
    day_part: "full_day",
    duration_days: 2,
    employee_hr_id: employeeHrId,
    employee_name: `Stand-in ${employeeHrId}`,
    end_date: "2026-12-02",
    id,
    payment_status: "paid",
    request_code: id,
    start_date: "2026-12-01",
    status: "pending_manager",
    updated_at: "2026-11-10T08:00:00+00:00",
    vacation_type: "annual",
    ...overrides,
    // PostgREST embeds a request's steps under the name the read gives them.
    approval_steps: steps,
  };
}

/** Six open requests and two finished ones, each one a case the leave number has to get right. */
function leaveTables(): Record<string, Row[]> {
  const requests = [
    // The manager's own turn.
    request("req-1", "MR-41", { manager_hr_id: "DM-7" }, [step("req-1", "direct_manager", 1, "DM-7"), step("req-1", "hr", 4, "SA-1")]),
    // His step is there, but the one before it is still open: not his turn, so not in the number.
    request("req-2", "MR-42", { manager_hr_id: "DM-8" }, [step("req-2", "direct_manager", 1, "DM-8"), step("req-2", "manager_of_manager", 2, "DM-7")]),
    // Outside his team, and still his turn: he is named on the step.
    request("req-3", "MR-42", { manager_hr_id: "DM-7" }, [step("req-3", "direct_manager", 1, "DM-7")]),
    // Sick leave decides side by side; his turn on his own team.
    request("req-4", "MR-41", { manager_hr_id: "DM-7", vacation_type: "sick" }, [step("req-4", "direct_manager", 1, "DM-7"), step("req-4", "hr", 4, "SA-1")]),
    // Waiting on HR.
    request("req-5", "MR-42", { status: "pending_hr" }, [step("req-5", "direct_manager", 1, "DM-8", "approved"), step("req-5", "hr", 4, "SA-1")]),
    // A sick leave of somebody outside his team, his name stored on it: his page does not list it, so no number.
    request("req-8", "MR-42", { manager_hr_id: "DM-7", vacation_type: "sick" }, [step("req-8", "direct_manager", 1, "DM-7")]),
    // Finished. A step left pending on a finished request asks nobody for anything.
    request("req-6", "MR-41", { status: "approved" }, [step("req-6", "direct_manager", 1, "DM-7")]),
    request("req-7", "MR-41", { status: "cancelled" }, [step("req-7", "direct_manager", 1, "DM-7")]),
  ];
  return {
    employees: [
      person("SA-1", null, "HR Manager"),
      person("DM-7", "SA-1", "District Manager"),
      person("DM-8", "SA-1", "District Manager"),
      person("MR-41", "DM-7", "Medical Representative"),
      person("MR-42", "DM-8", "Medical Representative"),
    ],
    v2_vacation_approval_steps: requests.flatMap((row) => row.approval_steps as Row[]),
    v2_vacation_requests: requests,
  };
}

const reads = (seen: Seen[], table: string) => seen.filter((entry) => entry.kind === "read" && entry.table === table);

async function theLeaveNumberIsRightInOneQuestion(): Promise<void> {
  const counts = new Map<string, number>();
  for (const [name, viewer, expected] of [
    ["the manager", MANAGER, 3],
    ["the other manager", OTHER_MANAGER, 1],
    ["the rep", REP, 0],
    ["the Super Admin", ADMIN, 2],
  ] as const) {
    await withPostgrestStandIn({ tables: leaveTables() }, async (seen) => {
      const badge = await getVacationAwaitingBadge(viewer);
      assert.equal(badge.available, true);
      assert.equal(badge.count, expected, `${name} has ${expected} waiting, got ${badge.count}`);
      counts.set(name, badge.count);
      assert.equal(reads(seen, "v2_vacation_requests").length, 1, `${name}: the open requests are asked for once`);
      assert.match(
        reads(seen, "v2_vacation_requests")[0].params.get("status") ?? "",
        /^in\.\(needs_assignment,pending_manager,pending_hr\)$/,
        "RED the whole leave history is read to count the open requests",
      );
      assert.equal(reads(seen, "v2_vacation_approval_steps").length, 0, `RED ${name}: the steps come with the requests, not after them`);
      if (viewer === REP || viewer === ADMIN) {
        assert.equal(reads(seen, "employees").length, 0, `RED ${name} waits for the whole staff list, which decides nothing here`);
      }
    });
  }
  // The number is never more than the page lists: the manager's page, read the long way, over the same rows.
  await withPostgrestStandIn({ tables: leaveTables() }, async () => {
    const { awaiting } = await getVacationApprovalsForResponder(MANAGER);
    const listed = awaiting.map((row) => row.id).sort();
    assert.ok(listed.length >= (counts.get("the manager") ?? 0), "the page lists everything the number counts");
    assert.ok(!listed.includes("req-8"), "and the one the number leaves out is not on the page either");
    for (const id of ["req-1", "req-3", "req-4"]) assert.ok(listed.includes(id), `the page lists ${id}, which the number counts`);
  });
}

/**
 * Runs `body` with every read of `tables` held until ALL of them have been asked for. Asked one after another,
 * the first is never answered, the wait runs out, and the answer is false.
 */
async function askedTogether(tables: readonly string[], body: () => Promise<void>): Promise<boolean> {
  const answer = globalThis.fetch;
  const asked = new Set<string>();
  let gaveUp = false;
  let release: () => void = () => {};
  const all = new Promise<void>((resolve) => { release = resolve; });
  const timer = setTimeout(() => { gaveUp = true; release(); }, 1_500);
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const table = new URL(input instanceof Request ? input.url : String(input)).pathname.split("/").pop() ?? "";
    if (tables.includes(table)) {
      asked.add(table);
      if (asked.size === tables.length) release();
      await all;
    }
    return answer(input, init);
  }) as typeof fetch;
  try {
    await body();
  } finally {
    clearTimeout(timer);
    globalThis.fetch = answer;
  }
  return !gaveUp;
}

async function theMarketingNumberAsksTogether(): Promise<void> {
  const gating = (requestId: string, sequence: number): Row => ({
    assigned_hr_id: "DM-7", created_at: "2026-12-01T08:00:00+00:00", is_cc: false, request_id: requestId, sequence, status: "current",
    step_code: "dm_approval", updated_at: "2026-12-20T08:00:00+00:00", workflow_step_id: 5,
  });
  const tables = (): Record<string, Row[]> => ({
    fake_location_request_holds: [{ id: "h1", marketing_request_id: "m-3", outcome: null }],
    marketing_request_approval_steps: [gating("m-1", 1), gating("m-2", 1), gating("m-3", 1)],
    marketing_request_events: [{ kind: "step_opened", occurred_at: "2026-12-01T08:00:00+00:00", request_id: "m-1", step_sequence: 1 }],
    marketing_requests: [{ id: "m-1", status: "pending_approval" }, { id: "m-2", status: "approved" }, { id: "m-3", status: "pending_approval" }],
    marketing_workflow_steps: [{ default_sla_days: 2, id: 5, step_code: "dm_approval" }],
  });
  await withPostgrestStandIn({ tables: tables() }, async () => {
    const together = await askedTogether(
      ["marketing_request_events", "marketing_requests", "fake_location_request_holds", "marketing_workflow_steps"],
      async () => {
        assert.deepEqual(await getMarketingApproverBadge(MANAGER), { count: 1, overdue: true }, "one live, one finished, one on hold");
      },
    );
    assert.ok(together, "RED the marketing number asks its four questions one after another");
  });
  // A refinement that cannot be read never costs the count.
  await withPostgrestStandIn(
    { failReads: { marketing_request_events: { body: { code: "XX000", message: "stand-in failure" }, status: 400 } }, tables: tables() },
    async () => assert.equal((await getMarketingApproverBadge(MANAGER)).count, 1, "the opening dates failed, the count stands"),
  );
  await withPostgrestStandIn(
    { failReads: { marketing_requests: { body: { code: "XX000", message: "stand-in failure" }, status: 400 } }, tables: tables() },
    async () => { await assert.rejects(getMarketingApproverBadge(MANAGER), "a count that cannot be read is a failure, never a 0"); },
  );
}

async function theDisputeNumberAsksTogether(): Promise<void> {
  const comment = (id: string, candidate: string, role: string, at: string): Row => ({ author_role: role, candidate_id: candidate, created_at: at, id });
  const tables = {
    deductions_comments: [
      comment("c1", "k-1", "Medical Rep", "2026-12-10T08:00:00+00:00"),
      comment("c2", "k-2", "Medical Rep", "2026-12-10T08:00:00+00:00"),
      comment("c3", "k-3", "Medical Rep", "2026-12-10T08:00:00+00:00"),
      comment("c4", "k-4", "Super Admin", "2026-12-10T08:00:00+00:00"),
    ],
    deductions_publication_lines: ["k-1", "k-2", "k-4"].map((id) => ({ candidate_id: id, line_status: "active" })),
    // k-2 was decided after its last line; k-3 was withdrawn from the payslip, so its event is never looked at.
    dispute_case_events: ["k-2", "k-3"].map((ref) => ({ case_kind: "deduction", case_ref: ref, created_at: "2026-12-11T08:00:00+00:00", event_type: "decided", id: `e-${ref}` })),
  };
  await withPostgrestStandIn({ tables }, async () => {
    let waiting = -1;
    const together = await askedTogether(["deductions_publication_lines", "dispute_case_events"], async () => { waiting = await countOpenDeductionsDisputes(); });
    assert.equal(waiting, 1, "one dispute is still waiting: the others are decided, withdrawn or already answered");
    assert.ok(together, "RED the decisions wait for the payslip lines");
  });
}

async function aNumberNeverWaitsForNamesItDoesNotShow(): Promise<void> {
  await withPostgrestStandIn({ tables: { ...leaveTables(), employee_plan_headers: [] } }, async (seen) => {
    const badge = await getPlanAwaitingBadge(ADMIN);
    assert.equal(badge.count, 0);
    assert.equal(reads(seen, "employees").length, 0, "RED the plans number loads the staff list for names it never shows");
  });
  await withPostgrestStandIn(
    { tables: { ...leaveTables(), contract_renewal_requests: [], employee_resignations: [{ employee_hr_id: "MR-41", exit_status: null, status: "submitted" }] } },
    async () => {
      assert.equal(await countAwaitingMyActionItems(ADMIN, "admin"), 1, "a company reader still counts every open resignation");
      assert.equal(await countAwaitingMyActionItems(MANAGER, "admin"), 1, "a manager counts his own team's");
      assert.equal(await countAwaitingMyActionItems(OTHER_MANAGER, "admin"), 0, "and never another team's");
    },
  );
}

const flush = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));
const LEAVE = "/api/approvals/vacation/pending-count";
const HUB = "/api/approvals-hub/pending-count";
const HELD = "/api/approvals/owner-queues/pending-count?queue=held-emails";

/** A browser with a store of its own; everything it replaces is put back. */
async function withBrowser(body: (kept: Map<string, string>, notices: string[]) => Promise<void>): Promise<void> {
  const g = globalThis as unknown as Record<string, unknown>;
  const names = ["window", "document", "fetch", "Notification"] as const;
  const saved = names.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
  const kept = new Map<string, string>();
  const notices: string[] = [];
  class FakeNotification {
    static permission = "granted";
    constructor(title: string) { notices.push(title); }
  }
  const localStorage = { getItem: (key: string) => kept.get(key) ?? null, removeItem: (key: string) => void kept.delete(key), setItem: (key: string, value: string) => void kept.set(key, value) };
  for (const [name, value] of [
    ["window", { localStorage, Notification: FakeNotification }],
    ["document", { addEventListener() {}, removeEventListener() {}, visibilityState: "visible" }],
    ["Notification", FakeNotification],
  ] as const) Object.defineProperty(globalThis, name, { configurable: true, value, writable: true });
  _resetNavBadgeChannels();
  try {
    await body(kept, notices);
  } finally {
    _resetNavBadgeChannels();
    for (const [name, descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete g[name];
    }
  }
}

function pulseAnswers(body: Record<string, unknown>): () => void {
  let release: () => void = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  (globalThis as unknown as Record<string, unknown>).fetch = () => held.then(() => ({ json: () => Promise.resolve(body), status: 200 }));
  return release;
}

async function aPageOpensWithItsLastNumbers(): Promise<void> {
  await withBrowser(async (kept, notices) => {
    // The first page: no numbers until the answer, which is then kept for the person it names.
    let answer = pulseAnswers({ badges: { hub: { count: 2 }, ownerHeldEmails: { count: 0, unavailable: true }, vacation: { count: 3, overdue: true } }, badgesViewer: "me" });
    let heard: Array<number | null> = [];
    let stop = subscribeNavBadge(LEAVE, (count) => heard.push(count));
    showRememberedNavBadges("me");
    await flush();
    assert.deepEqual(heard, [], "nothing is kept yet, so nothing is shown");
    answer();
    await flush();
    await flush();
    assert.deepEqual(heard, [3]);
    assert.ok(kept.has(BADGE_MEMORY_STORAGE_KEY), "RED the answer is not kept for the next page");
    stop();
    _resetNavBadgeChannels();

    // The next page: the kept numbers at once, before anything has been answered.
    answer = pulseAnswers({ badges: { hub: { count: 2 }, vacation: { count: 4, overdue: false } }, badgesViewer: "me" });
    heard = [];
    const late: Array<number | null> = [];
    const heldEmails: Array<number | null> = [];
    stop = subscribeNavBadge(LEAVE, (count, overdue) => { heard.push(count); if (count === 3) assert.equal(overdue, true, "the late colour is kept too"); });
    showRememberedNavBadges("me");
    assert.deepEqual(heard, [3], "RED the page waits for the server before showing a number it already had");
    const stopLate = subscribeNavBadge(HUB, (count) => late.push(count));
    const stopHeld = subscribeNavBadge(HELD, (count) => heldEmails.push(count));
    assert.deepEqual(late, [2], "a row drawn after that gets its kept number too");
    assert.deepEqual(heldEmails, [], "a count the server could not read is never kept");
    answer();
    await flush();
    await flush();
    assert.deepEqual(heard, [3, 4], "the real number replaces the kept one");
    assert.deepEqual(notices, [], "RED the kept number was used as a baseline and announced items as new");
    stop();
    stopLate();
    stopHeld();
    _resetNavBadgeChannels();

    // Somebody else on the same computer.
    pulseAnswers({ badges: {} });
    heard = [];
    stop = subscribeNavBadge(LEAVE, (count) => heard.push(count));
    showRememberedNavBadges("somebody-else");
    showRememberedNavBadges(null);
    assert.deepEqual(heard, [], "RED one person's numbers were shown to another");
    stop();
  });
}

async function whatIsKept(): Promise<void> {
  await withBrowser(async (kept) => {
    const now = 1_700_000_000_000;
    rememberBadges("me", { vacation: { count: 3 } }, now);
    assert.deepEqual(recallBadges("me", now + BADGE_MEMORY_MAX_AGE_MS), { vacation: { count: 3, overdue: false } });
    assert.equal(recallBadges("me", now + BADGE_MEMORY_MAX_AGE_MS + 1), null, "RED an old number is shown");
    assert.equal(recallBadges("me", now - 1), null, "a clock moved back proves nothing about its age");
    assert.equal(recallBadges("you", now), null);
    for (const broken of ["", "null", "{", "[]", '{"viewer":"me"}']) {
      kept.set(BADGE_MEMORY_STORAGE_KEY, broken);
      assert.equal(recallBadges("me", now), null, `a damaged entry shows nothing: ${broken}`);
    }
  });
  // A browser that refuses storage, and no browser at all.
  await withBrowser(async () => {
    Object.defineProperty(window, "localStorage", { get() { throw new Error("blocked"); } });
    rememberBadges("me", { vacation: { count: 3 } });
    assert.equal(recallBadges("me"), null);
  });
}

function whoseNumbersTheyAre(): void {
  const keys = [
    MANAGER, OTHER_MANAGER,
    createAccessContext({ hrId: "DM-7", loginId: "dm-7", role: "Regional Manager", source: "session" }),
    createAccessContext({ hrId: "DM-7", loginId: "dm-7", role: "District Manager", source: "session", seatView: { expiresAt: 1_900_000_000, ownerLoginId: "owner", personName: null } }),
    createAccessContext({ hrId: "DM-7", loginId: "dm-7", role: "District Manager", source: "session", testPersona: { loginId: "TEST-1", mirrorsHrId: "DM-7" } }),
  ].map(badgeCountsBrowserKey);
  assert.equal(new Set(keys).size, keys.length, "RED two viewers share one kept set of numbers");
  assert.ok(keys.every((key) => /^[0-9a-f]{24}$/.test(key ?? "")), "the browser holds a fingerprint, never an HR id, a role or a login");
  assert.equal(badgeCountsBrowserKey(createAccessContext({ source: "guest" })), null, "a guest is never remembered");
  assert.notEqual(badgeCountsBrowserKey(MANAGER), badgeCountsViewerKey(MANAGER));

  // Both shells name their viewer, and the pulse names whose answer it is — never on the all-zero fallback.
  const read = (path: string) => stripComments(readFileSync(new URL(`../${path}`, import.meta.url), "utf8")).replace(/\r\n/g, "\n");
  assert.match(read("src/components/layout/app-shell.tsx"), /<SessionSecurityGuard badgeViewer=\{badgeCountsBrowserKey\(access\)\} \/>/);
  assert.match(read("src/components/employee-portal/employee-portal-server-shell.tsx"), /badgeViewer=\{badgeCountsBrowserKey\(access\)\}/);
  assert.match(read("src/components/employee-portal/employee-portal-layout.tsx"), /<SessionSecurityGuard badgeViewer=\{badgeViewer\} \/>/);
  const route = read("app/api/auth/pulse/route.ts");
  assert.match(route, /badges: emptyBadgeCounts\(\), viewer: null/, "the zeros of a failed read are never kept");
  assert.match(route, /if \(badges\.viewer\) payload\.badgesViewer = badges\.viewer;/);
}

export async function runMenuNumbersSpeedTests(): Promise<void> {
  await theLeaveNumberIsRightInOneQuestion();
  await theMarketingNumberAsksTogether();
  await theDisputeNumberAsksTogether();
  await aNumberNeverWaitsForNamesItDoesNotShow();
  await aPageOpensWithItsLastNumbers();
  await whatIsKept();
  whoseNumbersTheyAre();
}
