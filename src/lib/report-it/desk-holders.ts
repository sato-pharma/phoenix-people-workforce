import { canonicalHrIdKey } from "@/lib/hr-id";
import { logError } from "@/lib/observability/log";
import { getSupabaseAdmin } from "@/lib/supabase/server";

/**
 * Whose portal menu carries "Visit Side Effects" (owner, 31 Dec 2026: "build a page for her for such cases"): the
 * people on `report_it_dashboard_access`, the same list that is told of every new one. The menu is drawn on every
 * portal page, so the list is kept for five minutes. The page itself asks `canViewAllReports`, fresh, every time.
 */
const KEEP_MS = 5 * 60 * 1000;
type Memory = { at: number; keys: Promise<Set<string>> };
const held = globalThis as typeof globalThis & { __phoenixReportItDesk?: Memory | null };

async function readHolders(): Promise<Set<string>> {
  const { data, error } = await getSupabaseAdmin().from("report_it_dashboard_access").select("hr_id");
  if (error) throw new Error(`Who holds the Report It desk could not be read: ${error.message}`);
  return new Set(((data ?? []) as { hr_id: string | null }[]).flatMap((row) => canonicalHrIdKey(row.hr_id) ?? []));
}

/** Never throws: a read that fails costs the menu row for a moment, never the page, and is asked again next time. */
export async function holdsReportItDesk(hrId: string | null | undefined, now: number = Date.now()): Promise<boolean> {
  const key = canonicalHrIdKey(hrId);
  if (!key) return false;
  let kept = held.__phoenixReportItDesk;
  if (!kept || now - kept.at >= KEEP_MS) held.__phoenixReportItDesk = kept = { at: now, keys: readHolders() };
  try {
    return (await kept.keys).has(key);
  } catch (error) {
    if (held.__phoenixReportItDesk === kept) held.__phoenixReportItDesk = null;
    logError("The Visit Side Effects menu row could not be decided", { error, labels: { event: "report_it_desk_holders_failed" } });
    return false;
  }
}

export const forgetDeskHoldersForTests = (): void => {
  held.__phoenixReportItDesk = null;
};
