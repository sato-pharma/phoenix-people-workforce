/**
 * Phoenix CRM — the manager-day page's failure card tries the page once more by itself (owner, 18 Dec 2026, pressed
 * "Self-retry card": "make the manager-day failure card reload itself once").
 *
 * Why. On 18 Dec 2026 at 14:36 Cairo one read of B-12's day of 17 December never reached Supabase: its edge log
 * holds no line for it while every other request of those fifteen seconds was answered. The page drew "Phoenix CRM could
 * not load this day", and the reload four seconds later loaded it in full. So the card does what he did, once.
 *
 * 🔴 ONCE, NEVER A LOOP. The moment of the try is kept per address in the tab's sessionStorage before the page is asked
 *    again, so a card drawn by a try that failed too finds it and waits for him. A card drawn again after
 *    `MANAGER_DAY_SELF_RETRY_QUIET_MS` without a try is a new failure and gets its own one try.
 *
 * ZERO IMPORTS, DELIBERATELY — read by the client card and by its test.
 */

/** How long the card waits before it asks the server for the page again. */
export const MANAGER_DAY_SELF_RETRY_DELAY_MS = 5_000;

/** A try this recent on the same address means the card on screen is that try's answer, so it does not try again. */
export const MANAGER_DAY_SELF_RETRY_QUIET_MS = 2 * 60_000;

/** The card's words, the same on the admin page and its portal twin. No "…": the owner's no-ellipsis rule. */
export const MANAGER_DAY_LOAD_FAILURE_TEXT = {
  message:
    "The day could not be read just now; it is not an empty day. The page tries once more by itself after a few seconds. If you still see this, reload the page in a minute.",
  title: "Phoenix CRM could not load this day",
} as const;

/** The sessionStorage key for one address: a try on one manager's day never spends another day's. */
export function managerDaySelfRetryKey(pathname: string): string {
  return `phx.phoenix-crm.manager-day-self-retry:${pathname}`;
}

/** The stored moment of the last try, or null for nothing stored or anything that is not a moment. */
export function parseManagerDaySelfRetryStamp(raw: unknown): number | null {
  if (typeof raw !== "string" || raw.trim() === "") return null;
  const value = Number(raw);
  return Number.isFinite(value) && value > 0 ? value : null;
}

/**
 * Whether the card should try the page again now. Never tried, or last tried `MANAGER_DAY_SELF_RETRY_QUIET_MS` ago or
 * more: yes. A stamp in the future (the clock was moved back) proves nothing about a try, so it does not block one.
 */
export function isManagerDaySelfRetryDue(lastRetryAt: number | null, now: number): boolean {
  if (lastRetryAt === null) return true;
  const since = now - lastRetryAt;
  return since < 0 || since >= MANAGER_DAY_SELF_RETRY_QUIET_MS;
}
