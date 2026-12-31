import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { GET } from "../app/api/attendance/employee-attendance/route.ts";
import { dayDisputeState } from "../src/lib/attendance/attendance-day-display.ts";
import { compactDeductionsHrId } from "../src/lib/deductions/candidate-key.ts";
import { getEmployeeAttendanceData } from "../src/lib/attendance/employee-attendance.ts";
import { stripComments } from "./support/comment-strip.ts";
import { withPostgrestStandIn, type Row, type StandIn } from "./support/postgrest-stand-in.ts";

/**
 * An employee can dispute a second day while the first still waits for HR (owner, 25 Dec 2026: "Allow several
 * disputes"). My Attendance hid the button on every day as soon as one dispute was waiting.
 *
 * The page's real reader runs against the in-memory database. The person is made up and nothing leaves the machine.
 */

const DAYS = ["2026-12-15", "2026-12-16", "2026-12-17"];

const punch = (day: string, id: number): Row[] => [
  { device_user_id: "9", employee_hr_id: "T-1", id, punch_time: `${day}T09:00:00Z` },
  { device_user_id: "9", employee_hr_id: "T-1", id: id + 1, punch_time: `${day}T18:00:00Z` },
];
const exception = (day: string, status: string, id: number): Row => ({
  created_at: `${day}T20:00:00Z`, employee_hr_id: "T-1", exception_date: day, id, notes: null, reason: "Official visit", requested_by: "T-1",
  reviewed_at: null, reviewed_by: null, status,
});

/** Three late days, all three charged by HR. */
const database = (exceptions: Row[]): StandIn => ({
  tables: {
    attendance_device_user_map: [{ employee_hr_id: "T-1", id: 1, is_active: true }],
    attendance_exceptions: exceptions,
    attendance_policy_groups: [{
      effective_from: "2026-01-01", effective_to: null, flex_minutes: 0, grace_minutes: 0, half_day_split_minutes: 780, id: 1, is_active: true,
      judgment_mode: "every_working_day", policy_name: "Office", required_minutes: 480, scheduled_end: "17:00", scheduled_start: "09:00",
      target_type: "employee_hr_id", target_value: "T-1", working_weekdays: null,
    }],
    attendance_policy_rules: [{
      deduction_days: 0.25, deduction_value: null, event_type: "late", from_minutes: 1, id: 1, is_active: true, policy_id: 1, recommended_action: "Quarter day", sort_order: 1, to_minutes: 600,
    }],
    attendance_raw_punches: DAYS.flatMap((day, index) => punch(day, 1 + index * 2)),
    company_holidays: [],
    crm_visits_unified: [],
    deductions_candidates: [{
      category: "fingerprint", dates: DAYS, "deductions_decisions.decision_status": "Approved for Payroll", employee_hr_id_compact: compactDeductionsHrId("T-1"), superseded_at: null,
    }],
    departments: [{ id: 1, name: "Finance" }],
    employee_plan_headers: [],
    employees: [{ base_salary: 6000, department_id: 1, employment_status: "active", full_name: "Test Person", hr_id: "T-1", id: 1, job_title: "Accountant", last_working_date: null, nickname: null }],
    ireports360_crm_identity_resolutions: [],
    phoenix_crm_day_activities: [],
    phoenix_crm_day_starts: [],
    phoenix_crm_manager_plan_slots: [],
    phoenix_crm_manager_plans: [],
    phoenix_crm_manager_visits: [],
    phoenix_crm_visits: [],
    v2_excuse_requests: [],
    v2_vacation_requests: [],
  },
});

/** What the page offers on each day, by date. */
async function offered(exceptions: Row[]) {
  const pages: Array<Awaited<ReturnType<typeof getEmployeeAttendanceData>>> = [];
  await withPostgrestStandIn(database(exceptions), async () => {
    pages.push(await getEmployeeAttendanceData("T-1", DAYS[0]!, DAYS[2]!));
  });
  const { pendingDisputes, rows } = pages[0]!;
  return { pendingDisputes, states: Object.fromEntries(rows.map((row) => [row.rawDate, dayDisputeState(row, false)]).sort()) };
}

/** HR's note on a dispute it did not accept reaches the employee who raised it, and nobody else (owner, 25 Dec 2026: "Show my note"). */
export async function runAttendanceDisputeNoteTests(): Promise<void> {
  const [first, second, third] = DAYS as [string, string, string];
  const note = "Bring the signed visit form";
  const answered = [
    { ...exception(first, "rejected", 1), notes: `  ${note} `, reviewed_by: "B-10" },
    { ...exception(second, "approved", 2), notes: "Seen the form", reviewed_by: "B-10" },
    { ...exception(third, "rejected", 3), notes: "For HR's own file", requested_by: "B-10", reviewed_by: "B-10" },
  ];
  const notesFor = async (hrId: string, role: string, exceptions: Row[]) => {
    const answers: unknown[] = [];
    await withPostgrestStandIn(database(exceptions), async () => {
      const response = await GET(new Request(`http://localhost:3000/api/attendance/employee-attendance?hrId=T-1&dateFrom=${first}&dateTo=${third}`, {
        headers: { host: "localhost:3000", "x-phoenix-hr-id": hrId, "x-phoenix-role": role },
      }));
      assert.equal(response.status, 200);
      const { rows } = (await response.json()) as { rows: Array<{ hrNote?: string | null; rawDate: string }> };
      answers.push(Object.fromEntries(rows.map((row) => [row.rawDate, row.hrNote]).sort()));
    }, { env: { NODE_ENV: "development", PHOENIX_ENABLE_DEV_AUTH_HEADERS: "true" } });
    return answers[0];
  };

  assert.deepEqual(
    await notesFor("T-1", "Finance Manager", answered),
    { [first]: note, [second]: null, [third]: null },
    "🔴 HEADLINE: the employee reads why, on the refused day alone; HR's note on a day HR added itself stays HR's",
  );
  assert.deepEqual(await notesFor("B-10", "Super Admin", answered), { [first]: undefined, [second]: undefined, [third]: undefined }, "somebody else reading this person's days is not sent it");
  assert.deepEqual(await notesFor("T-1", "Finance Manager", [{ ...exception(first, "rejected", 1), notes: "   " }]), { [first]: null, [second]: null, [third]: null }, "an empty note says nothing");

  // Both layouts draw it, and never on a day waiting for a new answer. HR is told who reads what it types.
  const page = stripComments(readFileSync("src/components/employee-portal/attendance-overview.tsx", "utf8"));
  assert.equal(page.match(/const hrNote = state === "waiting" \? null : row\.hrNote;/g)?.length, 2);
  assert.equal(page.match(/\{hrNote && <HrNote /g)?.length, 2);
  assert.match(readFileSync("app/employee-portals/attendance/page.tsx", "utf8"), /getEmployeeAttendanceData\(hrId, dateFrom, dateTo, \{ includeHrNotes: true \}\)/);
  assert.match(readFileSync("src/components/attendance/attendance-exceptions-manager.tsx", "utf8"), /hrIdsMatch\(exc\.requestedBy, exc\.employeeHrId\) \? \(\s*<p[^>]*>If you reject, the employee reads this note\.<\/p>/);
}

export async function runAttendanceSeveralDisputesTests(): Promise<void> {
  const [first, second, third] = DAYS as [string, string, string];
  assert.deepEqual(await offered([]), { pendingDisputes: 0, states: { [first]: "can_dispute", [second]: "can_dispute", [third]: "can_dispute" } });

  assert.deepEqual(
    await offered([exception(first, "pending", 1)]),
    { pendingDisputes: 1, states: { [first]: "waiting", [second]: "can_dispute", [third]: "can_dispute" } },
    "🔴 HEADLINE: one dispute waiting for HR leaves the button on the other days, and says so on its own",
  );
  assert.deepEqual((await offered([exception(first, "pending", 1), exception(third, "pending", 2)])).states, { [first]: "waiting", [second]: "can_dispute", [third]: "waiting" });

  const decided = await offered([exception(first, "approved", 1), exception(second, "rejected", 2)]);
  assert.deepEqual(decided, { pendingDisputes: 0, states: { [first]: "none", [second]: "can_dispute", [third]: "can_dispute" } }, "an accepted day has nothing left to dispute, and a refused one can be sent again, as before");

  const charged = { deductionConfirmed: true, disputePending: false, hasException: false };
  assert.equal(dayDisputeState(charged, true), "waiting", "a dispute sent a second ago waits without reading the page again");
  assert.equal(dayDisputeState({ ...charged, deductionConfirmed: false }, false), "none", "a day nothing is taken for has nothing to dispute");

  // The phone's cards and the desktop's table both ask it, for their own day.
  const page = stripComments(readFileSync("src/components/employee-portal/attendance-overview.tsx", "utf8"));
  assert.equal(page.match(/const state = dayDisputeState\(row, Boolean\(dispute\?\.submitted\)\);/g)?.length, 2);
  assert.equal(page.match(/\{state === "can_dispute" && !dispute && \(/g)?.length, 2, "the button follows the day and nothing else");
}
