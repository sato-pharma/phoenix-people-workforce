import assert from "node:assert/strict";

import { createAccessContext } from "../src/lib/auth/permissions.ts";
import { ApiError } from "../src/lib/http/api-errors.ts";
import { POST as decisionRoutePost } from "../app/api/vacations/requests/[id]/decision/route.ts";
import { PATCH as adminEditRoutePatch } from "../app/api/vacations/requests/[id]/route.ts";
import { collectUnpaidVacationCandidates } from "../src/lib/deductions/connectors/vacation.ts";
import { createVacationRequest, decideVacationRequest, resubmitVacationRequest } from "../src/lib/vacation/service.ts";
import {
  DEV_AUTH_ENV,
  RATE_LIMIT_ALLOWS,
  devAuthRequest,
  registryModuleRow,
  rpcCalls,
  withPostgrestStandIn,
  writesTo,
  type Row,
  type StandIn,
} from "./support/postgrest-stand-in.ts";

// REC-078 (phase 2): the leave approval decision, run — not read.
//
// decideVacationRequest is called the way the decision route calls it, against the shared in-memory
// PostgREST (tests/support/postgrest-stand-in.ts). The database function the decision writes through
// is played by the stand-in, so what is asserted is what the code SENDS and what it does with the
// answer:
//
//   1. An approver's step is decided and the request moved by ONE call (#333, F-HR-010): the step id,
//      the status the approver read, and the request's whole patch travel together to
//      phx_apply_vacation_step_decision, and no step row or request row is written on its own.
//   2. Sick leave's older parallel flow writes through the same single call.
//   3. A lost race answers 409, never a 500 and never "saved": the request moved since the approver
//      read it (40001), the approver's step was already decided (55000), or the function found no row.
//      Nothing else is written after a refusal — no event, no audit row, no notice.
//   4. The stalled-approver override decides the STALLED manager step, in that same single call, and
//      stores the System Administrator who answered (canonical HR id) on the step — never as if the
//      assigned approver had answered — with the transfer sentence and no approver's name.
//   5. Sick leave's final HR approval is final: its finality reads the step as it will be once the
//      call commits, so the request moves to approved with its balance in that call.
//   6. The decision ROUTE answers a lost race 409 with the conflict's own code, and a decision 200.
//   7. An admin edit form opened before a decision never undoes it (VAC-0930, 25 Dec 2026).
//   8. A returned request that comes back tells whoever must act, the second time too (26 Dec 2026).
//   9. Same-day leave sent from 11:00 is unpaid when it is sent, after the final approval, and on Deductions (31 Dec 2026).

const REQUEST_ID = "11111111-1111-4111-8111-111111111111";
const MANAGER_STEP = "22222222-2222-4222-8222-222222222222";
const HR_STEP = "33333333-3333-4333-8333-333333333333";
const SECOND_HR_STEP = "44444444-4444-4444-8444-444444444444";

const MANAGER = createAccessContext({ hrId: "DM-7", loginId: "dm.seven", role: "District Manager", source: "session" });

function requestRow(overrides: Row = {}): Row {
  return {
    balance_after_days: null,
    balance_before_days: null,
    created_at: "2026-11-10T08:00:00+00:00",
    day_part: "full_day",
    department_name: "Sales",
    duration_days: 2,
    employee_hire_date: "2024-01-15",
    employee_hr_id: "MR-41",
    employee_name: "Stand-in Rep",
    employee_work_email: "stand.in.rep@example.invalid",
    end_date: "2026-12-02",
    entitlement_days: 21,
    id: REQUEST_ID,
    line_name: "CNS",
    manager_decision: null,
    manager_decision_at: null,
    manager_decision_by_hr_id: null,
    manager_decision_comment: null,
    manager_hr_id: "DM-7",
    manager_name: "Stand-in Manager",
    manager_of_manager_hr_id: null,
    manager_of_manager_name: null,
    payment_status: "pending",
    period_end: null,
    period_start: null,
    request_code: "VAC-9001",
    start_date: "2026-12-01",
    status: "pending_manager",
    submitted_by_hr_id: "MR-41",
    unpaid_reason: null,
    updated_at: "2026-11-10T08:00:00+00:00",
    used_paid_days: null,
    vacation_type: "annual",
    ...overrides,
  };
}

function stepRow(id: string, stepKey: string, order: number, approver: string): Row {
  return {
    approver_hr_id: approver,
    approver_user_id: null,
    created_at: "2026-11-10T08:00:00+00:00",
    decided_at: null,
    decision_comment: null,
    id,
    overridden_at: null,
    overridden_by_hr_id: null,
    request_id: REQUEST_ID,
    status: "pending",
    step_key: stepKey,
    step_order: order,
  };
}

const APPROVERS = ["District Manager", "Regional Manager", "National Sales Manager", "Super Admin"];

function tables(request: Row = requestRow()): Record<string, Row[]> {
  return {
    // The vacation engine's registry module (legacy key `leave_requests`), as much of it as these
    // decisions pass through. It fails closed on a missing row, so it is seeded, never assumed.
    workflow_registry_modules: [
      registryModuleRow("leave_requests", [
        { from: ["pending_manager"], key: "manager_approve", roles: APPROVERS, to: "pending_hr" },
        { from: ["pending_manager"], key: "manager_reject", roles: APPROVERS, to: "rejected" },
        { from: ["pending_hr"], key: "hr_approve", roles: ["Super Admin"], to: "approved" },
        { from: ["pending_hr"], key: "hr_reject", roles: ["Super Admin"], to: "rejected" },
        { from: ["pending_manager"], key: "manager_return", roles: APPROVERS, to: "returned" },
        { from: ["pending_hr"], key: "hr_return", roles: ["Super Admin"], to: "returned" },
      ]),
    ],
    v2_vacation_approval_steps: [
      stepRow(MANAGER_STEP, "direct_manager", 1, "DM-7"),
      stepRow(HR_STEP, "hr", 4, "B-10"),
      stepRow(SECOND_HR_STEP, "hr", 4, "B-11"),
    ],
    v2_vacation_requests: [request],
  };
}

/** The database function, played faithfully: lock, compare the status, decide the step, close the HR siblings, patch. */
function applyStepDecision(standIn: StandIn, args: Record<string, unknown>) {
  const request = standIn.tables.v2_vacation_requests.find((row) => row.id === args.p_request_id);
  if (!request || request.status !== args.p_expected_status) {
    return { body: { code: "40001", details: null, hint: null, message: "Vacation request was updated by another user. Refresh and try again." }, status: 400 };
  }
  const step = standIn.tables.v2_vacation_approval_steps.find((row) => row.id === args.p_step_id);
  if (!step || step.status !== "pending") {
    return { body: { code: "55000", details: null, hint: null, message: "This vacation approval step was already decided." }, status: 400 };
  }
  Object.assign(step, { decided_at: args.p_now, decision_comment: args.p_decision_comment, status: args.p_step_status });
  if (step.step_key === "hr") {
    for (const sibling of standIn.tables.v2_vacation_approval_steps) {
      if (sibling.step_key === "hr" && sibling.status === "pending" && sibling.id !== step.id) sibling.status = args.p_step_status;
    }
  }
  Object.assign(request, args.p_request_patch as Row);
  return structuredClone(request);
}

const refusal = (code: string, message: string) => () => ({ body: { code, details: null, hint: null, message }, status: 400 });

const isConflict = (error: unknown) => error instanceof ApiError && error.status === 409 && error.code === "vacation_decision_conflict";

/**
 * An edit form sends back the status it was opened on. VAC-0930: approved at 15:36:31, a form opened before
 * that saved a new type at 15:36:39, and the request went back to "pending HR" with every step decided.
 */
async function runAdminEditKeepsDecisionCases(): Promise<void> {
  const HR_DECIDED = { hr_decision: "approved", hr_decision_at: "2026-12-04T13:36:31+00:00", hr_decision_by_hr_id: "B-10", hr_decision_comment: null };
  const MANAGER_DECIDED = { manager_decision: "approved", manager_decision_at: "2026-12-03T12:18:28+00:00", manager_decision_by_hr_id: "DM-7", manager_decision_comment: null };
  const decisionOf = (row: Row) => Object.fromEntries(Object.keys({ ...HR_DECIDED, ...MANAGER_DECIDED }).map((key) => [key, row[key] ?? null]));
  const formOf = (row: Row) => ({ dayPart: row.day_part, employeeHrId: row.employee_hr_id, endDate: row.end_date, notes: "At the dentist", startDate: row.start_date, vacationType: "annual" });

  /** The admin presses Save; what the request holds after, and what came back. */
  async function save(request: Row, form: Row) {
    const seeded = tables(request);
    seeded.employees = [{ employment_status: "active", full_name: "Stand-in Rep", hire_date: "2024-01-15", hr_id: "MR-41", id: "55555555-5555-4555-8555-555555555555", job_title: "Medical Representative" }];
    seeded.workflow_registry_modules = [registryModuleRow("leave_requests", [{ from: ["pending_manager", "pending_hr", "approved", "rejected"], key: "admin_update", roles: ["Super Admin"], to: "unchanged" }])];
    const standIn: StandIn = { rpc: { ...RATE_LIMIT_ALLOWS }, tables: seeded };
    let answer = { body: {} as { message?: string }, status: 0 };
    let requestWrites = 0;
    await withPostgrestStandIn(standIn, async (seen) => {
      const response = await adminEditRoutePatch(
        devAuthRequest("PATCH", `/api/vacations/requests/${REQUEST_ID}`, { hrId: "B-10", role: "Super Admin" }, { ...formOf(request), ...form }),
        { params: Promise.resolve({ id: REQUEST_ID }) },
      );
      answer = { body: (await response.json()) as { message?: string }, status: response.status };
      requestWrites = writesTo(seen, "v2_vacation_requests").length;
    }, { env: DEV_AUTH_ENV });
    return { answer, requestWrites, row: standIn.tables.v2_vacation_requests[0] };
  }

  const approved = requestRow({ ...HR_DECIDED, ...MANAGER_DECIDED, notes: "At the dentist", status: "approved", vacation_type: "other" });
  const late = await save(approved, { openedStatus: "pending_hr", status: "pending_hr" });
  assert.equal(late.answer.status, 200, `the type change is saved — got ${late.answer.status} ${JSON.stringify(late.answer.body)}`);
  assert.equal(late.row.vacation_type, "annual", "what the admin did change is saved");
  assert.equal(late.row.status, "approved", "HEADLINE (VAC-0930): a form opened before the approval never puts the request back to waiting");
  assert.deepEqual(decisionOf(late.row), { ...HR_DECIDED, ...MANAGER_DECIDED }, "and who approved it, and when, stays as it was");

  const clash = await save(approved, { openedStatus: "pending_hr", status: "rejected" });
  assert.notEqual(clash.answer.status, 200, "a status chosen over one the admin never saw is refused");
  assert.match(String(clash.answer.body.message), /it is now "Approved"\. Nothing was saved/, "in words that name what the request is now");
  assert.equal(clash.requestWrites, 0);
  assert.equal(clash.row.status, "approved");

  // A request edited while it waits: the manager's approval stays the manager's.
  const waiting = requestRow({ ...MANAGER_DECIDED, notes: "At the dentist", status: "pending_hr", vacation_type: "other" });
  const edited = await save(waiting, { openedStatus: "pending_hr", status: "pending_hr" });
  assert.equal(edited.row.status, "pending_hr");
  assert.equal(edited.row.manager_decision_by_hr_id, "DM-7", "an edit of the type never signs the manager's approval with the admin's name");
  assert.equal(edited.row.manager_decision_at, MANAGER_DECIDED.manager_decision_at);

  // A status the admin did choose is saved as his, from the form and from a script that names no opened status.
  for (const form of [{ openedStatus: "pending_hr", status: "approved" }, { status: "approved" }]) {
    const chosen = await save(waiting, form);
    assert.equal(chosen.row.status, "approved", `a chosen status is saved: ${JSON.stringify(chosen.answer)}`);
    assert.equal(chosen.row.hr_decision_by_hr_id, "B-10");
  }
  const undone = await save(approved, { openedStatus: "approved", status: "returned" });
  assert.equal(undone.row.status, "returned", "he can still take an approval back on purpose");
  assert.equal(undone.row.hr_decision, null);
}

/**
 * A request that is returned can pass the same step twice. A stored notice is never sent again under the
 * same key, so each decision's notice carries its own time; and a third manager is named by his step only.
 */
async function runReturnedRequestNoticeCases(): Promise<void> {
  const signIn = (hrId: string, role: "Medical Rep" | "Regional Manager" | "National Sales Manager" | "Super Admin") =>
    createAccessContext({ hrId, loginId: hrId.toLowerCase(), role, source: "session" });
  const employee = signIn("MR-41", "Medical Rep");
  const step = {
    first: stepRow(MANAGER_STEP, "direct_manager", 1, "DM-7"),
    second: stepRow(SECOND_HR_STEP, "manager_of_manager", 2, "RM-8"),
    third: stepRow("55555555-5555-4555-8555-555555555555", "manager_level_3", 3, "NSM-9"),
    hr: stepRow(HR_STEP, "hr", 4, "B-10"),
  };
  const approved = (row: Row): Row => ({ ...row, status: "approved" });
  const office = (steps: Row[], overrides: Row = {}): StandIn => ({
    // Changed dates are checked against the public holidays: an empty calendar answers here.
    outbound: () => ({ body: { items: [] }, status: 200 }),
    rpc: { phx_apply_vacation_step_decision: (args, self) => applyStepDecision(self, args) },
    tables: {
      ...tables(requestRow({ employee_work_email: null, ...overrides })),
      app_auth_users: [{ hr_id: "B-10", is_active: true, login_id: "b-10", role: "Super Admin" }],
      employees: [{ employment_status: "active", full_name: "Stand-in Rep", hire_date: "2024-01-15", hr_id: "MR-41", id: "66666666-6666-4666-8666-666666666666", job_title: "Medical Representative" }],
      notification_deliveries: [],
      notification_events: [],
      v2_vacation_approval_steps: structuredClone(steps),
    },
  });
  const run = (standIn: StandIn, body: () => Promise<unknown>) =>
    withPostgrestStandIn(standIn, async () => void (await body()), { env: { GOOGLE_CALENDAR_API_KEY: "stand-in-calendar-key-never-sent" } });
  const times = (standIn: StandIn, type: string, hrId: string) =>
    standIn.tables.notification_events.filter((event) => event.event_type === type && event.employee_hr_id === hrId).length;
  const newDates = (day: string) => ({ edits: { endDate: day, startDate: day }, requestId: REQUEST_ID });

  // The manager approves, HR returns it, the dates change, and the manager approves again.
  const again = office([step.first, step.hr]);
  await run(again, () => decideVacationRequest(MANAGER, { decision: "approve", requestId: REQUEST_ID }));
  assert.equal(times(again, "manager_review:approve", "B-10"), 1, "HR is told the manager approved");
  await run(again, async () => {
    await decideVacationRequest(signIn("B-10", "Super Admin"), { decision: "return", requestId: REQUEST_ID });
    await resubmitVacationRequest(employee, newDates("2030-12-02"));
  });
  await run(again, () => decideVacationRequest(MANAGER, { decision: "approve", requestId: REQUEST_ID }));
  assert.equal(times(again, "manager_review:approve", "B-10"), 2, "HEADLINE: HR is told again when the manager approves the new dates");

  // The same on the way to the second manager: his turn comes twice.
  const chain = office([step.first, step.second, step.hr]);
  await run(chain, () => decideVacationRequest(MANAGER, { decision: "approve", requestId: REQUEST_ID }));
  await run(chain, async () => {
    await decideVacationRequest(signIn("RM-8", "Regional Manager"), { decision: "return", requestId: REQUEST_ID });
    await resubmitVacationRequest(employee, newDates("2030-12-09"));
  });
  await run(chain, () => decideVacationRequest(MANAGER, { decision: "approve", requestId: REQUEST_ID }));
  assert.equal(times(chain, "next_manager_review", "RM-8"), 2, "the second manager is told each time it is his turn");
  assert.equal(times(chain, "employee_step_approved", "MR-41"), 2, "and the employee each time it moves on");

  // The third manager returns it, and it comes back to him unchanged.
  const third = office([approved(step.first), approved(step.second), step.third, step.hr], { manager_decision: "approved", manager_of_manager_hr_id: "RM-8" });
  await run(third, async () => {
    await decideVacationRequest(signIn("NSM-9", "National Sales Manager"), { decision: "return", requestId: REQUEST_ID });
    await resubmitVacationRequest(employee, { requestId: REQUEST_ID });
  });
  assert.equal(times(third, "resubmit", "NSM-9"), 1, "HEADLINE: the third manager is told it came back to him");

  // It comes back to the second manager: the third is not told before his turn.
  const early = office([approved(step.first), step.second, step.third, step.hr], { manager_of_manager_hr_id: "RM-8", status: "returned" });
  await run(early, () => resubmitVacationRequest(employee, { requestId: REQUEST_ID }));
  assert.equal(times(early, "resubmit", "RM-8"), 1, "the second manager is told");
  assert.equal(times(early, "resubmit", "NSM-9"), 0, "the third is not told while the one below him still has it");
}

/** The whole program believes it is this moment, and the clock runs on from it: code that waits on time still ends. */
async function at<T>(moment: string, body: () => Promise<T>): Promise<T> {
  const RealDate = globalThis.Date;
  const ahead = new RealDate(moment).getTime() - RealDate.now();
  globalThis.Date = new Proxy(RealDate, {
    construct: (target, args, self) => Reflect.construct(target, args.length === 0 ? [target.now() + ahead] : args, self),
    get: (target, key) => (key === "now" ? () => target.now() + ahead : Reflect.get(target, key)),
  });
  try {
    return await body();
  } finally {
    globalThis.Date = RealDate;
  }
}

/**
 * Same-day leave sent from 11:00 (owner, 31 Dec 2026: "IF AFTER 11 AM UNPAID"). It was marked unpaid when it was
 * sent, the final approval priced it again without the hour, and 67 of 92 ended paid. 3 Dec 2030 is a Tuesday.
 */
async function runLateEmergencyLeaveCases(): Promise<void> {
  const DAY = "2030-12-03";
  const IN_TIME = "2030-12-03T08:59:00Z"; // 10:59 in Cairo
  const LATE = "2030-12-03T09:00:00Z"; // 11:00
  const rep = createAccessContext({ hrId: "MR-41", loginId: "mr-41", role: "Medical Rep", source: "session" });
  const owner = createAccessContext({ hrId: "B-10", loginId: "b-10", role: "Super Admin", source: "session" });
  const employees: Row[] = [
    { employment_status: "active", full_name: "Stand-in Rep", hire_date: "2024-01-15", hr_id: "MR-41", id: "66666666-6666-4666-8666-666666666666", job_title: "Medical Representative", manager_hr_id: "DM-7" },
    { employment_status: "active", full_name: "Stand-in Manager", hire_date: "2020-01-15", hr_id: "DM-7", id: "77777777-7777-4777-8777-777777777777", job_title: "District Manager", manager_hr_id: null },
  ];
  const paidApprovals: string[] = [];
  const office = (requests: Row[]): StandIn => ({
    outbound: () => ({ body: { items: [] }, status: 200 }),
    rpc: {
      phx_apply_vacation_step_decision: (args, self) => applyStepDecision(self, args),
      phx_apply_vacation_paid_approval_with_step: (args, self) => {
        paidApprovals.push(String(args.p_request_id));
        const paid = { paid_duration_days: args.p_duration_days, payment_status: "paid", status: args.p_next_status, unpaid_duration_days: 0, unpaid_reason: null };
        return applyStepDecision(self, { ...args, p_request_patch: paid, p_step_status: "approved" });
      },
    },
    tables: {
      ...tables(),
      app_auth_users: [{ hr_id: "B-10", is_active: true, login_id: "b-10", role: "Super Admin" }],
      employees: structuredClone(employees),
      notification_deliveries: [],
      notification_events: [],
      v2_vacation_requests: requests,
      workflow_registry_modules: [
        registryModuleRow("leave_requests", [
          { from: ["draft"], key: "submit", roles: ["Medical Rep"], to: "pending_manager" },
          { from: ["pending_hr"], key: "hr_approve", roles: ["Super Admin"], to: "approved" },
          { from: ["pending_manager", "pending_hr", "approved", "returned"], key: "admin_update", roles: ["Super Admin"], to: "unchanged" },
        ]),
      ],
    },
  });
  const run = (standIn: StandIn, moment: string, body: () => Promise<unknown>) =>
    withPostgrestStandIn(standIn, () => at(moment, async () => void (await body())), { env: { ...DEV_AUTH_ENV, GOOGLE_CALENDAR_API_KEY: "stand-in-calendar-key-never-sent" } });
  const price = (row: Row) => [row.vacation_type, row.paid_duration_days, row.unpaid_duration_days, row.payment_status, row.unpaid_reason ?? null];
  const PAID = ["emergency", 1, 0, "paid", null];
  const UNPAID = ["emergency", 0, 1, "unpaid", "late_emergency"];

  // 1. SENT. A one-day Annual request for today is filed as Emergency, and the minute decides.
  const sent = async (moment: string, dayPart: string) => {
    const standIn = office([]);
    await run(standIn, moment, () => createVacationRequest(rep, { dayPart, endDate: DAY, startDate: DAY, vacationType: "annual" }));
    return standIn.tables.v2_vacation_requests[0];
  };
  assert.deepEqual(price(await sent(IN_TIME, "full_day")), PAID, "sent at 10:59: paid from the balance");
  const lateRow = await sent(LATE, "full_day");
  assert.deepEqual(price(lateRow), UNPAID, "HEADLINE: sent at 11:00: unpaid, and the reason is stored");
  assert.equal(lateRow.balance_after_days, lateRow.balance_before_days, "nothing comes off the balance");
  assert.deepEqual(price(await sent(LATE, "pm_only")), ["emergency", 0.5, 0, "paid", null], "an afternoon off is paid at any hour");

  const withTomorrow = async (moment: string) => {
    const standIn = office([]);
    let refused = "";
    await run(standIn, moment, () =>
      createVacationRequest(rep, { dayPart: "full_day", endDate: "2030-12-04", startDate: DAY, vacationType: "annual" }).catch((error: Error) => {
        refused = error.message;
      }),
    );
    return { filed: standIn.tables.v2_vacation_requests.map((row) => [row.vacation_type, row.paid_duration_days, row.payment_status]), refused };
  };
  assert.deepEqual(await withTomorrow(IN_TIME), { filed: [["annual", 2, "paid"]], refused: "" }, "today and tomorrow, sent at 10:59: one paid request");
  const refusedTogether = await withTomorrow(LATE);
  assert.deepEqual(refusedTogether.filed, [], "HEADLINE: from 11:00 today is not paid by adding tomorrow to it");
  assert.match(refusedTogether.refused, /today is asked for as its own request, and is unpaid\. Send the later days as another request/);

  // 2. APPROVED. HR's final approval keeps it as it was sent; the same leave sent in time is still paid.
  const waiting = (overrides: Row = {}) =>
    requestRow({
      created_at: LATE, duration_days: 1, employee_work_email: null, end_date: DAY, id: REQUEST_ID, manager_decision: "approved", paid_duration_days: 0,
      payment_status: "unpaid", start_date: DAY, status: "pending_hr", unpaid_duration_days: 1, unpaid_reason: "late_emergency", vacation_type: "emergency", ...overrides,
    });
  const approvedAsSent = async (request: Row) => {
    const standIn = office([request]);
    standIn.tables.v2_vacation_approval_steps[0].status = "approved";
    paidApprovals.length = 0;
    await run(standIn, "2030-12-04T07:00:00Z", () => decideVacationRequest(owner, { decision: "approve", requestId: REQUEST_ID }));
    const row = standIn.tables.v2_vacation_requests[0];
    assert.equal(row.status, "approved");
    assert.equal(standIn.tables.v2_vacation_approval_steps.find((step) => step.id === HR_STEP)?.status, "approved");
    return { paidApprovals: paidApprovals.length, row };
  };
  const late = await approvedAsSent(waiting());
  assert.deepEqual(price(late.row), UNPAID, "HEADLINE: a late emergency leave stays unpaid after the final approval, with days left in the balance");
  assert.equal(late.paidApprovals, 0, "and never goes through the paid approval");
  const inTime = await approvedAsSent(waiting({ created_at: IN_TIME, paid_duration_days: 1, payment_status: "paid", unpaid_duration_days: 0, unpaid_reason: null }));
  assert.deepEqual([inTime.row.payment_status, inTime.paidApprovals], ["paid", 1], "control: one sent in time is approved as paid");

  // 3. EDITED. By the admin: a note changes nothing, an afternoon is another leave. By the employee, after a
  // return: a morning asked for in time is not made late by the hour it was returned.
  const adminSaves = async (form: Row, expected: number | RegExp = 200) => {
    const request = waiting();
    const standIn = { ...office([request]), rpc: { ...RATE_LIMIT_ALLOWS } };
    await run(standIn, "2030-12-04T07:00:00Z", async () => {
      const response = await adminEditRoutePatch(
        devAuthRequest("PATCH", `/api/vacations/requests/${REQUEST_ID}`, { hrId: "B-10", role: "Super Admin" }, {
          dayPart: "full_day", employeeHrId: "MR-41", endDate: DAY, notes: "A family matter", openedStatus: "pending_hr", startDate: DAY, status: "pending_hr", vacationType: "emergency", ...form,
        }),
        { params: Promise.resolve({ id: REQUEST_ID }) },
      );
      const answer = JSON.stringify(await response.json());
      if (typeof expected === "number") assert.equal(response.status, expected, answer);
      else {
        assert.notEqual(response.status, 200, "refused");
        assert.match(answer, expected);
      }
    });
    return standIn.tables.v2_vacation_requests[0];
  };
  const noted = await adminSaves({});
  assert.deepEqual([noted.notes, ...price(noted)], ["A family matter", ...UNPAID], "HEADLINE: an admin's note does not turn it into paid leave");
  assert.deepEqual(price(await adminSaves({ dayPart: "pm_only" })), ["emergency", 0.5, 0, "paid", null], "an afternoon is priced as an afternoon");
  const widened = await adminSaves({ endDate: "2030-12-05" }, /stays one day\. Record the other days as their own request/);
  assert.deepEqual([widened.end_date, ...price(widened)], [DAY, ...UNPAID], "HEADLINE: days added to a late leave are refused, never made unpaid with it");

  const resubmitted = async (createdAt: string, dayPart: string, priced: Row) => {
    const standIn = office([waiting({ created_at: createdAt, manager_decision: null, status: "returned", ...priced })]);
    await run(standIn, "2030-12-03T12:00:00Z", () => resubmitVacationRequest(rep, { edits: { dayPart, endDate: DAY, startDate: DAY }, requestId: REQUEST_ID }));
    return standIn.tables.v2_vacation_requests[0];
  };
  const asPaid = { paid_duration_days: 1, payment_status: "paid", unpaid_duration_days: 0, unpaid_reason: null };
  assert.deepEqual(price(await resubmitted(IN_TIME, "am_only", asPaid)), ["emergency", 0.5, 0, "paid", null], "sent at 10:59, returned, sent back at 14:00: still in time");
  assert.deepEqual(price(await resubmitted(LATE, "am_only", {})), ["emergency", 0, 0.5, "unpaid", "late_emergency"], "sent late the first time: still late");
  assert.deepEqual(
    price(await resubmitted(IN_TIME, "full_day", { ...asPaid, day_part: "pm_only", duration_days: 0.5 })),
    UNPAID,
    "an afternoon widened to the whole day at 14:00 asks for a morning that has passed",
  );
  assert.deepEqual(
    price(await resubmitted(IN_TIME, "am_only", {})),
    ["emergency", 0, 0.5, "unpaid", "late_emergency"],
    "that request returned again: first sent at 10:59 for the afternoon, and still late",
  );
  const stretched = async (createdAt: string, priced: Row) => {
    const standIn = office([waiting({ created_at: createdAt, manager_decision: null, status: "returned", ...priced })]);
    let refused = false;
    await run(standIn, "2030-12-03T12:00:00Z", () =>
      resubmitVacationRequest(rep, { edits: { endDate: "2030-12-04", startDate: DAY }, requestId: REQUEST_ID }).catch((error: Error) => {
        refused = /as its own request/.test(error.message);
      }),
    );
    const row = standIn.tables.v2_vacation_requests[0];
    return [refused, row.status, row.payment_status];
  };
  assert.deepEqual(await stretched(LATE, {}), [true, "returned", "unpaid"], "a late day is not paid by stretching it to tomorrow after a return");
  assert.deepEqual(await stretched(IN_TIME, asPaid), [false, "pending_manager", "paid"], "one sent in time may still grow");

  // 4. DEDUCTIONS. The day is offered there once, under Unpaid Vacation, in words that name the hour.
  const deducted = office([{ ...late.row }]);
  deducted.tables.employees[0].base_salary = 31000;
  // A colleague's visit: a month with no visit at all is read as a CRM outage, and refused.
  deducted.tables.crm_visits_unified = [{ agent_crm_id: 9001, agent_hr_id: "MR-42", ampm: "PM", id: 1, visit_date: "2030-12-10", visit_type: 1 }];
  let drafts: Awaited<ReturnType<typeof collectUnpaidVacationCandidates>> = [];
  await run(deducted, "2030-12-20T07:00:00Z", async () => {
    drafts = await collectUnpaidVacationCandidates({ month: 12, year: 2030 });
  });
  assert.deepEqual(
    drafts.map((draft) => [draft.employeeHrId, draft.category, draft.rawValue, draft.dates, draft.estimatedAmount]),
    [["MR-41", "unpaid_vacation", 1, [DAY], 1000]],
    "HEADLINE: an unpaid day reaches Deductions; without its reason it came off neither the balance nor the salary",
  );
  assert.match(drafts[0].reason ?? "", /sent after 11:00 AM on the day itself/);
  assert.doesNotMatch(drafts[0].reason ?? "", /6 months/, "never explained as someone else's reason");
}

export async function runLeaveDecisionBehaviourTests(): Promise<void> {
  await runAdminEditKeepsDecisionCases();
  await runReturnedRequestNoticeCases();
  await runLateEmergencyLeaveCases();

  // ── 1. The manager's approval: the step and the request move in ONE call ───────────────────────
  {
    const standIn: StandIn = { rpc: { phx_apply_vacation_step_decision: (args, self) => applyStepDecision(self, args) }, tables: tables() };
    await withPostgrestStandIn(standIn, async (seen) => {
      // The writes are judged before the answer: a step written on its own first is exactly what makes
      // the faithful function above refuse, and the assertion should name the write, not the refusal.
      const outcome = await decideVacationRequest(MANAGER, { decision: "approve", requestId: REQUEST_ID }).then(
        (value) => ({ value }),
        (error: unknown) => ({ error }),
      );
      assert.equal(writesTo(seen, "v2_vacation_approval_steps").length, 0, "HEADLINE (#333): no step row is ever written on its own");
      assert.equal(writesTo(seen, "v2_vacation_requests").length, 0, "and the request is never moved by a separate update");
      if ("error" in outcome) throw outcome.error;
      const decided = outcome.value;
      assert.equal(decided.status, "pending_hr", "all management steps approved: the request now waits on HR");

      const calls = rpcCalls(seen, "phx_apply_vacation_step_decision");
      assert.equal(calls.length, 1, "HEADLINE (#333): one database call decides the step and moves the request");
      const args = calls[0].body as Record<string, unknown>;
      assert.equal(args.p_request_id, REQUEST_ID);
      assert.equal(args.p_step_id, MANAGER_STEP, "the approver's OWN step, never the HR one");
      assert.equal(args.p_expected_status, "pending_manager", "the status the approver read — the function's compare-and-set");
      assert.equal(args.p_step_status, "approved");
      const patch = args.p_request_patch as Row;
      assert.equal(patch.status, "pending_hr", "the request's move rides in the same call");
      assert.equal(patch.manager_decision, "approved");
      assert.equal(patch.manager_decision_by_hr_id, "DM-7", "the decider stored upper-case");
      assert.equal(rpcCalls(seen, "phx_apply_vacation_paid_approval").length, 0);
    });
    assert.equal(standIn.tables.v2_vacation_approval_steps.find((row) => row.id === MANAGER_STEP)?.status, "approved");
    assert.equal(standIn.tables.v2_vacation_requests[0].status, "pending_hr");
  }

  // ── 2. A lost race answers 409 and writes nothing after the refusal ────────────────────────────
  const races: Array<[string, StandIn["rpc"]]> = [
    ["the request moved since the approver read it (40001)", { phx_apply_vacation_step_decision: refusal("40001", "Vacation request was updated by another user. Refresh and try again.") }],
    ["the approver's step was already decided (55000)", { phx_apply_vacation_step_decision: refusal("55000", "This vacation approval step was already decided.") }],
    ["the function found no row to move", { phx_apply_vacation_step_decision: () => null }],
  ];
  for (const vacationType of ["annual", "sick"] as const) {
    for (const [why, rpc] of races) {
      const standIn: StandIn = { rpc, tables: tables(requestRow({ vacation_type: vacationType })) };
      const before = structuredClone(standIn.tables);
      await withPostgrestStandIn(standIn, async (seen) => {
        await assert.rejects(
          decideVacationRequest(MANAGER, { decision: "approve", requestId: REQUEST_ID }),
          (error: unknown) => isConflict(error),
          `HEADLINE (#333): ${vacationType} — ${why} — is a 409 the screen reloads on, never a 500 and never "saved"`,
        );
        assert.equal(rpcCalls(seen, "phx_apply_vacation_step_decision").length, 1, "the one refused call, and no retry");
        assert.equal(writesTo(seen, "v2_vacation_approval_steps").length, 0, "no step decided around the refusal");
        assert.equal(writesTo(seen, "v2_vacation_requests").length, 0, "no request moved around the refusal");
        assert.equal(writesTo(seen, "v2_vacation_request_events").length, 0, "no event claims a decision the database refused");
        assert.equal(writesTo(seen, "audit_logs").length, 0, "and no audit row either");
      });
      assert.deepEqual(standIn.tables, before, `${vacationType}: nothing changed`);
    }
  }

  // ── 3. Sick leave's parallel flow decides through the same single call ─────────────────────────
  {
    const standIn: StandIn = {
      rpc: { phx_apply_vacation_step_decision: (args, self) => applyStepDecision(self, args) },
      tables: tables(requestRow({ vacation_type: "sick" })),
    };
    await withPostgrestStandIn(standIn, async (seen) => {
      await decideVacationRequest(MANAGER, { decision: "approve", requestId: REQUEST_ID });
      const calls = rpcCalls(seen, "phx_apply_vacation_step_decision");
      assert.equal(calls.length, 1, "Sick leave too: one call decides the step and moves the request");
      const args = calls[0].body as Record<string, unknown>;
      assert.equal(args.p_step_id, MANAGER_STEP);
      assert.equal(args.p_step_status, "approved");
      assert.equal(args.p_expected_status, "pending_manager");
      assert.equal(args.p_decision_comment, null, "no comment is stored as null, as the old step writer stored it");
      assert.equal(args.p_overridden_by_hr_id, null, "Sick leave has no override");
      assert.equal(args.p_actor_hr_id, "DM-7");
      assert.equal(typeof (args.p_request_patch as Row).status, "string", "the request's move rides in the call");
      assert.equal(writesTo(seen, "v2_vacation_approval_steps").length, 0, "Sick leave writes no step row on its own either");
      assert.equal(writesTo(seen, "v2_vacation_requests").length, 0);
    });
    assert.equal(standIn.tables.v2_vacation_approval_steps.find((row) => row.id === MANAGER_STEP)?.status, "approved");
  }

  // ── 4. A rejection carries its reason in the same call, and is refused without one ─────────────
  {
    const standIn: StandIn = { rpc: { phx_apply_vacation_step_decision: (args, self) => applyStepDecision(self, args) }, tables: tables() };
    await withPostgrestStandIn(standIn, async (seen) => {
      await assert.rejects(
        decideVacationRequest(MANAGER, { decision: "reject", requestId: REQUEST_ID }),
        /A rejection reason is required\./,
        "a rejection with no reason is refused",
      );
      assert.equal(rpcCalls(seen, "phx_apply_vacation_step_decision").length, 0, "before anything is written");
      const decided = await decideVacationRequest(MANAGER, { decision: "reject", decisionComment: "Team is short that week.", requestId: REQUEST_ID });
      assert.equal(decided.status, "rejected");
      const [call] = rpcCalls(seen, "phx_apply_vacation_step_decision");
      const args = call.body as Record<string, unknown>;
      assert.equal(args.p_step_status, "rejected");
      assert.equal(args.p_decision_comment, "Team is short that week.", "the reason is stored on the step in the same transaction");
      assert.equal((args.p_request_patch as Row).manager_decision_comment, "Team is short that week.", "and on the request");
    });
  }

  // ── 5. HR's acknowledgement of a paid request: the step rides inside the paid approval ─────────
  {
    const steps = tables(requestRow({ manager_decision: "approved", status: "pending_hr" }));
    steps.v2_vacation_approval_steps[0].status = "approved";
    const standIn: StandIn = {
      rpc: {
        phx_apply_vacation_paid_approval_with_step: (args, self) => {
          const request = self.tables.v2_vacation_requests[0];
          request.status = args.p_next_status;
          return structuredClone(request);
        },
      },
      tables: steps,
    };
    const owner = createAccessContext({ hrId: "B-10", loginId: "b-10", role: "Super Admin", source: "session" });
    await withPostgrestStandIn(standIn, async (seen) => {
      const decided = await decideVacationRequest(owner, { decision: "approve", requestId: REQUEST_ID });
      assert.equal(decided.status, "approved");
      const calls = rpcCalls(seen, "phx_apply_vacation_paid_approval_with_step");
      assert.equal(calls.length, 1, "the paid approval and HR's step are one call");
      const args = calls[0].body as Record<string, unknown>;
      assert.equal(args.p_step_id, HR_STEP, "the HR step travels with the paid approval");
      assert.equal(args.p_step, "hr");
      assert.equal(args.p_expected_status, "pending_hr");
      assert.equal(args.p_overridden_by_hr_id, null, "an ordinary acknowledgement is not an override");
      assert.equal(rpcCalls(seen, "phx_apply_vacation_step_decision").length, 0, "not decided twice");
      assert.equal(rpcCalls(seen, "phx_apply_vacation_paid_approval").length, 0, "the inner paid approval is never called around the step");
      assert.equal(writesTo(seen, "v2_vacation_approval_steps").length, 0, "no step row written on its own");
      assert.equal(writesTo(seen, "v2_vacation_requests").length, 0);
    });

    // …and its lost race is a 409 as well.
    const raced = tables(requestRow({ manager_decision: "approved", status: "pending_hr" }));
    raced.v2_vacation_approval_steps[0].status = "approved";
    await withPostgrestStandIn(
      { rpc: { phx_apply_vacation_paid_approval_with_step: refusal("40001", "Vacation request was updated by another user. Refresh and try again.") }, tables: raced },
      async (seen) => {
        await assert.rejects(decideVacationRequest(owner, { decision: "approve", requestId: REQUEST_ID }), (error: unknown) => isConflict(error), "a paid approval that lost the race is a 409");
        assert.equal(writesTo(seen, "v2_vacation_request_events").length, 0);
      },
    );
  }

  // ── 6. The stalled-approver override: the stalled step, in one call, the answerer recorded ────────
  {
    // The manager step has waited since 10 Nov, past the two-day stall, so the approval transfers.
    const standIn: StandIn = { rpc: { phx_apply_vacation_step_decision: (args, self) => applyStepDecision(self, args) }, tables: tables() };
    const owner = createAccessContext({ hrId: "B-10", loginId: "b-10", role: "Super Admin", source: "session" });
    await withPostgrestStandIn(standIn, async (seen) => {
      await assert.rejects(
        decideVacationRequest(MANAGER, { decision: "approve", override: true, requestId: REQUEST_ID }),
        /^Error: Forbidden: only the System Administrator can respond on an unanswered request\.$/,
        "only the System Administrator can answer in a stalled approver's place",
      );
      await assert.rejects(
        decideVacationRequest(owner, { decision: "return", override: true, requestId: REQUEST_ID }),
        /a transferred approval can approve or reject, not return/,
        "a transferred approval cannot send the request back",
      );
      assert.equal(rpcCalls(seen, "phx_apply_vacation_step_decision").length, 0, "neither refusal wrote anything");

      await decideVacationRequest(owner, { decision: "approve", override: true, requestId: REQUEST_ID });
      const calls = rpcCalls(seen, "phx_apply_vacation_step_decision");
      assert.equal(calls.length, 1, "the override decides the step and moves the request in one call too");
      const args = calls[0].body as Record<string, unknown>;
      assert.equal(args.p_step_id, MANAGER_STEP, "the STALLED manager step, never the System Administrator's own HR step");
      assert.equal(
        args.p_overridden_by_hr_id,
        "B-10",
        "HEADLINE: the step records who answered in the stalled approver's place, by canonical HR id",
      );
      assert.match(String(args.p_decision_comment), /transferred to the System Administrator/, "the comment says the approval transferred");
      assert.doesNotMatch(String(args.p_decision_comment), /DM-7|Stand-in Manager/, "and never names the approver who did not reply");
      assert.equal(writesTo(seen, "v2_vacation_approval_steps").length, 0, "no step row written on its own");
      assert.ok(
        writesTo(seen, "v2_vacation_request_events").some((write) => (Array.isArray(write.body) ? write.body : [write.body]).some((row) => (row as Row)?.event_type === "approval_admin_override")),
        "the override leaves its own event, findable by type",
      );
    });
    assert.equal(standIn.tables.v2_vacation_approval_steps.find((row) => row.id === MANAGER_STEP)?.status, "approved");
  }

  // ── 7. Sick leave's final HR approval is final ─────────────────────────────────────────────────────
  {
    const sick = tables(requestRow({ manager_decision: "approved", vacation_type: "sick" }));
    sick.v2_vacation_approval_steps[0].status = "approved";
    // Sick leave needs its evidence accepted, by somebody other than the acknowledging HR account.
    sick.v2_vacation_evidence_reviews = [
      { created_at: "2026-11-11T08:00:00+00:00", evidence_type: "sick", id: "review-1", request_id: REQUEST_ID, review_note: null, reviewed_at: "2026-11-11T08:00:00+00:00", reviewed_by_hr_id: "HR-3", status: "accepted", updated_at: "2026-11-11T08:00:00+00:00" },
    ];
    const standIn: StandIn = { rpc: { phx_apply_vacation_step_decision: (args, self) => applyStepDecision(self, args) }, tables: sick };
    const owner = createAccessContext({ hrId: "B-10", loginId: "b-10", role: "Super Admin", source: "session" });
    await withPostgrestStandIn(standIn, async (seen) => {
      const decided = await decideVacationRequest(owner, { decision: "approve", requestId: REQUEST_ID });
      const [call] = rpcCalls(seen, "phx_apply_vacation_step_decision");
      const args = call.body as Record<string, unknown>;
      assert.equal(args.p_step_id, HR_STEP, "HR's own step is the one decided");
      const patch = args.p_request_patch as Row;
      assert.equal(
        patch.status,
        "approved",
        "HEADLINE: HR's approval of a Sick request whose manager already approved is FINAL — finality reads the step as it will be once the call commits",
      );
      assert.ok("payment_status" in patch, "a final approval carries the balance in the same call");
      assert.equal(decided.status, "approved");
    });
    assert.equal(standIn.tables.v2_vacation_approval_steps.find((row) => row.id === SECOND_HR_STEP)?.status, "approved", "the other HR account's step is closed with it");
  }

  // ── 8. The decision route: a lost race is 409 with its own code, a decision is 200 ─────────────────
  {
    const route = (id: string) => ({ params: Promise.resolve({ id }) });
    const raced: StandIn = {
      rpc: { ...RATE_LIMIT_ALLOWS, phx_apply_vacation_step_decision: refusal("40001", "Vacation request was updated by another user. Refresh and try again.") },
      tables: tables(),
    };
    await withPostgrestStandIn(raced, async (seen) => {
      const response = await decisionRoutePost(
        devAuthRequest("POST", `/api/vacations/requests/${REQUEST_ID}/decision`, { hrId: "DM-7", role: "District Manager" }, { decision: "approve" }),
        route(REQUEST_ID),
      );
      const body = (await response.json()) as Record<string, unknown>;
      assert.equal(response.status, 409, `HEADLINE: the route answers a lost race 409, never a 500 — got ${response.status} ${JSON.stringify(body)}`);
      assert.equal(body.error, "vacation_decision_conflict", "with the conflict's own code, so the screen reloads");
      assert.equal(body.success, false);
      assert.equal(writesTo(seen, "v2_vacation_request_events").length, 0, "and nothing was written after the refusal");
    }, { env: DEV_AUTH_ENV });

    const decided: StandIn = { rpc: { ...RATE_LIMIT_ALLOWS, phx_apply_vacation_step_decision: (args, self) => applyStepDecision(self, args) }, tables: tables() };
    await withPostgrestStandIn(decided, async () => {
      const response = await decisionRoutePost(
        devAuthRequest("POST", `/api/vacations/requests/${REQUEST_ID}/decision`, { hrId: "DM-7", role: "District Manager" }, { decision: "approve" }),
        route(REQUEST_ID),
      );
      const body = (await response.json()) as { success?: boolean; request?: { status?: string } };
      assert.equal(response.status, 200, `the same decision with no race is saved — got ${response.status} ${JSON.stringify(body)}`);
      assert.equal(body.request?.status, "pending_hr");
    }, { env: DEV_AUTH_ENV });
  }
}
