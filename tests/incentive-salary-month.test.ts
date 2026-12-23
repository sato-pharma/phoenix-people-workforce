import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import type { AccessContext } from "@/lib/auth/permissions";
import { currentCairoDateParts } from "@/lib/i18n/format";
import {
  incentiveSalaryMonthOptions,
  parseIncentiveSalaryMonths,
  resolveIncentiveSalary,
} from "@/lib/incentives/salary-month";
import { getIncentiveSalaryMonths, setIncentiveSalaryMonth } from "@/lib/incentives/salary-month-store";
import { resolveIncentiveSemesterKey } from "@/lib/incentives/semester";

import { withPostgrestStandIn, writesTo, writtenRow, type StandIn } from "./support/postgrest-stand-in.ts";

/**
 * Which salary a FINISHED semester's incentive is worked out on (owner, 23 Dec 2026: "Leave it open for me
 * to choose or add from the system"). One month per semester, for everyone, read from each person's own
 * payslip. Before it, a January raise changed the figure of the semester that ended in December, and a
 * Pedia rep who moved line in January lost the Pedia rule for a semester worked on Pedia.
 */
const superAdmin = { hrId: "b10", role: "Super Admin", scope: "all", source: "session" } as unknown as AccessContext;

function ruleTests() {
  assert.deepEqual(
    incentiveSalaryMonthOptions("2026-S2"),
    ["2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12", "2027-01", "2027-02"],
    "Semester 2 offers its six months and on to February, the month it is paid in",
  );
  assert.deepEqual(incentiveSalaryMonthOptions("2027-S1").slice(-2), ["2027-07", "2027-08"], "Semester 1 runs on to August");
  assert.deepEqual(
    parseIncentiveSalaryMonths({ "2026-S2": "2026-12", "2026-S3": "2026-12", "2027-S1": "2026-12", junk: 4 }),
    { "2026-S2": "2026-12" },
    "a stored value that is not a real semester and month is not a choice",
  );

  const base = {
    months: { "2026-S2": "2026-12" },
    payslips: [
      { baseSalary: 12_000, line: "CNS", month: 1, year: 2027 },
      { baseSalary: 10_000, line: "Pedia", month: 12, year: 2026 },
    ],
    semester: "2026-S2",
    today: { baseSalary: 12_000, line: "CNS" },
    todayPeriod: "2027-01",
  };
  const chosen = resolveIncentiveSalary(base);
  assert.equal(chosen.baseSalary, 10_000, "a January raise does not move the semester that ended in December");
  assert.equal(chosen.line, "Pedia", "nor does a January move to another line");
  assert.match(String(chosen.note), /December 2026 payslip/);

  const running = resolveIncentiveSalary({ ...base, todayPeriod: "2026-12" });
  assert.deepEqual(running, { baseSalary: 12_000, line: "CNS", note: null }, "a semester still running uses today's salary");
  const notChosen = resolveIncentiveSalary({ ...base, months: {} });
  assert.equal(notChosen.baseSalary, 12_000);
  assert.match(String(notChosen.note), /has not been chosen yet/, "until he picks, the tab says it uses today's salary");
  const noPayslip = resolveIncentiveSalary({ ...base, months: { "2026-S2": "2026-08" } });
  assert.equal(noPayslip.baseSalary, 12_000);
  assert.match(String(noPayslip.note), /No payslip was found for August 2026/);
  assert.match(String(resolveIncentiveSalary({ ...base, months: null }).note), /could not be read/, "a failed read is never 'not chosen'");
  const unread = resolveIncentiveSalary({ ...base, payslips: null });
  assert.equal(unread.baseSalary, 12_000);
  assert.match(String(unread.note), /payslips could not be read/, "nor is a failed payslip read 'no payslip'");

  // A manager's sales come from the closing of the line he is on today, so the Pedia rule must not be put
  // on another line's sales: his salary is the chosen month's, his line stays the one the sales are for.
  const manager = resolveIncentiveSalary({ ...base, salesFollowTodaysLine: true });
  assert.equal(manager.baseSalary, 10_000);
  assert.equal(manager.line, "CNS", "the rule follows the sales it scores");
  assert.match(String(manager.note), /line and sales of today/, "and the tab says so");
  const sameLine = resolveIncentiveSalary({ ...base, salesFollowTodaysLine: true, today: { baseSalary: 12_000, line: "Pedia" } });
  assert.match(String(sameLine.note), /December 2026 payslip\.$/, "a manager who stayed reads the plain sentence");
}

async function storeTests() {
  const now = currentCairoDateParts();
  const semester = resolveIncentiveSemesterKey(`${now.year}-${String(now.month).padStart(2, "0")}`);
  assert.ok(semester);
  const [first, second] = incentiveSalaryMonthOptions(semester);
  const tables = (): StandIn["tables"] => ({
    automated_payroll_audit: [],
    automated_payroll_settings: [{ carry_late_expenses: true, id: 1, incentive_salary_months: { [semester]: first } }],
  });
  const down = { body: { code: "57014", message: "canceling statement due to statement timeout" }, status: 500 };

  const saved: StandIn = { tables: tables() };
  await withPostgrestStandIn(saved, async (seen) => {
    assert.deepEqual(await setIncentiveSalaryMonth(superAdmin, { month: second, semester }), { [semester]: second });
    assert.equal(saved.tables.automated_payroll_settings[0].carry_late_expenses, true, "the other switch on the row is left alone");
    const audit = writtenRow(writesTo(seen, "automated_payroll_audit")[0]);
    assert.equal(audit.action, "incentive_salary_month_set");
    assert.deepEqual(audit.detail, { from: first, semester, to: second }, "the change is recorded with what it was");
    assert.deepEqual(await setIncentiveSalaryMonth(superAdmin, { month: null, semester }), {}, "null clears the choice");
  });

  const auditDown: StandIn = { failWrites: { automated_payroll_audit: down }, tables: tables() };
  await withPostgrestStandIn(auditDown, async () => {
    await assert.rejects(setIncentiveSalaryMonth(superAdmin, { month: second, semester }), /^Error: Conflict: the change could not be recorded/);
    assert.deepEqual(
      auditDown.tables.automated_payroll_settings[0].incentive_salary_months,
      { [semester]: first },
      "a change nobody can trace is put back",
    );
  });

  await withPostgrestStandIn({ failReads: { automated_payroll_settings: down }, tables: tables() }, async () => {
    await assert.rejects(getIncentiveSalaryMonths(), /could not be read/, "a failed read throws, never 'not chosen'");
  });

  await withPostgrestStandIn({ tables: tables() }, async (seen) => {
    const refuse = async (access: unknown, month: string | null, key: string, pattern: RegExp) =>
      assert.rejects(setIncentiveSalaryMonth(access as AccessContext, { month, semester: key }), pattern);
    await refuse({ ...superAdmin, role: "CEO" }, second, semester, /^Error: Forbidden/);
    await refuse({ ...superAdmin, source: "dev-header" }, second, semester, /dev-preview session cannot/);
    await refuse(superAdmin, "2020-01", semester, /cannot be used/);
    await refuse(superAdmin, "2020-01", "2020-S1", /only for the semester the Incentive tab is on/);
    assert.equal(writesTo(seen, "automated_payroll_settings").length, 0, "a refusal writes nothing");
  });
}

function wiringTests() {
  const service = readFileSync("src/lib/employee-portal/service.ts", "utf8").replace(/\s+/g, " ");
  assert.ok(service.includes("baseSalary: incentiveSalary.baseSalary, basicSalary: fixedSalary.basicSalary,"), "the payout reads the chosen salary");
  assert.ok(service.includes("pediaSplitApplies({ line: incentiveSalary.line, semester: incentiveWindow?.semester,"), "and the Pedia rule reads the line of the same payslip");
  assert.ok(service.includes("resolveIncentiveWindow({ periods: incentivePeriods, serviceStart, todayPeriod })"), "the window knows when the person joined");
  assert.ok(service.includes("const serviceStart = employee.hireDate;"), "on THIS record: sales never read a re-hired person's earlier one");
  assert.ok(service.includes(">= serviceStart.slice(0, 7)"), "and neither does the salary the incentive uses");
  assert.ok(service.includes("salesFollowTodaysLine: closingRows !== null,"), "a manager scored on the closing keeps the closing's line");
  assert.ok(service.includes("payslips: payrollDashboard?.unread ? null"), "a failed payslip read is told apart from no payslip");
  assert.ok(service.includes("closed: incentiveWindow.complete && !closingUnavailable"), "a semester whose closing could not be read is not called closed");
  assert.ok(service.includes("semester: resolveSemesterKey(todayPeriod), serviceStart, todayPeriod })"), "the running semester is measured apart from the finished one");

  const dashboard = readFileSync("src/components/employee-portal/employee-portal-dashboard.tsx", "utf8");
  assert.equal(dashboard.split("<FinishedSemesterHeading data={data} />").length - 1, 2, "the Pedia tab and the other tab both name the finished semester");
  assert.equal(dashboard.split("<RunningSemesterCard data={data} />").length - 1, 2, "and both show the running one apart");
  assert.ok(!/baseSalary: data\.payroll\.baseSalary/.test(dashboard), "no card on the tab works the incentive out on another salary");
  const workspace = readFileSync("src/components/workspace/admin-shell-employee-pages.tsx", "utf8");
  assert.match(workspace, /access\.role === "Super Admin" \? await incentiveSalaryMonthCard\(\) : null/, "only the Super Admin sees the choice");
}

export async function runIncentiveSalaryMonthTests() {
  ruleTests();
  await storeTests();
  wiringTests();
}
