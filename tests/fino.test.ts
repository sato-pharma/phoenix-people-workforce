import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { mock } from "node:test";

import { GET as answerRoute } from "@/app/api/fino/answer/route.ts";
import { POST as ratingRoute } from "@/app/api/fino/rating/route.ts";
import { GET as startRoute } from "@/app/api/fino/start/route.ts";
import { countAwaitingMyActionItems } from "@/lib/action-center/service.ts";
import type { AccessContext } from "@/lib/auth/permissions.ts";
import { finoIsOnFor } from "@/lib/fino/access.ts";
import {
  askHrAboutLeaveAnswer,
  contractsAnswer,
  leaveLeftAnswer,
  myDeductionsAnswer,
  myDisputeAnswer,
  myRequestAnswer,
  noRecordAnswer,
  payslipAnswer,
  personAnswer,
  waitingAnswer,
  type FinoWho,
} from "@/lib/fino/answers.ts";
import { finoGround } from "@/lib/fino/ground.ts";
import { FINO_FIGURE_KEYS, mergeFigures, newsAnswer, newsCard, newsLines, type FinoFigures } from "@/lib/fino/news.ts";
import { FINO_LINES, FINO_QUESTIONS } from "@/lib/fino/questions.ts";
import { answerFinoQuestion, isBirthday, newYearToWish, startFinoFor } from "@/lib/fino/service.ts";
import { keepFinoDay, keepMissedQuestion, markFinoSeen, rateFinoAnswer, readFinoState, saveFinoQuestions } from "@/lib/fino/store.ts";
import type { FinoAnswer } from "@/lib/fino/types.ts";
import { callText, countAr, dayText, daysText, jobText, spanText } from "@/lib/fino/words.ts";
import { currentCairoDateOnlyIso } from "@/lib/i18n/format.ts";

import { DEV_AUTH_ENV, devAuthRequest, withPostgrestStandIn, writesTo, writtenRow, type Row, type StandIn } from "./support/postgrest-stand-in.ts";

/**
 * FINO, THE PHOENIX WHO ANSWERS (owner, 27 Dec 2026; .claude/rules/fino.md).
 *
 * What this pins: he answers only what the person may open; a figure that could not be read is said in words and never
 * as a zero; the payslip amount is never written; the news compares with the last day the person really came; what he
 * keeps is always the signed-in person's own row; and every drawing he asks for is in the folder.
 *
 * Everyone here is invented.
 */

const TODAY = "2026-12-28";
const text = (value: string) => ({ ar: value, en: value });
const who = (name: string): FinoWho => ({ href: null, job: text("Medical Representative"), name: text(name) });
const said = (answer: FinoAnswer) => JSON.stringify([answer.en, answer.ar, answer.after, answer.source]);
const seat = (over: Partial<AccessContext> = {}) => ({ hrId: "HR-1", role: "Super Admin", scope: "system", source: "session", ...over }) as AccessContext;

function testWhoHeIsOnFor() {
  assert.equal(finoIsOnFor(seat()), true);
  for (const [why, access] of Object.entries({
    "a guest": seat({ source: "guest" }),
    "a role nobody opened": seat({ role: "HR Administration" as AccessContext["role"] }),
    "an account with no employee": seat({ hrId: null }),
    "a test account": seat({ testPersona: { hrId: "HR-2" } as unknown as AccessContext["testPersona"] }),
  })) {
    assert.equal(finoIsOnFor(access), false, `he is not on for ${why}`);
  }
}

function testWords() {
  assert.deepEqual(callText({ displayName: "Karim Adel", gender: "Male", nameAr: "كريم عادل" }), { ar: "دكتور كريم", en: "Dr Karim" });
  assert.deepEqual(callText({ displayName: "Mona Galal", gender: "Female", nameAr: "منى جلال" }), { ar: "دكتورة منى", en: "Dr Mona" });
  assert.equal(callText({ displayName: "Abd El Rahman Sami", gender: "Male", nameAr: "عبد الرحمن سامي" }).ar, "دكتور عبد الرحمن");
  assert.equal(callText({ displayName: "Abd El Rahman Sami", gender: "Male", nameAr: null }).en, "Dr Abd El Rahman");
  assert.equal(callText({ displayName: "Dr. Nour El-Din", gender: "Male", nameAr: "نور الدين علي" }).ar, "دكتور نور الدين");

  assert.deepEqual(dayText("2026-12-28", TODAY), { ar: "الاثنين 28 ديسمبر", en: "Monday 28 December" });
  assert.equal(dayText("2027-01-07", TODAY).en, "Thursday 7 January 2027", "another year is named");
  assert.equal(dayText(null, TODAY).en, "—");
  assert.equal(spanText("2026-12-28", "2026-12-28", TODAY).en, "Monday 28 December");
  assert.deepEqual([1, 2, 3, 10, 11].map((n) => countAr(n, "يوم واحد", "يومين", "أيام", "يوم")), ["يوم واحد", "يومين", "3 أيام", "10 أيام", "11 يوم"]);
  assert.equal(daysText(0.5).en, "half a day");
  assert.equal(daysText(14.5).ar, "14.5 يوم");
  assert.deepEqual([jobText("Medical Representative", "Female").ar, jobText("Medical Representative", "Male").ar], ["مندوبة طبية", "مندوب طبي"]);
  assert.equal(jobText("A new title").ar, "A new title", "a title he has no Arabic for keeps its own words");
}

function testUnreadIsNeverZero() {
  const queue = (count: number | null) => ({ count, href: "/x", name: text("Plans"), page: "Plan Approvals" });
  const asked = waitingAnswer({ href: "/a", leave: [{ days: 2, end: "2026-12-29", start: "2026-12-28", type: null, waitingDays: 1, who: { href: null, job: { ar: "", en: "" }, name: { ar: "كريم", en: "Karim" } } }], others: [], today: TODAY });
  assert.equal(asked.en.rows[0][1], "2 days", "a manager is told the days, never the type");
  const clear = waitingAnswer({ href: "/a", leave: [], others: [queue(0)], today: TODAY });
  assert.equal(clear.en.h, "Nothing is waiting for your approval.");
  const half = waitingAnswer({ href: "/a", leave: [], others: [queue(null)], today: TODAY });
  assert.notEqual(half.en.h, clear.en.h, "all clear is said only when every page answered");
  assert.match(half.en.s, /could not read Plan Approvals/);
  assert.match(half.ar.s, /مقدرتش أقرا Plan Approvals/);

  const blind = noRecordAnswer({ expected: 100, href: "/a", kind: "working", people: [{ area: null, line: null, manager: null, who: who("Sherif Adel") }], unread: ["Phoenix CRM"] });
  assert.equal(blind.en.rows.length, 0, "nobody is named while a source is missing");
  assert.ok(!said(blind).includes("Sherif"));

  const contracts = (opinion: null | undefined) => contractsAnswer({ href: "/a", people: [{ date: "2027-01-01", opinion, who: who("Mona Galal") }], today: TODAY, until: "2027-01-27" });
  assert.equal(contracts(null).en.rows[0].at(-1), "Not given yet");
  assert.equal(contracts(undefined).en.rows[0].at(-1), "Could not be read");
  assert.match(contracts(undefined).en.s, /could not be read/);

  const cut = myDisputeAnswer({ cases: [], href: "/a", today: TODAY, unread: 1 });
  assert.notEqual(cut.en.h, myDisputeAnswer({ cases: [], href: "/a", today: TODAY, unread: 0 }).en.h);
  const request = { days: 2, end: "2027-01-05", sentOn: "2026-12-25", start: "2027-01-04", status: "pending_manager", type: "Annual Vacation" };
  assert.match(myRequestAnswer({ href: "/a", request, steps: null, today: TODAY }).en.s, /could not be read/);
  const file = personAnswer({ annualLeaveLeft: null, joined: null, lastDay: null, line: null, lists: [], manager: null, onLeaveUntil: null, today: TODAY, who: who("Mona Galal") });
  assert.ok(JSON.stringify(file.en.rows).includes("Could not be read"));
  assert.ok(!JSON.stringify(file.en.rows).includes("0 days"));
  assert.ok(!/\b0\b/.test(leaveLeftAnswer({ balance: null, firstSixMonths: false, how: null, reportHref: "/a", requestHref: "/b", waiting: 0 }).en.h), "no balance on file is not a balance of zero");
}

/** Owner, 31 Dec 2026: whoever asks him whether unused leave moves on is told to contact HR, "and he does not answer". */
function testUnusedLeaveIsHrsToAnswer() {
  for (const how of ["how:hr_support_request", null]) {
    const answer = askHrAboutLeaveAnswer({ how });
    assert.match(answer.en.h, /contact HR/);
    assert.match(answer.ar.h, /الـ HR/);
    assert.deepEqual([answer.en.rows, answer.ar.rows], [[], []]);
    assert.ok(!/\d|three|carr|move|transfer|new year|ترح|سنة|3|يوم|أيام/i.test(said(answer)), "no rule, no figure and no date");
    assert.deepEqual(answer.actions.map((action) => action.href), how ? [`ask:@${how}`] : []);
  }
  assert.equal(FINO_LINES.find((question) => question.id === "carry")?.section, "typed", "he knows the question when it is typed, and no list offers it");
  const left = leaveLeftAnswer({ balance: { left: 5, taken: 16, yearly: 21 }, firstSixMonths: false, how: null, reportHref: "/a", requestHref: "/b", waiting: 0 });
  assert.ok(!left.next.includes("carry"), "nor does the answer beside it");
}

function testMoneyStaysOnItsPage() {
  const pay = payslipAnswer("/workspace/payslips");
  assert.deepEqual([pay.en.rows, pay.ar.rows], [[], []]);
  const ded = myDeductionsAnswer({ href: "/a", parts: [{ deductions: [{ category: "unpaid_vacation", dates: ["2026-12-08"] }], monthKey: "2026-12", part: "whole", published: true }], released: [], approved: [], checkedThrough: "2026-12-27", undecided: [{ category: "crm", dates: ["2026-12-10"] }], today: TODAY });
  for (const answer of [pay, ded]) assert.ok(!/EGP|جنيه/.test(said(answer)), "a salary figure is never written in his box");
}

function testNews() {
  const before: FinoFigures = { disputes: 0, opinions: { "X-1": null, "X-2": null }, probation: ["X-3"], waiting: ["1", "2"] };
  const now: FinoFigures = { disputes: 1, opinions: { "X-1": "renew", "X-2": null }, probation: ["X-3", "X-4"], waiting: ["2", "3", "4"] };
  const read = (then: FinoFigures, today: FinoFigures, since = "2026-12-27") => newsLines({ before: then, nameOf: () => text("Salma Hany"), now: today, since, today: TODAY });
  const lines = read(before, now);
  assert.deepEqual(lines.map((line) => line.id), ["inb", "disputes", "contract"], "three at most, and what waits for the person first");
  assert.equal(lines[0].en[0], "2 new leave requests are waiting for you.", "one that was answered and two that came are two new ones, not one");
  assert.equal(lines[0].en[1], "2 yesterday, 3 now.");
  assert.match(read(before, now, "2026-12-24")[0].en[1], /on Thursday 24 December/, "yesterday is said only of yesterday");

  assert.deepEqual(read(before, {}), [], "a page that did not answer today is no news");
  assert.deepEqual(read({}, now), [], "a page never read before is no news");
  assert.deepEqual(read(before, before), []);
  assert.deepEqual(read({ disputes: 3 }, { disputes: 1 }), [], "fewer disputes is his own work, not news");
  assert.deepEqual(mergeFigures(before, { disputes: 5 }), { ...before, disputes: 5 }, "a page that did not answer keeps its old figure");
  assert.deepEqual(mergeFigures({ myExpense: { id: "a", standing: "review" } }, { myExpense: null }), { myExpense: null }, "none is an answer");

  const mine = (standing: string, id = "a") => ({ myExpense: { id, standing } });
  assert.equal(read(mine("review"), mine("paid"))[0].en[0], "Your expense is paid.");
  assert.deepEqual(read(mine("review"), mine("paid", "b")), [], "another claim is not a change of this one");

  const card = (over: Partial<Parameters<typeof newsCard>[0]>) => newsCard({ compared: FINO_FIGURE_KEYS, lines: [], show: true, since: "2026-12-27", today: TODAY, unread: [], ...over });
  assert.equal(card({ lines, since: null }).show, false, "the first day has nothing to compare");
  assert.equal(card({}).count.en, "Nothing changed since yesterday.");
  assert.equal(card({ compared: ["myRequest", "myExpense"] }).count.en, "Nothing changed in your own requests since yesterday.", "a rep's sales are not in the news, and he is not told that they stood still");
  assert.equal(card({ compared: ["waiting", "myRequest"] }).count.en, "Nothing changed in the leave waiting for you or in your own requests since yesterday.");
  assert.ok(!/All quiet/.test(said(newsAnswer({ compared: ["myRequest"], lines: [], since: "2026-12-27", today: TODAY, unread: [] }))));
  assert.match(said(newsAnswer({ compared: FINO_FIGURE_KEYS, lines: [], since: "2026-12-27", today: TODAY, unread: [] })), /All quiet/);
  assert.equal(card({ unread: ["disputes"] }).count.en, "Nothing changed in what I could read since yesterday. I could not read Deduction Disputes.");
  assert.match(card({ lines, unread: ["waiting"] }).count.ar, /مقدرتش أقرا Leave Approvals/);
  assert.match(newsAnswer({ compared: FINO_FIGURE_KEYS, lines: [], since: null, today: TODAY, unread: [] }).en.h, /first time/);
  const partly = newsAnswer({ compared: FINO_FIGURE_KEYS, lines: [], since: "2026-12-27", today: TODAY, unread: ["disputes"] });
  assert.ok(!/All quiet,|the same/.test(said(partly)), "all quiet is said only when every page answered");
  assert.deepEqual(partly.next, ["disputes"], "he offers the page he could not read");

  const kept = mergeFigures(before, { disputes: 3 }, ["waiting"]);
  assert.deepEqual([kept.waiting, kept.unread], [["1", "2"], ["waiting"]]);
  assert.match(read(kept, { waiting: ["1", "2", "9"] })[0].en[1], /^2 the last time I could read it, 3 now\.$/, "a figure older than yesterday is never called yesterday's");
  assert.equal(mergeFigures(kept, { waiting: ["1"] }).unread, undefined);
}

function testBirthday() {
  assert.equal(isBirthday("1990-12-28", TODAY), true);
  assert.equal(isBirthday("1990-12-27", TODAY), false);
  assert.equal(isBirthday(null, TODAY), false);
  assert.equal(isBirthday("1992-02-29", "2027-02-28"), true, "a year with no 29 February");
  assert.equal(isBirthday("1992-02-29", "2028-02-28"), false);
  assert.equal(isBirthday("1992-02-29", "2028-02-29"), true);
}

/** Once, on the first opening from the last day of the old year to 3 January (owner, 31 Dec 2026). */
function testNewYear() {
  const wished = (today: string, seenOn: string | null = null) => newYearToWish(today, seenOn);
  assert.deepEqual(["2026-12-30", "2026-12-31", "2027-01-01", "2027-01-03", "2027-01-04", "2027-12-31"].map((day) => wished(day)), [null, 2027, 2027, 2027, null, 2028]);
  assert.deepEqual(["2026-12-31", "2027-01-01", "2027-01-03"].map((day) => wished(day, "2026-12-31")), [null, null, null], "shown on the last day of the year, and never again that year");
  assert.equal(wished("2027-01-02", "2027-01-01"), null);
  assert.equal(wished("2027-12-31", "2027-01-03"), 2028, "the next year is wished anew");
}

async function testHisNewYearWish() {
  mock.timers.enable({ apis: ["Date"], now: new Date("2026-12-31T08:00:00Z") });
  try {
    const employees = [{ au_status: "Active", birth_date: "1990-06-15", employment_status: "Active", full_name: "Sherif Adel", gender: "Male", hr_id: "MR-1", job_title: "Medical Representative", name_ar: "شريف عادل", status: "Active" }];
    const who = seat({ hrId: "MR-1", role: "Medical Rep" as AccessContext["role"], scope: "self" as AccessContext["scope"] });
    const tables: Record<string, Row[]> = { employees, fino_people: [] };
    await withPostgrestStandIn({ tables }, async () => {
      assert.equal((await startFinoFor(who)).newYear, 2027);
      await markFinoSeen("MR-1", "newYear", "2026-12-31");
      assert.equal((await startFinoFor(who)).newYear, null, "one computer showed it, and no other shows it again");
    });
    await withPostgrestStandIn({ failReads: { fino_people: DOWN }, tables }, async () => {
      assert.equal((await startFinoFor(who)).newYear, null, "without his memory it would come back on every page");
    });
  } finally {
    mock.timers.reset();
  }
  const engine = readFileSync("src/components/fino/fino-engine.js", "utf8");
  assert.match(engine, /START\.birthday && once\("birthday"\)[\s\S]{0,120}START\.newYear && once\("newYear"\)\) \{\s+api\.seen\("newYear"\)[\s\S]{0,80}yearOn\(\);[\s\S]{0,40}START\.news\.show/, "a birthday first, then the year, then the news");
}

const status = (expected: number) => (error: unknown) => (error as { status?: number }).status === expected;

async function testWhatHeKeeps() {
  const tables: Record<string, Row[]> = { fino_missed_questions: [], fino_people: [], fino_ratings: [] };
  await withPostgrestStandIn({ tables }, async (seen) => {
    assert.deepEqual((await readFinoState("hr-1")).figures, {});
    await keepFinoDay("hr-1", { figures: { disputes: 2 }, news: [], since: null, today: TODAY });
    await saveFinoQuestions("HR-1", ["off", "off", "inb"]);
    await markFinoSeen("HR-1", "news", TODAY);
    await markFinoSeen("HR-1", "newYear", "2026-12-31");
    const state = await readFinoState("HR-1");
    assert.deepEqual([state.figures, state.figuresOn, state.saved, state.newsSeenOn, state.birthdaySeenOn, state.newYearSeenOn], [{ disputes: 2 }, TODAY, ["off", "inb"], TODAY, null, "2026-12-31"]);
    assert.equal(tables.fino_people.length, 1, "one row a person, however the ID is typed");
    assert.equal(tables.fino_people[0].hr_id, "HR-1");

    for (const bad of [["off", "drop table"], "off", [1], Array.from({ length: 41 }, () => "off")]) await assert.rejects(saveFinoQuestions("HR-1", bad), status(400));
    for (const what of ["everything", "constructor", null]) await assert.rejects(markFinoSeen("HR-1", what, TODAY), status(400));
    await assert.rejects(keepFinoDay(null, { figures: {}, news: [], since: null, today: TODAY }), status(403));

    await rateFinoAnswer("HR-1", { comment: "  the total is old  ", question: "off", reasons: [1, 9, 1], stars: 2 }, TODAY);
    assert.deepEqual([tables.fino_ratings[0].stars, tables.fino_ratings[0].reasons, tables.fino_ratings[0].comment], [2, [1], "the total is old"]);
    await rateFinoAnswer("HR-1", { question: "off", stars: 5 }, TODAY);
    assert.equal(tables.fino_ratings.length, 1, "another star the same day changes the same row");
    assert.deepEqual([tables.fino_ratings[0].stars, tables.fino_ratings[0].reasons, tables.fino_ratings[0].comment], [5, [], null], "a new star count starts with no reason");
    for (const bad of [{ question: "off", stars: 6 }, { question: "off", stars: 2.5 }, { question: "nothing", stars: 3 }, {}]) await assert.rejects(rateFinoAnswer("HR-1", bad, TODAY), status(400));

    await keepMissedQuestion("HR-1", "  who   has the\nkeys? ");
    assert.equal(tables.fino_missed_questions[0].asked, "who has the keys?");
    await assert.rejects(keepMissedQuestion("HR-1", " "), status(400));
    const hour = new Date().toISOString();
    tables.fino_missed_questions.push(...Array.from({ length: 29 }, (_, i) => ({ asked: `q${i}`, created_at: hour, hr_id: "HR-1", id: `m${i}` })));
    const writes = writesTo(seen, "fino_missed_questions").length;
    await assert.rejects(keepMissedQuestion("HR-1", "one more"), status(429));
    assert.equal(writesTo(seen, "fino_missed_questions").length, writes, "nothing is kept past the day's limit");
    await keepMissedQuestion("HR-2", "another person's first");
  });
}

/** A page can be closed to a seat although the key behind it is theirs; the questions follow the page, not the key. */
async function testAFencedPageIsFencedHereToo() {
  await withPostgrestStandIn({ tables: {} }, async () => {
    const as = (role: string) => seat({ hrId: "HR-7", role: role as AccessContext["role"] });
    await assert.rejects(answerFinoQuestion(as("HR Resourcing"), "prob"), status(403), "the Probation Tracker is not this seat's page");
    await assert.rejects(answerFinoQuestion(as("Finance Manager"), "disputes"), status(403), "the Deductions page leaves this seat out by name");
    await assert.rejects(answerFinoQuestion(as("HR Administration"), "@HR-1"), status(403), "Employee 360 is closed to this seat, and so is the card");
  });
}

const DOWN = { body: { code: "57014", message: "canceling statement due to statement timeout" }, status: 500 };

async function testAFailedQueueIsNotAnEmptyOne() {
  const everything = Object.fromEntries(["employee_resignations", "resignations", "resignation_requests", "phx_resignations", "v2_resignations"].map((table) => [table, DOWN]));
  await withPostgrestStandIn({ failReads: { ...everything, employee_contract_renewals: DOWN, contract_renewal_workflows: DOWN, employees: DOWN }, tables: {} }, async () => {
    assert.equal(await countAwaitingMyActionItems(seat(), "admin"), 0, "the badge keeps its old answer");
    await assert.rejects(countAwaitingMyActionItems(seat(), "admin", { strict: true }), "Fino is told that it failed");
  });
}

const SUPER_ADMIN = { hrId: "HR-1", role: "Super Admin" };
const REP = { hrId: "MR-1", role: "Medical Rep" };
/** A role nobody opened him for. */
const CLOSED = { hrId: "HR-9", role: "HR Administration" };

async function testTheDoors() {
  const tables: Record<string, Row[]> = { fino_missed_questions: [], fino_people: [], fino_ratings: [] };
  await withPostgrestStandIn(
    { tables },
    async (seen) => {
      const get = (path: string, person: { hrId: string; role: string }) =>
        new Request(`http://localhost:3000${path}`, { headers: devAuthRequest("POST", path, person).headers });
      for (const response of [
        await startRoute(get("/api/fino/start", CLOSED)),
        await answerRoute(get("/api/fino/answer?question=off", CLOSED)),
        await answerRoute(get("/api/fino/answer?question=prob", REP)),
        await ratingRoute(devAuthRequest("POST", "/api/fino/rating", CLOSED, { question: "off", stars: 5 })),
      ]) {
        assert.equal(response.status, 403);
        assert.equal(response.headers.get("cache-control"), "no-store");
      }
      assert.ok([401, 403].includes((await startRoute(new Request("http://localhost:3000/api/fino/start"))).status), "nobody signed in is told nothing");
      const foreign = new Request("http://localhost:3000/api/fino/rating", {
        body: JSON.stringify({ question: "off", stars: 5 }),
        headers: { ...Object.fromEntries(devAuthRequest("POST", "/", SUPER_ADMIN).headers), origin: "https://elsewhere.invalid" },
        method: "POST",
      });
      assert.equal((await ratingRoute(foreign)).status, 403, "another site cannot press his stars");
      const touched = seen.filter((entry) => entry.table?.startsWith("fino_")).map((entry) => [entry.kind, entry.params.get("select"), entry.params.get("hr_id")]);
      assert.deepEqual(touched, [["read", "off_since", `eq.${REP.hrId}`]], "a refused person's row is never touched; a rep's own switch is only read");

      const kept = await ratingRoute(devAuthRequest("POST", "/api/fino/rating", SUPER_ADMIN, { hr_id: "MR-9", hrId: "MR-9", question: "off", stars: 5 }));
      assert.equal(kept.status, 200);
      assert.equal(writtenRow(writesTo(seen, "fino_ratings")[0]).hr_id, "HR-1", "the row is the signed-in person's, whatever the browser sent");
    },
    { env: DEV_AUTH_ENV },
  );
}

/** The list is what the person sees; the refusal is in the service, so asking by hand gives nothing more. */
async function testNobodyIsAnsweredPastTheirAccess() {
  await withPostgrestStandIn({ tables: {} }, async (seen) => {
    const rep = seat({ hrId: "MR-1", role: "Medical Rep" as AccessContext["role"], scope: "self" as AccessContext["scope"] });
    for (const id of ["contract", "disputes", "gaps", "holds", "join", "norec", "off", "prob", "@HR-1", "unknown", "constructor"]) {
      await assert.rejects(answerFinoQuestion(rep, id), status(403), `a rep asked "${id}"`);
    }
    await assert.rejects(answerFinoQuestion(seat({ hrId: null }), "off"), status(403));
    const read = [...new Set(seen.map((entry) => entry.table))];
    for (const table of ["employee_probation", "employee_contracts", "vacation_requests", "device_assets"]) assert.ok(!read.includes(table), `${table} was read for somebody who may not open it`);
  });
}

async function testHisMorning() {
  const today = currentCairoDateOnlyIso();
  const person = { au_status: "Active", birth_date: "1990-06-15", employment_status: "Active", full_name: "Karim Adel", gender: "Male", hr_id: "HR-1", job_title: "HR Manager", name_ar: "كريم عادل", status: "Active" };
  const standIn: StandIn = { tables: { employees: [person], fino_people: [] } };
  await withPostgrestStandIn(standIn, async (seen) => {
    const first = await startFinoFor(seat());
    assert.deepEqual(first.person, { call: { ar: "دكتور كريم", en: "Dr Karim" }, female: false, key: "HR-1" });
    assert.equal(first.news.show, false, "the first day he only learns the figures");
    assert.equal(standIn.tables.fino_people[0]?.figures_on, today);
    const writes = writesTo(seen, "fino_people").length;
    const again = await startFinoFor(seat());
    assert.equal(writesTo(seen, "fino_people").length, writes, "a second opening the same day works nothing out again");
    assert.equal(again.news.show, false);

    Object.assign(standIn.tables.fino_people[0], { figures_on: "2026-01-05", news_seen_on: null });
    const later = await startFinoFor(seat());
    assert.deepEqual([later.news.show, standIn.tables.fino_people[0].news_since], [true, "2026-01-05"]);
    await markFinoSeen("HR-1", "news", today);
    assert.equal((await startFinoFor(seat())).news.show, false, "once a day");
  });

  // The news outlives nobody's access: a line about a page the person may no longer ask about is not given back.
  const line = (id: string) => ({ ar: ["", ""], en: [`news of ${id}`, ""], id });
  const kept = { figures: {}, figures_on: today, hr_id: "MR-1", news: [line("contract"), line("exp")], news_since: "2026-01-05" };
  const rep = { ...person, full_name: "Sherif Adel", hr_id: "MR-1", job_title: "Medical Representative", name_ar: "شريف عادل" };
  await withPostgrestStandIn({ tables: { employees: [rep], fino_people: [kept] } }, async () => {
    const answer = await answerFinoQuestion(seat({ hrId: "MR-1", role: "Medical Rep" as AccessContext["role"], scope: "self" as AccessContext["scope"] }), "news");
    assert.deepEqual(answer.en.rows.map((row) => row[0]), ["news of exp"]);
  });

  // Pages that fail. The tables read only for the figures are those a first opening reads and a second does not.
  const morning = async (who: AccessContext, record: Row, which: (table: string) => boolean = () => true) => {
    const open = async (failReads?: StandIn["failReads"], kept: Row[] = []) => {
      const tables = { employees: [record], fino_people: kept };
      let start: Awaited<ReturnType<typeof startFinoFor>> | undefined;
      let news: FinoAnswer | null = null;
      const seen = await withPostgrestStandIn({ failReads, tables }, async () => {
        start = await startFinoFor(who);
        news = await answerFinoQuestion(who, "news").catch(() => null);
      });
      return { kept, news: news as FinoAnswer | null, read: new Set(seen.filter((entry) => entry.kind === "read").map((entry) => String(entry.table))), start: start! };
    };
    const hr_id = String(record.hr_id);
    const [first, second] = [await open(), await open(undefined, [{ figures: {}, figures_on: today, hr_id, news: [], news_since: null }])];
    const only = [...first.read].filter((table) => !second.read.has(table) && which(table));
    assert.ok(only.length > 0, `nothing to fail: ${[...first.read].join(", ")}`);
    return open(Object.fromEntries(only.map((table) => [table, DOWN])), [{ figures: { waiting: ["1"] }, figures_on: "2026-01-05", hr_id, news: [] }]);
  };
  const some = await morning(seat(), person, (table) => /vacation/.test(table));
  assert.match(some.start.news.count.en, /^Nothing changed in what I could read .* I could not read .*Leave Approvals/, "what was not read is named");
  assert.ok(some.news && !/All quiet,/.test(said(some.news)));
  assert.deepEqual((some.kept[0].figures as FinoFigures).waiting, ["1"], "the old figure is kept");
  assert.ok((some.kept[0].figures as FinoFigures).unread?.includes("waiting"));
  const none = await morning(seat({ hrId: "MR-1", role: "Medical Rep" as AccessContext["role"], scope: "self" as AccessContext["scope"] }), rep);
  assert.deepEqual([none.start.news.show, none.news, none.kept[0].figures_on], [false, null, "2026-01-05"], "not one page answered: he says so when asked, and the day stays open");

  await withPostgrestStandIn({ failReads: { fino_people: DOWN }, tables: { employees: [person], fino_people: [] } }, async (seen) => {
    const start = await startFinoFor(seat());
    assert.ok(start.questions.length > 0, "without his memory he still answers");
    assert.deepEqual([start.news.show, start.birthday, start.saved], [false, false, []]);
    assert.deepEqual(writesTo(seen, "fino_people"), [], "a memory that could not be read is never written over");
  });
}

function testHisDrawingsAreThere() {
  const engine = readFileSync("src/components/fino/fino-engine.js", "utf8");
  // The writing line measures itself, and shut it measures 0: his box opened without its own hint (28 Dec 2026).
  assert.match(/function open\(yes = true\) \{([\s\S]*?)\n  \}/.exec(engine)?.[1] ?? "", /home0\(\);[\s\S]*fit\(\);/, "the writing line is measured once the box is open");
  // On a phone his open box is the whole screen: a rep's bar and "+" stood on top of it and hid words (28 Dec 2026).
  assert.match(engine, /HOST\.toggleAttribute\("data-open", yes\)/);
  const phoneLook = readFileSync("src/components/fino/fino-look.ts", "utf8").split("@media (max-width:720px){")[1] ?? "";
  const over = Number(/:host\(\[data-open\]\)\{z-index:(\d+)\}/.exec(phoneLook)?.[1]);
  const layer = (file: string, found: RegExp) => Number(found.exec(readFileSync(`src/components/employee-portal/${file}`, "utf8"))?.[1]);
  const bar = layer("employee-portal-bottom-nav.tsx", /fixed inset-x-0 bottom-0 z-\[?(\d+)/);
  const plus = layer("portal-bottom-nav-widgets.tsx", /fixed right-3 z-\[(\d+)\]/);
  const sheet = layer("portal-bottom-nav-widgets.tsx", /fixed inset-0 z-\[(\d+)\]/);
  assert.ok(over > bar && over > plus && over < sheet, `his open box is layer ${over}: the bar is ${bar}, the "+" ${plus}, its sheet ${sheet}`);
  const art = new Set(readdirSync("public/fino/art").map((file) => file.replace(/\.webp$/, "")));
  const bodies = /const BODY = \{([\s\S]*?)\n    \}/.exec(engine)?.[1] ?? "";
  const drawn = [...bodies.matchAll(/"(\w+)": \[[\d.]+, [\d.]+, ([01])/g)];
  assert.ok(drawn.length > 40, "his body drawings were not found in the engine");
  for (const [, name, whole] of drawn) assert.ok(art.has(`p-${whole === "1" ? "b" : "n"}_${name}`), `the drawing "${name}" is missing`);
  const feelings = /const FEEL = \{([\s\S]*?)\n  \};/.exec(engine)?.[1] ?? "";
  const heads = new Set([...feelings.matchAll(/\["(\w+)", [\d.e]+\]/g)].map((found) => found[1]));
  assert.ok(heads.size > 40, "his faces were not found in the engine");
  for (const name of heads) assert.ok(art.has(`h-${name}`), `the face "${name}" is missing`);
  const icons = readFileSync("src/components/fino/fino-look.ts", "utf8");
  for (const question of FINO_QUESTIONS) assert.ok(icons.includes(`id="i-${question.i}"`), `no icon "${question.i}"`);
  assert.equal(new Set(FINO_QUESTIONS.map((question) => question.id)).size, FINO_QUESTIONS.length);
  assert.ok(existsSync("supabase/migrations/20261227230317_fino.sql"));
  assert.equal(FINO_FIGURE_KEYS.length, 7);
}

/** A phone's Approve and Reject bar stays free: he stands on top of it. */
function testHeStandsAboveAPagesOwnBar() {
  type Fake = { box: { bottom: number; height: number; top: number; width: number }; parentElement: Fake | null; position: string };
  const body: Fake = { box: { bottom: 800, height: 800, top: 0, width: 390 }, parentElement: null, position: "static" };
  const at = (position: string, top: number, height: number, width = 390, parentElement: Fake = body): Fake => ({ box: { bottom: top + height, height, top, width }, parentElement, position });
  const fino = at("fixed", 0, 800);
  const ground = (...hits: Fake[]) => {
    const seen = hits.map((hit) => Object.assign(hit, { getBoundingClientRect: () => hit.box }));
    for (const hit of seen) for (let up = hit.parentElement; up; up = up.parentElement) Object.assign(up, { getBoundingClientRect: () => (up as Fake).box });
    const view = { document: { body, elementsFromPoint: () => seen }, getComputedStyle: (element: Fake) => element, innerHeight: 800, innerWidth: 390 };
    return finoGround({ contains: (element: unknown) => element === fino } as unknown as Element, view as unknown as Window);
  };
  assert.equal(ground(body), 0);
  assert.equal(ground(at("fixed", 727, 73)), 73);
  assert.equal(ground(at("static", 735, 48, 180, at("sticky", 727, 73))), 73, "the button that is hit stands inside the bar");
  assert.equal(ground(fino, at("fixed", 727, 73)), 73, "he never stands on himself");
  assert.equal(ground(at("fixed", 0, 800)), 0, "a window over the whole page is not a bar");
  assert.equal(ground(at("fixed", 740, 48, 60)), 0, "a round button in the middle is not a bar");
}

export async function runFinoTests() {
  testHeStandsAboveAPagesOwnBar();
  testWhoHeIsOnFor();
  testWords();
  testUnreadIsNeverZero();
  testUnusedLeaveIsHrsToAnswer();
  testMoneyStaysOnItsPage();
  testNews();
  testBirthday();
  testNewYear();
  testHisDrawingsAreThere();
  await testWhatHeKeeps();
  await testTheDoors();
  await testNobodyIsAnsweredPastTheirAccess();
  await testAFencedPageIsFencedHereToo();
  await testAFailedQueueIsNotAnEmptyOne();
  await testHisMorning();
  await testHisNewYearWish();
}
