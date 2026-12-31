/**
 * Whom the new-hire mailbox robot looks up today, in order. Pure: no database, no console.
 *
 * 🔴 THE NEWEST STARTERS ARE IN EVERY RUN (owner, 31 Dec 2026, "Newest starters first"). The run looks up
 * 15 hires and its window moved through the whole queue, 15 further each day, so a queue of 30 was read
 * in two halves on alternate mornings. A starter added on 31 December for 2 January was in that day's half
 * and not in the next day's: added after the 08:20 run, they would have waited until the morning they
 * started.
 *
 * So a third of the look-ups are kept for the latest start dates, every day, and only the rest rotates.
 *
 * 🔴 AND THE REST NEVER WAITS BEHIND THEM. The newest take one create place fewer than the run has before
 * the rest is looked at, and the remaining newest come after it. Three new starters that fail every
 * morning would otherwise use all three places every morning, which is the hire-behind-a-stuck-one wait
 * that daily-window.ts and the "existing mailbox takes no slot" rule were each written to end.
 */

import { rotateForToday } from "@/lib/turbify/daily-window";

/** How many of a run's look-ups are kept for the newest starters. */
const NEWEST_SHARE = 3;

export function orderForToday<T>(
  allowed: readonly T[],
  options: { creates: number; hireDateOf: (item: T) => string | null; lookups: number; today: string },
): T[] {
  const { creates, hireDateOf, lookups, today } = options;
  const dateOf = (item: T) => String(hireDateOf(item) ?? "").slice(0, 10);
  // Latest start date first. Array.prototype.sort is stable, so equal dates keep the queue's own order,
  // which is the task opened last first; a hire with no date goes to the end.
  const newestFirst = [...allowed].sort((a, b) => dateOf(b).localeCompare(dateOf(a)));
  // A queue that fits in one run is looked up whole, so nothing has to be shared out.
  if (newestFirst.length <= lookups) return newestFirst;

  const kept = Math.floor(lookups / NEWEST_SHARE);
  const newest = newestFirst.slice(0, kept);
  const lead = Math.min(newest.length, Math.max(1, creates - 1));
  // The step is what the newest leave free, so consecutive days still sit end to end around the rest.
  const step = lookups - kept;
  const rest = rotateForToday(newestFirst.slice(kept), step, today);
  return [...newest.slice(0, lead), ...rest.slice(0, step), ...newest.slice(lead), ...rest.slice(step)];
}
