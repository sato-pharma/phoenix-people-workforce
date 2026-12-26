/**
 * The menu's last numbers, kept in this browser so a page that opens shows them at once.
 *
 * WHY (owner, 26 Dec 2026: "Speed up menu numbers"). Opening a page in a new tab, from a notice or by
 * a reload drew every menu row with no number until the first pulse answered, 1.4 s in the middle on
 * production. The numbers a moment ago are almost always the numbers now, so the page shows those
 * first and the pulse, sent at once as before, replaces them when it answers.
 *
 * THE RULES THAT KEEP IT SAFE.
 *   • NEVER ANOTHER PERSON'S. The server names whose numbers an answer holds (`badgeCountsBrowserKey`,
 *     a fingerprint of the viewer's whole access context, a View as Seat and a test account included),
 *     and the page being opened names its own viewer the same way. Only an exact match is shown.
 *   • NEVER OLD. Past BADGE_MEMORY_MAX_AGE_MS nothing is shown, exactly as before.
 *   • NEVER A FAILED READ. A slot the server called `unavailable` is not kept.
 *   • NEVER IN THE WAY. One entry, numbers only, and every storage error is swallowed: a browser that
 *     refuses storage draws the menu as it always did.
 */

import type { PulseBadges } from "@/lib/session-pulse-store";

/** How old a kept number may be and still be shown while the fresh one is on its way. */
export const BADGE_MEMORY_MAX_AGE_MS = 10 * 60_000;

export const BADGE_MEMORY_STORAGE_KEY = "phoenix_menu_numbers";

type BadgeMemory = { viewer: string; at: number; badges: PulseBadges };

function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : (window.localStorage ?? null);
  } catch {
    return null;
  }
}

/** Keep one answer's numbers for the viewer the server says they belong to. */
export function rememberBadges(viewer: string, badges: PulseBadges, now: number = Date.now()): void {
  const kept: PulseBadges = {};
  for (const [key, slot] of Object.entries(badges)) {
    if (!slot || typeof slot.count !== "number" || slot.unavailable === true) continue;
    kept[key] = { count: slot.count, overdue: slot.overdue === true };
  }
  try {
    storage()?.setItem(BADGE_MEMORY_STORAGE_KEY, JSON.stringify({ viewer, at: now, badges: kept } satisfies BadgeMemory));
  } catch {
    // Storage refused or full: the next page simply waits for its own answer.
  }
}

/** The kept numbers, or null when there are none, they are too old, or they belong to somebody else. */
export function recallBadges(viewer: string, now: number = Date.now()): PulseBadges | null {
  try {
    const raw = storage()?.getItem(BADGE_MEMORY_STORAGE_KEY);
    if (!raw) return null;
    const kept = JSON.parse(raw) as Partial<BadgeMemory> | null;
    if (!kept || kept.viewer !== viewer || typeof kept.at !== "number" || !kept.badges) return null;
    const age = now - kept.at;
    // A clock moved backwards makes the age negative: not known to be fresh, so not shown.
    return age >= 0 && age <= BADGE_MEMORY_MAX_AGE_MS ? kept.badges : null;
  } catch {
    return null;
  }
}
