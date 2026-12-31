import type { FinoWho } from "@/lib/fino/answers";
import { t } from "@/lib/fino/answers";
import * as say from "@/lib/fino/hr/time-answers";
import { myAttendanceAnswer, myExcusesAnswer, otherDeskAnswer, personAttendanceAnswer, personLeaveAnswer } from "@/lib/fino/marketing/people-answers";
import { personPlanAnswer } from "@/lib/fino/marketing/visits-answers";
import type { FinoAnswer } from "@/lib/fino/types.ts";

/** Everyone here is invented. */
const today = "2026-12-28";
const month = "2026-12";
const href = "/somewhere";
const who = (en: string, ar: string): FinoWho => ({ href: null, job: t("Medical Representative", "مندوب طبي"), name: t(en, ar) });
const SHERIF = who("Sherif Adel", "شريف عادل");
const RANA = who("Rana Fawzy", "رنا فوزي");
const MONA = who("Mona Adel", "منى عادل");
const HANY = who("Hany Samir", "هاني سمير");

const punch = (person: FinoWho, day: string, status: string, more: Partial<say.PunchRow> = {}): say.PunchRow => ({ code: "zz1", day, early: 0, first: "8:48 AM", last: "5:20 PM", late: 0, status, who: person, ...more });
const odd = { early: 0, excused: false, firstPunch: "9:51 AM", lastPunch: "5:10 PM", late: 21, worked: "07:19" };
const monthOf = { days: [{ ...odd, day: "2026-12-23", kind: "late" as const }], recorded: 14 };

export const DRAWN: Record<string, FinoAnswer[]> = {
  newh: [
    say.newHiresAnswer({ href, month: "2026-11", page: "Company Calendar", people: [{ day: "2026-11-15", line: "CNS", who: SHERIF }, { day: "2026-11-02", line: null, who: RANA }], today }),
    say.newHiresAnswer({ href, month, page: "Company Calendar", people: [], today }),
  ],
  yact: [
    say.activityAnswer({ end: "2026-12-27", holidaysRead: false, href, interviewsRead: false, people: [{ code: "zz1", empty: ["2026-12-23", "2026-12-24"], line: "CNS", who: SHERIF, working: 5 }, { code: "zz2", empty: ["2026-12-23"], line: null, who: RANA, working: 5 }], start: "2026-12-21", today, total: 131, unmapped: 2, unseen: [HANY.name] }),
    say.activityAnswer({ end: "2026-12-27", holidaysRead: true, href, interviewsRead: true, people: [], start: "2026-12-21", today, total: 131, unmapped: 0, unseen: [] }),
    say.activityPersonAnswer({ days: [{ conflict: true, day: "2026-12-24", first: 540, last: 1020, outcome: "leave_approved" }, { conflict: false, day: "2026-12-23", first: null, last: null, outcome: "no_entry" }], href, month, today, who: SHERIF }),
    say.activityPersonAnswer({ days: [], href, month, today, who: SHERIF }),
  ],
  yana: [
    say.analyticsAnswer({ absent: [{ code: "zz1", department: "Marketing", who: SHERIF }], expected: 16, holiday: null, href, late: [{ code: "zz2", days: 11, department: "Finance", minutes: 190, present: 21, who: RANA }], onLeave: 1, present: 12, since: "2026-11-09", today, workingDay: true }),
    say.analyticsAnswer({ absent: [], expected: 16, holiday: null, href, late: [], onLeave: 0, present: 16, since: "2026-11-09", today, workingDay: true }),
    say.analyticsAnswer({ absent: [], expected: 0, holiday: "Coptic Christmas Day", href, late: [], onLeave: 0, present: 0, since: "2026-11-09", today, workingDay: false }),
  ],
  yask: [
    say.askLeaveAnswer({ approvers: [SHERIF.name, t("HR", "الـ HR")], balances: [{ first: false, kind: "both", left: 14.5, taken: 6.5, unread: false, waiting: 1, yearly: 21 }, { first: false, kind: "sick", left: 21, taken: 0, unread: true, waiting: 0, yearly: 21 }], href }),
    say.askLeaveAnswer({ approvers: [HANY.name], balances: [{ first: true, kind: "annual", left: 0, taken: 0, unread: false, waiting: 0, yearly: 2.5 }], href }),
    say.askLeaveAnswer({ approvers: [], balances: [], href }),
  ],
  ybal: [
    say.balancesAnswer({ href, people: [{ code: "zz1", days: -1, first: false, line: "CNS", taken: 22, who: SHERIF }, { code: "zz2", days: 9, first: false, line: null, taken: 12, who: RANA }, { code: "zz3", days: 2.5, first: true, line: "Pedia", taken: 0, who: MONA }] }),
    say.balancesAnswer({ href, people: [] }),
    say.onPage(personLeaveAnswer({ href, leave: [{ days: 2, end: "2026-12-21", start: "2026-12-20", state: "approved" }], left: 9, today, who: RANA }), "Vacation Report", href, ["ybal", "yvac", "off"]),
  ],
  ycal: [
    say.hrCalendarAnswer({ days: [{ day: "2026-12-29", kind: "birthday", who: SHERIF, years: 0 }, { day: "2026-12-29", kind: "anniversary", who: RANA, years: 3 }, { day: "2027-01-05", kind: "first_month", who: MONA, years: 0 }, { day: "2027-01-06", kind: "new_hire", who: HANY, years: 0 }, { day: "2027-01-07", kind: "quality", what: "Internal audit", who: null, years: 0 }], href, page: "HR Calendar", today, unread: false, until: "2027-01-27" }),
    say.hrCalendarAnswer({ days: [], href, page: "Company Calendar", today, unread: true, until: "2027-01-27" }),
  ],
  ycdi: [
    say.calendarDisputesAnswer({ href, rows: [{ confirmed: "awaiting", confirmer: HANY.name, day: "2026-12-24", reason: "training", sent: "2026-12-26", who: SHERIF }, { confirmed: "not_needed", confirmer: null, day: "2026-12-23", reason: null, sent: "2026-12-27", who: RANA }], today }),
    say.calendarDisputesAnswer({ href, rows: [], today }),
  ],
  ycmp: [
    say.complianceAnswer({ holidaysRead: false, href, month, office: 20, people: [{ code: "zz1", days: ["2026-12-03", "2026-12-10"], line: "CNS", who: SHERIF, worked: 17 }], today, total: 106, unlinked: [MONA.name] }),
    say.complianceAnswer({ holidaysRead: true, href, month, office: 0, people: [], today, total: 106, unlinked: [] }),
  ],
  yday: [
    say.dayRecordsAnswer({ end: "2027-01-27", href, rows: [{ day: "2026-12-15", kind: "Meeting", origin: "super_admin", who: SHERIF }, { day: "2026-12-14", kind: "Training", origin: "line_training", who: RANA }], start: "2026-10-29", today }),
    say.dayRecordsAnswer({ end: "2027-01-27", href, rows: [], start: "2026-10-29", today }),
  ],
  ydbd: [
    say.flexAnswer({ end: "2026-12-27", gone: 3, href, people: [{ code: "zz1", late: 2, none: 1, short: 0, single: 1, who: SHERIF }, { code: "zz2", late: 0, none: 0, short: 0, single: 0, who: RANA }], start: "2026-12-21", today }),
    say.flexAnswer({ end: "2026-12-27", gone: 3, href, people: [], start: "2026-12-21", today }),
    say.flexPersonAnswer({ days: [{ day: "2026-12-24", first: 571, last: 1064, late: 1, outcome: "late", short: 0 }, { day: "2026-12-23", first: 591, last: 591, late: 0, outcome: "missing_punch", short: 0 }, { day: "2026-12-22", first: null, last: null, late: 0, outcome: "office_no_show_flag", short: 0 }, { day: "2026-12-21", first: 550, last: 1020, late: 0, outcome: "no_plan_field_day", short: 0 }, { day: "2026-12-20", first: null, last: null, late: 0, outcome: "missing_punch", short: 0 }], holidaysRead: false, href, month, today, who: SHERIF }),
    say.flexPersonAnswer({ days: [], holidaysRead: true, href, month, today, who: SHERIF }),
  ],
  ydis: [
    say.attendanceDisputesAnswer({ href, rows: [{ day: "2026-12-22", reason: "Short of the required presence.", who: SHERIF }, { day: "2026-12-20", reason: "Something new", who: RANA }], today }),
    say.attendanceDisputesAnswer({ href, rows: [], today }),
  ],
  yeve: [
    say.companyEventsAnswer({ events: [{ end: "2027-01-05", holiday: false, line: null, place: "Cairo", start: "2027-01-04", title: "Annual meeting" }, { end: "2027-01-07", holiday: true, line: null, place: null, start: "2027-01-07", title: "Coptic Christmas Day" }], href, page: "Company Calendar", today, until: "2027-02-26" }),
    say.companyEventsAnswer({ events: [], href, page: "Events Calendar", today, until: "2027-02-26" }),
  ],
  yexc: [
    say.exceptionsAnswer({ href, rows: [{ by: HANY.name, day: "2026-12-15", state: "approved", who: SHERIF }, { by: RANA.name, day: "2026-12-14", state: "pending", who: RANA }], today }),
    say.exceptionsAnswer({ href, rows: [], today }),
  ],
  yexs: [
    say.feedAnswer({ href, kind: "excuse", rows: [{ mine: true, sent: "2026-12-27", tone: "pending", what: t("Monday 28 December, morning", "الاثنين 28 ديسمبر، الصبح"), who: SHERIF }, { mine: false, sent: "2026-12-24", tone: "approved", what: t("Thursday 24 December, afternoon", "الخميس 24 ديسمبر، بعد الضهر"), who: RANA }], today }),
    say.feedAnswer({ href, kind: "excuse", rows: [], today }),
  ],
  yfin: [
    say.punchedAnswer({ finished: [punch(SHERIF, "2026-12-27", "Late", { late: 21 }), punch(RANA, "2026-12-27", "Complete"), punch(MONA, "2026-12-27", "Single punch", { last: "" }), punch(HANY, "2026-12-27", "Short day", { early: 65 })], href, now: [punch(RANA, today, "Single punch", { last: "" })], today }),
    say.punchedAnswer({ finished: [], href, now: [], today }),
    say.onPage(personAttendanceAnswer({ ...monthOf, href, month, today, who: SHERIF }), "Fingerprint Report", href, ["yfin", "yana", "ysum"]),
  ],
  yhld: [
    say.holdsAnswer({ href, rows: [{ asked: "Sherif Adel", customer: "Dr Samy Fouad", kind: "marketing", since: "27 Dec 2026, 3:40 PM" }, { asked: "Rana Fawzy", customer: null, kind: "direct_order", since: "27 Dec 2026, 4:40 PM" }] }),
    say.holdsAnswer({ href, rows: [] }),
  ],
  yhol: [
    say.holidaysAnswer({ connected: false, href, rows: [{ confirmed: false, end: "2027-01-07", name: "Coptic Christmas Day", official: "2027-01-07", start: "2027-01-07" }, { confirmed: true, end: "2027-01-28", name: "Revolution Day January 25", official: "2027-01-25", start: "2027-01-28" }], today }),
    say.holidaysAnswer({ connected: true, href, rows: [], today }),
  ],
  ymap: [
    say.deviceLinksAnswer({ closed: 5, href, links: [{ lastPunch: "2026-11-18", left: true, number: "51", state: "active", who: SHERIF }, { lastPunch: null, left: false, number: "60", state: "unlinked", who: null }, { lastPunch: "2026-12-16", left: false, number: "14", state: "active", who: RANA }, { lastPunch: today, left: false, number: "33", state: "active", who: MONA }, { lastPunch: null, left: false, number: "34", state: "active", who: HANY }], notEmployees: 8, today }),
    say.deviceLinksAnswer({ closed: 0, href, links: [], notEmployees: 0, today }),
  ],
  yme: [
    say.myOwnAnswer({ days: { late: 2, none: 1, recorded: 14, single: 0 }, excuses: { allowance: 2, left: 1, waiting: 1 }, href, leave: { first: false, left: 14.5, taken: 6.5, waiting: 1, yearly: 21 }, month, today }),
    say.myOwnAnswer({ days: { late: 0, none: 0, recorded: 3, single: 0 }, excuses: { allowance: 2, left: 0, waiting: 0 }, href, leave: { first: true, left: 0, taken: 0, waiting: 0, yearly: 2.5 }, month, today }),
    say.myOwnAnswer({ days: null, excuses: null, href, leave: null, month, today }),
  ],
  ymyf: [
    say.onPage(myAttendanceAnswer({ ...monthOf, href, month, today }), "Fingerprint Report", href, ["ymyx", "yme", "left"]),
    say.onPage(myAttendanceAnswer({ days: [], href, month, recorded: 0, today }), "Fingerprint Report", href, ["ymyx", "yme", "left"]),
  ],
  ymyx: [
    say.onPage(myExcusesAnswer({ allowance: 2, href, left: 1, month, rows: [{ day: "2026-12-20", manager: HANY.name, part: "morning", state: "approved" }], today, used: 1 }), "Submit Excuse", href, ["yme", "left", "reqw"]),
    say.onPage(myExcusesAnswer({ allowance: 2, href, left: 2, month, rows: [], today, used: 0 }), "Submit Excuse", href, ["yme", "left", "reqw"]),
  ],
  yoff: [
    say.weeklyOffAnswer({ href, jobs: [{ friday: "full_day", job: t("Buffet", "بوفيه"), saturday: "full_day", thursday: "working" }, { friday: "full_day", job: t("Medical Representative", "مندوب طبي"), saturday: "working", thursday: "am_only" }] }),
    say.weeklyOffAnswer({ href, jobs: [] }),
  ],
  yold: [
    say.oldCompanyPlansAnswer({ href, more: true, plans: [{ code: "1", days: 5, end: "2026-10-31", kind: "weekly", start: "2026-10-25", status: "draft", who: SHERIF }, { code: "2", days: 20, end: "2026-09-30", kind: "monthly", start: "2026-09-01", status: "hr_acknowledged", who: RANA }, { code: "3", days: 5, end: "2026-10-24", kind: "weekly", start: "2026-10-18", status: "submitted", who: MONA }], today }),
    say.oldCompanyPlansAnswer({ href, more: false, plans: [], today }),
    say.oldCompanyPlanAnswer({ href, items: [{ area: "Tanta", day: "2026-10-26", rep: RANA.name, what: t("Double Visit", "زيارة مزدوجة") }, { area: null, day: "2026-10-25", rep: null, what: t("Office", "مكتب") }], plan: { code: "1", days: 2, end: "2026-10-31", kind: "weekly", start: "2026-10-25", status: "draft", who: SHERIF }, today }),
  ],
  yoth: [
    say.onPage(otherDeskAnswer({ decided: [{ at: "2026-12-20", by: HANY.name, how: "approved", module: "leave", who: SHERIF }], href, marketingWaits: false, today, waiting: [{ module: "contract", sent: "2026-12-26", who: RANA }] }), "Other Approvals", href, ["inb", "contract", "yexs"]),
    say.onPage(otherDeskAnswer({ decided: [], href, marketingWaits: false, today, waiting: [] }), "Other Approvals", href, ["inb", "contract", "yexs"]),
  ],
  ypla: [
    say.feedAnswer({ href, kind: "plan", rows: [{ mine: false, sent: "2026-12-26", tone: "pending", waitsFor: t("Waits for the second approval", "مستنية الموافقة التانية"), what: t("Week of Saturday 2 January 2027", "أسبوع السبت 2 يناير 2027"), who: SHERIF }, { mine: false, sent: null, tone: "neutral", what: t("Week of Saturday 19 December", "أسبوع السبت 19 ديسمبر"), who: RANA }], today }),
    say.feedAnswer({ href, kind: "plan", rows: [], today }),
  ],
  yplc: [
    say.planningAnswer({ clashes: [{ day: "2026-12-30", managers: [SHERIF.name, RANA.name], rep: MONA.name }], end: "2027-01-08", href, more: true, planners: [{ code: "zz1", next: 5, now: 4, who: SHERIF }, { code: "zz4", next: 0, now: 5, who: HANY }], today }),
    say.planningAnswer({ clashes: [], end: "2027-01-08", href, more: false, planners: [], today }),
    personPlanAnswer({ halves: [{ day: "2026-12-29", half: "AM", place: "Tanta", what: t("With Mona Adel", "مع منى عادل") }], href, name: SHERIF.name, next: ["yplc", "ypri"], page: "Planning Calendar", today, weeks: [] }),
  ],
  ypol: [
    say.policiesAnswer({ href, policies: [{ days: [], end: 1050, flex: 30, grace: 10, needed: 470, start: 540, who: null }, { days: [0, 1, 2], end: null, flex: null, grace: 0, needed: null, start: null, who: SHERIF }] }),
    say.policiesAnswer({ href, policies: [] }),
  ],
  ypri: [
    say.calendarLinesAnswer({ href, lines: [{ code: "l:CNS", line: "CNS", names: [SHERIF.name, RANA.name, MONA.name, HANY.name] }] }),
    say.calendarLinesAnswer({ href, lines: [] }),
    say.calendarPeopleAnswer({ href, line: "CNS", people: [{ area: "Tanta", code: "p:zz1", who: SHERIF }, { area: null, code: "p:zz2", who: RANA }] }),
    say.calendarMonthAnswer({ days: [{ day: "2026-12-23", marks: [], recorded: [{ kind: "attendance" }, { kind: "field_visit", visits: { am: 3, pharmacies: 2, pm: 5 } }] }, { day: "2026-12-24", marks: ["No Activity Recorded"], recorded: [] }], href, month, today, unread: [t("Trip", "مأمورية")], who: SHERIF }),
    say.calendarMonthAnswer({ days: [], href, month, today, unread: [], who: SHERIF }),
  ],
  yrem: [
    say.remindersAnswer({ done: 6, href, open: [{ day: "2026-12-20", mine: true, owner: HANY.name, time: null, title: "Send the letters" }, { day: today, mine: false, owner: HANY.name, time: t("9:30 AM", "9:30 صباحاً"), title: "Call the office" }, { day: null, mine: true, owner: HANY.name, time: null, title: "Archive" }], today }),
    say.remindersAnswer({ done: 0, href, open: [], today }),
  ],
  yrep: [
    say.hrReportsAnswer({ href, more: false, reports: [{ code: "1", end: "2026-12-27", kind: "daily", status: "submitted", toDecide: 8, toReview: 0 }, { code: "2", end: "2026-12-24", kind: "weekly", status: "in_review", toDecide: 53, toReview: 53 }, { code: "3", end: "2026-12-26", kind: "daily", status: "in_review", toDecide: 0, toReview: 0 }], today }),
    say.hrReportsAnswer({ href, more: true, reports: [{ code: "2", end: "2026-12-24", kind: "weekly", status: "in_review", toDecide: 53, toReview: 53 }], today }),
    say.hrReportsAnswer({ href, more: false, reports: [], today }),
    say.hrReportAnswer({ href, lines: [{ day: "2026-12-27", flags: ["late", "single_punch"], state: "waiting", who: SHERIF }, { day: "2026-12-27", flags: ["no_field_activity"], state: "approved", who: RANA }], people: 122, report: { end: "2026-12-27", kind: "daily" }, today }),
    say.hrReportAnswer({ href, lines: [], people: 104, report: { end: "2026-12-26", kind: "daily" }, today }),
  ],
  yrev: [
    say.reviewWeeksAnswer({ href, newest: [SHERIF.name, RANA.name], today, weeks: [{ code: "2026-12:4", end: "2026-12-31", people: 2, running: true, stage: "awaiting_release", start: "2026-12-22" }, { code: "2026-08:1", end: "2026-08-07", people: 6, running: false, stage: "released", start: "2026-08-01" }] }),
    say.reviewWeeksAnswer({ href, newest: [], today, weeks: [] }),
    say.reviewWeekAnswer({ days: [{ action: "pending", day: "2026-12-22", late: 0, short: 0, status: "short_hours", ticked: true, who: SHERIF }, { action: "disputed", day: "2026-12-23", late: 19, short: 7, status: "late", ticked: false, who: RANA }], end: "2026-12-27", href, people: 2, start: "2026-12-22", today, waits: true }),
    say.reviewWeekAnswer({ days: [], end: "2026-12-27", href, people: 0, start: "2026-12-22", today, waits: false }),
  ],
  ysum: [
    say.monthSummaryAnswer({ holidaysRead: false, href, missing: ["2026-12-09"], month, people: [{ code: "zz1", expected: 19, late: 2, none: 6, present: 13, who: SHERIF }, { code: "zz2", expected: 19, late: 0, none: 0, present: 19, who: RANA }], today }),
    say.monthSummaryAnswer({ holidaysRead: true, href, missing: [], month, people: [], today }),
  ],
  yvac: [
    say.waitingLeaveAnswer({ href, returned: [MONA.name], rows: [{ days: 1, end: "2026-12-26", late: true, sent: "2026-12-26", start: "2026-12-26", waitsFor: HANY.name, who: SHERIF }, { days: 0.5, end: "2027-01-03", late: false, sent: today, start: "2027-01-03", waitsFor: t("HR", "الـ HR"), who: RANA }], today }),
    say.waitingLeaveAnswer({ href, returned: [], rows: [], today }),
  ],
};
