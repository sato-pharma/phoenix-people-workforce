import { getConfirmedNationalHolidays } from "@/lib/vacation/national-holidays";
import { fetchAllRowsKeyset } from "@/lib/supabase/paginated";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { normalizeAttendanceHrId } from "@/lib/attendance/metrics";
import { isAttendanceScheduledWorkingDay } from "@/lib/attendance/work-schedule";

const workingDaysTimeZone = process.env.ATTENDANCE_REPORT_TIME_ZONE || "Africa/Cairo";

const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export function isIsoDate(value: string | null | undefined): value is string {
  return ISO_DATE_PATTERN.test(String(value ?? ""));
}

/** Today's date in the attendance report time zone (Cairo by default). */
export function cairoTodayIso(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    day: "2-digit",
    month: "2-digit",
    timeZone: workingDaysTimeZone,
    year: "numeric",
  }).formatToParts(new Date());
  const value = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${value("year")}-${value("month")}-${value("day")}`;
}

function utcDate(dateIso: string): Date {
  return new Date(`${dateIso}T00:00:00Z`);
}

function isoFromUtcDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** Inclusive list of ISO dates between two ISO dates. Returns [] for invalid or inverted ranges. */
export function listIsoDatesInRange(dateFromIso: string, dateToIso: string): string[] {
  if (!isIsoDate(dateFromIso) || !isIsoDate(dateToIso)) return [];
  const dates: string[] = [];
  const cursor = utcDate(dateFromIso);
  const end = utcDate(dateToIso);
  while (cursor.getTime() <= end.getTime()) {
    dates.push(isoFromUtcDate(cursor));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return dates;
}

/** ISO-8601 week key ("2026-W23") plus the Monday that starts that week. */
export function isoWeekKey(dateIso: string): { key: string; weekStartIso: string } {
  const date = utcDate(dateIso);
  const dayOfWeek = date.getUTCDay() || 7; // Monday = 1 … Sunday = 7
  const monday = new Date(date);
  monday.setUTCDate(date.getUTCDate() - (dayOfWeek - 1));
  // ISO week number: the week containing the first Thursday of the year is week 1.
  const thursday = new Date(monday);
  thursday.setUTCDate(monday.getUTCDate() + 3);
  const isoYear = thursday.getUTCFullYear();
  const firstThursday = new Date(Date.UTC(isoYear, 0, 4));
  const firstThursdayDow = firstThursday.getUTCDay() || 7;
  const week1Monday = new Date(firstThursday);
  week1Monday.setUTCDate(firstThursday.getUTCDate() - (firstThursdayDow - 1));
  const weekNumber = Math.floor((monday.getTime() - week1Monday.getTime()) / (7 * 86_400_000)) + 1;
  return {
    key: `${isoYear}-W${String(weekNumber).padStart(2, "0")}`,
    weekStartIso: isoFromUtcDate(monday),
  };
}

export type AttendanceCalendarContext = {
  /** ISO date -> holiday name. Multi-day holidays are expanded per day. */
  holidaysByDate: Map<string, string>;
  /**
   * False when a month's lookup failed, or Google's calendar could not be read for a month with no
   * company or fixed-date public holiday. A month that has one stays connected during an outage: see
   * holidayCalendarReachable.
   */
  holidaySourceConnected: boolean;
  /**
   * False when Google's holiday calendar could not be read for some month in the range. Company and
   * fixed-date public holidays still load, but the moving Islamic and Coptic holidays (both Eids,
   * Islamic New Year, the Prophet's Birthday, Coptic Easter) are missing, so such a day reads as an
   * ordinary working day. The weekly attendance review's answer window refuses on it.
   */
  holidayCalendarReachable: boolean;
  todayIso: string;
};

function listMonthsInRange(dateFromIso: string, dateToIso: string): Array<{ month: number; year: number }> {
  const months: Array<{ month: number; year: number }> = [];
  const [fromYear, fromMonth] = dateFromIso.split("-").map(Number);
  const [toYear, toMonth] = dateToIso.split("-").map(Number);
  let year = fromYear;
  let month = fromMonth;
  while (year < toYear || (year === toYear && month <= toMonth)) {
    months.push({ month, year });
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
  return months;
}

/**
 * Loads national + company holidays for every month overlapping the range and
 * expands them into a per-day lookup. getConfirmedNationalHolidays (raw
 * source + admin-confirmed observed/postponed overrides applied) is cached,
 * so repeated calls within a request are cheap.
 */
export async function buildAttendanceCalendarContext(input: {
  dateFromIso: string;
  dateToIso: string;
}): Promise<AttendanceCalendarContext> {
  const holidaysByDate = new Map<string, string>();
  let holidaySourceConnected = true;
  let holidayCalendarReachable = true;

  if (isIsoDate(input.dateFromIso) && isIsoDate(input.dateToIso)) {
    const months = listMonthsInRange(input.dateFromIso, input.dateToIso);
    const results = await Promise.all(
      months.map((entry) => getConfirmedNationalHolidays(entry).catch(() => null)),
    );
    for (const result of results) {
      if (!result) {
        holidaySourceConnected = false;
        holidayCalendarReachable = false;
        continue;
      }
      if (!result.connected) holidaySourceConnected = false;
      if (!result.calendarReachable) holidayCalendarReachable = false;
      for (const holiday of result.holidays) {
        const endDate = holiday.endDate ?? holiday.startDate;
        for (const dateIso of listIsoDatesInRange(holiday.startDate, endDate)) {
          if (!holidaysByDate.has(dateIso)) holidaysByDate.set(dateIso, holiday.name);
        }
      }
    }
  }

  return { holidaysByDate, holidaySourceConnected, holidayCalendarReachable, todayIso: cairoTodayIso() };
}

export type AttendanceDayClassification = {
  dateIso: string;
  holidayName: string | null;
  isFuture: boolean;
  isHoliday: boolean;
  isWeeklyOff: boolean;
  /** A day attendance is expected: not in the future, not a holiday, not a weekly off. */
  isExpectedWorkingDay: boolean;
};

/**
 * Classifies one calendar day for one employee. When a policy defines custom
 * weekdays, only those weekdays are expected; otherwise the company weekend
 * policy is used.
 */
export function classifyAttendanceDay(input: {
  context: AttendanceCalendarContext;
  dateIso: string;
  jobTitle?: string | null;
  workingWeekdays?: unknown;
}): AttendanceDayClassification {
  const holidayName = input.context.holidaysByDate.get(input.dateIso) ?? null;
  const isFuture = input.dateIso > input.context.todayIso;
  const isHoliday = holidayName != null;
  const isWeeklyOff = !isAttendanceScheduledWorkingDay({
    dateIso: input.dateIso,
    jobTitle: input.jobTitle ?? null,
    workingWeekdays: input.workingWeekdays,
  });
  return {
    dateIso: input.dateIso,
    holidayName,
    isFuture,
    isHoliday,
    isWeeklyOff,
    isExpectedWorkingDay: !isFuture && !isHoliday && !isWeeklyOff,
  };
}

type LeaveRequestRow = {
  id: string;
  employee_hr_id: string | null;
  end_date: string | null;
  start_date: string | null;
};

/**
 * Approved leave days per employee within the range (dates clamped to the range,
 * HR IDs normalized). Used to exclude approved leave from absence counting.
 */
export async function getApprovedLeaveDayMap(input: {
  dateFromIso: string;
  dateToIso: string;
  employeeHrIds?: string[];
}): Promise<Map<string, Set<string>>> {
  return getLeaveDayMap({ ...input, statuses: ["approved"] });
}

/**
 * Approved FULL-DAY leave only — a reader that must not treat a half day as a day off.
 *
 * 🔴 ITS OWN DOOR, BESIDE `getApprovedLeaveDayMap` AND NEVER INSTEAD OF IT. Absence counting and pay
 * want every approved leave whatever its `day_part`, and that map is money-adjacent: it is left
 * exactly as it is. This one exists because Phoenix CRM's roster detector asks a different question —
 * "was this rep off for the WHOLE day he saved a visit on" — and the two answers are measurably
 * different. On production, 12 Oct 2026: 514 approved leaves are `full_day`, 85 `pm_only` and 56
 * `am_only`, and reading the column turned the audit's "1 visit inside approved leave" and all 8 of
 * its companion hits into ZERO. Every one was a half day, i.e. every one a false positive.
 *
 * `day_part` is NOT NULL on the table, so there is no third state to allow for.
 */
export async function getFullDayApprovedLeaveMap(input: {
  dateFromIso: string;
  dateToIso: string;
  employeeHrIds?: string[];
}): Promise<Map<string, Set<string>>> {
  return getLeaveDayMap({ ...input, statuses: ["approved"], dayParts: ["full_day"] });
}

/**
 * Leave days per employee within the range, from requests in any of `statuses` (dates clamped to the
 * range, HR IDs normalized). The weekly attendance review's answer window also counts leave still
 * waiting for a decision (ANSWER_WINDOW_LEAVE_STATUSES in digest-rules.ts); every other reader wants
 * approved leave only, through getApprovedLeaveDayMap.
 *
 * `dayParts` narrows to those `v2_vacation_requests.day_part` values. 🔴 OMITTING IT MEANS EVERY PART,
 * which is what every caller that counts absence or pays a day must keep doing — a half day is still a
 * leave day to them. `getFullDayApprovedLeaveMap` is the one caller that passes it, and its comment
 * carries the measurement.
 */
export async function getLeaveDayMap(input: {
  dateFromIso: string;
  dateToIso: string;
  employeeHrIds?: string[];
  statuses: readonly string[];
  dayParts?: readonly string[];
}): Promise<Map<string, Set<string>>> {
  const leaveByEmployee = new Map<string, Set<string>>();
  if (!isIsoDate(input.dateFromIso) || !isIsoDate(input.dateToIso)) return leaveByEmployee;
  const statuses = [...input.statuses];
  const failure = statuses.length === 1 && statuses[0] === "approved" ? "Approved leave lookup failed" : "Leave lookup failed";

  const supabase = getSupabaseAdmin();
  const normalizedFilter = (input.employeeHrIds ?? [])
    .map((value) => normalizeAttendanceHrId(value))
    .filter((value): value is string => Boolean(value));

  // PostgREST folds every .in() value into the request URL; an unbatched array of a few hundred
  // ids can push the URL past undici's ~16KB header limit and throw "TypeError: fetch failed" /
  // HeadersOverflowError — callers pass company/site-wide rosters here, so batch when filtered.
  const rows: LeaveRequestRow[] = [];
  // Applied inside BOTH branches rather than to the rows afterwards: the day-part cut has to narrow
  // the query, not the result, or a caller asking for full days alone still pays for every half day
  // in the window and a batch could fill up on rows it then throws away.
  const dayParts = input.dayParts ? [...input.dayParts] : null;
  // Every read is paged to its last row (src/lib/supabase/paginated.ts): an unpaged read is cut at the
  // API's row ceiling wherever one is set, and a dropped leave row turns a day on leave into an absence
  // that is then deducted. By keyset, never by offset: a request decided between two pages leaves the
  // status filter and would shift every later row up by one.
  const readEveryRow = async (buildQuery: () => unknown): Promise<LeaveRequestRow[]> => {
    try {
      return await fetchAllRowsKeyset<LeaveRequestRow>(buildQuery, { cursorColumn: "id", cursorOf: (row) => row.id });
    } catch (error) {
      throw new Error(`${failure}: ${(error as { message?: string } | null)?.message ?? String(error)}`);
    }
  };
  if (normalizedFilter.length > 0) {
    for (let i = 0; i < normalizedFilter.length; i += 100) {
      const batch = normalizedFilter.slice(i, i + 100);
      rows.push(
        ...(await readEveryRow(() => {
          let query = supabase
            .from("v2_vacation_requests")
            .select("id,employee_hr_id,start_date,end_date")
            .in("status", statuses)
            .lte("start_date", input.dateToIso)
            .gte("end_date", input.dateFromIso)
            .in("employee_hr_id", batch);
          if (dayParts) query = query.in("day_part", dayParts);
          return query;
        })),
      );
    }
  } else {
    rows.push(
      ...(await readEveryRow(() => {
        let query = supabase
          .from("v2_vacation_requests")
          .select("id,employee_hr_id,start_date,end_date")
          .in("status", statuses)
          .lte("start_date", input.dateToIso)
          .gte("end_date", input.dateFromIso);
        if (dayParts) query = query.in("day_part", dayParts);
        return query;
      })),
    );
  }

  for (const row of rows) {
    const hrId = normalizeAttendanceHrId(row.employee_hr_id);
    if (!hrId || !isIsoDate(row.start_date) || !isIsoDate(row.end_date)) continue;
    const clampedFrom = row.start_date > input.dateFromIso ? row.start_date : input.dateFromIso;
    const clampedTo = row.end_date < input.dateToIso ? row.end_date : input.dateToIso;
    if (clampedFrom > clampedTo) continue;
    const existing = leaveByEmployee.get(hrId) ?? new Set<string>();
    for (const dateIso of listIsoDatesInRange(clampedFrom, clampedTo)) {
      existing.add(dateIso);
    }
    leaveByEmployee.set(hrId, existing);
  }

  return leaveByEmployee;
}
