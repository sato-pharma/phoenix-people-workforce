// Daily Deductions module: the days its checks have FOUND and nobody has decided yet, kept for a quick read.
//
// Owner, 28 Dec 2026, on days the module lists that he has not released: "list them for her but tell her the hr hasn't
// decide yet". The checks scan the whole company and the slowest takes 41 s, so they run once a morning
// (/api/cron/deductions-found-days) and one person's days are read from what that run kept.
//
// IT CHARGES NOTHING AND DECIDES NOTHING. The Daily Deductions screen still works its tally out live; only the Super
// Admin's release makes a day a deduction. No amount is kept.
//
// A check that failed keeps what it found the last time, with the last day it covered: `through` is the oldest of them,
// so the person is told up to which day this is true. A check that never ran means nothing can be said, and it throws.

import { findPublishedRun } from "@/lib/automated-payroll/draft-store";
import { cycleWindow, shiftMonth } from "@/lib/deductions/cycle.ts";
import { isFieldWorkforceFriday } from "@/lib/field-workforce-compliance/weekend-policy.ts";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { runConnectorForRange } from "./service.ts";
import { dailyDeductionConnectors, type DailyDeductionCategory, type DailyDeductionConnector } from "./types.ts";

export const FOUND_DAYS_JOB_SLUG = "phoenix-deductions-found-days";

/** `half`: which of the dates the check counts as half a day. */
export type FoundDays = { category: DailyDeductionCategory; dates: string[]; half: string[] };
type StoredDays = FoundDays & { who: string };

/** The first day no published salary covers for anybody: the earlier of the two pay cycles. */
export async function firstUnpaidDay(todayIso: string): Promise<string> {
  const last = shiftMonth({ month: Number(todayIso.slice(5, 7)), year: Number(todayIso.slice(0, 4)) }, -1);
  const paid = await findPublishedRun(last.month, last.year);
  return cycleWindow("office", paid ? shiftMonth(last, 1) : last).start;
}

type Check = (connector: DailyDeductionConnector, range: { from: string; to: string }) => Promise<{ days: StoredDays[]; failed: string[]; to: string }>;

const runCheck =
  (todayIso: string): Check =>
  async (connector, range) => {
    const tally = await runConnectorForRange({ connector, range, todayIso });
    return {
      days: tally.lines.map((line) => ({
        category: line.category,
        // A leave lists every calendar day it covers. Friday is nobody's working day, so no one is told about one.
        dates: line.dates.filter((day) => !isFieldWorkforceFriday(day)),
        half: (line.days ?? []).filter((day) => day.daysCount === 0.5).map((day) => day.date),
        who: line.employeeHrIdCompact,
      })),
      failed: tally.failed,
      to: tally.effectiveTo,
    };
  };

/** Works every check out again, one after the other, and keeps each one that finished. Safe to run twice. */
export async function refreshFoundDays(input: { check?: Check; todayIso: string }): Promise<{ failed: string[]; from: string; kept: number }> {
  const from = await firstUnpaidDay(input.todayIso);
  const check = input.check ?? runCheck(input.todayIso);
  const failed: string[] = [];
  let kept = 0;
  for (const connector of dailyDeductionConnectors) {
    try {
      const found = await check(connector, { from, to: input.todayIso });
      if (found.failed.length) throw new Error(found.failed.join(" · "));
      const { error } = await getSupabaseAdmin()
        .from("daily_deductions_found")
        .upsert({ computed_at: new Date().toISOString(), connector, days: found.days, range_from: from, range_to: found.to }, { onConflict: "connector" });
      if (error) throw error;
      kept += 1;
    } catch (error) {
      failed.push(`${connector}: ${(error as { message?: string } | null)?.message ?? String(error)}`);
    }
  }
  return { failed, from, kept };
}

/** One person's found days, and the last day every check has covered. */
export async function readFoundDays(compactHrId: string): Promise<{ days: FoundDays[]; through: string }> {
  const { data, error } = await getSupabaseAdmin().from("daily_deductions_found").select("connector,range_to,days");
  if (error) throw error;
  const rows = (data ?? []) as Array<{ connector: string; days: StoredDays[]; range_to: string }>;
  const mine = dailyDeductionConnectors.map((connector) => {
    const row = rows.find((candidate) => candidate.connector === connector);
    if (!row) throw new Error(`The check "${connector}" has not run yet.`);
    return { days: row.days.filter((found) => found.who === compactHrId).map(({ category, dates, half }) => ({ category, dates, half })), to: row.range_to.slice(0, 10) };
  });
  return { days: mine.flatMap((row) => row.days), through: mine.map((row) => row.to).sort()[0] };
}
