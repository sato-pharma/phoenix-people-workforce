/**
 * Phoenix CRM — Visits opens at once on the rep's tablet, from the copy of the page his own tablet saved.
 *
 * WHY (owner, 18 Dec 2026, "Build it for one rep"): on the rep tablets a fresh load of Field CRM Visits waited
 * 1.9 s typically and 7.2 s for 1 load in 10 before its first byte, and showed the list at 3.0 s / 11.3 s, while
 * the server's own share was about 0.2 s — the rest is the mobile connection. A tap inside the app is already
 * 0.2 s; only a fresh load of the page (a tablet that dropped the page from memory and loads it again) is slow.
 *
 * HOW: a service worker scoped to the Visits page alone (`public/phoenix-visits-sw.js`) keeps the last copy of the
 * page the tablet received and answers a fresh load with it at once, while the same load goes to the server; the
 * answer replaces the copy for next time, and the page reads the day, the counts, the commitments and the call
 * prep again the moment it opens from a copy (`src/components/phoenix-crm/instant-open-client.ts`).
 *
 * THE PLAN (owner, 19 Dec 2026: "give the Plan page a saved copy like Visits"): the same worker, registered a second
 * time on the Plan page alone, keeps that page's copy beside Visits' under the same guards, with its own served
 * note. Opened from the copy, the month's plan is read again at once and the board stays locked until it lands.
 *
 * The guards, each on its own:
 *   - ONE DISTRICT FIRST: only `INSTANT_OPEN_VISITS_HR_IDS`, signed in as themself (never a test account or the Super
 *     Admin's View as Seat). Anyone else's Visits page takes the worker away and deletes the copy.
 *   - NEVER YESTERDAY AS TODAY: the server stamps every copy with the instant its visit day ends (02:00 Cairo,
 *     `cairoBusinessDay`), and the worker never serves it after that, or after `INSTANT_OPEN_MAX_AGE_MS`.
 *   - NEVER ANOTHER PERSON'S PAGE: the sign-in page deletes the copy (every sign-in and every sign-out passes it),
 *     the worker deletes it when the server answers with the sign-in page, and the Visits page deletes a copy
 *     stamped with someone else's HR id.
 *   - GOLDEN RULE #1: the copy is exactly the page the rep was already shown — nothing more is kept, nothing tells
 *     him anything about it, and his buttons work as always: the server judges every save, as it does today.
 */

import { hrIdsMatch } from "@/lib/hr-id";
import { cairoBusinessDay } from "@/lib/phoenix-crm/calendar";
import { INSTANT_OPEN_LIST_PATH, INSTANT_OPEN_PLAN_PATH, INSTANT_OPEN_VISITS_PATH } from "@/lib/phoenix-crm/instant-open-paths";

export { INSTANT_OPEN_MAX_AGE_MS, INSTANT_OPEN_VISITS_PATH } from "@/lib/phoenix-crm/instant-open-paths";

/**
 * The reps whose tablets open Visits from the saved copy. One rep first (owner, 18 Dec 2026: "Build it for one
 * rep"), then that rep's own district, its four active reps, once her first day on it was read (owner, 19 Dec 2026:
 * "Widen saved copy", after her first day).
 */
export const INSTANT_OPEN_VISITS_HR_IDS: readonly string[] = ["PD-0029", "B-59", "B-95", "PD-0008"];

type InstantOpenViewer = {
  hrId?: string | null;
  source: string;
  seatView?: unknown;
  testPersona?: unknown;
};

/** True when this viewer's tablet may open Visits from its saved copy: an enrolled rep, signed in as themself. */
export function instantOpenVisitsFor(viewer: InstantOpenViewer): boolean {
  if (viewer.source !== "session") return false;
  if (viewer.seatView || viewer.testPersona) return false;
  const hrId = viewer.hrId?.trim();
  return Boolean(hrId) && INSTANT_OPEN_VISITS_HR_IDS.some((enrolled) => hrIdsMatch(enrolled, hrId));
}

/**
 * The page a module opens from the saved copy, or null. Visits first (18 Dec 2026), then the Plan (owner, 19 Dec
 * 2026: "give the Plan page a saved copy like Visits"), for the same reps under the same guards: opened from the
 * copy, the month's plan is read again at once (plan-board.tsx), and every save is judged by the server as today.
 */
export function instantOpenPathFor(moduleKey: string): string | null {
  if (moduleKey === "visits") return INSTANT_OPEN_VISITS_PATH;
  if (moduleKey === "plan") return INSTANT_OPEN_PLAN_PATH;
  // The List (owner, 19 Dec 2026: "The List instead"): its customers are read again at once (list-tab.tsx).
  if (moduleKey === "list") return INSTANT_OPEN_LIST_PATH;
  return null;
}

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;

/**
 * The instant the visit day running at `now` ends — the first minute whose `cairoBusinessDay` differs (02:00 Cairo
 * on an ordinary night). Found by stepping the server's own day rule, so a clock-change night moves it with the
 * clock exactly as the save does. A copy stamped with it is never served once that instant has passed.
 */
export function visitDayEndsAt(now: Date): number {
  const today = cairoBusinessDay(now);
  const start = Math.floor(now.getTime() / MINUTE_MS) * MINUTE_MS;
  let hour = start;
  // The day turns over within 26 hours, whatever the clock does that night.
  for (let step = 0; step < 27 && cairoBusinessDay(new Date(hour + HOUR_MS)) === today; step += 1) hour += HOUR_MS;
  for (let minute = hour + MINUTE_MS; minute <= hour + HOUR_MS; minute += MINUTE_MS) {
    if (cairoBusinessDay(new Date(minute)) !== today) return minute;
  }
  return hour + HOUR_MS;
}
