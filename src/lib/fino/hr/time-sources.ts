/** Where the HR seats' answers about attendance, leave, the calendars, plans and the approvals desk come from: each page's own gate and its own loader. Server only. */
import { canAccess, canAccessAttendanceMonthlySummary, canAccessAttendanceSetup, canAccessFingerprintReport, canAccessSystemAdministratorWorkspace, canReadCompanyActivityReport, isHrAuthorityRole, type AccessContext, type PermissionAction, type PermissionResource } from "@/lib/auth/permissions";
import { canonicalHrIdKey, hrIdsMatch } from "@/lib/hr-id";

import { t } from "../answers.ts";
import { type MonthDays, myAttendanceAnswer, myExcusesAnswer, type OddDay, otherDeskAnswer, personAttendanceAnswer, personLeaveAnswer } from "../marketing/people-answers.ts";
import type { Drill } from "../marketing/press.ts";
import { activityText, personPlanAnswer, planText } from "../marketing/visits-answers.ts";
import { type Ask, cairoDay, inPortal, loadPeople, type People, type Source, unreadable } from "../people.ts";
import type { FinoText } from "../types.ts";
import { clockText, dayText, jobText, monthText, shiftDay } from "../words.ts";
import {
  type ActivityDay,
  activityAnswer,
  activityPersonAnswer,
  analyticsAnswer,
  askLeaveAnswer,
  attendanceDisputesAnswer,
  balancesAnswer,
  CALENDAR_SOURCE,
  type CalendarDay,
  calendarDisputesAnswer,
  calendarLinesAnswer,
  calendarMonthAnswer,
  calendarPeopleAnswer,
  companyEventsAnswer,
  complianceAnswer,
  dayRecordsAnswer,
  type DeviceLink,
  deviceLinksAnswer,
  exceptionsAnswer,
  feedAnswer,
  type FeedRow,
  flexAnswer,
  flexPersonAnswer,
  holdsAnswer,
  holidaysAnswer,
  hrCalendarAnswer,
  type HrDay,
  hrReportAnswer,
  hrReportsAnswer,
  type LeaveBalance,
  monthSummaryAnswer,
  myOwnAnswer,
  newHiresAnswer,
  oldCompanyPlanAnswer,
  oldCompanyPlansAnswer,
  type OldPlanRow,
  onPage,
  planningAnswer,
  policiesAnswer,
  punchedAnswer,
  type PunchRow,
  remindersAnswer,
  type ReportLine,
  reviewWeekAnswer,
  reviewWeeksAnswer,
  waitingLeaveAnswer,
  weeklyOffAnswer,
} from "./time-answers.ts";
import type { TimeQuestionId } from "./time-questions.ts";

const gate = (resource: PermissionResource, action: PermissionAction = "read") => (access: AccessContext) => canAccess(access, resource, action);
const isOwner = (access: AccessContext) => access.role === "Super Admin";
const ownerOnly = async (access: AccessContext) => isOwner(access);
const onAdminSide = async (access: AccessContext) => !inPortal(access) && Boolean(access.hrId?.trim());
const both = (...gates: Array<(access: AccessContext) => boolean | Promise<boolean>>) => async (access: AccessContext) => {
  for (const each of gates) if (!(await each(access))) return false;
  return true;
};

const key = (hrId: string | null | undefined) => canonicalHrIdKey(hrId) || "";
const month = (ask: Ask) => ask.today.slice(0, 7);
const text = (value: string | null | undefined) => value?.trim() || null;
/** A name typed in another module's own record, when the directory does not know the id. */
const named = (people: People, hrId: string | null | undefined, name?: string | null): FinoText => people.who(hrId, { name }).name;
/** Four people at a time: a report that is read person by person never takes the whole database. */
async function inFours<Row, Out>(rows: Row[], read: (row: Row) => Promise<Out>): Promise<Out[]> {
  const out: Out[] = [];
  for (let at = 0; at < rows.length; at += 4) out.push(...(await Promise.all(rows.slice(at, at + 4).map(read))));
  return out;
}

/** Everybody who works here on this day, notice periods included. */
async function workingHere(ask: Ask): Promise<Set<string>> {
  const { getEmployeeDirectoryRows, isActiveDirectoryEmployee, isWithinNoticePeriod } = await import("@/lib/employees/employee-directory");
  const rows = await getEmployeeDirectoryRows({ includeInactive: true });
  return new Set(rows.filter((row) => isActiveDirectoryEmployee(row) || isWithinNoticePeriod(row, ask.today)).map((row) => key(row.hrId)));
}

// ── the fingerprint ─────────────────────────────────────────────────────────────────────────────

const punched: Source = {
  answer: async (ask) => {
    const [{ getFingerprintAttendanceReport }, people] = await Promise.all([import("@/lib/attendance/fingerprint-report"), loadPeople(ask.access)]);
    const report = await getFingerprintAttendanceReport({ dateFrom: shiftDay(ask.today, -7), dateTo: ask.today });
    if (report.truncated) throw new Error("The fingerprint report was cut short.");
    const rows = report.rows.map((row): PunchRow => ({
      code: key(row.employeeHrId),
      day: row.dateIso,
      early: Number(row.earlyLeaveMinutes) || 0,
      first: row.actualFirstPunch,
      last: row.actualLastPunch,
      late: Number(row.lateMinutes) || 0,
      status: row.status,
      who: people.who(row.employeeHrId, { name: row.employeeName }),
    }));
    const last = rows.filter((row) => row.day < ask.today).map((row) => row.day).sort().at(-1);
    return punchedAnswer({ finished: rows.filter((row) => row.day === last), href: ask.page("yfin"), now: rows.filter((row) => row.day === ask.today), today: ask.today });
  },
  may: canAccessFingerprintReport,
};

/** One person's finished days of this month, from the same report. Today is still running, so it is judged tomorrow. */
async function monthDays(ask: Ask, hrId: string): Promise<MonthDays> {
  const [{ getEmployeeAttendanceData }, { isLateOrEarlyDay }] = await Promise.all([import("@/lib/attendance/employee-attendance"), import("@/lib/attendance/attendance-day-display")]);
  if (!hrId.trim()) throw new Error("Attendance is read for one person.");
  const data = await getEmployeeAttendanceData(hrId, `${month(ask)}-01`, ask.today, { includeNoRecordDays: true });
  const rows = data.rows.filter((row) => row.rawDate < ask.today);
  const days = rows.flatMap((row): OddDay[] => {
    const kind = row.status === "Single punch" ? "single" : isLateOrEarlyDay(row) ? "late" : row.status === "Short day" ? "short" : null;
    return kind ? [{ day: row.rawDate, early: Number(row.earlyLeaveMinutes) || 0, excused: Boolean(row.approvedExcuse), firstPunch: row.firstPunch, kind, lastPunch: row.lastPunch, late: Number(row.lateMinutes) || 0, worked: row.timeLong }] : [];
  });
  const none = (data.noRecordDates ?? []).filter((day) => day < ask.today).map((day): OddDay => ({ day, early: 0, excused: false, firstPunch: "", kind: "none", lastPunch: "", late: 0, worked: "" }));
  return { days: [...days, ...none].sort((a, b) => b.day.localeCompare(a.day)), recorded: rows.length };
}

const punchedPerson: Drill = async (ask, code) => {
  const people = await loadPeople(ask.access);
  const who = people.who(code);
  if (who.name.en === "—") return null;
  const href = ask.page("yfin");
  return onPage(personAttendanceAnswer({ ...(await monthDays(ask, code)), href, month: month(ask), today: ask.today, who }), "Fingerprint Report", href, ["yfin", "yana", "ysum"]);
};

const FLEX_SKIP = new Set(["future", "not_flex_eligible", "weekly_off"]);

const flex: Source = {
  answer: async (ask) => {
    const [{ getEmployeeDayByDayReport, listFlexEligibleEmployees }, here, people] = await Promise.all([import("@/lib/attendance/employee-day-report"), workingHere(ask), loadPeople(ask.access)]);
    const [start, end] = [shiftDay(ask.today, -7), shiftDay(ask.today, -1)];
    const all = await listFlexEligibleEmployees({ dateFromIso: start, dateToIso: end });
    // Somebody who left stays on the page while an old day of theirs is open; their empty days say nothing.
    const list = all.filter((row) => here.has(key(row.hrId)));
    const read = await inFours(list, async (row) => {
      const { days } = await getEmployeeDayByDayReport({ dateFromIso: start, dateToIso: end, employeeHrId: row.hrId });
      const of = (outcomes: readonly string[]) => days.filter((day) => outcomes.includes(day.outcome)).length;
      return { code: key(row.hrId), late: of(["late"]), none: of(["office_no_show_flag"]), short: of(["short_hours"]), single: of(["missing_punch", "field_punch_anomaly_flag"]), who: people.who(row.hrId, { job: row.jobTitle, name: row.employeeName }) };
    });
    return flexAnswer({ end, gone: all.length - list.length, href: ask.page("ydbd"), people: read, start, today: ask.today });
  },
  may: both(gate("attendance"), isOwner),
};

const flexPerson: Drill = async (ask, code) => {
  const [{ getEmployeeDayByDayReport, listFlexEligibleEmployees }, people] = await Promise.all([import("@/lib/attendance/employee-day-report"), loadPeople(ask.access)]);
  const range = { dateFromIso: `${month(ask)}-01`, dateToIso: ask.today };
  const row = (await listFlexEligibleEmployees(range)).find((entry) => hrIdsMatch(entry.hrId, code));
  if (!row) return null;
  const report = await getEmployeeDayByDayReport({ ...range, employeeHrId: row.hrId });
  return flexPersonAnswer({
    days: report.days
      .filter((day) => !FLEX_SKIP.has(day.outcome) && day.dateIso < ask.today)
      .map((day) => ({ day: day.dateIso, first: day.firstPunchMinutes, last: day.lastPunchMinutes, late: day.lateMinutes, outcome: day.outcome, short: day.shortMinutes }))
      .sort((a, b) => b.day.localeCompare(a.day)),
    holidaysRead: report.holidayCalendarReachable,
    href: ask.page("ydbd"),
    month: month(ask),
    today: ask.today,
    who: people.who(row.hrId, { job: row.jobTitle, name: row.employeeName }),
  });
};

const monthSummary: Source = {
  answer: async (ask) => {
    const [{ getMonthlyAttendanceSummary }, people] = await Promise.all([import("@/lib/attendance/monthly-summary"), loadPeople(ask.access)]);
    const summary = await getMonthlyAttendanceSummary({ month: month(ask) });
    return monthSummaryAnswer({
      holidaysRead: summary.holidayCalendarReachable && summary.holidaySourceConnected,
      href: ask.page("ysum"),
      missing: summary.missingDataDates,
      month: month(ask),
      people: summary.rows.map((row) => ({ code: key(row.employeeHrId), expected: row.expectedWorkingDays, late: row.lateCount, none: row.absentDays, present: row.presentDays, who: people.who(row.employeeHrId, { name: row.employeeName }) })),
      today: ask.today,
    });
  },
  may: both(gate("employees"), canAccessAttendanceMonthlySummary),
};

const analytics: Source = {
  answer: async (ask) => {
    const [{ getAttendanceAnalytics }, people] = await Promise.all([import("@/lib/attendance/analytics"), loadPeople(ask.access)]);
    const data = await getAttendanceAnalytics();
    if (data.dataUnavailable.length) throw new Error(`Attendance Analytics could not read: ${data.dataUnavailable.join(", ")}.`);
    return analyticsAnswer({
      absent: data.today.absentees.map((row) => ({ code: key(row.employeeHrId), department: row.department, who: people.who(row.employeeHrId, { name: row.employeeName }) })),
      expected: data.today.expectedCount,
      holiday: data.today.holidayName,
      href: ask.page("yana"),
      late: data.chronicLate.map((row) => ({ code: key(row.employeeHrId), days: row.lateDays, department: row.department, minutes: row.totalLateMinutes, present: row.presentDays, who: people.who(row.employeeHrId, { name: row.employeeName }) })),
      onLeave: data.today.onLeaveCount,
      present: data.today.punchedInCount,
      since: data.windowFrom,
      today: ask.today,
      workingDay: data.today.isWorkingDay,
    });
  },
  may: both(isOwner, gate("attendance")),
};

const exceptions: Source = {
  answer: async (ask) => {
    const [{ getAttendanceExceptions }, people] = await Promise.all([import("@/lib/attendance/exceptions"), loadPeople(ask.access)]);
    const rows = await getAttendanceExceptions({ status: "all" });
    return exceptionsAnswer({
      href: ask.page("yexc"),
      rows: rows.map((row) => ({ by: named(people, row.requestedBy, row.requestedByName), day: row.exceptionDate, state: row.status, who: people.who(row.employeeHrId, { name: row.employeeName }) })),
      today: ask.today,
    });
  },
  may: async (access) => canAccessSystemAdministratorWorkspace(access),
};

/** The weekly review and its disputes ask one gate. */
const reviewer = both(gate("attendance"), async (access) => (await import("@/lib/attendance/digest-service")).canReviewDisputes(access));

const review: Source = {
  answer: async (ask) => {
    const [{ listReviewWeeks, loadReviewWeek }, { pickDefaultReviewWeek }, people] = await Promise.all([import("@/lib/attendance/digest-service"), import("@/lib/attendance/digest-rules"), loadPeople(ask.access)]);
    const weeks = await listReviewWeeks();
    const opens = pickDefaultReviewWeek(weeks);
    const newest = opens ? await loadReviewWeek(opens) : null;
    return reviewWeeksAnswer({
      href: ask.page("yrev"),
      newest: (newest?.employees ?? []).map((row) => named(people, row.employeeHrId, row.employeeName)),
      today: ask.today,
      weeks: weeks.map((week) => ({ code: `${week.cycleKey}:${week.weekIndex}`, end: week.weekEnd, people: week.employeeCount, running: week.running, stage: week.stage, start: week.weekStart })),
    });
  },
  may: reviewer,
};

const reviewWeek: Drill = async (ask, code) => {
  const [{ listReviewWeeks, loadReviewWeek }, people] = await Promise.all([import("@/lib/attendance/digest-service"), loadPeople(ask.access)]);
  const found = (await listReviewWeeks()).find((row) => `${row.cycleKey}:${row.weekIndex}` === code);
  if (!found) return null;
  const week = await loadReviewWeek(found);
  const employees = week?.employees ?? [];
  return reviewWeekAnswer({
    days: employees.flatMap((row) => row.lines.map((line) => ({ action: line.action, day: line.workDate, late: line.lateMinutes, short: line.shortMinutes, status: line.status, ticked: line.deduct, who: people.who(row.employeeHrId, { name: row.employeeName }) }))),
    end: found.running ? found.throughIso : found.weekEnd,
    href: ask.page("yrev"),
    people: new Set(employees.filter((row) => row.lines.length).map((row) => key(row.employeeHrId))).size,
    start: found.weekStart,
    today: ask.today,
    waits: found.stage === "awaiting_release",
  });
};

const attendanceDisputes: Source = {
  answer: async (ask) => {
    const [{ listPendingDisputes }, people] = await Promise.all([import("@/lib/attendance/digest-service"), loadPeople(ask.access)]);
    const rows = await listPendingDisputes();
    return attendanceDisputesAnswer({ href: ask.page("ydis"), rows: rows.map((row) => ({ day: row.workDate, reason: row.reason, who: people.who(row.employeeHrId, { name: row.employeeName }) })), today: ask.today });
  },
  may: reviewer,
};

// ── HR's daily and weekly reports ───────────────────────────────────────────────────────────────

/** The queue reads this many reports, newest first; when none of them is decided, older ones can be open too. */
const REPORTS_READ = 40;

const hrReports: Source = {
  answer: async (ask) => {
    const { loadHrOpsReportsQueue } = await import("@/lib/hr-ops-reports/queue");
    const { reports } = await loadHrOpsReportsQueue();
    return hrReportsAnswer({ href: ask.page("yrep"), more: reports.length >= REPORTS_READ && reports.every((report) => report.status !== "decided"), reports: reports.map((report) => ({ code: report.id, end: report.periodEnd, kind: report.kind, status: report.status, toDecide: report.progress.toDecide, toReview: report.progress.toReview })), today: ask.today });
  },
  may: gate("hr_ops_reports"),
};

const hrReport: Drill = async (ask, code) => {
  if (!/^[0-9a-f-]{36}$/i.test(code)) return null;
  const [{ getReport, getReportLines }, { isCarried, isDecidable, lineFlags }, { parsePeriodKey, periodEnd }, people] = await Promise.all([import("@/lib/hr-ops-reports/store"), import("@/lib/hr-ops-reports/rules"), import("@/lib/hr-ops-reports/periods"), loadPeople(ask.access)]);
  const report = await getReport(code);
  if (!report) return null;
  const lines = await getReportLines(report.id);
  const state = (line: (typeof lines)[number]): ReportLine["state"] => line.decision ?? (isCarried(line) ? "elsewhere" : line.review_action ? "reviewed" : "waiting");
  return hrReportAnswer({
    href: ask.page("yrep"),
    lines: lines.filter((line) => isDecidable(line) || lineFlags(line).length > 0).map((line) => ({ day: line.work_date, flags: lineFlags(line), state: state(line), who: people.who(line.hr_id, { name: line.employee_name }) })),
    people: new Set(lines.map((line) => line.hr_key)).size,
    report: { end: periodEnd({ anchor: parsePeriodKey(report.period_key)?.anchor ?? report.period_key, fieldTo: report.field_to, officeTo: report.office_to }), kind: report.kind },
    today: ask.today,
  });
};

// ── the setup of attendance ─────────────────────────────────────────────────────────────────────

const deviceLinks: Source = {
  answer: async (ask) => {
    const [{ getAttendanceDeviceUserMappingDashboard }, here, people] = await Promise.all([import("@/lib/attendance/device-user-mapping"), workingHere(ask), loadPeople(ask.access)]);
    const board = await getAttendanceDeviceUserMappingDashboard();
    return deviceLinksAnswer({
      closed: board.summary.inactive,
      href: ask.page("ymap"),
      links: board.mappings.flatMap((row): DeviceLink[] =>
        row.status === "active" || row.status === "unmapped"
          ? [{ lastPunch: row.latestPunchAt ? cairoDay(row.latestPunchAt) : null, left: row.status === "active" && !here.has(key(row.employeeHrId)), number: row.deviceUserId, state: row.status === "active" ? "active" : "unlinked", who: row.status === "active" ? people.who(row.employeeHrId, { name: row.employeeName }) : null }]
          : [],
      ),
      notEmployees: board.summary.nonEmployee,
      today: ask.today,
    });
  },
  may: (access) => canAccessAttendanceSetup(access, "read"),
};

/** A stored clock, "09:00", as a minute of the day. */
const minuteOf = (clock: string): number | null => {
  const moment = Date.parse(`1970-01-01T${clock.length === 5 ? `${clock}:00` : clock}Z`);
  return Number.isNaN(moment) ? null : moment / 60_000;
};

const policies: Source = {
  answer: async (ask) => {
    const [{ getAttendancePolicyDashboard }, people] = await Promise.all([import("@/lib/attendance/policies"), loadPeople(ask.access)]);
    const { policies: all } = await getAttendancePolicyDashboard();
    const now = all.filter((policy) => policy.isActive && (!policy.effectiveFrom || policy.effectiveFrom <= ask.today) && (!policy.effectiveTo || policy.effectiveTo >= ask.today));
    const rank = { default: 0, employee_hr_id: 2, job_title: 1 };
    return policiesAnswer({
      href: ask.page("ypol"),
      policies: [...now]
        .sort((a, b) => rank[a.targetType] - rank[b.targetType])
        .map((policy) => {
          const job = policy.targetType === "job_title" ? jobText(policy.targetValue) : null;
          return {
            days: policy.workingWeekdays,
            end: minuteOf(policy.scheduledEnd),
            flex: policy.flexMinutes,
            grace: policy.graceMinutes,
            needed: policy.requiredMinutes,
            start: minuteOf(policy.scheduledStart),
            who: policy.targetType === "default" ? null : job ? { href: null, job, name: job } : people.who(policy.targetValue),
          };
        }),
    });
  },
  may: (access) => canAccessAttendanceSetup(access, "read"),
};

// ── the calendars ───────────────────────────────────────────────────────────────────────────────

const holidays: Source = {
  answer: async (ask) => {
    const [{ buildHolidayCalendarYearView }, { listHolidayOverridesForYear }] = await Promise.all([import("@/lib/attendance/holiday-overrides"), import("@/lib/vacation/holiday-override-store")]);
    const years = [Number(ask.today.slice(0, 4)), Number(ask.today.slice(0, 4)) + 1];
    // The page's view keeps going when HR's own dates cannot be read, so they are read here first: that failure is a failure.
    await Promise.all(years.map((year) => listHolidayOverridesForYear(year)));
    const views = await Promise.all(years.map((year) => buildHolidayCalendarYearView(year)));
    const rows = views.flatMap((view) => view.rows).filter((row) => row.observedEndDate >= ask.today);
    // The calendar writes a moved holiday twice, on its own day and as "Day off for …": one line is enough.
    const twin = (row: (typeof rows)[number]) => /^day off for/i.test(row.holidayName) && rows.some((other) => other !== row && !/^day off for/i.test(other.holidayName) && other.observedDate <= row.observedDate && other.observedEndDate >= row.observedDate);
    return holidaysAnswer({
      connected: views.every((view) => view.sourceConnected),
      href: ask.page("yhol"),
      rows: rows
        .filter((row) => !twin(row))
        .sort((a, b) => a.observedDate.localeCompare(b.observedDate))
        .map((row) => ({ confirmed: row.hasOverride, end: row.observedEndDate, name: row.holidayName, official: row.officialDate, start: row.observedDate })),
      today: ask.today,
    });
  },
  may: (access) => canAccessAttendanceSetup(access, "read"),
};

/** This page has another name on the Talent seat's own menu. */
const isTalent = (ask: Ask) => ask.access.role === "HR Resourcing";
/** How far ahead the two calendars are told. */
const AHEAD_DAYS = 30;
const monthNumber = (day: string) => Number(day.slice(0, 4)) * 12 + Number(day.slice(5, 7)) - 1;
const monthsBetween = (from: string, to: string): Array<{ month: number; year: number }> =>
  Array.from({ length: monthNumber(to) - monthNumber(from) + 1 }, (_, at) => monthNumber(from) + at).map((at) => ({ month: (at % 12) + 1, year: Math.floor(at / 12) }));

const hrCalendar: Source = {
  answer: async (ask) => {
    const [{ getHrCalendarData }, { buildHrCalendarEvents }, { readAegisHr }, people] = await Promise.all([import("@/lib/hr-calendar/service"), import("@/lib/hr-calendar/calendar-logic"), import("@/lib/aegis/hr"), loadPeople(ask.access)]);
    const until = shiftDay(ask.today, AHEAD_DAYS);
    const [employees, quality] = await Promise.all([getHrCalendarData(), readAegisHr()]);
    const events = monthsBetween(ask.today, until).flatMap(({ month: at, year }) => buildHrCalendarEvents(employees, at, year));
    const days: HrDay[] = [
      ...events.map((event) => ({ day: event.date.slice(0, 10), kind: event.eventType, who: people.who(event.employee.hrId, { name: event.employee.fullName }), years: event.tenureYears })),
      ...(quality.state === "ready" ? quality.days.map((day) => ({ day: day.from, kind: "quality" as const, what: day.what, who: null, years: 0 })) : []),
    ];
    return hrCalendarAnswer({
      days: days.filter((row) => row.day >= ask.today && row.day <= until).sort((a, b) => a.day.localeCompare(b.day)),
      href: ask.page("ycal"),
      page: isTalent(ask) ? "Company Calendar" : "HR Calendar",
      today: ask.today,
      unread: quality.state === "unavailable",
      until,
    });
  },
  may: gate("hr_calendar"),
};

const newHires: Source = {
  answer: async (ask) => {
    const [{ getHrCalendarData }, { buildHrCalendarEvents }, people] = await Promise.all([import("@/lib/hr-calendar/service"), import("@/lib/hr-calendar/calendar-logic"), loadPeople(ask.access)]);
    const month = ask.when ?? ask.today.slice(0, 7);
    const events = buildHrCalendarEvents(await getHrCalendarData(), Number(month.slice(5, 7)), Number(month.slice(0, 4))).filter((event) => event.eventType === "new_hire" && event.date.slice(0, 10) <= ask.today);
    return newHiresAnswer({
      href: ask.page("newh"),
      month,
      page: isTalent(ask) ? "Company Calendar" : "HR Calendar",
      people: events.map((event) => ({ day: event.date.slice(0, 10), line: event.employee.lineName ?? null, who: people.who(event.employee.hrId, { name: event.employee.fullName }) })),
      today: ask.today,
    });
  },
  may: gate("hr_calendar"),
};

const reminders: Source = {
  answer: async (ask) => {
    const [{ loadReminderBoard }, people] = await Promise.all([import("@/lib/hr-reminders/service"), loadPeople(ask.access)]);
    const board = await loadReminderBoard(ask.access);
    if (!board.schemaReady) throw new Error("The reminders could not be read.");
    return remindersAnswer({
      done: board.reminders.filter((row) => row.status !== "open").length,
      href: ask.page("yrem"),
      open: board.reminders
        .filter((row) => row.status === "open")
        .map((row) => {
          const at = row.startsAt ? minuteOf(row.startsAt) : null;
          return { day: row.remindOn, mine: hrIdsMatch(row.ownerHrId, ask.hrId), owner: named(people, row.ownerHrId, row.ownerName), time: at === null ? null : clockText(at), title: row.title };
        }),
      today: ask.today,
    });
  },
  may: gate("hr_reminders"),
};

const companyCalendar: Source = {
  answer: async (ask) => {
    const { getCompanyCalendarWorkspace } = await import("@/lib/calendar/service");
    const until = shiftDay(ask.today, 2 * AHEAD_DAYS);
    const boards = await Promise.all(monthsBetween(ask.today, until).map(({ month: at, year }) => getCompanyCalendarWorkspace(ask.access, year, at)));
    if (boards.some((board) => !board.schemaReady)) throw new Error("The company calendar could not be read.");
    // An event that crosses a month's end is on both months. Birthdays, leave and plans have answers of their own.
    const items = new Map(boards.flatMap((board) => board.items).filter((item) => (item.source === "event" || item.source === "holiday") && item.endDate >= ask.today && item.startDate <= until).map((item) => [`${item.id}${item.startDate}`, item]));
    return companyEventsAnswer({
      events: [...items.values()].sort((a, b) => a.startDate.localeCompare(b.startDate)).map((item) => ({ end: item.endDate, holiday: item.source === "holiday", line: item.scope === "company" ? null : item.lineName, place: item.location, start: item.startDate, title: item.title })),
      href: ask.page("yeve"),
      page: isTalent(ask) ? "Events Calendar" : "Company Calendar",
      today: ask.today,
      until,
    });
  },
  may: async (access) => !inPortal(access) && (access.role === "Finance Manager" || access.role === "HR Resourcing" || access.role === "HR Administration" || canAccessSystemAdministratorWorkspace(access)),
};

const NO_LINE = "No line";
async function calendarPool(ask: Ask) {
  const [{ getEmployeeDirectoryRows }, { privateCalendarPickerPool }, people] = await Promise.all([import("@/lib/employees/employee-directory"), import("@/lib/private-calendar/roster"), loadPeople(ask.access)]);
  const rows = privateCalendarPickerPool(await getEmployeeDirectoryRows({ includeInactive: true }), "working");
  return { people, rows };
}
const calendarGate = async (access: AccessContext) => (await import("@/lib/private-calendar/service")).canUsePrivateCalendarAdminSurface(access);

const privateCalendars: Source = {
  answer: async (ask) => {
    const { people, rows } = await calendarPool(ask);
    return calendarLinesAnswer({
      href: ask.page("ypri"),
      lines: [...Map.groupBy(rows, (row) => row.lineName?.trim() || NO_LINE)].sort((a, b) => b[1].length - a[1].length).map(([line, of]) => ({ code: `l:${line}`, line, names: of.map((row) => people.who(row.hrId).name) })),
    });
  },
  may: calendarGate,
};

const privateCalendarOf: Drill = async (ask, code) => {
  const { people, rows } = await calendarPool(ask);
  const [level, wanted] = [code.slice(0, 2), code.slice(2)];
  if (level === "l:") {
    const theirs = rows.filter((row) => (row.lineName?.trim() || NO_LINE) === wanted);
    return theirs.length ? calendarPeopleAnswer({ href: ask.page("ypri"), line: wanted, people: theirs.map((row) => ({ area: row.areaName, code: `p:${key(row.hrId)}`, who: people.who(row.hrId) })) }) : null;
  }
  const one = level === "p:" ? rows.find((row) => hrIdsMatch(row.hrId, wanted)) : null;
  if (!one) return null;
  const { getPrivateCalendarWorkspace } = await import("@/lib/private-calendar/service");
  const board = await getPrivateCalendarWorkspace({ access: ask.access, employeeHrId: one.hrId, month: Number(ask.today.slice(5, 7)), viewMode: "employee", year: Number(ask.today.slice(0, 4)) });
  if (!board.schemaReady) throw new Error("The private calendar could not be read.");
  const first = `${month(ask)}-01`;
  const days: CalendarDay[] = [];
  for (let day = first; day <= ask.today; day = shiftDay(day, 1)) {
    const items = board.items.filter((item) => item.source !== "plan" && item.startDate <= day && item.endDate >= day);
    const marks = board.exceptions.filter((row) => row.date === day).map((row) => row.title);
    const kinds = Map.groupBy(items, (item) => item.source);
    if (!items.length && !marks.length) continue;
    days.push({
      day,
      marks,
      recorded: [...kinds].map(([kind, of]) => {
        const visits = of.reduce((sum, item) => ({ am: sum.am + (item.visitCounts?.am ?? 0), pharmacies: sum.pharmacies + (item.visitCounts?.pharmacies ?? 0), pm: sum.pm + (item.visitCounts?.pm ?? 0) }), { am: 0, pharmacies: 0, pm: 0 });
        return kind === "field_visit" ? { kind, visits } : { kind };
      }),
    });
  }
  return calendarMonthAnswer({
    days,
    href: ask.page("ypri"),
    month: month(ask),
    today: ask.today,
    unread: Object.entries(board.sourceReadiness).flatMap(([source, ready]) => (ready || !CALENDAR_SOURCE[source] ? [] : [CALENDAR_SOURCE[source]])),
    who: people.who(one.hrId),
  });
};

async function readPlanning(ask: Ask) {
  const [{ getSharedPlanningCalendarWorkspace }, { fieldWeekStart }, people] = await Promise.all([import("@/lib/weekly-planning/calendar-service"), import("@/lib/phoenix-crm/calendar"), loadPeople(ask.access)]);
  const start = fieldWeekStart(ask.today);
  const end = shiftDay(start, 13);
  const boards = await Promise.all(monthsBetween(start, end).map(({ month: at, year }) => getSharedPlanningCalendarWorkspace(ask.access, year, at)));
  if (boards.some((board) => !board.schemaReady)) throw new Error("The Planning Calendar could not be read.");
  // A week that crosses a month's end is read twice.
  const items = [...new Map(boards.flatMap((board) => board.items).flatMap((item) => (item.source === "plan" && item.startDate >= start && item.startDate <= end ? [[item.id, item] as const] : []))).values()];
  const clashes = [...new Map(boards.flatMap((board) => board.conflicts).filter((row) => row.date >= ask.today && row.date <= end).map((row) => [row.id, row])).values()].sort((a, b) => a.date.localeCompare(b.date));
  return { clashes, end, items, more: boards.some((board) => board.hasMoreHeaders || board.hasMoreItems), people, start };
}

const planning: Source = {
  answer: async (ask) => {
    const { clashes, end, items, more, people, start } = await readPlanning(ask);
    const next = shiftDay(start, 7);
    return planningAnswer({
      clashes: clashes.map((row) => ({ day: row.date, managers: row.employeeHrIds.map((hrId, at) => named(people, hrId, row.employeeNames[at])), rep: named(people, row.medicalRepHrId, row.medicalRepName) })),
      end,
      href: ask.page("yplc"),
      more,
      planners: [...Map.groupBy(items, (item) => key(item.employeeHrId))].map(([code, plans]) => {
        const days = (from: string, to: string) => new Set(plans.filter((item) => item.startDate >= from && item.startDate < to).map((item) => item.startDate)).size;
        return { code, next: days(next, shiftDay(next, 7)), now: days(start, next), who: people.who(code, { name: plans[0].employeeDisplayName }) };
      }),
      today: ask.today,
    });
  },
  may: async (access) => isOwner(access) || canAccess(access, "weekly_plans"),
};

const planningPerson: Drill = async (ask, code) => {
  const { items, people } = await readPlanning(ask);
  const plans = items.filter((item) => hrIdsMatch(item.employeeHrId, code));
  if (!plans.length) return null;
  return personPlanAnswer({
    halves: plans.map((item) => ({ day: item.startDate, half: item.time, place: item.area ?? item.region, what: planText(item.activityTitle) })),
    href: ask.page("yplc"),
    name: named(people, code, plans[0].employeeDisplayName),
    next: ["yplc", "ypri"],
    page: "Planning Calendar",
    today: ask.today,
    weeks: [],
  });
};

// ── leave ───────────────────────────────────────────────────────────────────────────────────────

const HR_TEAM = t("HR", "الـ HR");

async function myLeave(ask: Ask) {
  const [{ getVacationRequestPageData }, { availableBalanceAfterPending }] = await Promise.all([import("@/lib/vacation/service"), import("@/lib/vacation/calculations")]);
  const page = await getVacationRequestPageData(ask.access);
  if (page.balanceError) throw new Error(page.balanceError);
  const of = (kind: "annual" | "emergency" | "sick"): LeaveBalance | null => {
    const balance = page.balances[kind];
    if (!balance) return null;
    const waiting = page.pendingPaidDaysByType[kind] ?? 0;
    return { first: balance.unpaidReason === "first_six_months", kind, left: availableBalanceAfterPending(balance.balanceBeforeDays, waiting), taken: balance.usedPaidDays, unread: page.pendingPaidDaysUnread.includes(kind), waiting, yearly: balance.entitlementDays };
  };
  return { of, page };
}

const askLeave: Source = {
  answer: async (ask) => {
    const [{ of, page }, people] = await Promise.all([myLeave(ask), loadPeople(ask.access)]);
    const [annual, emergency, sick] = [of("annual"), of("emergency"), of("sick")];
    // The page shows an annual and an emergency card over one balance.
    const same = annual && emergency && annual.left === emergency.left && annual.taken === emergency.taken && annual.yearly === emergency.yearly;
    const chain = page.hrOnlyApproval ? [] : [page.manager, page.managerOfManager, page.thirdManager].flatMap((row) => (row ? [named(people, row.hrId, row.fullName)] : []));
    return askLeaveAnswer({
      approvers: [...chain, HR_TEAM],
      balances: [same ? { ...annual, kind: "both" } : annual, same ? null : emergency, sick].flatMap((row) => (row ? [row] : [])),
      href: ask.page("yask"),
    });
  },
  may: gate("leave", "create"),
};

const leaveReport = async (ask: Ask) => {
  const report = await (await import("@/lib/vacation/service")).getVacationReportData(ask.access, { status: "all" });
  if (!report.employeeEligibility.length) throw new Error("The vacation report is empty.");
  return report;
};
type LeaveRequest = Awaited<ReturnType<typeof leaveReport>>["rows"][number];

function waitsFor(people: People, row: LeaveRequest): FinoText {
  if (row.status === "pending_hr") return HR_TEAM;
  if (row.status === "needs_assignment") return t("Nobody: HR has to name an approver", "محدش: الـ HR لازم يحدد مين يوافق");
  if (row.genericActiveStep === "management_approval_2" && row.managerOfManagerName) return named(people, row.managerOfManagerHrId, row.managerOfManagerName);
  if (row.genericActiveStep === "management_approval_3") return t("The third manager", "المدير التالت");
  return row.managerHrId || row.managerName ? named(people, row.managerHrId, row.managerName) : t("The manager", "المدير");
}

const waitingLeave: Source = {
  answer: async (ask) => {
    const [report, people] = await Promise.all([leaveReport(ask), loadPeople(ask.access)]);
    return waitingLeaveAnswer({
      href: ask.page("yvac"),
      returned: report.rows.filter((row) => row.status === "returned").map((row) => named(people, row.employeeHrId, row.employeeName)).filter((name, at, all) => all.findIndex((other) => other.en === name.en) === at),
      rows: report.rows
        .filter((row) => row.status === "pending_manager" || row.status === "pending_hr" || row.status === "needs_assignment")
        .map((row) => ({ days: row.durationDays, end: row.endDate, late: row.slaStatus.isOverdue, sent: cairoDay(row.createdAt), start: row.startDate, waitsFor: waitsFor(people, row), who: people.who(row.employeeHrId, { name: row.employeeName }) })),
      today: ask.today,
    });
  },
  may: gate("leave"),
};

const balances: Source = {
  answer: async (ask) => {
    const [report, people] = await Promise.all([leaveReport(ask), loadPeople(ask.access)]);
    return balancesAnswer({
      href: ask.page("ybal"),
      people: report.employeeEligibility.map((row) => ({ code: key(row.hrId), days: row.annualBalanceDays, first: !row.eligibleForAnnualPaidLeave, line: row.lineName, taken: row.annualUsedDays, who: people.who(row.hrId, { name: row.displayName }) })),
    });
  },
  may: gate("leave"),
};

const LEAVE_STATES = { approved: "approved", cancelled: "cancelled", needs_assignment: "waiting", pending_hr: "waiting", pending_manager: "waiting", rejected: "rejected", returned: "returned" } as const;

const personLeave: Drill = async (ask, code) => {
  const [report, people] = await Promise.all([leaveReport(ask), loadPeople(ask.access)]);
  const row = report.employeeEligibility.find((entry) => hrIdsMatch(entry.hrId, code));
  if (!row) return null;
  const href = ask.page("ybal");
  const leave = report.rows.filter((entry) => hrIdsMatch(entry.employeeHrId, code)).sort((a, b) => b.startDate.localeCompare(a.startDate));
  return onPage(personLeaveAnswer({ href, leave: leave.map((entry) => ({ days: entry.durationDays, end: entry.endDate, start: entry.startDate, state: LEAVE_STATES[entry.status] })), left: row.annualBalanceDays, today: ask.today, who: people.who(row.hrId, { name: row.displayName }) }), "Vacation Report", href, ["ybal", "yvac", "off"]);
};

const weeklyOff: Source = {
  answer: async (ask) => {
    const { getVacationControlData } = await import("@/lib/vacation/service");
    const { policies: jobs } = await getVacationControlData(ask.access);
    return weeklyOffAnswer({ href: ask.page("yoff"), jobs: jobs.map((row) => ({ friday: row.friday, job: jobText(row.jobTitle), saturday: row.saturday, thursday: row.thursday })) });
  },
  may: async (access) => isHrAuthorityRole(access.role) && canAccess(access, "leave", "update"),
};

// ── the company's days, and the old plans ───────────────────────────────────────────────────────

async function readActivity(ask: Ask, start: string, end: string, hrId?: string) {
  const [{ getCompanyActivityReport }, { filterCompanyActivityEmployees, NO_COMPANY_ACTIVITY_REPORT_FILTERS }, { getEmployeeDirectoryRows }, people] = await Promise.all([import("@/lib/company-activity-report/service"), import("@/lib/company-activity-report/filters"), import("@/lib/employees/employee-directory"), loadPeople(ask.access)]);
  const everyone = filterCompanyActivityEmployees(await getEmployeeDirectoryRows({ includeInactive: true }), NO_COMPANY_ACTIVITY_REPORT_FILTERS, start, end);
  const employees = hrId ? everyone.filter((row) => hrIdsMatch(row.hrId, hrId)) : everyone;
  return employees.length ? { people, report: await getCompanyActivityReport({ employees, endDate: end, startDate: start }) } : null;
}

const activity: Source = {
  answer: async (ask) => {
    const [start, end] = [shiftDay(ask.today, -7), shiftDay(ask.today, -1)];
    const read = await readActivity(ask, start, end);
    if (!read) throw new Error("The activity report has nobody on it.");
    const { people, report } = read;
    const empty = Map.groupBy(report.days.filter((day) => day.outcome === "no_entry"), (day) => key(day.employeeHrId));
    return activityAnswer({
      end,
      holidaysRead: report.holidayCalendarReachable,
      href: ask.page("yact"),
      interviewsRead: report.interviewSourcesReachable,
      people: report.summaries
        .filter((row) => row.noEntryDays > 0)
        .map((row) => ({ code: key(row.employeeHrId), empty: (empty.get(key(row.employeeHrId)) ?? []).map((day) => day.dateIso), line: row.lineName, who: people.who(row.employeeHrId, { name: row.employeeName }), working: row.workingDays })),
      start,
      today: ask.today,
      total: report.summaries.length,
      unmapped: report.unmappedCrmVisitCount,
      unseen: report.summaries.filter((row) => row.noSignalDays > 0).map((row) => named(people, row.employeeHrId, row.employeeName)),
    });
  },
  may: async (access) => canReadCompanyActivityReport(access),
};

const ACTIVITY_SKIP = new Set(["after_exit", "before_hire", "future", "weekly_off"]);

const activityPerson: Drill = async (ask, code) => {
  // The first of a month has no finished day yet, so the month before it is told.
  const end = shiftDay(ask.today, -1);
  const read = await readActivity(ask, `${end.slice(0, 7)}-01`, end, code);
  if (!read) return null;
  const { people, report } = read;
  return activityPersonAnswer({
    days: report.days
      .filter((day) => !ACTIVITY_SKIP.has(day.outcome))
      .map((day): ActivityDay => ({ conflict: day.conflict, day: day.dateIso, first: day.firstPunchMinutes, last: day.lastPunchMinutes, outcome: day.outcome }))
      .sort((a, b) => b.day.localeCompare(a.day)),
    href: ask.page("yact"),
    month: end.slice(0, 7),
    today: ask.today,
    who: people.who(code, { name: report.summaries[0]?.employeeName }),
  });
};

const HEAD_OFFICE = "Head Office";

const compliance: Source = {
  answer: async (ask) => {
    const [{ getFieldWorkforceComplianceLiveView }, people] = await Promise.all([import("@/lib/field-workforce-compliance/live-snapshots"), loadPeople(ask.access)]);
    const { preview } = await getFieldWorkforceComplianceLiveView({ monthKey: month(ask) });
    if (preview.errors.length) throw new Error(preview.errors[0].message);
    const field = preview.employees.filter((row) => row.lineName !== HEAD_OFFICE);
    const linked = field.filter((row) => row.crmIdentity?.confidence !== "unresolved");
    const rows = linked.map((row) => ({ code: key(row.hrId), days: row.timeline.filter((day) => day.countedAsNoActivityCandidate && day.attendanceCrossCheck !== "punch_no_visits").map((day) => day.dateIso), line: row.lineName, who: people.who(row.hrId, { name: row.employeeName }), worked: row.workedDays }));
    return complianceAnswer({
      holidaysRead: preview.metadata.holidayCalendarReachable !== false,
      href: ask.page("ycmp"),
      month: month(ask),
      office: preview.employees.length - field.length,
      people: rows.filter((row) => row.days.length > 0),
      today: ask.today,
      total: field.length,
      unlinked: field.filter((row) => row.crmIdentity?.confidence === "unresolved").map((row) => named(people, row.hrId, row.employeeName)),
    });
  },
  may: gate("hr_calendar"),
};

async function readCompanyPlans(ask: Ask) {
  const [{ getEmployeePlansWorkspace }, people] = await Promise.all([import("@/lib/weekly-planning/service"), loadPeople(ask.access)]);
  const board = await getEmployeePlansWorkspace(ask.access);
  if (!board.schemaReady) throw new Error("The old plans could not be read.");
  const head = (plan: (typeof board.plans)[number]): OldPlanRow => ({ code: plan.id, days: new Set(plan.items.map((item) => item.activityDate)).size, end: plan.periodEndDate, kind: plan.planKind, start: plan.periodStartDate, status: String(plan.status), who: people.who(plan.employeeHrId, { name: plan.employeeName }) });
  return { board, head, people };
}

const oldPlans: Source = {
  answer: async (ask) => {
    const { board, head } = await readCompanyPlans(ask);
    return oldCompanyPlansAnswer({ href: ask.page("yold"), more: board.hasMorePlans, plans: board.plans.map(head), today: ask.today });
  },
  may: async (access) => isOwner(access) || canAccess(access, "weekly_plans"),
};

const oldPlan: Drill = async (ask, code) => {
  const { board, head, people } = await readCompanyPlans(ask);
  const plan = board.plans.find((row) => row.id === code);
  if (!plan) return null;
  return oldCompanyPlanAnswer({
    href: ask.page("yold"),
    items: plan.items.map((item) => ({ area: text(item.area), day: item.activityDate, rep: item.doubleVisitMedicalRepHrId || item.doubleVisitMedicalRepName ? named(people, item.doubleVisitMedicalRepHrId, item.doubleVisitMedicalRepName) : null, what: activityText(item.activityTitle) })),
    plan: head(plan),
    today: ask.today,
  });
};

// ── the approvals desk ──────────────────────────────────────────────────────────────────────────

const excuses: Source = {
  answer: async (ask) => {
    const [{ getCompanyExcuseRequestsExcludingFieldForce, getExcuseApprovalsForResponder }, people] = await Promise.all([import("@/lib/approvals-hub/service"), loadPeople(ask.access)]);
    const [{ awaiting }, company] = await Promise.all([getExcuseApprovalsForResponder(ask.access), getCompanyExcuseRequestsExcludingFieldForce(ask.access)]);
    // The company list answers an unread table with nothing in it, and it has never been empty.
    if (!company.length) throw new Error("The company's excuses could not be read.");
    const mine = new Set(awaiting.map((row) => row.id));
    const part = (morning: boolean): FinoText => (morning ? t("morning", "الصبح") : t("afternoon", "بعد الضهر"));
    const what = (day: string, morning: boolean): FinoText => t(`${dayText(day, ask.today).en}, ${part(morning).en}`, `${dayText(day, ask.today).ar}، ${part(morning).ar}`);
    const rows: FeedRow[] = [
      ...awaiting.map((row): FeedRow => ({ mine: true, sent: cairoDay(row.createdAt), tone: "pending", what: what(row.excuseDate, row.excuseType === "morning"), who: people.who(row.employeeHrId, { name: row.employeeName }) })),
      ...company.filter((row) => !mine.has(row.id)).map((row): FeedRow => ({ mine: false, sent: row.submittedAt ? cairoDay(row.submittedAt) : null, tone: row.statusTone, what: what(row.requestDate, row.typeLabel === "Morning"), who: people.who(row.employeeHrId, { name: row.employeeName }) })),
    ];
    return feedAnswer({ href: ask.page("yexs"), kind: "excuse", rows, today: ask.today });
  },
  may: both(onAdminSide, gate("leave")),
};

const plans: Source = {
  answer: async (ask) => {
    const [{ getCompanyDistrictManagerPlanRequests, getCompanyPlanRequests, getPlanApprovalsForResponder }, people] = await Promise.all([import("@/lib/approvals-hub/service"), loadPeople(ask.access)]);
    const [desk, managers, districts] = await Promise.all([getPlanApprovalsForResponder(ask.access), getCompanyPlanRequests(ask.access), getCompanyDistrictManagerPlanRequests(ask.access)]);
    if (desk.unavailable.length) throw new Error(`The plans waiting could not be read: ${desk.unavailable.join(", ")}.`);
    const company = [...new Map([...managers, ...districts].map((row) => [row.id, row])).values()];
    // The company list answers an unread table with nothing in it: the managers' Phoenix CRM weeks are always there.
    if (!company.some((row) => /phoenix crm/i.test(row.typeLabel))) throw new Error("The managers' weeks could not be read.");
    const mine = new Set(desk.awaiting.map((row) => row.id));
    const week = (day: string, monthly: boolean): FinoText => (monthly ? monthText(day.slice(0, 7), ask.today) : t(`Week of ${dayText(day, ask.today).en}`, `أسبوع ${dayText(day, ask.today).ar}`));
    const second = t("Waits for the second approval", "مستنية الموافقة التانية");
    const rows: FeedRow[] = [
      ...desk.awaiting.filter((row) => !company.some((other) => other.id === row.id)).map((row): FeedRow => ({ mine: true, sent: row.submittedAt ? cairoDay(row.submittedAt) : null, tone: "pending", what: row.planKind === "monthly" ? t("Monthly plan", "خطة شهرية") : t("Weekly plan", "خطة أسبوعية"), who: people.who(row.employeeHrId, { name: row.employeeName }) })),
      ...company.map((row): FeedRow => ({ mine: mine.has(row.id), sent: row.submittedAt ? cairoDay(row.submittedAt) : null, tone: row.statusTone, waitsFor: row.status === "first_approved" ? second : undefined, what: week(row.requestDate, row.typeLabel === "Monthly"), who: people.who(row.employeeHrId, { name: row.employeeName }) })),
    ];
    return feedAnswer({ href: ask.page("ypla"), kind: "plan", rows, today: ask.today });
  },
  may: both(onAdminSide, gate("weekly_plans")),
};

const holds: Source = {
  answer: async (ask) => {
    const [{ listRequestHolds }, people] = await Promise.all([import("@/lib/approvals/fake-location-holds"), loadPeople(ask.access)]);
    const rows = await listRequestHolds(ask.access);
    return holdsAnswer({ href: ask.page("yhld"), rows: rows.map((row) => ({ asked: people.named(row.requester)?.en ?? row.requester, customer: row.customer, kind: row.kind, since: row.since })) });
  },
  may: ownerOnly,
};

const others: Source = {
  answer: async (ask) => {
    const [{ belongsInOtherApprovalsInbox, getAwaitingMyActionItemsWithHealth }, { getDecisionsMadeForMe }, people] = await Promise.all([import("@/lib/action-center/service"), import("@/lib/action-center/decided-for-me"), loadPeople(ask.access)]);
    const [waiting, decided] = await Promise.all([getAwaitingMyActionItemsWithHealth(ask.access, "admin"), getDecisionsMadeForMe(ask.access)]);
    if (waiting.unavailable.length) throw new Error(`Some requests could not be read: ${waiting.unavailable.map((row) => row.source).join(", ")}.`);
    const once = new Map(decided.map((row) => [`${row.id}${row.decidedAt}`, row]));
    const href = ask.page("yoth");
    return onPage(
      otherDeskAnswer({
        // One request can reach the list twice, by the person's manager and by the line.
        decided: [...once.values()].map((row) => ({ at: cairoDay(row.decidedAt), by: named(people, row.decidedByHrId, row.decidedByName), how: row.decision, module: row.module, who: people.who(row.employeeHrId, { name: row.employeeName }) })),
        href,
        marketingWaits: false,
        today: ask.today,
        waiting: waiting.items.filter(belongsInOtherApprovalsInbox).map((item) => ({ module: item.module, sent: cairoDay(item.submittedAt), who: people.who(item.employeeHrId, { name: item.employeeName }) })),
      }),
      "Other Approvals",
      href,
      ["inb", "contract", "yexs"],
    );
  },
  may: both(onAdminSide, gate("leave")),
};

const calendarDisputes: Source = {
  answer: async (ask) => {
    const [{ listPendingPrivateCalendarDataDisputes }, people] = await Promise.all([import("@/lib/private-calendar/disputes"), loadPeople(ask.access)]);
    const rows = await listPendingPrivateCalendarDataDisputes(ask.access, { withExplanation: true });
    return calendarDisputesAnswer({
      href: ask.page("ycdi"),
      rows: rows.map((row) => ({
        confirmed: row.explanation?.confirmationStatus ?? null,
        confirmer: row.explanation?.confirmerHrId ? named(people, row.explanation.confirmerHrId, row.explanation.confirmerName) : null,
        day: row.disputeDate,
        reason: row.explanation?.reasonCode ?? null,
        sent: cairoDay(row.createdAt),
        who: people.who(row.employeeHrId, { name: row.employeeName }),
      })),
      today: ask.today,
    });
  },
  may: ownerOnly,
};

/** How far back the days recorded by hand are told, and how far ahead: a day can be written before it comes. */
const HAND_DAYS = { ahead: 30, back: 60 };

const dayRecords: Source = {
  answer: async (ask) => {
    const [{ listDayRecords }, people] = await Promise.all([import("@/lib/private-calendar/day-records-admin"), loadPeople(ask.access)]);
    const [start, end] = [shiftDay(ask.today, -HAND_DAYS.back), shiftDay(ask.today, HAND_DAYS.ahead)];
    const rows = await listDayRecords(ask.access, { end, start });
    return dayRecordsAnswer({ end, href: ask.page("yday"), rows: rows.map((row) => ({ day: row.date, kind: row.activityLabel, origin: row.origin, who: people.who(row.hrId, { name: row.name }) })), start, today: ask.today });
  },
  may: ownerOnly,
};

// ── their own days ──────────────────────────────────────────────────────────────────────────────

const workspaceGate = (resource: PermissionResource) => both(onAdminSide, async (access) => (await import("@/lib/workspace/admin-shell-employee-roles")).canAccessAdminShellEmployeeWorkspacePage(access.role), gate(resource));

const mine: Source = {
  answer: async (ask) => {
    const orNull = async <Out>(what: string, read: () => Promise<Out>): Promise<Out | null> =>
      read().catch((error) => {
        unreadable(what, error);
        return null;
      });
    const [leave, own, days] = await Promise.all([
      orNull("the person's own leave", async () => (await myLeave(ask)).of("annual")),
      orNull("the person's own excuses", async () => (await (await import("@/lib/excuses/service")).getExcuseWorkspace(ask.access)).monthly),
      orNull("the person's own punches", () => monthDays(ask, ask.hrId)),
    ]);
    if (!leave && !own && !days) throw new Error("Nothing of the workspace could be read.");
    const count = (kind: OddDay["kind"]) => days?.days.filter((day) => day.kind === kind).length ?? 0;
    return myOwnAnswer({
      days: days && { late: count("late"), none: count("none"), recorded: days.recorded, single: count("single") },
      excuses: own && { allowance: own.allowance, left: own.remaining, waiting: own.pending },
      href: ask.page("yme"),
      leave: leave && !leave.unread ? leave : null,
      month: month(ask),
      today: ask.today,
    });
  },
  may: workspaceGate("employee_profile"),
};

const myExcuses: Source = {
  answer: async (ask) => {
    const [{ getExcuseWorkspace }, people] = await Promise.all([import("@/lib/excuses/service"), loadPeople(ask.access)]);
    const { monthly, requests } = await getExcuseWorkspace(ask.access);
    const href = ask.page("ymyx");
    return onPage(
      myExcusesAnswer({
        allowance: monthly.allowance,
        href,
        left: monthly.remaining,
        month: monthly.yearMonth,
        rows: [...requests].sort((a, b) => b.excuseDate.localeCompare(a.excuseDate)).map((row) => ({ day: row.excuseDate, manager: row.managerHrId || row.managerName ? named(people, row.managerHrId, row.managerName) : null, part: row.excuseType, state: row.status })),
        today: ask.today,
        used: monthly.used,
      }),
      "Submit Excuse",
      href,
      ["yme", "left", "reqw"],
    );
  },
  may: both(onAdminSide, async (access) => !(await import("@/lib/excuses/service")).isExcuseExcludedRole(access.role), gate("leave")),
};

const myPunches: Source = {
  answer: async (ask) => {
    const href = ask.page("ymyf");
    return onPage(myAttendanceAnswer({ ...(await monthDays(ask, ask.hrId)), href, month: month(ask), today: ask.today }), "Fingerprint Report", href, ["ymyx", "yme", "left"]);
  },
  may: workspaceGate("attendance"),
};

export const TIME_SOURCES: Record<TimeQuestionId, Source> = {
  newh: newHires,
  yact: activity,
  yana: analytics,
  yask: askLeave,
  ybal: balances,
  ycal: hrCalendar,
  ycdi: calendarDisputes,
  ycmp: compliance,
  yday: dayRecords,
  ydbd: flex,
  ydis: attendanceDisputes,
  yeve: companyCalendar,
  yexc: exceptions,
  yexs: excuses,
  yfin: punched,
  yhld: holds,
  yhol: holidays,
  ymap: deviceLinks,
  yme: mine,
  ymyf: myPunches,
  ymyx: myExcuses,
  yoff: weeklyOff,
  yold: oldPlans,
  yoth: others,
  ypla: plans,
  yplc: planning,
  ypol: policies,
  ypri: privateCalendars,
  yrem: reminders,
  yrep: hrReports,
  yrev: review,
  ysum: monthSummary,
  yvac: waitingLeave,
};

/** What a pressed name opens, by the question it stands in. The question's own gate is asked again first. */
export const TIME_DRILLS: Partial<Record<TimeQuestionId, Drill>> = {
  yact: activityPerson,
  ybal: personLeave,
  ydbd: flexPerson,
  yfin: punchedPerson,
  yold: oldPlan,
  yplc: planningPerson,
  ypri: privateCalendarOf,
  yrep: hrReport,
  yrev: reviewWeek,
};
