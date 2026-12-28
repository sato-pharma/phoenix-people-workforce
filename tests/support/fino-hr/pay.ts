import type { FinoWho } from "@/lib/fino/answers.ts";
import {
  archivedAnswer,
  type BirdTeam,
  birdsAnswer,
  chequesAnswer,
  claimAnswer,
  claimsAnswer,
  coachingYearAnswer,
  type CoachReport,
  copilotAnswer,
  copilotMonthAnswer,
  type DeductionRow,
  deductionsAnswer,
  deductionsOfAnswer,
  evaluationsAnswer,
  evaluationsOfAnswer,
  financeAnswer,
  foundDaysAnswer,
  holdAnswer,
  insuranceAnswer,
  milestonesAnswer,
  monthsAnswer,
  movesAnswer,
  noPayslipAnswer,
  onThisSide,
  policyAnswer,
  releasedAnswer,
  reportAnswer,
  requestsAnswer,
  runAnswer,
  safetyAnswer,
  skillsOfAnswer,
  spotlightAnswer,
  travellersAnswer,
  tripMonthAnswer,
  tripMonthsAnswer,
  tripsOfAnswer,
  uploadsAnswer,
  type WaitingClaim,
} from "@/lib/fino/hr/pay-answers.ts";
import { type KpiRep, kpiTeamAnswer, kpiTeamsAnswer, rankOfRepAnswer, type RankRow, ranksAnswer, repVisitedAnswer } from "@/lib/fino/marketing/kpis-answers.ts";
import { myReportsAnswer } from "@/lib/fino/marketing/people-answers.ts";
import type { FinoAnswer, FinoText } from "@/lib/fino/types.ts";

const today = "2026-12-28";
const href = "/page";
const month = "2026-12";
const text = (en: string, ar: string): FinoText => ({ ar, en });
const who = (en: string, ar: string, job = text("Medical Rep", "مندوب طبي")): FinoWho => ({ href: "/employee-360/ZZ-1", job, name: text(en, ar) });
/** Everyone here is invented. */
const SHERIF = who("Sherif Adel", "شريف عادل");
const RANA = who("Rana Fawzy", "رنا فوزي");
const MONA = who("Mona Adel", "منى عادل", text("District Manager", "مديرة منطقة"));

const missed: DeductionRow = { code: "zz-1", days: ["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-07", "2026-12-08"], reason: text("Days with no record", "أيام من غير تسجيل"), state: "open", who: SHERIF };
const DEDUCTIONS: DeductionRow[] = [missed, { ...missed, code: "zz-2", days: [], reason: text("Loan", "سلفة"), state: "approved", who: RANA }, { ...missed, days: ["2026-12-09"], state: "cleared" }];

const CLAIM: WaitingClaim = {
  amount: 640,
  checks: [
    { answer: "pass", key: "arrival_photo", sentence: "The arrival photo is there." },
    { answer: "fail", key: "departure_photo", sentence: "There is no photo of leaving." },
    { answer: "unknown", key: "distance", sentence: "The road distance could not be measured." },
  ],
  code: "101",
  days: 12,
  end: "2026-12-14",
  place: "Aswan",
  ready: false,
  start: "2026-12-13",
  who: SHERIF,
};
const READY: WaitingClaim = { ...CLAIM, checks: CLAIM.checks.slice(0, 1), code: "102", days: 0, end: "2026-12-28", place: null, ready: true, start: "2026-12-28", who: RANA };
const UNCHECKED: WaitingClaim = { ...CLAIM, checks: CLAIM.checks.slice(2), code: "103" };
const claims = (list: WaitingClaim[], notRead: boolean) => claimsAnswer({ claims: list, href, notRead, overWeek: list.filter((claim) => claim.days > 7).length, today, value: list.reduce((sum, claim) => sum + claim.amount, 0) });

const REPORT: CoachReport = { coach: MONA.name, code: "zz-1", day: "2026-09-09", read: false, score: 71.4, who: SHERIF, zone: "yellow_zone" };
const OLDER: CoachReport = { ...REPORT, day: "2026-05-02", read: true, score: 66, zone: null };

const TEAM: BirdTeam = { code: "ZZ-3", first: { name: SHERIF.name, points: 640 }, last: RANA.name, manager: MONA.name };
const birds = (teams: BirdTeam[]) => birdsAnswer({ from: "2026-12-16", href, lastFrom: "2026-12-01", lastTo: "2026-12-15", teams, to: "2026-12-31", today });

const FIGURES = { am: 1.6, coverage: 74, frequency: 61, pharmacies: 2.5, pm: 8.2 };
const TARGETS = { am: 2, coverage: 80, pm: 10 };
const REP: KpiRep = { ...FIGURES, amNotAsked: false, area: "Giza", hrId: "zz-1", name: SHERIF.name, noVisits: false, tooNew: false };
const PER_DAY = { 1: text("AM · PM · pharmacies a day", "AM · PM · صيدليات في اليوم") };
const teams = (list: Parameters<typeof kpiTeamsAnswer>[0]["teams"]) =>
  onThisSide(kpiTeamsAnswer({ all: FIGURES, holidaysRead: true, href, month, targets: TARGETS, teams: list, today }), { cols: [0, [2, 3, 4], 5, 6], heads: PER_DAY, keys: [["ksum", "zkpi:t:"]], next: ["zrank"], num: [1, 2, 3] });

const RANK: RankRow = { area: "Giza", code: "zz-1", company: 1, line: "CNS", name: SHERIF.name, place: 1, score: 88.3, title: text("Falcon", "صقر") };
const ranks = (rows: RankRow[]) => onThisSide(ranksAnswer({ href, month, rows, today }), { cols: [0, 2, 4, 5], keys: [["krank", "zrank:"]], next: ["zbird"], num: [2, 3] });

export const DRAWN: Record<string, FinoAnswer[]> = {
  zadr: [
    safetyAnswer({ href, rows: [{ due: "2026-12-20", sent: "2026-12-05", serious: true, state: "under_assessment", who: SHERIF.name }, { due: null, sent: "2026-11-01", serious: false, state: "closed", who: RANA.name }], today, total: 2 }),
    safetyAnswer({ href, rows: [], today, total: 0 }),
  ],
  zbird: [birds([TEAM, { ...TEAM, code: "ZZ-4", first: null, last: null, manager: RANA.name }]), birds([])],
  zcen: [
    travellersAnswer({ href, month, people: [{ approved: 1, code: "zz-1", rejected: 0, waiting: 2, who: SHERIF }, { approved: 0, code: "zz-2", rejected: 1, waiting: 0, who: RANA }], today, value: 1840.5 }),
    travellersAnswer({ href, month, people: [], today, value: 0 }),
    tripsOfAnswer({ href, month, today, trips: [{ amount: 640, day: "2026-12-13", place: "Aswan", state: "waiting" }, { amount: 300, day: "2026-12-02", place: null, state: "rejected" }], who: SHERIF }),
  ],
  zchq: [
    chequesAnswer({ href, payees: 120, rows: [{ line: "CNS", what: "sales", when: text("November", "نوفمبر"), who: SHERIF }, { line: null, what: "birds", when: text("1 to 15 December", "1 إلى 15 ديسمبر"), who: RANA }], today }),
    chequesAnswer({ href, payees: 120, rows: [], today }),
  ],
  zcoa: [evaluationsAnswer({ href, left: 40, reports: [REPORT, OLDER], today }), evaluationsAnswer({ href, left: 0, reports: [], today }), evaluationsOfAnswer({ href, reports: [REPORT, OLDER], today, who: SHERIF }), evaluationsOfAnswer({ href, reports: [REPORT], today, who: SHERIF })],
  zcoan: [
    coachingYearAnswer({ average: 74, href, reps: [{ before: 66, code: "zz-1", day: "2026-09-09", score: 71.4, who: SHERIF, zone: "yellow_zone" }, { before: null, code: "zz-2", day: "2026-09-02", score: 91, who: RANA, zone: "excellence_zone" }], today, weakest: [{ label: "Pre-Call Planning", percent: 52 }, { label: "Product Knowledge", percent: 60 }], year: "2026" }),
    coachingYearAnswer({ average: 0, href, reps: [], today, weakest: [], year: "2026" }),
    skillsOfAnswer({ day: "2026-09-09", href, score: 71.4, skills: [{ label: "Product Knowledge", percent: 60 }, { label: "Something new", percent: 40 }], today, who: SHERIF }),
    skillsOfAnswer({ day: "2026-09-09", href, score: 71.4, skills: [], today, who: SHERIF }),
  ],
  zcoar: [archivedAnswer({ href, rows: [{ area: "Giza", day: "2025-03-04", score: 70.2, who: SHERIF }, { area: null, day: null, score: null, who: RANA }], today }), archivedAnswer({ href, rows: [], today })],
  zcop: [
    copilotAnswer({ href, runs: [{ asked: 3, code: "run-1", month: "2026-06", people: 110, state: "drafted" }, { asked: 0, code: "run-2", month: "2026-05", people: 0, state: "cancelled" }], today }),
    copilotAnswer({ href, runs: [{ asked: 1, code: "run-3", month, people: 110, state: "negotiating" }], today }),
    copilotAnswer({ href, runs: [], today }),
    copilotMonthAnswer({ href, month: "2026-06", rows: [{ answered: false, rule: "big_change", who: SHERIF }, { answered: true, rule: "a new rule", who: RANA }], today }),
  ],
  zdas: [
    tripMonthsAnswer({ href, months: [{ amount: 5200, month: "2026-11", trips: 9, waiting: 0 }, { amount: 640, month, trips: 1, waiting: 1 }], today }),
    tripMonthsAnswer({ href, months: [], today }),
    tripMonthAnswer({ href, month, people: [{ last: "2026-12-13", trips: 3, waiting: 1, who: SHERIF }, { last: null, trips: 1, waiting: 0, who: RANA }], today }),
  ],
  zday: [
    foundDaysAnswer({ href, rows: [{ days: missed.days, half: ["2026-12-02"], reason: missed.reason, who: SHERIF }, { days: ["2026-12-20"], half: [], reason: text("CRM", "الـ CRM"), who: RANA }], through: "2026-12-27", today }),
    foundDaysAnswer({ href, rows: [], through: "2026-12-27", today }),
  ],
  zded: [
    deductionsAnswer({ before: { flagged: 1, month: "2026-11", rows: [{ ...missed, days: ["2026-11-08"] }] }, href, month, rows: DEDUCTIONS, today }),
    deductionsAnswer({ before: { flagged: 0, month: "2026-11", rows: [] }, href, month, rows: [], today }),
    deductionsAnswer({ before: { flagged: 0, month: "2026-11", rows: [] }, href, month, rows: DEDUCTIONS.slice(2), today }),
    deductionsOfAnswer({ href, months: [month, "2026-11"], rows: DEDUCTIONS.map((row) => ({ ...row, month })), today, who: SHERIF }),
  ],
  zexp: [claims([CLAIM, UNCHECKED, READY], true), claims([], false), claimAnswer({ claim: CLAIM, href, today }), claimAnswer({ claim: READY, href, today })],
  zfin: [
    financeAnswer({ files: [{ at: "2026-12-27", byFinance: true, file: "finance_sheet", part: "part1", who: RANA.name }, { at: "2026-12-26", byFinance: false, file: "new", part: null, who: SHERIF.name }], full: false, hasRun: true, href, month, part1: true, published: false, today }),
    financeAnswer({ files: [], full: false, hasRun: false, href, month, part1: false, published: false, today }),
    financeAnswer({ files: [], full: true, hasRun: true, href, month, part1: true, published: true, today }),
  ],
  zhold: [
    holdAnswer({ before: [{ deferredTo: "2027-01", month: "2026-10", reason: null, who: MONA }], href, month, now: [{ deferredTo: null, month, reason: "111", who: SHERIF }, { deferredTo: null, month, reason: null, who: RANA }, { deferredTo: null, month, reason: "Owes 12,500", who: MONA }], today }),
    holdAnswer({ before: [], href, month, now: [], today }),
    holdAnswer({ before: [], href, month: null, now: [], today }),
  ],
  zin: [
    movesAnswer({ before: 128, draft: true, href, month, noBaseline: false, now: 126, people: [{ day: "2026-12-06", kind: "joined", who: SHERIF }, { day: null, kind: "gone", who: RANA }, { day: "2026-11-30", kind: "left", who: MONA }], today }),
    movesAnswer({ before: 126, draft: false, href, month, noBaseline: false, now: 126, people: [], today }),
    movesAnswer({ before: 0, draft: true, href, month, noBaseline: true, now: 126, people: [], today }),
  ],
  zins: [
    insuranceAnswer({ active: 123, href, people: [{ joined: "2026-12-06", notOurs: false, who: SHERIF }, { joined: null, notOurs: true, who: RANA }], today }),
    insuranceAnswer({ active: 123, href, people: [], today }),
  ],
  zkpi: [
    teams([{ ...FIGURES, code: "Giza|Mona Adel", manager: MONA.name, place: "Giza · CNS" }]),
    teams([]),
    onThisSide(kpiTeamAnswer({ all: FIGURES, href, manager: MONA.name, month, reps: [REP, { ...REP, amNotAsked: true, hrId: "zz-2", name: RANA.name, tooNew: true }], targets: TARGETS, today }), { cols: [0, [2, 3, 4], 5, 6], heads: PER_DAY, keys: [["kcall", "zkpi:r:"]], next: ["zkpi"], num: [1, 2, 3] }),
    onThisSide(repVisitedAnswer({ customers: [{ grade: "A", lastVisit: "2026-12-20", name: "Dr Samy Fouad", speciality: "Neurology", visits: 3 }], href, month, notVisited: 4, rep: REP, targets: TARGETS, today }), { cols: [0, 1, 3, 4], next: ["zkpi"], num: [2], page: ["KPIs", href] }),
  ],
  zmile: [
    milestonesAnswer({ days: 30, href, rows: [{ label: "1 year", on: today, printed: false, spec: "1y", who: SHERIF }, { label: "2nd birthday", on: "2027-01-04", printed: true, spec: "b2", who: RANA }, { label: "3 months", on: "2027-01-06", printed: false, spec: "3m", who: MONA }], today }),
    milestonesAnswer({ days: 30, href, rows: [], today }),
  ],
  zmon: [
    monthsAnswer({ href, months: [{ at: null, by: null, month, state: "draft" }, { at: "2026-11-27", by: MONA.name, month: "2026-11", state: "published" }, { at: "2026-10-27", by: MONA.name, month: "2026-10", state: "closed" }], today }),
    monthsAnswer({ href, months: [], today }),
  ],
  zmyr: [
    { ...myReportsAnswer({ href, rows: [{ due: "2027-01-10", medicines: "Dopaminect", sent: "2026-12-20", state: "received" }], today, total: 1 }), next: ["zadr"] },
    { ...myReportsAnswer({ href, rows: [], today, total: 0 }), next: ["zadr"] },
  ],
  zpay: [
    reportAnswer({ before: { month: "2026-10", people: 121 }, href, month: "2026-11", people: 117, rows: [{ day: "2026-11-02", held: false, isNew: true, who: SHERIF }, { day: null, held: true, isNew: false, who: RANA }, { day: null, held: false, isNew: false, who: MONA }], today, warnings: 1 }),
    reportAnswer({ before: null, href, month: null, people: 0, rows: [], today, warnings: 0 }),
  ],
  zpol: [
    policyAnswer({ href, petrol: { matching: 1.98, now: 24.5, since: "2026-12-05", whenSet: 22.25 }, rules: [{ day: 200, job: "Medical Rep", km: 1.8, minimumKm: 40, night: 500 }, { day: 300, job: "National Sales Manager", km: 1.8, minimumKm: 40, night: 700 }], today }),
    policyAnswer({ href, petrol: null, rules: [], today }),
  ],
  zrank: [ranks([RANK, { ...RANK, area: null, code: "zz-2", company: null, line: null, name: RANA.name, place: null, score: null }]), ranks([]), { ...rankOfRepAnswer({ all: 60, href, lineAll: 20, measures: [{ key: "coverage", label: "Coverage", score: 74 }], month, row: RANK, today }), next: ["zrank"] }],
  zrel: [
    releasedAnswer({ href, lines: 3, rows: [{ days: ["2026-12-01", "2026-12-02"], dispute: "open", reason: missed.reason, releasedOn: "2026-12-10", who: SHERIF }, { days: ["2026-12-04"], dispute: "none", reason: missed.reason, releasedOn: "2026-12-11", who: RANA }], today }),
    releasedAnswer({ href, lines: 0, rows: [], today }),
  ],
  zreq: [
    requestsAnswer({ href, rows: [{ day: "2026-12-13", days: 12, missing: ["arrival", "leaving"], who: SHERIF }, { day: "2026-12-27", days: 1, missing: ["visits"], who: RANA }], today, whole: 5 }),
    requestsAnswer({ href, rows: [], today, whole: 0 }),
    requestsAnswer({ href, rows: [], today, whole: 2 }),
  ],
  zrun: [
    runAnswer({ href, lastOut: { at: "2026-11-27", month: "2026-11" }, month, run: { publishedAt: null, state: "part2", steps: [{ done: { at: "2026-12-27", by: MONA.name }, key: "p1_new_hires", part: "part1" }, { done: { at: "2026-12-27", by: null }, key: "p1_holds", part: "part1" }, { done: null, key: "p2_expenses", part: "part2" }] }, today }),
    runAnswer({ href, lastOut: null, month, run: { publishedAt: null, state: "part1", steps: [{ done: null, key: "p1_crm", part: "part1" }, { done: null, key: "p2_crm", part: "part2" }] }, today }),
    runAnswer({ href, lastOut: null, month, run: { publishedAt: "2026-12-27", state: "published", steps: [] }, today }),
    runAnswer({ href, lastOut: null, month, run: { publishedAt: null, state: "ready", steps: [] }, today }),
    runAnswer({ href, lastOut: { at: "2026-11-27", month: "2026-11" }, month, run: null, today }),
  ],
  zslip: [
    noPayslipAnswer({ href, month: "2026-11", out: 117, people: [{ held: true, reason: "form 6", who: SHERIF }, { held: false, reason: null, who: RANA }], thisMonth: month, today }),
    noPayslipAnswer({ href, month: null, out: 0, people: [], thisMonth: null, today }),
    noPayslipAnswer({ href, month: "2026-11", out: 117, people: [], thisMonth: null, today }),
  ],
  zspot: [
    spotlightAnswer({ href, month: "2026-11", of: 60, rows: [{ achievement: 131.24, area: "Giza", line: "CNS", who: SHERIF }, { achievement: 118, area: "Helwan-Maadi", line: null, who: RANA }], today }),
    spotlightAnswer({ href, month: null, of: 0, rows: [], today }),
  ],
  zup: [
    uploadsAnswer({ files: [{ approved: 40, from: "2026-05-01", name: "Outstation May 2026", on: "2026-06-04", to: "2026-05-31", trips: 42 }, { approved: 3, from: null, name: "Old trips", on: "2026-05-04", to: null, trips: 3 }], href, today }),
    uploadsAnswer({ files: [], href, today }),
  ],
};
