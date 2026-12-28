import assert from "node:assert/strict";

import { createAccessContext, type AccessContext } from "@/lib/auth/permissions.ts";
import { firstUnpaidDay, readFoundDays, refreshFoundDays } from "@/lib/daily-deductions/found-days.ts";
import { dailyDeductionConnectors } from "@/lib/daily-deductions/types.ts";
import { deductionCausesFor } from "@/lib/deductions/causes.ts";
import { getPublishedDeductions, payslipDeductions } from "@/lib/deductions/published.ts";
import { deductionCausesAnswer, myDeductionsAnswer } from "@/lib/fino/answers.ts";

import { withPostgrestStandIn, type Row } from "./support/postgrest-stand-in.ts";

/**
 * WHAT IS PUBLISHED ABOUT A PERSON'S DEDUCTIONS (owner, 28 Dec 2026: "the first part in December you have no deductions, the
 * second part is not yet published; always answer what is already published").
 *
 * What this pins: a part that is not out is never a "no"; a daily deduction already released is always said; an accepted
 * dispute is not; a published month is read from the payslip; and a failed read throws. Everybody here is invented.
 *
 * And of the days the module lists that HR has not decided ("list them for her but tell her the hr hasn't decide yet"):
 * they are named as undecided and never as a deduction; one that is released, cleared, won back or already paid is not
 * among them; and a list that could not be read is said, never left out in silence.
 */

const TODAY = "2026-12-28";
const as = (hrId: string) => createAccessContext({ hrId, loginId: hrId, role: "Medical Rep", source: "session" }) as AccessContext;
const run = (month: number, phase: string, part1: boolean): Row => ({ created_at: `2026-${month}-01T00:00:00Z`, id: `run-${month}`, month, month_key: `2026-${month}`, part1_confirmed_at: part1 ? "2026-12-27T10:00:00Z" : null, phase, published_at: phase === "published" ? "2026-12-10T10:00:00Z" : null, year: 2026 });
const draft = (hrId: string, over: Row = {}): Row => ({ employee_hr_id: hrId, employee_hr_id_compact: hrId.toLowerCase().replace("-", ""), excluded: false, run_id: "run-12", ...over });
const line = (id: string, hrId: string, day: string): Row => ({ amount: 100, category: "crm", dates: [day], days_count: 1, deduction_date: day, employee_hr_id: hrId, employee_hr_id_compact: hrId.toLowerCase().replace("-", ""), employee_name: "Somebody", id, publication_id: "pub", raw_days_count: 1, unit: "days" });
const LISTED = [
  { category: "crm", half: ["2026-12-02", "2026-12-20"], dates: ["2026-11-24", "2026-12-02", "2026-12-15", "2026-12-17", "2026-12-20", "2026-12-22"], who: "mr1" },
  { category: "crm", dates: ["2026-12-05"], half: [], who: "mr2" },
];
const found = (days: Row[] = []): Row[] => dailyDeductionConnectors.map((connector) => ({ connector, days: connector === "crm" ? days : [], range_from: "2026-11-22", range_to: connector === "fingerprint" ? "2026-12-26" : "2026-12-27" }));
const candidate = (id: string, day: string, decision: string | null, over: Row = {}): Row => ({ category: "crm", created_at: "2026-12-20T00:00:00Z", dates: [day], deductions_decisions: decision ? [{ applied_amount: null, applied_value: null, decided_at: null, decided_by: null, decision_reason: null, decision_status: decision, hr_note: null }] : [], employee_hr_id: "MR-1", employee_hr_id_compact: "mr1", employee_name: "Somebody", estimated_amount: 100, id, month_key: "2026-12", raw_value: 1, reason: null, source_system: "crm", superseded_at: null, unit: "days", ...over });
const tables = (over: Record<string, Row[]> = {}): Record<string, Row[]> => ({
  automated_payroll_draft_rows: [draft("MR-1"), draft("OF-1", { p1od_vacation_value: 50 })],
  automated_payroll_runs: [run(12, "part2", true), run(11, "published", true)],
  daily_deductions_disputes: [{ category: "crm", dates: ["2026-12-15"], employee_hr_id_compact: "mr1", id: "d1", line_id: "won", status: "accepted" }],
  daily_deductions_found: found(),
  daily_deductions_lines: [line("a", "MR-1", "2026-12-22"), line("won", "MR-1", "2026-12-15"), line("old", "MR-1", "2026-11-09"), line("b", "MR-2", "2026-12-16")],
  daily_deductions_publications: [{ id: "pub", range_end: "2026-12-27", range_start: "2026-11-01", status: "published" }],
  deductions_candidates: [],
  employees: [{ hr_id: "MR-1", payment_mode: "two_parts" }, { hr_id: "OF-1", payment_mode: "one_part" }],
  salary_records: [],
  ...over,
});
const said = async (hrId: string) => myDeductionsAnswer({ ...(await getPublishedDeductions(as(hrId), TODAY)), href: "/x", today: TODAY });

async function testAPartThatIsNotOutIsNeverANo() {
  await withPostgrestStandIn({ tables: tables() }, async () => {
    const rep = await getPublishedDeductions(as("MR-1"), TODAY);
    assert.deepEqual(rep.parts.map(({ monthKey, part, published }) => [monthKey, part, published]), [["2026-12", "first", true], ["2026-12", "second", false]]);
    assert.deepEqual(rep.released, [{ category: "crm", dates: ["2026-12-22"] }], "released to the rep and not won back, for days no published salary covers");
    const answer = await said("MR-1");
    assert.equal(answer.en.h, "HR has released 1 deduction to you.");
    assert.equal(answer.en.s, "On the salary: no deduction in the first part of December. The second part of December is not published yet, so a deduction can still appear there.");
    assert.match(answer.ar.s, /الجزء التاني من ديسمبر لسه ماتنشرش/);
  });
  await withPostgrestStandIn({ tables: tables({ daily_deductions_lines: [] }) }, async () => {
    assert.equal((await said("MR-1")).en.h, "You have no deduction in the first part of December.", "the part is named, never the whole month");
    const office = await said("OF-1");
    assert.equal(office.en.h, "You have 1 deduction in December.");
    assert.match(office.en.s, /^Days after Monday 21 December are not published yet/, "one part covers the days up to the 21st");
  });
  await withPostgrestStandIn({ tables: tables({ automated_payroll_runs: [run(12, "part1", false)], daily_deductions_lines: [] }) }, async () => {
    const answer = await said("MR-1");
    assert.equal(answer.en.h, "This month's deductions are not published yet.");
    assert.doesNotMatch(JSON.stringify(answer.en), /no deduction|None/i);
  });
}

function testAPublishedMonthIsThePayslip() {
  const payslip = { crm: "120.50", finger_print: 0, loans: null, medical_insurance: 0, other_deductions: 30, unpaid_vacations: 0 };
  assert.deepEqual(payslipDeductions(payslip, [{ category: "crm", dates: ["2026-11-05"] }, { category: "unpaid_vacation", dates: ["2026-11-08"] }]), [
    { category: "crm", dates: ["2026-11-05"] },
    { category: "other", dates: [] },
  ], "a day approved and never taken from the salary is not said to be deducted");
}

async function testAListedDayIsNamedAsUndecided() {
  const decided = [candidate("cleared", "2026-12-17", "Do Not Take Action"), candidate("approved", "2026-12-20", "Approved for Payroll"), candidate("asked", "2026-12-23", "Pending", { category: "unpaid_vacation" })];
  await withPostgrestStandIn({ tables: tables({ daily_deductions_found: found(LISTED), deductions_candidates: decided }) }, async () => {
    const mine = await getPublishedDeductions(as("MR-1"), TODAY);
    assert.deepEqual(mine.undecided, [{ category: "crm", dates: ["2026-12-02"], half: ["2026-12-02"] }, { category: "unpaid_vacation", dates: ["2026-12-23"], half: [] }], "not a day released, cleared, approved, won back or in a month already paid, nor somebody else's");
    assert.deepEqual(mine.approved, [{ category: "crm", dates: ["2026-12-20"] }]);
    assert.equal(mine.checkedThrough, "2026-12-26", "the oldest check is the day it is true up to");
    const answer = await said("MR-1");
    assert.equal(answer.en.h, "HR has released 1 deduction to you, and has not decided on 2 more days.");
    assert.match(answer.en.s, /An undecided day is not a deduction yet: HR may clear it\. The list covers days up to Saturday 26 December\./);
    assert.deepEqual(answer.en.rows.filter((row) => row[0] === "HR has not decided"), [
      ["HR has not decided", "No field work recorded", "Wednesday 2 December (half a day)"],
      ["HR has not decided", "Unpaid leave", "Wednesday 23 December"],
    ]);
    assert.match(answer.ar.h, /وفيه يومين الـ HR لسه ماقررش فيهم/);
  });
  await withPostgrestStandIn({ tables: tables({ daily_deductions_found: found(LISTED).slice(1), daily_deductions_lines: [] }) }, async () => {
    const answer = await said("MR-1");
    assert.equal(answer.en.h, "You have no deduction in the first part of December.");
    assert.match(answer.en.s, /I could not read the days HR has not decided on\./, "a check that never ran is not an empty list");
  });
}

/** Owner, 28 Dec 2026: "which month do u mean ?". The month that was chosen, and nothing of another month under its name. */
async function testOneMonthIsThatMonthAlone() {
  await withPostgrestStandIn({ tables: tables({ daily_deductions_found: found(LISTED) }) }, async () => {
    const november = await getPublishedDeductions(as("MR-1"), TODAY, "2026-11");
    assert.deepEqual(november.parts.map(({ monthKey, part }) => [monthKey, part]), [["2026-11", "whole"]]);
    const later = [...november.released, ...november.undecided, ...november.approved].flatMap((row) => row.dates).filter((day) => !day.startsWith("2026-11"));
    assert.deepEqual(later, [], "a December day is not said about November");
    const october = myDeductionsAnswer({ ...(await getPublishedDeductions(as("MR-1"), TODAY, "2026-10")), href: "/x", month: "2026-10", today: TODAY });
    assert.match(october.en.h, /^The deductions of October are not published yet/, "a month with no run is never a no");
  });
}

async function testTheHeadlineNamesOneDayAsOne() {
  await withPostgrestStandIn({ tables: tables({ daily_deductions_found: found(LISTED), daily_deductions_lines: [], employees: [{ hr_id: "MR-2", payment_mode: "two_parts" }], automated_payroll_draft_rows: [draft("MR-2")] }) }, async () => {
    const answer = await said("MR-2");
    assert.equal(answer.en.h, "You have no deduction in the first part of December, and HR has not decided on 1 day.");
    assert.equal(answer.ar.h, "مفيش خصم في الجزء الأول من ديسمبر، وفيه يوم الـ HR لسه ماقررش فيه.");
  });
}

async function testTheMorningRun() {
  const store = tables({ daily_deductions_found: found(LISTED) });
  await withPostgrestStandIn({ tables: store }, async () => {
    assert.equal(await firstUnpaidDay(TODAY), "2026-11-22", "November is paid: the office cycle after it opened on the 22nd");
    const run = await refreshFoundDays({
      check: async (connector, range) => {
        assert.deepEqual(range, { from: "2026-11-22", to: TODAY });
        if (connector === "no_weekly_plan") throw new Error("the plans could not be read");
        return { days: connector === "crm" ? [{ category: "crm" as const, dates: ["2026-12-24"], half: ["2026-12-24"], who: "mr1" }] : [], failed: connector === "unpaid_vacation" ? ["November could not be judged"] : [], to: "2026-12-27" };
      },
      todayIso: TODAY,
    });
    assert.equal(run.kept, 4);
    assert.deepEqual(run.failed, ["unpaid_vacation: November could not be judged", "no_weekly_plan: the plans could not be read"], "a check that judged only part of its days keeps its last whole result");
    assert.deepEqual(await readFoundDays("mr1"), { days: [{ category: "crm", dates: ["2026-12-24"], half: ["2026-12-24"] }], through: "2026-12-27" });
  });
  await withPostgrestStandIn({ tables: tables({ automated_payroll_runs: [run(12, "part2", true)] }) }, async () => {
    assert.equal(await firstUnpaidDay(TODAY), "2026-10-22", "November is not paid: its own days are still open");
  });
}

function testWhatCanCostADay() {
  const causes = (jobTitle: string, punches = false, hrId = "ZZ-1") => deductionCausesFor({ hrId, jobTitle, punches });
  const names = (...input: Parameters<typeof causes>) => causes(...input).map(({ cause }) => cause);
  assert.deepEqual(names("Medical Representative"), ["field_none", "field_half", "unpaid_leave", "no_balance", "holiday_bridge", "field_review", "by_hand"]);
  assert.deepEqual(names("Senior District Manager"), names("Senior Medical Representative"));
  assert.deepEqual(causes("Medical Representative")[0], { cause: "field_none", days: 1, thursday: 0.5 });
  assert.deepEqual(names("Finance and Admin Manager", true), ["no_records", "hours", "unpaid_leave", "no_balance", "by_hand"]);
  assert.equal(causes("Finance and Admin Manager")[0].thursday, undefined, "an office Thursday is a whole day");
  assert.equal(causes("National Sales Manager")[0].thursday, 0.5);
  assert.ok(names("Product Manager").includes("no_plan") && !names("Marketing Manager").includes("no_plan"), "only who owes a weekly plan");
  assert.ok(!names("SFE Manager").some((cause) => ["field_none", "no_records"].includes(cause)));
  assert.deepEqual(names("Regulatory Affairs Supervisor", true, "OF-0004"), ["by_hand"], "a person taken out of every automatic deduction");

  const hours = { model: "flexible" as const, lateBrackets: [{ deduction: "1/8 day", range: "16-30 min" }, { deduction: "1/2 day", range: "46 min or more" }], lateFrom: "9:30", presence: "7h50m", shortBrackets: [{ deduction: "Full day", range: "46 min or more" }] };
  const office = deductionCausesAnswer({ causes: causes("Finance and Admin Manager", true), hours, href: "/x" });
  assert.deepEqual(office.en.rows.slice(1, 3), [
    ["Late after 9:30", "16-30 min: an eighth of a day, 46 min or more: half a day"],
    ["Less than 7 hours 50 minutes between your first and last punch", "46 min or more: a full day"],
  ]);
  assert.equal(office.ar.rows[1][1], "من 16 لـ 30 دقيقة: تُمن يوم، 46 دقيقة أو أكتر: نص يوم");
  assert.match(office.en.s, /only the larger one counts/);
  const grace = deductionCausesAnswer({ causes: causes("Finance and Admin Manager", true), hours: { ...hours, model: "grace", shortBrackets: [] }, href: "/x" });
  assert.equal(grace.en.s, "HR decides on every one before anything is deducted.", "the older hours rule never halves and never takes the larger");
  assert.equal(grace.en.rows.length, office.en.rows.length - 1, "a scale the person does not have is no empty row");
  assert.equal(deductionCausesAnswer({ causes: causes("Finance and Admin Manager", true), hours: null, href: "/x" }).en.rows[1][1], "Could not be read just now");
  const rep = deductionCausesAnswer({ causes: causes("Medical Representative"), hours: null, href: "/x" });
  assert.deepEqual(rep.en.rows[0], ["A working day with nothing recorded in Phoenix CRM", "1 day; Thursday half a day"]);
  assert.doesNotMatch(JSON.stringify([office, rep]), /undefined|NaN|EGP|جنيه|\b3 PM\b|admin work/i, "no money, and none of the review's own signals");
}

async function testAFailedReadIsNotANo() {
  const DOWN = { body: { code: "57014", message: "canceling statement due to statement timeout" }, status: 500 };
  for (const table of ["automated_payroll_runs", "automated_payroll_draft_rows", "daily_deductions_lines", "daily_deductions_disputes", "deductions_candidates", "employees"]) {
    await withPostgrestStandIn({ failReads: { [table]: DOWN }, tables: tables() }, async () => {
      await assert.rejects(getPublishedDeductions(as("MR-1"), TODAY), () => true, `${table} could not be read`);
    });
  }
}

export async function runDeductionsPublishedTests() {
  testAPublishedMonthIsThePayslip();
  testWhatCanCostADay();
  await testAListedDayIsNamedAsUndecided();
  await testOneMonthIsThatMonthAlone();
  await testTheHeadlineNamesOneDayAsOne();
  await testTheMorningRun();
  await testAPartThatIsNotOutIsNeverANo();
  await testAFailedReadIsNotANo();
}
