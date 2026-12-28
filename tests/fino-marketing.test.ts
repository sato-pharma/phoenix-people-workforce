/**
 * The three marketing seats get an answer from EVERY page of their own menu (owner, 28 Dec 2026: "be 100% he is
 * answering from any module they have"). The menu is the portal's own, so a page added to it later fails here until
 * Fino can answer from it.
 */
import assert from "node:assert/strict";

import type { PhoenixRole } from "@/lib/auth/permissions";
import { resolveEmployeePortalNavVisibility } from "@/lib/employee-portal/navigation";
import { splitAsked } from "@/lib/fino/clarify";
import { BUSINESS_DRILLS, BUSINESS_SOURCES } from "@/lib/fino/marketing/business-sources";
import { KPIS_DRILLS, KPIS_SOURCES } from "@/lib/fino/marketing/kpis-sources";
import { PEOPLE_DRILLS, PEOPLE_SOURCES } from "@/lib/fino/marketing/people-sources";
import { isMarketingKey, readMarketingKey } from "@/lib/fino/marketing/press";
import { VISITS_DRILLS, VISITS_SOURCES } from "@/lib/fino/marketing/visits-sources";
import { isAnswer, rankQuestions } from "@/lib/fino/match";
import { FINO_LINES } from "@/lib/fino/questions";
import type { FinoAnswer } from "@/lib/fino/types";
import { portalRowsFor } from "@/lib/navigation/module-launch-store";

import { DRAWN as BUSINESS } from "./support/fino-marketing/business.ts";
import { DRAWN as KPIS } from "./support/fino-marketing/kpis.ts";
import { DRAWN as PEOPLE } from "./support/fino-marketing/people.ts";
import { DRAWN as VISITS } from "./support/fino-marketing/visits.ts";

const SEATS: Array<[PhoenixRole, string]> = [["Marketing Manager", "Head Office"], ["Group Product Manager", "Pedia"], ["Product Manager", "Pedia"]];
/** Pages another page's question answers. Weekly figures are never said: the published closing is (owner, 28 Dec 2026). */
const ANSWERED_BY: Record<string, string> = { "/employee-portals/weekly-sales": "smon" };

const path = (href: string) => href.split(/[?#]/)[0];
const questionsOf = (role: PhoenixRole) => FINO_LINES.filter((question) => question.portal !== null && (!question.seats || question.seats.includes(role))).map((question) => ({ ...question, p: question.portalName ?? question.p }));

/**
 * The menu each of the three really gets, read on production on 28 Dec 2026. The Phoenix CRM pages that stay off belong
 * to whoever holds or runs a territory: Daily Forecast, Place checks, My map, Far-visit week and Suspicious.
 */
function menuOf(role: PhoenixRole, line: string) {
  // crm, forecast, place checks, double visits, my map, far visits, potential, potential vs sales, suspicious, prospection, summary
  const crm = [true, false, false, true, false, false, true, true, false, true, true] as const;
  const rows = portalRowsFor(resolveEmployeePortalNavVisibility(role, role, line, line, "ZZ-1", true, false, ...crm));
  return new Map(rows.map((row) => [path(row.href), row.label]));
}

function testEveryPageOfTheirMenuAnswers() {
  const missing: string[] = [];
  for (const [role, line] of SEATS) {
    const theirs = questionsOf(role);
    const menu = menuOf(role, line);
    assert.ok(menu.size > 50, `${role} has ${menu.size} pages here, so the menu was not read`);
    for (const [href, label] of menu) {
      const answered = theirs.some((question) => path(question.portal ?? "") === href || question.id === ANSWERED_BY[href]);
      if (!answered) missing.push(`${role}: ${label} (${href})`);
    }
  }
  assert.deepEqual(missing, [], "a page with no answer");
}

/** Somebody who types the page's own name gets that page's answer, not another's. */
function testTypingAPageNameOpensItsAnswer() {
  const wrong: string[] = [];
  for (const [role, line] of SEATS) {
    const theirs = questionsOf(role);
    for (const [href, label] of menuOf(role, line)) {
      const [first] = rankQuestions(theirs.map((question) => [question.id, question] as const), label);
      const question = theirs.find((entry) => entry.id === first[0])!;
      if (!isAnswer(first) || (path(question.portal ?? "") !== href && question.id !== ANSWERED_BY[href])) wrong.push(`${role}: "${label}" opens ${question.id} (${question.p})`);
    }
  }
  assert.deepEqual(wrong, []);
}

function testEveryQuestionOpensItselfInItsOwnWords() {
  for (const [role] of SEATS) {
    const theirs = questionsOf(role).map((question) => [question.id, question] as const);
    for (const [id, question] of theirs) for (const typed of [question.t, question.ar]) assert.equal(rankQuestions(theirs, typed)[0][0], id, `${role}: "${typed}"`);
  }
}

/** How a marketer writes it, spelling and all. */
function testWhatAMarketerTypes() {
  const theirs = questionsOf("Group Product Manager").map((question) => [question.id, question] as const);
  const wrong = Object.entries({
    "الاستوك": "stock",
    "الاعتراضات": "said",
    "الايرلي بيرد": "kbird",
    "البصمه بتاعتي": "hatt",
    "الدبل فيزت": "vride",
    "السيفيهات": "hcv",
    "الطلبات اللي خسرت": "bloss",
    "المنافسين": "bprice",
    "خرجت مع مين": "vmine",
    "دكاتره جديده": "kpros",
    "طلبات الماركتنج بتاعتي فين": "mreq",
    "كام صرفنا على الدكاتره": "bcust",
    "مين اكتر صيدليه بتشتري": "buy",
    "مين تحت الاختبار": "hpro",
    "مين غايب النهارده": "hlvt",
    "مين في فريقي ومديرهم مين": "hteam",
    "مين مبعتش الخطه": "vteam",
    "مين مزارش عملاؤه": "tcov",
    "مين المندوبين اللي الكول ريت بتاعهم قليل": "kcall",
    "ندوات": "baware",
    "visits yesterday": "vlist",
    "which doctors cost the most": "bcust",
  }).flatMap(([typed, id]) => {
    const [first] = rankQuestions(theirs, typed);
    return isAnswer(first) && first[0] === id ? [] : [`"${typed}" opens ${isAnswer(first) ? first[0] : "nothing"}, not ${id}`];
  });
  assert.deepEqual(wrong, []);
}

const DRAWN: Record<string, FinoAnswer[]> = { ...BUSINESS, ...KPIS, ...PEOPLE, ...VISITS };
const SOURCES: Record<string, unknown> = { ...BUSINESS_SOURCES, ...KPIS_SOURCES, ...PEOPLE_SOURCES, ...VISITS_SOURCES };
const DRILLS: Record<string, unknown> = { ...BUSINESS_DRILLS, ...KPIS_DRILLS, ...PEOPLE_DRILLS, ...VISITS_DRILLS };

function testEveryAnswerIsWhole() {
  assert.deepEqual(Object.keys(DRAWN).sort(), Object.keys(SOURCES).sort(), "every question is drawn here, full and empty");
  const ids = new Set<string>(FINO_LINES.map((question) => question.id));
  for (const [id, answers] of Object.entries(DRAWN)) {
    assert.ok(answers.length > 1, `${id} is drawn once only`);
    for (const answer of answers) {
      const cells = [...answer.en.rows, ...answer.ar.rows].flat();
      const words = [answer.en.h, answer.en.s, answer.ar.h, answer.ar.s, ...(answer.en.d ?? []), ...(answer.ar.d ?? []), ...cells.map((cell) => (Array.isArray(cell) ? cell[0] : cell))].join(" ");
      assert.ok(!/undefined|NaN|null|\[object|Infinity|ZZ-\d/.test(words), `${id} says ${words}`);
      for (const sheet of [answer.en, answer.ar]) {
        assert.ok(sheet.h.trim(), `${id} has no headline`);
        assert.ok(sheet.rows.every((row) => row.length === sheet.cols.length), `${id} has a row that does not fit its columns`);
      }
      assert.ok(/[\u0600-\u06ff]/.test(answer.ar.h), `${id} has no Arabic headline`);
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

/** Somebody with no target is neither the closest to it nor the furthest, and it is never written as 0%. */
function testNoTargetIsSaid() {
  const [review] = BUSINESS.bdist;
  assert.match(review.en.h, /Mona Adel the furthest at 32\.1%/);
  assert.equal(review.en.rows.at(-1)?.[3], "No target");
}

export async function runFinoMarketingTests() {
  testEveryPageOfTheirMenuAnswers();
  testEveryQuestionOpensItselfInItsOwnWords();
  testTypingAPageNameOpensItsAnswer();
  testWhatAMarketerTypes();
  testEveryAnswerIsWhole();
  testNoTargetIsSaid();
}
