import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { GET as answerRoute, POST as askRoute } from "@/app/api/fino/answer/route.ts";
import { bellAnswer } from "@/lib/fino/answers.ts";
import { choicesOf, clarify, FINO_PERIODS, fitsMoreThanOne, mayBeAskedAbout, periodQuestion, saysNothingYet } from "@/lib/fino/clarify.ts";
import { isAnswer, isHalfUnderstood, rankQuestions } from "@/lib/fino/match.ts";
import { NOT_OFFICIAL } from "@/lib/fino/not-official.ts";
import { noticesToKnow, readHref, tellNotices, type BellNotice } from "@/lib/fino/notices.ts";
import { FINO_QUESTIONS } from "@/lib/fino/questions.ts";
import { currentCairoDateOnlyIso } from "@/lib/i18n/format.ts";

import { DEV_AUTH_ENV, devAuthRequest, withPostgrestStandIn, writesTo, writtenRow, type Row } from "./support/postgrest-stand-in.ts";

/**
 * FINO ASKS BACK, FOLLOWS THE BELL, AND COMMITS NOBODY (owner, 28 Dec 2026: "make fino reply with a question to
 * understand more, example which month do u mean ?"; "connect fino to every rep notification bell"; and a small line
 * under every answer that it is not official before HR confirms it).
 *
 * Everyone here is invented.
 */

const TODAY = "2026-12-28";
const idOf = (base: string, typed: string) => {
  const said = clarify(base, typed, TODAY);
  return "id" in said ? said.id : "asks";
};

function testHeAsksOnlyWhenTheWordsLeaveItOpen() {
  for (const [base, typed, expected] of [
    ["ded", "عندي خصم", "asks"],
    ["ded", "do i have a deduction", "asks"],
    ["ded", "عندي خصم الشهر ده", "ded~2026-12"],
    ["ded", "الشهر اللى فات اتخصملى ايه", "ded~2026-11"],
    ["ded", "خصومات لنوفمبر", "ded~2026-11"],
    ["ded", "deductions in October", "ded~2026-10"],
    ["ded", "اتخصم مني امبارح", "ded~2026-12"],
    ["ded", "خصم اغسطس", "asks"],
    ["kpi", "كول ريت شهر ١١", "kpi~2026-11"],
    ["kpi", "نوفمبر وديسمبر", "asks"],
    ["freq", "may i see my frequency", "asks"],
    ["plan", "خطتي", "asks"],
    // A rep typed this at 09:01 on 28 December and was given tomorrow's plan.
    ["plan", "خطتي انهارده ايه", "plan~2026-12-28"],
    ["plan", "خطه بعد بكره", "plan~2026-12-30"],
    ["plan", "my plan for wednesday", "plan~2026-12-30"],
    ["plan", "خطتي امبارح", "asks"],
    ["rec", "سجلت ايه", "rec"],
    ["rec", "سجلت ايه الخميس", "rec~2026-12-24"],
    // A question that has no period, and a ready one that was pressed.
    ["pay", "فين المرتب", "pay"],
    ["ded", "", "ded"],
  ]) assert.equal(idOf(base, typed), expected, `${base}: "${typed}"`);

  const far = clarify("ded", "خصم اغسطس", TODAY);
  assert.match(("ask" in far && far.ask.line?.ar) || "", /أغسطس/, "a month he cannot reach is named, not answered with another");
  const january = clarify("ded", "deductions in december", "2027-01-03");
  assert.equal("id" in january && january.id, "ded~2026-12", "in January, December is the one that has just ended");
}

function testEveryPeriodHeOffersIsOneTheServerTakes() {
  const known = new Set<string>(FINO_QUESTIONS.map((question) => question.id));
  for (const base of Object.keys(FINO_PERIODS)) {
    assert.ok(known.has(base), `${base} is not a question`);
    for (const today of [TODAY, "2027-01-01", "2027-03-31"]) {
      const choices = choicesOf(base, today);
      assert.ok(choices.length > 1, `${base} has nothing to choose from on ${today}`);
      for (const choice of choices) {
        assert.ok(mayBeAskedAbout(base, choice.id.split("~")[1], today), `${choice.id} on ${today}`);
        assert.ok(periodQuestion(choice.id, today)?.ar && choice.ar && choice.en);
      }
    }
  }
  assert.equal(mayBeAskedAbout("ded", "2026-08", "2026-11-05"), false, "the deductions page begins in September 2026");
  for (const when of ["2027-01", "2026-05", "2026-12-28", "", "x"]) assert.equal(mayBeAskedAbout("ded", when, TODAY), false, when);
  assert.equal(mayBeAskedAbout("pay", "2026-12", TODAY), false);
}

function testHeAsksWhichQuestion() {
  const mine = FINO_QUESTIONS.filter((question) => !("seats" in question) || (question.seats as readonly string[]).includes("Medical Rep")).map((question) => [question.id, question] as const);
  const good = (typed: string) => rankQuestions(mine, typed).filter(isAnswer);
  assert.equal(fitsMoreThanOne(good("خصم")), true, "my deductions, or what causes one?");
  assert.equal(fitsMoreThanOne(good("ليه اتخصم مني")), false);
  assert.equal(fitsMoreThanOne(good("الانسنتف")), false);
  for (const typed of ["مين", "ايه", "ا", "what is"]) assert.equal(saysNothingYet(typed), true, typed);
  for (const typed of ["خصم", "who has the keys", "zz top"]) assert.equal(saysNothingYet(typed), false, typed);
}

/** The first two are reps' own words of 28 Dec 2026, answered about frequency and about one customer. */
function testHeSaysWhenHeIsNotSure() {
  const mine = FINO_QUESTIONS.filter((question) => !("seats" in question) || (question.seats as readonly string[]).includes("Medical Rep")).map((question) => [question.id, question] as const);
  const sure = (typed: string) => rankQuestions(mine, typed).filter(isAnswer).some(([id]) => !isHalfUnderstood(mine.find(([known]) => known === id)![1], typed));
  for (const typed of ["محتاج ادخل دكتور فى الليسته بس مش عارف اعملو validation علشان معندوش يفطه اى العمل ؟", "How I validation Doctor that not have name in their clinic"]) assert.equal(sure(typed), false, typed);
  for (const typed of ["مين واقع الدكاتره اللى ماخدتش فركونسى", "ايه الخصومات اللي عندي ت", "الكول ريت بتاعي كام", ...mine.flatMap(([, question]) => [question.t, question.ar])]) assert.equal(sure(typed), true, typed);
}

const notice = (id: string, kind: string, title: string, over: Partial<BellNotice> = {}): BellNotice => {
  const [module, ...type] = kind.split(":");
  return { details: [], noticeType: type.join(":"), href: "/employee-portals/field-crm/list", id, isRead: false, module, needsAction: false, sentAt: "2026-12-28T08:00:00.000Z", title, ...over };
};
const LEAVE = { details: [{ label: "Period", value: "2026-12-22 → 2026-12-23" }], href: "/employee-portals/vacation-report" };

function testTheBellInHisWords() {
  const know = (...bell: BellNotice[]) => noticesToKnow(bell, TODAY);

  assert.deepEqual(know(notice("a", "phoenix_crm:request_approved", "Approved: add to list for Sami", { isRead: true })), [], "opened, and nothing left to do");
  const [again] = know(notice("a", "phoenix_crm:validation_not_confirmed", "Validate again: منى   سامي", { isRead: true, needsAction: true }));
  assert.deepEqual([again.needs, again.text.ar], [true, "محتاج Validate تاني: منى سامي"], "opened, and it still waits for the rep");

  // The bell titles all three "Vacation request approved". Only the last of them is.
  const step = notice("s1", "vacation:employee_step_approved", "Vacation request approved", { ...LEAVE, sentAt: "2026-12-22T08:00:00.000Z" });
  const manager = notice("s2", "vacation:manager_review:approve", "Vacation request approved", { ...LEAVE, sentAt: "2026-12-23T07:00:00.000Z" });
  const final = notice("s3", "vacation:decision:approve", "Vacation request approved", { ...LEAVE, sentAt: "2026-12-23T12:00:00.000Z" });
  for (const early of [know(step), know(step, manager)]) assert.match(`${early[0].text.en} ${early[0].text.ar}`, /not final yet .*ولسه مش نهائي/);
  const done = know(step, final, manager);
  assert.equal(done.length, 1, "one leave is one line");
  assert.equal(done[0].text.en, "Your leave, Tuesday 22 December to Wednesday 23 December, is approved");
  assert.deepEqual([...done[0].ids].sort(), ["s1", "s2", "s3"], "opening it opens all three on the bell");

  const pushed = (id: string) => notice(id, "deductions:deduction_pushed", "Payroll deduction recorded");
  assert.deepEqual(know(pushed("d1"), pushed("d2")).map((row) => row.ids.length), [2]);

  const due = "Due tonight, 11:55 PM — your week of Saturday 2 Jan";
  assert.equal(know(notice("p", "phoenix_crm:plan_reminder", due)).length, 1);
  assert.equal(know(notice("p", "phoenix_crm:plan_reminder", due, { sentAt: "2026-12-27T08:00:00.000Z" })).length, 0, "yesterday's \"tonight\" is over");

  for (const silent of ["password_reset:password_reset_code_created", "birthday:birthday_today", "system:telegram_test"]) assert.equal(know(notice("x", silent, "Reset")).length, 0, silent);
  assert.deepEqual(know(notice("n", "new_module:never_seen", "Something new")).map((row) => row.text), [{ ar: "Something new", en: "Something new" }], "a kind he does not know keeps its own title");

  const [returned] = know(notice("r", "phoenix_crm:plan_returned", "Weekly plan returned: week starting Saturday, 26 December 2026"));
  assert.equal(returned.text.ar, "خطة أسبوع السبت 26 ديسمبر رجعت لك");
  const [closing] = know(notice("c", "sales:closing_published", "Anti Infective — November 2026 Monthly Closing Published"));
  assert.equal(closing.text.ar, "إقفال نوفمبر اتنشر (Anti Infective)");
  const [refused] = know(notice("q", "private_calendar:private_calendar_dispute_decided", "Explanation rejected — 15 Dec 2026"));
  assert.equal(refused.text.en, "Your explanation for Tuesday 15 December was rejected");
}

function testWhatWaitsForTheRepComesFirst() {
  const bell = [notice("a", "module_launch:module_live", "Prospection is now live"), notice("b", "phoenix_crm:validation_not_confirmed", "Validate again: Sami", { needsAction: true, sentAt: "2026-12-26T08:00:00.000Z" })];
  const notices = noticesToKnow(bell, TODAY);
  assert.deepEqual(notices.map((row) => row.ids[0]), ["b", "a"]);
  const answer = bellAnswer({ notices, read: 20, today: TODAY });
  assert.equal(answer.en.h, "1 thing waits for you, and 1 more notice is not opened yet.");
  assert.deepEqual(answer.en.rows[0], [["Validate again: Sami", "read:b|/employee-portals/field-crm/list"], "Yes", "Saturday 26 December"]);
  assert.match(tellNotices(notices).en[1], /^Validate again: Sami\./, "beside the page he says the one that waits");
  assert.equal(readHref({ href: null, ids: ["a", "b"] }), "read:a,b|");
  assert.equal(bellAnswer({ notices: [], read: 20, today: TODAY }).en.h, "There is no new notice.");
}

const REP = { hrId: "MR-1", role: "Medical Rep" };
const person = { au_status: "Active", employment_status: "Active", full_name: "Mona Galal", gender: "Female", hr_id: "MR-1", job_title: "Medical Representative", name_ar: "منى جلال", status: "Active" };
const today = currentCairoDateOnlyIso();
const event = (over: Row): Row => ({ action_url: "/employee-portals/field-crm/list", category: "phoenix_crm", created_at: `${today}T06:00:00+00:00`, employee_hr_id: "MR-1", event_key: String(over.id), event_type: "request_approved", metadata: {}, module: "phoenix_crm", priority: "normal", recipients: ["MR-1"], scheduled_for: today, sent_at: `${today}T06:00:00+00:00`, status: "sent", subject: "Approved: add to list for Sami", test_login_id: null, ...over });

async function testThroughTheDoors() {
  const tables = { automated_payroll_runs: [], employees: [person], fino_asked: [], fino_people: [], notification_events: [event({ id: "e1" }), event({ employee_hr_id: "MR-2", id: "e2", recipients: ["MR-2"], subject: "Approved: add to list for Somebody Else" })], notification_user_states: [] };
  await withPostgrestStandIn({ tables }, async (seen) => {
    const ask = async (who: { hrId: string; role: string }, question: string) => askRoute(devAuthRequest("POST", "/api/fino/answer", who, { ar: true, question, typed: "عندي خصم" }));
    const bell = await (await ask(REP, "bell")).json();
    assert.deepEqual(bell.en.rows.map((row: unknown[]) => (row[0] as string[])[0]), ["Approved: add to list for Sami"], "the rep's own bell, and nobody else's");
    assert.equal((await ask({ hrId: "MR-2", role: "District Manager" }, "bell")).status, 403, "the reps' question");

    const month = today.slice(0, 7);
    assert.equal((await ask(REP, `ded~${month}`)).status, 200);
    for (const asked of ["ded~2020-01", "pay~2026-12", "ded~", "kpi~2026-12-28"]) assert.equal((await ask(REP, asked)).status === 403 || asked === "ded~", true, `${asked} is not a period he offers`);
    const looked = await answerRoute(new Request("http://localhost:3000/api/fino/answer?question=ded~2020-01", { headers: devAuthRequest("POST", "/", REP).headers }));
    assert.equal(looked.status, 403);

    const kept = writesTo(seen, "fino_asked").map(writtenRow).find((row) => String((row as Row).asked).startsWith("خصوماتي في")) as Row;
    assert.deepEqual([kept.question, kept.typed], ["ded", "عندي خصم"], "kept under its own question, so the stars still find it, with the month in its words");
  }, { env: DEV_AUTH_ENV });
}

/** The line stands in the one place every answer is drawn, a person's and a customer's included. */
function testNoAnswerIsOfficial() {
  assert.match(NOT_OFFICIAL.en, /guide only.*not official.*HR/);
  assert.match(NOT_OFFICIAL.ar, /مش رد رسمي.*HR/);
  const engine = readFileSync(new URL("../src/components/fino/fino-engine.js", import.meta.url), "utf8");
  assert.equal(engine.split('<div class="ans">').length, 2, "one place draws an answer");
  const drawn = engine.slice(engine.indexOf('<div class="ans">'), engine.indexOf("out.scrollTop = 0", engine.indexOf('<div class="ans">')));
  assert.match(drawn, /<p class="guide">\$\{ar \? NOT_OFFICIAL\.ar : NOT_OFFICIAL\.en\}<\/p>/);
}

export async function runFinoAsksBackTests() {
  testHeAsksOnlyWhenTheWordsLeaveItOpen();
  testEveryPeriodHeOffersIsOneTheServerTakes();
  testHeAsksWhichQuestion();
  testHeSaysWhenHeIsNotSure();
  testTheBellInHisWords();
  testWhatWaitsForTheRepComesFirst();
  testNoAnswerIsOfficial();
  await testThroughTheDoors();
}
