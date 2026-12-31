import { strict as assert } from "node:assert";

import { getFingerprintAttendanceReport, SCOPED_PUNCH_READ_LIMIT } from "../src/lib/attendance/fingerprint-report.ts";
import { loadPrivateCalendarEntriesForPhoenixCrm } from "../src/lib/private-calendar/service.ts";
import { withPostgrestStandIn, type Row, type Seen, type StandIn } from "./support/postgrest-stand-in.ts";

// 25 Dec 2026, "fix the Team Calendar". One team's calendar built the attendance report of the whole company: everyone's
// punches, then leave, excuses, plans and every CRM visit for people whose rows it dropped at the end. A report given its
// people now reads only theirs. These run the REAL report on the shared stand-in: the asked people's rows must be the
// very rows the company-wide report holds.

const DAY = "2026-12-14";
const RANGE = { dateFrom: DAY, dateTo: DAY };
const PUNCHES = "attendance_raw_punches";
const VISITS = "phoenix_crm_visits";

const employee = (n: number): Row => ({
  base_salary: 6000, department_id: 1, employment_status: "active", full_name: `Test Person ${n}`, hr_id: `T-${n}`, id: n,
  job_title: "Accountant", last_working_date: null, nickname: null,
});
const punch = (id: number, hrId: string, time: string): Row => ({ device_user_id: String(id), employee_hr_id: hrId, id, punch_time: `${DAY}T${time}:00Z` });
const visit = (n: number, rep: string): Row => ({
  asked: [], companions: [], id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`, imported_from_ireports360_at: null, is_test: false,
  manager_hr_id: null, product_manager_hr_id: null, rep_hr_id: rep, senior_hr_id: null, visit_date: DAY,
});

function database(): StandIn {
  const people = [1, 2, 3, 4];
  return {
    tables: {
      attendance_device_user_map: people.map((n) => ({ employee_hr_id: `T-${n}`, id: n, is_active: true })),
      attendance_policy_groups: people.map((n) => ({
        effective_from: "2026-01-01", effective_to: null, flex_minutes: 0, grace_minutes: 0, half_day_split_minutes: 780, id: n, is_active: true,
        judgment_mode: "every_working_day", policy_name: "Office", required_minutes: 480, scheduled_end: "17:00", scheduled_start: "09:00",
        target_type: "employee_hr_id", target_value: `T-${n}`, working_weekdays: null,
      })),
      attendance_policy_rules: people.map((n) => ({
        deduction_days: 0.25, deduction_value: null, event_type: "late", from_minutes: 1, id: n, is_active: true, policy_id: n,
        recommended_action: "Quarter day", sort_order: 1, to_minutes: 600,
      })),
      // T-2's punch is kept in small letters: an old spelling is still that person's. T-4 never punched.
      [PUNCHES]: [
        punch(1, "T-1", "09:00"), punch(2, "T-1", "18:00"),
        punch(3, "t-2", "09:30"), punch(4, "t-2", "18:30"),
        punch(5, "T-3", "10:00"), punch(6, "T-3", "19:00"),
      ],
      departments: [{ id: 1, name: "Finance" }],
      employees: people.map(employee),
      // T-1 was in the field that day, so nothing is charged; T-3's visit is nobody's business here.
      [VISITS]: [visit(1, "T-1"), visit(2, "T-3"), visit(3, "T-9")],
    },
  };
}

const readsOf = (seen: Seen[], table: string) => seen.filter((entry) => entry.table === table && entry.kind === "read");

async function aTeamsReportIsTheCompanysOwnRows(): Promise<void> {
  await withPostgrestStandIn(database(), async (seen) => {
    const company = await getFingerprintAttendanceReport(RANGE);
    assert.deepEqual(company.rows.map((row) => row.employeeHrId).sort(), ["T-1", "T-2", "T-3"], "the company-wide report is unchanged");
    assert.ok(readsOf(seen, PUNCHES).every((entry) => entry.params.get("employee_hr_id") === "not.is.null"), "and still reads everyone's punches");

    seen.length = 0;
    const team = await getFingerprintAttendanceReport({ ...RANGE, employeeHrIds: ["t-1", "T-2", "T-4"] });
    assert.deepEqual(team.rows, company.rows.filter((row) => row.employeeHrId !== "T-3"), "the same rows, to the last figure");
    assert.equal(team.rows.find((row) => row.employeeHrId === "T-1")?.crmActivity, "Phoenix CRM: 1 visit", "a field day is still read");
    const punches = readsOf(seen, PUNCHES);
    assert.ok(punches.length > 0 && punches.every((entry) => entry.params.getAll("employee_hr_id").some((value) => value.startsWith("in."))), "only the team's punches are asked for");
    const visits = readsOf(seen, VISITS);
    assert.ok(visits.length > 0 && visits.every((entry) => entry.params.has("or") || entry.params.has("asked.hr_id")), "and no company-wide walk of the visits");
  });
}

async function aFieldTeamReadsNoVisits(): Promise<void> {
  // The field force punches no device, so a rep team's report has no row and nothing to cancel.
  await withPostgrestStandIn(database(), async (seen) => {
    const team = await getFingerprintAttendanceReport({ ...RANGE, employeeHrIds: ["T-4"] });
    assert.deepEqual(team.rows, []);
    assert.deepEqual(readsOf(seen, VISITS), [], "nobody punched: no visit is read");

    seen.length = 0;
    assert.deepEqual((await getFingerprintAttendanceReport({ ...RANGE, employeeHrIds: [] })).rows, [], "a scope of nobody is nobody, never the company");
    assert.deepEqual(readsOf(seen, PUNCHES), [], "and no punch is read");
  });
}

async function aLargeScopeStillGivesOnlyItsPeople(): Promise<void> {
  await withPostgrestStandIn(database(), async (seen) => {
    const many = ["T-1", ...Array.from({ length: SCOPED_PUNCH_READ_LIMIT }, (_, index) => `Z-${index}`)];
    const report = await getFingerprintAttendanceReport({ ...RANGE, employeeHrIds: many });
    assert.deepEqual(report.rows.map((row) => row.employeeHrId), ["T-1"]);
    assert.ok(readsOf(seen, PUNCHES).every((entry) => entry.params.getAll("employee_hr_id").every((value) => !value.startsWith("in."))), "above the limit the names stay out of the address");
  });
}

async function theTeamCalendarAsksForItsTeam(): Promise<void> {
  await withPostgrestStandIn(database(), async (seen) => {
    const { entries, unreadable } = await loadPrivateCalendarEntriesForPhoenixCrm(["T-1", "T-2"], DAY, DAY);
    assert.ok(!unreadable.includes("attendance"), "the attendance was read");
    assert.deepEqual(entries.filter((entry) => entry.source === "attendance").map((entry) => entry.hrId).sort(), ["T-1", "T-2"], "both people's office day is on the calendar");
    const punches = readsOf(seen, PUNCHES);
    assert.ok(punches.length > 0 && punches.every((entry) => entry.params.getAll("employee_hr_id").some((value) => value.startsWith("in."))), "read for the team alone");
  });
}

export async function runAttendanceReportScopedPeopleTests(): Promise<void> {
  await aTeamsReportIsTheCompanysOwnRows();
  await aFieldTeamReadsNoVisits();
  await aLargeScopeStillGivesOnlyItsPeople();
  await theTeamCalendarAsksForItsTeam();
}
