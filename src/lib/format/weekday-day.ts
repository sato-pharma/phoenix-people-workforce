import { CAIRO_MONTHS } from "@/lib/format/cairo-datetime";

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;
const FULL_MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
] as const;

/**
 * "Thursday 24 December", or "Thu 24 Dec" when short — a DATE-ONLY value, no year.
 *
 * Written from the calendar rather than asked for: ICU 72 puts a comma after the weekday ("Thursday, 24
 * December") and ICU 78 does not, so the server and an older phone would print different text (#418).
 */
export function utcWeekdayDay(iso: string | null | undefined, length: "long" | "short" = "long"): string {
  const value = iso ? new Date(iso) : null;
  if (!value || Number.isNaN(value.getTime())) return "—";
  const weekday = WEEKDAYS[value.getUTCDay()];
  const day = value.getUTCDate();
  if (length === "short") return `${weekday.slice(0, 3)} ${String(day).padStart(2, "0")} ${CAIRO_MONTHS[value.getUTCMonth()]}`;
  return `${weekday} ${day} ${FULL_MONTHS[value.getUTCMonth()]}`;
}
