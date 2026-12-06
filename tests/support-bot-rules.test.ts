import assert from "node:assert/strict";

import { PENDING_PILL } from "../src/components/phoenix-crm/labels.ts";
import { createAccessContext, phoenixRoles } from "../src/lib/auth/permissions.ts";
import { LOCATION_CHECKING_PILL, LOCATION_NOT_CONFIRMED_PILL } from "../src/lib/phoenix-crm/google-place-rules.ts";
import { buildOrgIndex, type OrgSeat } from "../src/lib/phoenix-crm/scope.ts";
import { VALIDATION_REFUSAL_REASON_KEYS } from "../src/lib/phoenix-crm/validation-feedback.ts";
import { supportTeamSeatIdsOf } from "../src/lib/support-bot/audience.ts";
import { SUPPORT_INTENTS, coachStep, initialCoachState, parseCoachState, type CoachOutcome, type CoachState } from "../src/lib/support-bot/coach.ts";
import { supportTapLabelKey } from "../src/lib/support-bot/desk.ts";
import { supportOwnerNoticeText, supportTicketAdminUrl } from "../src/lib/support-bot/handover.ts";
import {
  SUPPORT_AFTER_ANSWERS,
  SUPPORT_HANDOVER_REASONS,
  SUPPORT_MENU_ITEMS,
  SUPPORT_NOSIGN_ANSWERS,
  SUPPORT_VALIDATION_ITEMS,
  VALIDATION_STEP_KEYS,
  canManageSupportBot,
  decodeSupportTap,
  detectSupportLanguage,
  encodeSupportTap,
  formatSupportTicket,
  handoverLeavesCustomerWithOwner,
  parseSupportHelpAudience,
  parseSupportHelpContext,
  supportHandoverLabel,
  supportHandoverSummary,
  supportHelpButtonShows,
  supportLinkCaller,
  supportPreviewLine,
  supportSendProblem,
  validationStepKey,
  type SupportTap,
} from "../src/lib/support-bot/rules.ts";
import { TELEGRAM_CALLBACK_DATA_LIMIT, TELEGRAM_TEXT_LIMIT } from "../src/lib/support-bot/telegram-api.ts";
import { parseSupportBotCommand, parseSupportBotUpdate } from "../src/lib/support-bot/telegram-update.ts";
import {
  SUPPORT_UNDERSTANDING_INSTRUCTIONS,
  SUPPORT_UNDERSTANDING_MAX_CHARS,
  SUPPORT_UNDERSTANDING_MAX_OUTPUT_TOKENS,
  parseSupportUnderstanding,
  supportUnderstandingPrompt,
  supportUnderstandingRequest,
} from "../src/lib/support-bot/understanding.ts";
import { supportVoiceContainer } from "../src/lib/support-bot/voice.ts";
import {
  SUPPORT_BUTTON_MAX_LENGTH,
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
];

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
  assert.ok(outcome.replies.length > 0, `${from}: the bot always answers`);
  for (const reply of outcome.replies) {
    assert.ok(isSupportWordingKey(reply.key), `${from}: "${reply.key}" is a text the bot has`);
    for (const button of reply.buttons ?? []) {
      assert.ok(isSupportWordingKey(button.label), `${from}: button "${button.label}" is a text the bot has`);
      assert.deepEqual(decodeSupportTap(encodeSupportTap(button.tap)), button.tap, `${from}: button "${button.label}" comes back as itself`);
      assert.equal(supportTapLabelKey(button.tap), button.label, `${from}: the owner's thread shows the label the person pressed for "${button.label}"`);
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
  }

  // Get help opens on what the screen showed: the notice first, else the step, else the menu.
  const context = { customerId: null, customerName: "Dr Hany Fawzy", listType: "PM" as const, reason: null, step: null, topic: "validation" as const };
  for (const reason of VALIDATION_REFUSAL_REASON_KEYS) {
    const opened = coachStep(initialCoachState(), { context: { ...context, reason }, kind: "open" });
    assertRepliesExist(opened, `open on ${reason}`);
    assert.deepEqual(opened.replies.map((reply) => reply.key), ["hello_customer", `reason_${reason}`]);
  }
  for (const step of VALIDATION_STEP_KEYS) {
    const opened = coachStep(initialCoachState(), { context: { ...context, step }, kind: "open" });
    assertRepliesExist(opened, `open on step ${step}`);
    assert.deepEqual(opened.replies.map((reply) => reply.key), ["hello_customer", `step_${step}`]);
  }
  assert.deepEqual(coachStep(initialCoachState(), { context, kind: "open" }).replies.map((reply) => reply.key), ["hello_customer", "val_menu"]);
  assert.deepEqual(coachStep(initialCoachState(), { context: { ...context, customerName: null }, kind: "open" }).replies.map((reply) => reply.key), ["welcome", "val_menu"]);

  // "Still not working" never loops back into the same guide: one question, then the owner.
  const stuck = coachStep({ ...initialCoachState(), topic: "validation" }, { kind: "tap", tap: { answer: "stuck", kind: "after" } });
  assert.equal(stuck.state.stage, "await_details");
  const after = coachStep(stuck.state, { kind: "said", understanding: { confident: true, intent: "validation_name", reason: null } });
  assert.deepEqual(after.effect, { reason: "still_stuck", type: "handover" }, "whatever the model reads into the details, they go to the owner");
  // A photo sent as the details goes to him too.
  assert.deepEqual(coachStep(stuck.state, { kind: "photo" }).effect, { reason: "still_stuck", type: "handover" });

  // A state out of the database is repaired, never trusted.
  assert.deepEqual(parseCoachState({ listType: "Pharmacy", reason: "made_up", stage: "paused", topic: "payroll", unclearCount: -3 }), initialCoachState());
  assert.deepEqual(parseCoachState("x"), initialCoachState());
}

function testWording() {
  assert.equal(new Set(SUPPORT_WORDING_KEYS).size, SUPPORT_WORDING_KEYS.length, "every wording key is used once");
  assert.equal(SUPPORT_WORDING.length, SUPPORT_WORDING_KEYS.length);

  // What a rep must never read (golden rule #1: the rep's app never lets a rep feel checked). The one
  // named exception is the app's own phrase "held for admin approval", so "approval" is not on this list.
  const CHECKED_ENGLISH = /\b(gps|distance|metres?|meters?|accuracy|track(?:er|ed|ing|s)?|flag(?:ged|s)?|reviewer|monitor(?:ed|ing)?|fraud|suspicious|violations?|caught|penalt(?:y|ies)|deduct(?:ion|ions|ed)?|audit(?:ed|ing)?)\b/i;
  const CHECKED_ARABIC = /(مسافة|متر\b|تتبع|مراقب|مخالف|خصم|احتيال|جزاء)/;
  // The bot never asks for a secret in the chat: who somebody is comes from Phoenix, never from typing.
  const ASKS_FOR_A_SECRET = /\b(password|passcode|pin code|national id|id number|otp)\b/i;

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
    // The one place a secret is named is the line that says never to send one.
    for (const line of entry.en.split("\n").filter((candidate) => ASKS_FOR_A_SECRET.test(candidate))) {
      assert.ok(/\bnever\b/i.test(line), `🔴 HEADLINE C: ${key} must not ask for a secret — "${line}"`);
    }
  }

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
  assert.deepEqual(parseSupportUnderstanding({ confident: true, intent: "validation_nosign", reason: "none" }), { confident: true, intent: "validation_nosign", reason: null });
  assert.deepEqual(parseSupportUnderstanding({ confident: false, intent: "validation_again", reason: "short_name" }), { confident: false, intent: "validation_again", reason: "short_name" });
  for (const junk of [null, "validation_nosign", [], {}, { confident: true }, { confident: true, intent: "give_a_raise" }, { confident: "yes", intent: "other" }, { intent: "other" }]) {
    assert.equal(parseSupportUnderstanding(junk), null, `🔴 ${JSON.stringify(junk)} is no answer at all — never a best guess`);
  }

  const prompt = JSON.parse(supportUnderstandingPrompt(`  my   validation\n was refused ${"x".repeat(2000)}`, null)) as Record<string, string>;
  assert.deepEqual(Object.keys(prompt).sort(), ["message", "topic_so_far"], "🔴 the model is shown the message and the topic — never a name, an HR id or a Telegram number");
  assert.equal(prompt.topic_so_far, "none");
  assert.equal(prompt.message.length, SUPPORT_UNDERSTANDING_MAX_CHARS);
  assert.ok(prompt.message.startsWith("my validation was refused"));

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
  assert.ok(SUPPORT_UNDERSTANDING_MAX_OUTPUT_TOKENS >= 1000, "🔴 a reading has room to think AND to answer — 200 cut a real rep's answer off 3 times of 3");
  assert.equal(request.input, supportUnderstandingPrompt(words, null), "the request carries the prompt the privacy test above pins, nothing else");
  for (const intent of ["validation_google_place", "validation_not_showing", "validation_many"] as const) {
    assert.ok(SUPPORT_INTENTS.includes(intent), `${intent} is a label the model may hand back`);
    assert.ok(SUPPORT_UNDERSTANDING_INSTRUCTIONS.includes(`- ${intent}: `), `the model is told what ${intent} means`);
  }

  // Gap 2 — the Google Maps notice has its own guide, not the general location one.
  const google = coachStep(initialCoachState(), { kind: "said", understanding: { confident: true, intent: "validation_google_place", reason: null } });
  assert.deepEqual(google.replies.map((reply) => reply.key), ["guide_google_place"]);
  assert.deepEqual(google.replies[0]?.buttons?.map((button) => button.label), ["btn_solved", "btn_stuck", "btn_owner"]);

  // Gap 3 — "validated, still Not validated yet" has its own guide, and her "I pressed it" hands the chat to the
  // owner in one tap: only a look at the customer can say which of the three things the label means.
  const pending = coachStep(initialCoachState(), { kind: "said", understanding: { confident: true, intent: "validation_not_showing", reason: null } });
  assert.deepEqual(pending.replies.map((reply) => reply.key), ["guide_not_showing"]);
  assert.deepEqual(pending.replies[0]?.buttons?.map((button) => button.label), ["btn_still_pending", "btn_solved", "btn_owner"]);
  const pressed = coachStep(pending.state, { kind: "tap", tap: { answer: "still_pending", kind: "after" } });
  assert.deepEqual(pressed.effect, { reason: "validation_not_showing", type: "handover" }, "🔴 one tap and the chat is the owner's — never a second question");
  assert.deepEqual(pressed.replies.map((reply) => reply.key), ["handover_done"]);
  assert.equal(handoverLeavesCustomerWithOwner("validation_not_showing"), false, "she is not told the customer itself is now his to settle");
  assert.equal(supportHandoverLabel("validation_not_showing"), "Says the validation was done, but the customer still shows Not validated yet");

  // Both sit on the validation menu, right after the location.
  const menu = coachStep(initialCoachState(), { kind: "tap", tap: { item: "validation", kind: "menu" } });
  const labels = menu.replies[0]?.buttons?.map((button) => button.label) ?? [];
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
  assert.deepEqual(many.replies.map((reply) => reply.key), ["guide_many_waiting"], "🔴 a list of stuck customers gets its own guide, never the unsure menu");
  assert.deepEqual(many.replies[0]?.buttons?.map((button) => button.label), ["btn_reason_schedule_missing", "btn_val_again", "btn_owner"]);
  const timetable = coachStep(many.state, { kind: "tap", tap: { kind: "reason", reason: "schedule_missing" } });
  assert.deepEqual(timetable.replies.map((reply) => reply.key), ["reason_schedule_missing"], "the timetable button opens the timetable reason's own guide");
  assert.ok(timetable.replies[0]?.buttons?.some((button) => button.label === "btn_no_timetable"), "and from there a place with no timetable reaches the owner");
  const reasons = coachStep(many.state, { kind: "tap", tap: { item: "again", kind: "validation" } });
  assert.deepEqual(reasons.replies.map((reply) => reply.key), ["val_again_menu"], "the other button lists every reason a card can give");
  assert.deepEqual(coachStep(many.state, { kind: "tap", tap: { answer: "owner", kind: "after" } }).effect, { reason: "asked_for_owner", type: "handover" }, "🔴 she reaches the owner without being asked to type the list again");
}

function testReadingATelegramUpdate() {
  const from = { first_name: "Mona", id: 501, language_code: "ar-EG", username: "mona" };
  const privateChat = { id: 501, type: "private" };

  const text = parseSupportBotUpdate({ message: { chat: privateChat, from, message_id: 9, text: "  hello  " }, update_id: 70 });
  assert.deepEqual(text, { chatId: "501", firstName: "Mona", fromId: "501", isPrivate: true, kind: "text", languageHint: "ar", messageId: "9", text: "hello", updateId: 70, username: "mona" });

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
  testWording();
  testWhoMayBeConnectedAndWhoOpensTheDesk();
  testTheGetHelpDial();
  testWhatTheOwnerReads();
  testUnderstandingAndVoice();
  testTheGapsARepsOwnMessagesFound();
  testReadingATelegramUpdate();
}
