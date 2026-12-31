import type { AegisQualityDay } from "@/lib/aegis/hr";
import { canonicalHrIdKey } from "@/lib/hr-id";
import type { HrCalendarEmployee, HrCalendarQualityEvent } from "@/lib/hr-calendar/types";

/** How far back AEGIS gives its days (DAYS_BACK in its src/lib/for-phoenix.ts). An older month has none to show. */
export const AEGIS_DAYS_BACK = 92;

const pad = (value: number) => String(value).padStart(2, "0");

/**
 * AEGIS's audit and training days that touch one month (owner, 24 Dec 2026: "audit and training days show
 * there"). A day of several days is on every one of its squares. Free of any server import: the calendar
 * itself calls it each time the month changes.
 */
export function buildHrCalendarQualityEvents(
  days: readonly AegisQualityDay[],
  employees: readonly HrCalendarEmployee[],
  selectedMonth: number,
  selectedYear: number,
): HrCalendarQualityEvent[] {
  const month = `${selectedYear}-${pad(selectedMonth)}`;
  const lastDay = new Date(Date.UTC(selectedYear, selectedMonth, 0)).getUTCDate();
  const byKey = new Map(employees.map((employee) => [canonicalHrIdKey(employee.hrId), employee] as const));
  return days
    .flatMap((day, index) => {
      const daysInMonth = Array.from({ length: lastDay }, (_, at) => at + 1).filter((date) => {
        const iso = `${month}-${pad(date)}`;
        return day.from <= iso && day.to >= iso;
      });
      if (daysInMonth.length === 0) return [];
      return [{
        about: day.about,
        daysInMonth,
        eventType: day.kind,
        from: day.from,
        key: `${day.kind}-${day.from}-${index}`,
        people: day.people
          .flatMap((person) => byKey.get(person) ?? [])
          .sort((left, right) => left.fullName.localeCompare(right.fullName)),
        to: day.to,
        what: day.what,
      }];
    })
    .sort((left, right) => left.from.localeCompare(right.from) || left.about.localeCompare(right.about));
}
