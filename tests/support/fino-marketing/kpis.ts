/** Fino's answers about the reps in the field, drawn with made-up people: a full one, an empty one, and what a press opens. */
import * as kpis from "@/lib/fino/marketing/kpis-answers";
import type { FinoAnswer, FinoText } from "@/lib/fino/types";

const TODAY = "2026-12-28";
const href = "/x";
const month = "2026-12";
const name = (en: string, ar: string): FinoText => ({ ar, en });
const SHERIF = name("Sherif Adel", "شريف عادل");
const RANA = name("Rana Fawzy", "رنا فوزي");
const MONA = name("Mona Adel", "منى عادل");
const HANY = name("Hany Samir", "هاني سمير");
const targets = { am: 2, coverage: 95, pm: 10 };
const some = { am: 1.6, coverage: 81, frequency: 35, pharmacies: 0.5, pm: 7.27 };
const none = { am: null, coverage: null, frequency: null, pharmacies: null, pm: null };
const rep: kpis.KpiRep = { ...some, amNotAsked: false, area: "Minia 1", hrId: "zz-9", name: SHERIF, noVisits: false, tooNew: false };
const reps: kpis.KpiRep[] = [
  rep,
  { ...rep, am: null, amNotAsked: true, hrId: "zz-8", name: RANA, pm: 4.2 },
  { ...rep, ...none, area: null, hrId: "zz-7", name: MONA, noVisits: true },
  { ...rep, am: 0.5, hrId: null, name: HANY, tooNew: true },
];
const high: kpis.HighCustomer = { area: "Minia 1", brick: "سمالوط", grade: "A", lastVisit: "2026-11-02", name: "د سامي فؤاد", products: [{ family: "Ivyronc", rx: 26 }, { family: "Guamusin", rx: 18 }], rep: SHERIF, rx: 26, speciality: "Pediatrics" };
const low: kpis.LowCustomer = { area: "Minia 1", boxes: 0, code: "c1", family: "Ivyronc", month: "2026-11", name: "د سامي فؤاد", rep: SHERIF, rx: 26 };
const listed: kpis.ListedCustomer = { brick: "سمالوط", grade: "A", lastVisit: "2026-12-20", list: "PM", name: "د سامي فؤاد", speciality: "Pediatrics" };
const span = { from: "2026-12-16", to: "2026-12-31" };
const ranked: kpis.RankRow = { area: "Minia 1", code: "zz9", company: 1, line: "Pedia", name: SHERIF, place: 1, score: 93.47, title: name("Colonel", "عقيد") };

export const DRAWN: Record<string, FinoAnswer[]> = {
  kbird: [
    kpis.earlyBirdsAnswer({ ...span, districts: [{ code: "ZZ-1", leader: { area: "Minia 1", name: SHERIF, points: 555, start: 635 }, manager: HANY }, { code: "ZZ-2", leader: null, manager: MONA }], href, today: TODAY }),
    kpis.earlyBirdsAnswer({ ...span, districts: [], href, today: TODAY }),
    kpis.birdDistrictAnswer({ ...span, href, manager: HANY, reps: [{ area: "Minia 1", code: "ZZ-1|zz9", name: SHERIF, points: 555, ranked: true, start: 635, wins: 5 }, { area: null, code: "ZZ-1|zz8", name: RANA, points: 0, ranked: false, start: null, wins: 0 }], today: TODAY }),
    kpis.birdDistrictAnswer({ ...span, href, manager: HANY, reps: [], today: TODAY }),
  ],
  kcall: [
    kpis.callRateAnswer({ all: some, holidaysRead: true, href, month, reps, targets, today: TODAY }),
    kpis.callRateAnswer({ all: none, holidaysRead: false, href, month, reps: [], targets, today: TODAY }),
    kpis.repVisitedAnswer({ customers: [{ grade: "A", lastVisit: "2026-12-20", name: "د سامي فؤاد", speciality: "Pediatrics", visits: 3 }, { grade: null, lastVisit: "2026-12-02", name: null, speciality: null, visits: 1 }], href, month, notVisited: 4, rep, targets, today: TODAY }),
    kpis.repVisitedAnswer({ customers: [], href, month, notVisited: 0, rep: reps[2], targets, today: TODAY }),
  ],
  khigh: [
    kpis.highNotVisitedAnswer({ all: 40, customers: [high, { ...high, brick: null, lastVisit: null, name: "منى عادل" }], days: 30, href, today: TODAY }),
    kpis.highNotVisitedAnswer({ all: 40, customers: [], days: 30, href, today: TODAY }),
    kpis.highNotVisitedAnswer({ all: 0, customers: [], days: 30, href, today: TODAY }),
  ],
  klist: [
    kpis.repsListAnswer({ href, reps: [{ am: 12, area: "Minia 1", code: "hr:zz-9", manager: HANY, name: SHERIF, pharmacies: 8, pm: 99 }, { am: 0, area: "", code: "hr:zz-8", manager: null, name: RANA, pharmacies: 0, pm: 0 }] }),
    kpis.repsListAnswer({ href, reps: [] }),
    kpis.customerListAnswer({ customers: [listed, { ...listed, brick: null, grade: null, lastVisit: null, list: "Pharmacy", name: "صيدلية النور" }, { ...listed, grade: null, list: "AM", name: "مستشفى السلام", speciality: null }], href, month, next: ["klist"], owner: SHERIF, read: true, today: TODAY, vacant: false }),
    kpis.customerListAnswer({ customers: [], href, month, next: ["klist"], owner: SHERIF, read: false, today: TODAY, vacant: false }),
  ],
  kpot: [
    kpis.potentialRepsAnswer({ href, reps: [{ area: "Minia 1", code: "SEAT-1", filled: 85, line: "Pedia", name: SHERIF, ready: 2, started: 1, untouched: 5 }, { area: "Minia 2", code: "SEAT-2", filled: 60, line: "Pedia", name: RANA, ready: 0, started: 0, untouched: 0 }], vacant: 1 }),
    kpis.potentialRepsAnswer({ href, reps: [], vacant: 0 }),
    kpis.potentialRepAnswer({ customers: [{ name: "د سامي فؤاد", pharmacies: ["صيدلية النور"], potential: [{ family: "Ivyronc", rx: 26 }], stage: "filled" }, { name: "منى عادل", pharmacies: [], potential: [], stage: "untouched" }], href, rep: SHERIF }),
    kpis.potentialRepAnswer({ customers: [], href, rep: SHERIF }),
  ],
  kpros: [
    kpis.prospectsAnswer({ href, regions: [{ clinics: 7, code: "SEAT-1", doctors: 12, hospitals: 3, manager: HANY, name: "Giza · Pedia" }, { clinics: 0, code: "SEAT-2", doctors: 0, hospitals: 0, manager: null, name: "Cairo · Pedia" }] }),
    kpis.prospectsAnswer({ href, regions: [] }),
    kpis.prospectRegionAnswer({ href, places: [{ area: "Giza 1", brick: "الدقي", kind: "doctor", name: "د سامي فؤاد", phone: "0100 000 0000", speciality: "ENT" }, { area: null, brick: null, kind: "hospital", name: "مستشفى السلام", phone: null, speciality: null }], region: "Giza · Pedia", unstated: 1 }),
    kpis.prospectRegionAnswer({ href, places: [], region: "Cairo · Pedia", unstated: 0 }),
  ],
  kpsal: [
    kpis.lowSalesAnswer({ href, noCode: 1, notClosed: 0, product: null, rows: [low, { ...low, boxes: 2.54, code: "c2", name: "منى عادل" }, { ...low, boxes: 30, code: "c3", name: "هاني سمير" }], today: TODAY }),
    kpis.lowSalesAnswer({ href, noCode: 0, notClosed: 3, product: null, rows: [], today: TODAY }),
    kpis.customerSalesAnswer({ area: "Minia 1", href, month: "2026-11", name: "د سامي فؤاد", products: [{ boxes: 2.54, family: "Ivyronc", rx: 26 }], rep: SHERIF, shops: [{ boxes: [{ family: "Ivyronc", units: 2.54 }], name: "صيدلية النور", shared: 2, state: "bought" }, { boxes: [], name: "صيدلية السلام", shared: 0, state: "none" }, { boxes: [], name: "صيدلية الشفا", shared: 0, state: "no-code" }], today: TODAY }),
  ],
  kpsum: [
    kpis.productReachAnswer({ href, products: [{ boxes: 1053, customers: 1670, family: "Ivyronc", month: "2026-11", percent: 6.42, previous: { boxes: 1880, month: "2026-10" }, target: 16404 }, { boxes: 297, customers: 858, family: "Guamusin", month: "2026-11", percent: 4.36, previous: null, target: 6809 }], today: TODAY }),
    kpis.productReachAnswer({ href, products: [{ boxes: 0, customers: 5, family: "Ivyronc", month: null, percent: null, previous: null, target: 40 }], today: TODAY }),
    kpis.productReachAnswer({ href, products: [], today: TODAY }),
    kpis.lowSalesAnswer({ href, noCode: 0, notClosed: 0, product: "Ivyronc", rows: [{ ...low, boxes: 4 }, { ...low, boxes: 5, code: "c2", month: "2026-10", name: "منى عادل" }], today: TODAY }),
  ],
  krange: [
    kpis.rangesAnswer({ href, products: [{ counts: [262, 460, 563, 385, 262], family: "Ivyronc", line: "Pedia" }, { counts: [3, 1, 0, 0, 0], family: "Guamusin", line: "Pedia" }], vacant: 2 }),
    kpis.rangesAnswer({ href, products: [], vacant: 0 }),
    kpis.productCustomersAnswer({ customers: [high, { ...high, lastVisit: null, name: "منى عادل", rx: 40, speciality: null }], family: "Ivyronc", href, today: TODAY }),
    kpis.productCustomersAnswer({ customers: [], family: "Guamusin", href, today: TODAY }),
  ],
  krank: [
    kpis.ranksAnswer({ href, month, rows: [ranked, { ...ranked, code: "zz8", company: 5, line: "CNS", name: RANA, score: 80 }, { ...ranked, area: null, code: "zz7", company: null, name: MONA, place: null, score: null }], today: TODAY }),
    kpis.ranksAnswer({ href, month: null, rows: [], today: TODAY }),
    kpis.rankOfRepAnswer({ all: 84, href, lineAll: 26, measures: [{ key: "coverage", label: "Coverage", score: 100 }, { key: "pmCallRate", label: "PM call rate", score: 71 }], month, row: ranked, today: TODAY }),
    kpis.rankOfRepAnswer({ all: 84, href, lineAll: 26, measures: [], month, row: { ...ranked, company: null, place: null, score: null }, today: TODAY }),
  ],
  kstart: [
    kpis.startsAnswer({ day: TODAY, href, reps: [{ area: "Minia 1", code: "ZZ-1|zz9", manager: HANY, name: SHERIF, start: 545 }, { area: null, code: "ZZ-1|zz8", manager: HANY, name: RANA, start: 700 }, { area: "Minia 2", code: "ZZ-1|zz7", manager: HANY, name: MONA, start: null }], today: TODAY }),
    kpis.startsAnswer({ day: null, href, reps: [], today: TODAY }),
    kpis.startsAnswer({ day: "2026-12-27", href, reps: [{ area: "Minia 1", code: "ZZ-1|zz9", manager: HANY, name: SHERIF, start: 545 }], today: TODAY }),
    kpis.repStartsAnswer({ ...span, days: [{ day: "2026-12-27", expected: true, start: 636, won: true }, { day: TODAY, expected: true, start: null, won: false }, { day: "2026-12-25", expected: false, start: null, won: false }], href, name: SHERIF, start: 635, today: TODAY }),
  ],
  ksum: [
    kpis.kpiTeamsAnswer({ all: some, holidaysRead: false, href, month, targets, teams: [{ ...some, code: "Giza|Hany Samir", manager: HANY, place: "Giza · Pedia" }, { ...none, code: "Cairo|No manager recorded", manager: null, place: "Cairo · Pedia" }], today: TODAY }),
    kpis.kpiTeamsAnswer({ all: none, holidaysRead: true, href, month, targets, teams: [], today: TODAY }),
    kpis.kpiTeamAnswer({ all: some, href, manager: HANY, month, reps, targets, today: TODAY }),
  ],
  kvac: [
    kpis.vacantListsAnswer({ areas: [{ am: 4, area: "Behira 2", code: "SEAT-1", last: SHERIF, line: "Pedia", pharmacies: 0, pm: 160, region: "Alex", until: "2026-12-02" }, { am: 0, area: "Cairo 4", code: "SEAT-2", last: null, line: "Pedia", pharmacies: 0, pm: 0, region: null, until: null }], href, today: TODAY }),
    kpis.vacantListsAnswer({ areas: [], href, today: TODAY }),
    kpis.customerListAnswer({ customers: [{ ...listed, lastVisit: null }], href, month, next: ["kvac"], owner: name("Behira 2, Pedia", "Behira 2، Pedia"), read: true, today: TODAY, vacant: true }),
  ],
};
