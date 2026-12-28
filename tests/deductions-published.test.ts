import assert from "node:assert/strict";

import { createAccessContext, type AccessContext } from "@/lib/auth/permissions.ts";
import { getPublishedDeductions, payslipDeductions } from "@/lib/deductions/published.ts";
import { myDeductionsAnswer } from "@/lib/fino/answers.ts";

import { withPostgrestStandIn, type Row } from "./support/postgrest-stand-in.ts";

/**
 * WHAT IS PUBLISHED ABOUT A PERSON'S DEDUCTIONS (owner, 28 Dec 2026: "the first part in December you have no deductions, the
 * second part is not yet published; always answer what is already published").
 *
 * What this pins: a part that is not out is never a "no"; a daily deduction already released is always said; an accepted
 * dispute is not; a published month is read from the payslip; and a failed read throws. Everybody here is invented.
 */

const TODAY = "2026-12-28";
const as = (hrId: string) => createAccessContext({ hrId, loginId: hrId, role: "Medical Rep", source: "session" }) as AccessContext;
const run = (month: number, phase: string, part1: boolean): Row => ({ created_at: `2026-${month}-01T00:00:00Z`, id: `run-${month}`, month, month_key: `2026-${month}`, part1_confirmed_at: part1 ? "2026-12-27T10:00:00Z" : null, phase, published_at: phase === "published" ? "2026-12-10T10:00:00Z" : null, year: 2026 });
const draft = (hrId: string, over: Row = {}): Row => ({ employee_hr_id: hrId, employee_hr_id_compact: hrId.toLowerCase().replace("-", ""), excluded: false, run_id: "run-12", ...over });
const line = (id: string, hrId: string, day: string): Row => ({ amount: 100, category: "crm", dates: [day], days_count: 1, deduction_date: day, employee_hr_id: hrId, employee_hr_id_compact: hrId.toLowerCase().replace("-", ""), employee_name: "Somebody", id, publication_id: "pub", raw_days_count: 1, unit: "days" });
const tables = (over: Record<string, Row[]> = {}): Record<string, Row[]> => ({
  automated_payroll_draft_rows: [draft("MR-1"), draft("OF-1", { p1od_vacation_value: 50 })],
  automated_payroll_runs: [run(12, "part2", true), run(11, "published", true)],
  daily_deductions_disputes: [{ employee_hr_id_compact: "mr1", id: "d1", line_id: "won", status: "accepted" }],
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
  await testAPartThatIsNotOutIsNeverANo();
  await testAFailedReadIsNotANo();
}
