/**
 * How many of a top row's tabs fit, and what a set of hidden numbers adds up to.
 *
 * Both are plain arithmetic kept out of horizontal-nav-rows.tsx so a test can call them instead of
 * reading the component's source.
 */

/** One nav number as the badge store delivers it. */
export type PendingSlot = { count: number; overdue: boolean; unavailable: boolean };

/** The sum of several nav numbers. `unavailable` is true when at least one could not be read. */
export function pendingTotal(slots: ReadonlyArray<PendingSlot | undefined>): PendingSlot {
  let count = 0;
  let overdue = false;
  let unavailable = false;
  for (const slot of slots) {
    if (!slot) continue;
    count += slot.count;
    if (slot.count > 0 && slot.overdue) overdue = true;
    if (slot.unavailable) unavailable = true;
  }
  return { count, overdue, unavailable };
}

/** The "…" button said in words: how many pages it holds, and how much is waiting on them. */
export function morePagesLabel(pages: number, waiting: PendingSlot): string {
  const held = `${pages} more ${pages === 1 ? "page" : "pages"} on this row`;
  if (waiting.count > 0) return `${held}, ${waiting.count} waiting${waiting.overdue ? ", some late" : ""}`;
  return waiting.unavailable ? `${held}, a number could not be read` : held;
}

/**
 * How many tabs, from the left, fit in `room` px. The rest go behind the "…".
 *
 * Two passes: the "…" only costs room when it exists, and whether it exists is what is being
 * decided. One pass with the button always reserved would hide a tab that actually fits.
 *
 * A width of `undefined` is a tab that has not been on screen yet. Showing everything is the safe
 * answer, because that is what puts it on screen and makes the next pass able to judge it.
 */
export function tabsThatFit({
  gap,
  moreWidth,
  room,
  widths,
}: {
  gap: number;
  /** The "…" as it is drawn now, its number included. */
  moreWidth: number;
  room: number;
  widths: ReadonlyArray<number | undefined>;
}): number {
  const fits = (space: number): number => {
    let used = 0;
    for (let index = 0; index < widths.length; index += 1) {
      const width = widths[index];
      if (width === undefined) return widths.length;
      used += (index > 0 ? gap : 0) + width;
      if (used > space) return index;
    }
    return widths.length;
  };
  const loose = fits(room);
  return loose === widths.length ? loose : fits(room - moreWidth - gap);
}
