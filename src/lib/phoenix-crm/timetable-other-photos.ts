/**
 * Phoenix CRM — another photo of the SAME building's timetable that names the customer (owner, 24 Dec 2026:
 * "Check all photos").
 *
 * A building's timetable is one first photo and at most four pages. A sixth photo, or "Replace", starts a
 * new board with no pages, and everybody seated after it is judged on the new board alone, although the
 * readings of the older photos are still stored. This is the rule that looks at those too.
 *
 * 🔴 IT ADVISES, IT NEVER VALIDATES. The door, the night's pass and the stored verdict still judge the board
 * the customer was seated on, because an older photo may be a timetable that changed since. What it says goes
 * to Place checks alone, as "Check it yourself" with the photo beside it — never to the rep.
 *
 * 🔴 A PHOTO OF A SCREEN NAMES NOBODY HERE EITHER: every reading goes through `judgeSchedule`, the door's own
 * judge, so what is no match at the door is no match here.
 *
 * Pure: no I/O. The read is in `server/timetable-other-photos.ts`. No photo is read again for it.
 */

import { judgeSchedule, parseScheduleLegibility, parseScheduleProblem } from "@/lib/phoenix-crm/schedule-rules";

/** The photo to open (a page included), and the day it was taken in words, written by the server: a screen never dates it. */
export type OtherTimetablePhoto = { path: string; takenOn: string | null };

/** One stored reading of one photo of a building's timetable. */
export type StoredTimetableReading = {
  /** The first photo of the board this photo belongs to: its own path when it is the first. */
  boardPath: string;
  path: string;
  takenAt: string | null;
  /** The stored record: a place's `schedule_check`, or a page's `reading`. */
  reading: unknown;
};

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

const text = (value: unknown): string | null => (typeof value === "string" && value.trim().length > 0 ? value.trim() : null);

/**
 * Whether a place's stored check is a reading of its FIRST photo. On a board of several photos the check kept
 * is the page that said most for that customer with every page's names merged in (`bestTimetablePageCheck`),
 * so it cannot say which photo carries a name; the pages' own readings answer for those boards.
 */
export function isOnePhotoReading(check: unknown): boolean {
  const stored = record(check);
  if (!stored) return false;
  return stored.pages === undefined || stored.pages === null || stored.pages === 1;
}

/** Whether one stored reading names the customer, by the door's own judge. */
export function storedReadingNames(customerName: string, reading: unknown): boolean {
  const stored = record(reading);
  if (!stored) return false;
  const personNames = Array.isArray(stored.personNames) ? stored.personNames.filter((name): name is string => typeof name === "string") : [];
  const scheduleText = text(stored.scheduleText);
  if (personNames.length === 0 && !scheduleText) return false;
  return (
    judgeSchedule({
      croppedFraction: 0,
      customerName,
      hoursRead: text(stored.hoursRead),
      legibility: parseScheduleLegibility(stored.legibility),
      note: null,
      personNames,
      problem: parseScheduleProblem(stored.problem),
      schedulePresent: typeof stored.schedulePresent === "boolean" ? stored.schedulePresent : null,
      scheduleText,
    }).verdict === "match"
  );
}

/** Newest first; a photo with no date last, then by path, so the answer never shuffles. */
function newestFirst(left: StoredTimetableReading, right: StoredTimetableReading): number {
  const at = (row: StoredTimetableReading) => (row.takenAt ? Date.parse(row.takenAt) || 0 : 0);
  return at(right) - at(left) || (left.path < right.path ? -1 : left.path > right.path ? 1 : 0);
}

/**
 * The newest photo of the building, on another board than the customer's own, that names him. Null when none
 * does. His own board is left out whole, its pages included: his verdict already read every one of them.
 */
export function otherTimetablePhotoNaming(
  customer: { name: string; boardPath: string | null },
  readings: ReadonlyArray<StoredTimetableReading>,
): { path: string; takenAt: string | null } | null {
  const named = readings
    .filter((row) => row.boardPath !== customer.boardPath && row.path !== customer.boardPath && storedReadingNames(customer.name, row.reading))
    .sort(newestFirst)[0];
  return named ? { path: named.path, takenAt: named.takenAt } : null;
}
