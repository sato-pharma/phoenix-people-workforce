import * as say from "@/lib/fino/hr/records-answers.ts";
import type { FinoWho } from "@/lib/fino/answers.ts";
import type { FinoAnswer } from "@/lib/fino/types.ts";

/** Everyone here is invented. */
const TODAY = "2026-12-28";
const text = (en: string, ar: string) => ({ ar, en });
const JOB = text("Medical Representative", "مندوب دعاية طبية");
const somebody = (en: string, ar: string, id: number): FinoWho => ({ href: `/employees/profile/ZZ-${id}`, job: JOB, name: text(en, ar) });
const SHERIF = somebody("Sherif Adel", "شريف عادل", 1);
const SAMY = somebody("Samy Fouad", "سامي فؤاد", 2);
const MONA: FinoWho = { ...somebody("Mona Adel", "منى عادل", 3), href: null };
const MANAGER = text("Hany Samir", "هاني سمير");
const at = (href: string) => ({ href, today: TODAY });

const DESK_KINDS = ["raise-requisitions", "screen-candidates", "advance-interviews", "chase-offers", "close-filled-requisitions"];
const rep: say.Seat = { area: "Giza 1", job: JOB, line: "CNS", offerOut: false, who: SHERIF };
const vacant: say.Seat = { ...rep, area: null, offerOut: true, who: null };
const gap: say.ProbationCase = { code: "zz-1", done: 1, hr: false, joined: "2026-10-01", late: 1, left: -3, line: "CNS", manager: MANAGER, needed: 4, ready: false, score: 7.25, sfe: false, who: SHERIF };
const whole: say.ProbationCase = { ...gap, code: "zz-2", done: 4, hr: true, late: 0, left: 12, ready: true, score: null, sfe: true, who: SAMY };
const tablet: say.TabletRow = { battery: 9, charging: false, gaps: ["app", "sim", "custody", "location", "screen"], model: "Samsung Tab", reserved: false, seen: "2026-12-20", silent: true, who: SHERIF };
const tablets: say.TabletRow[] = [tablet, { ...tablet, battery: null, gaps: [], reserved: true, seen: null, who: null }, { ...tablet, battery: 80, gaps: [], seen: TODAY, silent: false, who: SAMY }];
const exit = { lastDay: "2026-12-20", open: ["close", "device", "mailbox"] as say.OpenThing[], who: SHERIF, working: false };
const record = { days: 9, doubles: { am: 12, pharmacies: 4, pm: 20 }, from: "2026-10-01", own: { am: 1, pharmacies: 0, pm: 3 }, partners: [{ name: SAMY.name, split: { am: 12, pharmacies: 4, pm: 18 } }, { name: null, split: { am: 0, pharmacies: 0, pm: 2 } }], planKept: 90, to: TODAY, waiting: 2, who: SHERIF };
const month = { area: "Giza 1", figures: { activeDays: 15, am: 40, customers: 88, doubles: 6, pharmacies: 25, pm: 90 }, line: "CNS", manager: MANAGER, month: text("December", "ديسمبر"), who: SHERIF };

export const DRAWN: Record<string, FinoAnswer[]> = {
  ebadge: [
    say.badgesAnswer({ ...at("/badges"), badges: 3, course: { late: 1, open: 4 }, groups: [{ code: "a1", day: "2026-12-01", people: 2, title: "New reps training" }], holders: 2, none: 5 }),
    say.badgesAnswer({ ...at("/badges"), badges: 0, course: null, groups: [], holders: 0, none: 0 }),
    say.badgePeopleAnswer({ ...at("/badges"), day: "2026-12-01", people: [SHERIF, SAMY], title: "New reps training" }),
    say.badgePeopleAnswer({ ...at("/badges"), day: null, people: [MONA], title: null }),
  ],
  ebox: [
    say.leaverMailboxesAnswer({ ...at("/mailbox-offboarding"), boxes: [{ appPasswords: false, lastDay: "2026-12-20", password: false, settled: false, who: SHERIF }, { appPasswords: true, lastDay: null, password: true, settled: true, who: SAMY }], closed: 12 }),
    say.leaverMailboxesAnswer({ ...at("/mailbox-offboarding"), boxes: [], closed: 0 }),
  ],
  ecard: [
    say.cardGapsAnswer({ ...at("/business-cards"), gaps: [{ missing: ["mobile", "area"], who: SHERIF }], people: 40, requestsRead: true, waiting: [{ asked: "2026-12-10", printing: false, who: SAMY }, { asked: "2026-12-12", printing: true, who: MONA }] }),
    say.cardGapsAnswer({ ...at("/business-cards"), gaps: [], people: 40, requestsRead: false, waiting: [] }),
  ],
  echart: [
    say.wholeChartAnswer({ empty: 1, href: "/organogram", managers: [{ code: "zz-1", empty: 1, people: 6, seat: rep }, { code: "zz-9", empty: 0, people: 2, seat: vacant }], people: 8 }),
    say.wholeChartAnswer({ empty: 0, href: "/organogram", managers: [], people: 0 }),
    say.chartUnderAnswer({ above: MANAGER, href: "/organogram", manager: rep, team: [{ ...rep, code: "zz-2", who: SAMY }, { ...vacant, code: null }, { ...vacant, code: null, offerOut: false }] }),
    say.chartUnderAnswer({ above: null, href: "/organogram", manager: vacant, team: [{ ...rep, code: null }] }),
  ],
  ecreq: [
    say.cardRequestsAnswer({ ...at("/admin/business-card-requests"), printed: 3, requests: [{ asked: "2026-12-10", note: true, started: false, who: SHERIF }, { asked: "2026-12-01", note: false, started: true, who: SAMY }] }),
    say.cardRequestsAnswer({ ...at("/admin/business-card-requests"), printed: 0, requests: [] }),
  ],
  edash: [
    say.tabletsSilentAnswer({ ...at("/devices/dashboard"), low: 15, online: 1, quietDays: 3, registerRead: true, tablets }),
    say.tabletsSilentAnswer({ ...at("/devices/dashboard"), low: 15, online: 0, quietDays: 3, registerRead: false, tablets: [] }),
    say.tabletsSilentAnswer({ ...at("/devices/dashboard"), low: 0, online: 0, quietDays: 0, registerRead: true, tablets: null }),
  ],
  edir: [
    say.directoryAnswer({ ...at("/employees"), lines: [{ code: "3", line: "CNS", newest: { area: "Giza 1", joined: "2026-12-01", who: SHERIF }, people: 30 }, { code: "none", line: null, newest: null, people: 2 }], total: 32 }),
    say.directoryAnswer({ ...at("/employees"), lines: [], total: 0 }),
    say.lineOfPeopleAnswer({ ...at("/employees"), line: null, people: [{ area: null, joined: null, who: SHERIF }, { area: "Giza 1", joined: "2026-12-01", who: MONA }] }),
  ],
  edocs: [
    say.hiringFilesAnswer({ ...at("/hiring-documents"), files: [{ code: "zz-1", joined: "2026-12-01", late: 1, missing: 2, noScan: 1, received: 3, total: 20, who: SHERIF }, { code: "zz-2", joined: null, late: 0, missing: 0, noScan: 0, received: 0, total: 20, who: SAMY }], people: 124 }),
    say.hiringFilesAnswer({ ...at("/hiring-documents"), files: [], people: 124 }),
    say.personPapersAnswer({ ...at("/hiring-documents"), papers: [{ due: "2026-12-20", name: "Bank letter", state: "overdue" }, { due: null, name: "Personal photo", state: "missing" }, { due: null, name: "Degree", state: "pending" }, { due: null, name: "CV", state: "unevidenced" }, { due: null, name: "Offer", state: "complete" }], who: SHERIF }),
    say.personPapersAnswer({ ...at("/hiring-documents"), papers: [{ due: null, name: "CV", state: "complete" }], who: MONA }),
  ],
  eexit: [
    say.openExitsAnswer({ ...at("/resignations"), exits: [exit, { lastDay: null, open: ["decide"], who: SAMY, working: true }], stoppedPay: 2 }),
    say.openExitsAnswer({ ...at("/resignations"), exits: [], stoppedPay: 0 }),
  ],
  eforms: [
    say.printedFormsAnswer({ ...at("/hr-forms"), atLeast: false, papers: [{ by: MANAGER, day: "2026-12-27", for: SHERIF.name, paper: text("Offer letter", "عرض عمل") }, { by: null, day: "2026-12-20", for: SAMY.name, paper: null }], week: 1 }),
    say.printedFormsAnswer({ ...at("/hr-forms"), atLeast: false, papers: [], week: 0 }),
  ],
  ehelp: [
    say.helpRequestsAnswer({ ...at("/admin/hr-support-requests"), more: true, requests: [{ about: [null, "Document request"], sent: "2026-12-20", started: false, who: SHERIF }, { about: ["A kind added later", "Another"], sent: "2026-12-22", started: true, who: SAMY }], settled: 98 }),
    say.helpRequestsAnswer({ ...at("/admin/hr-support-requests"), more: false, requests: [], settled: 0 }),
  ],
  ehold: [
    say.devicesAnswer({ ...at("/devices"), devices: [{ category: "laptop", left: true, model: "Dell Latitude", since: "2026-01-02", status: "issued", who: SHERIF }, { category: "tablet", left: false, model: "", since: null, status: "issued", who: SAMY }, { category: "drone", left: false, model: "", since: null, status: "in_stock", who: null }], retired: 4 }),
    say.devicesAnswer({ ...at("/devices"), devices: [], retired: 0 }),
  ],
  emed: [
    say.coverChangesAnswer({ ...at("/medical-insurance"), changes: [{ from: "2026-12-01", kind: "add", missing: 2, reason: "Joined after the policy started", who: SHERIF }, { from: "2026-12-20", kind: "remove", missing: 0, reason: "Has left", who: SAMY }, { from: "2026-12-20", kind: "review", missing: 0, reason: "A reason added later", who: MONA }], employees: 127, family: 7, keptOut: 1 }),
    say.coverChangesAnswer({ ...at("/medical-insurance"), changes: [], employees: 127, family: 7, keptOut: 0 }),
  ],
  enew: [
    say.newMailboxesAnswer({ ...at("/new-hire-mailbox"), boxes: [{ address: false, joined: "2026-12-20", left: false, login: false, who: SHERIF }, { address: true, joined: "2026-12-01", left: false, login: false, who: SAMY }, { address: true, joined: null, left: false, login: true, who: MONA }, { address: true, joined: "2026-10-01", left: true, login: true, who: MONA }] }),
    say.newMailboxesAnswer({ ...at("/new-hire-mailbox"), boxes: [] }),
  ],
  eout: [
    say.outcomesAnswer({ decided: { passed: 3, total: 4 }, href: "/probation/analytics", managers: [{ manager: "Hany Samir", passed: 3, total: 4 }], waiting: [] }),
    say.outcomesAnswer({ decided: { passed: 0, total: 0 }, href: "/probation/analytics", managers: [], waiting: [{ ended: 2, manager: MANAGER, open: 5 }] }),
    say.outcomesAnswer({ decided: { passed: 0, total: 0 }, href: "/probation/analytics", managers: [], waiting: [] }),
  ],
  eover: [
    say.deskTodayAnswer({ ...at("/overview"), interviews: [{ candidate: "Mona Adel", job: JOB, start: 11 * 60 }], joiners: [{ day: "2026-12-30", job: "Medical Representative", name: "Samy Fouad" }], tasks: DESK_KINDS.map((key, index) => ({ count: index + 2, items: [{ days: index ? index - 1 : null, detail: "CNS, Giza 1", name: "Medical Representative" }], key })), unread: ["Offers"] }),
    say.deskTodayAnswer({ ...at("/overview"), interviews: [], joiners: [], tasks: [], unread: [] }),
    say.deskTodayAnswer({ ...at("/overview"), interviews: [], joiners: [], tasks: [], unread: ["Candidates"] }),
  ],
  eplay: [
    say.playStoreAnswer({ apps: [{ forced: true, title: "Phoenix" }, { forced: false, title: "Calculator" }], href: "/devices/managed-google-play", tablets: 0 }),
    say.playStoreAnswer({ apps: null, href: "/devices/managed-google-play", tablets: 0 }),
  ],
  eprob: [
    say.allProbationAnswer({ ...at("/probation"), people: [{ code: "zz-1", ends: "2026-12-20", manager: MANAGER, overdue: true, who: SHERIF }, { code: "zz-2", ends: "2027-01-20", manager: null, overdue: false, who: SAMY }] }),
    say.allProbationAnswer({ ...at("/probation"), people: [] }),
    say.probationCaseAnswer({ ...at("/probation"), back: "eprob", found: gap, page: "Probation" }),
    say.probationNoCaseAnswer({ ...at("/probation"), area: null, ends: "2026-12-20", joined: null, line: "CNS", manager: null, overdue: true, who: SAMY }),
  ],
  eready: [
    say.decisionGapsAnswer({ cases: [gap, whole, { ...gap, left: null }, { ...gap, done: 0, left: 0 }], href: "/probation/dashboard" }),
    say.decisionGapsAnswer({ cases: [], href: "/probation/dashboard" }),
    say.probationCaseAnswer({ ...at("/probation/dashboard"), back: "eready", found: whole, page: "Probation Dashboard" }),
  ],
  erec: [
    say.recordSubjectsAnswer({ href: "/performance-record", managers: [{ code: "zz-1", district: "Cairo", line: "CNS", national: false, who: SHERIF }, { code: "zz-2", district: null, line: null, national: true, who: SAMY }] }),
    say.recordSubjectsAnswer({ href: "/performance-record", managers: [] }),
    say.recordOfManagerAnswer({ ...at("/performance-record"), ...record }),
    say.recordOfManagerAnswer({ ...at("/performance-record"), ...record, days: 0, doubles: { am: 0, pharmacies: 0, pm: 0 }, partners: [], planKept: null, waiting: 0 }),
  ],
  eretn: [
    say.retentionAnswer({ ...at("/retention"), followUps: [{ due: "2026-12-20", late: true, who: SHERIF }, { due: null, late: false, who: MONA }], noTalk: [{ lastDay: "2026-12-10", who: MONA }], risks: [{ by: MANAGER, day: "2026-12-01", who: SAMY }], talks: 4 }),
    say.retentionAnswer({ ...at("/retention"), followUps: [], noTalk: [], risks: [], talks: 0 }),
  ],
  eset: [
    say.probationRulesAnswer({ ...at("/probation/settings"), changed: "2026-10-01", dueHours: 48, lateHours: 72, scale: { max: 10, min: 1 }, scorers: [{ role: "dm", times: 3, weight: 0.4 }, { role: "nsm", times: 1, weight: 0.2 }, { role: "tm", times: 0, weight: 0 }, { role: "sfe", times: 1, weight: 0.2 }, { role: "hr", times: 1, weight: 0.2 }], skills: 8 }),
    say.probationRulesAnswer({ ...at("/probation/settings"), changed: null, dueHours: 48, lateHours: 72, scale: { max: 10, min: 1 }, scorers: [], skills: 0 }),
  ],
  etab: [
    say.repTabletsAnswer({ href: "/devices/rep-tablets", registerRead: true, tablets }),
    say.repTabletsAnswer({ href: "/devices/rep-tablets", registerRead: false, tablets: [] }),
    say.repTabletsAnswer({ href: "/devices/rep-tablets", registerRead: true, tablets: null }),
  ],
  eteam: [
    say.fieldTeamsAnswer({ href: "/employee-360", managers: [{ code: "m:zz-1", line: "CNS", people: 6, who: SHERIF }, { code: "m:none", line: null, people: 1, who: MONA }], total: 7 }),
    say.fieldTeamsAnswer({ href: "/employee-360", managers: [], total: 0 }),
    say.managerTeamAnswer({ href: "/employee-360", manager: MANAGER, people: [{ area: "Giza 1", code: "p:zz-1", line: "CNS", who: SHERIF }, { area: null, code: null, line: null, who: MONA }] }),
    say.repVisitsAnswer({ href: "/employee-360", ...month }),
    say.repVisitsAnswer({ href: "/employee-360", ...month, area: null, figures: null, line: null, manager: null, who: MONA }),
  ],
  eterr: [
    say.whereToLiveAnswer({ areas: [{ area: "Giza 1", code: "cns:giza1:7", home: { averageKm: 12.4, brick: "Dokki" }, line: "CNS", offerOut: true }, { area: "Qena 2", code: "cns:qena2:8", home: null, line: "CNS", offerOut: false }], href: "/territory-management", withoutArea: 2 }),
    say.whereToLiveAnswer({ areas: [], href: "/territory-management", withoutArea: 0 }),
    say.areaHomesAnswer({ area: "Giza 1", bricks: 14, href: "/territory-management", line: "CNS", manager: "Hany Samir", notOnMap: 1, offerOut: true, options: [{ averageKm: 12.4, brick: "Dokki", farthest: "Badrashin", farthestKm: 31 }] }),
    say.areaHomesAnswer({ area: "Qena 2", bricks: 0, href: "/territory-management", line: "CNS", manager: null, notOnMap: 0, offerOut: false, options: [] }),
  ],
};
