import assert from "node:assert/strict";

import type { AccessContext, PhoenixRole } from "@/lib/auth/permissions.ts";
import { createAccessContext } from "@/lib/auth/permissions.ts";
import { isPortalShellRole } from "@/lib/auth/portal-shell-roles.ts";
import { FINO_SEATS, finoIsOnFor, finoKeeps } from "@/lib/fino/access.ts";
import { probationAnswer, type FinoWho } from "@/lib/fino/answers.ts";
import * as field from "@/lib/fino/field-answers.ts";
import { readCrmQueues } from "@/lib/fino/field-sources.ts";
import { isAnswer, rankQuestions } from "@/lib/fino/match.ts";
import * as office from "@/lib/fino/office-answers.ts";
import { FINO_QUESTIONS, type FinoLine } from "@/lib/fino/questions.ts";
import * as closing from "@/lib/fino/closing-answers.ts";
import * as sales from "@/lib/fino/sales-answers.ts";
import * as team from "@/lib/fino/team-answers.ts";
import { answerFinoQuestion, startFinoFor } from "@/lib/fino/service.ts";
import type { FinoAnswer } from "@/lib/fino/types.ts";
import { clockText } from "@/lib/fino/words.ts";
import { forgetPhoenixCrmConfig } from "@/lib/phoenix-crm/server/settings.ts";

import { withPostgrestStandIn, writesTo } from "./support/postgrest-stand-in.ts";

/**
 * FINO'S QUESTIONS FOR EVERY JOB (owner, 28 Dec 2026: "Build the 16 jobs"; .claude/rules/fino.md).
 *
 * What this pins: every question has a page on the side of Phoenix its seat works on, and both languages; a seat is
 * offered its own questions and no other seat's; a page that names its readers one by one stays theirs; and no answer
 * writes pay, adds AM to PM, or says "nothing" about what it could not read.
 *
 * Everyone here is invented.
 */

const TODAY = "2026-12-28";
const text = (value: string) => ({ ar: value, en: value });
const who = (name: string): FinoWho => ({ href: null, job: text("Medical Representative"), name: text(name) });
const said = (answer: FinoAnswer) => JSON.stringify([answer.en, answer.ar, answer.after, answer.source]);
const QUESTIONS: readonly FinoLine[] = FINO_QUESTIONS;

function testEveryQuestionHasItsPage() {
  const ids = QUESTIONS.map((question) => question.id);
  assert.equal(new Set(ids).size, ids.length, "two questions share an id");
  for (const question of QUESTIONS) {
    assert.ok(question.t.trim() && question.ar.trim() && question.k.trim() && question.p.trim(), `${question.id} is missing a word`);
    assert.ok(question.admin !== null || question.portal !== null, `${question.id} has no page`);
    for (const role of question.seats ?? []) {
      const page = isPortalShellRole(role) ? question.portal : question.admin;
      assert.ok(page !== null, `${question.id} is ${role}'s own question, and ${role} has no such page`);
    }
  }
}

/** All 16 jobs, on the owner's word (28 Dec 2026): nobody has questions and no Fino, or Fino and no questions. */
function testEveryJobIsOpen() {
  const asked = new Set(QUESTIONS.flatMap((question) => question.seats ?? []));
  assert.deepEqual([...FINO_SEATS].sort(), [...asked].sort());
  const as = (role: PhoenixRole, over: Partial<AccessContext> = {}) => finoIsOnFor({ ...createAccessContext({ hrId: "ZZ-1", loginId: "someone", role, source: "session" }), ...over });
  for (const role of FINO_SEATS) {
    assert.equal(as(role), true, `${role} was opened`);
    assert.equal(as(role, { testPersona: { hrId: "ZZ-1" } as unknown as AccessContext["testPersona"] }), false, "never a test account");
    assert.equal(as(role, { hrId: null }), false, "never an account with no employee");
  }
}

const person = (hr_id: string) => ({ au_status: "Active", employment_status: "Active", full_name: "Karim Adel", gender: "Male", hr_id, job_title: "Manager", name_ar: "كريم عادل", status: "Active" });

async function offered(role: PhoenixRole, hrId: string, over: Partial<AccessContext> = {}): Promise<{ job: string[]; more: string[] }> {
  let start: Awaited<ReturnType<typeof startFinoFor>> | undefined;
  await withPostgrestStandIn({ tables: { employees: [person(hrId)], fino_people: [] } }, async () => {
    start = await startFinoFor({ ...createAccessContext({ hrId, loginId: "someone", role, source: "session" }), ...over });
  });
  const of = (section: string) => start!.questions.filter((question) => question.section === section).map((question) => question.id);
  return { job: of("job"), more: of("more") };
}

/**
 * The questions about a territory need one, so with an empty database they are not here.
 * `true`: the list only begins so. The rest is in tests/fino-marketing.test.ts and tests/fino-hr.test.ts, against the whole menu of the seat.
 */
const OFFERED: Array<[PhoenixRole, string, string, true?]> = [
  ["CEO", "ZZ-1", "inb dist best close smon sprod sarea buy stopped less count vacc unpaid mgrleave left1 zline"],
  ["Finance Manager", "ZZ-1", "inb fstop dow dosum leaving"],
  ["Finance Manager", "B-185", "inb fstop dow dosum owe leaving"],
  ["HR Resourcing", "ZZ-1", "ycal newh yrem yeve ypri yplc yme ymyx ymyf iv scr offers papers mcv", true],
  ["Training Manager", "ZZ-1", "nocoach needs survey tprob rach"],
  ["Product Manager", "ZZ-1", "inc stock pclose smon sprod sarea buy stopped less dry count wait mreq roi trial recall", true],
  ["Medical Rep", "ZZ-1", "bell freq kpi tar inc stock rank rec smon buy stopped less dry"],
  ["Employee", "ZZ-1", ""],
  ["Manager", "ZZ-1", ""],
  ["Manager", "A-3", "signed sheet"],
  ["Manager", "AB", "order lots"],
];

async function testEachSeatHasItsOwnQuestions() {
  const seen: string[] = [];
  for (const [role, hrId, expected, begins] of OFFERED) {
    const { job, more } = await offered(role, hrId);
    seen.push(`${role} ${hrId}: ${(begins ? job.slice(0, expected.split(" ").length) : job).join(" ")}`);
    assert.deepEqual(more, [], `${role} is offered the questions of another job`);
  }
  assert.deepEqual(seen, OFFERED.map(([role, hrId, expected]) => `${role} ${hrId}: ${expected}`));
}

const status = (code: number) => (error: unknown) => (error as { status?: number }).status === code;

/** Pages that name their readers, and the silent report the managers in it must never learn of. */
async function testNobodyReachesAnotherSeat() {
  await withPostgrestStandIn({ tables: { employees: [person("ZZ-1")] } }, async () => {
    const as = (role: PhoenixRole, hrId = "ZZ-1") => createAccessContext({ hrId, loginId: "someone", role, source: "session" });
    for (const [role, id] of [
      ["District Manager", "mcv"],
      ["Regional Manager", "mcv"],
      ["Marketing Manager", "unpaid"],
      ["Medical Rep", "best"],
      ["Medical Rep", "far"],
      ["Medical Rep", "place"],
      ["Manager", "signed"],
      ["Manager", "order"],
      ["Employee", "lots"],
      ["HR Resourcing", "leaving"],
      ["HR Resourcing", "zrun"],
      ["HR Resourcing", "zday"],
      ["HR Resourcing", "yfin"],
      ["HR Resourcing", "gcv"],
      ["HR Resourcing", "eexit"],
      ["CEO", "zhold"],
      ["Finance Manager", "zrel"],
      ["District Manager", "yrev"],
      ["Financial Advisor", "dow"],
      ["Product Manager", "allreq"],
      ["Super Admin", "signed"],
    ] as Array<[PhoenixRole, string]>) {
      await assert.rejects(answerFinoQuestion(as(role), id), status(403), `${role} asked "${id}"`);
    }
    // A rep's list is for the field managers and the marketing seats, each inside their own scope: no other seat asks it, and a rep of another team is not there.
    for (const role of ["Medical Rep", "Training Manager", "HR Resourcing", "CEO"] as PhoenixRole[]) for (const list of team.REP_LISTS.filter((entry) => entry !== "sale")) {
      await assert.rejects(answerFinoQuestion(as(role), `@${team.repKey(list, "ZZ-9")}`), status(403), `${role} asked for a rep's "${list}"`);
    }
    // A customer is the rep's own, and typing an id by hand gives nobody else's.
    for (const role of ["Medical Rep", "District Manager", "Super Admin"] as PhoenixRole[]) {
      await assert.rejects(answerFinoQuestion(as(role), "@customer:1"), status(403), `${role} asked for a customer that is not on their list`);
    }
  });
}

/** The owner looks at a seat and hears what it will hear; nothing is kept in anybody's name. */
async function testViewAsSeatKeepsNothing() {
  const access = { ...createAccessContext({ hrId: "ZZ-1", loginId: "someone", role: "Training Manager", source: "session" }), seatView: { hrId: "ZZ-1" } as unknown as AccessContext["seatView"] };
  assert.equal(finoIsOnFor(access), true);
  assert.equal(finoIsOnFor({ ...access, testPersona: { hrId: "ZZ-1" } as unknown as AccessContext["testPersona"] }), false, "never a test account");
  assert.equal(finoKeeps(access), false);
  await withPostgrestStandIn({ tables: { employees: [person("ZZ-1")], fino_people: [] } }, async (seen) => {
    const start = await startFinoFor(access);
    assert.deepEqual([start.keeps, start.birthday, start.newYear, start.news.show, start.questions.some((question) => question.id === "news")], [false, false, null, false, false]);
    assert.deepEqual(writesTo(seen, "fino_people"), []);
    assert.ok(!seen.some((entry) => entry.table?.startsWith("fino_")), "his memory of a real person is not even read");
  });
  // An office seat has nobody in it.
  await withPostgrestStandIn({ tables: { employees: [person("ZZ-1")] } }, async () => {
    const empty = { ...createAccessContext({ hrId: null, loginId: "someone", role: "Finance Manager", source: "session" }), seatView: { hrId: null } as unknown as AccessContext["seatView"] };
    const start = await startFinoFor(empty);
    assert.equal(start.person.call.en, "Doctor");
    assert.ok(start.questions.length > 0 && start.questions.every((question) => question.section === "job"), "a seat has no leave balance of its own");
  });
}

/** The portal's frame hands Fino its own menu: the catalog would name a rep the pages kept from him ("Suspicious"). */
async function testThePortalIsNotNamedItsHiddenPages() {
  await withPostgrestStandIn({ tables: { employees: [person("ZZ-1")], fino_people: [] } }, async () => {
    const pages = async (role: PhoenixRole) => (await startFinoFor(createAccessContext({ hrId: "ZZ-1", loginId: "someone", role, source: "session" }))).pages;
    for (const role of ["Medical Rep", "District Manager", "Employee"] as PhoenixRole[]) assert.deepEqual(await pages(role), [], `${role} is sent a list of pages that is not their menu`);
    assert.ok((await pages("CEO")).length > 5, "the admin side has no other list");
  });
}

/** An acting manager holds a territory, so Phoenix CRM asks this phone for a fingerprint, and Fino never goes round it. */
async function testAClosedPhoneStaysClosed() {
  const seat = { area_name: "North 1", line_code: "AI", line_name: "Anti Infective", occupant_hr_id: "ZZ-1", region_name: "North" };
  const world = (lock_mode: string) => ({
    tables: {
      au_v_org_tree: [
        { ...seat, parent_seat_id: null, path: ["SEAT-D"], seat_id: "SEAT-D", seat_tier: "DM" },
        { ...seat, parent_seat_id: "SEAT-D", path: ["SEAT-D", "SEAT-R"], seat_id: "SEAT-R", seat_tier: "REP" },
      ],
      employees: [person("ZZ-1")],
      phoenix_crm_line_rollout: [{ line_code: "AI", opens_on: "2026-10-01" }],
      phoenix_crm_settings: [{ grade_targets: {}, id: 1, lock_exempt_hr_ids: [], lock_mode, lock_named_hr_ids: [], lock_two_phones_hr_ids: [] }],
    },
  });
  const access = createAccessContext({ hrId: "ZZ-1", loginId: "someone", role: "District Manager", source: "session" });
  const inWorld = async (lock: string, body: Parameters<typeof withPostgrestStandIn>[1]) => {
    forgetPhoenixCrmConfig();
    await withPostgrestStandIn(world(lock), body).finally(forgetPhoenixCrmConfig);
  };
  await inWorld("everyone", async (seen) => {
    const answer = await answerFinoQuestion(access, "clsa");
    assert.match(answer.en.h, /closed on this phone/, "class A customers were counted on a phone that is not open");
    assert.deepEqual((await readCrmQueues(access, "/x")).map((queue) => queue.count), [null], "what waits in Phoenix CRM is not known, and never an empty desk");
    assert.ok(!seen.some((entry) => /customer|visit|plan/.test(entry.table ?? entry.rpc ?? "")), "nothing of the field was read");
  });
  await inWorld("off", async () => {
    assert.equal((await readCrmQueues(access, "/x")).length, 4, "with the lock off, the four queues are asked");
    const answer = await answerFinoQuestion(access, "clsa").catch(() => null);
    assert.ok(!answer || !/closed on this phone/.test(answer.en.h));
  });
}

const CUSTOMER = { brick: "Maadi", grade: "A", lastVisit: null, list: "PM", name: "Dr Samy Fouad" };
const ORDER = { by: text("Sherif Adel"), pharmacy: "El Nour", since: "2026-12-01", step: "CEO", value: 1000 };

const TEAM_REP: team.FinoTeamRep = { area: "Maadi", hrId: "ZZ-9", name: text("Sherif Adel"), pct: 40, short: 7, tooNew: false };

const NOVEMBER = [{ line: "CNS", period: "2026-11" }];
const PART = (name: string, sales: number, target: number, extra: Partial<closing.ClosingPart> = {}): closing.ClosingPart => ({ achievement: target > 0 ? sales / target : null, cells: [text(name), "CNS"], name: text(name), sales, target, ...extra });
const PARTS = { href: "/x", lead: [text("Area"), text("Line")], next: ["smon"], page: "Sales vs Target", subject: text("Your areas"), today: TODAY, words: closing.PART.areas };
const SHOP = { area: "Maadi", before: 900, lastBought: "2026-10", name: "El Nour", now: 100, share: 0.2 };
const SHOPS = { behind: 3, count: 1, goods: text("CNS"), href: "/x", otherLines: ["Pedia"], page: "Source of Sales", period: "2026-11", pharmacies: [SHOP], today: TODAY, value: 900 };

/** Every answer with something in it and with nothing in it. */
const DRAWN: Record<string, FinoAnswer[]> = {
  allreq: [
    office.everyRequestAnswer({ href: "/x", steps: [{ cost: 5000, count: 2, oldestSent: "2026-12-01", step: text("Finance"), who: null }], today: TODAY }),
    office.everyRequestAnswer({ href: "/x", steps: [], today: TODAY }),
  ],
  clsa: [
    field.classAAnswer({ href: "/x", reps: [{ am: 3, area: "Maadi", classA: { am: 8, pm: 12 }, hrId: "ZZ-9", name: text("Sherif Adel"), pm: 4 }], today: TODAY, vacant: 1 }),
    field.classAAnswer({ href: "/x", reps: [], today: TODAY, vacant: 0 }),
  ],
  doc: [field.clinicsTodayAnswer({ customers: [{ ...CUSTOMER, windows: [{ end: 1320, start: 1080 }] }], href: "/x", today: TODAY }), field.clinicsTodayAnswer({ customers: [], href: "/x", today: TODAY })],
  dow: [
    office.ordersWaitingAnswer({ href: "/x", mine: true, orders: [ORDER], toBook: [ORDER, ORDER], today: TODAY }),
    office.ordersWaitingAnswer({ href: "/x", mine: false, orders: [], toBook: [ORDER], today: TODAY }),
    office.ordersWaitingAnswer({ href: "/x", mine: true, orders: [], toBook: [], today: TODAY }),
  ],
  dosum: [office.ordersMonthAnswer({ href: "/x", lines: [{ count: 3, line: "Pedia", value: 9000 }], month: "2026-12", today: TODAY, unbooked: { count: 1, value: 500 } }), office.ordersMonthAnswer({ href: "/x", lines: [], month: "2026-12", today: TODAY, unbooked: { count: 0, value: 0 } })],
  freq: [
    field.frequencyAnswer({
      customers: [{ asked: 3, grade: "A", lastVisit: "2026-12-10", made: 2, name: "Dr Samy Fouad", owed: 1 }, { asked: 2, grade: "B", lastVisit: null, made: 0, name: null, owed: 2 }],
      href: "/x",
      lift: { doctors: 1, pct: 80 },
      month: "2026-12",
      rep: null,
      summary: { judged: 5, notDue: 0, passing: 3, pct: 60, ungraded: 4 },
      today: TODAY,
      tooNew: false,
    }),
    field.frequencyAnswer({ customers: [], href: "/x", lift: null, month: "2026-12", rep: null, summary: { judged: 1, notDue: 2, passing: 1, pct: 100, ungraded: 0 }, today: TODAY, tooNew: true }),
  ],
  tfreq: [
    team.teamCustomersAnswer({ figure: 41, floor: null, href: "/x", list: "freq", month: "2026-12", noPlan: 1, reps: [TEAM_REP, { ...TEAM_REP, hrId: "ZZ-8", name: text("Rana Fawzy"), short: 20 }, { ...TEAM_REP, name: text("Hany Samir"), pct: 100, short: 0 }], today: TODAY }),
    team.teamCustomersAnswer({ figure: null, floor: null, href: "/x", list: "freq", month: "2026-12", noPlan: 3, reps: [], today: TODAY }),
    field.frequencyAnswer({
      customers: [{ asked: 3, grade: "A", lastVisit: null, made: 0, name: "Dr Samy Fouad", owed: 3 }],
      href: "/x",
      lift: { doctors: 2, pct: 70 },
      month: "2026-12",
      rep: { hrId: "ZZ-9", name: text("Sherif Adel") },
      summary: { judged: 2, notDue: 0, passing: 1, pct: 50, ungraded: 0 },
      today: TODAY,
      tooNew: false,
    }),
  ],
  tcov: [
    team.teamCustomersAnswer({ figure: 82, floor: 95, href: "/x", list: "cov", month: "2026-12", noPlan: 0, reps: [{ ...TEAM_REP, tooNew: true }], today: TODAY }),
    team.repCoverageAnswer({ customers: [{ brick: "Maadi", grade: "B", name: "Dr Mona Adel", planDates: ["2026-12-30"] }, { brick: null, grade: "C", name: "Dr Samy Fouad", planDates: ["2026-12-03", "2026-12-07"] }], hrId: "ZZ-9", href: "/x", month: "2026-12", pct: 80, planned: 10, rep: text("Sherif Adel"), today: TODAY }),
    team.repCoverageAnswer({ customers: [], hrId: "ZZ-9", href: "/x", month: "2026-12", pct: 100, planned: 1, rep: text("Sherif Adel"), today: TODAY }),
    team.repUnvisitedAnswer({ customers: [{ ...CUSTOMER, grade: "B" }, { ...CUSTOMER, list: "AM", name: "El Salam Hospital" }], hrId: "ZZ-9", href: "/x", rep: text("Sherif Adel"), today: TODAY, total: 30 }),
    team.repUnvisitedAnswer({ customers: [], hrId: "ZZ-9", href: "/x", rep: text("Sherif Adel"), today: TODAY, total: 30 }),
  ],
  fstop: [office.financeWaitingAnswer({ coming: 2, href: "/x", requests: [{ by: text("Sherif Adel"), cost: 4000, customer: "Dr Samy", days: 9 }], today: TODAY }), office.financeWaitingAnswer({ coming: null, href: "/x", requests: [], today: TODAY })],
  iv: [office.interviewsAnswer({ href: "/x", interviews: [{ candidate: "Mona Adel", date: TODAY, declined: false, done: false, job: text("Medical Representative"), place: null, platform: "zoom", start: 660 }], others: 1, today: TODAY }), office.interviewsAnswer({ href: "/x", interviews: [], others: 0, today: TODAY })],
  leaving: [office.leaversAnswer({ href: "/x", people: [{ approved: true, lastDay: "2026-12-31", who: who("Hany Samir") }, { approved: false, lastDay: "2026-12-10", who: who("Rana Fawzy") }], today: TODAY }), office.leaversAnswer({ href: "/x", people: [], today: TODAY })],
  left1: [office.leftAnswer({ from: "2026-04-30", href: "/x", left: 10, lines: [{ here: 5, left: 10, line: "CNS", middle: 120 }], middle: 120, threeMonths: 4, today: TODAY, withoutLastDay: 1, withStart: 9 })],
  lots: [
    office.lotsAnswer({ expired: [], href: "/x", lots: [{ days: 9, expires: "2027-01-06", left: text("12 kg"), name: text("Sorbitol"), place: text("Factory") }], settingRead: true, today: TODAY, warnDays: 180 }),
    office.lotsAnswer({ expired: [], href: "/x", lots: [], settingRead: false, today: TODAY, warnDays: 90 }),
  ],
  mcv: [office.managerCvsAnswer({ href: "/x", managers: [{ answered: 1, area: "Giza", left: false, name: text("Hany Samir"), received: 4, unopened: 2 }] }), office.managerCvsAnswer({ href: "/x", managers: [] })],
  mgrleave: [office.managersAwayAnswer({ href: "/x", people: [{ lastDay: "2026-12-30", who: who("Hany Samir") }], today: TODAY }), office.managersAwayAnswer({ href: "/x", people: [], today: TODAY })],
  mreq: [office.myStoppedRequestsAnswer({ href: "/x", requests: [{ cost: 5, customer: "Dr Samy", returned: true, sent: "2026-12-01", step: text("CEO"), who: null }], today: TODAY }), office.myStoppedRequestsAnswer({ href: "/x", requests: [], today: TODAY })],
  mycu: [field.myCustomersAnswer({ customers: [{ ...CUSTOMER, id: "c", thisMonth: 1 }], href: "/x", today: TODAY }), field.myCustomersAnswer({ customers: [], href: "/x", today: TODAY })],
  needs: [
    sales.trainingNeedsAnswer({ href: "/x", surveyed: 2, teams: [{ below: 3, manager: text("Hany Samir"), owner: "SFE", rated: 4, skill: "Closing" }], unrated: 5 }),
    sales.trainingNeedsAnswer({ href: "/x", surveyed: 1, teams: [], unrated: 20 }),
  ],
  offers: [office.offersAnswer({ href: "/x", offers: [{ candidate: "Mona Adel", job: text("Medical Representative"), lapsed: true, sent: "2026-12-10", validUntil: "2026-12-17" }], today: TODAY, waitingApproval: 1 }), office.offersAnswer({ href: "/x", offers: [], today: TODAY, waitingApproval: 0 })],
  order: [
    office.materialsAnswer({ href: "/x", materials: [{ atLeast: true, daysLate: 0, lastsUntil: "2029-01-01", name: text("Sorbitol"), orderBy: "2027-03-01", product: text("Ivyronc"), status: "enough" }], notTimed: [text("Saginkgo")], today: TODAY }),
    office.materialsAnswer({ href: "/x", materials: [], notTimed: [text("Saginkgo")], today: TODAY }),
  ],
  owe: [office.receiptsOwedAnswer({ awaitingExit: 1, href: "/x", lines: "Pedia", noBook: 1, orders: [{ by: text("Sherif Adel"), due: "2026-12-20", late: true, pharmacy: "El Nour", value: 900 }], today: TODAY }), office.receiptsOwedAnswer({ awaitingExit: 0, href: "/x", lines: "Pedia", noBook: 0, orders: [], today: TODAY })],
  papers: [office.papersAnswer({ href: "/x", people: [{ job: text("Medical Representative"), late: 1, name: "Mona Adel", papers: ["Criminal record"], start: "2026-12-20" }], since: "2026-12-01", today: TODAY }), office.papersAnswer({ href: "/x", people: [], since: "2026-12-01", today: TODAY })],
  sarea: [
    closing.partsAnswer({ ...PARTS, months: NOVEMBER, parts: [PART("Maadi", 120, 100), PART("Helwan", 40, 100), PART("No rep", 1, 100, { empty: true }), PART("Others", 9, 0)], total: { achievement: 170 / 300, sales: 170, target: 300 } }),
    closing.partsAnswer({ ...PARTS, months: [...NOVEMBER, { line: "Pedia", period: "2026-10" }], parts: [], total: { achievement: null, sales: 5, target: 0 } }),
  ],
  smon: [
    closing.monthsAnswer({ href: "/x", months: [{ achievement: 0.5, period: "2026-10", sales: 50, target: 100, without: [] }, { achievement: 0.75, period: "2026-11", sales: 75, target: 100, without: [] }], next: ["sprod"], page: "Sales vs Target", subject: text("Your line"), today: TODAY }),
    closing.monthsAnswer({ href: "/x", months: [{ achievement: 0.5, period: "2026-10", sales: 50, target: 100, without: [] }, { achievement: null, period: "2026-11", sales: 20, target: 0, without: ["Pedia"] }], next: ["sprod"], page: "Sales vs Target", subject: text("The company"), today: TODAY }),
  ],
  buy: [closing.pharmaciesAnswer({ ...SHOPS, list: "buy" }), closing.pharmaciesAnswer({ ...SHOPS, count: 0, list: "buy", pharmacies: [] })],
  less: [closing.pharmaciesAnswer({ ...SHOPS, list: "less" }), closing.pharmaciesAnswer({ ...SHOPS, behind: 1, count: 0, list: "less", pharmacies: [] })],
  stopped: [closing.pharmaciesAnswer({ ...SHOPS, count: 573, list: "stopped" }), closing.pharmaciesAnswer({ ...SHOPS, count: 0, list: "stopped", pharmacies: [] })],
  dry: [
    closing.dryBricksAnswer({ bricks: [{ area: "Maadi", name: "Degla" }], closings: 4, count: 431, goods: text("CNS"), href: "/x", otherLines: [], page: "Source of Sales", period: "2026-11", today: TODAY }),
    closing.dryBricksAnswer({ bricks: [], closings: 4, count: 0, goods: text("CNS"), href: "/x", otherLines: [], page: "Source of Sales", period: "2026-11", today: TODAY }),
  ],
  count: [
    closing.pharmacyCountAnswer({ by: "rep", gained: 3, href: "/x", lost: 1, months: { before: "2026-10", last: "2026-11" }, page: "Customer Count", rows: [{ before: 2, name: "Sherif Adel", now: 4 }], today: TODAY, total: { before: 2, now: 4 } }),
    closing.pharmacyCountAnswer({ by: "line", gained: null, href: "/x", lost: null, months: { before: null, last: "2026-11" }, page: "Customer Count", rows: [], today: TODAY, total: { before: null, now: 0 } }),
  ],
  rach: [
    closing.belowTargetAnswer({ all: 2, href: "/x", month: "2026-11", page: "Rep Achievement", reps: [{ line: "CNS", name: text("Sherif Adel"), share: 0.4, weakest: { name: "Ivyronc", share: 0.1 } }], today: TODAY }),
    closing.belowTargetAnswer({ all: 2, href: "/x", month: "2026-11", page: "Rep Achievement", reps: [], today: TODAY }),
  ],
  rank: [
    field.rankAnswer({ all: 83, href: "/x", line: { all: 26, name: "Pedia", position: 1 }, measures: [{ key: "coverage", label: "Coverage", score: 100 }], month: "2026-12", position: 2, reason: null, today: TODAY }),
    field.rankAnswer({ all: 83, href: "/x", line: null, measures: [], month: "2026-12", position: null, reason: "too_few_days", today: TODAY }),
  ],
  recall: [
    office.noticesAnswer({ competitors: { notices: [], total: 0 }, href: "/x", incomplete: true, noProducts: false, ours: { notices: [], total: 0 }, today: TODAY, year: 2026 }),
    office.noticesAnswer({ competitors: { notices: [], total: 0 }, href: "/x", incomplete: false, noProducts: true, ours: { notices: [], total: 0 }, today: TODAY, year: 2026 }),
  ],
  roi: [office.returnAnswer({ cost: 1000, href: "/x", requests: [{ cost: 1000, customer: "Dr Samy", result: "awaiting_data", sales: 0 }], sales: 0, salesUntil: "2026-11-30", today: TODAY }), office.returnAnswer({ cost: 0, href: "/x", requests: [], sales: 0, salesUntil: null, today: TODAY })],
  said: [field.heardAnswer({ from: "2026-12-01", href: "/x", objections: { am: 2, pm: 3 }, products: [{ name: "Ivyronc", top: { am: 1, key: "price", label: "Price", pm: 2 }, visits: { am: 10, pm: 20 } }], to: TODAY, today: TODAY })],
  scr: [office.screeningAnswer({ href: "/x", sources: [{ count: 3, oldest: "2026-12-01", source: "Website" }], today: TODAY, total: 3, yesterday: 1 }), office.screeningAnswer({ href: "/x", sources: [], today: TODAY, total: 0, yesterday: 0 })],
  signed: [office.signedSheetsAnswer({ href: "/x", order: "newest", people: [{ date: "2026-12-01", key: "mona", name: "Mona Adel", sheets: 1, training: "PV" }], today: TODAY })],
  slim: [sales.satoslimAnswer({ day: "2026-12-27", href: "/x", late: false, orders: 3, today: TODAY, units: 4, value: 900 }), sales.satoslimAnswer({ day: "2026-12-27", href: "/x", late: false, orders: 0, today: TODAY, units: 0, value: 0 })],
  tprob: [
    probationAnswer({ href: "/x", page: "Probation Tracker", people: [{ daysLeft: -150, end: "2026-07-31", who: who("Rana Fawzy") }, { daysLeft: 4, end: "2027-01-01", who: who("Hany Samir") }], today: TODAY, until: "2027-01-27" }),
    probationAnswer({ href: "/x", people: [], today: TODAY, until: "2027-01-27" }),
  ],
  trial: [office.trialsAnswer({ checked: "2026-12-27", failed: 1, href: "/x", noProducts: false, today: TODAY, total: 0, trials: [] }), office.trialsAnswer({ checked: null, failed: 0, href: "/x", noProducts: true, today: TODAY, total: 0, trials: [] })],
  unpaid: [office.unpaidAnswer({ href: "/x", requests: [{ approved: "2026-12-01", behalf: true, by: text("Sherif Adel"), cost: 5, customer: "Dr Samy", held: true }], today: TODAY }), office.unpaidAnswer({ href: "/x", requests: [], today: TODAY })],
  vis: [field.stillToVisitAnswer({ customers: [CUSTOMER], href: "/x", today: TODAY, total: 9 }), field.stillToVisitAnswer({ customers: [], href: "/x", today: TODAY, total: 9 })],
  wait: [office.requestsForMeAnswer({ href: "/x", requests: [{ by: text("Sherif Adel"), cost: 5, customer: "Dr Samy", since: null }], today: TODAY }), office.requestsForMeAnswer({ href: "/x", requests: [], today: TODAY })],
};

function testEveryAnswerIsWhole() {
  const ids = new Set<string>(QUESTIONS.map((question) => question.id));
  for (const [id, answers] of Object.entries(DRAWN)) {
    for (const answer of answers) {
      const words = said(answer);
      assert.ok(!/undefined|NaN|null|\[object|Infinity/.test(words) && !answer.en.rows.concat(answer.ar.rows).flat().some((cell) => typeof cell !== "string" && !Array.isArray(cell)), `${id} says ${words}`);
      for (const sheet of [answer.en, answer.ar]) {
        assert.ok(sheet.h.trim(), `${id} has no headline`);
        assert.ok(sheet.rows.every((row) => row.length === sheet.cols.length), `${id} has a row that does not fit its columns`);
      }
      assert.ok(!/[؀-ۿ]/.test(answer.en.h + answer.en.s), `${id} speaks Arabic in its English answer`);
      assert.ok(/[؀-ۿ]/.test(answer.ar.h), `${id} has no Arabic headline`);
      assert.ok(answer.actions.length > 0, `${id} opens no page`);
      for (const next of answer.next) assert.ok(ids.has(next), `${id} offers "${next}", which is no question`);
      assert.ok(answer.num.every((column) => column < Math.max(answer.en.cols.length, 1) || !answer.en.cols.length), `${id} marks a column that is not there`);
    }
  }
}

function testWhatIsNotKnownIsSaid() {
  const [, coming] = DRAWN.fstop;
  assert.match(coming.en.s, /could not read what is still on its way/);
  assert.match(DRAWN.recall[0].en.s, /did not finish, so a new one may be missing/, "no recall is never a promise over a collection that stopped");
  assert.match(DRAWN.recall[1].en.h, /No product is followed for you/);
  assert.match(DRAWN.trial[0].en.s, /did not finish for 1 product/);
  assert.match(DRAWN.order[1].en.h, /cannot time any material/, "no date is not \"nothing to order\"");
  assert.match(DRAWN.order[0].en.s, /cannot time Saginkgo/);
  assert.match(String(DRAWN.order[0].en.rows[0][3]), /^After /, "beyond the planner's horizon the day is a floor");
  assert.match(DRAWN.lots[1].en.s, /could not be confirmed/);
  assert.match(DRAWN.needs[1].en.h, /^No surveyed team/, "twenty teams with no survey are not twenty teams without a need");
  assert.match(DRAWN.needs[1].en.s, /handed in: 1 team\. 20 teams have no survey/);
  assert.match(DRAWN.tprob[0].en.s, /^1 probation has already ended with no decision/);
  assert.match(DRAWN.rank[0].ar.s, /^ديسمبر/, "an Arabic answer names its month in Arabic");
  assert.match(DRAWN.mcv[1].en.h, /The report shows/, "never that every manager answered");
  assert.equal(DRAWN.wait[0].en.rows[0][3], "—", "a request whose step has no opening on record has no day, never the day it was sent");
  assert.match(String(DRAWN.roi[0].en.rows[0][3]), /not in yet/, "sales that have not come in are not a failure");
}

function testAmAndPmStayApart() {
  const visits = field.teamVisitsAnswer({
    day: "2026-12-27",
    href: "/x",
    page: "Visits, Yesterday and Today",
    reps: [{ am: 7, area: "Maadi", name: text("Sherif Adel"), note: null, pharmacies: 5, pm: 11, waiting: 0 }],
    today: TODAY,
    unread: [],
  });
  for (const [answer, sums] of [
    [visits, ["18", "23", "12", "16"]],
    [DRAWN.said[0], ["30", "5 "]],
    [DRAWN.clsa[0], ["7 ", "20"]],
  ] as Array<[FinoAnswer, string[]]>) {
    for (const sum of sums) assert.ok(!new RegExp(`\\b${sum.trim()}\\b`).test(`${answer.en.h} ${answer.en.s}`), `AM, PM and pharmacies were added to ${sum}: ${answer.en.h} ${answer.en.s}`);
  }
}

/** A rep typed "frequency" and got the percentage alone (28 Dec 2026): it says who is short, by how much, and what one visit each would do. */
function testFrequencySaysWhoAndHowMany() {
  const [short, whole] = DRAWN.freq;
  assert.equal(short.en.h, "2 customers still need a visit in December.", "who comes before the percentage");
  assert.match(short.en.s, /^Your frequency is 60%: 3 of 5 customers have all the visits their class asks for\. Not counted: 4 customers with no class yet\./);
  assert.deepEqual(short.en.rows.map((row) => [row[0], row[2], row[3]]), [["Dr Samy Fouad", "2 of 3", "1 visit"], ["—", "0 of 2", "2 visits"]]);
  assert.match(short.en.d?.[1] ?? "", /1 customer needs only one more visit\. Seeing that one brings your frequency to 80%/);
  assert.ok(!/3 visits/.test(said(short)), "AM and PM visits owed are never one sum");
  assert.equal(whole.en.d, undefined);
  assert.equal(whole.en.rows.length, 0);
}

/** A manager's answer is the reps; pressing one opens that rep's customers by name, and only for a rep with some left. */
function testAManagerGetsNames() {
  const [reps, nobody, one] = DRAWN.tfreq;
  assert.deepEqual(reps.en.rows.map((row) => row[0]), [["Rana Fawzy", "ask:@rep:freq:ZZ-8"], ["Sherif Adel", "ask:@rep:freq:ZZ-9"], "Hany Samir"]);
  assert.match(reps.en.s, /^The team's frequency in December is 41%\. 1 rep has no plan to measure yet\./, "frequency has no target, so none is named");
  assert.match(nobody.en.s, /no team figure/, "a team with nothing planned is not at 0%");
  assert.equal(one.en.h, "Sherif Adel: 1 customer still needs a visit in December.");
  assert.deepEqual(one.actions.map((action) => action.href), ["/x", "ask:@rep:cov:ZZ-9", "ask:@rep:vis:ZZ-9", "ask:@rep:sale:ZZ-9"]);
  const [cover, uncovered, , unvisited] = DRAWN.tcov;
  assert.match(cover.en.s, /82%, and the target is 95%/);
  assert.match(String(cover.en.rows[0][2]), /just started/);
  assert.deepEqual(uncovered.en.rows.map((row) => [row[0], row[3]]), [["Dr Samy Fouad", "Monday 7 December, passed"], ["Dr Mona Adel", "Wednesday 30 December"]], "whoever's day has passed is first");
  assert.equal(unvisited.en.h, "Sherif Adel: 1 AM and 1 PM customers with no visit in December.");
  assert.equal(unvisited.en.rows[0][0], "El Salam Hospital", "class A is first");
  assert.match(unvisited.en.s, /^Class A of them: \d+ AM and \d+ PM\. /, "class A too is AM and PM apart");
  assert.ok(!Object.values(DRAWN).flat().some((answer) => /ZZ-/.test([answer.en.h, answer.en.s, answer.ar.h, answer.ar.s, ...answer.en.rows.flat().map((cell) => (Array.isArray(cell) ? cell[0] : cell))].join(" "))), "a person is named, never a code");
  assert.deepEqual([team.readRepKey("rep:cov:ZZ-9"), team.readRepKey("rep:gps:ZZ-9"), team.readRepKey("rep:cov:")], [{ hrId: "ZZ-9", list: "cov" }, null, null]);
}

/** Sales are the published closing, and each name opens the level under it (owner, 28 Dec 2026). */
function testTheClosingIsSaidWhole() {
  const [areas, noTarget] = DRAWN.sarea;
  assert.equal(areas.en.h, "Your areas: 56.7% of target in November.");
  assert.match(areas.en.s, /EGP 130 short\. 1 of 2 areas reached target\. The furthest is Helwan, at 40%\./, "an empty seat is neither the furthest nor counted");
  assert.equal(areas.en.rows.at(-1)?.[4], "No target", "no target is never 0%");
  assert.match(noTarget.en.s, /did not close the same month: CNS November, Pedia October/);
  const [months, partial] = DRAWN.smon;
  assert.equal(months.en.h, "Your line: EGP 75 in November, 50% above October.");
  assert.match(months.en.s, /Published closings only/);
  assert.equal(partial.en.h, "The company: EGP 20 in November, without Pedia.", "a month with a line missing is never compared with a whole one");
  assert.match(DRAWN.stopped[0].en.s, /The 1 biggest are here/, "a list that is cut says so beside its count");
  assert.match(DRAWN.dry[0].en.h + DRAWN.dry[0].en.s, /^No pharmacy in 431 bricks.*1 of them are here; the page has them all\.$/, "the count is the page's, never the length of a cut list");
  assert.deepEqual(DRAWN.stopped[0].actions.map((action) => action.href), ["/x", "ask:@ph:stopped:Pedia"]);
  for (const id of ["sarea", "smon", "buy", "less", "stopped", "dry", "count", "rach"]) for (const answer of DRAWN[id]) assert.equal(answer.source.en, "From the published Monthly Closing.");
  assert.ok(!/EGP|جنيه/.test(said(DRAWN.rach[0])), "the Training Manager's page holds shares only");
  const key: closing.ClosingKey = { code: "AB1", level: "prod", line: "anti_infective", view: "months" };
  assert.deepEqual(closing.readClosingKey(closing.closingKey(key)), key);
  assert.deepEqual([closing.readClosingKey("cl:now:line::"), closing.readClosingKey("cl:live:line:cns:"), closing.readPharmacyKey("ph:all:CNS")], [null, null, null]);
}

/** One month is published and the next is not: the second is in no figure, for the CEO as for anybody. */
async function testAnUnpublishedMonthIsNowhere() {
  const { loadPublishedClosingRows } = await import("@/lib/sales/published-closing-rows");
  const { salesVsTargetPeriods, shiftPeriod } = await import("@/lib/sales/vs-target");
  const open = salesVsTargetPeriods().current;
  const closed = shiftPeriod(open, -1)!;
  const row = (period: string, line_code: string, actual_value: number, rep_hr_id = "ZZ-9") => ({ rep_hr_id, actual_units: 1, actual_value, area_code: "ZZ9", has_actual: true, has_target: true, line_code, period, product_code: "ZZP", region_code: "ZZ", target_units: 1, target_value: 100 });
  await withPostgrestStandIn(
    {
      rpc: {
        phx_sales_vs_target_range: ({ p_from, p_to }) =>
          [row(closed, "cns", 50), row(open, "cns", 7777), row(closed, "pedia", 8888, "ZZ-8")].filter(({ period }) => String(p_from) <= period && period <= String(p_to)),
      },
      tables: { employees: [person("ZZ-1"), person("ZZ-8"), person("ZZ-9")], monthly_closing_publications: [{ line: "CNS", normalized_line: "cns", period: closed, unpublished_at: null }] },
    },
    async () => {
      const as = (role: PhoenixRole) => createAccessContext({ hrId: "ZZ-1", loginId: "someone", role, source: "session" });
      const read = await loadPublishedClosingRows(as("CEO"));
      assert.deepEqual(read.rows.map((entry) => [entry.period, entry.lineCode, entry.actualValue]), [[closed, "cns", 50]]);
      assert.deepEqual(read.unpublished(closed), ["Pedia", "Anti Infective"], "the lines still to publish are named");
      // A rep's sales by name: the CEO's reach holds everybody published, and nobody else's reach holds this rep.
      const sale = (hrId: string) => `@${team.repKey("sale", hrId)}`;
      assert.match((await answerFinoQuestion(as("CEO"), sale("ZZ-9"))).en.h, /50%|50\.0%/);
      await assert.rejects(answerFinoQuestion(as("CEO"), sale("ZZ-8")), status(403), "a rep whose line is not published has no sales to show");
      for (const role of ["Medical Rep", "District Manager", "Product Manager", "HR Resourcing", "Training Manager"] as PhoenixRole[]) {
        await assert.rejects(answerFinoQuestion(as(role), sale("ZZ-9")), status(403), `${role} read a rep who is not theirs`);
      }
    },
  );
}

/** Nobody can still be visited in a month that has ended, and no place is left to climb in it. */
function testAMonthThatIsOver() {
  const customers = [{ asked: 2, grade: "A", lastVisit: "2026-11-17", made: 1, name: "Sami", owed: 1 }];
  const of = (month: string) => field.frequencyAnswer({ customers, href: "/x", lift: { doctors: 1, pct: 80 }, month, rep: null, summary: { judged: 2, notDue: 0, passing: 1, pct: 50, ungraded: 0 }, today: TODAY, tooNew: false });
  const [november, december] = [of("2026-11"), of("2026-12")];
  assert.equal(november.en.h, "1 customer was short of visits in November.");
  assert.equal(november.en.d, undefined, "no advice to visit somebody last month");
  assert.equal(december.en.h, "1 customer still needs a visit in December.");
  assert.deepEqual([november.en.cols[2], december.en.cols[2]], ["Visits that month", "Visits this month"]);
  const rank = (month: string) => field.rankAnswer({ all: 84, href: "/x", line: null, measures: [], month, position: 30, reason: null, today: TODAY });
  assert.match(rank("2026-11").en.h, /^You were number 30/);
  assert.doesNotMatch(JSON.stringify(rank("2026-11")), /to the top ten/);
  const plan = (day: string) => field.planAnswer({ activities: [], count: 0, day, href: "/x", status: null, stops: [], today: TODAY });
  const next = (by: number) => new Date(Date.parse(TODAY) + by * 86_400_000).toISOString().slice(0, 10);
  assert.deepEqual([plan(TODAY).en.h, plan(next(1)).en.h], ["There is no plan for today yet.", "There is no plan for tomorrow yet."]);
  assert.doesNotMatch(plan(next(2)).en.h, /today|tomorrow/);
}

/** What a rep types and which answer opens. The first line is a rep's own, word for word, and it had no answer. */
function testWhatARepTypes() {
  const mine = QUESTIONS.filter((question) => !question.seats || question.seats.includes("Medical Rep")).map((question) => [question.id, question] as const);
  for (const [typed, id] of [
    ["مين واقع الدكاتره اللى ماخدتش فركونسى", "freq"],
    ["الفركونسى", "freq"],
    ["الفريكوينسي بتاعي كام", "freq"],
    ["frequency", "freq"],
    ["who is short on frequency", "freq"],
    ["الكول ريت بتاعي كام", "kpi"],
    ["الكفريدج", "kpi"],
    ["مين العملاء اللي لسه مزرتهمش", "vis"],
    ["التارجيت فاضل كام", "tar"],
    ["الانسينتيف بتاعي كام", "inc"],
    ["رصيد اجازاتي كام", "left"],
    ["فاضل لى قد إجازات ؟", "left"],
    ["فاضل لى كام يوم", "left"],
    ["رصيدي كام", "left"],
    ["فاضل كام على التارجت", "tar"],
    ["ايه بلاني انهارده", "plan"],
    ["بلان بكرة", "plan"],
    ["المبيعات الاسبوعيه", "smon"],
    ["weekly sales", "smon"],
    ["مين الصيدليات اللي وقفت شراء", "stopped"],
    ["bricks with no sales", "dry"],
    ["قولي مين العملاء المهمين في الاريا", "mycu"],
    ["عملائي", "mycu"],
    ["my customers", "mycu"],
    ["ليه اتخصم مني", "ded"],
    ["انا عليا خصم", "ded"],
    ["do i have deductions", "ded"],
    ["ايه اللي بيخصم", "cause"],
    ["لو اتاخرت بيتخصم كام", "cause"],
    ["امتى بيتخصم يوم", "cause"],
    ["deduction rules", "cause"],
  ]) {
    const [first] = rankQuestions(mine, typed);
    assert.ok(isAnswer(first), `"${typed}" has no answer (${first})`);
    assert.equal(first[0], id, `"${typed}" opens "${first[0]}"`);
  }
  const manager = QUESTIONS.filter((question) => !question.seats || question.seats.includes("District Manager")).map((question) => [question.id, question] as const);
  for (const [typed, id] of [["مين الدكاتره اللى ماخدتش فركونسى", "tfreq"], ["frequency", "tfreq"], ["الكافريدج", "tcov"], ["مين مش متغطي", "tcov"], ["coverage", "tcov"], ["المنتجات من التارجت", "sprod"], ["المناطق تحت التارجت", "sarea"], ["source of sales", "smon"], ["how many pharmacies bought", "count"]]) {
    assert.equal(rankQuestions(manager, typed)[0][0], id, `a manager typed "${typed}"`);
  }
  // And every question, typed in its own words in either language, opens itself for every seat that has it.
  for (const seat of FINO_SEATS) {
    const theirs = QUESTIONS.filter((question) => !question.seats || question.seats.includes(seat)).map((question) => [question.id, question] as const);
    for (const [id, question] of theirs) for (const typed of [question.t, question.ar]) {
      const [first] = rankQuestions(theirs, typed);
      assert.ok(first[0] === id && isAnswer(first), `${seat}: "${typed}" opens "${first[0]}"`);
    }
  }
  for (const typed of ["اى موقع ال", "الجو عامل ايه", "what is the weather"]) assert.ok(!isAnswer(rankQuestions(mine, typed)[0]), `"${typed}" is not a question he can answer, and he never guesses`);
}

function testWhoseStepAnOrderIs() {
  const [mine, notMine] = DRAWN.dow;
  assert.match(String(mine.en.rows[0][3]), /^You: choose the sales month/);
  assert.match(String(notMine.en.rows[0][3]), /^Finance: the sales month/);
  assert.ok(!/wait for you/.test(said(notMine)), "choosing the month is one person's work, whoever asks");
}

function testAClinicPastMidnight() {
  assert.deepEqual([clockText(1080).en, clockText(0).en, clockText(1500).en, clockText(720).en], ["6:00 PM", "12:00 AM", "1:00 AM", "12:00 PM"]);
}

export async function runFinoJobsTests() {
  testEveryQuestionHasItsPage();
  testEveryJobIsOpen();
  testEveryAnswerIsWhole();
  testWhatIsNotKnownIsSaid();
  testAmAndPmStayApart();
  testFrequencySaysWhoAndHowMany();
  testAMonthThatIsOver();
  testWhatARepTypes();
  testAManagerGetsNames();
  testTheClosingIsSaidWhole();
  await testAnUnpublishedMonthIsNowhere();
  testWhoseStepAnOrderIs();
  testAClinicPastMidnight();
  await testEachSeatHasItsOwnQuestions();
  await testNobodyReachesAnotherSeat();
  await testViewAsSeatKeepsNothing();
  await testThePortalIsNotNamedItsHiddenPages();
  await testAClosedPhoneStaysClosed();
}
