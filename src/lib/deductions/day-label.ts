// How ONE deducted day is written on the Deductions screen: "Saturday 14 Nov 2026".
//
// Owner, 2026-12-09: "do not just show 14, show Tuesday 14 Nov 2026". The "Days and dates deducted"
// column used to list bare day numbers ("3, 4, 14") because the view is scoped to one month. A bare
// number cannot be checked against a calendar or a complaint without working out the weekday by hand,
// and on a Head Office cycle row (22nd → 21st) it does not even say which month it is in.
//
// Built from the date's own digits and static word lists, never from `Intl` or a local-time `Date`:
// the screen is a client component, so the server and the browser must print the same characters, and
// a DATE column has no time of day for a zone to move. The weekday comes from UTC midnight of that
// same calendar day.

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;

/**
 * "Saturday 14 Nov 2026" for `2026-11-14` (a longer ISO stamp is read by its first ten characters).
 * A value that is not a real calendar day is handed back as it came, never dressed up as a date.
 */
export function deductedDayLabel(date: string): string {
  const text = String(date ?? "");
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(text);
  if (!match) return text;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const at = new Date(Date.UTC(year, month - 1, day));
  // 2026-02-31 rolls over to March in Date.UTC — a day that does not exist is not given a weekday.
  if (at.getUTCFullYear() !== year || at.getUTCMonth() !== month - 1 || at.getUTCDate() !== day) return text;
  return `${WEEKDAYS[at.getUTCDay()]} ${day} ${MONTHS[month - 1]} ${year}`;
}
