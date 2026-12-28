/**
 * The HR seats get an answer from EVERY HR page of their own menu (owner, 28 Dec 2026: "now teach Fino the HR"): the
 * Talent Acquisition seat's whole menu, and the HR pages of the HR Manager's, whose account is the Super Admin's. The
 * menu is the app's own, so a page added to it later fails here until Fino can answer from it.
 *
 * And no pay is ever written in his box: somebody may be standing beside the person.
 */
import assert from "node:assert/strict";

import { getNavigationSections } from "@/config/system-navigation";
import { buildPermissionLookup, createAccessContext, permissionMatrix, type PhoenixRole } from "@/lib/auth/permissions";
import { splitAsked } from "@/lib/fino/clarify";
import { holdsPrivate } from "@/lib/fino/hr/hiring-answers";
import { HIRING_DRILLS, HIRING_SOURCES } from "@/lib/fino/hr/hiring-sources";
import { holdReason } from "@/lib/fino/hr/pay-answers";
import { PAY_DRILLS, PAY_SOURCES } from "@/lib/fino/hr/pay-sources";
import { RECORDS_DRILLS, RECORDS_SOURCES } from "@/lib/fino/hr/records-sources";
import { privateReminder } from "@/lib/fino/hr/time-answers";
import { TIME_DRILLS, TIME_SOURCES } from "@/lib/fino/hr/time-sources";
import { hrTopicOf } from "@/lib/fino/hr/topics";
import { isMarketingKey, readMarketingKey } from "@/lib/fino/marketing/press";
import { isAnswer, meansThePage, rankQuestions } from "@/lib/fino/match";
import { offersFor } from "@/lib/fino/people";
import { FINO_LINES, pageNameFor } from "@/lib/fino/questions";
import type { FinoAnswer } from "@/lib/fino/types";
import { getSections } from "@/lib/navigation/active-path";

import { DRAWN as HIRING } from "./support/fino-hr/hiring.ts";
import { DRAWN as PAY } from "./support/fino-hr/pay.ts";
import { DRAWN as RECORDS } from "./support/fino-hr/records.ts";
import { DRAWN as TIME } from "./support/fino-hr/time.ts";
import { withPostgrestStandIn } from "./support/postgrest-stand-in.ts";

/** The headings of the owner's menu that are HR's work. His other pages belong to other jobs. */
const HR_HEADINGS = new Set([
  "Organogram", "Probation", "Planning Calendar", "Hiring", "Employee 360", "My Requests", "Employee Records", "HR Reports", "Plans & Support", "Candidate CVs",
  "Probation Tools", "CV Tools", "Recruitment & Hiring", "CV Pipeline", "Attendance Reports", "Calendars", "Attendance Setup", "Leave Management", "Payroll Management",
  "Automated Payroll", "Expense Desk", "Expense Records", "Field Coaching", "Early Birds", "Spotlight", "Milestones", "Pharmacovigilance", "Approvals Hub",
]);
/** Pages another page's question answers, each with why. */
const ANSWERED_BY: Record<string, string> = {
  // The same requests, read by the approvals desk for every queue at once.
  "/admin/direct-orders": "inb",
  "/admin/market-awareness/inbox": "inb",
  "/admin/marketing-requests/inbox": "inb",
};

/** The page itself: without the /hr side, the tab and the way in. */
const path = (href: string) => href.split(/[?#]/)[0].replace(/^\/hr(?=\/)/, "");
type Page = { heading: string; href: string; label: string };

function menuOf(role: PhoenixRole): Page[] {
  const talent = role === "HR Resourcing";
  const sections = getSections(getNavigationSections(talent ? "hr" : "admin"), talent ? "hr" : "admin", buildPermissionLookup(permissionMatrix, role), role);
  const pages = sections.flatMap((section) => section.items.map((item) => ({ heading: section.label ?? section.id, href: path(item.href), label: item.label })));
  return pages.filter((page) => talent || HR_HEADINGS.has(page.heading));
}
const SEATS: PhoenixRole[] = ["HR Resourcing", "Super Admin"];
const questionsOf = (role: PhoenixRole) => FINO_LINES.filter((question) => question.admin !== null && (!question.seats || (question.seats as readonly string[]).includes(role))).map((question) => ({ ...question, p: pageNameFor(question, role, false) }));
const answers = (question: { admin: string | null; id: string }, href: string) => path(question.admin ?? "") === href || question.id === ANSWERED_BY[href];

function testEveryHrPageAnswers() {
  const missing: string[] = [];
  for (const role of SEATS) {
    const menu = menuOf(role);
    assert.ok(menu.length > 35, `${role} has ${menu.length} pages here, so the menu was not read`);
    const theirs = questionsOf(role);
    for (const page of menu) if (!theirs.some((question) => answers(question, page.href))) missing.push(`${role}: ${page.heading}, ${page.label} (${page.href})`);
  }
  assert.deepEqual(missing, [], "a page with no answer");
  for (const heading of HR_HEADINGS) assert.ok(menuOf("Super Admin").some((page) => page.heading === heading), `the owner's menu has no heading "${heading}" any more`);
}

function testTypingAPageNameOpensItsAnswer() {
  const wrong: string[] = [];
  for (const role of SEATS) {
    const theirs = questionsOf(role).map((question) => [question.id, question] as const);
    const menu = menuOf(role);
    for (const page of menu) {
      const [first] = rankQuestions(theirs, page.label);
      const question = theirs.find(([id]) => id === first[0])![1];
      // Two pages may carry one name; either of them is right.
      const same = menu.filter((other) => other.label === page.label).map((other) => other.href);
      if (!isAnswer(first) || !same.some((href) => answers(question, href))) wrong.push(`${role}: "${page.label}" opens ${isAnswer(first) ? `${question.id} (${question.p})` : "nothing"}`);
    }
  }
  assert.deepEqual(wrong, []);
}

function testEveryQuestionOpensItselfInItsOwnWords() {
  const wrong: string[] = [];
  for (const role of SEATS) {
    const theirs = questionsOf(role).map((question) => [question.id, question] as const);
    for (const [id, question] of theirs) for (const typed of [question.t, question.ar]) {
      const [first] = rankQuestions(theirs, typed);
      if (first[0] !== id) wrong.push(`${role}: "${typed}" opens ${first[0]}, not ${id}`);
    }
  }
  assert.deepEqual(wrong, []);
}

function testEveryQuestionStandsUnderAHeading() {
  const bare = SEATS.flatMap((role) => questionsOf(role).filter((question) => question.section === "job" && question.seats && !hrTopicOf(question.id)).map((question) => `${role}: ${question.id}`));
  assert.deepEqual(bare, []);
}

/** How HR writes it, spelling and all. */
function testWhatHrTypes() {
  const typed: Record<string, Record<string, string>> = {
    "HR Resourcing": {
      "interviews today": "iv", "job ads": "gpost", "medical rep candidates": "gmr", "اسئلة البوت": "gask", "الاذونات بتاعتي": "ymyx", "الاعلانات": "gpost", "البصمه بتاعتي": "ymyf",
      "السيفيهات": "scr", "رصيد اجازاتي": "left", "متقدمين واتساب": "gwa", "مرشحين المندوبين": "gmr", "مقابلات النهارده": "iv", "مين مستني رد على الواتساب": "gchat", "مين هيبدأ": "gjoin", "مين واقف من زمان": "gstuck",
    },
    "Super Admin": {
      "expenses waiting": "zexp", "how many employees": "edir", "is payroll published": "zrun", "medical insurance": "emed", "who has no leave balance": "ybal", "who is on hold in payroll": "zhold",
      "who was late today": "yfin", "الاستقالات": "eexit", "الايام اللي لسه مقررتش فيها": "zday", "البادجات": "ebadge", "التأمين الطبي": "emed", "الشواغر": "vacc", "العقود اللي هتخلص": "contract",
      "المرتبات خلصت؟": "zrun", "المواعيد والمذكرات": "yrem", "مين اتأخر النهارده": "yfin", "مين اتخصم منه الشهر ده": "zded", "مين تحت الاختبار": "eprob", "مين رصيده خلص": "ybal",
      "مين سابنا": "join", "مين على الهولد في المرتبات": "zhold", "مين غايب النهارده": "off", "مين مقبضش": "zslip", "مين معاه لابتوب": "ehold", "مين ناقصه ورق": "edocs",
    },
  };
  const wrong = SEATS.flatMap((role) => {
    const theirs = questionsOf(role).map((question) => [question.id, question] as const);
    return Object.entries(typed[role]).flatMap(([words, id]) => {
      const [first] = rankQuestions(theirs, words);
      return isAnswer(first) && first[0] === id ? [] : [`${role}: "${words}" opens ${isAnswer(first) ? first[0] : "nothing"}, not ${id}`];
    });
  });
  assert.deepEqual(wrong, []);
}

/** The name of a page he has no answer from opens that page, never the nearest question. */
function testAPageWithNoAnswerIsOffered() {
  const theirs = questionsOf("Super Admin").map((question) => [question.id, question] as const);
  const pages = ["View as Seat", "Weekly Sales", "Payroll Report", "Screening Queue"].map((label) => ({ label }));
  const opens = (typed: string) => meansThePage(theirs.find(([id]) => id === rankQuestions(theirs, typed)[0][0])?.[1], typed, pages);
  assert.equal(opens("View as Seat"), true);
  for (const typed of ["Payroll Report", "Screening Queue", "view as", "who is on leave today"]) assert.equal(opens(typed), false, typed);
  // Weekly figures are answered by the published closing (owner, 28 Dec 2026), whatever the page's name.
  assert.equal(meansThePage(FINO_LINES.find((question) => question.id === "smon"), "Weekly Sales", pages), false);
}

const DRAWN: Record<string, FinoAnswer[]> = { ...HIRING, ...RECORDS, ...TIME, ...PAY };
const SOURCES: Record<string, unknown> = { ...HIRING_SOURCES, ...RECORDS_SOURCES, ...TIME_SOURCES, ...PAY_SOURCES };
const DRILLS: Record<string, unknown> = { ...HIRING_DRILLS, ...RECORDS_DRILLS, ...TIME_DRILLS, ...PAY_DRILLS };
/** The answers about an expense claim, whose amount is not pay. Every other one names no money at all. */
const MONEY_ALLOWED = (id: string) => /outstation/.test(FINO_LINES.find((question) => question.id === id)?.admin ?? "");

function testEveryAnswerIsWholeAndNamesNoPay() {
  assert.deepEqual(Object.keys(DRAWN).sort(), Object.keys(SOURCES).sort(), "every question is drawn here, full and empty");
  const ids = new Set<string>(FINO_LINES.map((question) => question.id));
  for (const [id, drawn] of Object.entries(DRAWN)) {
    assert.ok(drawn.length > 1, `${id} is drawn once only`);
    for (const answer of drawn) {
      const cells = [...answer.en.rows, ...answer.ar.rows].flat();
      const words = [answer.en.h, answer.en.s, answer.ar.h, answer.ar.s, ...(answer.en.d ?? []), ...(answer.ar.d ?? []), ...cells.map((cell) => (Array.isArray(cell) ? cell[0] : cell))].join(" ");
      assert.ok(!/undefined|NaN|null|\[object|Infinity|ZZ-\d/.test(words), `${id} says ${words}`);
      if (!MONEY_ALLOWED(id)) assert.ok(!/EGP|جنيه|\bLE\b/.test(words), `${id} names money: ${words}`);
      for (const sheet of [answer.en, answer.ar]) {
        assert.ok(sheet.h.trim(), `${id} has no headline`);
        assert.ok(sheet.cols.length <= 4, `${id} has ${sheet.cols.length} columns, more than a phone holds`);
        assert.ok(sheet.rows.every((row) => row.length === sheet.cols.length), `${id} has a row that does not fit its columns`);
      }
      assert.ok(/[\u0600-\u06ff]/.test(answer.ar.h), `${id} has no Arabic headline`);
      assert.ok(!/موظف واحد (?:\S+وا|ليهم|عندهم|معاهم)(?=[ .،]|$)/.test(words), `${id} speaks of one person as of many: ${words}`);
      assert.ok(answer.actions.length > 0, `${id} opens no page`);
      for (const next of answer.next) assert.ok(ids.has(next), `${id} offers "${next}", which is no question`);
      for (const href of cells.flatMap((cell) => (Array.isArray(cell) ? [cell[1]] : [])).concat(answer.actions.map((action) => action.href))) {
        if (!href.startsWith("ask:@") || !isMarketingKey(href.slice(5))) continue;
        const key = readMarketingKey(href.slice(5));
        assert.ok(key && DRILLS[key.id], `${id} has a name that opens nothing: ${href}`);
        assert.equal(splitAsked(href.slice(4)).when, null, `${id}: "~" begins a month or a day (clarify.ts), so no key holds one: ${href}`);
      }
    }
  }
}

/** What somebody typed by hand can hold pay, an illness or a phone number, so it stays on its page. */
function testTypedWordsStayOnThePage() {
  for (const typed of ["sick leave after surgery", "loan 500", "Carried forward from July 2026 — paid by hand", "owes 1200"]) assert.equal(holdReason(typed).en, "Written on the page", typed);
  assert.equal(holdReason("111").en, "Form 111 is missing");
  assert.equal(holdReason("Carried forward from November 2026 — 111").en, "Form 111 is missing");
  assert.equal(holdReason(" ").en, "No reason written");
  for (const typed of ["8 years, now 9000", "born 1998", "call 010 1234 5678", "expected salary is high"]) assert.equal(holdsPrivate(typed), true, typed);
  assert.equal(holdsPrivate("8 years in pharma"), false);
  for (const title of ["Second warning letter for Sherif", "Call her on 01012345678", "advance for Mona", "إنذار تاني لـ شريف", "ميعاد العملية بتاعته"]) assert.equal(privateReminder(title), true, title);
  for (const title of ["Send the holiday list", "Print the badges", "اطبعوا الكروت"]) assert.equal(privateReminder(title), false, title);
}

/** Somebody who applied to HR itself is never shown to the Talent Acquisition seat, an accepted offer included. */
async function testAnHrApplicantIsNotTold() {
  const offer = (id: string, candidate_name: string, title: string) => ({ candidate_name, created_at: "2026-12-20T09:00:00Z", id, start_date: "2027-01-10", status: "accepted", title, updated_at: "2026-12-20T09:00:00Z" });
  const tables = { offer_joining_pending: [], offers: [offer("1", "Hany Samir", "Medical Representative"), offer("2", "Mona Adel", "Talent Acquisition")] };
  await withPostgrestStandIn({ tables }, async () => {
    const names = async (role: PhoenixRole) => (await offersFor(createAccessContext({ hrId: "ZZ-1", loginId: "someone", role, source: "session" }))).map((row) => row.candidateName).sort();
    assert.deepEqual(await names("HR Resourcing"), ["Hany Samir"]);
    assert.deepEqual(await names("Super Admin"), ["Hany Samir", "Mona Adel"]);
  });
}

export async function runFinoHrTests() {
  testEveryHrPageAnswers();
  testTypingAPageNameOpensItsAnswer();
  testEveryQuestionOpensItselfInItsOwnWords();
  testWhatHrTypes();
  testEveryQuestionStandsUnderAHeading();
  testAPageWithNoAnswerIsOffered();
  testEveryAnswerIsWholeAndNamesNoPay();
  testTypedWordsStayOnThePage();
  await testAnHrApplicantIsNotTold();
}
