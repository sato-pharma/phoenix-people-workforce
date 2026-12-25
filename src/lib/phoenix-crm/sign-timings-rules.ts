/**
 * Phoenix CRM — days a clinic's own sign gave, and what stays the rep's once it did. No I/O.
 *
 * Owner, 25 Dec 2026: "if a doctor signboard is opposite what the rep added by his hand, so trust the
 * signboard … it is open when he adds it by hand. But since we can catch it from the signboard, then it is
 * fixed and he can't change it or remove it."
 *
 * The mark lives on the place (`phoenix_crm_places.sign_timings`) and the refusal lives in the database (the
 * trigger `phoenix_crm_places_sign_days`), so no door can forget it. This file is the one place that says
 * what the mark means: the phone's form, the server's check and the writer below all read it here.
 *
 * What stays the rep's: the Ramadan hours always, and the ordinary hours when the sign gives days only.
 *
 * The rep's phone imports this file, so the reader of signs is a type here and never code: sign-timetable.ts
 * and the signboard rules behind it are the server's alone.
 */

import type { SignTimetable } from "@/lib/phoenix-crm/sign-timetable";
import { PHOENIX_CRM_WEEKDAY_NAMES, PHOENIX_CRM_WEEKDAY_ORDER, sortTimings } from "@/lib/phoenix-crm/timings";
import type { PhoenixCrmTiming } from "@/lib/phoenix-crm/types";

/** What the phone needs: the fixed days, and whether the hours are fixed with them. */
export type FixedDays = { days: number[]; hours: boolean };

/** Said to a rep who tries to change them. It says whose days they are and never that anything was checked. */
export const SIGN_DAYS_FIXED_TEXT = "These days come from the clinic's own sign, so they stay as the sign gives them.";

/**
 * Who read the sign. `text`: Phoenix, from the words it had read on the photo — a later reading may replace
 * it. `photo`: a person looked at the photo itself — no later reading of the SAME photo may replace it (a
 * paper label stuck over a printed line is what a reader of words cannot see).
 */
export type SignTimingsMark =
  | { days: number[]; hours: boolean; how: "text" | "photo"; photo_path: string | null }
  /** The Super Admin gave the days back to the rep; the same photo never takes them again. */
  | { released: true; photo_path: string | null };

function weekdays(raw: unknown): number[] {
  if (!Array.isArray(raw)) return [];
  const days = new Set(raw.map(Number).filter((day) => Number.isInteger(day) && day >= 0 && day <= 6));
  return PHOENIX_CRM_WEEKDAY_ORDER.filter((day) => days.has(day));
}

/** The fixed days of a stored mark; null when the days are the rep's own. */
export function fixedDaysOf(mark: unknown): FixedDays | null {
  const stored = mark !== null && typeof mark === "object" ? (mark as Record<string, unknown>) : null;
  const days = weekdays(stored?.days);
  return days.length > 0 ? { days, hours: stored?.hours === true } : null;
}

/** May a reading of this photo's words write the days? Not once a person has settled this very photo. */
export function signMayWriteDays(mark: unknown, photoPath: string | null): boolean {
  const stored = mark !== null && typeof mark === "object" ? (mark as Record<string, unknown>) : null;
  if (!stored) return true;
  const settledByAPerson = stored.released === true || stored.how === "photo";
  return !settledByAPerson || (stored.photo_path ?? null) !== photoPath;
}

const windowsText = (timings: ReadonlyArray<PhoenixCrmTiming>) =>
  sortTimings([...timings]).map((timing) => `${timing.season}:${timing.weekday}:${timing.startMinute}:${timing.endMinute ?? ""}`).join("|");

export function sameTimings(left: ReadonlyArray<PhoenixCrmTiming>, right: ReadonlyArray<PhoenixCrmTiming>): boolean {
  return windowsText(left) === windowsText(right);
}

/** The hours he keeps most days: what a day only the sign names takes, when the sign names no hours. */
function usualWindows(normal: ReadonlyArray<PhoenixCrmTiming>): PhoenixCrmTiming[] {
  const byShape = new Map<string, { count: number; windows: PhoenixCrmTiming[] }>();
  for (const weekday of PHOENIX_CRM_WEEKDAY_ORDER) {
    const windows = normal.filter((timing) => timing.weekday === weekday);
    if (windows.length === 0) continue;
    const shape = windows.map((timing) => `${timing.startMinute}-${timing.endMinute ?? ""}`).sort().join("+");
    const seen = byShape.get(shape);
    if (seen) seen.count += 1;
    else byShape.set(shape, { count: 1, windows });
  }
  return [...byShape.values()].sort((left, right) => right.count - left.count)[0]?.windows ?? [];
}

/**
 * A place's days and hours once its sign has spoken, or null when nothing can be set (days, no hours on the
 * sign, and none of the rep's to give them).
 *
 * The sign replaces the ordinary week whole: a day of his that is not on the sign goes. A Friday he saved
 * himself stays beside a sign that only says "daily" (`fridayUnsaid`), and the Ramadan hours always stay.
 */
export function timingsFromSign(own: ReadonlyArray<PhoenixCrmTiming>, sign: SignTimetable): { timings: PhoenixCrmTiming[]; days: number[]; hours: boolean } | null {
  const normal = own.filter((timing) => timing.season === "normal");
  const ramadan = own.filter((timing) => timing.season === "ramadan");
  const ownFriday = sign.fridayUnsaid ? normal.filter((timing) => timing.weekday === 5) : [];
  const days = weekdays([...sign.days, ...(ownFriday.length > 0 ? [5] : [])]);

  if (sign.windows !== null) {
    return { days, hours: true, timings: sortTimings([...sign.windows.map((window) => ({ ...window, season: "normal" as const })), ...ownFriday, ...ramadan]) };
  }
  const usual = usualWindows(normal);
  if (usual.length === 0) return null;
  const week = days.flatMap((weekday) => {
    const onThatDay = normal.filter((timing) => timing.weekday === weekday);
    return onThatDay.length > 0 ? onThatDay : usual.map((timing) => ({ ...timing, weekday }));
  });
  return { days, hours: false, timings: sortTimings([...week, ...ramadan]) };
}

/** Why these days and hours cannot be saved on a place whose sign fixed its days; null when they can. */
export function fixedDaysProblem(timings: ReadonlyArray<PhoenixCrmTiming>, saved: ReadonlyArray<PhoenixCrmTiming>, fixed: FixedDays | null): string | null {
  if (!fixed) return null;
  const normal = timings.filter((timing) => timing.season === "normal");
  if (fixed.hours) return sameTimings(normal, saved.filter((timing) => timing.season === "normal")) ? null : SIGN_DAYS_FIXED_TEXT;
  const has = new Set(normal.map((timing) => timing.weekday));
  const missing = fixed.days.find((weekday) => !has.has(weekday));
  if (missing !== undefined) return `Add the ${PHOENIX_CRM_WEEKDAY_NAMES[missing]} hours. The clinic's sign gives this day.`;
  return [...has].every((weekday) => fixed.days.includes(weekday)) ? null : SIGN_DAYS_FIXED_TEXT;
}
