import type { AccessContext } from "@/lib/auth/permissions";
import { assertRealSessionForDecision } from "@/lib/auth/preview-session-guard";
import { databaseFailureNote } from "@/lib/automated-payroll/db-error";
import { actorId, assertAutomatedPayrollHrActor } from "@/lib/automated-payroll/permissions";
import { currentCairoDateParts } from "@/lib/i18n/format";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import {
  incentiveSalaryMonthOptions,
  isSemesterKey,
  parseIncentiveSalaryMonths,
  type IncentiveSalaryMonths,
} from "./salary-month.ts";
import { resolveIncentiveSemesterKey, semesterLabel, type PeriodKey, type SemesterKey } from "./semester.ts";

// The Super Admin's salary-month choice, stored on the one payroll settings row (id = 1). The rule it
// feeds is salary-month.ts. Nothing pays from it by itself: it moves the figure the Incentive tab shows.
const SETTINGS_TABLE = "automated_payroll_settings";

/** Every semester's chosen month. A failed read THROWS: "not chosen" is a different fact. */
export async function getIncentiveSalaryMonths(): Promise<IncentiveSalaryMonths> {
  const { data, error } = await getSupabaseAdmin()
    .from(SETTINGS_TABLE)
    .select("incentive_salary_months")
    .eq("id", 1)
    .maybeSingle();
  if (error) {
    throw new Error(
      `Conflict: the incentive salary month could not be read. Try again in a moment. (${databaseFailureNote(error, "incentive_salary_month_read_failed")})`,
    );
  }
  return parseIncentiveSalaryMonths((data as { incentive_salary_months?: unknown } | null)?.incentive_salary_months);
}

/**
 * Choose the month, or clear the choice with null. Only the semester the Incentive tab is on: a semester
 * past its pay month is closed. The audit row is REQUIRED; if it cannot be written the old choice goes back.
 */
export async function setIncentiveSalaryMonth(
  access: AccessContext,
  input: { month: PeriodKey | null; semester: SemesterKey },
): Promise<IncentiveSalaryMonths> {
  assertRealSessionForDecision(access, "choose the incentive salary month");
  assertAutomatedPayrollHrActor(access);
  const { month, semester } = input;
  const now = currentCairoDateParts();
  const open = resolveIncentiveSemesterKey(`${now.year}-${String(now.month).padStart(2, "0")}`);
  if (!isSemesterKey(semester) || semester !== open) {
    throw new Error("Validation: the salary month can be chosen only for the semester the Incentive tab is on. Reload the page.");
  }
  if (month !== null && !incentiveSalaryMonthOptions(semester).includes(month)) {
    throw new Error(`Validation: that month cannot be used for ${semesterLabel(semester)}.`);
  }

  const previous = await getIncentiveSalaryMonths();
  if ((previous[semester] ?? null) === month) return previous;
  const { [semester]: _replaced, ...others } = previous;
  const next: IncentiveSalaryMonths = month ? { ...others, [semester]: month } : others;

  const db = getSupabaseAdmin();
  const actor = actorId(access);
  const write = (value: IncentiveSalaryMonths) =>
    db
      .from(SETTINGS_TABLE)
      .upsert(
        { id: 1, incentive_salary_months: value, updated_at: new Date().toISOString(), updated_by_hr_id: actor },
        { onConflict: "id" },
      );
  const { error: writeError } = await write(next);
  if (writeError) {
    throw new Error(
      `Conflict: the salary month could not be saved, so nothing was changed. (${databaseFailureNote(writeError, "incentive_salary_month_write_failed")})`,
    );
  }

  const { error: auditError } = await db.from("automated_payroll_audit").insert({
    run_id: null,
    actor_hr_id: actor,
    action: "incentive_salary_month_set",
    step_key: null,
    detail: { from: previous[semester] ?? null, semester, to: month },
  });
  if (auditError) {
    const { error: restoreError } = await write(previous);
    const note = databaseFailureNote(auditError, "incentive_salary_month_audit_failed");
    throw new Error(
      restoreError
        ? `Conflict: the salary month WAS changed, but no record of the change could be written and putting the old choice back also failed. Choose it again. (record: ${note}; put back: ${databaseFailureNote(restoreError, "incentive_salary_month_restore_failed")})`
        : `Conflict: the change could not be recorded, so the salary month was not changed. Try again in a moment. (${note})`,
    );
  }
  return next;
}
