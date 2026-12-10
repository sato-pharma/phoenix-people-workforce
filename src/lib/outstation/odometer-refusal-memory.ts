/**
 * How many photos the server has already refused for their odometer, kept on the PHONE so a reload
 * cannot forget it.
 *
 * The rule (owner, 2026-11-25; odometer-scan-rules.ts): an odometer the reader cannot see is refused
 * ONCE; from the next photo on it is kept for the approver to read. The form sends the count with each
 * photo and the server decides on it — but the count lived only in page memory (`useRef`), so a reload,
 * a page left in the background that the phone closed, or opening the form again started it back at
 * nought, and the employee was refused again and again. Measured 9 Dec 2026: one person refused four
 * times between 15:31 and 19:18 and no car claim saved after 15:27; on 7 and 8 Dec, with no reload, the
 * second photo went through each time.
 *
 * The count is kept in localStorage under a scope: the arrival photo's is per employee and holds only
 * for the Cairo day it was counted (a new trip tomorrow starts from nought); the departure photo's is
 * per claim, whatever the day. It is cleared once the claim or the photo is saved. Every read and
 * write fails quietly: a phone that refuses storage behaves exactly as before, never worse.
 */

const KEY_PREFIX = "phoenix.outstation.odometerRefusals.v1:";

type StoredRefusals = { count: number; day: string | null };

/** The minimal Storage this needs, so a test can hand in a plain object. */
export type RefusalStorage = Pick<Storage, "getItem" | "removeItem" | "setItem">;

/** The arrival photo's scope: per employee, for today only. */
export function arrivalRefusalScope(employeeHrId: string) {
  return { key: `arrival:${employeeHrId}`, sameDayOnly: true } as const;
}

/** The departure photo's scope: per claim, whatever the day. */
export function departureRefusalScope(requestId: number) {
  return { key: `departure:${requestId}`, sameDayOnly: false } as const;
}

export type RefusalScope = { key: string; sameDayOnly: boolean };

/** Today's date on a Cairo wall clock, through Intl (Egypt keeps summer time again since 2023). */
export function cairoRefusalDay(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    day: "2-digit",
    month: "2-digit",
    timeZone: "Africa/Cairo",
    year: "numeric",
  }).formatToParts(now);
  const pick = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${pick("year")}-${pick("month")}-${pick("day")}`;
}

function browserStorage(): RefusalStorage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

function parse(raw: string | null): StoredRefusals | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<StoredRefusals>;
    const count = Number(value.count);
    if (!Number.isInteger(count) || count < 0) return null;
    return { count, day: typeof value.day === "string" ? value.day : null };
  } catch {
    return null;
  }
}

/** The photos already refused in this scope; 0 when nothing is kept, the day has turned, or storage is closed. */
export function readOdometerRefusals(
  scope: RefusalScope,
  storage: RefusalStorage | null = browserStorage(),
  now: Date = new Date(),
): number {
  if (!storage) return 0;
  try {
    const stored = parse(storage.getItem(KEY_PREFIX + scope.key));
    if (!stored) return 0;
    if (scope.sameDayOnly && stored.day !== cairoRefusalDay(now)) return 0;
    return stored.count;
  } catch {
    return 0;
  }
}

/** Counts one more refusal in this scope and returns the new count (what the next photo must carry). */
export function recordOdometerRefusal(
  scope: RefusalScope,
  storage: RefusalStorage | null = browserStorage(),
  now: Date = new Date(),
): number {
  const next = readOdometerRefusals(scope, storage, now) + 1;
  if (!storage) return next;
  try {
    const value: StoredRefusals = { count: next, day: cairoRefusalDay(now) };
    storage.setItem(KEY_PREFIX + scope.key, JSON.stringify(value));
  } catch {
    // Storage full or closed: the page's own count still carries this visit.
  }
  return next;
}

/** Forgets the count once the claim or the photo is saved. */
export function clearOdometerRefusals(scope: RefusalScope, storage: RefusalStorage | null = browserStorage()): void {
  if (!storage) return;
  try {
    storage.removeItem(KEY_PREFIX + scope.key);
  } catch {
    // Nothing to do: a same-day count left behind only lets the next photo through, which the rule allows.
  }
}
