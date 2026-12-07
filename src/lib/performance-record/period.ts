/**
 * Performance Record — the period a request asks for, validated. PURE.
 *
 * A record is written over a manager's months, not over a week, so the cap is a year where Field
 * Activity's is a hundred days. Both ends are explicit: a bad date is refused with its reason and a
 * period wider than the cap is refused with the cap named — never narrowed in silence, because a
 * paper about a person must cover exactly the days its heading says.
 */

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** One year, a leap day included. Twelve published months is the most one sheet of sales can read. */
export const PERFORMANCE_RECORD_MAX_DAYS = 366;

export type RecordPeriodResult =
  | { ok: true; fromIso: string; toIso: string; days: number }
  | { ok: false; reason: string };

/** Midnight UTC of a real calendar day, or null. `2026-02-31` is not one, whatever `Date` says. */
function dayMs(iso: string): number | null {
  if (!ISO_DATE.test(iso)) return null;
  const ms = Date.parse(`${iso}T00:00:00Z`);
  if (Number.isNaN(ms)) return null;
  return new Date(ms).toISOString().slice(0, 10) === iso ? ms : null;
}

export function resolveRecordPeriod(fromRaw: string | null, toRaw: string | null, todayIso: string): RecordPeriodResult {
  const fromIso = (fromRaw ?? "").trim();
  const toIso = (toRaw ?? "").trim();
  if (!ISO_DATE.test(fromIso) || !ISO_DATE.test(toIso)) {
    return { ok: false, reason: "Both dates are required, as YYYY-MM-DD." };
  }
  const from = dayMs(fromIso);
  const to = dayMs(toIso);
  if (from == null || to == null) return { ok: false, reason: "That is not a real date." };
  if (to < from) return { ok: false, reason: "The end of the period is before its start." };
  if (fromIso > todayIso) return { ok: false, reason: "The period has not started yet." };
  const days = Math.round((to - from) / 86_400_000) + 1;
  if (days > PERFORMANCE_RECORD_MAX_DAYS) {
    return {
      ok: false,
      reason: `A record may cover at most ${PERFORMANCE_RECORD_MAX_DAYS} days; this one covers ${days}.`,
    };
  }
  return { days, fromIso, ok: true, toIso };
}
