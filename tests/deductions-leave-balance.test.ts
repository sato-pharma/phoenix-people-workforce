import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  decisionAfterLeaveBalanceCharge,
  isLeaveBalanceReason,
  planLeaveBalanceCharge,
} from "../src/lib/deductions/leave-balance.ts";
import { LEAVE_BALANCE_CATEGORIES, isLeaveBalanceCategory } from "../src/lib/deductions/types.ts";
import { foldLeaveBalanceCharges } from "../src/lib/deductions/leave-balance-ledger.ts";
import type { EmployeeDirectoryRow } from "../src/lib/employees/employee-directory.ts";
import { withPostgrestStandIn } from "./support/postgrest-stand-in.ts";
import {
  calculateVacationPayment,
  carriedVacationDays,
  getVacationBalancePeriod,
  isWithinFirstSixMonths,
  pastVacationBalancePeriods,
} from "../src/lib/vacation/calculations.ts";
import { createAccessContext } from "../src/lib/auth/permissions.ts";
import { DEPARTED_EMPLOYMENT_STATUSES, hasDepartedEmployment } from "../src/lib/auth/session-lifecycle.ts";
import { currentCairoDateOnlyIso } from "../src/lib/i18n/format.ts";
import {
  annualBalanceLedgerDays,
  buildEmployeeEligibilityRows,
  calculatePaymentForRequest,
  getCarriedDaysFromPreviousPeriods,
  getVacationReportData,
  requestableAnnualLeaveDays,
} from "../src/lib/vacation/service.ts";
import { annualBalanceLabel, carriedLeaveDebtLabel, movedInLeaveLabel } from "../src/lib/vacation/report-display.ts";

/**
 * Deductions → "Deduct from leave balance" / "Return to salary" (owner, 2026-10-09).
 *
 *   "if someone have a crm with no record or half day, instead of deducting from salary add a button
 *    deduct from leave balance, and when it appears in his leave report it must show him the comment
 *    that I will write."
 *
 * His answers: annual balance only · take what is there and leave the rest on salary · the comment is
 * required and the employee reads it as written · it can be undone.
 *
 * 🔴 The second answer was REPLACED on 2026-12-09, in his words: "even if employee have no balance
 * make his balance negative if i chose this option". The whole deduction now comes off the balance,
 * which may go below zero, and nothing is left on salary. Section 10 pins it.
 *
 * Widened hours later, same day, on his word — "also show the deduct from balance in unpaid and
 * insufficient" — to Unpaid Vacation and Insufficient Balance Vacation. Section 0 pins the list and
 * every gate that has to agree with it.
 *
 *   1. the split between leave and salary, and the decision it leaves on the row;
 *   2. the ledger fold — a give-back nets the charge out, a re-charge shows the NEW comment;
 *   3. the balance the report and the portal show subtracts the days;
 *   4. the wiring that keeps the two sides from disagreeing: the decision guard, the route, the
 *      migration's shape, the screens that show the button and the comment;
 *   5. the first-six-months override he added once the widening landed — the accrued days are
 *      charged, the block on REQUESTING paid leave is untouched.
 *   6. an already-cleared row can be charged, and a PART charge on one puts nothing back on salary;
 *   7. the balance the Vacation Report shows goes DOWN by the charged days — for every row in that
 *      cohort, so the figure moves the way he asked — while the row still says the employee cannot
 *      request paid leave and the employee's own portal tile still offers them nothing; it counts
 *      EVERY annual-balance pool, says so when it cannot read them, and accrues by completed month.
 *   8. someone who has LEFT is SAID, never refused — the dialog names the day he stopped working and
 *      the charge still goes through, in both views, and the already-charged view actually reads it.
 *   9. a leaver whose balance has actually been spent GETS A ROW on the Entitlements tab, saying so,
 *      without widening request visibility and without moving the active-workforce totals.
 *  10. an EMPTY or short balance is charged anyway and goes BELOW ZERO — on the dialog, in the
 *      Vacation Report and in the audit line — while a balance that cannot be WORKED OUT still
 *      refuses, and what the employee may request never reads below zero.
 *  11. a debt left at a leave-period ROLLOVER comes off the next period's Balance on the report —
 *      the same figure the next request is priced against, through the one shared fold — and is
 *      said on the row, while Used stays this period's own days and the portal tile keeps its floor.
 */

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

function employee(hrId: string): EmployeeDirectoryRow {
  return {
    departmentName: "Sales",
    displayName: `Employee ${hrId}`,
    employmentStatus: "active",
    fullName: `Employee ${hrId}`,
    hireDate: "2023-01-10",
    hrId,
    lineName: "CNS",
    managerHrId: "A-1",
    managerName: "Manager One",
  } as unknown as EmployeeDirectoryRow;
}

type LedgerRow = Parameters<typeof foldLeaveBalanceCharges>[0][number];
function ledger(over: Partial<LedgerRow> & Pick<LedgerRow, "id" | "days">): LedgerRow {
  return {
    comment: null,
    created_at: "2026-10-09T10:00:00Z",
    created_by: "B-10",
    deduction_candidate_id: "cand-1",
    employee_hr_id: "MR-1",
    reverses_charge_id: null,
    work_date: "2026-09-27",
    ...over,
  } as LedgerRow;
}

export async function runDeductionsLeaveBalanceTests() {
  // 0. THE CATEGORIES, AND THE FOUR GATES THAT MUST AGREE ON THEM. Owner, 2026-10-09: "also show the
  // deduct from balance in unpaid and insufficient". A tab that shows the button while any one of the
  // other gates still refuses it is the whole failure mode — so the list is pinned once, and each
  // gate is checked for reading THAT list rather than a second copy of it.
  {
    assert.deepEqual(
      [...LEAVE_BALANCE_CATEGORIES],
      ["crm", "crm_half_day", "unpaid_vacation", "insufficient_balance_vacation"],
      "the leave-balance button covers CRM, CRM half day, Unpaid Vacation and Insufficient Balance Vacation",
    );
    assert.ok(isLeaveBalanceCategory("unpaid_vacation"), "Unpaid Vacation must be chargeable to the leave balance");
    assert.ok(isLeaveBalanceCategory("insufficient_balance_vacation"), "Insufficient Balance Vacation must be chargeable to the leave balance");
    assert.ok(!isLeaveBalanceCategory("fingerprint"), "a fingerprint deduction is not a leave day");
    assert.ok(!isLeaveBalanceCategory("loan") && !isLeaveBalanceCategory("other") && !isLeaveBalanceCategory(null));

    const workspace = read("src/components/admin/deductions-workspace.tsx");
    assert.match(
      workspace,
      /isLeaveBalanceCategory\(row\.category\) && row\.unit === "days"/,
      "the workspace must decide which rows show the button from the shared list, never from its own category test",
    );
    assert.match(workspace, /isLeaveBalanceCategory,[\s\S]{0,200}from "@\/lib\/deductions\/types\.ts"/);

    const decide = read("src/lib/deductions/service.ts");
    assert.match(
      decide,
      /input\.viaLeaveBalance !== true && isLeaveBalanceCategory\(candidateRow\.category\)/,
      "the decide guard must cover every category the button reaches, or a bulk decide takes the same day from salary AND leave",
    );

    const charge = read("src/lib/deductions/leave-balance.ts");
    assert.match(charge, /if \(!categoryTakesLeaveBalance\(candidate\.category\)\)/, "the charge service must gate on the shared list");
    assert.ok(
      !/LEAVE_BALANCE_CATEGORIES = \[/.test(charge),
      "the list must not be declared a second time here — types.ts owns it",
    );

    const sql = read("supabase/migrations/20261009210000_deductions_leave_balance_vacation_categories.sql");
    assert.match(
      sql,
      /category not in \('crm', 'crm_half_day', 'unpaid_vacation', 'insufficient_balance_vacation'\)/,
      "the database function is the last gate and must name the same four categories",
    );
    assert.match(sql, /pg_advisory_xact_lock\(hashtext\(lower\(p_employee_hr_id\)\)\)/, "the widening must not drop the per-employee lock");
    assert.match(sql, /The annual balance changed while this was being saved/, "the widening must not drop the moved-balance refusal");
    // A migration that redefines a public SECURITY DEFINER function must restate its own revoke:
    // anon and authenticated inherit EXECUTE through PUBLIC membership, and a file that defines one
    // and says nothing about grants reads exactly like one that opened it up. check-migrations.mjs
    // fails the required `validate` job over this, which is how it was caught here.
    assert.match(
      sql,
      /revoke execute on function public\.phx_deductions_charge_leave_balance\([^)]*\) from public, anon, authenticated;/,
      "the redefinition must revoke EXECUTE from public, anon and authenticated",
    );
    assert.match(sql, /grant execute on function public\.phx_deductions_charge_leave_balance\([^)]*\) to service_role;/);
  }

  // 1a. THE CHARGE. The WHOLE deduction comes off the balance, whatever it holds (owner, 2026-12-09:
  // "even if employee have no balance make his balance negative if i chose this option"). Until then
  // a short balance took what was there and left the rest on salary, and an empty one took nothing.
  {
    assert.deepEqual(planLeaveBalanceCharge({ dueDays: 1, balanceDays: 5 }), {
      chargeDays: 1,
      salaryDays: 0,
      overdrawnDays: 0,
      balanceAfterDays: 4,
    });
    assert.deepEqual(
      planLeaveBalanceCharge({ dueDays: 3, balanceDays: 1.5 }),
      { chargeDays: 3, salaryDays: 0, overdrawnDays: 1.5, balanceAfterDays: -1.5 },
      "a short balance is charged the whole deduction and goes below zero — nothing stays on salary",
    );
    assert.deepEqual(planLeaveBalanceCharge({ dueDays: 0.5, balanceDays: 0.5 }), {
      chargeDays: 0.5,
      salaryDays: 0,
      overdrawnDays: 0,
      balanceAfterDays: 0,
    });
    assert.deepEqual(
      planLeaveBalanceCharge({ dueDays: 2, balanceDays: 0 }),
      { chargeDays: 2, salaryDays: 0, overdrawnDays: 2, balanceAfterDays: -2 },
      "an EMPTY balance is charged — the refusal he read is gone",
    );
    assert.deepEqual(
      planLeaveBalanceCharge({ dueDays: 1, balanceDays: -2 }),
      { chargeDays: 1, salaryDays: 0, overdrawnDays: 1, balanceAfterDays: -3 },
      "someone already below zero goes further below, and only THIS charge's days count as overdrawn by it",
    );
    assert.deepEqual(
      planLeaveBalanceCharge({ dueDays: 2, balanceDays: null }),
      { chargeDays: 2, salaryDays: 0, overdrawnDays: 0, balanceAfterDays: null },
      "an unknown balance promises nothing about the balance — the caller refuses on the read's own refusal",
    );
    assert.deepEqual(planLeaveBalanceCharge({ dueDays: 0, balanceDays: 4 }), {
      chargeDays: 0,
      salaryDays: 0,
      overdrawnDays: 0,
      balanceAfterDays: 4,
    });
  }

  // 1b. THE DECISION. Fully covered → cleared with nothing left on salary; part covered → approved for
  // payroll for ONLY the days leave could not pay. The comment is carried into the reason.
  {
    const full = decisionAfterLeaveBalanceCharge({ chargeDays: 1, salaryDays: 0, dueDays: 1, comment: "  Agreed with the manager  " });
    assert.equal(full.status, "Do Not Take Action");
    assert.equal(full.appliedValue, null);
    assert.ok(full.reason.includes("Agreed with the manager"));
    assert.ok(isLeaveBalanceReason(full.reason), "the reason must be recognisable, so an interrupted return can be finished");

    const part = decisionAfterLeaveBalanceCharge({ chargeDays: 1.5, salaryDays: 1.5, dueDays: 3, comment: "Balance ran out" });
    assert.equal(part.status, "Approved for Payroll");
    assert.equal(part.appliedValue, 1.5, "payroll must charge only the days the leave balance could not pay");
    assert.ok(isLeaveBalanceReason(part.reason));
    assert.ok(!isLeaveBalanceReason("Approved for payroll after review (2026-09)"));
  }

  // 2. THE LEDGER FOLD.
  {
    const charge = ledger({ id: 1, days: 1, comment: "First comment" });
    assert.equal(foldLeaveBalanceCharges([charge]).get("cand-1")?.days, 1);
    assert.equal(foldLeaveBalanceCharges([charge]).get("cand-1")?.comment, "First comment");

    const giveBack = ledger({ id: 2, days: -1, reverses_charge_id: 1, comment: null });
    assert.equal(foldLeaveBalanceCharges([charge, giveBack]).has("cand-1"), false, "a returned deduction is no longer on leave");

    const again = ledger({ id: 3, days: 0.5, comment: "Second comment" });
    const live = foldLeaveBalanceCharges([charge, giveBack, again]).get("cand-1");
    assert.equal(live?.days, 0.5);
    assert.equal(live?.comment, "Second comment", "the employee must read the CURRENT comment, never the returned one");

    assert.equal(foldLeaveBalanceCharges([ledger({ id: 9, days: 1, deduction_candidate_id: null, comment: "x" })]).size, 0, "a weekly-review charge is not a deductions charge");
  }

  // 3. THE BALANCE. 21 days, 1 taken for a deduction in the period → 20 left; a charge in another
  // period or for someone else changes nothing.
  {
    const today = "2026-06-15";
    const rep = employee("MR-1");
    const base = buildEmployeeEligibilityRows({ allScopedRows: [], employees: [rep], filters: {}, today });
    assert.equal(base[0]?.annualBalanceDays, 21);
    const charged = buildEmployeeEligibilityRows({
      allScopedRows: [],
      employees: [rep],
      filters: {},
      today,
      balanceCharges: [{ employeeHrId: "mr-1", workDate: "2026-03-02", days: 1 }],
    });
    assert.equal(charged[0]?.annualUsedDays, 1, "the days taken for a deduction count as used (HR id matched case-insensitively)");
    assert.equal(charged[0]?.annualBalanceDays, 20);
    const elsewhere = buildEmployeeEligibilityRows({
      allScopedRows: [],
      employees: [rep],
      filters: {},
      today,
      balanceCharges: [
        { employeeHrId: "MR-1", workDate: "2024-03-02", days: 1 },
        { employeeHrId: "MR-2", workDate: "2026-03-02", days: 1 },
      ],
    });
    assert.equal(elsewhere[0]?.annualBalanceDays, 21, "another period, or another person, must not touch this balance");
    // A re-hired person's charge written under their EARLIER record counts here too, as it does when a
    // request is priced (CN-0013 was B-3, src/lib/employees/continuous-service.ts).
    const rehired = employee("CN-0013");
    const rehiredBalance = (balanceCharges: Array<{ employeeHrId: string; workDate: string; days: number }>) =>
      buildEmployeeEligibilityRows({ allScopedRows: [], employees: [rehired], filters: {}, today, balanceCharges })[0]?.annualBalanceDays ?? NaN;
    assert.equal(rehiredBalance([]) - rehiredBalance([{ employeeHrId: "B-3", workDate: "2026-05-04", days: 2 }]), 2, "a charge under the earlier HR id comes off the report's balance");
  }

  // 4a. THE DECISION GUARD. recordDecision refuses to decide a charged CRM deduction unless the call
  // comes from the leave-balance service itself — otherwise a bulk "Approve" would take the day from
  // salary AND leave.
  {
    const source = read("src/lib/deductions/service.ts");
    assert.match(source, /input\.viaLeaveBalance !== true && isLeaveBalanceCategory\(candidateRow\.category\)/);
    assert.match(source, /getLeaveBalanceChargeForCandidate\(input\.candidateId\)/);
    assert.ok(
      source.indexOf("getLeaveBalanceChargeForCandidate(input.candidateId)") < source.indexOf('.upsert(payload, { onConflict: "candidate_id" })'),
      "the guard must run before the decision is written",
    );
    assert.match(source, /if \(row\.source === "deductions"\) continue;/, "the weekly-review guard must not read a deductions charge as its own");
    const service = read("src/lib/deductions/leave-balance.ts");
    assert.equal((service.match(/viaLeaveBalance: true/g) ?? []).length, 2, "both the charge and the return decide through the bypass");
    assert.match(service, /assertDeductionsDecisionActor\(input\.actor\)/, "Super Admin only");
    assert.match(service, /write the comment the employee will read/, "the comment is required");
    assert.match(service, /phx_deductions_return_leave_balance[\s\S]{0,400}the deduction could not be updated/, "a charge whose decision failed is given straight back");
    const claimAt = service.indexOf("they are still charged to the balance");
    const reReadAt = service.lastIndexOf("await getLeaveBalanceChargeForCandidate(candidate.id)", claimAt);
    assert.ok(
      reReadAt > service.indexOf("if (giveBackError) {") && service.slice(reReadAt, claimAt).includes("if (stillCharged === false) throw decisionError;"),
      "a give-back that answered with an error may have been saved, so the days are called still charged only after the charge is read again",
    );
  }

  // 4b. THE ROUTE and its registry entry.
  {
    const route = read("app/api/admin/deductions/leave-balance/route.ts");
    assert.match(route, /assertSameOriginMutation\(request\)/);
    assert.match(route, /assertPermission\(access, "deductions", "approve"\)/);
    const registry = read("src/lib/security/access-registry.ts");
    assert.match(registry, /methods: \["POST"\], pattern: "\/api\/admin\/deductions\/leave-balance"[^\n]*csrfRequired: true/);
    assert.match(registry, /methods: \["GET"\], pattern: "\/api\/admin\/deductions\/leave-balance"/);
    const candidates = read("app/api/admin/deductions/candidates/route.ts");
    assert.match(candidates, /leaveBalanceCharge: leaveBalanceCharges\.get\(candidate\.id\) \?\? null/);
  }

  // 4c. THE MIGRATION. Same ledger every balance read already sums; the comment is required by the
  // table itself; the charge takes the per-employee lock a leave approval takes and refuses with 40001
  // when the balance moved; a return writes a mirroring negative row, never an edit.
  {
    const sql = read("supabase/migrations/20261009200000_deductions_leave_balance_charges.sql");
    assert.match(sql, /source = 'deductions' and settlement_id is null and digest_line_id is null\s+and deduction_candidate_id is not null and comment is not null and btrim\(comment\) <> ''/);
    assert.match(sql, /pg_advisory_xact_lock\(hashtext\(lower\(p_employee_hr_id\)\)\)/);
    assert.match(sql, /errcode = '40001'/);
    assert.match(sql, /-v_charge\.days, v_charge\.period_start, v_charge\.period_end, p_actor_hr_id, v_charge\.id/);
    assert.ok(!/phx_apply_vacation_paid_approval/.test(sql.replace(/--[^\n]*/g, "")), "no balance reader is redefined: they all sum days already");
    assert.match(sql, /where days > 0 and source = 'weekly_review'/, "the one-charge-per-day index stays the weekly review's");
  }

  // 4d. THE SCREENS. The button, the required comment, the undo, and the employee's view.
  {
    const workspace = read("src/components/admin/deductions-workspace.tsx");
    assert.match(workspace, /Deduct from leave balance/);
    assert.match(workspace, /Return to salary/);
    assert.match(workspace, /disabled=\{busy \|\| loading \|\| !preview \|\| Boolean\(preview\.refusal\) \|\| !comment\.trim\(\)\}/, "no save without a comment");
    assert.match(workspace, /rows\.filter\(\(row\) => !row\.leaveBalanceCharge\) : \[\]/, "a charged row cannot be bulk-decided");
    const report = read("src/components/vacation/vacation-report.tsx");
    assert.match(report, /whitespace-pre-wrap break-words[^"]*">\{row\.comment\}</, "the comment is shown exactly as written");
    const service = read("src/lib/vacation/service.ts");
    assert.match(service, /leaveBalanceDeductions: \{/);
    // The charges SECTION shows the deductions fold; the Used and Balance columns are handed EVERY
    // annual-balance day instead (annualBalanceLedgerDays), or a weekly-review charge and a payroll
    // settlement go missing from Used and the Balance column reads above the request price.
    assert.match(service, /balanceCharges: annualLedgerRead\.rows/);
    assert.match(service, /balanceChargesUnavailable: annualLedgerRead\.failed/);
    assert.ok(
      !/balanceCharges: leaveBalanceRead\.charges/.test(service),
      "the entitlement rows must not be handed the deductions fold alone — that is only one of the three pools a request is priced against",
    );
  }

  // 5. THE FIRST-SIX-MONTHS OVERRIDE (owner, 2026-10-09, after the widening: charge the ACCRUED days
  // and override the block). Without it the button was decoration on the tab he asked for it on —
  // every live Unpaid Vacation row on production is `first_six_months` (16 in September, 23 in
  // August, 8 in July, measured the same day), so each one refused.
  {
    // The rule itself still exists, and still says what it always said.
    assert.ok(isWithinFirstSixMonths({ hireDate: "2026-08-02", referenceDate: "2026-09-26" }));
    assert.ok(!isWithinFirstSixMonths({ hireDate: "2026-08-02", referenceDate: "2027-03-01" }));
    assert.ok(!isWithinFirstSixMonths({ hireDate: null, referenceDate: "2026-09-26" }));
    // Six months from the 31st end on the LAST day of a shorter month, never three days into the next:
    // hired 31 Aug 2026, the six months are complete on 28 Feb 2027.
    assert.ok(isWithinFirstSixMonths({ hireDate: "2026-08-31", referenceDate: "2027-02-27" }));
    assert.ok(
      !isWithinFirstSixMonths({ hireDate: "2026-08-31", referenceDate: "2027-02-28" }),
      "HEADLINE: 31 Aug + 6 months is 28 Feb, not 3 Mar",
    );

    // A LEAVE REQUEST is unchanged: a man 8 weeks in still cannot take paid annual leave.
    const asRequested = calculateVacationPayment({
      approvedPaidDaysInPeriod: 0,
      durationDays: 1,
      employeeHrId: "MR-7",
      hireDate: "2026-08-02",
      startDate: "2026-09-26",
      vacationType: "annual",
    });
    assert.equal(asRequested.unpaidReason, "first_six_months");
    assert.equal(asRequested.paidDurationDays, 0, "the six-month block on REQUESTING paid leave must not move");

    // The BUTTON spends what he has already earned: 15 days a year accrued monthly from his hire
    // date, so one completed month (02 Aug → 26 Sep) is 1.25 days — enough for this one day.
    const asCharged = calculateVacationPayment({
      allowFirstSixMonths: true,
      approvedPaidDaysInPeriod: 0,
      durationDays: 1,
      employeeHrId: "MR-7",
      hireDate: "2026-08-02",
      startDate: "2026-09-26",
      vacationType: "annual",
    });
    assert.equal(asCharged.unpaidReason, null, "the override must price the day instead of refusing it");
    assert.equal(asCharged.entitlementDays, 1.25);
    assert.equal(asCharged.balanceBeforeDays, 1.25);
    assert.equal(asCharged.paidDurationDays, 1);
    assert.deepEqual(
      planLeaveBalanceCharge({ dueDays: 1, balanceDays: asCharged.entitlementDays - asCharged.usedPaidDays }),
      { chargeDays: 1, salaryDays: 0, overdrawnDays: 0, balanceAfterDays: 0.25 },
      "a first-six-months day with enough accrued comes wholly off leave",
    );

    // A joiner with no completed month has accrued nothing. Until 2026-12-09 the dialog refused and
    // the day stayed on salary; the day is charged now and the balance goes below zero, to be paid
    // back by the first month that completes.
    const brandNew = calculateVacationPayment({
      allowFirstSixMonths: true,
      approvedPaidDaysInPeriod: 0,
      durationDays: 1,
      employeeHrId: "MR-8",
      hireDate: "2026-09-20",
      startDate: "2026-09-26",
      vacationType: "annual",
    });
    assert.equal(brandNew.entitlementDays, 0);
    assert.equal(brandNew.paidDurationDays, 0);
    assert.deepEqual(planLeaveBalanceCharge({ dueDays: 1, balanceDays: brandNew.entitlementDays - brandNew.usedPaidDays }), {
      chargeDays: 1,
      salaryDays: 0,
      overdrawnDays: 1,
      balanceAfterDays: -1,
    });

    // The partial rule he set for CRM is REPLACED (2026-12-09): 3 days against 1.25 accrued takes all 3.
    const shortBalance = calculateVacationPayment({
      allowFirstSixMonths: true,
      approvedPaidDaysInPeriod: 0,
      durationDays: 3,
      employeeHrId: "MR-7",
      hireDate: "2026-08-02",
      startDate: "2026-09-26",
      vacationType: "annual",
    });
    assert.deepEqual(
      planLeaveBalanceCharge({ dueDays: 3, balanceDays: shortBalance.entitlementDays - shortBalance.usedPaidDays }),
      { chargeDays: 3, salaryDays: 0, overdrawnDays: 1.75, balanceAfterDays: -1.75 },
    );

    // THE WIRING. Only the deductions charge passes the flag, and the read no longer refuses the reason.
    const charge = read("src/lib/deductions/leave-balance.ts");
    assert.match(charge, /allowFirstSixMonths: true,/, "the leave-balance read must ask for the accrued days");
    assert.match(
      charge,
      /if \(snapshot\.unpaidReason === "missing_hire_date"\) \{/,
      "first_six_months must no longer be refused by the balance read — only a missing hire date is",
    );
    assert.ok(
      !/unpaidReason === "first_six_months"/.test(charge),
      "a leftover first_six_months refusal would put the whole tab back to refusing every row",
    );
    const calculations = read("src/lib/vacation/calculations.ts");
    assert.match(
      calculations,
      /if \(!input\.allowFirstSixMonths && isWithinFirstSixMonths\(/,
      "the block must stay on by default — the override is opt-in",
    );
    const vacationService = read("src/lib/vacation/service.ts");
    assert.match(
      vacationService,
      /allowFirstSixMonths: input\.allowFirstSixMonths,/,
      "calculatePaymentForRequest must pass the caller's flag through to the calculator",
    );
    assert.ok(
      !/allowFirstSixMonths: true/.test(vacationService),
      "the vacation service must never turn the override on for itself — only the deductions charge asks for it",
    );
    // The entitlement row needs the accrued balance, and reads it off the snapshot it already holds
    // (roundDays(max(0, entitlementDays - usedPaidDays)) — the annual path's own arithmetic, on the
    // two fields the snapshot carries identically with the flag and without it). Section 7 asserts
    // that figure on the ROW. An earlier draft called the calculator a second time behind a guard and
    // pinned it with the guard's exact text plus a 200-character window: it broke on a rename or a
    // reformat, and still allowed the override to reach any other field inside the window.
    // The Super Admin is told what the charge is spending — neutrally worded, like every other
    // string this app shows (tests/neutral-wording.test.ts, which caught the first draft of it).
    assert.match(
      read("src/components/admin/deductions-workspace.tsx"),
      /Still inside the first six months, so this spends days already accrued but not yet available to request/,
    );
  }

  // 6. AN ALREADY-CLEARED ROW CAN BE CHARGED (owner, 2026-10-09, after he pressed the button and read
  // "This deduction is already cleared"). 9 of the 16 live September rows are "Do Not Take Action", so
  // the refusal was the second thing standing between the button and the tab he asked for it on.
  //
  // 🔴 The load-bearing half is what a PART-covered cleared row does. Clearing the row stopped the
  // salary deduction; a charge must not quietly start one again for the days leave could not pay.
  {
    const clearedPart = decisionAfterLeaveBalanceCharge({
      alreadyCleared: true,
      chargeDays: 1.25,
      salaryDays: 1.75,
      dueDays: 3,
      comment: "Taking what the balance has",
    });
    assert.equal(clearedPart.status, "Do Not Take Action", "a cleared row stays cleared after a part charge");
    assert.equal(clearedPart.appliedValue, null, "the days leave could not pay must NOT be put on salary — the row was waived");
    assert.match(clearedPart.reason, /stay cleared and reach no salary/);
    assert.ok(isLeaveBalanceReason(clearedPart.reason), "a return must still recognise its own reason");

    // The same split on a row that was NOT cleared is unchanged: the remainder goes to payroll.
    const livePart = decisionAfterLeaveBalanceCharge({ chargeDays: 1.25, salaryDays: 1.75, dueDays: 3, comment: "x" });
    assert.equal(livePart.status, "Approved for Payroll");
    assert.equal(livePart.appliedValue, 1.75);
    assert.equal(
      decisionAfterLeaveBalanceCharge({ alreadyCleared: false, chargeDays: 1.25, salaryDays: 1.75, dueDays: 3, comment: "x" }).appliedValue,
      1.75,
      "an explicit false must behave exactly like an absent flag",
    );

    // Full coverage is the same either way — nothing was on salary to begin with.
    const clearedFull = decisionAfterLeaveBalanceCharge({ alreadyCleared: true, chargeDays: 1, salaryDays: 0, dueDays: 1, comment: "y" });
    assert.equal(clearedFull.status, "Do Not Take Action");
    assert.equal(clearedFull.appliedValue, null);

    const charge = read("src/lib/deductions/leave-balance.ts");
    assert.ok(
      !/already cleared — there is nothing to take from the leave balance/.test(charge),
      "neither the dialog nor the charge may refuse a cleared row any more",
    );
    assert.match(charge, /const alreadyCleared = candidate\.decisionStatus === "Do Not Take Action";/);
    assert.match(
      charge,
      /decisionAfterLeaveBalanceCharge\(\{ \.\.\.plan, alreadyCleared, dueDays, comment \}\)/,
      "the charge must pass the flag, or a part-covered cleared row goes back onto salary",
    );
    assert.match(
      charge,
      /salaryDays: alreadyCleared \? 0 : plan\.salaryDays,/,
      "the dialog must not promise salary days on a row that has none",
    );
    assert.match(charge, /return \{ chargedDays: plan\.chargeDays, salaryDays: after\.appliedValue \?\? 0,/);

    // The dialog and the save must agree about a released line — the preview used to offer a charge
    // the save then refused, which is the one failure mode this button is designed against.
    assert.match(
      charge,
      /const pushed = await loadActivePushedLineIdByCandidate\(candidate\.monthKey\);[\s\S]{0,600}already released to the employee — withdraw it first, then take it from the leave balance/,
      "the preview must run the same released-line check the charge runs",
    );

    assert.match(
      read("src/components/admin/deductions-workspace.tsx"),
      /This row is already cleared, so nothing is on salary[\s\S]{0,160}Return to salary puts it back to Pending/,
    );
  }
  // 7. THE BALANCE THE VACATION REPORT SHOWS MUST GO DOWN BY THE CHARGED DAYS (owner, 2026-10-09:
  // "make the entitlments of the peoplw qho got this decrease by number of days", then "in vacation
  // report"). Sections 5 and 6 made the button able to charge the tab he asked for it on; the days
  // then landed in the Entitlements tab's Used column while Balance stayed on 0, because inside the
  // first six months calculateVacationPayment answers balanceBeforeDays: 0 flat. Every live charge
  // is on someone inside that window, so the whole screen read as though nothing had been spent.
  //
  // 🔴 AND THE FIRST DRAFT MOVED THE NUMBER THE WRONG WAY. Overriding the figure only for someone who
  // ALREADY had a charge left an uncharged joiner reading 0 and put a charged one on 0.25: the Balance
  // column ROSE when a day was spent, and the colleague who had spent nothing read poorer than the one
  // who had. The accrued balance is what every first-six-months row carries now, charged or not, so a
  // charge subtracts from it and Entitlement - Used adds up for the whole cohort.
  {
    const JOINER_TODAY = "2026-09-26";
    const joiner = { ...employee("MR-9"), hireDate: "2026-08-02" } as EmployeeDirectoryRow;
    const rows = (balanceCharges?: Array<{ employeeHrId: string; workDate: string; days: number }>) =>
      buildEmployeeEligibilityRows({ allScopedRows: [], balanceCharges, employees: [joiner], filters: {}, today: JOINER_TODAY });

    // One completed month since 02 Aug: 15/12 of a day accrued, and nothing charged yet. Balance is
    // that accrued figure, so the three columns agree (1.25 - 0 = 1.25) before anything is spent.
    const before = rows()[0];
    assert.equal(before?.annualEntitlementDays, 1.25, "the accrued first-year entitlement is what the row carries");
    assert.equal(before?.annualUsedDays, 0);
    assert.equal(before?.annualBalanceDays, 1.25, "an uncharged first-six-months row shows what it has accrued, not a flat 0");

    const after = rows([{ employeeHrId: "MR-9", workDate: "2026-09-10", days: 1 }])[0];
    assert.equal(after?.annualUsedDays, 1, "the charged day is used");
    assert.equal(after?.annualBalanceDays, 0.25, "the charged day must come off the balance the Vacation Report shows");
    assert.ok(
      (after?.annualBalanceDays ?? 0) < (before?.annualBalanceDays ?? 0),
      "the figure he reads must go DOWN when a day is charged — the ask itself, and what the first draft had backwards",
    );

    // The thing that must NOT move with it: he is still inside his first six months, so the row must
    // still tell HR he cannot request paid leave. Reading "eligible" here would invite exactly the
    // paid approval the rule exists to prevent.
    assert.equal(after?.eligibilityStatus, "first_six_months", "the override must not make him look eligible");
    assert.equal(after?.eligibleForAnnualPaidLeave, false);
    assert.ok((after?.daysUntilEligibility ?? 0) > 0, "the countdown to paid eligibility must survive the override");
    assert.ok(
      !after?.reviewFlags.includes("No paid annual balance remaining"),
      "the review flags are read off the unoverridden snapshot, so no new flag may appear",
    );

    // 🔴 AND HIS OWN PORTAL TILE MUST NOT OFFER THOSE DAYS. The report shows the accrued balance so HR
    // can see the charge land; the rep still cannot request a paid day, and the request screen the tile
    // links to prices it unpaid. "Annual leave left: 0.25 days" there would contradict the next screen
    // one click away — getEmployeeAnnualLeaveBalanceDays returns exactly this figure.
    assert.equal(requestableAnnualLeaveDays(after!), 0, "a day the request flow refuses is not a day left");
    assert.equal(requestableAnnualLeaveDays(before!), 0, "and that holds with no charge on the row either");

    // The block itself is untouched: with nobody passing the flag the calculator still refuses, which
    // is what keeps a leave REQUEST priced unpaid however the report's own column reads.
    const priced = calculateVacationPayment({
      approvedPaidDaysInPeriod: 0,
      durationDays: 1,
      employeeHrId: "MR-9",
      hireDate: "2026-08-02",
      startDate: JOINER_TODAY,
      vacationType: "annual",
    });
    assert.equal(priced.unpaidReason, "first_six_months", "without the flag the six-month block must still answer");
    assert.equal(priced.balanceBeforeDays, 0, "and still price the request against an empty balance");

    // Half a day decreases it by half a day. A charge past the accrual floored at 0 here until
    // 2026-12-09; it reads BELOW ZERO now, because the button charges the whole deduction whatever
    // the balance holds and a floor would hide the days he chose to charge (section 10).
    assert.equal(rows([{ employeeHrId: "MR-9", workDate: "2026-09-10", days: 0.5 }])[0]?.annualBalanceDays, 0.75);
    assert.equal(rows([{ employeeHrId: "MR-9", workDate: "2026-09-10", days: 3 }])[0]?.annualBalanceDays, -1.75);

    // A charge dated outside this balance period belongs to another leave year and must not touch it —
    // the row reads exactly what it reads with no charge at all.
    assert.equal(rows([{ employeeHrId: "MR-9", workDate: "2026-07-30", days: 1 }])[0]?.annualBalanceDays, 1.25);

    // 🔴 EVERY ANNUAL-BALANCE POOL COUNTS, NOT THE DEDUCTIONS FOLD ALONE. approvedPaidDaysInPeriod —
    // what actually prices a request — counts request days PLUS attendance_annual_balance_charges
    // with no source filter PLUS the payroll settlements. The tab was handed only the
    // source = 'deductions' fold, so a day the weekly attendance review had charged, or one payroll
    // had settled, never reached Used and left Balance reading higher than the request price. The row
    // builder sums whatever it is given, so what matters is that the reader fetches both pools and
    // filters neither by source.
    {
      const seen: Array<{ table: string; filters: string[] }> = [];
      const rowsByTable: Record<string, Array<Record<string, unknown>>> = {
        attendance_annual_balance_charges: [
          { employee_hr_id: "MR-9", work_date: "2026-09-10", days: 1 },
          { employee_hr_id: "mr-9", work_date: "2026-09-11", days: 0.5 },
          { employee_hr_id: "MR-9", work_date: "2026-09-10", days: -1 },
        ],
        payroll_copilot_vacation_settlements: [
          { employee_hr_id_compact: "mr9", start_date: "2026-09-15", balance_days_consumed: 2 },
        ],
      };
      const client = {
        from(table: string) {
          const entry = { table, filters: [] as string[] };
          seen.push(entry);
          const builder: Record<string, (...args: unknown[]) => unknown> = {};
          for (const method of ["select", "in", "is", "eq", "gte", "lt", "ilike", "order", "range"]) {
            builder[method] = (...args: unknown[]) => {
              entry.filters.push(`${method}:${String(args[0] ?? "")}`);
              // `range` ends the chain the way the paged read does: one window of the table's rows.
              return method === "range"
                ? Promise.resolve({
                    data: (rowsByTable[table] ?? []).slice(Number(args[0]), Number(args[1]) + 1),
                    error: null,
                  })
                : builder;
            };
          }
          return builder;
        },
      };

      const ledger = await annualBalanceLedgerDays(client as unknown as Parameters<typeof annualBalanceLedgerDays>[0]);
      assert.deepEqual(
        seen.map((entry) => entry.table).sort(),
        ["attendance_annual_balance_charges", "payroll_copilot_vacation_settlements"],
        "both annual-balance pools must be read — the deductions fold alone understates Used",
      );
      const chargeFilters = seen.find((entry) => entry.table === "attendance_annual_balance_charges")?.filters ?? [];
      assert.ok(
        !chargeFilters.some((filter) => filter.includes("source")),
        "the charges read must NOT filter by source — a weekly-review charge spends the same balance",
      );
      assert.equal(ledger.length, 4, "every row comes back; the row builder nets and periods them");
      assert.equal(
        ledger.reduce((sum, row) => sum + row.days, 0),
        2.5,
        "a reversal nets itself and the settlement counts: 1 + 0.5 - 1 + 2",
      );

      // Those rows, through the row builder, must land on the SAME employee whatever the HR_ID case.
      const charged = buildEmployeeEligibilityRows({
        allScopedRows: [],
        balanceCharges: ledger,
        employees: [joiner],
        filters: {},
        today: JOINER_TODAY,
      })[0];
      assert.equal(charged?.annualUsedDays, 2.5, "all four ledger rows reach Used, in any HR_ID casing");
      // Floored at 0 until 2026-12-09. The column is Entitlement − Used for every pool together now,
      // so 2.5 days spent against 1.25 accrued reads as the 1.25 days owed, whichever pool spent them.
      assert.equal(charged?.annualBalanceDays, -1.25, "and the accrued 1.25 is overspent: the balance reads the days owed");

      // No ceiling: a ledger past one page (and past any fixed limit) comes back whole, because a
      // balance that forgot days already spent says more is left than there is.
      rowsByTable.attendance_annual_balance_charges = Array.from({ length: 2500 }, (_, index) => ({
        employee_hr_id: "MR-9",
        work_date: "2026-09-10",
        days: 0.001,
      }));
      const wide = await annualBalanceLedgerDays(client as unknown as Parameters<typeof annualBalanceLedgerDays>[0]);
      assert.equal(wide.length, 2501, "2,500 charges and 1 settlement: every row is read, not the first page");
    }

    // 🔴 10. A FAILED LEDGER READ MUST SAY SO ON THIS TAB. Falling back to no rows leaves Used and
    // Balance reading as though nothing had been spent — the pre-fix screen — and the charges
    // section's own banner is somewhere else entirely.
    {
      const unavailable = buildEmployeeEligibilityRows({
        allScopedRows: [],
        balanceChargesUnavailable: true,
        employees: [joiner],
        filters: {},
        today: JOINER_TODAY,
      })[0];
      assert.ok(
        unavailable?.reviewFlags.includes("Balance charges could not be read"),
        "a failed ledger read must be visible on the Entitlements row, not only in the server log",
      );
      assert.ok(
        !rows()[0]?.reviewFlags.includes("Balance charges could not be read"),
        "and must not appear when the read succeeded",
      );
    }

    // 🔴 4. THE ACCRUAL COUNTS COMPLETED MONTHS, NOT MONTH BOUNDARIES. (y2-y1)*12 + (m2-m1) read
    // 30 Sep -> 01 Oct as a whole month, so a joiner carried 1.25 days after ONE day of service while
    // one hired on the 1st carried 0 after thirty — and that figure is now the Balance column.
    {
      const accrued = (hireDate: string, today: string) =>
        buildEmployeeEligibilityRows({ allScopedRows: [], employees: [{ ...employee("MR-11"), hireDate } as EmployeeDirectoryRow], filters: {}, today })[0]
          ?.annualEntitlementDays;
      assert.equal(accrued("2026-09-30", "2026-10-01"), 0, "one day of service has completed no month");
      assert.equal(accrued("2026-09-30", "2026-10-29"), 0, "nor has 29 of them");
      assert.equal(accrued("2026-09-30", "2026-10-30"), 1.25, "the month completes when the hire day comes round");
      assert.equal(accrued("2026-08-02", "2026-09-26"), 1.25, "02 Aug -> 26 Sep is still the one completed month");
      assert.equal(accrued("2026-01-31", "2026-02-28"), 1.25, "a hire date no shorter month has completes on its last day");
      assert.equal(accrued("2026-08-01", "2026-08-31"), 0, "and thirty days inside the hire month complete nothing");
    }

    // Past six months this already worked, and must keep working through the same one subtraction.
    const senior = buildEmployeeEligibilityRows({
      allScopedRows: [],
      balanceCharges: [{ employeeHrId: "MR-10", workDate: "2026-02-01", days: 2 }],
      employees: [employee("MR-10")],
      filters: {},
      today: "2026-06-15",
    })[0];
    assert.equal(senior?.annualEntitlementDays, 21);
    assert.equal(senior?.annualBalanceDays, 19, "an eligible employee's balance still drops by the charged days");
    assert.equal(senior?.eligibilityStatus, "eligible");
    assert.equal(requestableAnnualLeaveDays(senior!), 19, "and for an eligible employee the tile shows that same number");
  }

  // 🔴 8. A PERSON WHO HAS LEFT IS SAID, NEVER REFUSED. Asked and answered the same day — "Allow it,
  // but say he has left" — after the production read showed three of the sixteen September Unpaid
  // Vacation rows belonging to people who had gone (last working days 17 Sep, 30 Sep and 04 Oct), two
  // of them being offered 5 and 1.25 days of balance with nothing on screen to say so. So this
  // section pins BOTH halves: the charge stays allowed, and the words are there.
  {
    const charge = read("src/lib/deductions/leave-balance.ts");
    const workspace = read("src/components/admin/deductions-workspace.tsx");
    const route = read("app/api/admin/deductions/leave-balance/route.ts");

    // (a) ONE vocabulary for "has left". DEPARTED_EMPLOYMENT_STATUSES is deliberately not the
    // complement of active: production carries 15 historical_payroll_record and 2 system_placeholder
    // rows, and calling either a leaver would put the notice on rows it is not about.
    assert.ok(
      charge.includes('import { hasDepartedEmployment } from "@/lib/auth/session-lifecycle"'),
      "the charge service must read the shared departed-status helper, never its own list",
    );
    assert.ok(
      charge.includes("hasLeft: hasDepartedEmployment(row?.employment_status)"),
      "and must decide it from the employee row's employment_status through that helper",
    );
    assert.ok(
      !charge.includes('!== "active"') && !charge.includes('=== "active"'),
      "a complement-of-active test would call a historical payroll record a leaver",
    );
    assert.deepEqual(
      [...DEPARTED_EMPLOYMENT_STATUSES].sort(),
      ["not_renewed", "resigned", "terminated"],
      "the set this notice hangs off is resigned, terminated and not_renewed",
    );
    assert.ok(hasDepartedEmployment("resigned") && hasDepartedEmployment("terminated") && hasDepartedEmployment("not_renewed"));
    assert.ok(
      !hasDepartedEmployment("active") &&
        !hasDepartedEmployment("historical_payroll_record") &&
        !hasDepartedEmployment("system_placeholder") &&
        !hasDepartedEmployment(null),
      "and nothing else on production is called a leaver",
    );

    // (b) The read asks for the columns, and still has NO employment filter — a deduction raised
    // while someone was working stays chargeable after the resignation is recorded.
    assert.ok(
      charge.includes('.select("hire_date, employment_status, last_working_date")'),
      "the employee read must fetch the status and the last working day, or the notice has nothing to say",
    );
    assert.ok(!charge.includes("loadHireDate"), "the hire-date-only loader is gone — one read answers both questions");
    {
      const start = charge.indexOf("async function loadEmployeeForCharge");
      const body = charge.slice(start, charge.indexOf("\n}\n", start));
      assert.ok(start > 0 && body.length > 0, "loadEmployeeForCharge must exist");
      assert.ok(
        !body.includes('.eq("employment_status') && !body.includes('.in("employment_status'),
        "it must not filter the read by employment status — that would refuse the charge instead of saying so",
      );
    }

    // (c) BOTH return paths carry it. The already-charged path matters most: that is where Return to
    // salary is decided.
    assert.equal(
      charge.split("employeeHasLeft: employee.hasLeft").length - 1,
      2,
      "the preview must carry employeeHasLeft on the already-charged path AND the chargeable one",
    );
    assert.equal(
      charge.split("lastWorkingDate: employee.lastWorkingDate").length - 1,
      2,
      "and the last working day with it, on both",
    );
    assert.ok(
      charge.indexOf("const employee = await loadEmployeeForCharge(candidate.employeeHrId)") <
        charge.indexOf("const charged = await getLeaveBalanceChargeForCandidate(candidate.id)"),
      "the employee must be read BEFORE the already-charged branch, or that branch has nothing to report",
    );

    // (d) SAID, NEVER REFUSED. No gate, no refusal text and no throw may mention it.
    {
      const gateStart = charge.indexOf("function assertChargeable(");
      const gate = charge.slice(gateStart, charge.indexOf("\n}\n", gateStart));
      assert.ok(gateStart > 0 && !gate.includes("hasLeft"), "assertChargeable must not refuse a leaver");
      const refusalStart = charge.indexOf("function refusalText(");
      const refusal = charge.slice(refusalStart, charge.indexOf("\n}\n", refusalStart));
      // "no annual leave balance left" is about days remaining, so the test names the concept
      // instead: no refusal may be about having LEFT THE COMPANY.
      assert.ok(refusalStart > 0, "refusalText must exist");
      for (const phrase of ["left the company", "resign", "terminated", "not renewed", "no longer employed"]) {
        assert.ok(!refusal.toLowerCase().includes(phrase), `no refusal text may be about leaving: ${phrase}`);
      }
      for (const line of charge.split("\n")) {
        if (!line.includes("hasLeft")) continue;
        assert.ok(!line.includes("throw "), `a leaver must never throw: ${line.trim()}`);
        assert.ok(!line.includes("refusal"), `a leaver must never set a refusal: ${line.trim()}`);
      }
    }

    // (e) The route hands the whole preview through, so both fields reach the dialog.
    assert.ok(
      route.includes("return NextResponse.json({ success: true, preview })"),
      "the route must pass the preview through whole — a field whitelist would drop the notice silently",
    );

    // (f) The words, in BOTH views, and nothing disabled by them.
    assert.ok(workspace.includes("function EmployeeHasLeftNotice"), "the notice must be one component, used twice");
    assert.ok(
      workspace.includes("This employee has left the company"),
      "and must say it in plain words, naming what the charge still does",
    );
    assert.equal(
      workspace.split("<EmployeeHasLeftNotice lastWorkingDate=").length - 1,
      2,
      "it belongs in the charge dialog AND beside Return to salary on an already-charged row",
    );
    assert.ok(workspace.includes("employeeHasLeft: boolean;"), "the client type must carry the field or TypeScript drops it");
    for (const line of workspace.split("\n")) {
      if (!line.includes("employeeHasLeft")) continue;
      assert.ok(!line.includes("disabled"), `the notice must never gate a button: ${line.trim()}`);
    }

    // (g) 🔴 THE ALREADY-CHARGED VIEW NEVER OPENS THE DIALOG, so without its own read `preview` stays
    // null there for ever and the notice beside Return to salary is a silently dead branch.
    assert.ok(
      workspace.indexOf("if (!row.leaveBalanceCharge) return;") <
        workspace.indexOf("const charged = row.leaveBalanceCharge ?? null;"),
      "the charged row must fetch its own preview, before the branch that renders it",
    );
    assert.ok(
      workspace.includes("useEffect(() => {") && workspace.includes("}, [row.id, row.leaveBalanceCharge]);"),
      "and it must be an effect keyed on the row, not a fetch on every render",
    );
    {
      const effectStart = workspace.indexOf("if (!row.leaveBalanceCharge) return;");
      const effect = workspace.slice(effectStart, workspace.indexOf("}, [row.id, row.leaveBalanceCharge]);", effectStart));
      assert.ok(effect.includes("setPreview(payload.preview)"), "the effect must actually store what it read");
      assert.ok(effect.includes("live = false"), "and must not set state after the row is gone");
    }

    // (h) 🔴 The last working day goes through this file's own date-only renderer. Two things ride
    // on that: a date-only column formatted in Cairo lands a day early, and a raw
    // `new Intl.DateTimeFormat("en-GB", { month: "short" })` in a CLIENT component is React
    // hydration error #418 on any pre-CLDR-42 ICU build ("Sep" vs "Sept") — in September only, which
    // is exactly when a September deduction is being charged. The first attempt here shipped that
    // raw formatter and the required validate job caught it.
    assert.ok(
      workspace.includes("const label = hireDateLabel(lastWorkingDate);"),
      "the notice must render the last working day through hireDateLabel, not a formatter of its own",
    );
    assert.ok(
      workspace.includes('stableEnGbFormatter({ day: "2-digit", month: "short", timeZone: "UTC", year: "numeric" })'),
      "and that renderer must stay on stableEnGbFormatter in UTC",
    );
    assert.ok(
      !workspace.includes('new Intl.DateTimeFormat("en-GB"'),
      "no client component may build an en-GB formatter directly — that is React #418 every September",
    );
  }


  // 🔴 9. A CHARGED LEAVER GETS A ROW ON THE ENTITLEMENTS TAB, AND IT SAYS SO. Owner, 2026-10-09:
  // "show the charged leavers on the vacation report entitlements tab" — the gap section 8's dialog
  // could only describe. Three of the sixteen September Unpaid Vacation rows on production belong to
  // people who had left, so a day charged against one of them came off a balance that appeared on no
  // screen at all: the tab lists active employees.
  {
    const service = read("src/lib/vacation/service.ts");

    // (a) The row says it, through reviewFlags — the one channel that already reaches all four
    // renderings of a row (desktop table, mobile card, self-only card, CSV export).
    const flagsFor = (over: Partial<EmployeeDirectoryRow>) =>
      buildEmployeeEligibilityRows({
        allScopedRows: [],
        employees: [{ ...employee("MR-20"), ...over } as EmployeeDirectoryRow],
        filters: {},
        today: "2026-10-09",
      })[0]?.reviewFlags ?? [];

    assert.ok(
      // "Sept", not "Sep": stableEnGbFormatter pins the CLDR 42 spelling for every reader, which is
      // the whole point of it — the same words the charge dialog prints.
      flagsFor({ employmentStatus: "resigned", lastWorkingDate: "2026-09-17" }).includes("Left the company on 17 Sept 2026"),
      "a resigned employee's row must say so, with the day they stopped working",
    );
    assert.ok(
      flagsFor({ employmentStatus: "terminated", lastWorkingDate: "2026-10-04" }).includes("Left the company on 04 Oct 2026"),
      "terminated counts as left, and the date is printed the same way",
    );
    assert.ok(
      flagsFor({ employmentStatus: "not_renewed", lastWorkingDate: null }).includes("Left the company"),
      "a leaver with no last working day on record still says they left, without inventing a date",
    );
    for (const status of ["active", "historical_payroll_record", "system_placeholder", null]) {
      assert.ok(
        !flagsFor({ employmentStatus: status, lastWorkingDate: "2026-09-17" }).some((flag) => flag.startsWith("Left the company")),
        `${String(status)} is not a leaver and must never carry the notice`,
      );
    }
    // The date is a DATE-ONLY column: formatted in UTC from its own parts, so it never lands a day
    // early, and through the engine-independent formatter rather than the reader's ICU build.
    assert.ok(
      service.includes('stableEnGbFormatter({ day: "2-digit", month: "short", timeZone: "UTC", year: "numeric" })'),
      "the leaver date must go through stableEnGbFormatter in UTC",
    );

    // (b) WHO gets a row: active employees plus the leavers whose balance was actually spent.
    assert.ok(
      service.includes("employees: [...visibleEmployees, ...chargedLeavers],"),
      "the Entitlements tab must be built from the active employees PLUS the charged leavers",
    );
    assert.ok(
      service.includes("await getEmployeeDirectoryRows({ includeInactive: true })"),
      "finding them needs the directory read that includes the people who have left",
    );
    assert.ok(
      service.includes("if (!hasDepartedEmployment(employee.employmentStatus)) return false;"),
      "and only a departed status qualifies — never the complement of active",
    );

    // (c) 🔴 NET days. A charge RETURNED TO SALARY leaves a negative ledger row that nets it out, and
    // a leaver whose charge was given back is not a charged leaver — otherwise the row would appear
    // for ever after one undone click.
    assert.ok(
      service.includes("    return netDays > 0;"),
      "a leaver qualifies on NET days above zero, not on the presence of any ledger row",
    );
    assert.ok(
      service.includes("annualLedgerRead.failed ? leaveBalanceRead.charges : annualLedgerRead.rows;"),
      "and when the wider ledger read fails, the deductions fold is the fallback rather than silence",
    );
    // 🔴 Scoped to the person's OWN current balance period — the same window Used and Balance count.
    // The period moves with today, so without this the row would never drop off and would eventually
    // show a departed person with a full untouched entitlement.
    assert.ok(
      service.includes("row.workDate >= period.periodStart &&") &&
        service.includes("row.workDate < period.periodEnd"),
      "the leaver's net days must be counted inside their own balance period, not across all time",
    );

    // (d) 🔴 REQUEST VISIBILITY IS NOT WIDENED. visibleEmployeeHrIds decides which REQUESTS a viewer
    // may see; building it from the wider list would hand a manager rows nobody asked to show them.
    assert.ok(
      service.includes("const visibleEmployeeHrIds = buildVisibleHrIdSet(visibleEmployees);"),
      "the visible-request id set must still be built from the ACTIVE list",
    );
    assert.ok(
      !service.includes("buildVisibleHrIdSet(visibleIncludingDeparted)"),
      "it must never be built from the wider list",
    );
    assert.ok(
      service.includes("filterVacationEmployeesForAccess(\n    access,\n    await getEmployeeDirectoryRows({ includeInactive: true }),\n  )"),
      "the wider list must itself pass the access filter, or a manager sees another manager's leavers",
    );

    // (e) The totals stay about the active workforce — the first figure is literally activeEmployees.
    // Owner-confirmed 2026-10-09: "keep the entitlements summary counting active employees only",
    // so this assertion is his rule and not a tidy-up — widening the filter is the regression.
    assert.ok(
      service.includes("employeeEligibility.filter((row) => !hasDepartedEmployment(row.employmentStatus)),"),
      "the summary must exclude the charged leavers so a headcount he reads monthly does not move",
    );

    // (f) The charges section shows a leaver's charge, with a NAME. It was dropped entirely, because
    // the id list stopped at the active employees; and the name lookup would then have said
    // "Name unavailable", against his standing rule of names, never ids.
    assert.ok(
      service.includes("listLeaveBalanceChargesForEmployees(visibleIncludingDeparted.map((employee) => employee.hrId))"),
      "the charges read must cover the leavers too",
    );
    assert.ok(
      service.includes("const person = visibleIncludingDeparted.find((employee) => hrIdsMatch(employee.hrId, charge.employeeHrId));"),
      "and the row's name must be looked up in that same wider list",
    );

    // (g) 🔴 AND THE CHARGES SECTION SAYS IT TOO. This is the one place the charge itself is listed,
    // and it is the case where the final settlement may already have paid that balance out — so the
    // row names the person, then says they have gone.
    const reportTypes = read("src/lib/vacation/types.ts");
    const reportUi = read("src/components/vacation/vacation-report.tsx");
    assert.ok(
      reportTypes.includes("      employeeHasLeft: boolean;") &&
        reportTypes.includes("      lastWorkingDate: string | null;"),
      "the charge row's type must carry it, or TypeScript drops the field on the way to the client",
    );
    assert.ok(
      service.includes("employeeHasLeft: hasDepartedEmployment(person?.employmentStatus),"),
      "it must come from the same directory row the name comes from, through the shared helper",
    );
    assert.ok(
      service.includes("lastWorkingDate: person?.lastWorkingDate ?? null,"),
      "and carry the day they stopped working, with no date invented when it is missing",
    );
    assert.ok(
      reportUi.includes("{!isSelfView && row.employeeHasLeft ? ("),
      "the charges section must print it beside the name — and never in somebody's own self view",
    );
    assert.ok(
      reportUi.includes("left the company{row.lastWorkingDate ?"),
      "in plain words, with the date only when there is one",
    );
  }

  // 🔴 10. AN EMPTY BALANCE IS CHARGED AND GOES BELOW ZERO (owner, 2026-12-09, after he pressed the
  // button and read "The employee has no annual leave balance left to take this from": "even if
  // employee have no balance make his balance negative if i chose this option"). Section 1a pins the
  // arithmetic; this pins everything that has to move with it, and the one refusal that must NOT.
  {
    const charge = read("src/lib/deductions/leave-balance.ts");

    // (a) The refusal he read is gone — from the words and from the read that produced it.
    assert.ok(
      !charge.includes("has no annual leave balance left"),
      "the empty-balance refusal must be gone: an empty balance is charged, not refused",
    );
    assert.ok(!/"no_balance"/.test(charge), "nothing may answer no_balance any more — that reason no longer exists");

    // (b) The balance the charge reads is SIGNED. The calculator's balanceBeforeDays is floored at 0
    // for pricing a request, so a second charge on someone already below zero would read 0 again and
    // the dialog would promise −1 when the truth is −3.
    assert.match(
      charge,
      /availableDays: roundDays\(snapshot\.entitlementDays - snapshot\.usedPaidDays\),/,
      "the balance must be read signed off the snapshot, never through a floor",
    );
    assert.match(charge, /planLeaveBalanceCharge\(\{ dueDays, balanceDays: balance\.availableDays \}\)/);

    // (c) 🔴 FAIL CLOSED. An unreadable balance used to refuse by accident — nothing coverable, so
    // nothing charged. Now that everything is charged, the read's own refusal is the only gate, and
    // it must sit BEFORE the database call.
    const chargeFn = charge.slice(charge.indexOf("export async function chargeDeductionToLeaveBalance("));
    const gate = chargeFn.indexOf("if (balance.refusal || !balance.periodStart || !balance.periodEnd) {");
    const write = chargeFn.indexOf('.rpc("phx_deductions_charge_leave_balance"');
    assert.ok(gate > 0, "the charge must refuse on the read's own refusal — an unreadable balance is never charged blind");
    assert.ok(write > gate, "and that refusal must come before the ledger write");
    const previewFn = charge.slice(charge.indexOf("export async function previewLeaveBalanceCharge("), charge.indexOf("function rethrowRpcError("));
    assert.match(
      previewFn,
      /let refusal = balance\.refusal\s*\? refusalText\(balance\.refusal\)/,
      "the dialog must refuse the same balance the save refuses, or it offers a charge the save then throws back",
    );
    assert.ok(charge.includes('if (!period) return unreadable("missing_hire_date");'), "no hire date still means no period to charge");
    assert.ok(charge.includes('return unreadable("balance_unreadable");'), "and a ledger that cannot be read still refuses");

    // (d) The dialog says what is left, and says it when that is below zero.
    const workspace = read("src/components/admin/deductions-workspace.tsx");
    assert.match(previewFn, /balanceAfterDays: plan\.balanceAfterDays,/);
    assert.match(previewFn, /overdrawnDays: plan\.overdrawnDays,/);
    assert.ok(
      workspace.includes("{preview.overdrawnDays > 0 ? <BalanceBelowZeroNotice overdrawnDays={preview.overdrawnDays} /> : null}"),
      "the single dialog must say when the charge takes the balance below zero",
    );
    assert.ok(workspace.includes("so it goes below zero. Nothing stays on salary"), "in plain words");

    // (d2) 🔴 THE SAVE'S PAYROLL NOTICE REACHES THE SCREEN. Every charge clears the row for payroll
    // now, not only one the balance fully covered; on a month whose sheet is already confirmed the
    // salary figure stays on the sheet, and the server's sentence saying so is the only warning there is.
    const control = workspace.slice(workspace.indexOf("function LeaveBalanceControl("), workspace.indexOf("function BulkDecideBar("));
    assert.ok(control.length > 0, "the single button's component must be found");
    assert.match(
      control,
      /const notices = decisionNotices\(payload\.decision\);\s*setPayrollNotice\(notices\.length > 0 \? notices\.join\(" "\) : null\);/,
      "the single button must read the payroll notices its save came back with",
    );
    assert.ok(
      (control.match(/\{payrollNotice \? </g) ?? []).length >= 2,
      "and show them on the charged row AND on a row returned to salary",
    );
    assert.match(control, /onChanged\(notices\.length > 0\);/);
    assert.ok(
      workspace.includes("if (noticed) setNoticeIds((current) => new Set(current).add(candidateId));"),
      "a charged row with a notice must stay on screen under Hide decided, as a decided one does",
    );

    // (e) THE VACATION REPORT SHOWS THE NEGATIVE FIGURE. A floor of 0 there hides exactly the days he
    // chose to charge: Used passes Entitlement while Balance sits on 0.
    const senior = buildEmployeeEligibilityRows({
      allScopedRows: [],
      balanceCharges: [{ employeeHrId: "MR-12", workDate: "2026-02-01", days: 23 }],
      employees: [employee("MR-12")],
      filters: {},
      today: "2026-06-15",
    })[0];
    assert.equal(senior?.annualEntitlementDays, 21);
    assert.equal(senior?.annualUsedDays, 23);
    assert.equal(senior?.annualBalanceDays, -2, "an overdrawn balance must read below zero on the report, not 0");
    assert.equal(senior?.eligibilityStatus, "eligible", "and going below zero changes nothing about eligibility");
    assert.equal(requestableAnnualLeaveDays(senior!), 0, "what the employee may REQUEST is never a negative number");

    const joiner = { ...employee("MR-13"), hireDate: "2026-08-02" } as EmployeeDirectoryRow;
    const overdrawnJoiner = buildEmployeeEligibilityRows({
      allScopedRows: [],
      balanceCharges: [{ employeeHrId: "MR-13", workDate: "2026-09-20", days: 3 }],
      employees: [joiner],
      filters: {},
      today: "2026-09-26",
    })[0];
    assert.equal(overdrawnJoiner?.annualEntitlementDays, 1.25);
    assert.equal(overdrawnJoiner?.annualBalanceDays, -1.75, "a first-six-months row goes below zero the same way");
    assert.equal(overdrawnJoiner?.eligibilityStatus, "first_six_months");
    assert.equal(requestableAnnualLeaveDays(overdrawnJoiner!), 0);

    // A balance that is NOT overdrawn is read exactly as before — the signed figure is used only below zero.
    const exact = buildEmployeeEligibilityRows({
      allScopedRows: [],
      balanceCharges: [{ employeeHrId: "MR-14", workDate: "2026-02-01", days: 21 }],
      employees: [employee("MR-14")],
      filters: {},
      today: "2026-06-15",
    })[0];
    assert.equal(exact?.annualBalanceDays, 0);

    // (e2) The report SAYS a balance below zero in words. "-2 days remaining" is what a bare number
    // printed, to HR and to the employee reading their own row.
    assert.equal(annualBalanceLabel(-2, "remaining"), "2 days below zero");
    assert.equal(annualBalanceLabel(-1, "left"), "1 day below zero");
    assert.equal(annualBalanceLabel(0, "remaining"), "0 days remaining");
    assert.equal(annualBalanceLabel(1, "left"), "1 day left");
    const reportScreen = read("src/components/vacation/vacation-report.tsx");
    assert.ok(
      // JSX's own `{…}` only: the same call inside a template literal (`${…}`) is the at-or-above-zero
      // arm of a ternary that has already said "below zero".
      !/(?<!\$)\{(?:formatDays|vacationDaysLabel)\(row\.annualBalanceDays\)\}/.test(reportScreen),
      "the report must never print the balance as a bare figure — below zero it would read as a minus number of days",
    );
    assert.ok(reportScreen.includes('{annualBalanceLabel(row.annualBalanceDays, "remaining")}'));

    // (f) And someone with no hire date has no balance to go below zero.
    const noHireDate = buildEmployeeEligibilityRows({
      allScopedRows: [],
      balanceCharges: [{ employeeHrId: "MR-15", workDate: "2026-02-01", days: 3 }],
      employees: [{ ...employee("MR-15"), hireDate: null } as unknown as EmployeeDirectoryRow],
      filters: {},
      today: "2026-06-15",
    })[0];
    assert.equal(noHireDate?.annualBalanceDays, 0, "a missing hire date stays 'not worked out', never a negative figure");
  }

  // 11. A DEBT LEFT AT A LEAVE-PERIOD ROLLOVER REACHES THE REPORT'S BALANCE (2026-12-09, the gap the
  // below-zero change left open). Request pricing has always carried it — calculatePaymentForRequest
  // adds getCarriedDaysFromPreviousPeriods to the used days — while the Balance column read the new
  // period's own figure: two answers for one person. Hired 2023-01-10, so on 2026-06-15 the periods
  // are 2023 (a first year, 15 days), 2024 and 2025 (21 each), and the current one from 2026-01-10.
  {
    const TODAY = "2026-06-15";
    const HIRED = "2023-01-10";
    type Pools = {
      charges?: Array<{ days: number; workDate: string }>;
      requests?: Array<{ days: number; startDate: string }>;
      settlements?: Array<{ days: number; startDate: string }>;
    };

    // ONE set of days, handed to both readers: the row builder's in-memory shape, and the three
    // tables the pricing walk reads.
    const rowFor = (hrId: string, pools: Pools, hireDate: string | null = HIRED, today = TODAY) =>
      buildEmployeeEligibilityRows({
        allScopedRows: (pools.requests ?? []).map((request, index) => ({
          durationDays: request.days,
          employeeHrId: hrId,
          endDate: request.startDate,
          id: `${hrId}-r${index}`,
          paidDurationDays: request.days,
          paymentStatus: "paid",
          startDate: request.startDate,
          status: "approved",
          vacationType: "annual",
        })) as unknown as Parameters<typeof buildEmployeeEligibilityRows>[0]["allScopedRows"],
        balanceCharges: [
          ...(pools.charges ?? []).map((charge) => ({ days: charge.days, employeeHrId: hrId, workDate: charge.workDate })),
          ...(pools.settlements ?? []).map((settlement) => ({
            days: settlement.days,
            employeeHrId: hrId.toLowerCase().replace(/[^a-z0-9]+/g, ""),
            workDate: settlement.startDate,
          })),
        ],
        employees: [{ ...employee(hrId), hireDate } as unknown as EmployeeDirectoryRow],
        filters: {},
        today,
      })[0]!;

    /**
     * The pricing walk's own answer for the same days: getCarriedDaysFromPreviousPeriods itself,
     * reading its three tables through the real admin client from the shared in-memory PostgREST.
     */
    const priced = async <T>(people: Record<string, Pools>, ask: (hrId: string) => Promise<T>) => {
      const compact = (hrId: string) => hrId.toLowerCase().replace(/[^a-z0-9]+/g, "");
      const everyone = Object.entries(people);
      const answers: Record<string, T> = {};
      await withPostgrestStandIn(
        {
          tables: {
            attendance_annual_balance_charges: everyone.flatMap(([hrId, pools]) =>
              (pools.charges ?? []).map((charge) => ({ days: charge.days, employee_hr_id: hrId, work_date: charge.workDate })),
            ),
            payroll_copilot_vacation_settlements: everyone.flatMap(([hrId, pools]) =>
              (pools.settlements ?? []).map((settlement) => ({
                balance_days_consumed: settlement.days,
                employee_hr_id_compact: compact(hrId),
                run_id: null,
                settlement_method: "balance",
                start_date: settlement.startDate,
                superseded_at: null,
              })),
            ),
            v2_vacation_requests: everyone.flatMap(([hrId, pools]) =>
              (pools.requests ?? []).map((request, index) => ({
                duration_days: request.days,
                employee_hr_id: hrId,
                id: `${hrId}-r${index}`,
                paid_duration_days: request.days,
                payment_status: "paid",
                start_date: request.startDate,
                status: "approved",
                vacation_type: "annual",
              })),
            ),
          },
        },
        async () => {
          for (const [hrId] of everyone) answers[hrId] = await ask(hrId);
        },
      );
      return answers;
    };
    const carriedInto = (today: string) => async (hrId: string) => {
      const { debtDays, movedInDays } = await getCarriedDaysFromPreviousPeriods({
        currentPeriodStart: getVacationBalancePeriod({ employeeHrId: hrId, hireDate: HIRED, referenceDate: today })!.periodStart,
        employeeHrId: hrId,
        hireDate: HIRED,
        today,
      });
      return { debtDays, movedInDays };
    };
    assert.equal(getVacationBalancePeriod({ employeeHrId: "MR-20", hireDate: HIRED, referenceDate: TODAY })?.periodStart, "2026-01-10");

    // (a) THE HEADLINE. 23 days against 21 in the period that ended 2026-01-10 leaves 2 owed; 3 days
    // taken since. The column read 18 — the new period's own figure — and reads 16.
    const overdrawnLastYear: Pools = {
      charges: [{ days: 23, workDate: "2025-06-01" }],
      requests: [{ days: 3, startDate: "2026-02-01" }],
    };
    const carried = rowFor("MR-20", overdrawnLastYear);
    assert.equal(carried.annualEntitlementDays, 21);
    assert.equal(carried.annualUsedDays, 3, "Used stays the days taken in THIS period — a debt is not a day taken this year");
    assert.equal(carried.annualCarriedDebtDays, 2);
    assert.equal(
      carried.annualBalanceDays,
      16,
      "a debt left at the rollover comes off the new period's balance: 21 − 3 used − 2 owed, never the period's own 18",
    );
    assert.ok(
      carried.reviewFlags.includes("2 days owed from an earlier leave period"),
      "and the row says so, or Entitlement − Used stops adding up to Balance with nothing to explain it",
    );
    assert.equal(requestableAnnualLeaveDays(carried), 16, "the employee may take what a request would be priced against");

    // (b) THE REPORT AND THE PRICE OF THE NEXT REQUEST ARE ONE FIGURE — the reason the arithmetic is
    // called, never copied. Every pool the walk reads, each in a different earlier period.
    const everyPool: Pools = {
      charges: [{ days: 4.5, workDate: "2024-03-01" }],
      requests: [
        { days: 19, startDate: "2023-05-01" },
        { days: 20, startDate: "2024-06-01" },
        { days: 22, startDate: "2025-04-01" },
      ],
      settlements: [{ days: 1.5, startDate: "2025-11-20" }],
    };
    const partlyRepaid: Pools = {
      charges: [
        { days: 20, workDate: "2023-06-01" },
        { days: 18, workDate: "2024-06-01" },
        { days: 21, workDate: "2025-06-01" },
      ],
    };
    // 2023: 19 − 15 = 4 owed. 2024: 4 + 24.5 − 21 = 7.5. 2025: 7.5 + 23.5 − 21 = 10.
    const debts = await priced({ "MR-20": overdrawnLastYear, "MR-21": everyPool, "MR-22": partlyRepaid }, carriedInto(TODAY));
    assert.equal(debts["MR-21"]!.debtDays, 10, "the hand-computed debt, from the pricing walk");
    const everyPoolRow = rowFor("MR-21", everyPool);
    assert.equal(everyPoolRow.annualCarriedDebtDays, 10, "the report carries exactly the debt a request is priced against");
    assert.equal(everyPoolRow.annualBalanceDays, 11);
    assert.equal(debts["MR-20"]!.debtDays, carried.annualCarriedDebtDays);

    // (c) A LATER PERIOD PAYS IT DOWN, oldest first. 5 owed after the first year (20 against the 15 a
    // completed first year earns, not the 21 of a standard one); 2024 leaves 3 unspent, so 2 remain;
    // 2025 spends exactly its 21 and the 2 are still owed.
    assert.equal(rowFor("MR-22", partlyRepaid).annualCarriedDebtDays, 2);
    assert.equal(debts["MR-22"]!.debtDays, 2);
    // ...and once a period leaves enough unspent the debt is gone, and the row is an ordinary one.
    const repaid = rowFor("MR-23", { charges: [{ days: 20, workDate: "2023-06-01" }, { days: 10, workDate: "2024-06-01" }] });
    assert.equal(repaid.annualCarriedDebtDays, 0);
    assert.equal(repaid.annualBalanceDays, 21);
    assert.ok(!repaid.reviewFlags.some((flag) => flag.includes("owed")), "no debt, no line about one");

    // (d) A DEBT LARGER THAN THE NEW ENTITLEMENT READS BELOW ZERO, in the words the column already
    // uses — and what the employee may take stays 0, never a negative number.
    const deep = rowFor("MR-24", { charges: [{ days: 46, workDate: "2025-06-01" }] });
    assert.equal(deep.annualCarriedDebtDays, 25);
    assert.equal(deep.annualUsedDays, 0);
    assert.equal(deep.annualBalanceDays, -4, "21 − 25 owed: the new period starts below zero");
    assert.equal(annualBalanceLabel(deep.annualBalanceDays, "remaining"), "4 days below zero");
    assert.equal(requestableAnnualLeaveDays(deep), 0, "the portal tile keeps its floor");
    assert.ok(deep.reviewFlags.includes("No paid annual balance remaining"), "the row's own empty-balance flag sees the debt too");

    // (e) NOBODY ELSE MOVES. No overdrawn period, a first year, and a missing hire date all read as
    // they did: nothing carried, no line, Balance = Entitlement − Used.
    const ordinary = rowFor("MR-25", { charges: [{ days: 21, workDate: "2025-06-01" }], requests: [{ days: 4, startDate: "2026-03-01" }] });
    assert.equal(ordinary.annualCarriedDebtDays, 0, "a period spent exactly to its entitlement owes nothing");
    assert.equal(ordinary.annualBalanceDays, 17);
    const firstYear = rowFor("MR-26", { charges: [{ days: 13, workDate: "2026-03-01" }] }, "2025-09-01");
    assert.equal(firstYear.annualCarriedDebtDays, 0, "a first year has no earlier period to owe from");
    assert.ok(firstYear.annualBalanceDays < 0, "though it can still be below zero inside its own period");
    const noHire = rowFor("MR-27", { charges: [{ days: 46, workDate: "2025-06-01" }] }, null);
    assert.equal(noHire.annualCarriedDebtDays, 0);
    assert.equal(noHire.annualBalanceDays, 0, "no hire date, no period to carry a debt across");

    // (f) THE WORDS. "Owed", never "carried" — carried leave reads as unused days brought forward.
    assert.equal(carriedLeaveDebtLabel(1), "1 day owed from an earlier leave period");
    assert.equal(carriedLeaveDebtLabel(2.5), "2.5 days owed from an earlier leave period");
    assert.equal(carriedLeaveDebtLabel(0), null);

    // (g) ONE COPY OF THE FOLD. Both callers go through carriedVacationDays, and the service holds
    // no max(0, debt + used − entitlement) step of its own for the two to drift apart on.
    const periods = pastVacationBalancePeriods({ currentPeriodStart: "2026-01-10", employeeHrId: "MR-28", hireDate: HIRED });
    assert.deepEqual(
      periods.map((period) => `${period.periodStart}|${period.periodEnd}`),
      ["2023-01-10|2024-01-10", "2024-01-10|2025-01-10", "2025-01-10|2026-01-10"],
    );
    assert.equal(
      carriedVacationDays({ employeeHrId: "MR-28", hireDate: HIRED, periods, today: TODAY, usedPaidDaysOf: (_period, index) => [20, 18, 21][index]! }).debtDays,
      2,
    );
    assert.deepEqual(pastVacationBalancePeriods({ currentPeriodStart: HIRED, employeeHrId: "MR-28", hireDate: HIRED }), []);
    const service = read("src/lib/vacation/service.ts");
    const rowBuilder = service.slice(service.indexOf("export function buildEmployeeEligibilityRows"), service.indexOf("export function requestableAnnualLeaveDays"));
    const pricingWalk = service.slice(service.indexOf("export async function getCarriedDaysFromPreviousPeriods"), service.indexOf("export async function calculatePaymentForRequest"));
    assert.ok(rowBuilder.includes("carriedVacationDays({"), "the report's Balance must call the shared fold");
    assert.ok(pricingWalk.includes("carriedVacationDays({"), "request pricing must call the same one");
    assert.ok(
      !/Math\.max\(\s*0\s*,\s*\w*[Dd]ebt\w*\s*\+/.test(service),
      "the debt step lives in calculations.ts alone — a copy in the service is how the two figures come apart",
    );

    // 12. UP TO THREE UNUSED DAYS MOVE INTO THE NEXT LEAVE YEAR (owner, 2026-12-31: "by maximum 3 days are
    // transferred from the previous leave balance": 2 left, 2 move; 5 left, 3 move), into leave years that
    // open from that day on. On 2027-02-01 the current year opened on 2027-01-10 and the one before it held 21.
    const NEXT_YEAR = "2027-02-01";
    const usedIn2026 = (days: number): Pools => ({ requests: [{ days, startDate: "2026-05-03" }] });
    const twoLeft = rowFor("MR-30", usedIn2026(19), HIRED, NEXT_YEAR);
    assert.equal(twoLeft.annualMovedInDays, 2, "2 left, 2 move");
    assert.equal(twoLeft.annualEntitlementDays, 23);
    assert.equal(twoLeft.annualBalanceDays, 23);
    const fiveLeft = rowFor("MR-31", usedIn2026(16), HIRED, NEXT_YEAR);
    assert.equal(fiveLeft.annualMovedInDays, 3, "5 left, 3 move and never 5");
    assert.equal(fiveLeft.annualBalanceDays, 24);
    assert.equal(requestableAnnualLeaveDays(fiveLeft), 24, "and the person may take them");
    assert.equal(rowFor("MR-32", usedIn2026(19.5), HIRED, NEXT_YEAR).annualMovedInDays, 1.5, "a half day moves as it is");
    const noneLeft = rowFor("MR-33", usedIn2026(21), HIRED, NEXT_YEAR);
    assert.equal(noneLeft.annualMovedInDays, 0);
    assert.equal(noneLeft.annualBalanceDays, 21, "nothing left, nothing moves, nothing is owed");
    const owes = rowFor("MR-34", usedIn2026(23), HIRED, NEXT_YEAR);
    assert.deepEqual([owes.annualMovedInDays, owes.annualCarriedDebtDays, owes.annualBalanceDays], [0, 2, 19], "a year overspent still owes, and moves nothing");
    assert.equal(rowFor("MR-35", {}, HIRED, NEXT_YEAR).annualMovedInDays, 3, "four untouched years still move three days, never three each");

    // The years that opened before the owner's day receive nothing, whatever was left. The day itself counts.
    assert.equal(rowFor("MR-36", {}).annualMovedInDays, 0, "the year that opened on 2026-01-10 stays as it was");
    assert.equal(rowFor("MR-36", {}).annualBalanceDays, 21);
    assert.equal(rowFor("MR-37", {}, "2020-12-31", "2026-12-31").annualMovedInDays, 3, "a year that opens on 31 December 2026 receives them");
    assert.equal(rowFor("MR-38", {}, "2020-12-30", "2026-12-31").annualMovedInDays, 0, "one that opened the day before does not");
    // A first year hands on what is left of its 15.
    assert.equal(rowFor("MR-39", { requests: [{ days: 13, startDate: "2026-09-01" }] }, "2026-02-01", NEXT_YEAR).annualMovedInDays, 2);

    // Days that moved in belong to the year they are in: taken there they are not a debt, and left there they count again
    // towards that year's three.
    const YEAR_AFTER = "2028-02-01";
    const thenUsed = (days: number): Pools => ({ requests: [{ days: 16, startDate: "2026-05-03" }, { days, startDate: "2027-05-03" }] });
    assert.equal(rowFor("MR-40", thenUsed(22), HIRED, YEAR_AFTER).annualMovedInDays, 2, "24 held, 22 taken");
    assert.equal(rowFor("MR-41", thenUsed(24), HIRED, YEAR_AFTER).annualBalanceDays, 21, "24 held, 24 taken: nothing owed");
    assert.equal(rowFor("MR-42", thenUsed(25), HIRED, YEAR_AFTER).annualCarriedDebtDays, 1);
    assert.equal(rowFor("MR-43", thenUsed(0), HIRED, YEAR_AFTER).annualMovedInDays, 3, "they never pile up past three");

    // THE REPORT AND THE PRICE OF A REQUEST ARE ONE FIGURE here too, and the days are really paid.
    const people = { "MR-30": usedIn2026(19), "MR-31": usedIn2026(16), "MR-34": usedIn2026(23) };
    const walks = await priced(people, carriedInto(NEXT_YEAR));
    assert.deepEqual(walks, { "MR-30": { debtDays: 0, movedInDays: 2 }, "MR-31": { debtDays: 0, movedInDays: 3 }, "MR-34": { debtDays: 2, movedInDays: 0 } });
    const asking = (vacationType: "annual" | "compensatory" | "emergency", today = NEXT_YEAR) => (hrId: string) =>
      calculatePaymentForRequest({ durationDays: 24, employeeHrId: hrId, hireDate: HIRED, startDate: NEXT_YEAR, today, vacationType });
    const request = await priced(people, asking("annual"));
    assert.deepEqual(
      [request["MR-31"]!.entitlementDays, request["MR-31"]!.movedInDays, request["MR-31"]!.balanceBeforeDays, request["MR-31"]!.unpaidDurationDays],
      [24, 3, 24, 0],
      "24 days asked for by someone with 5 left last year are all paid",
    );
    assert.equal(request["MR-30"]!.unpaidDurationDays, 1, "with 2 moved in, one of the 24 is not");
    assert.equal(request["MR-34"]!.unpaidDurationDays, 5);
    assert.equal("movedInDays" in request["MR-34"]!, false, "said only of whoever has them");
    assert.equal((await priced(people, asking("emergency")))["MR-31"]!.balanceBeforeDays, 24, "emergency leave is the same balance");
    assert.equal((await priced(people, asking("compensatory")))["MR-31"]!.entitlementDays, 0);

    // DAYS LEAVE A YEAR ONLY ONCE IT HAS ENDED. Next year's leave, asked for while this year is open, is not paid out of days
    // that can still be taken in this one: with 5 left, 24 paid ahead and the 5 taken too made 29 out of 26.
    const LAST_DAY = "2027-01-09";
    const early = (await priced(people, asking("annual", LAST_DAY)))["MR-31"]!;
    assert.deepEqual([early.entitlementDays, early.paidDurationDays, early.unpaidDurationDays], [21, 21, 3], "the year before is still open");
    assert.equal((await priced(people, asking("annual", "2027-01-10")))["MR-31"]!.unpaidDurationDays, 0, "and the day it ends, the three are there");
    // An approved request moved from the old year into the new one is priced again without counting itself in the old.
    const movedOver = await priced({ "MR-44": { requests: [{ days: 16, startDate: "2026-05-03" }, { days: 5, startDate: "2026-12-01" }] } }, (hrId) =>
      calculatePaymentForRequest({ durationDays: 5, employeeHrId: hrId, excludeRequestId: `${hrId}-r1`, hireDate: HIRED, startDate: NEXT_YEAR, today: NEXT_YEAR, vacationType: "annual" }));
    assert.equal(movedOver["MR-44"]!.movedInDays, 3);

    assert.equal(movedInLeaveLabel(fiveLeft.annualMovedInDays), "Includes 3 days from the leave year before");
    assert.equal(movedInLeaveLabel(1), "Includes 1 day from the leave year before");
    assert.equal(movedInLeaveLabel(0), null);
    assert.deepEqual(fiveLeft.reviewFlags, rowFor("MR-31", usedIn2026(21), HIRED, NEXT_YEAR).reviewFlags, "days that moved in are no fault to review");
  }

  // 13. A MANAGER'S REPORT AND THE PRICE OF THE NEXT REQUEST ARE ONE FIGURE FOR A RE-HIRED PERSON TOO (31 Dec
  // 2026). The report itself, run as the District Manager: it read only the requests he may OPEN, which leaves out
  // the earlier record's (B-3 has left, and never reported to him), so CN-0013 read with 9 more days than a request
  // is priced on. The days are counted now, and still not one of those requests is shown to him.
  {
    const HIRED_AGAIN = "2026-11-01";
    const today = currentCairoDateOnlyIso();
    const inThisYear = getVacationBalancePeriod({ employeeHrId: "CN-0013", hireDate: HIRED_AGAIN, referenceDate: today })!.periodStart;
    const person = (hrId: string, name: string, more: Record<string, unknown>) => ({
      employment_status: "active", full_name: name, hire_date: "2021-01-10", hr_id: hrId, job_title: "Medical Representative", ...more,
    });
    const leave = (hrId: string, id: string, days: number, startDate: string) => ({
      created_at: "2026-01-01T08:00:00+00:00", day_part: "full_day", duration_days: days, employee_hr_id: hrId, employee_name: hrId, end_date: startDate, id,
      paid_duration_days: days, payment_status: "paid", request_code: id, start_date: startDate, status: "approved", unpaid_duration_days: 0, vacation_type: "annual",
    });
    const leaverYear = getVacationBalancePeriod({ employeeHrId: "MR-51", hireDate: "2021-01-10", referenceDate: today })!.periodStart;
    await withPostgrestStandIn(
      {
        tables: {
          attendance_annual_balance_charges: [
            { days: 1, employee_hr_id: "MR-51", id: 1, source: "weekly_review", work_date: leaverYear },
            { days: 1, employee_hr_id: "B-3", id: 2, source: "weekly_review", work_date: inThisYear },
          ],
          employees: [
            person("MR-50", "Stand-in District Manager", { job_title: "District Manager", manager_hr_id: null }),
            person("CN-0013", "Stand-in Rehired", { hire_date: HIRED_AGAIN, manager_hr_id: "MR-50" }),
            person("B-3", "Stand-in Rehired", { employment_status: "resigned", hire_date: "2023-03-04", manager_hr_id: "MR-59" }),
            person("MR-51", "Stand-in Leaver", { employment_status: "resigned", manager_hr_id: "MR-50" }),
            person("MR-52", "Stand-in Stranger", { manager_hr_id: "MR-59" }),
          ],
          v2_vacation_requests: [
            leave("B-3", "VAC-EARLIER", 8, inThisYear),
            leave("CN-0013", "VAC-OWN", 0.5, inThisYear),
            leave("MR-51", "VAC-LEAVER", 2, leaverYear),
            leave("MR-52", "VAC-STRANGER", 5, leaverYear),
          ],
        },
      },
      async () => {
        const manager = createAccessContext({ hrId: "MR-50", loginId: "mr-50", role: "District Manager", source: "session" });
        const report = await getVacationReportData(manager, {});
        const row = (hrId: string) => report.employeeEligibility.find((candidate) => candidate.hrId === hrId);
        const priced = await calculatePaymentForRequest({ durationDays: 1, employeeHrId: "CN-0013", hireDate: HIRED_AGAIN, startDate: today, vacationType: "annual" });
        assert.equal(priced.usedPaidDays, 9.5, "a request is priced on 9.5 days used, 9 of them under the earlier record");
        assert.equal(row("CN-0013")?.annualUsedDays, 9.5, "HEADLINE: the manager's report counts the days a re-hired person took under the earlier record");
        assert.equal(row("CN-0013")?.annualBalanceDays, priced.balanceBeforeDays, "HEADLINE: and shows the balance the next request is priced on, never more");
        assert.equal(row("MR-51")?.annualUsedDays, 3, "a leaver with a row reads the same way: 2 taken and 1 charged");
        assert.deepEqual(report.rows.map((request) => request.id), ["VAC-OWN"], "WHICH requests he may open has not moved: not the earlier record's, not the leaver's");
        assert.equal(row("MR-52"), undefined, "and nobody else's balance came with it");
        assert.equal(row("B-3"), undefined, "the earlier record gets no row of its own");
      },
    );
  }
}
