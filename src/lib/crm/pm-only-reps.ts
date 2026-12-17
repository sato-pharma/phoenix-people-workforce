import { halfDayContractOf } from "@/lib/deductions/half-day-rule";
import { normalizeHrIdForAccess } from "@/lib/hr-id";
import { logError } from "@/lib/observability/log";
import { getSupabaseAdmin } from "@/lib/supabase/server";

/**
 * Everybody contracted for afternoons only (`employees.work_half` = `pm_only`), as hr id keys in
 * `normalizeHrIdForAccess` form. They are left out of the morning visit KPI — see pm-only-rep.ts.
 *
 * One small read of the few rows that carry a half; a whole-day employee never travels. An unreadable
 * answer is nobody: the boards then show what they showed before this rule, and the failure is logged.
 */
export async function loadPmOnlyRepKeys(): Promise<ReadonlySet<string>> {
  try {
    const { data, error } = await getSupabaseAdmin().from("employees").select("hr_id, work_half").neq("work_half", "full_day");
    if (error) throw error;
    return pmOnlyRepKeys((data ?? []) as Array<{ hr_id: string | null; work_half: string | null }>);
  } catch (error) {
    logError("Could not read who works afternoons only", { labels: { event: "pm_only_reps_unreadable" }, error });
    return new Set();
  }
}

/** The rows whose contract covers the afternoon alone. Pure; exported for its test. */
export function pmOnlyRepKeys(rows: ReadonlyArray<{ hr_id: string | null; work_half: string | null }>): Set<string> {
  const keys = new Set<string>();
  for (const row of rows) {
    const key = normalizeHrIdForAccess(row.hr_id);
    if (key && halfDayContractOf(row.work_half) === "pm_only") keys.add(key);
  }
  return keys;
}
