import assert from "node:assert/strict";

import { PENDING_PILL } from "../src/components/phoenix-crm/labels.ts";
import { createAccessContext, phoenixRoles } from "../src/lib/auth/permissions.ts";
import { LOCATION_CHECKING_PILL, LOCATION_NOT_CONFIRMED_PILL } from "../src/lib/phoenix-crm/google-place-rules.ts";
import { buildOrgIndex, type OrgSeat } from "../src/lib/phoenix-crm/scope.ts";
import { VALIDATION_REFUSAL_REASON_KEYS } from "../src/lib/phoenix-crm/validation-feedback.ts";
import { supportTeamSeatIdsOf } from "../src/lib/support-bot/audience.ts";
import { supportAiMeter } from "../src/lib/support-bot/cost.ts";
import {
  SUPPORT_INTENTS,
  SUPPORT_LABELLED_DETAILS,
  SUPPORT_LEAVE_GUIDE_KEYS,
  coachResolve,
  coachStep,
  initialCoachState,
  parseCoachState,
  type CoachOutcome,
  type CoachReply,
  type CoachState,
  type SupportFacts,
  type SupportIntent,
  type SupportLookup,
  type SupportPageRef,
} from "../src/lib/support-bot/coach.ts";
import { supportTapLabelKey } from "../src/lib/support-bot/desk.ts";
import { SUPPORT_GUIDES, findSupportGuide } from "../src/lib/support-bot/guides.ts";
import { supportOwnerNoticeText, supportTicketAdminUrl } from "../src/lib/support-bot/handover.ts";
import {
  SUPPORT_AFTER_ANSWERS,
  SUPPORT_HANDOVER_REASONS,
  SUPPORT_HELP_ITEMS,
  SUPPORT_IDENTITY_CODE_TAP,
  SUPPORT_MENU_ITEMS,
  SUPPORT_NOSIGN_ANSWERS,
  SUPPORT_OWNER_ACTIONS,
  SUPPORT_OWNER_DESK_DEFAULT,
  SUPPORT_VALIDATION_ITEMS,
  VALIDATION_STEP_KEYS,
  canManageSupportBot,
  decodeSupportOwnerTap,
  decodeSupportTap,
  detectSupportLanguage,
  encodeSupportOwnerTap,
  encodeSupportTap,
  formatSupportTicket,
  handoverLeavesCustomerWithOwner,
  parseSupportHelpAudience,
  parseSupportHelpContext,
  parseSupportIdentityClaim,
  parseSupportOwnerDesk,
  supportDeskRole,
  supportDeskRoleOfAccount,
  supportHandoverLabel,
  supportHandoverSummary,
  supportHelpButtonShows,
  supportIsNight,
  supportLinkCaller,
  supportPreviewLine,
  supportSendProblem,
  validationStepKey,
  type SupportTap,
} from "../src/lib/support-bot/rules.ts";
import { TELEGRAM_CALLBACK_DATA_LIMIT, TELEGRAM_TEXT_LIMIT } from "../src/lib/support-bot/telegram-api.ts";
import { parseSupportBotCommand, parseSupportBotUpdate } from "../src/lib/support-bot/telegram-update.ts";
import { SUPPORT_SELF_SERVICE_PATHS } from "../src/lib/support-bot/self-service.ts";
import {
  SUPPORT_AI_READS_PER_DAY,
  SUPPORT_PAGES_OFFERED_MAX,
  SUPPORT_UNDERSTANDING_INSTRUCTIONS,
  SUPPORT_UNDERSTANDING_MAX_CHARS,
  SUPPORT_UNDERSTANDING_MAX_OUTPUT_TOKENS,
  parseSupportUnderstanding,
  supportUnderstandingPrompt,
  supportUnderstandingRequest,
} from "../src/lib/support-bot/understanding.ts";
import { supportVoiceContainer } from "../src/lib/support-bot/voice.ts";
import {
  SUPPORT_ARABIC_METRES,
  SUPPORT_BUTTON_MAX_LENGTH,
  SUPPORT_CHECKED_ARABIC,
  SUPPORT_CHECKED_ENGLISH,
  SUPPORT_WORDING,
  SUPPORT_WORDING_KEYS,
  isSupportWordingKey,
  renderSupportWording,
  renderSupportWordingBilingual,
  supportWordingDefault,
  supportWordingOverrideKey,
  supportWordingTokens,
  supportWordingViolations,
} from "../src/lib/support-bot/wording.ts";

// ─────────────────────────────────────────────────────────────────────────────
// PHOENIX SUPPORT — the rules that need no database: what the bot may be told, what it may say, who
// may be connected, who is shown the Get help button, and what the owner reads.
//
// Owner, 5 Dec 2026: "real support to employees without extra headache on me, and real without any
// violation." Pinned here:
//   A. The bot is told only what the person's own screen showed them — never a measurement.
//   B. Every button the bot can show does what its label says, on any message, however old.
//   C. Every text the bot can send exists in English and Arabic, with the same blanks, and none of
//      them lets a rep feel checked (golden rule #1) or asks for a secret.
//   D. A link from Phoenix names only somebody signed in as themself; the desk is the Super Admin's.
//   E. The Get help button is OFF until the owner turns the dial, and anything unreadable is OFF.
//
// Phase 2 (owner, 6 Dec 2026), pinned here too:
//   F. What the bot answers by itself is a fact it READ, in a fixed text: an unreadable fact is said to
//      be unreadable, never a zero; no figure of anybody's pay; a patient's reaction goes to Report It
//      and a product question to the Product Manager by name — neither is handed over or discussed.
//   G. Employees' chats open to the Super Admin, and to the ONE stand-in only while the away switch is
//      on and only signed in as themself. Nothing is sent at night.
// ─────────────────────────────────────────────────────────────────────────────

const NO_OVERRIDES = new Map<string, string>();
const ARABIC = /[؀-ۿ]/;
const BLANK = /\{[a-zA-Z]+\}/;

const ALL_TAPS: SupportTap[] = [
  ...SUPPORT_MENU_ITEMS.map((item) => ({ item, kind: "menu" }) as const),
  ...SUPPORT_VALIDATION_ITEMS.map((item) => ({ item, kind: "validation" }) as const),
  ...VALIDATION_REFUSAL_REASON_KEYS.map((reason) => ({ kind: "reason", reason }) as const),
  { kind: "reason", reason: "unknown" },
  ...VALIDATION_STEP_KEYS.map((step) => ({ kind: "step", step }) as const),
  ...SUPPORT_NOSIGN_ANSWERS.map((answer) => ({ answer, kind: "nosign" }) as const),
  ...SUPPORT_AFTER_ANSWERS.map((answer) => ({ answer, kind: "after" }) as const),
  ...SUPPORT_HELP_ITEMS.map((item) => ({ item, kind: "help" }) as const),
  // A guide page that exists, and one that does not: a button on an old message may name either.
  { key: SUPPORT_GUIDES[0]!.key, kind: "guide" },
  { key: "page_long_gone", kind: "guide" },
];

const A_GUIDE = SUPPORT_GUIDES[0]!;
const AN_ANSWER_ID = "7c1d0000-0000-4000-8000-000000000001";

/** Everything the desk can have read for a lookup — every branch the coach has, the unreadable ones too. */
function factsFor(lookup: SupportLookup): SupportFacts[] {
  switch (lookup.service) {
    case "requests":
      return [
        { reading: null, service: "requests" },
        { reading: { requests: [], stuck: null }, service: "requests" },
        { reading: { requests: [{ status: "Pending Manager", submittedOn: "2026-12-01", title: "Annual Vacation · 3 days" }], stuck: null }, service: "requests" },
        { reading: { requests: [{ status: "Pending Manager", submittedOn: null, title: "Annual Vacation · 3 days" }], stuck: { title: "Annual Vacation · 3 days", waitingOn: "Test Manager One" } }, service: "requests" },
      ];
    case "product":
      return [
        { managers: null, service: "product" },
        { managers: [], service: "product" },
        { managers: ["Test Manager One"], service: "product" },
      ];
    case "guides":
      return [
        { guides: [], service: "guides" },
        { guides: [{ key: A_GUIDE.key, title: A_GUIDE.title }], service: "guides" },
      ];
    case "guide":
      return [
        { key: lookup.key, live: false, service: "guide" },
        { key: lookup.key, live: true, service: "guide" },
      ];
    case "answer":
      return [
        { id: lookup.id, service: "answer", text: null },
        { id: lookup.id, service: "answer", text: "Test answer one." },
      ];
  }
}

const keyOf = (reply: CoachReply | undefined): string | null => (reply && "key" in reply ? reply.key : null);
const keysOf = (outcome: CoachOutcome): (string | null)[] => outcome.replies.map(keyOf);
/** The wording keys of a reply's buttons, in order. A button that carries its own title (a guide page, a saved answer) reads as null. */
const labelsOf = (reply: CoachReply | undefined): (string | null)[] => (reply?.buttons ?? []).map((button) => ("label" in button ? button.label : null));
const buttonsOf = (outcome: CoachOutcome): (string | null)[] => (outcome.replies.at(-1)?.buttons ?? []).map((button) => ("label" in button ? button.label : null));

function testHelpContextCarriesOnlyWhatTheScreenShowed() {
  for (const junk of [null, undefined, "validation", 7, [], [{ topic: "validation" }], {}, { topic: "payroll" }]) {
    assert.equal(parseSupportHelpContext(junk), null, `no context from ${JSON.stringify(junk)}`);
  }

  const parsed = parseSupportHelpContext({
    accuracyMeters: 12,
    customerId: " A1B2C3D4-0000-4000-8000-00000000000A ",
    customerName: "  Dr   Hany\n Fawzy  ",
    distanceMeters: 812,
    flag: "far",
    hrId: "E-9",
    listType: "PM",
    reason: "no_signboard",
    reviewer: "B-10",
    step: " Signboard ",
    topic: "validation",
  });
  assert.deepEqual(parsed, {
    customerId: "a1b2c3d4-0000-4000-8000-00000000000a",
    customerName: "Dr Hany Fawzy",
    listType: "PM",
    reason: "no_signboard",
    step: "signboard",
    topic: "validation",
  });
  assert.deepEqual(
    Object.keys(parsed ?? {}).sort(),
    ["customerId", "customerName", "listType", "reason", "step", "topic"],
    "🔴 HEADLINE A: six fields and no seventh — a distance, a flag, a reviewer or somebody's HR id sent with them is dropped",
  );

  const untrusted = parseSupportHelpContext({
    customerId: "1; drop table customers",
    customerName: "x".repeat(300),
    listType: "Pharmacy",
    reason: "you_are_being_checked",
    step: "Distance",
    topic: "validation",
  });
  assert.deepEqual(
    { customerId: untrusted?.customerId, listType: untrusted?.listType, nameLength: untrusted?.customerName?.length, reason: untrusted?.reason, step: untrusted?.step },
    { customerId: null, listType: null, nameLength: 120, reason: null, step: null },
    "a field that is not one of the screen's own values is nothing, never passed through",
  );
  assert.equal(parseSupportHelpContext({ customerName: 42, topic: "validation" })?.customerName, null);

  assert.equal(validationStepKey("  Signboard "), "signboard");
  assert.equal(validationStepKey("Distance"), null);
  assert.equal(validationStepKey(null), null);
}

function assertRepliesExist(outcome: CoachOutcome, from: string) {
  if (outcome.effect?.type === "lookup") {
    // Nothing is said before the fact is read; then every reading — the unreadable one too — has an answer.
    assert.deepEqual(outcome.replies, [], `${from}: nothing is sent before the fact is read`);
    for (const facts of factsFor(outcome.effect.lookup)) {
      const resolved = coachResolve(outcome.state, facts);
      assert.notEqual(resolved.effect?.type, "lookup", `${from}: one read answers it, never a second`);
      assertRepliesExist(resolved, `${from} → ${JSON.stringify(facts)}`);
    }
    return;
  }
  assert.ok(outcome.replies.length > 0, `${from}: the bot always answers`);
  for (const reply of outcome.replies) {
    if ("guide" in reply) assert.ok(reply.guide.trim(), `${from}: a guide reply names its page`);
    else assert.ok(isSupportWordingKey(reply.key), `${from}: "${reply.key}" is a text the bot has`);
    for (const button of reply.buttons ?? []) {
      const data = encodeSupportTap(button.tap);
      assert.ok(Buffer.byteLength(data, "utf8") <= TELEGRAM_CALLBACK_DATA_LIMIT, `${from}: "${data}" fits Telegram's 64 bytes`);
      assert.deepEqual(decodeSupportTap(data), button.tap, `${from}: button "${data}" comes back as itself`);
      if ("title" in button) {
        // A guide page's button says the page's own title, in both languages.
        assert.equal(button.tap.kind, "guide", `${from}: only a guide page carries a title of its own`);
        assert.ok(button.title.en.trim() && ARABIC.test(button.title.ar), `${from}: the title is there in English and in Arabic`);
        assert.equal(supportTapLabelKey(button.tap), null, `${from}: a guide button has no catalogue label`);
      } else {
        assert.ok(isSupportWordingKey(button.label), `${from}: button "${button.label}" is a text the bot has`);
        assert.equal(supportTapLabelKey(button.tap), button.label, `${from}: the owner's thread shows the label the person pressed for "${button.label}"`);
      }
    }
  }
}

function testButtonsAndTheCoach() {
  for (const tap of ALL_TAPS) {
    const data = encodeSupportTap(tap);
    assert.ok(Buffer.byteLength(data, "utf8") <= TELEGRAM_CALLBACK_DATA_LIMIT, `"${data}" fits Telegram's 64 bytes`);
    assert.deepEqual(decodeSupportTap(data), tap, `🔴 HEADLINE B: "${data}" decodes to exactly the button that was shown`);
    // Pressed on a fresh chat, on a chat that is waiting for details and on a chat about something else:
    // every button says what it means on its own, so it always lands on a text the bot has.
    const waiting: CoachState = { ...initialCoachState(), heard: true, pendingReason: "still_stuck", stage: "await_details", topic: "validation" };
    for (const state of [initialCoachState(), waiting, { ...initialCoachState(), topic: "other" as const }]) {
      assertRepliesExist(coachStep(state, { kind: "tap", tap }), `tap ${data}`);
    }
  }
  for (const junk of ["", "m:", "x:validation", "M:validation", "m:validation;drop", "m:Validation", "r:made_up", "s:distance", "n:maybe", "a:approve", `m:${"a".repeat(41)}`, "validation"]) {
    assert.equal(decodeSupportTap(junk), null, `"${junk}" is not a button this desk made`);
  }

  // Every label the model can hand back lands on a text the bot has — confident or not.
  for (const intent of SUPPORT_INTENTS) {
    for (const confident of [true, false]) {
      assertRepliesExist(coachStep(initialCoachState(), { kind: "said", understanding: { confident, intent, reason: null } }), `intent ${intent}`);
    }
    for (const reason of VALIDATION_REFUSAL_REASON_KEYS) {
      assertRepliesExist(coachStep(initialCoachState(), { kind: "said", understanding: { confident: true, intent, reason } }), `intent ${intent} with ${reason}`);
    }
    // ... and with a page the label step chose: a guide page, or an answer the owner saved.
    for (const page of [{ key: A_GUIDE.key, kind: "guide" }, { id: AN_ANSWER_ID, kind: "answer" }] as const) {
      assertRepliesExist(coachStep(initialCoachState(), { kind: "said", understanding: { confident: true, intent, page, reason: null } }), `intent ${intent} with a ${page.kind} page`);
    }
  }

  // Get help opens on what the screen showed: the notice first, else the step, else the menu.
  const context = { customerId: null, customerName: "Dr Hany Fawzy", listType: "PM" as const, reason: null, step: null, topic: "validation" as const };
  for (const reason of VALIDATION_REFUSAL_REASON_KEYS) {
    const opened = coachStep(initialCoachState(), { context: { ...context, reason }, kind: "open" });
    assertRepliesExist(opened, `open on ${reason}`);
    assert.deepEqual(keysOf(opened), ["hello_customer", `reason_${reason}`]);
  }
  for (const step of VALIDATION_STEP_KEYS) {
    const opened = coachStep(initialCoachState(), { context: { ...context, step }, kind: "open" });
    assertRepliesExist(opened, `open on step ${step}`);
    assert.deepEqual(keysOf(opened), ["hello_customer", `step_${step}`]);
  }
  assert.deepEqual(keysOf(coachStep(initialCoachState(), { context, kind: "open" })), ["hello_customer", "val_menu"]);
  assert.deepEqual(keysOf(coachStep(initialCoachState(), { context: { ...context, customerName: null }, kind: "open" })), ["welcome", "val_menu"]);

  // "Still not working" never loops back into the guide that did not work. The words that follow are read like
  // any other message (owner, 6 Dec 2026: "at the narrowest scale that it loops it to me"): a DIFFERENT answer
  // the reading is sure of is sent; the same answer, or anything unsure, is the owner's — never a second menu.
  const sure = (intent: SupportIntent, page: SupportPageRef | null = null) => ({ kind: "said" as const, understanding: { confident: true, intent, page, reason: null } });
  const named = coachStep({ ...initialCoachState(), topic: "validation" }, { kind: "tap", tap: { item: "name", kind: "validation" } });
  assert.deepEqual(keysOf(named), ["guide_name"]);
  const stuck = coachStep(named.state, { kind: "tap", tap: { answer: "stuck", kind: "after" } });
  assert.deepEqual({ pending: stuck.state.pendingReason, stage: stuck.state.stage }, { pending: "still_stuck", stage: "await_details" });
  assert.deepEqual(coachStep(stuck.state, sure("validation_name")).effect, { reason: "still_stuck", type: "handover" }, "🔴 the guide that did not work is never sent again: the owner, with what they wrote");
  const different = coachStep(stuck.state, sure("validation_photo"));
  assert.deepEqual(
    { effect: different.effect, keys: keysOf(different), stage: different.state.stage },
    { effect: null, keys: ["guide_photo"], stage: "chatting" },
    "🔴 a different problem, read with certainty after Still not working, is answered by the bot — not passed to the owner",
  );
  assert.deepEqual(
    coachStep(stuck.state, { kind: "said", understanding: { confident: false, intent: "validation_photo", reason: null } }).effect,
    { reason: "still_stuck", type: "handover" },
    "a reading it is not sure of is the owner's — the person has just come from a menu, and is not shown another",
  );
  assert.deepEqual(coachStep(stuck.state, { kind: "said", understanding: null }).effect, { reason: "still_stuck", type: "handover" }, "nothing read: the owner");
  for (const intent of ["talk_to_owner", "greeting", "validation_other", "other", "how_to"] as const) {
    assert.deepEqual(coachStep(stuck.state, sure(intent)).effect, { reason: "still_stuck", type: "handover" }, `${intent} with no page is no answer to send: the owner`);
  }
  // A photo sent as the details goes to him too.
  assert.deepEqual(coachStep(stuck.state, { kind: "photo" }).effect, { reason: "still_stuck", type: "handover" });

  // "Something else" asks for the problem in the person's own words, and those words are read the same way.
  const elseAsked = coachStep(coachStep(initialCoachState(), { kind: "tap", tap: { item: "other", kind: "menu" } }).state, { kind: "tap", tap: { item: "else", kind: "help" } });
  assert.deepEqual({ keys: keysOf(elseAsked), pending: elseAsked.state.pendingReason }, { keys: ["other_ask"], pending: "other_topic" });
  const elseLeave = coachStep(elseAsked.state, sure("leave_balance"));
  assert.deepEqual({ effect: elseLeave.effect, keys: keysOf(elseLeave) }, { effect: null, keys: ["leave_link"] }, "🔴 after Something else, a question the bot can answer is answered — not passed to the owner");
  // A private matter keeps its own reason on his ticket, whatever the bot had asked before (owner, 8 Dec 2026).
  assert.deepEqual(coachStep(elseAsked.state, sure("private_matter")).effect, { reason: "private_matter", type: "handover" }, "🔴 a private matter written after Something else reaches the owner as a private matter");
  assert.deepEqual(coachStep(stuck.state, sure("private_matter")).effect, { reason: "private_matter", type: "handover" }, "🔴 and after Still not working too — never under the reason of the guide that came before");
  assert.deepEqual(coachStep(elseAsked.state, sure("how_to", { key: A_GUIDE.key, kind: "guide" })).effect, { lookup: { key: A_GUIDE.key, service: "guide" }, type: "lookup" }, "and a page it is sure of is looked up");

  // A sure "leave balance" reading that names a page NOT about leave is sent that page (owner, 8 Dec 2026: "Fix
  // the sales questions getting the leave balance"); a leave page, a saved answer or no page keeps the leave
  // topic — whose answer is the link to the leave report, never a balance (owner, the same day).
  assert.ok(findSupportGuide("sales_vs_target"), "the sales page this test names is a real guide");
  for (const key of SUPPORT_LEAVE_GUIDE_KEYS) assert.ok(findSupportGuide(key), `${key} is a real guide — a renamed leave page would otherwise read as "not about leave"`);
  const leaveLinkOf = (outcome: ReturnType<typeof coachStep>) => ({ effect: outcome.effect, keys: keysOf(outcome) });
  const THE_LEAVE_LINK = { effect: null, keys: ["leave_link"] };
  for (const state of [initialCoachState(), elseAsked.state]) {
    assert.deepEqual(
      coachStep(state, sure("leave_balance", { key: "sales_vs_target", kind: "guide" })).effect,
      { lookup: { key: "sales_vs_target", service: "guide" }, type: "lookup" },
      "🔴 a sales question read as the leave balance, with the sales page named, is sent the sales page — never the leave balance",
    );
    for (const key of SUPPORT_LEAVE_GUIDE_KEYS) {
      assert.deepEqual(leaveLinkOf(coachStep(state, sure("leave_balance", { key, kind: "guide" }))), THE_LEAVE_LINK, `🔴 a leave question naming the leave page ${key} keeps the leave topic: the link to the leave report`);
    }
    assert.deepEqual(leaveLinkOf(coachStep(state, sure("leave_balance", { id: AN_ANSWER_ID, kind: "answer" }))), THE_LEAVE_LINK, "🔴 a saved answer named beside the leave balance does not replace it");
    assert.deepEqual(leaveLinkOf(coachStep(state, sure("leave_balance"))), THE_LEAVE_LINK, "no page named: the link to the leave report");
  }
  assert.deepEqual(coachStep(elseAsked.state, sure("other")).effect, { reason: "other_topic", type: "handover" }, "a question with no page after Something else is the owner's at once: the menu was just shown");
  assert.deepEqual(coachStep(elseAsked.state, { kind: "said", understanding: null }).effect, { reason: "other_topic", type: "handover" });
  const validationElse = coachStep(initialCoachState(), { kind: "tap", tap: { item: "else", kind: "validation" } });
  assert.deepEqual(keysOf(coachStep(validationElse.state, sure("validation_timetable"))), ["guide_timetable"], "the validation menu's Something else is read the same way");
  // What was asked FOR the owner stays unread and his: a customer's details, and "I want Omar Gawish".
  const plateNo = coachStep(initialCoachState(), { kind: "tap", tap: { answer: "plate_no", kind: "nosign" } });
  assert.deepEqual(coachStep(plateNo.state, sure("validation_photo")).effect, { reason: "no_sign_no_name", type: "handover" }, "🔴 a customer's details the bot asked for go to the owner, whatever is read into them");
  const ownerAsked = coachStep(initialCoachState(), { kind: "tap", tap: { item: "owner", kind: "menu" } });
  assert.deepEqual(coachStep(ownerAsked.state, sure("leave_balance")).effect, { reason: "asked_for_owner", type: "handover" }, "🔴 somebody who asked for Omar Gawish reaches him, whatever they write next");
  assert.deepEqual(
    [...SUPPORT_LABELLED_DETAILS].sort(),
    ["cannot_sign_in", "other_topic", "saved_answer_not_enough", "still_stuck", "validation_other"],
    "🔴 only the person's own question after Something else or Still not working is read — a new ask that is read is the owner's decision",
  );

  // A state out of the database is repaired, never trusted.
  assert.deepEqual(parseCoachState({ listType: "Pharmacy", reason: "made_up", stage: "paused", topic: "payroll", unclearCount: -3 }), initialCoachState());
  assert.deepEqual(parseCoachState("x"), initialCoachState());
}

function testWhatTheBotAnswersByItself() {
  const tapHelp = (item: (typeof SUPPORT_HELP_ITEMS)[number], state: CoachState = initialCoachState()) => coachStep(state, { kind: "tap", tap: { item, kind: "help" } });
  const resolve = (item: (typeof SUPPORT_HELP_ITEMS)[number], facts: SupportFacts) => {
    const asked = tapHelp(item);
    assert.equal(asked.effect?.type, "lookup", `${item}: the fact is read before anything is said`);
    return coachResolve(asked.state, facts);
  };
  const AFTER = ["btn_solved", "btn_stuck", "btn_owner"];

  // "Something else" opens what the bot can do by itself; the last button is always the way to the owner.
  const menu = coachStep(initialCoachState(), { kind: "tap", tap: { item: "other", kind: "menu" } });
  assert.deepEqual(keysOf(menu), ["help_menu"]);
  assert.deepEqual(buttonsOf(menu), [...SUPPORT_HELP_ITEMS.map((item) => `btn_help_${item}`), "btn_owner"]);

  // ── A payslip: a link and nothing else ──
  const payslip = tapHelp("payslip");
  assert.equal(payslip.effect, null, "nothing is read for a payslip question: there is no fact to send");
  assert.deepEqual(payslip.replies.map((reply) => ("key" in reply ? { key: reply.key, linkPath: reply.linkPath, tokens: reply.tokens } : null)), [
    { key: "payslip_link", linkPath: SUPPORT_SELF_SERVICE_PATHS.payslips, tokens: undefined },
  ]);
  assert.deepEqual(supportWordingTokens(supportWordingDefault("payslip_link", "en")), ["link"], "🔴 HEADLINE F: the payslip text has one blank, the address — no figure of anybody's pay can be put in it");
  for (const language of ["en", "ar"] as const) {
    assert.ok(!/[0-9٠-٩]/.test(supportWordingDefault("payslip_link", language)), `🔴 HEADLINE F: the payslip text (${language}) carries no number at all`);
  }
  assert.deepEqual(keysOf(coachStep(initialCoachState(), { kind: "said", understanding: { confident: true, intent: "payslip", reason: null } })), ["payslip_link"]);

  // ── A patient's reaction: Report It, never discussed, never handed over ──
  for (const reaction of [tapHelp("reaction"), coachStep(initialCoachState(), { kind: "said", understanding: { confident: true, intent: "adverse_reaction", reason: null } })]) {
    assert.deepEqual(keysOf(reaction), ["redirect_report_it"]);
    assert.equal(reaction.effect, null, "🔴 HEADLINE F: a patient's reaction is never handed over as a chat — Report It is where it is recorded");
    assert.equal("key" in reaction.replies[0]! ? reaction.replies[0]!.linkPath : null, SUPPORT_SELF_SERVICE_PATHS.reportIt);
    assert.deepEqual(buttonsOf(reaction), ["btn_solved", "btn_owner"], "no “Still not working” here: the bot never asks for the details of a reaction");
  }

  // ── A product or medical question: the Product Manager, by name; nothing is forwarded ──
  const named = resolve("product", { managers: ["Test Manager One", " Test Manager One ", "", "Test Manager Two"], service: "product" });
  assert.deepEqual(named.replies.map((reply) => ("key" in reply ? { key: reply.key, tokens: reply.tokens } : null)), [
    { key: "redirect_product_manager", tokens: { managers: "• Test Manager One\n• Test Manager Two" } },
  ]);
  assert.equal(named.effect, null, "🔴 HEADLINE F: a product question is named to its Product Manager — never forwarded, never a ticket");
  assert.deepEqual(buttonsOf(named), ["btn_solved", "btn_owner"]);
  for (const managers of [null, []] as const) {
    const unnamed = resolve("product", { managers: managers ? [...managers] : null, service: "product" });
    assert.deepEqual(keysOf(unnamed), ["redirect_product_manager_unnamed"], "with nobody to name, the bot says so and names no one");
    assert.equal(unnamed.effect, null);
  }
  // The label step's line covers ANY medicine, never only the company's (owner, 7 Dec 2026, PR 988: "undo that one
  // line"). Narrowed to "a medicine the company sells", a medical question about another medicine reads as "other"
  // and can end with the owner — and a product or medical question is the Product Manager's, never his.
  const productLine = SUPPORT_UNDERSTANDING_INSTRUCTIONS.split("\n").find((line) => line.startsWith("- product_question: ")) ?? "";
  assert.match(productLine, /a product or medicine itself/, "🔴 the model is told that a question about any medicine is a product question");
  assert.doesNotMatch(productLine, /company sells|our medicine|we sell/i, "🔴 the product-question line is never narrowed to the company's own medicines: a question about another medicine would reach the owner");

  // 🔒 A PERSONAL QUESTION IS NEVER ANSWERED WITH THE PERSON'S OWN DATA (owner, 8 Dec 2026: "the support never
  // answer personal questions — it leads the person to where to get this data from the system"). No balance,
  // no list of requests, no lock time: the page that shows it, with one blank in the text — the address.
  const sureOf = (intent: SupportIntent, page: SupportPageRef | null = null) => coachStep(initialCoachState(), { kind: "said", understanding: { confident: true, intent, page, reason: null } });
  const linkOf = (outcome: CoachOutcome) => {
    const reply = outcome.replies[0];
    return { buttons: buttonsOf(outcome), effect: outcome.effect, key: keyOf(reply), linkPath: reply && "key" in reply ? reply.linkPath : undefined, tokens: reply && "key" in reply ? reply.tokens : undefined };
  };
  for (const key of ["leave_link", "requests_link", "payslip_link"] as const) {
    assert.deepEqual(supportWordingTokens(supportWordingDefault(key, "en")), ["link"], `🔴 ${key} has one blank, the address — nothing read about the person can be put in it`);
    assert.deepEqual(supportWordingTokens(supportWordingDefault(key, "ar")), ["link"], `🔴 ${key} (Arabic) has one blank, the address`);
    for (const language of ["en", "ar"] as const) assert.ok(!/[0-9٠-٩]/.test(supportWordingDefault(key, language)), `🔴 ${key} (${language}) carries no number at all`);
  }
  for (const gone of ["leave_balance", "leave_unreadable", "requests_list", "requests_none", "requests_unreadable", "signin_locked", "signin_must_choose", "signin_temp_expired"]) {
    assert.ok(!isSupportWordingKey(gone), `🔴 "${gone}" said a fact read about the person, and is no longer a text the bot has`);
  }

  // ── Signing in: the reset page and its steps; nothing is read about the account ──
  const reset = SUPPORT_SELF_SERVICE_PATHS.passwordReset;
  for (const signIn of [tapHelp("signin"), sureOf("sign_in")]) {
    assert.deepEqual(linkOf(signIn), { buttons: AFTER, effect: null, key: "signin_help", linkPath: reset, tokens: undefined }, "🔴 a sign-in problem gets the reset page and its steps, and the account is not read");
  }
  assert.deepEqual(supportWordingTokens(supportWordingDefault("signin_help", "en")), ["link"], "🔴 the sign-in text has one blank, the address — no lock time and no state of the account can be put in it");
  assert.doesNotMatch(supportWordingDefault("signin_help", "en"), /nothing is wrong|not locked|your account is/i, "🔴 the sign-in text says nothing about the state of the person's account: the bot has not read it");
  // "Still not working" after the sign-in steps tells the owner what did not work.
  const stuckSignIn = coachStep(tapHelp("signin").state, { kind: "tap", tap: { answer: "stuck", kind: "after" } });
  assert.deepEqual(coachStep(stuckSignIn.state, { kind: "said", understanding: null }).effect, { reason: "cannot_sign_in", type: "handover" });
  assert.deepEqual(
    coachStep(stuckSignIn.state, { kind: "said", understanding: { confident: true, intent: "sign_in", reason: null } }).effect,
    { reason: "cannot_sign_in", type: "handover" },
    "🔴 the sign-in steps that did not work are not sent again",
  );
  assert.deepEqual(
    keysOf(coachStep(stuckSignIn.state, { kind: "said", understanding: { confident: true, intent: "leave_balance", reason: null } })),
    ["leave_link"],
    "another question, read with certainty, is answered",
  );

  // ── Leave: the page that shows the balance; the bot reads nobody's ──
  const report = SUPPORT_SELF_SERVICE_PATHS.leaveReport;
  assert.ok(SUPPORT_LEAVE_GUIDE_KEYS.includes("leave_report"), "the leave report's own page is one of the leave pages");
  const leavePages = SUPPORT_LEAVE_GUIDE_KEYS.map((key) => sureOf("leave_balance", { key, kind: "guide" }));
  for (const leave of [tapHelp("leave"), sureOf("leave_balance"), sureOf("leave_balance", { id: AN_ANSWER_ID, kind: "answer" }), ...leavePages]) {
    assert.deepEqual(linkOf(leave), { buttons: AFTER, effect: null, key: "leave_link", linkPath: report, tokens: undefined }, "🔴 a leave-balance question gets the link to the person's own leave report — nothing is read, and no number of days is said");
  }
  // A GUIDE about something else, named and sure, outranks this ONE topic (owner, 8 Dec 2026).
  const otherPage = SUPPORT_GUIDES.find((guide) => !SUPPORT_LEAVE_GUIDE_KEYS.includes(guide.key))!;
  assert.deepEqual(sureOf("leave_balance", { key: otherPage.key, kind: "guide" }).effect, { lookup: { key: otherPage.key, service: "guide" }, type: "lookup" }, "🔴 a page the label step is sure of outranks the leave-balance topic");
  // Every other topic still decides over a named page — another one giving way is his decision.
  assert.deepEqual(keysOf(sureOf("payslip", { key: otherPage.key, kind: "guide" })), ["payslip_link"], "🔴 only the leave-balance topic gives way to a page");
  assert.deepEqual(keysOf(sureOf("sign_in", { key: otherPage.key, kind: "guide" })), ["signin_help"]);
  assert.deepEqual(sureOf("request_status", { key: otherPage.key, kind: "guide" }).effect, { lookup: { service: "requests" }, type: "lookup" });

  // ── Where a request stands: the page that lists them, and not one of them said in the chat ──
  const line = { status: "Pending Manager", submittedOn: "2026-12-01", title: "Annual Vacation · 3 days" };
  const hub = SUPPORT_SELF_SERVICE_PATHS.requests;
  for (const reading of [null, { requests: [], stuck: null }, { requests: [line, { ...line, submittedOn: null, title: "Morning excuse · 2026-12-02" }], stuck: null }]) {
    const answered = resolve("requests", { reading, service: "requests" });
    assert.deepEqual(linkOf(answered), { buttons: AFTER, effect: null, key: "requests_link", linkPath: hub, tokens: undefined }, "🔴 unreadable, none or many: the page that lists the person's requests, and nothing about any of them");
    assert.ok(!/Annual Vacation|Morning excuse|Pending Manager/.test(JSON.stringify(answered.replies)), "🔴 no request's name or state is carried in the reply");
  }
  // A request waiting on someone who has left: nothing the person does moves it, so it is the owner's.
  const stuck = resolve("requests", { reading: { requests: [line], stuck: { title: line.title, waitingOn: "Test Manager One" } }, service: "requests" });
  assert.deepEqual(stuck.effect, { detail: "Request waiting on someone who has left: Annual Vacation · 3 days — waiting on Test Manager One", reason: "request_stuck_on_leaver", type: "handover" });
  assert.deepEqual(keysOf(stuck), ["requests_stuck_handed"]);
  assert.ok(!JSON.stringify(stuck.replies).includes("Test Manager One"), "🔴 who it waits on is for the owner's ticket only — the employee is never sent a name");
  assert.deepEqual(
    resolve("requests", { reading: { requests: [line], stuck: { title: line.title, waitingOn: null } }, service: "requests" }).effect,
    { detail: "Request waiting on someone who has left: Annual Vacation · 3 days", reason: "request_stuck_on_leaver", type: "handover" },
    "with no name on record the ticket says which request, and names nobody",
  );

  // ── A private matter: never answered, not even with a page (owner, 8 Dec 2026) ──
  // "Never answer critical danger questions": an amount of pay, money taken from pay, a deduction or a penalty,
  // resigning or being dismissed. It is his at once, in the person's own words, with nothing read and no page.
  for (const page of [null, { key: A_GUIDE.key, kind: "guide" }, { id: AN_ANSWER_ID, kind: "answer" }] as const) {
    const matter = sureOf("private_matter", page);
    assert.deepEqual(matter.effect, { reason: "private_matter", type: "handover" }, `🔴 a private matter is handed to the owner${page ? `, even with a ${page.kind} page named` : ""} — never answered`);
    assert.deepEqual(keysOf(matter), ["handover_done"], "and the person is told only that it was passed on");
  }
  for (const language of ["en", "ar"] as const) {
    assert.doesNotMatch(supportWordingDefault("handover_done", language), /salary|deduct|penalt|resign|dismiss|راتب|خصم|جزاء|استقال|فصل/i, `🔴 the reply to a private matter (${language}) names none of those things`);
  }
  const unsureMatter = coachStep(initialCoachState(), { kind: "said", understanding: { confident: false, intent: "private_matter", reason: null } });
  assert.deepEqual({ effect: unsureMatter.effect, keys: keysOf(unsureMatter) }, { effect: null, keys: ["menu_unclear"] }, "a reading the model was not sure of is buttons, as for every other topic");
  assert.ok((SUPPORT_HANDOVER_REASONS as readonly string[]).includes("private_matter"));
  assert.match(supportHandoverLabel("private_matter"), /pay.*deduction.*penalty.*resigning.*dismissed/i, "🔴 the owner's ticket says why the bot answered nothing");
  // What the label step is told: an amount, a deduction, a penalty, resigning or dismissal are this topic, and
  // the payslip topic is only where the payslip is — so "how much is my salary" can never end in the Payslips link.
  const lineOf = (intent: SupportIntent) => SUPPORT_UNDERSTANDING_INSTRUCTIONS.split("\n").find((candidate) => candidate.startsWith(`- ${intent}: `)) ?? "";
  for (const word of [/how much/, /salary/, /incentive/, /taken from their pay/, /deduction/, /penalty/, /resigning/, /dismissed/]) {
    assert.match(lineOf("private_matter"), word, `🔴 the model is told that ${word} is a private matter`);
  }
  // Measured, 8 Dec 2026 (docs/support-bot-question-test-2026-12.md): without the Arabic words the Arabic
  // "how much is my salary this month" was read as a payslip question 3 of 3 and got the Payslips link.
  for (const word of [/مرتب/, /خصم/, /جزاء/, /استقالة/]) {
    assert.match(lineOf("private_matter"), word, `🔴 the private-matter line names ${word} in Arabic — without it the Arabic question is answered, not handed over`);
  }
  // Where the line sits was measured too: moved up beside talk_to_owner, a plain "hi" was read "not sure" on
  // every run and got a menu. It stays right after the payslip line it takes the amounts from.
  const intentLines = SUPPORT_UNDERSTANDING_INSTRUCTIONS.split("\n").filter((candidate) => /^- [a-z_]+: /.test(candidate));
  assert.equal(intentLines.indexOf(lineOf("private_matter")), intentLines.indexOf(lineOf("payslip")) + 1, "🔴 the private-matter line sits right after the payslip line — moving it changes how a plain hello is read");
  assert.doesNotMatch(lineOf("payslip"), /salary|incentive|amount|taken|deduct/i, "🔴 the payslip topic is where the payslip is and how to open it — never an amount, which is a private matter");
  assert.doesNotMatch(lineOf("request_status"), /resign/i, "🔴 a resignation is not a request the bot follows up: it is a private matter");
  // No other topic may claim them either: one sentence elsewhere saying "how much salary … is payslip" sends the
  // amount of pay back to the Payslips link, against his "never answer critical danger questions".
  for (const line of intentLines) {
    if (line === lineOf("private_matter")) continue;
    assert.doesNotMatch(line, /salary|incentive|deduct|penalt|resign|dismiss|مرتب|خصم|جزاء|استقال/i, `🔴 only the private-matter line speaks of pay, deductions, penalties, resigning or dismissal — not "${line.slice(0, 40)}…"`);
  }

  // ── Guide pages: only what the desk says may be sent today ──
  const none = resolve("guides", { guides: [], service: "guides" });
  assert.deepEqual({ keys: keysOf(none), pending: none.state.pendingReason, stage: none.state.stage }, { keys: ["guides_none"], pending: "other_topic", stage: "await_details" }, "with no page to offer, the person's own words go to the owner");
  const pages = resolve("guides", { guides: [{ key: A_GUIDE.key, title: A_GUIDE.title }], service: "guides" });
  assert.deepEqual(keysOf(pages), ["guides_menu"]);
  assert.deepEqual(pages.replies[0]!.buttons, [{ tap: { key: A_GUIDE.key, kind: "guide" }, title: A_GUIDE.title }, { label: "btn_owner", tap: { answer: "owner", kind: "after" } }]);
  const pressed = coachStep(pages.state, { kind: "tap", tap: { key: A_GUIDE.key, kind: "guide" } });
  assert.deepEqual(pressed.effect, { lookup: { key: A_GUIDE.key, service: "guide" }, type: "lookup" }, "🔴 a pressed page is asked about again at that moment — an old button never sends a page that was withdrawn since");
  const live = coachResolve(pressed.state, { key: A_GUIDE.key, live: true, service: "guide" });
  assert.deepEqual(live.replies.map((reply) => ("guide" in reply ? reply.guide : null)), [A_GUIDE.key]);
  assert.deepEqual(buttonsOf(live), AFTER);
  const withdrawn = coachResolve(pressed.state, { key: A_GUIDE.key, live: false, service: "guide" });
  assert.deepEqual({ keys: keysOf(withdrawn), stage: withdrawn.state.stage }, { keys: ["guides_none"], stage: "await_details" }, "🔴 a page that is not approved today is not sent");
  assert.ok(findSupportGuide(A_GUIDE.key) && !findSupportGuide("page_long_gone"));

  // ── An answer the owner saved ──
  const page = { id: AN_ANSWER_ID, kind: "answer" } as const;
  const asked = coachStep(initialCoachState(), { kind: "said", understanding: { confident: true, intent: "other", page, reason: null } });
  assert.deepEqual(asked.effect, { lookup: { id: AN_ANSWER_ID, service: "answer" }, type: "lookup" });
  const sent = coachResolve(asked.state, { id: AN_ANSWER_ID, service: "answer", text: "Test answer one." });
  assert.deepEqual(sent.replies.map((reply) => ("key" in reply ? { key: reply.key, tokens: reply.tokens } : null)), [{ key: "saved_answer", tokens: { text: "Test answer one." } }]);
  assert.deepEqual(buttonsOf(sent), AFTER);
  const notEnough = coachStep(sent.state, { kind: "tap", tap: { answer: "stuck", kind: "after" } });
  assert.deepEqual(coachStep(notEnough.state, { kind: "said", understanding: null }).effect, { reason: "saved_answer_not_enough", type: "handover" }, "the owner is told his saved answer did not solve it");
  assert.deepEqual(
    coachStep(notEnough.state, { kind: "said", understanding: { confident: true, intent: "other", page, reason: null } }).effect,
    { reason: "saved_answer_not_enough", type: "handover" },
    "🔴 the saved answer that did not solve it is not sent again",
  );
  assert.deepEqual(
    coachStep(notEnough.state, { kind: "said", understanding: { confident: true, intent: "how_to", page: { key: A_GUIDE.key, kind: "guide" }, reason: null } }).effect,
    { lookup: { key: A_GUIDE.key, service: "guide" }, type: "lookup" },
    "a page about something else is sent",
  );
  // The same holds for a guide page: the page that did not work is not sent again.
  const pageStuck = coachStep(live.state, { kind: "tap", tap: { answer: "stuck", kind: "after" } });
  assert.deepEqual(
    coachStep(pageStuck.state, { kind: "said", understanding: { confident: true, intent: "how_to", page: { key: A_GUIDE.key, kind: "guide" }, reason: null } }).effect,
    { reason: "still_stuck", type: "handover" },
    "🔴 the guide page that did not work is not sent again",
  );
  assert.deepEqual(parseCoachState(live.state).lastPage, `guide:${A_GUIDE.key}`, "which page was sent survives the database");
  assert.equal(parseCoachState({ ...live.state, lastPage: "guide:<script>" }).lastPage, null, "and a stored value of any other shape is dropped");
  assert.deepEqual(coachResolve(asked.state, { id: AN_ANSWER_ID, service: "answer", text: null }).effect, { reason: "other_topic", type: "handover" }, "an answer switched off since it was offered is not sent: the question goes to the owner");
  // A question with no page shows what the bot can answer, once, with the way to the owner; asked again
  // with no page it is his, in the person's own words.
  const noPage = coachStep(initialCoachState(), { kind: "said", understanding: { confident: true, intent: "other", reason: null } });
  assert.deepEqual({ effect: noPage.effect, keys: keysOf(noPage), last: buttonsOf(noPage).at(-1) }, { effect: null, keys: ["other_no_page"], last: "btn_owner" }, "🔴 a question the bot has no page for is not handed over at once: the menu, with the owner's button last");
  assert.deepEqual(coachStep(noPage.state, { kind: "said", understanding: { confident: true, intent: "other", reason: null } }).effect, { reason: "other_topic", type: "handover" }, "asked again with no page, it is the owner's");
  assert.deepEqual(coachStep(noPage.state, { kind: "tap", tap: { answer: "owner", kind: "after" } }).effect, { reason: "asked_for_owner", type: "handover" }, "and the owner's button reaches him in one tap, with what they already wrote");
  // A not-confident reading never looks anything up: buttons.
  const unsure = coachStep(initialCoachState(), { kind: "said", understanding: { confident: false, intent: "leave_balance", page, reason: null } });
  assert.deepEqual({ effect: unsure.effect, keys: keysOf(unsure) }, { effect: null, keys: ["menu_unclear"] }, "🔴 a reading the model was not sure of reads nothing and sends nothing but buttons");
}

function testTheStandInTheNightAndTheOwnersButtons() {
  // ── The desk as stored: anything unreadable is the default, which has no stand-in and is never away ──
  for (const junk of [undefined, null, "away", 1, [], [{ away: true }], {}]) {
    assert.deepEqual(parseSupportOwnerDesk(junk), SUPPORT_OWNER_DESK_DEFAULT, `${JSON.stringify(junk)} reads as the default desk`);
  }
  assert.deepEqual(SUPPORT_OWNER_DESK_DEFAULT, { away: false, digestHours: [10, 16], nightFromHour: 22, nightToHour: 8, standInHrId: null });
  assert.notEqual(parseSupportOwnerDesk(null).digestHours, SUPPORT_OWNER_DESK_DEFAULT.digestHours, "a parsed desk never shares the default's own list");
  assert.deepEqual(
    parseSupportOwnerDesk({ away: true, digestHours: [16, 9, 9, "10", 24, -1, 9.5], nightFromHour: 23, nightToHour: 7, standInHrId: " ZZ-9002 " }),
    { away: true, digestHours: [9, 16], nightFromHour: 23, nightToHour: 7, standInHrId: "ZZ-9002" },
  );
  assert.equal(parseSupportOwnerDesk({ away: true }).away, false, "🔴 HEADLINE G: away with nobody named reads as NOT away — his alerts are never sent to no one");
  assert.equal(parseSupportOwnerDesk({ away: true, standInHrId: "   " }).away, false);
  assert.equal(parseSupportOwnerDesk({ away: "true", standInHrId: "ZZ-9002" }).away, false, "only a real true is away");
  assert.equal(parseSupportOwnerDesk({ standInHrId: "x".repeat(41) }).standInHrId, null);
  assert.deepEqual(parseSupportOwnerDesk({ digestHours: [] }).digestHours, [10, 16]);
  assert.deepEqual(parseSupportOwnerDesk({ digestHours: [1, 2, 3, 4, 5] }).digestHours, [10, 16], "more than four reminders a day is not a desk he set");
  assert.deepEqual({ from: parseSupportOwnerDesk({ nightFromHour: 24, nightToHour: "8" }).nightFromHour, to: parseSupportOwnerDesk({ nightFromHour: 24, nightToHour: "8" }).nightToHour }, { from: 22, to: 8 });

  // ── The night ──
  const hours = (desk: { nightFromHour: number; nightToHour: number }) => Array.from({ length: 24 }, (_unused, hour) => hour).filter((hour) => supportIsNight(desk, hour));
  assert.deepEqual(hours({ nightFromHour: 22, nightToHour: 8 }), [0, 1, 2, 3, 4, 5, 6, 7, 22, 23], "🔴 HEADLINE G: 22 → 8 wraps midnight; the hour it ends is day again");
  assert.deepEqual(hours({ nightFromHour: 1, nightToHour: 6 }), [1, 2, 3, 4, 5]);
  assert.deepEqual(hours({ nightFromHour: 9, nightToHour: 9 }), [], "equal hours mean there is no night");

  // ── Who may open employees' chats ──
  const away = { away: true, standInHrId: "ZZ-9002" };
  const here = { away: false, standInHrId: "ZZ-9002" };
  const session = (values: Partial<Parameters<typeof createAccessContext>[0]> = {}) => createAccessContext({ hrId: "zz-9002", loginId: "test.standin", role: "HR Operations", source: "session", ...values });
  assert.equal(supportDeskRole(session(), away), "stand_in", "the named stand-in, signed in as themself, while the owner is away");
  assert.equal(supportDeskRole(session(), here), null, "🔴 HEADLINE G: the day the away switch is off, the stand-in opens nothing");
  assert.equal(supportDeskRole(session({ hrId: "zz-9003" }), away), null, "🔴 HEADLINE G: nobody but the ONE person he named");
  assert.equal(supportDeskRole(session(), { away: true, standInHrId: null }), null);
  const never: Array<[string, Parameters<typeof supportDeskRole>[0]]> = [
    ["nobody", null],
    ["a guest", createAccessContext({ role: "Employee", source: "guest" })],
    ["a dev-header caller", session({ source: "dev-header" })],
    ["a system caller", session({ source: "system" })],
    ["a session with no person behind it", session({ hrId: null })],
    ["a test account that mirrors the stand-in", session({ testPersona: { loginId: "TEST-STANDIN", mirrorsHrId: "ZZ-9002" } })],
    ["a seat view of the stand-in", session({ seatView: { expiresAt: 1, ownerLoginId: "owner", personName: "Test Person Two" } })],
  ];
  for (const [who, access] of never) {
    assert.equal(supportDeskRole(access, away), null, `🔴 HEADLINE G: ${who} never opens employees' chats as the stand-in`);
  }
  for (const role of phoenixRoles) {
    const other = createAccessContext({ hrId: "zz-9003", role, source: "session" });
    assert.equal(supportDeskRole(other, away), role === "Super Admin" ? "owner" : null, `🔴 HEADLINE G: no role opens the chats by itself — ${role}`);
    assert.equal(supportDeskRole(session({ role }), away), role === "Super Admin" ? "owner" : "stand_in", `the stand-in is a person, whatever their role — ${role}`);
  }
  assert.equal(supportDeskRole(createAccessContext({ hrId: "zz-9001", role: "Super Admin", source: "session" }), here), "owner");

  // The same question from Telegram, where there is no session: the account behind the chat.
  assert.equal(supportDeskRoleOfAccount({ hrId: "ZZ-9001", role: "Super Admin" }, here), "owner");
  assert.equal(supportDeskRoleOfAccount({ hrId: "zz-9002", role: "HR Operations" }, away), "stand_in", "whatever the case the HR ID was stored in");
  assert.equal(supportDeskRoleOfAccount({ hrId: "ZZ-9002", role: "HR Operations" }, here), null, "🔴 HEADLINE G: back from being away, the stand-in's Telegram is an employee's again");
  assert.equal(supportDeskRoleOfAccount({ hrId: "ZZ-9003", role: "CEO" }, away), null);
  assert.equal(supportDeskRoleOfAccount({ hrId: "ZZ-9003", role: null }, away), null);

  // ── The buttons under a hand-over in the owner's own chat ──
  const conversationId = "7c1d0000-0000-4000-8000-00000000000a";
  for (const action of SUPPORT_OWNER_ACTIONS) {
    const data = encodeSupportOwnerTap({ action, conversationId });
    assert.ok(Buffer.byteLength(data, "utf8") <= TELEGRAM_CALLBACK_DATA_LIMIT, `"${data}" fits Telegram's 64 bytes`);
    assert.deepEqual(decodeSupportOwnerTap(data), { action, conversationId });
    assert.equal(decodeSupportTap(data), null, "🔴 an owner's button is never read as an employee's");
  }
  for (const junk of ["", "o:send", "o:send:not-a-ticket", `o:approve:${conversationId}`, `o:SEND:${conversationId}`, `o:send:${conversationId};x`, `x:send:${conversationId}`, "m:validation", SUPPORT_IDENTITY_CODE_TAP]) {
    assert.equal(decodeSupportOwnerTap(junk), null, `"${junk}" is not a button the owner was shown`);
  }
}

function testSomebodyWhoCannotOpenPhoenix() {
  // The bot reads two things from somebody it cannot name yet, and nothing else: the six-digit code it
  // emailed itself, or the HR ID / work address the code should be sent for.
  assert.deepEqual(parseSupportIdentityClaim("123456"), { code: "123456", kind: "code" });
  assert.deepEqual(parseSupportIdentityClaim(" 123 456 "), { code: "123456", kind: "code" });
  assert.deepEqual(parseSupportIdentityClaim("123-456"), { code: "123456", kind: "code" });
  assert.deepEqual(parseSupportIdentityClaim("١٢٣٤٥٦"), { code: "123456", kind: "code" }, "a phone set to Arabic types the code in its own digits");
  assert.deepEqual(parseSupportIdentityClaim("۱۲۳۴۵۶"), { code: "123456", kind: "code" });
  for (const notACode of ["12345", "1234567", "12345a"]) {
    assert.notEqual(parseSupportIdentityClaim(notACode)?.kind, "code", `"${notACode}" is not six digits`);
  }

  assert.deepEqual(parseSupportIdentityClaim("ZZ-9001"), { identifier: "ZZ-9001", kind: "identifier" });
  assert.deepEqual(parseSupportIdentityClaim(" zz9001 "), { identifier: "ZZ-9001", kind: "identifier" }, "typed without its dash, it is given one");
  assert.deepEqual(parseSupportIdentityClaim("zz 9001"), { identifier: "ZZ-9001", kind: "identifier" });
  assert.deepEqual(parseSupportIdentityClaim("z - 9"), { identifier: "Z-9", kind: "identifier" }, "a space either side of the dash is forgiven");
  assert.deepEqual(parseSupportIdentityClaim("Test.Person@Example.COM"), { identifier: "test.person@example.com", kind: "identifier" });

  for (const sentence of [null, undefined, "", "   ", "my id is ZZ-9001", "ZZ-9001 please", "test person one", "test@", "@example.com", "test person@example.com", "ZZZZ-9001", "ZZ-900001", `${"a".repeat(120)}@example.com`]) {
    assert.equal(parseSupportIdentityClaim(sentence), null, `🔴 a stranger's sentence is never read (${JSON.stringify(sentence)})`);
  }
  assert.equal(decodeSupportTap(SUPPORT_IDENTITY_CODE_TAP), null, "the “I cannot open Phoenix” button is not a button of the coach: only the desk reads it, before anybody is named");
}

function testWording() {
  assert.equal(new Set(SUPPORT_WORDING_KEYS).size, SUPPORT_WORDING_KEYS.length, "every wording key is used once");
  assert.equal(SUPPORT_WORDING.length, SUPPORT_WORDING_KEYS.length);

  // What a rep must never read (golden rule #1: the rep's app never lets a rep feel checked). The one
  // named exception is the app's own phrase "held for admin approval", so "approval" is not on this list.
  // The lists live in wording.ts since Phase 3, where an edit the owner types is held to them too.
  const CHECKED_ENGLISH = SUPPORT_CHECKED_ENGLISH;
  const CHECKED_ARABIC = SUPPORT_CHECKED_ARABIC;
  const ARABIC_METRES = SUPPORT_ARABIC_METRES;
  assert.ok(ARABIC_METRES.test("على بعد ١٠٠ متر من العيادة") && ARABIC_METRES.test("بالمتر") && !ARABIC_METRES.test("محطة المترو") && !ARABIC_METRES.test("مترجم"), "a metre is caught in Arabic, and a word that only starts like it is not");
  // The bot never asks for a secret in the chat: who somebody is comes from Phoenix, never from typing.
  const ASKS_FOR_A_SECRET = /\b(password|passcode|pin code|national id|id number|otp)\b/i;
  const namesAPassword: string[] = [];

  for (const entry of SUPPORT_WORDING) {
    const { key } = entry;
    assert.ok(isSupportWordingKey(key));
    assert.ok(entry.when.trim(), `${key}: says when it is sent`);
    for (const language of ["en", "ar"] as const) {
      const body = supportWordingDefault(key, language);
      assert.ok(body.trim(), `🔴 HEADLINE C: ${key} has a text in ${language}`);
      assert.deepEqual(supportWordingViolations({ bodyText: body, key, language }), [], `${key}/${language}: the default passes its own checks`);
      assert.ok(!body.includes("…") && !body.includes("..."), `${key}/${language}: never an ellipsis`);
      const rendered = renderSupportWording(key, language, NO_OVERRIDES);
      assert.ok(!BLANK.test(rendered), `${key}/${language}: a blank with no value is sent as nothing, never as {braces}`);
      assert.ok(rendered.length <= TELEGRAM_TEXT_LIMIT, `${key}/${language}: fits one Telegram message`);
      if (entry.group === "buttons") {
        assert.ok(body.length <= SUPPORT_BUTTON_MAX_LENGTH, `${key}/${language}: a button is at most ${SUPPORT_BUTTON_MAX_LENGTH} characters (${body.length})`);
        assert.ok(!body.includes("\n"), `${key}/${language}: a button is one line`);
      }
    }
    assert.ok(ARABIC.test(entry.ar), `🔴 HEADLINE C: ${key} is really in Arabic`);
    assert.deepEqual(
      [...supportWordingTokens(entry.ar)].sort(),
      [...supportWordingTokens(entry.en)].sort(),
      `🔴 HEADLINE C: ${key} carries the same blanks in both languages`,
    );
    assert.ok(!CHECKED_ENGLISH.test(entry.en), `🔴 HEADLINE C: ${key} must not let a rep feel checked — found "${CHECKED_ENGLISH.exec(entry.en)?.[0]}"`);
    assert.ok(!CHECKED_ARABIC.test(entry.ar), `🔴 HEADLINE C: ${key} (Arabic) must not let a rep feel checked — found "${CHECKED_ARABIC.exec(entry.ar)?.[0]}"`);
    assert.ok(!ARABIC_METRES.test(entry.ar), `🔴 HEADLINE C: ${key} (Arabic) must not let a rep feel checked — found "${ARABIC_METRES.exec(entry.ar)?.[0]}"`);
    // The one place a secret is named is the line that says never to send one — except in the texts about
    // signing in, which must name the password the person chooses ON PHOENIX'S OWN PAGE. Those are listed
    // below by name, and each of them still carries the line that says never to send one here.
    const named = entry.en.split("\n").filter((candidate) => ASKS_FOR_A_SECRET.test(candidate));
    const saysNever = named.filter((line) => /\bnever\b/i.test(line));
    if (named.length > saysNever.length) namesAPassword.push(key);
    if (named.length > 0) assert.ok(saysNever.length > 0, `🔴 HEADLINE C: ${key} names a secret, so it must say never to send one here`);
    for (const line of named) {
      assert.ok(!/\b(send|tell|give|write|type)\b[^.]*\b(here|me|chat)\b/i.test(line) || /\bnever\b/i.test(line), `🔴 HEADLINE C: ${key} must not ask for a secret in the chat — "${line}"`);
    }
  }
  assert.deepEqual(
    namesAPassword.sort(),
    ["signin_help"],
    "🔴 HEADLINE C: only the one text about signing in names a password outside a line that says never — a new one is a decision, not a slip",
  );

  // The owner's edits: kept only while they still pass the checks.
  const key = "handover_done";
  assert.ok(supportWordingTokens(supportWordingDefault(key, "en")).includes("ticket"), "the hand-over text carries the ticket number");
  assert.deepEqual(supportWordingViolations({ bodyText: "   ", key, language: "en" }), ["Write the text, or press Reset to bring back the original."]);
  assert.deepEqual(supportWordingViolations({ bodyText: "anything", key: "not_a_key", language: "en" }), ["This wording is not one the bot uses."]);
  assert.ok(supportWordingViolations({ bodyText: "Omar has it.", key, language: "en" }).some((problem) => problem.includes("{ticket}")), "an edit that drops {ticket} is refused");
  assert.ok(
    supportWordingViolations({ bodyText: `${supportWordingDefault(key, "en")} {salary}`, key, language: "en" }).some((problem) => problem.includes("{salary}")),
    "an edit that adds a blank the bot cannot fill is refused",
  );
  assert.ok(supportWordingViolations({ bodyText: "x".repeat(3501), key: "privacy", language: "en" }).length > 0, "a text over 3,500 characters is refused");
  assert.ok(supportWordingViolations({ bodyText: "Two\nlines", key: "btn_solved", language: "en" }).includes("A button is one line."));
  assert.ok(supportWordingViolations({ bodyText: "x".repeat(SUPPORT_BUTTON_MAX_LENGTH + 1), key: "btn_solved", language: "en" }).length > 0);

  const good = new Map([[supportWordingOverrideKey(key, "en"), "Your ticket {ticket} is with Omar now."]]);
  assert.equal(renderSupportWording(key, "en", good, { ticket: "PS-1001" }), "Your ticket PS-1001 is with Omar now.", "a valid edit is what is sent");
  assert.equal(renderSupportWording(key, "ar", good, { ticket: "PS-1001" }), renderSupportWording(key, "ar", NO_OVERRIDES, { ticket: "PS-1001" }), "an edit to one language leaves the other");
  const broken = new Map([[supportWordingOverrideKey(key, "en"), "Omar has it."]]);
  assert.equal(
    renderSupportWording(key, "en", broken, { ticket: "PS-1001" }),
    renderSupportWording(key, "en", NO_OVERRIDES, { ticket: "PS-1001" }),
    "🔴 an edit that no longer passes its checks is ignored: the default is sent, with the ticket number",
  );
  assert.equal(
    renderSupportWordingBilingual("not_private", NO_OVERRIDES),
    `${supportWordingDefault("not_private", "en")}\n\n${supportWordingDefault("not_private", "ar")}`,
    "somebody the bot cannot address yet reads both languages",
  );
}

function testWhoMayBeConnectedAndWhoOpensTheDesk() {
  const session = createAccessContext({ hrId: "E-1", loginId: "mona", role: "Medical Rep", source: "session" });
  assert.deepEqual(supportLinkCaller(session), { hrId: session.hrId, loginId: "mona", ok: true });

  const refused: Array<[string, Parameters<typeof supportLinkCaller>[0]]> = [
    ["nobody", null],
    ["a guest", createAccessContext({ role: "Employee", source: "guest" })],
    ["a dev-header caller", createAccessContext({ hrId: "E-1", role: "Medical Rep", source: "dev-header" })],
    ["a system caller", createAccessContext({ hrId: "E-1", role: "Medical Rep", source: "system" })],
    ["a session with no person behind it", createAccessContext({ loginId: "office", role: "Super Admin", source: "session" })],
    ["a test account", createAccessContext({ hrId: "E-1", loginId: "TEST-REP", role: "Medical Rep", source: "session", testPersona: { loginId: "TEST-REP", mirrorsHrId: "E-1" } })],
    ["a seat view", createAccessContext({ hrId: "E-1", loginId: "owner", role: "Medical Rep", seatView: { expiresAt: 1, ownerLoginId: "owner", personName: "Mona Adel" }, source: "session" })],
  ];
  for (const [who, access] of refused) {
    const answer = supportLinkCaller(access);
    assert.equal(answer.ok, false, `🔴 HEADLINE D: ${who} is never given a link that ties a Telegram to a person`);
    assert.ok(!answer.ok && answer.refusal.trim().length > 20, `${who} is told what to do instead`);
  }

  for (const role of phoenixRoles) {
    assert.equal(
      canManageSupportBot(createAccessContext({ hrId: "X-1", role, source: "session" })),
      role === "Super Admin",
      `🔴 HEADLINE D: the Phoenix Support desk is the Super Admin's alone — ${role}`,
    );
  }
  assert.equal(canManageSupportBot(createAccessContext({ role: "Super Admin", source: "guest" })), false);
  assert.equal(canManageSupportBot(null), false);
}

function seat(values: Partial<OrgSeat> & Pick<OrgSeat, "path" | "seatId" | "tier">): OrgSeat {
  return { areaName: null, lineCode: null, lineName: null, occupantHrId: null, parentSeatId: null, regionName: null, seatLabel: null, ...values };
}

function testTheGetHelpDial() {
  for (const junk of [undefined, null, "everyone", 1, [], [{ mode: "everyone" }], {}, { mode: "all" }, { mode: "EVERYONE" }, { mode: "team" }, { mode: "team", teamSeatId: "   " }, { mode: "team", teamSeatId: 5 }, { mode: "team", teamSeatId: "x".repeat(101) }]) {
    assert.deepEqual(parseSupportHelpAudience(junk), { mode: "off" }, `🔴 HEADLINE E: ${JSON.stringify(junk)} reads as OFF, never as a wider audience`);
  }
  assert.deepEqual(parseSupportHelpAudience({ mode: "everyone", teamSeatId: "DM1" }), { mode: "everyone" });
  assert.deepEqual(parseSupportHelpAudience({ mode: "team", teamSeatId: " DM1 " }), { mode: "team", teamSeatId: "DM1" });
  assert.deepEqual(parseSupportHelpAudience({ mode: "off", teamSeatId: "DM1" }), { mode: "off" });

  const everyone = { mode: "everyone" } as const;
  const team = { mode: "team", teamSeatId: "DM1" } as const;
  assert.equal(supportHelpButtonShows({ audience: everyone, botReady: true, callerOk: true, teamSeatIds: [] }), true);
  assert.equal(supportHelpButtonShows({ audience: everyone, botReady: false, callerOk: true, teamSeatIds: [] }), false, "no bot key, no button — whatever the dial says");
  assert.equal(supportHelpButtonShows({ audience: everyone, botReady: true, callerOk: false, teamSeatIds: ["DM1"] }), false, "a session that could not use the link is never shown the button");
  assert.equal(supportHelpButtonShows({ audience: { mode: "off" }, botReady: true, callerOk: true, teamSeatIds: ["DM1"] }), false, "🔴 HEADLINE E: OFF shows the button to nobody");
  assert.equal(supportHelpButtonShows({ audience: team, botReady: true, callerOk: true, teamSeatIds: ["DM1"] }), true);
  assert.equal(supportHelpButtonShows({ audience: team, botReady: true, callerOk: true, teamSeatIds: ["DM2"] }), false, "🔴 HEADLINE E: one team means that team only");
  assert.equal(supportHelpButtonShows({ audience: team, botReady: true, callerOk: true, teamSeatIds: [] }), false);

  // Who is in a team: the reps under its district manager's seat, and that district manager.
  const org = buildOrgIndex([
    seat({ occupantHrId: "N-1", path: ["NSM1"], seatId: "NSM1", tier: "NSM" }),
    seat({ occupantHrId: "D-1", parentSeatId: "NSM1", path: ["NSM1", "DM1"], seatId: "DM1", tier: "DM" }),
    seat({ occupantHrId: "D-2", parentSeatId: "NSM1", path: ["NSM1", "DM2"], seatId: "DM2", tier: "DM" }),
    seat({ occupantHrId: "E-1", parentSeatId: "DM1", path: ["NSM1", "DM1", "REP1"], seatId: "REP1", tier: "REP" }),
    seat({ occupantHrId: "E-2", parentSeatId: "DM2", path: ["NSM1", "DM2", "REP2"], seatId: "REP2", tier: "REP" }),
    // A handover seat: two people on one territory.
    seat({ occupantHrId: "E-3", parentSeatId: "DM1", path: ["NSM1", "DM1", "REP3"], seatId: "REP3", tier: "REP" }),
    seat({ occupantHrId: "E-4", parentSeatId: "DM1", path: ["NSM1", "DM1", "REP3"], seatId: "REP3", tier: "REP" }),
  ]);
  assert.deepEqual(supportTeamSeatIdsOf(org, "E-1"), ["DM1"]);
  assert.deepEqual(supportTeamSeatIdsOf(org, "e-1"), ["DM1"], "whatever the case of the HR id");
  assert.deepEqual(supportTeamSeatIdsOf(org, "E-3"), ["DM1"], "both people on a handover seat belong to the team");
  assert.deepEqual(supportTeamSeatIdsOf(org, "E-4"), ["DM1"]);
  assert.deepEqual(supportTeamSeatIdsOf(org, "D-1"), ["DM1"], "the team's own district manager sees what the reps see");
  assert.deepEqual(supportTeamSeatIdsOf(org, "E-2"), ["DM2"]);
  assert.deepEqual(supportTeamSeatIdsOf(org, "N-1"), ["NSM1"], "a manager above the team is not in it");
  assert.deepEqual(supportTeamSeatIdsOf(org, "Z-9"), []);
  assert.deepEqual(supportTeamSeatIdsOf(org, null), []);
  const shows = (hrId: string) => supportHelpButtonShows({ audience: team, botReady: true, callerOk: true, teamSeatIds: supportTeamSeatIdsOf(org, hrId) });
  assert.deepEqual(["E-1", "E-3", "E-4", "D-1", "E-2", "D-2", "N-1"].map(shows), [true, true, true, true, false, false, false], "🔴 HEADLINE E: the trial reaches Delta-one's people and nobody else's");
}

function testWhatTheOwnerReads() {
  assert.equal(formatSupportTicket(1001.9), "PS-1001");
  for (const reason of SUPPORT_HANDOVER_REASONS) {
    assert.notEqual(supportHandoverLabel(reason), "Needs you", `${reason} has a label in the owner's words`);
  }
  assert.equal(supportHandoverLabel("made_up"), "Needs you");
  assert.deepEqual(
    SUPPORT_HANDOVER_REASONS.filter(handoverLeavesCustomerWithOwner),
    ["no_sign_no_name", "no_timetable", "name_not_on_timetable", "building_no_sign"],
    "the four where the customer is the owner's to settle another way",
  );

  assert.equal(
    supportHandoverSummary({ customerName: "Dr Hany Fawzy", reason: "no_sign_no_name", said: "  Third floor,\n flat 6  " }),
    "No signboard, and nothing at the entrance with the customer's name — Dr Hany Fawzy: Third floor, flat 6",
  );
  assert.equal(supportHandoverSummary({ customerName: null, reason: "asked_for_owner", said: null }), "Asked to talk to you");
  const long = supportHandoverSummary({ customerName: null, reason: "unclear", said: "word ".repeat(100) });
  assert.ok(long.endsWith("(more in the chat)"), "a long message is cut and says where the rest is");
  assert.ok(!long.includes("…") && !long.includes("..."), "never an ellipsis");

  const notice = { conversationId: "7c1d…".replace("…", "0000"), hrId: "E-1", kind: "handover" as const, personName: "Mona Adel", reason: "no_timetable" as const, summary: "The building has no timetable — Dr Hany Fawzy", ticketNumber: 1001 };
  assert.deepEqual(supportOwnerNoticeText(notice), { message: "PS-1001 · The building has no timetable — Dr Hany Fawzy", title: "Phoenix Support — Mona Adel needs you" });
  assert.deepEqual(supportOwnerNoticeText({ ...notice, kind: "follow_up", personName: " ", summary: "Any news?" }), { message: "PS-1001 · Any news?", title: "Phoenix Support — An employee wrote again" });
  const text = supportOwnerNoticeText(notice);
  assert.ok(!`${text.title} ${text.message}`.includes("E-1"), "a name, never an HR id");
  assert.equal(supportTicketAdminUrl("a b/c"), "/admin/phoenix-support?ticket=a%20b%2Fc", "the alert opens the Phoenix Support screen on its own ticket");

  // The one line the list keeps of a message: whole when it fits, and a cut one says so in a word.
  assert.equal(supportPreviewLine("  The clinic\n has no sign  "), "The clinic has no sign");
  assert.equal(supportPreviewLine("   "), null);
  assert.equal(supportPreviewLine(null), null);
  assert.equal(supportPreviewLine("a".repeat(140)), "a".repeat(140), "a line that fits is never marked as cut");
  const cut = supportPreviewLine("word ".repeat(60))!;
  assert.ok(cut.endsWith(" (more)") && cut.length <= 147, "🔴 a long message is cut and says so — never silently");
  assert.ok(!cut.includes("…") && !cut.includes("..."), "and never with an ellipsis");

  // A message that did not reach the person is explained in the owner's words, not in Telegram's shorthand.
  assert.equal(supportSendProblem(null), null);
  assert.equal(supportSendProblem("  "), null, "a delivered message has no problem line");
  assert.equal(supportSendProblem("Forbidden: bot was blocked by the user"), "The person has blocked the bot on Telegram, so nothing reaches them there.");
  assert.equal(supportSendProblem("Forbidden: user is deactivated"), "This Telegram account no longer exists.");
  assert.equal(supportSendProblem("Bad Request: chat not found"), "Telegram no longer has this chat. The person has to write to the bot again first.");
  assert.equal(supportSendProblem("Too Many Requests: retry after 31"), "Telegram asked the bot to slow down. Send it again in a minute.");
  assert.equal(supportSendProblem("Telegram sendMessage timed out."), "Telegram did not answer. Send it again.");
  assert.equal(supportSendProblem("Telegram sendMessage is unavailable."), "Telegram did not answer. Send it again.");
  assert.equal(supportSendProblem("The Phoenix Support bot key is not set on this server."), "The Phoenix Support bot is not connected on this server.");
  assert.equal(supportSendProblem("Bad Request: something  new."), 'Telegram refused it and gave this reason: "Bad Request: something new".', "🔴 a reason nobody listed is shown as Telegram's own — never hidden, never dressed up");
  for (const any of ["Forbidden: bot was blocked by the user", "Bad Request: something new", "Telegram sendMessage timed out.", "Too Many Requests: retry after 31"]) {
    assert.ok(supportSendProblem(any)!.endsWith("."), "every answer is a whole sentence");
  }
  for (const known of ["Forbidden: bot was blocked by the user", "Bad Request: chat not found", "Telegram sendMessage timed out."]) {
    assert.ok(!/forbidden|bad request|sendMessage/i.test(supportSendProblem(known)!), `"${known}" reaches the owner in plain words`);
  }
}

function testUnderstandingAndVoice() {
  assert.deepEqual(parseSupportUnderstanding({ confident: true, intent: "validation_nosign", reason: "none" }), { confident: true, intent: "validation_nosign", page: null, reason: null });
  assert.deepEqual(parseSupportUnderstanding({ confident: false, intent: "validation_again", reason: "short_name" }), { confident: false, intent: "validation_again", page: null, reason: "short_name" });
  for (const junk of [null, "validation_nosign", [], {}, { confident: true }, { confident: true, intent: "give_a_raise" }, { confident: "yes", intent: "other" }, { intent: "other" }]) {
    assert.equal(parseSupportUnderstanding(junk), null, `🔴 ${JSON.stringify(junk)} is no answer at all — never a best guess`);
  }

  const prompt = JSON.parse(supportUnderstandingPrompt(`  my   validation\n was refused ${"x".repeat(2000)}`, null)) as Record<string, string>;
  assert.deepEqual(Object.keys(prompt).sort(), ["message", "topic_so_far"], "🔴 the model is shown the message and the topic — never a name, an HR id or a Telegram number");
  assert.equal(prompt.topic_so_far, "none");
  assert.equal(prompt.message.length, SUPPORT_UNDERSTANDING_MAX_CHARS);
  assert.ok(prompt.message.startsWith("my validation was refused"));

  // Phase 2: the pages on offer are shown as a made-up id and the questions they answer — never their text,
  // never their real key, and the answer is one of the ids this very call offered or it is no page.
  const offered = [
    { questions: "  how do I ask\n for leave ", ref: { key: A_GUIDE.key, kind: "guide" as const } },
    { questions: "where is my uniform", ref: { id: AN_ANSWER_ID, kind: "answer" as const } },
  ];
  const withPages = JSON.parse(supportUnderstandingPrompt("how do I ask for leave", "other", offered)) as { pages: { answers: string; id: string }[] };
  assert.deepEqual(Object.keys(withPages).sort(), ["message", "pages", "topic_so_far"]);
  assert.deepEqual(withPages.pages.map((page) => Object.keys(page).sort()), [["answers", "id"], ["answers", "id"]], "🔴 a page is shown as an id and its questions only");
  assert.equal(withPages.pages[0]!.answers, "how do I ask for leave");
  assert.ok(!JSON.stringify(withPages).includes(A_GUIDE.key) && !JSON.stringify(withPages).includes(AN_ANSWER_ID), "the real key of a page never reaches the model");
  const [first, second] = withPages.pages.map((page) => page.id);
  assert.deepEqual(parseSupportUnderstanding({ confident: true, intent: "how_to", page: first, reason: "none" }, offered)?.page, offered[0]!.ref);
  assert.deepEqual(parseSupportUnderstanding({ confident: true, intent: "other", page: second, reason: "none" }, offered)?.page, offered[1]!.ref);
  for (const page of ["none", "p99", A_GUIDE.key, AN_ANSWER_ID, 3, null]) {
    assert.equal(parseSupportUnderstanding({ confident: true, intent: "how_to", page, reason: "none" }, offered)?.page, null, `🔴 a page id from nowhere (${JSON.stringify(page)}) is never looked up`);
  }
  assert.equal(parseSupportUnderstanding({ confident: true, intent: "how_to", page: first, reason: "none" })?.page, null, "with no page on offer, no page comes back");
  const many = Array.from({ length: SUPPORT_PAGES_OFFERED_MAX + 5 }, (_unused, index) => ({ questions: `question ${index}`, ref: { id: AN_ANSWER_ID, kind: "answer" as const } }));
  assert.equal((JSON.parse(supportUnderstandingPrompt("x", null, many)) as { pages: unknown[] }).pages.length, SUPPORT_PAGES_OFFERED_MAX, "the list shown to the model has a ceiling");
  assert.ok(SUPPORT_GUIDES.length + 20 <= SUPPORT_PAGES_OFFERED_MAX, `🔴 every guide page is offered to the label step, with room for twenty saved answers (${SUPPORT_GUIDES.length} pages, ceiling ${SUPPORT_PAGES_OFFERED_MAX}) — a page past the ceiling is a page the bot can never send`);

  assert.deepEqual(supportVoiceContainer("audio/ogg"), { contentType: "audio/ogg", filename: "voice.ogg" });
  assert.deepEqual(supportVoiceContainer(" Audio/MPEG "), { contentType: "audio/mpeg", filename: "voice.mp3" });
  assert.deepEqual(supportVoiceContainer("audio/x-m4a"), { contentType: "audio/mp4", filename: "voice.m4a" });
  assert.deepEqual(supportVoiceContainer(null), { contentType: "audio/ogg", filename: "voice.ogg" });
  assert.deepEqual(supportVoiceContainer("application/x-msdownload"), { contentType: "audio/ogg", filename: "voice.ogg" }, "the type is never taken from the sender");

  assert.equal(detectSupportLanguage("العيادة ليس لها لافتة"), "ar");
  assert.equal(detectSupportLanguage("The clinic has no sign"), "en");
  assert.equal(detectSupportLanguage("اللافتة مكتوب عليها Dr Hany فقط"), "ar", "one English name inside an Arabic sentence does not flip the reply");
  assert.equal(detectSupportLanguage("12345 👍"), null);
  assert.equal(detectSupportLanguage(null), null);
}

// A rep's own three messages, 6 Dec 2026 (owner: "fix the support bot's three gaps from the rep's messages"): a
// screenshot of the Google Maps notice, "I validated and it still says Not validated yet", and a list of names.
function testTheGapsARepsOwnMessagesFound() {
  // Gap 1 — Claude thinks before it answers, inside the same limit. At 200 her second message ran out of room
  // three times out of three, and the bot answered her with buttons instead of a guide.
  const words = "وحاطة فى البلان د ايرينى وعملت validation لكن مسمعش انها فى الفلاد ومدخلتش الزيارة";
  const request = supportUnderstandingRequest(words, null);
  assert.equal(request.maxOutputTokens, SUPPORT_UNDERSTANDING_MAX_OUTPUT_TOKENS, "the reading sends the limit the module names");
  // The owner, 8 Dec 2026: "use the larger Claude model for Phoenix Support's label step". On the small one the Arabic
  // monthly-sales question was answered wrong 8 times of 8, and nine wordings only moved the miss.
  assert.equal(request.anthropicModel, "claude-sonnet-5-5", "🔴 the label step reads on the larger Claude model — never put back to the small one unasked");
  // 🔴 The day's ceiling is sized WITH the model (owner, 8 Dec 2026: "250 a day"). It had stayed at 1,500 when the label
  // step moved to a model 20 times the price: about 18 US dollars a day at the worst, where his choice is about 3. A
  // reading is about 5,900 tokens in and 30 out; a label model with no price on file fails here too.
  assert.equal(SUPPORT_AI_READS_PER_DAY, 250, "🔴 at most 250 label readings a day — his spending choice, never raised unasked");
  const fullDay = supportAiMeter([
    { calls: SUPPORT_AI_READS_PER_DAY, inputTokens: SUPPORT_AI_READS_PER_DAY * 5_900, model: request.anthropicModel ?? null, outputTokens: SUPPORT_AI_READS_PER_DAY * 30, provider: "anthropic", purpose: "understanding" },
  ]).estimatedUsd;
  assert.ok(fullDay !== null && fullDay <= 4, `🔴 a full day at the ceiling is about three US dollars at the label model's own price, not ${fullDay}`);
  // Three sentences were measured WITH the larger model and ship with it (8 Dec 2026, three full runs and the everyday
  // messages three times). Without the first, "How do I submit an expense?" (two pages fit) was called not sure 2 times of 3
  // and the person got the unclear menu instead of the list of pages. Without the other two, "It wants the first and last
  // name of the doctor" got the Validate again guide 2 times of 3 and "The app won't open on my phone" the sign-in help 3 of 3.
  assert.ok(SUPPORT_UNDERSTANDING_INSTRUCTIONS.includes("a clear message that two pages could answer is still confident true, with page none."), "🔴 two pages fitting a clear question does not make it unsure");
  assert.ok(SUPPORT_UNDERSTANDING_INSTRUCTIONS.includes("- validation_name: about the customer's name: Phoenix wants or asks for the first, middle and last name,"), "the name guide is named for a message that says Phoenix wants the name");
  assert.ok(SUPPORT_UNDERSTANDING_INSTRUCTIONS.includes("- other: any other problem or question, for example the Phoenix app will not open, crashes or is slow."), "an app that will not open is not a sign-in problem");
  assert.ok(SUPPORT_UNDERSTANDING_MAX_OUTPUT_TOKENS >= 1000, "🔴 a reading has room to think AND to answer — 200 cut a real rep's answer off 3 times of 3");
  assert.equal(request.input, supportUnderstandingPrompt(words, null), "the request carries the prompt the privacy test above pins, nothing else");
  for (const intent of ["validation_google_place", "validation_not_showing", "validation_many"] as const) {
    assert.ok(SUPPORT_INTENTS.includes(intent), `${intent} is a label the model may hand back`);
    assert.ok(SUPPORT_UNDERSTANDING_INSTRUCTIONS.includes(`- ${intent}: `), `the model is told what ${intent} means`);
  }

  // Gap 2 — the Google Maps notice has its own guide, not the general location one.
  const google = coachStep(initialCoachState(), { kind: "said", understanding: { confident: true, intent: "validation_google_place", reason: null } });
  assert.deepEqual(keysOf(google), ["guide_google_place"]);
  assert.deepEqual(labelsOf(google.replies[0]), ["btn_solved", "btn_stuck", "btn_owner"]);

  // Gap 3 — "validated, still Not validated yet" has its own guide, and her "I pressed it" hands the chat to the
  // owner in one tap: only a look at the customer can say which of the three things the label means.
  const pending = coachStep(initialCoachState(), { kind: "said", understanding: { confident: true, intent: "validation_not_showing", reason: null } });
  assert.deepEqual(keysOf(pending), ["guide_not_showing"]);
  assert.deepEqual(labelsOf(pending.replies[0]), ["btn_still_pending", "btn_solved", "btn_owner"]);
  const pressed = coachStep(pending.state, { kind: "tap", tap: { answer: "still_pending", kind: "after" } });
  assert.deepEqual(pressed.effect, { reason: "validation_not_showing", type: "handover" }, "🔴 one tap and the chat is the owner's — never a second question");
  assert.deepEqual(keysOf(pressed), ["handover_done"]);
  assert.equal(handoverLeavesCustomerWithOwner("validation_not_showing"), false, "she is not told the customer itself is now his to settle");
  assert.equal(supportHandoverLabel("validation_not_showing"), "Says the validation was done, but the customer still shows Not validated yet");

  // Both sit on the validation menu, right after the location.
  const menu = coachStep(initialCoachState(), { kind: "tap", tap: { item: "validation", kind: "menu" } });
  const labels = labelsOf(menu.replies[0]);
  assert.deepEqual(labels.slice(labels.indexOf("btn_val_location"), labels.indexOf("btn_val_location") + 3), ["btn_val_location", "btn_val_google", "btn_val_pending"]);

  // What the guides quote is what her screen says — the app's own constants, in both languages.
  for (const language of ["en", "ar"] as const) {
    const notShowing = supportWordingDefault("guide_not_showing", language);
    for (const label of [PENDING_PILL, LOCATION_CHECKING_PILL, LOCATION_NOT_CONFIRMED_PILL, "To validate", "Validate the customer"]) {
      assert.ok(notShowing.includes(label), `guide_not_showing (${language}) quotes "${label}" as her screen shows it`);
    }
    assert.ok(supportWordingDefault("guide_google_place", language).includes(LOCATION_CHECKING_PILL), `guide_google_place (${language}) quotes "${LOCATION_CHECKING_PILL}"`);
    const many = supportWordingDefault("guide_many_waiting", language);
    for (const label of [LOCATION_CHECKING_PILL, LOCATION_NOT_CONFIRMED_PILL, "To validate", "Validate the customer"]) {
      assert.ok(many.includes(label), `guide_many_waiting (${language}) quotes "${label}" as her screen shows it`);
    }
  }

  // Her third message — a list of 18 customers, "I need the validation request for … all of this is stuck". In her
  // real list most had come back with "Validate again", nearly all for the timetable photo. One guide, then the
  // timetable, every other reason, or the owner.
  const many = coachStep(initialCoachState(), { kind: "said", understanding: { confident: true, intent: "validation_many", reason: null } });
  assert.deepEqual(keysOf(many), ["guide_many_waiting"], "🔴 a list of stuck customers gets its own guide, never the unsure menu");
  assert.deepEqual(labelsOf(many.replies[0]), ["btn_reason_schedule_missing", "btn_val_again", "btn_owner"]);
  const timetable = coachStep(many.state, { kind: "tap", tap: { kind: "reason", reason: "schedule_missing" } });
  assert.deepEqual(keysOf(timetable), ["reason_schedule_missing"], "the timetable button opens the timetable reason's own guide");
  assert.ok(labelsOf(timetable.replies[0]).includes("btn_no_timetable"), "and from there a place with no timetable reaches the owner");
  const reasons = coachStep(many.state, { kind: "tap", tap: { item: "again", kind: "validation" } });
  assert.deepEqual(keysOf(reasons), ["val_again_menu"], "the other button lists every reason a card can give");
  assert.deepEqual(coachStep(many.state, { kind: "tap", tap: { answer: "owner", kind: "after" } }).effect, { reason: "asked_for_owner", type: "handover" }, "🔴 she reaches the owner without being asked to type the list again");
}

function testReadingATelegramUpdate() {
  const from = { first_name: "Mona", id: 501, language_code: "ar-EG", username: "mona" };
  const privateChat = { id: 501, type: "private" };

  const text = parseSupportBotUpdate({ message: { chat: privateChat, from, message_id: 9, text: "  hello  " }, update_id: 70 });
  assert.deepEqual(text, { chatId: "501", firstName: "Mona", fromId: "501", isPrivate: true, kind: "text", languageHint: "ar", messageId: "9", replyToMessageId: null, text: "hello", updateId: 70, username: "mona" });
  // Phase 2: a swipe-reply carries the number of the message it answers — that is how the owner's own
  // reply in Telegram finds its ticket. A pressed button is not a reply the person wrote.
  assert.equal(parseSupportBotUpdate({ message: { chat: privateChat, from, message_id: 12, reply_to_message: { message_id: 7 }, text: "Use the timetable" }, update_id: 80 })?.replyToMessageId, "7");
  assert.equal(parseSupportBotUpdate({ callback_query: { data: "m:validation", from, id: "cb-1", message: { chat: privateChat, message_id: 4, reply_to_message: { message_id: 3 } } }, update_id: 81 })?.replyToMessageId, null);

  const group = parseSupportBotUpdate({ message: { chat: { id: -100200, type: "supergroup" }, from, text: "hello" }, update_id: 71 });
  assert.equal(group?.isPrivate, false, "🔴 a group is never a private chat");
  const forged = parseSupportBotUpdate({ message: { chat: { id: 999, type: "private" }, from, text: "hello" }, update_id: 72 });
  assert.equal(forged?.isPrivate, false, "🔴 a chat whose number is not the sender's own is never treated as theirs");

  assert.deepEqual(parseSupportBotCommand("/start abc_DEF-123"), { argument: "abc_DEF-123", command: "start" });
  assert.deepEqual(parseSupportBotCommand("/OMAR@PhoenixSupportBot"), { argument: null, command: "omar" });
  assert.equal(parseSupportBotCommand("/salary"), null, "a command the bot does not have is ordinary text");
  assert.equal(parseSupportBotCommand("start"), null);
  const command = parseSupportBotUpdate({ message: { chat: privateChat, from, text: "/start abc" }, update_id: 73 });
  assert.deepEqual({ argument: command?.kind === "command" ? command.argument : "?", kind: command?.kind }, { argument: "abc", kind: "command" });

  const tap = parseSupportBotUpdate({ callback_query: { data: "m:validation", from, id: "cb-9", message: { chat: privateChat, message_id: 4 } }, update_id: 74 });
  assert.deepEqual({ data: tap?.kind === "tap" ? tap.data : "?", isPrivate: tap?.isPrivate, kind: tap?.kind }, { data: "m:validation", isPrivate: true, kind: "tap" });

  const voice = parseSupportBotUpdate({ message: { chat: privateChat, from, voice: { duration: 6, file_id: "v1", mime_type: "audio/ogg" } }, update_id: 75 });
  assert.deepEqual({ fileId: voice?.kind === "voice" ? voice.fileId : "?", kind: voice?.kind }, { fileId: "v1", kind: "voice" });

  const photo = parseSupportBotUpdate({ message: { caption: " the board ", chat: privateChat, from, photo: [{ file_id: "small" }, { file_id: "large" }] }, update_id: 76 });
  assert.deepEqual(photo?.kind === "photo" ? { caption: photo.caption, fileId: photo.fileId } : null, { caption: "the board", fileId: "large" }, "the largest size is the one a person can read");

  assert.equal(parseSupportBotUpdate({ message: { chat: privateChat, from, sticker: { file_id: "s" } }, update_id: 77 })?.kind, "other");
  for (const junk of [null, "x", [], {}, { message: { chat: privateChat, from, text: "no update number" } }, { message: { from, text: "no chat" }, update_id: 78 }, { message: { chat: privateChat, text: "no sender" }, update_id: 79 }]) {
    assert.equal(parseSupportBotUpdate(junk), null, `nothing can be answered from ${JSON.stringify(junk)}`);
  }
}

export async function runSupportBotRulesTests(): Promise<void> {
  testHelpContextCarriesOnlyWhatTheScreenShowed();
  testButtonsAndTheCoach();
  testWhatTheBotAnswersByItself();
  testTheStandInTheNightAndTheOwnersButtons();
  testSomebodyWhoCannotOpenPhoenix();
  testWording();
  testWhoMayBeConnectedAndWhoOpensTheDesk();
  testTheGetHelpDial();
  testWhatTheOwnerReads();
  testUnderstandingAndVoice();
  testTheGapsARepsOwnMessagesFound();
  testReadingATelegramUpdate();
}
