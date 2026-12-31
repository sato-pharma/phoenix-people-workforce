/** The marketing seats' answers about visits, double visits and plans, drawn with made-up people: full, empty, and each press. */
import { t } from "@/lib/fino/answers";
import {
  activityText,
  calendarAnswer,
  classASeenAnswer,
  crmModulesAnswer,
  customerHistoryAnswer,
  moduleNoticesAnswer,
  monthDaysAnswer,
  myVisitsAnswer,
  myWeekAnswer,
  notVisitedAnswer,
  oldPlanAnswer,
  oldPlansAnswer,
  personPlanAnswer,
  planCustomersAnswer,
  planText,
  repClockAnswer,
  repDayVisitsAnswer,
  repDoubleVisitsAnswer,
  repVisitsAnswer,
  repWeekAnswer,
  rideAlongAnswer,
  rideAlongRepAnswer,
  teamWeeksAnswer,
  visitRequestAnswer,
  visitRequestsAnswer,
  whoWentAnswer,
  whoWentRepsAnswer,
  younisAnswer,
  younisRepAnswer,
  type RepDay,
} from "@/lib/fino/marketing/visits-answers";
import type { FinoAnswer } from "@/lib/fino/types";

const today = "2026-12-28";
const sherif = t("Sherif Adel", "شريف عادل");
const rana = t("Rana Fawzy", "رنا فوزي");
const mona = t("Mona Adel", "منى عادل");
const hany = t("Hany Samir", "هاني سمير");
const manager = t("District Manager", "مدير منطقة");
const marketer = t("Product Manager", "مدير منتج");
const DOCTOR = "Dr Samy Fouad";
const none = { am: 0, pharmacies: 0, pm: 0 };

const visit = { customer: DOCTOR, day: "2026-12-21", list: "PM" as const, said: "Asked for the study", with: rana };
const repDays: RepDay[] = [
  { am: 2, area: "Giza 4", first: 640, hrId: "ZZ-1", last: 1470, name: sherif, pharmacies: 4, pm: 9, with: [hany] },
  { am: 0, area: "Giza 2", first: null, hrId: "ZZ-2", last: null, name: rana, pharmacies: 0, pm: 1, with: [] },
  { ...none, area: "Tanta", first: null, hrId: "ZZ-3", last: null, name: mona, with: [] },
];
const quiet: RepDay[] = [{ ...repDays[2] }];
const weeks = [
  { halves: [{ customers: 4, day: "2026-12-29", half: "PM", key: "2026-12-29:PM", what: planText("With Rana Fawzy") }, { customers: 0, day: "2026-12-29", half: "AM", what: planText("Training") }], start: "2026-12-26", status: "approved" as const },
  { halves: [], start: "2027-01-02", status: null },
];
const plan = { days: 5, end: "2026-10-22", id: "one", start: "2026-10-18", status: "hr_acknowledged", statusLabel: "HR acknowledged" };

export const DRAWN: Record<string, FinoAnswer[]> = {
  vact: [
    repClockAnswer({ day: "2026-12-27", href: "/x", reps: repDays, today }),
    repClockAnswer({ day: "2026-12-27", href: "/x", reps: quiet, today }),
    repWeekAnswer({
      area: "Giza 4",
      days: [
        { am: 2, day: "2026-12-27", first: 640, kind: "field", last: 1470, pharmacies: 4, pm: 9, with: [hany] },
        { ...none, day: "2026-12-26", first: null, kind: "leave", last: null, with: [] },
        { ...none, day: "2026-12-25", first: null, kind: "off", last: null, with: [] },
        { ...none, day: "2026-12-24", first: null, kind: "empty", last: null, with: [] },
      ],
      href: "/x",
      rep: sherif,
      today,
    }),
    repWeekAnswer({ area: null, days: [], href: "/x", rep: sherif, today }),
  ],
  vcal: [
    calendarAnswer({ href: "/x", more: true, people: [{ hrId: "ZZ-4", job: manager, name: hany, next: 0, now: 3, with: [sherif, rana] }], today, weekEnd: "2027-01-01", weekStart: "2026-12-26" }),
    calendarAnswer({ href: "/x", more: false, people: [], today, weekEnd: "2027-01-01", weekStart: "2026-12-26" }),
    personPlanAnswer({ halves: [{ day: "2026-12-29", half: null, place: "Giza 4", what: planText("With Sherif Adel and Rana Fawzy") }, { day: "2026-12-30", half: "AM", place: null, what: planText("Single visit · Maadi") }], href: "/x", name: hany, next: ["vcal", "vride", "vmine"], page: "Planning Calendar", today, weeks: [] }),
  ],
  vcrm: [
    crmModulesAnswer({ asks: 2, href: "/x", modules: [{ blurb: "Plan the week.", fresh: 3, href: "/x/plan", key: "plan", label: "Plan" }, { blurb: "Reports.", fresh: 0, href: "/x/reports", key: "reports", label: "Reports" }] }),
    crmModulesAnswer({ asks: 0, href: "/x", modules: [{ blurb: "Visits.", fresh: null, href: "/x/visits", key: "visits", label: "Visits" }] }),
    crmModulesAnswer({ asks: 0, href: "/x", modules: [] }),
    moduleNoticesAnswer({ count: 6, href: "/x", label: "Plan", notices: [{ day: "2026-12-27", title: "Your plan was approved" }], today }),
  ],
  vcust: [
    classASeenAnswer({ all: { am: 4, pharmacies: 12, pm: 30 }, customers: [{ code: "2026-12-27:7", list: "PM", name: DOCTOR, reps: [sherif], said: "Will try it", speciality: "ENT" }, { code: null, list: "AM", name: "Test Hospital", reps: [rana, hany], said: null, speciality: null }], day: "2026-12-27", href: "/x", today }),
    classASeenAnswer({ all: none, customers: [], day: "2026-12-27", href: "/x", today }),
    customerHistoryAnswer({ days: 90, href: "/x", more: false, name: DOCTOR, today, visits: [{ day: "2026-12-27", rep: sherif, said: "Will try it", with: [hany] }, { day: "2026-11-27", rep: sherif, said: null, with: [] }] }),
  ],
  vday: [
    monthDaysAnswer({ findings: [{ day: "2026-12-08", title: "No Activity Recorded" }, { day: "2026-12-03", title: "Late arrival" }, { day: "2026-12-03", title: "Short day" }], href: "/x", month: "2026-12", today, unread: [t("the fingerprint", "البصمة")] }),
    monthDaysAnswer({ findings: [], href: "/x", month: "2026-12", today, unread: [] }),
  ],
  vgap: [
    notVisitedAnswer({
      days: 90,
      href: "/x",
      reps: [
        { area: "Giza 4", hrId: "ZZ-1", last: "2026-12-01", lastWith: hany, line: "Pedia", mine: null, name: sherif },
        { area: "Tanta", hrId: "ZZ-2", last: null, lastWith: null, line: "Pedia", mine: null, name: rana },
        { area: "Giza 2", hrId: "ZZ-3", last: "2026-12-20", lastWith: hany, line: "Pedia", mine: "2026-12-20", name: mona },
      ],
      today,
    }),
    notVisitedAnswer({ days: 90, href: "/x", reps: [{ area: null, hrId: "ZZ-3", last: "2026-12-20", lastWith: hany, line: null, mine: "2026-12-20", name: mona }], today }),
    notVisitedAnswer({ days: 90, href: "/x", reps: [], today }),
    repDoubleVisitsAnswer({ days: 90, href: "/x", rep: sherif, rows: [{ am: 1, day: "2026-12-01", pharmacies: 2, pm: 5, who: hany }], today }),
    repDoubleVisitsAnswer({ days: 90, href: "/x", rep: sherif, rows: [], today }),
  ],
  vlist: [
    repVisitsAnswer({ day: "2026-12-27", href: "/x", reps: repDays, today }),
    repVisitsAnswer({ day: "2026-12-27", href: "/x", reps: quiet, today }),
    repVisitsAnswer({ day: "2026-12-27", href: "/x", reps: [], today }),
    repDayVisitsAnswer({
      day: "2026-12-27",
      href: "/x",
      rep: sherif,
      today,
      visits: [
        { brick: "Maadi", customer: DOCTOR, list: "PM", said: "Will try it", time: "18:20", uncounted: null, with: "Hany Samir" },
        { brick: null, customer: "Test Pharmacy", list: "Pharmacies", said: null, time: null, uncounted: "waiting", with: null },
      ],
    }),
    repDayVisitsAnswer({ day: "2026-12-24", href: "/x", rep: sherif, today, visits: [] }),
  ],
  vmine: [
    myVisitsAnswer({ alone: 1, href: "/x", month: "2026-12", today, visits: [visit, { customer: null, day: "2026-12-20", list: null, said: null, with: null }] }),
    myVisitsAnswer({ alone: 0, href: "/x", month: "2026-12", today, visits: [{ ...visit, day: "2026-11-21" }] }),
    myVisitsAnswer({ alone: 0, href: "/x", month: "2026-12", today, visits: [] }),
  ],
  vold: [
    oldPlansAnswer({ href: "/x", plans: [plan, { ...plan, days: 0, id: "two", start: "2026-10-04", status: "other", statusLabel: "Other" }], today }),
    oldPlansAnswer({ href: "/x", plans: [], today }),
    oldPlanAnswer({ href: "/x", items: [{ area: "Giza 4", day: "2026-10-19", note: null, what: activityText("Double Visit"), with: "Rana Fawzy" }, { area: null, day: "2026-10-20", note: "Report", what: activityText("Office"), with: null }], plan, today }),
  ],
  vplan: [
    myWeekAnswer({ href: "/x", today, weeks }),
    myWeekAnswer({ href: "/x", today, weeks: [{ halves: [], start: "2026-12-26", status: "draft" }] }),
    myWeekAnswer({ href: "/x", today, weeks: [] }),
    planCustomersAnswer({ customers: [{ grade: "A", name: DOCTOR, speciality: "ENT" }], day: "2026-12-29", half: "PM", href: "/x", today, what: planText("With Rana Fawzy") }),
  ],
  vreq: [
    visitRequestsAnswer({
      href: "/x",
      requests: [
        { area: "Giza 4 · Pedia", customer: DOCTOR, days: ["2026-12-29", "2026-12-30"], id: "one", mine: { on: null, state: "waiting" }, rep: sherif, sent: "2026-12-26", waitsForMe: true },
        { area: null, customer: "Test Hospital", days: ["2026-12-15"], id: "two", mine: { on: "2026-12-15", state: "accepted" }, rep: rana, sent: "2026-12-10", waitsForMe: false },
        { area: null, customer: "Test Hospital", days: [], id: "three", mine: null, rep: rana, sent: "2026-12-11", waitsForMe: false },
      ],
      today,
    }),
    visitRequestsAnswer({ href: "/x", requests: [], today }),
    visitRequestAnswer({ customer: DOCTOR, days: ["2026-12-29"], href: "/x", people: [{ name: hany, on: null, state: "waiting", title: "District Manager" }, { name: mona, on: "2026-12-29", state: "accepted", title: null }], rep: sherif, sent: "2026-12-26", today }),
    visitRequestAnswer({ customer: DOCTOR, days: ["2026-12-29"], href: "/x", people: [{ name: hany, on: null, state: "declined", title: "District Manager" }], rep: sherif, sent: "2026-12-26", today }),
  ],
  vride: [
    rideAlongAnswer({ from: "2026-11-28", href: "/x", reps: [{ am: 1, area: "Giza 4", days: ["2026-12-20", "2026-12-21"], hrId: "ZZ-1", name: sherif, pm: 7 }], to: today, today }),
    rideAlongAnswer({ from: "2026-11-28", href: "/x", reps: [], to: today, today }),
    rideAlongRepAnswer({ am: 0, days: ["2026-12-21", "2026-12-21"], href: "/x", pm: 1, rep: rana, today, visits: [visit, visit] }),
    rideAlongRepAnswer({ am: 0, days: ["2026-12-21"], href: "/x", pm: 1, rep: rana, today, visits: [] }),
  ],
  vteam: [
    teamWeeksAnswer({ href: "/x", people: [{ hrId: "ZZ-5", job: marketer, name: mona, weeks: [{ start: "2026-12-26", status: "approved" }, { start: "2027-01-02", status: "draft" }] }], starts: ["2026-12-26", "2027-01-02"], today }),
    teamWeeksAnswer({ href: "/x", people: [{ hrId: "ZZ-5", job: marketer, name: mona, weeks: [{ start: "2026-12-26", status: "submitted" }] }], starts: ["2026-12-26"], today }),
    teamWeeksAnswer({ href: "/x", people: [], starts: ["2026-12-26"], today }),
    personPlanAnswer({ halves: [{ customers: [DOCTOR], day: "2026-12-29", half: "PM", what: planText("With Rana Fawzy") }], href: "/x", name: mona, next: ["vteam", "vcal", "vride"], page: "Phoenix CRM", today, weeks: [{ start: "2026-12-26", status: "approved" }] }),
    personPlanAnswer({ halves: [], href: "/x", name: mona, next: ["vteam", "vcal", "vride"], page: "Phoenix CRM", today, weeks: [{ start: "2026-12-26", status: null }] }),
  ],
  vwho: [
    whoWentAnswer({ from: "2026-11-28", href: "/x", people: [{ am: 3, days: 4, hrId: "ZZ-4", job: manager, name: hany, pharmacies: 2, pm: 20, reps: 2 }], to: today, today }),
    whoWentAnswer({ from: "2026-11-28", href: "/x", people: [], to: today, today }),
    whoWentRepsAnswer({ from: "2026-11-28", href: "/x", reps: [{ am: 3, area: "Giza 4", days: 4, last: "2026-12-21", name: sherif, pharmacies: 2, pm: 20 }], to: today, today, who: hany }),
  ],
  vyou: [
    younisAnswer({ href: "/x", reps: [{ area: "Giza 4", line: "Pedia", name: sherif, region: "Giza", seat: "one" }], today }),
    younisAnswer({ href: "/x", reps: [], today }),
    younisRepAnswer({
      am: { coverage: null, doctors: 0 },
      doctors: [
        { brick: "Maadi", days: ["2026-12-03", "2026-12-21"], grade: "A", list: "PM", name: DOCTOR, target: 3, visits: 2 },
        { brick: null, days: [], grade: null, list: "PM", name: "Test Clinic", target: null, visits: 0 },
      ],
      href: "/x",
      month: "2026-12",
      pm: { coverage: 50, doctors: 2 },
      rep: sherif,
      territory: "Giza 4 · Pedia",
      today,
    }),
  ],
};
