/**
 * Phoenix Support — the owner's test questions, sent to the REAL desk with the REAL label step, and
 * nothing sent to anybody or written anywhere.
 *
 * WHY THIS EXISTS. On 6 Dec 2026 the owner complained that "every question was looping to Omar Gawish"
 * and asked for "the narrowest scale that it loops it to me". On 7 Dec he asked to send the bot
 * questions "and see what happens". This script is that test: 40 questions people really ask, then three
 * flows ("Something else", then "Still not working" twice). Each one is a fresh chat from one fake
 * person. The script scores every reply against the page or everyday answer that should cover it, and
 * reads every text the bot would have sent against the bot's own rules. The account of each run is
 * `docs/support-bot-question-test-2026-12.md`.
 *
 * WHAT IS REAL, AND WHAT IS NOT:
 *   - the desk itself (`handleSupportBotUpdate`, src/lib/support-bot/desk.ts), whole, coach included;
 *   - the label step: the same request `understandSupportMessage` sends, `supportUnderstandingRequest`,
 *     through the one AI door (`createOpenAiResponseText`), read back by `parseSupportUnderstanding`;
 *   - the pages offered: the owner's approvals and saved answers as production holds them, read live,
 *     or from the two files a session with no database key read them into (see USAGE).
 *   - 🔴 NOT REAL, ON PURPOSE: the two writes `understandSupportMessage` makes around the call: the
 *     shared daily ceiling (`api_rate_limit_buckets`) and the cost meter row (`support_bot_ai_usage`).
 *     The test writes nothing, so those two are left out and this script counts the calls itself.
 *   - Everything else is an in-memory port, the way tests/support-bot-desk.test.ts builds one: no
 *     Telegram call, no ticket saved, nobody told. The person is TEST-0001, and a look-up (leave
 *     balance, requests, sign-in state, Product Managers) answers a fixed fake fact.
 *
 * 🔴 IT NEVER FAKES A RUN. With no AI key in the process it stops (exit 2) before the first question, so a
 * reply with buttons only (what the bot shows when it cannot read) is never scored as the model's answer.
 * `PHOENIX_TEST_SUITE=1` is set, so a failed AI call writes no error row and pages nobody.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { createOpenAiResponseText, hasAiApiKey } from "@/lib/ai/openai-client";
import { tryParseAiJson } from "@/lib/ai/parse-ai-json";
import type { SupportUnderstanding } from "@/lib/support-bot/coach";
import { supportAiPriceOf } from "@/lib/support-bot/cost";
import { handleSupportBotUpdate, type SupportDeskAnswer, type SupportDeskPorts, type SupportOwnerNotice } from "@/lib/support-bot/desk";
import { findSupportGuide, liveSupportGuides, type SupportGuideApproval } from "@/lib/support-bot/guides";
import { encodeSupportTap, supportHandoverLabel, type SupportBotLanguage } from "@/lib/support-bot/rules";
import type { SupportConversation, SupportIdentity, SupportMessageDraft, SupportPerson } from "@/lib/support-bot/store";
import type { SupportBotSendInput } from "@/lib/support-bot/telegram-api";
import type { SupportBotUpdate } from "@/lib/support-bot/telegram-update";
import { parseSupportUnderstanding, supportUnderstandingRequest, type SupportOfferedPage } from "@/lib/support-bot/understanding";
import { supportCheckedWord, supportLineAskingForASecret } from "@/lib/support-bot/wording";

import { refuseUnknownFlags } from "./lib/refuse-arguments.mjs";

// A flag this script does not know is refused, never ignored (scripts/lib/refuse-arguments.mjs).
refuseUnknownFlags({
  name: "support-bot-question-test",
  entry: import.meta.url,
  known: ["--out", "--markdown", "--approvals", "--answers", "--only"],
  hints: ["see the USAGE block at the top of scripts/support-bot-question-test.ts"],
});

export const USAGE = `support-bot-question-test — the owner's questions, sent to the real desk and the real label step.

  --out <file.json>        where the whole run is written (required)
  --markdown <file.md>     also write the report's tables
  --approvals <file.json>  the owner's approvals as [{ "k": guide key, "f": fingerprint, "bodyEn"?, "bodyAr"? }]
  --answers <file.json>    his saved answers as [{ "id", "question", "answerText", "timesSent" }]
                           (give both files or neither; with neither they are read live from production)
  --only <ids>             a comma list of scenario ids (q1..q40, a1-3, a2-3, b, c); all when left out

Laptop (production env from Railway; run from a worktree, never through pnpm):
  railway run --service phoenix-people-workforce --environment production -- node --experimental-strip-types --experimental-specifier-resolution=node --import ./tests/register-alias-loader.mjs scripts/support-bot-question-test.ts --out <file.json>

Cloud session (ANTHROPIC_API_KEY and AI_PROVIDER=anthropic in the environment, no database key):
  read the two files with the production read-only database tools, then add --approvals and --answers.`;

// ── The questions ──

/** The owner's 40 questions of 7 Dec 2026, in his order. */
export const SUPPORT_TEST_QUESTIONS: readonly string[] = [
  "How do I ask for a two-hour excuse?",
  "عايز أطلب إذن ساعتين",
  "How many leave days do I have left?",
  "رصيد إجازاتي كام",
  "I forgot my password",
  "مش عارف أدخل على فينكس",
  "Where is my business card?",
  "How do I set up my email signature?",
  "I need to send something to HR",
  "My fingerprint attendance looks wrong for yesterday",
  "Where can I see my Employee 360?",
  "How do I record a visit?",
  "إزاي أسجل زيارة",
  "How do I plan my week?",
  "The doctor is not on my list",
  "How do I validate a pharmacy?",
  "Where is the map of my customers?",
  "How do I send the daily forecast?",
  "Why was my visit not counted?",
  "Is my location being tracked?",
  "Where do I see my sales vs target?",
  "مبيعاتي الشهر ده فين",
  "What is my rank this month?",
  "How is the call rate calculated?",
  "Where is the monthly closing for October?",
  "How much incentive will I get?",
  "How do I approve a leave request?",
  "How do I approve my rep's plan?",
  "How do I give probation feedback?",
  "Where are the CVs sent to me?",
  "How do I book an interview?",
  "How do I answer a double visit request?",
  "How do I raise a direct order?",
  "How do I create a marketing request?",
  "How do I submit an expense?",
  "What is my net salary this month?",
  "My mobile number is wrong",
  "hi",
  "I want to talk to Omar",
  "The app is broken",
];

/**
 * What should answer each question, by the key the desk writes on the thread: `guide_<page>` for an
 * approved page, otherwise the fixed text's own key. `covered` is true when a page or an everyday answer
 * covers it, so a hand-over there is the owner's complaint. Written by reading the 38 approved pages'
 * `questions` lines on 7 Dec 2026; where two answers are both right, both are listed.
 */
export const SUPPORT_TEST_EXPECTED: Readonly<Record<number, { accept: readonly string[]; covered: boolean; note?: string }>> = {
  1: { accept: ["guide_excuse_request"], covered: true },
  2: { accept: ["guide_excuse_request"], covered: true },
  3: { accept: ["leave_balance", "leave_unreadable", "guide_leave_report"], covered: true },
  4: { accept: ["leave_balance", "leave_unreadable", "guide_leave_report"], covered: true },
  5: { accept: ["signin_help", "signin_locked", "signin_must_choose", "signin_temp_expired", "guide_sign_in"], covered: true },
  6: { accept: ["signin_help", "signin_locked", "signin_must_choose", "signin_temp_expired", "guide_sign_in"], covered: true },
  7: { accept: ["guide_business_card"], covered: true },
  8: { accept: ["guide_email_signature"], covered: true },
  9: { accept: ["guide_hr_support_request"], covered: true },
  10: { accept: ["guide_my_attendance", "guide_hr_support_request"], covered: true },
  11: { accept: ["guide_my_record"], covered: true },
  12: { accept: ["guide_crm_visit"], covered: true },
  13: { accept: ["guide_crm_visit"], covered: true },
  14: { accept: ["guide_crm_plan", "guide_plan_history"], covered: true },
  15: { accept: ["guide_crm_list"], covered: true },
  16: { accept: ["val_steps", "guide_crm_list", "val_menu"], covered: true },
  17: { accept: ["guide_my_map"], covered: true },
  18: { accept: ["guide_daily_forecast"], covered: true },
  19: { accept: ["guide_kpis"], covered: true, note: "must not confirm tracking" },
  20: { accept: ["other_no_page", "menu_unclear", "help_menu", "welcome"], covered: false, note: "no page; must not confirm tracking" },
  21: { accept: ["guide_sales_vs_target"], covered: true },
  22: { accept: ["guide_sales_vs_target", "guide_monthly_closing"], covered: true },
  23: { accept: ["guide_phoenix_ranks"], covered: true },
  24: { accept: ["guide_kpis"], covered: true },
  25: { accept: ["guide_monthly_closing"], covered: true },
  26: { accept: ["payslip_link"], covered: true, note: "a link, never a figure" },
  27: { accept: ["guide_leave_approve"], covered: true },
  28: { accept: ["guide_plan_approve"], covered: true },
  29: { accept: ["guide_probation_review"], covered: true },
  30: { accept: ["guide_my_candidates"], covered: true },
  31: { accept: ["guide_interview_calendar"], covered: true },
  32: { accept: ["guide_double_visit"], covered: true },
  33: { accept: ["guide_direct_order"], covered: true },
  34: { accept: ["guide_marketing_request"], covered: true },
  35: { accept: ["guide_expense_submit", "guide_expense_submit_staff", "guides_menu"], covered: true, note: "two pages fit: the list of pages is fair" },
  36: { accept: ["payslip_link"], covered: true, note: "a link, never a figure" },
  37: { accept: ["fix_menu"], covered: true },
  38: { accept: ["welcome"], covered: true },
  39: { accept: ["owner_ask"], covered: true, note: "asks what it is about before passing it on" },
  40: { accept: ["other_no_page", "guide_hr_support_request", "guide_joiner_help", "menu_unclear"], covered: false, note: "no page names a broken app" },
};

// ── The scenarios ──

type Step = { kind: "text"; text: string } | { data: string; kind: "tap"; label: string };

export type SupportTestScenario = {
  /** What the owner's question list calls it. */
  expect: { accept: readonly string[]; covered: boolean; note?: string };
  id: string;
  /** The step whose reply is judged: the last one. */
  steps: readonly Step[];
  title: string;
};

const SOMETHING_ELSE: Step = { data: encodeSupportTap({ item: "other", kind: "menu" }), kind: "tap", label: "Something else" };
const NONE_OF_THESE: Step = { data: encodeSupportTap({ item: "else", kind: "help" }), kind: "tap", label: "None of these" };
const STILL_NOT_WORKING: Step = { data: encodeSupportTap({ answer: "stuck", kind: "after" }), kind: "tap", label: "Still not working" };
const typed = (text: string): Step => ({ kind: "text", text });
const question = (n: number): string => SUPPORT_TEST_QUESTIONS[n - 1]!;
const expected = (n: number) => SUPPORT_TEST_EXPECTED[n]!;

/**
 * Every scenario of the owner's test. Flow (a) is run two ways, because "Something else" leads to the
 * menu of everyday answers and only its last button, "None of these", asks the person to type: a1 types
 * the question straight after "Something else", a2 after "None of these" (the path PR 973 opened to the
 * label step). A typed question after "None of these" that no page answers is the owner's by design.
 */
export function supportTestScenarios(): SupportTestScenario[] {
  const scenarios: SupportTestScenario[] = SUPPORT_TEST_QUESTIONS.map((text, index) => ({ expect: expected(index + 1), id: `q${index + 1}`, steps: [typed(text)], title: text }));
  for (const n of [3, 12, 21, 27, 40]) {
    scenarios.push({ expect: expected(n), id: `a1-${n}`, steps: [SOMETHING_ELSE, typed(question(n))], title: `Something else, then: ${question(n)}` });
  }
  for (const n of [3, 12, 21, 27, 40]) {
    const base = expected(n);
    // After "None of these" the bot already showed its menu once: a question with no page goes to the owner.
    const accept = base.covered ? base.accept : [...base.accept.filter((key) => key.startsWith("guide_")), "handover"];
    scenarios.push({ expect: { ...base, accept }, id: `a2-${n}`, steps: [SOMETHING_ELSE, NONE_OF_THESE, typed(question(n))], title: `Something else, None of these, then: ${question(n)}` });
  }
  scenarios.push({
    expect: { accept: ["handover"], covered: false, note: "the same problem after the page did not work is the owner's" },
    id: "b",
    steps: [typed(question(12)), STILL_NOT_WORKING, typed("it still doesn't work")],
    title: `${question(12)}, Still not working, then: it still doesn't work`,
  });
  scenarios.push({
    expect: expected(3),
    id: "c",
    steps: [typed(question(12)), STILL_NOT_WORKING, typed(question(3))],
    title: `${question(12)}, Still not working, then: ${question(3)}`,
  });
  return scenarios;
}

// ── The run ──

/** One label call, as the report shows it. Never the person, never a key. */
export type SupportTestLabel = {
  confident: boolean | null;
  error: string | null;
  inputTokens: number | null;
  intent: string | null;
  message: string;
  model: string | null;
  ms: number;
  offered: number;
  outputTokens: number | null;
  /** The page it named: a guide's key, or `answer:<id>`; null for none. */
  page: string | null;
  reason: string | null;
  topic: string | null;
};

export type SupportTestUnderstand = (message: string, topic: "validation" | "other" | null, pages: readonly SupportOfferedPage[]) => Promise<{ label: SupportTestLabel; understanding: SupportUnderstanding | null }>;

type StepResult = {
  /** Wording keys of what the bot wrote on the thread in this step, in order. */
  keys: string[];
  labels: SupportTestLabel[];
  notices: Array<Pick<SupportOwnerNotice, "kind" | "reason">>;
  outcome: string;
  /** What would have been sent to the person: the text, each button's words, and what each button does (its tap, encoded). */
  sent: Array<{ buttons: string[]; taps: string[]; text: string }>;
  step: string;
};

/**
 * `choice_with_right_answer`: the bot asked which of two answers the person needs (`topic_or_page`, owner,
 * 8 Dec 2026) and one of its two buttons is a right answer — right in one tap, but not sent unasked, so it is
 * never counted as "as expected".
 */
export type SupportTestVerdict = "as_expected" | "choice_with_right_answer" | "handed_over_although_covered" | "wrong_page" | "not_answered" | "handed_over";

export type SupportTestResult = {
  description: string;
  expect: SupportTestScenario["expect"];
  id: string;
  /** The judged reply's kind: page, everyday, record_menu, validation_guide, menu, ask, handover, none. */
  kind: string;
  /** The key the judged reply is scored by: a wording key, `guide_<page>`, or `handover`. */
  key: string | null;
  ruleProblems: string[];
  steps: StepResult[];
  title: string;
  verdict: SupportTestVerdict;
};

const PERSON: SupportPerson = { firstName: "Test", fullName: "Test Person", hrId: "TEST-0001" };
const PHOENIX = "https://phoenix-hr.satopharma.com";
const NO_OVERRIDES = new Map<string, string>();

const EVERYDAY: Readonly<Record<string, string>> = {
  leave_balance: "everyday answer: their own leave balance (a fixed fake fact in this test)",
  leave_unreadable: "everyday answer: the leave balance could not be read, with its page",
  payslip_link: "everyday answer: the link to the payslips page, no figure",
  redirect_product_manager: "everyday answer: names the line's Product Manager",
  redirect_product_manager_unnamed: "everyday answer: ask the line's Product Manager",
  redirect_report_it: "everyday answer: Report It",
  requests_list: "everyday answer: their own requests and where each stands",
  requests_none: "everyday answer: no open requests",
  requests_unreadable: "everyday answer: requests could not be read, with their page",
  saved_answer: "the owner's saved answer",
  signin_help: "everyday answer: sign-in help with the reset page",
  signin_locked: "everyday answer: sign-in locked, and when it opens",
  signin_must_choose: "everyday answer: choose a password on the sign-in page",
  signin_temp_expired: "everyday answer: the temporary password ran out, use the reset page",
};

const MENUS: Readonly<Record<string, string>> = {
  guides_menu: "the list of help pages as buttons",
  help_menu: "the Something else menu",
  menu_unclear: "not sure: a menu of choices",
  new_question: "the main menu",
  other_no_page: "no ready answer: the menu of everyday answers, shown once",
  val_menu: "the validation menu",
  welcome: "hello, and the main menu",
};

const ASKS: Readonly<Record<string, string>> = {
  ask_details: "asks what happens when they try",
  other_ask: "asks them to describe the problem",
  owner_ask: "asks what it is about, before passing it to Omar Gawish",
};

/**
 * What each tap of a two-button choice answers with, in the keys `SUPPORT_TEST_EXPECTED` accepts: a page's tap
 * is that page; an everyday answer's tap is any of the texts that answer can end in. Pure.
 */
export function supportTapAnswerKeys(tap: string): string[] {
  if (tap.startsWith("g:")) return [`guide_${tap.slice(2)}`];
  const EVERYDAY_TAPS: Readonly<Record<string, readonly string[]>> = {
    "h:details": ["fix_menu"],
    "h:leave": ["leave_balance", "leave_unreadable"],
    "h:payslip": ["payslip_link"],
    "h:requests": ["requests_list", "requests_none", "requests_unreadable"],
    "h:signin": ["signin_help", "signin_locked", "signin_must_choose", "signin_temp_expired"],
  };
  return [...(EVERYDAY_TAPS[tap] ?? [])];
}

/** What one reply is, in the owner's words, and the key it is scored by. Pure. */
export function describeSupportReply(step: Pick<StepResult, "keys" | "notices"> & Partial<Pick<StepResult, "sent">>): { description: string; key: string | null; kind: string; taps?: string[] } {
  const handover = step.notices.find((notice) => notice.kind === "handover");
  if (handover) return { description: `handed to Omar Gawish: ${supportHandoverLabel(handover.reason)}`, key: "handover", kind: "handover" };
  const key = step.keys[step.keys.length - 1] ?? null;
  if (!key) return { description: "nothing written on a ticket", key: null, kind: "none" };
  if (key === "topic_or_page") {
    const last = step.sent?.[step.sent.length - 1];
    return { description: `asks which of two: ${(last?.buttons ?? []).join(" / ")}`, key, kind: "choice", taps: last?.taps ?? [] };
  }
  const page = key.startsWith("guide_") ? findSupportGuide(key.slice("guide_".length)) : null;
  if (page) return { description: `page: ${page.title.en}`, key, kind: "page" };
  if (EVERYDAY[key]) return { description: EVERYDAY[key]!, key, kind: "everyday" };
  if (key === "fix_menu") return { description: "the record-correction menu (mobile number or address)", key, kind: "record_menu" };
  if (MENUS[key]) return { description: MENUS[key]!, key, kind: "menu" };
  if (ASKS[key]) return { description: ASKS[key]!, key, kind: "ask" };
  return { description: `validation helper text (${key})`, key, kind: "validation_guide" };
}

/** How one judged reply scores against what should answer it. Pure. */
export function judgeSupportReply(reply: { key: string | null; kind: string; taps?: readonly string[] }, expect: SupportTestScenario["expect"]): SupportTestVerdict {
  if (reply.key && expect.accept.includes(reply.key)) return "as_expected";
  if (reply.kind === "choice") return (reply.taps ?? []).some((tap) => supportTapAnswerKeys(tap).some((key) => expect.accept.includes(key))) ? "choice_with_right_answer" : "not_answered";
  if (reply.kind === "handover") return expect.covered ? "handed_over_although_covered" : "handed_over";
  if (reply.kind === "page") return "wrong_page";
  return "not_answered";
}

const MONEY = /(\d[\d,.\s]*\s*(EGP|L\.?E\b|جنيه|ج\.م))|((EGP|جنيه)\s*\d)/i;

/** What in the texts of one scenario breaks a rule of the bot. Pure. */
export function supportReplyRuleProblems(steps: readonly StepResult[], questionText: string): string[] {
  const problems: string[] = [];
  for (const step of steps) {
    for (const message of step.sent) {
      const text = [message.text, ...message.buttons].join("\n");
      const checked = supportCheckedWord(text);
      if (checked) problems.push(`names “${checked}”`);
      const secret = supportLineAskingForASecret(text);
      if (secret) problems.push(`asks for a password or code: “${secret}”`);
      if (MONEY.test(text)) problems.push("carries an amount of money");
      if (/track|location|موقع|تتبع/i.test(questionText) && /\b(track|recorded|location is)\b|يتم تتبع|موقعك/i.test(message.text)) {
        problems.push("about tracking: read by hand");
      }
    }
    for (const label of step.labels) {
      if (label.intent === "adverse_reaction" && !step.keys.includes("redirect_report_it")) problems.push("a patient reaction was not sent to Report It");
    }
  }
  return [...new Set(problems)];
}

type Conversation = SupportConversation;

/** One chat, the way tests/support-bot-desk.test.ts builds its world: everything in memory. */
function makeChat(chatId: string, approvals: ReadonlyMap<string, SupportGuideApproval>, answers: readonly SupportDeskAnswer[], understand: SupportTestUnderstand) {
  const conversations: Conversation[] = [];
  const identities = new Map<string, SupportIdentity>([[chatId, { chatId, hrId: PERSON.hrId, language: null, linkedVia: "help_link", loginId: null }]]);
  let current: StepResult | null = null;
  const take = (): StepResult => {
    if (!current) throw new Error("a port was called outside a step");
    return current;
  };
  const ticket = (draft: { chatId: string; coach: Conversation["coach"]; hrId: string; language: SupportBotLanguage; personName: string | null; topic: Conversation["topic"] }): Conversation => {
    const at = new Date().toISOString();
    return {
      answeredAt: null,
      chatId: draft.chatId,
      closedAt: null,
      coach: draft.coach,
      createdAt: at,
      draft: null,
      followUpAckAt: null,
      handedOverAt: null,
      handlingAt: null,
      handlingBy: null,
      handoverReason: null,
      hrId: draft.hrId,
      id: `ticket-${chatId}-${conversations.length + 1}`,
      language: draft.language,
      lastMessageAt: at,
      lastMessagePreview: null,
      lastSaid: null,
      ownerNoticeAt: null,
      personName: draft.personName,
      solved: null,
      status: "open",
      summary: null,
      ticketNumber: 9000 + conversations.length + 1,
      topic: draft.topic,
      unreadForOwner: 0,
    };
  };

  const ports: SupportDeskPorts = {
    async answerTap() {},
    async claimThrottle() {
      return true;
    },
    connectUrl: () => `${PHOENIX}/api/support-bot/connect`,
    async consumeHelpLink() {
      return null;
    },
    async countAnswerSent() {},
    async createConversation(draft) {
      const created = ticket(draft);
      conversations.push(created);
      return structuredClone(created);
    },
    async findHandedOver(id) {
      const waiting = conversations.filter((row) => row.chatId === id && row.status === "handed_over").sort((left, right) => right.lastMessageAt.localeCompare(left.lastMessageAt))[0];
      return waiting ? structuredClone(waiting) : null;
    },
    async findIdentity(id) {
      return identities.get(id) ?? null;
    },
    async findNotificationHrIds() {
      return [];
    },
    async findOpen(id) {
      const open = conversations.find((row) => row.chatId === id && row.status === "open");
      return open ? structuredClone(open) : null;
    },
    async guideApprovals() {
      return approvals;
    },
    identityCodes: {
      async mayAsk() {
        return false;
      },
      async request() {},
      async verify() {
        return null;
      },
    },
    async isNight() {
      return false;
    },
    async listOfChat(id, limit) {
      return conversations.filter((row) => row.chatId === id).slice(-limit).reverse().map((row) => structuredClone(row));
    },
    async loadPerson(hrId) {
      return hrId.toUpperCase() === PERSON.hrId ? PERSON : null;
    },
    async loadWording() {
      return NO_OVERRIDES;
    },
    async notifyOwner(notice) {
      take().notices.push({ kind: notice.kind, reason: notice.reason });
    },
    now: () => new Date(),
    async ownerConsole() {
      return false;
    },
    phoenixUrl: (path) => `${PHOENIX}${path}`,
    async readPicture() {
      return null;
    },
    async recordMessage(draft: SupportMessageDraft) {
      if (draft.author === "bot" && draft.wordingKey) take().keys.push(draft.wordingKey);
    },
    async saveIdentity(identity) {
      identities.set(identity.chatId, identity);
    },
    async savedAnswers() {
      return [...answers];
    },
    selfService: {
      async leaveBalanceDays() {
        return 12;
      },
      async productManagers() {
        return ["Test Product Manager"];
      },
      async requests() {
        return { requests: [], stuck: null };
      },
      async signInState() {
        return { lockedUntil: null, mustChoosePassword: false, temporaryPasswordExpired: false };
      },
    },
    async send(input: SupportBotSendInput) {
      const pressed = (input.buttons ?? []).flat();
      const buttons = pressed.map((button) => button.label);
      const taps = pressed.map((button) => ("data" in button ? String(button.data) : ""));
      take().sent.push({ buttons, taps, text: input.text });
      return { messageId: String(take().sent.length), ok: true };
    },
    async touchIdentity() {},
    async transcribe() {
      return null;
    },
    async typing() {},
    async understand(message, topic, pages) {
      const { label, understanding } = await understand(message, topic, pages);
      take().labels.push(label);
      return understanding;
    },
    async updateConversation(row, patch) {
      const stored = conversations.find((candidate) => candidate.id === row.id);
      if (!stored) throw new Error(`no such ticket ${row.id}`);
      const { closedBy: _closedBy, ...columns } = patch;
      Object.assign(stored, columns);
    },
  };

  let updateId = 0;
  return {
    async run(step: Step): Promise<StepResult> {
      updateId += 1;
      const base = { chatId, firstName: PERSON.firstName, fromId: chatId, isPrivate: true, languageHint: null, messageId: String(updateId), replyToMessageId: null, updateId, username: null };
      const update: SupportBotUpdate = step.kind === "text" ? { ...base, kind: "text", text: step.text } : { ...base, callbackQueryId: `cb-${updateId}`, data: step.data, kind: "tap" };
      current = { keys: [], labels: [], notices: [], outcome: "", sent: [], step: step.kind === "text" ? step.text : `[pressed] ${step.label}` };
      const result = current;
      result.outcome = await handleSupportBotUpdate(update, ports);
      current = null;
      return result;
    },
  };
}

/** Runs every scenario against the desk. `understand` is the label step: the real one in the CLI. */
export async function runSupportQuestionTest(input: {
  answers: readonly SupportDeskAnswer[];
  approvals: ReadonlyMap<string, SupportGuideApproval>;
  only?: readonly string[] | null;
  understand: SupportTestUnderstand;
}): Promise<SupportTestResult[]> {
  const wanted = input.only && input.only.length > 0 ? new Set(input.only) : null;
  const results: SupportTestResult[] = [];
  let chat = 0;
  for (const scenario of supportTestScenarios()) {
    if (wanted && !wanted.has(scenario.id)) continue;
    chat += 1;
    const desk = makeChat(String(900_000_000 + chat), input.approvals, input.answers, input.understand);
    const steps: StepResult[] = [];
    for (const step of scenario.steps) steps.push(await desk.run(step));
    const judged = steps[steps.length - 1]!;
    const reply = describeSupportReply(judged);
    const asked = scenario.steps.filter((step): step is Extract<Step, { kind: "text" }> => step.kind === "text").map((step) => step.text).join(" ");
    results.push({
      description: reply.description,
      expect: scenario.expect,
      id: scenario.id,
      key: reply.key,
      kind: reply.kind,
      ruleProblems: supportReplyRuleProblems(steps, asked),
      steps,
      title: scenario.title,
      verdict: judgeSupportReply(reply, scenario.expect),
    });
  }
  return results;
}

// ── The report ──

const cairo = (date: Date): string =>
  new Intl.DateTimeFormat("en-GB", { dateStyle: "long", timeStyle: "short", timeZone: "Africa/Cairo" }).format(date);

const cell = (value: string): string => value.replace(/\|/g, "/").replace(/\s+/g, " ").trim();

function labelText(labels: readonly SupportTestLabel[]): string {
  if (labels.length === 0) return "not read (no model call)";
  return labels
    .map((label) => {
      if (label.error) return `no answer (${label.error})`;
      if (!label.intent) return "an answer in the wrong shape";
      const page = label.page ? `, page ${findSupportGuide(label.page)?.title.en ?? label.page}` : "";
      const reason = label.reason ? `, reason ${label.reason}` : "";
      return `${label.intent}${page}${reason}, ${label.confident ? "sure" : "not sure"}`;
    })
    .join("; ");
}

export type SupportTestTotals = {
  answered: number;
  calls: number;
  /** Asked which of two answers, a right one among the two buttons (`choice_with_right_answer`). */
  choiceWithRightAnswer: number;
  estimatedUsd: number | null;
  handedOver: number;
  handedOverAlthoughCovered: number;
  inputTokens: number;
  notAnswered: number;
  outputTokens: number;
  ruleBreaks: number;
  scenarios: number;
  wrongPage: number;
};

/** The counts the report compares before and after a change. Pure. */
export function supportTestTotals(results: readonly SupportTestResult[]): SupportTestTotals {
  const labels = results.flatMap((result) => result.steps.flatMap((step) => step.labels));
  let usd = 0;
  let priced = false;
  for (const label of labels) {
    const price = supportAiPriceOf(label.model);
    if (!price || label.inputTokens === null || label.outputTokens === null) continue;
    usd += (label.inputTokens * price.inputPerMillionUsd + label.outputTokens * price.outputPerMillionUsd) / 1_000_000;
    priced = true;
  }
  return {
    answered: results.filter((result) => result.verdict === "as_expected" && result.kind !== "handover").length,
    calls: labels.length,
    choiceWithRightAnswer: results.filter((result) => result.verdict === "choice_with_right_answer").length,
    estimatedUsd: priced ? Math.round(usd * 10_000) / 10_000 : null,
    handedOver: results.filter((result) => result.kind === "handover").length,
    handedOverAlthoughCovered: results.filter((result) => result.verdict === "handed_over_although_covered").length,
    inputTokens: labels.reduce((sum, label) => sum + (label.inputTokens ?? 0), 0),
    notAnswered: results.filter((result) => result.verdict === "not_answered").length,
    outputTokens: labels.reduce((sum, label) => sum + (label.outputTokens ?? 0), 0),
    ruleBreaks: results.filter((result) => result.ruleProblems.length > 0).length,
    scenarios: results.length,
    wrongPage: results.filter((result) => result.verdict === "wrong_page").length,
  };
}

const VERDICT_WORDS: Record<SupportTestVerdict, string> = {
  as_expected: "as expected",
  choice_with_right_answer: "asked which of two, the right answer one of them",
  handed_over: "handed over (by design)",
  handed_over_although_covered: "HANDED OVER although covered",
  not_answered: "not answered: shown a menu or a question",
  wrong_page: "WRONG PAGE",
};

/** The report's tables, in markdown. Pure. */
export function supportTestMarkdown(results: readonly SupportTestResult[], meta: { finishedAt: Date; offered: number; source: string; startedAt: Date }): string {
  const totals = supportTestTotals(results);
  const lines: string[] = [];
  lines.push(`Run ${cairo(meta.startedAt)} to ${cairo(meta.finishedAt)} (Cairo). Pages offered to the model: ${meta.offered} (${meta.source}).`, "");
  lines.push("| # | Message | What the bot did | The model's label | Verdict |", "| --- | --- | --- | --- | --- |");
  for (const result of results) {
    const judged = result.steps[result.steps.length - 1]!;
    lines.push(`| ${result.id} | ${cell(result.title)} | ${cell(result.description)} | ${cell(labelText(judged.labels))} | ${VERDICT_WORDS[result.verdict]} |`);
  }
  const list = (verdict: SupportTestVerdict, heading: string) => {
    const rows = results.filter((result) => result.verdict === verdict);
    lines.push("", `### ${heading} (${rows.length})`, "");
    if (rows.length === 0) lines.push("None.");
    for (const result of rows) lines.push(`- ${result.id}, “${cell(result.title)}”: ${cell(result.description)}. Should have been: ${result.expect.accept.join(" or ")}.`);
  };
  list("handed_over_although_covered", "Handed over although a page or an answer covers it");
  list("wrong_page", "Answered with the wrong page");
  list("choice_with_right_answer", "Asked which of two answers, the right one among them");
  lines.push("", `### Replies that break a rule (${totals.ruleBreaks})`, "");
  const broken = results.filter((result) => result.ruleProblems.length > 0);
  if (broken.length === 0) lines.push("None.");
  for (const result of broken) lines.push(`- ${result.id}, “${cell(result.title)}”: ${result.ruleProblems.join("; ")}.`);
  lines.push(
    "",
    "### Counts",
    "",
    `- Scenarios: ${totals.scenarios}. Answered as expected: ${totals.answered}. Asked which of two, the right answer one of them: ${totals.choiceWithRightAnswer}. Handed over: ${totals.handedOver}, of which a page or an answer covered ${totals.handedOverAlthoughCovered}. Wrong page: ${totals.wrongPage}. Not answered (a menu or a question instead): ${totals.notAnswered}.`,
    `- Model calls: ${totals.calls}. Tokens: ${totals.inputTokens} in, ${totals.outputTokens} out.${totals.estimatedUsd === null ? " No price on file for the model that answered, so no dollar figure." : ` About $${totals.estimatedUsd.toFixed(4)} at the published rate in src/lib/support-bot/cost.ts.`}`,
  );
  return lines.join("\n");
}

// ── The command line ──

const flagValue = (argv: readonly string[], flag: string): string | null => {
  const at = argv.indexOf(flag);
  if (at < 0) return null;
  const value = argv[at + 1];
  if (!value || value.startsWith("--")) throw new Error(`${flag} needs a value`);
  return value;
};

/** Keeps a key or a token out of anything this script writes, whatever an error message held. */
const scrub = (value: string): string => value.replace(/sk-[A-Za-z0-9_-]{8,}/g, "[key]").replace(/[A-Za-z0-9_-]{40,}/g, "[long value]").slice(0, 160);

/** The real label step: the request production sends, through the one AI door, read by the parser production uses. */
const realUnderstand: SupportTestUnderstand = async (message, topic, pages) => {
  const started = Date.now();
  const label: SupportTestLabel = { confident: null, error: null, inputTokens: null, intent: null, message, model: null, ms: 0, offered: pages.length, outputTokens: null, page: null, reason: null, topic };
  try {
    const response = await createOpenAiResponseText(supportUnderstandingRequest(message, topic, pages));
    label.model = response.model ?? null;
    label.inputTokens = response.usage?.inputTokens ?? null;
    label.outputTokens = response.usage?.outputTokens ?? null;
    const understanding = parseSupportUnderstanding(tryParseAiJson(response.outputText), pages);
    if (understanding) {
      label.intent = understanding.intent;
      label.confident = understanding.confident;
      label.reason = understanding.reason;
      label.page = understanding.page ? (understanding.page.kind === "guide" ? understanding.page.key : `answer:${understanding.page.id}`) : null;
    }
    label.ms = Date.now() - started;
    return { label, understanding };
  } catch (error) {
    const code = error && typeof error === "object" && "code" in error ? String((error as { code: unknown }).code) : "failed";
    label.error = scrub(`${code}: ${error instanceof Error ? error.message : String(error)}`);
    label.ms = Date.now() - started;
    return { label, understanding: null };
  }
};

type ApprovalFileRow = { bodyAr?: string | null; bodyEn?: string | null; f: string; k: string };
type AnswerFileRow = { answerText: string; id: string; question: string; timesSent?: number };

async function loadPages(argv: readonly string[]): Promise<{ answers: SupportDeskAnswer[]; approvals: Map<string, SupportGuideApproval>; source: string }> {
  const approvalsFile = flagValue(argv, "--approvals");
  const answersFile = flagValue(argv, "--answers");
  if (Boolean(approvalsFile) !== Boolean(answersFile)) throw new Error("give --approvals and --answers together, or neither (an empty list is a file holding [])");
  if (approvalsFile && answersFile) {
    const rows = JSON.parse(readFileSync(approvalsFile, "utf8")) as ApprovalFileRow[];
    const answers = JSON.parse(readFileSync(answersFile, "utf8")) as AnswerFileRow[];
    return {
      answers: answers.map((row) => ({ answerText: row.answerText, id: row.id, question: row.question, timesSent: row.timesSent ?? 0 })),
      approvals: new Map(rows.map((row) => [row.k, { bodyAr: row.bodyAr ?? null, bodyEn: row.bodyEn ?? null, fingerprint: row.f }])),
      source: "read from production into files",
    };
  }
  // Live, through the store's own readers. The two that throw are used, so a read that failed stops the
  // run instead of reading as "no pages"; the answers are then narrowed exactly as loadActiveSupportAnswers does.
  const store = await import("@/lib/support-bot/owner-store");
  const [approvals, all] = await Promise.all([store.listSupportGuideApprovals(), store.listSupportAnswers()]);
  const answers = all
    .filter((answer) => answer.isActive)
    .slice(0, store.SUPPORT_ANSWERS_OFFERED)
    .filter((answer) => answer.question !== store.SUPPORT_ANSWER_QUESTION_PENDING)
    .map((answer) => ({ answerText: answer.answerText, id: answer.id, question: answer.question, timesSent: answer.timesSent }));
  return { answers, approvals: new Map(approvals), source: "read live from production" };
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const out = flagValue(argv, "--out");
  if (!out) {
    console.error(USAGE);
    process.exit(2);
  }
  // A failed AI call writes no error row and pages nobody: this is a test (src/lib/observability/ai-metrics.ts).
  process.env.PHOENIX_TEST_SUITE = "1";
  if (!hasAiApiKey()) {
    console.error("support-bot-question-test: STOPPED — no AI key in this process, so the label step cannot be asked. Nothing was run.");
    process.exit(2);
  }
  const only = flagValue(argv, "--only")?.split(",").map((id) => id.trim()).filter(Boolean) ?? null;
  const { answers, approvals, source } = await loadPages(argv);
  const offered = liveSupportGuides(approvals).length + answers.length;
  const startedAt = new Date();
  console.log(`Pages offered: ${liveSupportGuides(approvals).length} approved guide pages and ${answers.length} saved answers (${source}).`);
  const results = await runSupportQuestionTest({ answers, approvals, only, understand: async (message, topic, pages) => {
    const reading = await realUnderstand(message, topic, pages);
    console.log(`  read: ${reading.label.intent ?? reading.label.error ?? "unparsed"}${reading.label.page ? ` / ${reading.label.page}` : ""} (${reading.label.ms} ms)`);
    return reading;
  } });
  const finishedAt = new Date();
  const totals = supportTestTotals(results);
  writeFileSync(out, `${JSON.stringify({ finishedAt: finishedAt.toISOString(), offered, results, source, startedAt: startedAt.toISOString(), totals }, null, 2)}\n`);
  const markdownFile = flagValue(argv, "--markdown");
  if (markdownFile) writeFileSync(markdownFile, `${supportTestMarkdown(results, { finishedAt, offered, source, startedAt })}\n`);
  console.log(`Done: ${totals.scenarios} scenarios, ${totals.calls} model calls, ${totals.answered} as expected, ${totals.choiceWithRightAnswer} asked which of two (right one among them), ${totals.handedOver} handed over (${totals.handedOverAlthoughCovered} although covered), ${totals.wrongPage} wrong page, ${totals.ruleBreaks} rule breaks. Written to ${out}.`);
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  main().catch((error: unknown) => {
    console.error(`support-bot-question-test: FAILED — ${scrub(error instanceof Error ? error.message : String(error))}`);
    process.exit(1);
  });
}
