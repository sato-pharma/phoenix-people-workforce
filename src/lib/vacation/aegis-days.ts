import { readAegisHr, type AegisHr, type AegisQualityDay } from "@/lib/aegis/hr";
import { formatDateOnly } from "@/lib/date-only";
import { canonicalHrIdKey } from "@/lib/hr-id";

/**
 * A LEAVE REQUEST ON AN AUDIT OR TRAINING DAY TELLS WHOEVER DECIDES IT (owner, 24 Dec 2026: "a leave request
 * on one warns the manager"). The days, and the people each needs, are AEGIS's own (src/lib/aegis/hr.ts).
 *
 * A WARNING, NEVER A BLOCK: nothing is refused, priced or recalculated by it. It is never put in the field
 * the Telegram screens refuse an approval on (`earlierWaiting`). An AEGIS that does not answer shows
 * nothing here: this is advice on top of a request, and the failed read is in the log.
 */

type LeaveDates = { employeeHrId: string; endDate: string; startDate: string };

/** More than this on one request is counted, not listed. */
const MOST_NAMED = 3;

export function aegisDaysOn(days: readonly AegisQualityDay[], leave: LeaveDates): AegisQualityDay[] {
  const person = canonicalHrIdKey(leave.employeeHrId);
  const from = leave.startDate.slice(0, 10);
  const to = leave.endDate.slice(0, 10);
  if (!person || !from || !to) return [];
  return days
    .filter((day) => day.from <= to && day.to >= from && day.people.includes(person))
    .sort((left, right) => left.from.localeCompare(right.from));
}

const dayText = (day: string) => formatDateOnly(day, "en-GB", { day: "numeric", month: "short", year: "numeric" });

export function aegisDaysSentence(days: readonly AegisQualityDay[]): string | null {
  if (days.length === 0) return null;
  const named = days.slice(0, MOST_NAMED).map((day) => {
    const what = day.about ? `${day.what} (${day.about})` : day.what;
    return `${what}, ${day.from === day.to ? dayText(day.from) : `${dayText(day.from)} to ${dayText(day.to)}`}`;
  });
  const more = days.length - named.length;
  return `Quality needs this person during this leave: ${named.join("; ")}${more > 0 ? `; and ${more} more` : ""}.`;
}

export function aegisDaysNoteFrom(aegis: AegisHr, leave: LeaveDates): string | null {
  return aegis.state === "ready" ? aegisDaysSentence(aegisDaysOn(aegis.days, leave)) : null;
}

/** One sentence for whoever decides this request, or null. Never throws. */
export async function loadAegisDaysNote(leave: LeaveDates): Promise<string | null> {
  return aegisDaysNoteFrom(await readAegisHr(), leave);
}
