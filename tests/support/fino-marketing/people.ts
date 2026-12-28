/** Every people question of the marketing seats drawn with made-up people: full, empty, and the level a press opens. */
import { type FinoWho, t } from "@/lib/fino/answers";
import {
  candidateAnswer,
  candidatesAnswer,
  chartAnswer,
  chartTeamAnswer,
  deskAnswer,
  feedbackOwedAnswer,
  leaveReportAnswer,
  leaveStepsAnswer,
  managerPeopleAnswer,
  monthTripsAnswer,
  myAttendanceAnswer,
  myCardAnswer,
  myClaimsAnswer,
  myExcusesAnswer,
  myReportsAnswer,
  mySignatureAnswer,
  mySupportAnswer,
  myTripsAnswer,
  type OddDay,
  otherDeskAnswer,
  personAttendanceAnswer,
  personLeaveAnswer,
  phoenixSupportAnswer,
  planWeekAnswer,
  probationAnswer,
  probationPersonAnswer,
  repMonthAnswer,
  teamAnswer,
  teamAttendanceAnswer,
  type Trip,
} from "@/lib/fino/marketing/people-answers";
import type { FinoAnswer } from "@/lib/fino/types";

const today = "2026-12-28";
const month = "2026-12";
const href = "/employee-portals/page";
const person = (en: string, ar: string): FinoWho => ({ href: null, job: t("Product Manager", "مدير منتج"), name: t(en, ar) });
const sherif = person("Sherif Adel", "شريف عادل");
const rana = person("Rana Adel", "رنا عادل");
const mona = person("Mona Adel", "منى عادل");
const paper = { email: "rana.adel@example.com", line: "Pedia", mobile: "", name: "Rana Adel", title: "Product Manager" };
const approved = { at: "2026-12-20", how: "approved" as const };
const odd = (day: Partial<OddDay>): OddDay => ({ day: "2026-12-10", early: 0, excused: false, firstPunch: "9:36 AM", kind: "late", lastPunch: "5:06 PM", late: 0, worked: "07:30", ...day });
const days = [odd({ late: 97 }), odd({ early: 12, excused: true, late: 1 }), odd({ kind: "single", lastPunch: "" }), odd({ kind: "short" }), odd({ firstPunch: "", kind: "none", lastPunch: "" })];
const trip = (part: Partial<Trip>): Trip => ({ amount: 513.48, approved: null, day: "2026-12-09", km: 107.91, place: "Menoufia 1", state: "pending", ...part });
const trips = [trip({}), trip({ approved: 400, state: "approved" }), trip({ km: null, place: "", state: "old" }), trip({ state: "rejected" })];
const seat = { area: "Alex 1", job: t("Medical Representative", "مندوب طبي"), line: "Pedia" };

const desk = (kind: "excuse" | "leave" | "plan") => [
  deskAnswer({
    decidedTotal: 14,
    href,
    kind,
    rows: [
      { code: kind === "excuse" ? null : "one", decided: null, sent: "2026-12-26", what: t("Tuesday 29 December", "الثلاثاء 29 ديسمبر"), who: rana },
      { code: null, decided: null, sent: null, what: t("Tuesday 29 December", "الثلاثاء 29 ديسمبر"), who: sherif },
      { code: kind === "excuse" ? null : "two", decided: approved, sent: null, what: t("Sunday 6 December", "الأحد 6 ديسمبر"), who: rana },
      { code: null, decided: { ...approved, how: "returned" }, sent: null, what: t("Sunday 6 December", "الأحد 6 ديسمبر"), who: mona },
    ],
    today,
  }),
  deskAnswer({ decidedTotal: 1, href, kind, rows: [{ code: null, decided: { ...approved, how: "rejected" }, sent: null, what: t("Sunday 6 December", "الأحد 6 ديسمبر"), who: mona }], today }),
  deskAnswer({ decidedTotal: 0, href, kind, rows: [], today }),
];
const steps = (state: "approved" | "waiting") => leaveStepsAnswer({ days: 1, end: "2026-12-29", href, sent: "2026-12-20", start: "2026-12-29", steps: [{ at: "2026-12-21", state: "approved", who: sherif }, { at: state === "waiting" ? null : "2026-12-22", state, who: mona }], today, who: rana });

export const DRAWN: Record<string, FinoAnswer[]> = {
  hatm: [
    teamAttendanceAnswer({ href, month, team: [{ code: "zz-2", days, recorded: 13, who: rana }, { code: "zz-3", days: [], recorded: 15, who: mona }], today }),
    teamAttendanceAnswer({ href, month, team: [{ code: "zz-3", days: [], recorded: 15, who: mona }], today }),
    teamAttendanceAnswer({ href, month, team: [], today }),
    personAttendanceAnswer({ days, href, month, recorded: 13, today, who: rana }),
    personAttendanceAnswer({ days: [], href, month, recorded: 0, today, who: mona }),
  ],
  hatt: [myAttendanceAnswer({ days, href, month, recorded: 13, today }), myAttendanceAnswer({ days: [], href, month, recorded: 0, today })],
  hcard: [
    myCardAnswer({ card: paper, href, requests: [{ sent: "2026-12-20", state: "Printed" }], today }),
    myCardAnswer({ card: { ...paper, mobile: "0100" }, href, requests: [{ sent: "2026-12-20", state: "In Progress" }], today }),
    myCardAnswer({ card: null, href, requests: [], today }),
  ],
  hclm: [
    myClaimsAnswer({
      claims: (["review", "workload", "passed", "rejected", "paid", "arrival_photo", "departure_photo", "inconsistent"] as const).map((state) => ({ amount: 670, day: "2026-12-01", end: "2026-12-02", place: "Dakahlia 1", sent: "2026-12-02", state })),
      href,
      owed: 1,
      today,
    }),
    myClaimsAnswer({ claims: [{ amount: 670, day: "2026-12-01", end: "2026-12-01", place: "", sent: "2026-12-02", state: "paid" }], href, owed: null, today }),
    myClaimsAnswer({ claims: [], href, owed: 0, today }),
  ],
  hcv: [
    candidatesAnswer({ closed: 1, href, managers: [{ name: rana.name, waiting: 2 }], rows: [{ code: "cv-1", daysLeft: 2, experience: 13, job: "Product Manager", name: "Hany Samir", sent: "2026-11-15" }, { code: "cv-2", daysLeft: null, experience: null, job: null, name: "Dr Samy Fouad", sent: null }], today }),
    candidatesAnswer({ closed: 0, href, managers: [], rows: [], today }),
    candidateAnswer({ area: "Cairo", background: "Pharmacy", daysLeft: 2, employer: "A company", experience: 13, href, job: "Product Manager", name: "Hany Samir", now: "Senior Product Manager", sent: "2026-11-15", today }),
    candidateAnswer({ area: null, background: null, daysLeft: null, employer: null, experience: null, href, job: null, name: "Dr Samy Fouad", now: null, sent: null, today }),
  ],
  hex: desk("excuse"),
  hexp: [
    myTripsAnswer({ href, months: [{ month, trips }, { month: "2025-11", trips: [trip({ day: "2025-11-02", state: "approved" })] }], today }),
    myTripsAnswer({ href, months: [], today }),
    monthTripsAnswer({ href, month, today, trips }),
    monthTripsAnswer({ href, month, today, trips: [trip({})] }),
  ],
  hfb: [
    feedbackOwedAnswer({ href, rows: [{ ends: "2027-01-10", late: true, visitDay: "2026-12-08", who: rana }, { ends: null, late: false, visitDay: "2026-12-27", who: mona }, { ends: "2027-01-22", late: false, visitDay: null, who: sherif }], today }),
    feedbackOwedAnswer({ href, rows: [{ ends: "2027-01-22", late: false, visitDay: null, who: sherif }], today }),
    feedbackOwedAnswer({ href, rows: [], today }),
  ],
  hlv: [
    ...desk("leave"),
    steps("waiting"),
    steps("approved"),
    leaveStepsAnswer({ days: 0.5, end: "2026-12-29", href, sent: "2026-12-20", start: "2026-12-29", steps: [{ at: "2026-12-21", state: "rejected", who: sherif }], today, who: rana }),
    leaveStepsAnswer({ days: 2, end: "2026-12-30", href, sent: "2026-12-20", start: "2026-12-29", steps: [], today, who: rana }),
  ],
  hlvt: [
    leaveReportAnswer({
      href,
      people: [
        { code: "zz-2", leave: [{ days: 1, end: today, start: today, state: "approved" }, { days: 2, end: "2027-01-04", start: "2027-01-03", state: "approved" }], left: 7, who: rana },
        { code: "zz-3", leave: [{ days: 0.5, end: "2026-12-13", start: "2026-12-13", state: "approved" }], left: null, who: mona },
      ],
      today,
    }),
    leaveReportAnswer({ href, people: [{ code: "zz-3", leave: [], left: -1, who: mona }], today }),
    leaveReportAnswer({ href, people: [], today }),
    personLeaveAnswer({ href, leave: (["approved", "waiting", "rejected", "returned", "cancelled"] as const).map((state) => ({ days: 1, end: "2026-12-13", start: "2026-12-13", state })), left: 7, today, who: rana }),
    personLeaveAnswer({ href, leave: [], left: null, today, who: mona }),
    personLeaveAnswer({ href, leave: [], left: -1, today, who: mona }),
  ],
  hoa: [
    otherDeskAnswer({
      decided: [{ at: "2026-12-17", by: sherif.name, how: "approved", module: "leave", who: rana }, { at: "2026-10-15", by: sherif.name, how: "returned", module: "something_new", who: mona }],
      href,
      marketingWaits: true,
      today,
      waiting: [{ module: "resignation", sent: "2026-12-27", who: mona }, { module: "contract_renewal", sent: today, who: rana }],
    }),
    otherDeskAnswer({ decided: [], href, marketingWaits: false, today, waiting: [] }),
  ],
  horg: [
    chartAnswer({ empty: 2, href, managers: [{ above: null, code: "zz-1", empty: 1, people: 1, seat: { ...seat, who: sherif } }, { above: sherif.name, code: "seat-1", empty: 1, people: 0, seat: { ...seat, who: null } }], people: 3 }),
    chartAnswer({ empty: 0, href, managers: [], people: 0 }),
    chartTeamAnswer({ href, manager: { ...seat, who: sherif }, team: [{ ...seat, code: "zz-2", who: rana }, { ...seat, code: null, who: mona }, { ...seat, area: null, code: null, line: null, who: null }] }),
    chartTeamAnswer({ href, manager: { ...seat, area: null, who: null }, team: [{ ...seat, code: null, who: mona }] }),
  ],
  hph: [phoenixSupportAnswer({ closed: null, href }), phoenixSupportAnswer({ closed: "off", href }), phoenixSupportAnswer({ closed: "seat", href })],
  hpl: [
    ...desk("plan"),
    planWeekAnswer({ href, rows: [{ day: "2026-12-13", half: "AM", what: "With Mona Adel" }, { day: "2026-12-13", half: "PM", what: "Training" }], status: "approved", today, week: "2026-12-12", who: rana.name }),
    planWeekAnswer({ href, rows: [], status: "submitted", today, week: "2026-12-12", who: rana.name }),
  ],
  hpro: [
    probationAnswer({
      href,
      rows: [
        { area: "Alex 1", code: "zz-4", ends: "2026-12-04", overdue: true, who: mona },
        { area: null, code: "zz-5", ends: today, overdue: true, who: mona },
        { area: null, code: "zz-6", ends: today, overdue: false, who: sherif },
        { area: "Alex 2", code: "zz-7", ends: "2027-02-07", overdue: false, who: rana },
      ],
      today,
    }),
    probationAnswer({ href, rows: [], today }),
    probationPersonAnswer({ above: sherif.name, area: "Alex 1", ends: "2027-02-07", hired: "2026-11-08", href, line: "Pedia", manager: rana.name, overdue: false, today, who: mona }),
    probationPersonAnswer({ above: null, area: null, ends: "2026-12-04", hired: null, href, line: null, manager: null, overdue: true, today, who: mona }),
  ],
  hrep: [
    myReportsAnswer({ href, rows: [{ due: "2026-12-30", medicines: "Lacto Advanced", sent: "2026-12-20", state: "submitted" }, { due: null, medicines: "", sent: "2026-12-01", state: "closed" }], today, total: 2 }),
    myReportsAnswer({ href, rows: [], today, total: 0 }),
  ],
  hsig: [mySignatureAnswer({ href, lines: paper }), mySignatureAnswer({ href, lines: null })],
  hsup: [
    mySupportAnswer({ href, rows: [{ sent: "2026-12-20", state: "Pending", subject: "An experience letter" }, { sent: "2026-12-01", state: "Resolved", subject: "A new badge" }], today }),
    mySupportAnswer({ href, rows: [{ sent: "2026-12-01", state: "Closed", subject: "A new badge" }], today }),
    mySupportAnswer({ href, rows: [], today }),
  ],
  hteam: [
    teamAnswer({ direct: [rana.name], href, managers: [{ code: "zz-1", line: "Pedia", people: 2, who: sherif }, { code: "none", line: null, people: 1, who: mona }], total: 3 }),
    teamAnswer({ direct: [], href, managers: [], total: 0 }),
    managerPeopleAnswer({ href, manager: sherif.name, people: [{ area: "Alex 1", code: "zz-2", line: "Pedia", who: rana }, { area: null, code: null, line: null, who: mona }] }),
    managerPeopleAnswer({ href, manager: sherif.name, people: [{ area: null, code: null, line: null, who: mona }] }),
    repMonthAnswer({ area: "Alex 1", figures: { activeDays: 16, am: 40, customers: 70, doubles: 12, perDay: 9.4, pharmacies: 8, pm: 110 }, href, line: "Pedia", manager: sherif.name, month, today, who: rana }),
    repMonthAnswer({ area: null, figures: null, href, line: null, manager: null, month, today, who: mona }),
  ],
  hxc: [
    myExcusesAnswer({ allowance: 2, href, left: 1, month, rows: [{ day: "2026-12-29", manager: sherif.name, part: "morning", state: "pending_manager" }, { day: "2026-12-02", manager: null, part: "afternoon", state: "approved" }], today, used: 1 }),
    myExcusesAnswer({ allowance: 2, href, left: 0, month, rows: [], today, used: 2 }),
  ],
};
