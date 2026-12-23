import assert from "node:assert/strict";

import type { SupportAssistantAnswer, SupportAssistantInput } from "../src/lib/support-bot/assistant.ts";
import type { SupportUnderstanding } from "../src/lib/support-bot/coach.ts";
import { SUPPORT_FIX_ANSWERED_LINE, supportHelpLine, handleSupportBotFailure, handleSupportBotUpdate, type SupportDeskAnswer, type SupportDeskPorts, type SupportFixProposal, type SupportOwnerNotice } from "../src/lib/support-bot/desk.ts";
import { SUPPORT_GUIDES, findSupportGuide, renderSupportGuide, supportGuideFingerprint, type SupportGuideApproval } from "../src/lib/support-bot/guides.ts";
import type { SupportPictureReading } from "../src/lib/support-bot/picture.ts";
import {
  SUPPORT_IDENTITY_CODE_MINUTES,
  SUPPORT_IDENTITY_CODE_TAP,
  encodeSupportTap,
  formatSupportTicket,
  supportHandoverLabel,
  type SupportBotLanguage,
  type SupportHelpContext,
} from "../src/lib/support-bot/rules.ts";
import type { SupportRequestsReading } from "../src/lib/support-bot/self-service.ts";
import type { SupportConversation, SupportConversationPatch, SupportIdentity, SupportMessageDraft, SupportPerson } from "../src/lib/support-bot/store.ts";
import type { SupportBotSendInput } from "../src/lib/support-bot/telegram-api.ts";
import type { SupportBotCommand, SupportBotUpdate } from "../src/lib/support-bot/telegram-update.ts";
import type { SupportOfferedPage } from "../src/lib/support-bot/understanding.ts";
import { renderSupportWording, renderSupportWordingBilingual, type SupportWordingKey } from "../src/lib/support-bot/wording.ts";
import { SUPPORT_TEST_EXPECTED, SUPPORT_TEST_QUESTIONS, runSupportQuestionTest, supportReplyRuleProblems, type SupportTestUnderstand } from "../scripts/support-bot-question-test.ts";

// ─────────────────────────────────────────────────────────────────────────────
// THE PHOENIX SUPPORT DESK, RUN WHOLE — no database, no Telegram, no model.
//
// Owner, 5 Dec 2026: "The support replies to confirm who is this person… keeps asking until he
// identifies the issue. If he can resolve it, let's resolve it. If he cannot, he loop it to me." and
// "if he told you that this doctor have no signboard, help him."
//
// What is pinned here is the ORDER, because the order is the safety:
//   1. a group is answered with one line and nobody in it is identified;
//   2. nobody's words are read, recorded or sent to a model before the desk knows who they are and
//      that their account is still active — and the desk never learns who from anything typed;
//   3. a chat that goes to the owner is SAVED as his before the person is told so, and he is told once;
//   4. details the bot asked for are his to read: no model sees them;
//   5. when the desk itself fails, the person is told "Omar has it" only when that is true.
//
// Phase 2 (owner, 6 Dec 2026), pinned here in the same way:
//   6. somebody who cannot open Phoenix is named ONLY by the six digits this desk emailed to their own
//      work address — and "a code is on its way" is said before any account is looked up, in the same
//      words whoever was named;
//   7. what the bot answers by itself is the person's OWN fact, read at that moment; an unreadable one is
//      said to be unreadable; nothing about pay is read at all;
//   8. a guide page is sent only while the owner's approval of that exact text stands;
//   9. what the owner (or his stand-in) types in his own chat is never read as an employee's question —
//      and nobody reaches that door before the desk knows who they are.
// ─────────────────────────────────────────────────────────────────────────────

const CHAT = "501";
const PHOENIX = "https://phoenix.example.test";
const CONNECT_URL = `${PHOENIX}/api/support-bot/connect`;
const AN_ANSWER_ID = "7c1d0000-0000-4000-8000-000000000001";
const A_TICKET_ID = "7c1d0000-0000-4000-8000-00000000000a";
const NO_OVERRIDES = new Map<string, string>();
const START = Date.parse("2026-12-05T10:00:00.000Z");
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

type Link = { context: SupportHelpContext | null; hrId: string; loginId: string | null };

type World = {
  /** The answers the owner saved and left switched on. */
  answers: SupportDeskAnswer[];
  answersCounted: string[];
  /** The guide pages the owner approved, by page key. */
  approvals: Map<string, SupportGuideApproval>;
  /** The emailed codes: who asked, whether this chat is past its limit, and the one live code per chat. */
  codes: { asked: Array<{ chatId: string; identifier: string }>; limited: boolean; live: Map<string, { code: string; hrId: string; loginId: string | null }> };
  connectUrl: string | null;
  /** What the owner's own console answers: true = "that was mine, and it is dealt with". */
  console: boolean;
  conversations: SupportConversation[];
  /** What the person's own Phoenix pages would show. `null` = could not be read. */
  facts: { managers: string[] | null; requests: SupportRequestsReading | null };
  failNotify: boolean;
  failUpdate: boolean;
  identities: Map<string, SupportIdentity>;
  links: Map<string, Link>;
  /** Everything the desk did through its ports, in order. */
  log: string[];
  messages: SupportMessageDraft[];
  night: boolean;
  notices: SupportOwnerNotice[];
  notificationHrIds: Map<string, string[]>;
  now: number;
  /** The pages the label step was offered, one list per message it read. */
  offered: SupportOfferedPage[][];
  patches: Array<{ id: string; patch: SupportConversationPatch }>;
  people: Map<string, SupportPerson>;
  /** The app's own address, or null when it is not known. */
  phoenix: string | null;
  /** What the bot reads in the next picture, or null when it cannot read it. */
  picture: SupportPictureReading | null;
  ports: SupportDeskPorts;
  sent: SupportBotSendInput[];
  throttled: boolean;
  transcript: string | null;
  understanding: SupportUnderstanding | null;
  understood: string[];
};

const MONA: SupportPerson = { firstName: "Mona", fullName: "Mona Adel", hrId: "E-1" };

function ticket(world: World, values: { chatId: string; hrId: string; language?: SupportBotLanguage }): SupportConversation {
  const number = world.conversations.length + 1;
  const at = new Date(world.now).toISOString();
  return {
    answeredAt: null,
    chatId: values.chatId,
    closedAt: null,
    coach: { customerId: null, customerName: null, fix: null, heard: false, lastGuide: null, lastPage: null, listType: null, pendingReason: null, reason: null, service: null, stage: "chatting", step: null, topic: null, unclearCount: 0 },
    createdAt: at,
    draft: null,
    followUpAckAt: null,
    handlingAt: null,
    handlingBy: null,
    handedOverAt: null,
    handoverReason: null,
    hrId: values.hrId,
    id: `ticket-${number}`,
    language: values.language ?? "en",
    lastMessageAt: at,
    lastMessagePreview: null,
    lastSaid: null,
    ownerNoticeAt: null,
    personName: null,
    solved: null,
    status: "open",
    summary: null,
    ticketNumber: 1000 + number,
    topic: null,
    unreadForOwner: 0,
  };
}

/** A desk with one known person (Mona, on chat 501) unless `known` is false. */
function makeWorld(options: { known?: boolean } = {}): World {
  const world = {
    answers: [],
    answersCounted: [],
    approvals: new Map(),
    codes: { asked: [], limited: false, live: new Map() },
    connectUrl: CONNECT_URL,
    console: false,
    conversations: [],
    facts: { managers: null, requests: null },
    failNotify: false,
    failUpdate: false,
    identities: new Map(),
    links: new Map(),
    log: [],
    messages: [],
    night: false,
    notices: [],
    notificationHrIds: new Map(),
    now: START,
    offered: [],
    patches: [],
    people: new Map([["E-1", MONA]]),
    phoenix: PHOENIX,
    picture: null,
    sent: [],
    throttled: false,
    transcript: null,
    understanding: null,
    understood: [],
  } as unknown as World;
  if (options.known !== false) world.identities.set(CHAT, { chatId: CHAT, hrId: "E-1", language: null, linkedVia: "help_link", loginId: "mona" });

  const stored = (id: string) => world.conversations.find((candidate) => candidate.id === id);
  world.ports = {
    async answerTap() {
      world.log.push("answerTap");
    },
    async claimThrottle() {
      world.log.push("throttle");
      return !world.throttled;
    },
    connectUrl: () => world.connectUrl,
    async consumeHelpLink(token) {
      world.log.push("link?");
      const link = world.links.get(token) ?? null;
      world.links.delete(token);
      return link;
    },
    async countAnswerSent(answer) {
      world.log.push("countAnswer");
      world.answersCounted.push(answer.id);
    },
    async createConversation(draft) {
      const created = { ...ticket(world, { chatId: draft.chatId, hrId: draft.hrId, language: draft.language }), coach: draft.coach, personName: draft.personName, topic: draft.topic };
      world.conversations.push(created);
      world.log.push(`open:${created.id}`);
      return structuredClone(created);
    },
    async findHandedOver(chatId) {
      const waiting = world.conversations.filter((candidate) => candidate.chatId === chatId && candidate.status === "handed_over").sort((left, right) => right.lastMessageAt.localeCompare(left.lastMessageAt))[0];
      return waiting ? structuredClone(waiting) : null;
    },
    async findIdentity(chatId) {
      world.log.push("identity?");
      return world.identities.get(chatId) ?? null;
    },
    async findNotificationHrIds(chatId) {
      world.log.push("notification?");
      return world.notificationHrIds.get(chatId) ?? [];
    },
    async findOpen(chatId) {
      const open = world.conversations.find((candidate) => candidate.chatId === chatId && candidate.status === "open");
      return open ? structuredClone(open) : null;
    },
    async guideApprovals() {
      return world.approvals;
    },
    identityCodes: {
      async mayAsk() {
        world.log.push("code:mayAsk");
        return !world.codes.limited;
      },
      async request(chatId, identifier) {
        world.log.push("code:request");
        world.codes.asked.push({ chatId, identifier });
      },
      async verify(chatId, code) {
        world.log.push("code:verify");
        const live = world.codes.live.get(chatId);
        if (!live || live.code !== code) return null;
        world.codes.live.delete(chatId);
        return { hrId: live.hrId, loginId: live.loginId };
      },
    },
    async isNight() {
      return world.night;
    },
    async listOfChat(chatId, limit) {
      return world.conversations.filter((candidate) => candidate.chatId === chatId).slice(-limit).reverse().map((candidate) => structuredClone(candidate));
    },
    async loadPerson(hrId) {
      world.log.push("person?");
      return world.people.get(hrId.toUpperCase()) ?? null;
    },
    async loadWording() {
      world.log.push("wording");
      return NO_OVERRIDES;
    },
    async notifyOwner(notice) {
      if (world.failNotify) throw new Error("the owner could not be told");
      world.log.push(`notify:${notice.kind}`);
      world.notices.push(notice);
    },
    now: () => new Date(world.now),
    async ownerConsole() {
      world.log.push("console?");
      return world.console;
    },
    phoenixUrl: (path) => (world.phoenix ? `${world.phoenix}${path}` : null),
    async readPicture() {
      world.log.push("readPicture");
      return world.picture;
    },
    async recordMessage(draft) {
      world.log.push(`record:${draft.author}:${draft.wordingKey ?? draft.kind}`);
      world.messages.push(draft);
    },
    async saveIdentity(identity) {
      world.log.push(`saveIdentity:${identity.linkedVia}`);
      world.identities.set(identity.chatId, identity);
    },
    async savedAnswers() {
      return world.answers;
    },
    selfService: {
      async productManagers(hrId) {
        world.log.push(`read:product:${hrId}`);
        return world.facts.managers;
      },
      async requests(hrId) {
        world.log.push(`read:requests:${hrId}`);
        return world.facts.requests;
      },
    },
    async send(input) {
      world.log.push("send");
      world.sent.push(input);
      return { messageId: String(world.sent.length), ok: true };
    },
    async touchIdentity() {},
    async transcribe() {
      world.log.push("transcribe");
      return world.transcript;
    },
    async typing() {},
    async understand(message, _topic, pages) {
      world.log.push("understand");
      world.understood.push(message);
      world.offered.push([...pages]);
      return world.understanding;
    },
    async updateConversation(current, patch) {
      if (world.failUpdate) throw new Error("the ticket could not be saved");
      world.log.push(`update:${patch.status ?? "same"}`);
      world.patches.push({ id: current.id, patch });
      const row = stored(current.id);
      if (!row) throw new Error(`no such ticket ${current.id}`);
      const { closedBy: _closedBy, ...columns } = patch;
      Object.assign(row, columns);
    },
  };
  return world;
}

let nextUpdateId = 1;
function base(chatId = CHAT, privateChat = true) {
  nextUpdateId += 1;
  return { chatId, firstName: "Mona", fromId: privateChat ? chatId : "777", isPrivate: privateChat, languageHint: null, messageId: "1", replyToMessageId: null, updateId: nextUpdateId, username: null };
}
const said = (text: string, chatId?: string): SupportBotUpdate => ({ ...base(chatId), kind: "text", text });
const tapped = (data: string, chatId?: string): SupportBotUpdate => ({ ...base(chatId), callbackQueryId: "cb-1", data, kind: "tap" });
const commanded = (command: SupportBotCommand, argument: string | null = null, chatId?: string): SupportBotUpdate => ({ ...base(chatId), argument, command, kind: "command" });
const voiced = (): SupportBotUpdate => ({ ...base(), durationSeconds: 4, fileId: "voice-file", kind: "voice", mimeType: "audio/ogg" });
const pictured = (caption: string | null = null, chatId?: string): SupportBotUpdate => ({ ...base(chatId), caption, fileId: "picture-file", kind: "photo" });

const english = (key: SupportWordingKey, tokens: Record<string, string> = {}) => renderSupportWording(key, "en", NO_OVERRIDES, tokens);
const bilingual = (key: SupportWordingKey) => renderSupportWordingBilingual(key, NO_OVERRIDES);
const botKeys = (world: World) => world.messages.filter((message) => message.author === "bot").map((message) => message.wordingKey);
const personWords = (world: World, conversationId: string) => world.messages.filter((message) => message.author === "person" && message.conversationId === conversationId).map((message) => message.body);
const lastSent = (world: World) => world.sent[world.sent.length - 1]!;

/** Nothing of the person's was kept, read or shown to a model. */
function assertNothingRead(world: World, why: string) {
  assert.equal(world.messages.length, 0, `${why}: nothing is written on any thread`);
  assert.equal(world.conversations.length, 0, `${why}: no ticket is opened`);
  assert.equal(world.understood.length, 0, `${why}: no model is asked`);
  assert.equal(world.notices.length, 0, `${why}: the owner is not alerted`);
}

async function testGroupsAndThrottle() {
  const group = makeWorld();
  assert.equal(await handleSupportBotUpdate({ ...base(CHAT, false), kind: "text", text: "my validation was refused" }, group.ports), "not_private");
  assert.equal(group.sent.length, 1, "a group that spoke to the bot hears one line");
  assert.equal(group.sent[0]!.text, bilingual("not_private"));
  assert.ok(!group.log.includes("identity?"), "🔴 HEADLINE 1: nobody is identified in a group — its chat number is the group's, not a person's");
  assertNothingRead(group, "a group");

  const photo = makeWorld();
  assert.equal(await handleSupportBotUpdate({ ...base(CHAT, false), caption: null, fileId: "f", kind: "photo" }, photo.ports), "not_private");
  assert.equal(photo.sent.length, 0, "a photo dropped in a group is not answered at all");

  const flood = makeWorld();
  flood.throttled = true;
  assert.equal(await handleSupportBotUpdate(tapped("m:validation"), flood.ports), "throttled");
  assert.deepEqual(flood.log, ["answerTap", "throttle"], "a pressed button stops spinning, and a flooding chat gets nothing else — not even a read of who it is");
}

async function testWhoIsWriting() {
  // Nobody the desk knows, and no notification connection on this Telegram.
  const stranger = makeWorld({ known: false });
  assert.equal(await handleSupportBotUpdate(said("My HR id is E-1 and my password is 1234, fix my validation"), stranger.ports), "unidentified");
  assertNothingRead(stranger, "🔴 HEADLINE 2: a stranger's message");
  assert.ok(!stranger.log.includes("person?"), "typing an HR id identifies nobody: no account is looked up");
  assert.equal(stranger.identities.size, 0, "and nothing ties this Telegram to anyone");
  assert.equal(stranger.sent.length, 1);
  assert.equal(stranger.sent[0]!.text, bilingual("welcome_unknown"), "a stranger is asked, in both languages, to confirm in Phoenix");
  assert.deepEqual(
    stranger.sent[0]!.buttons?.map((row) => row.map((button) => (button.kind === "link" ? button.url : button.data))),
    [[CONNECT_URL], [SUPPORT_IDENTITY_CODE_TAP]],
    "with the button that opens the signed-in Phoenix address, and under it the way in for somebody who cannot open Phoenix",
  );
  assert.ok(!stranger.log.some((entry) => entry.startsWith("code:")), "a sentence is not a claim: no code is asked for and none is checked");

  const noAddress = makeWorld({ known: false });
  noAddress.connectUrl = null;
  await handleSupportBotUpdate(said("hello"), noAddress.ports);
  assert.deepEqual(
    noAddress.sent[0]!.buttons?.map((row) => row.map((button) => (button.kind === "link" ? button.url : button.data))),
    [[SUPPORT_IDENTITY_CODE_TAP]],
    "with no app address there is no link — never a dead one — and the emailed code is still offered",
  );

  // The same Telegram connected to notifications by TWO people: nobody is recognised.
  const shared = makeWorld({ known: false });
  shared.notificationHrIds.set(CHAT, ["E-1", "E-2"]);
  assert.equal(await handleSupportBotUpdate(said("hello"), shared.ports), "shared_identity");
  assertNothingRead(shared, "a Telegram two people share");
  assert.equal(shared.identities.size, 0, "🔴 a shared Telegram is never tied to one of its two people");
  assert.equal(shared.sent[0]!.text, bilingual("identity_shared"));

  // Connected to notifications by exactly one person: recognised, and remembered as such.
  const notified = makeWorld({ known: false });
  notified.notificationHrIds.set(CHAT, ["E-1"]);
  assert.equal(await handleSupportBotUpdate(commanded("start"), notified.ports), "answered");
  assert.deepEqual(notified.identities.get(CHAT), { chatId: CHAT, hrId: "E-1", language: null, linkedVia: "notification_connection", loginId: null });
  assert.equal(lastSent(notified).text, english("welcome", { firstName: "Mona" }), "and greeted by first name");

  // A link that is unknown, used or expired, from a Telegram the desk does not know.
  const badLink = makeWorld({ known: false });
  badLink.notificationHrIds.set(CHAT, ["E-1"]);
  assert.equal(await handleSupportBotUpdate(commanded("start", "an-expired-or-used-link"), badLink.ports), "link_invalid");
  assert.equal(badLink.identities.size, 0, "🔴 a dead link connects nobody — not even through the notification connection");
  assert.equal(badLink.sent[0]!.text, bilingual("link_invalid"));
  assertNothingRead(badLink, "a dead link");

  // A good link from Get help: it says who, and which customer and notice the person's own screen showed.
  const helped = makeWorld({ known: false });
  helped.links.set("good-link", { context: { customerId: null, customerName: "Dr Hany Fawzy", listType: "PM", reason: "no_signboard", step: null, topic: "validation" }, hrId: "E-1", loginId: "mona" });
  assert.equal(await handleSupportBotUpdate(commanded("start", "good-link"), helped.ports), "answered");
  assert.deepEqual(helped.identities.get(CHAT), { chatId: CHAT, hrId: "E-1", language: null, linkedVia: "help_link", loginId: "mona" });
  assert.equal(helped.conversations.length, 1, "Get help on a customer is a ticket of its own");
  assert.equal(helped.conversations[0]!.coach.customerName, "Dr Hany Fawzy");
  assert.equal(helped.conversations[0]!.topic, "validation");
  assert.deepEqual(botKeys(helped), ["hello_customer", "reason_no_signboard"], "it opens on that customer and on the very notice the screen showed");
  assert.ok(helped.sent[0]!.text.includes("Dr Hany Fawzy"));
  assert.equal(helped.links.size, 0, "and the link is used up");

  // A link is the strongest proof there is: it replaces whoever this Telegram was tied to before.
  const relinked = makeWorld();
  relinked.people.set("E-2", { firstName: "Karim", fullName: "Karim Samir", hrId: "E-2" });
  relinked.links.set("karims-link", { context: null, hrId: "E-2", loginId: "karim" });
  assert.equal(await handleSupportBotUpdate(commanded("start", "karims-link"), relinked.ports), "answered");
  assert.equal(relinked.identities.get(CHAT)?.hrId, "E-2");
  assert.equal(lastSent(relinked).text, english("connected", { firstName: "Karim" }), "the new person is told they are connected");

  // Somebody who left: asked on every message, not once at connection.
  const left = makeWorld();
  left.people.clear();
  assert.equal(await handleSupportBotUpdate(said("my validation was refused"), left.ports), "inactive");
  assertNothingRead(left, "🔴 a person whose account is no longer active");
  assert.equal(left.sent[0]!.text, bilingual("account_inactive"));
  const twoWaysIn = (world: World) => lastSent(world).buttons?.map((row) => row.map((button) => (button.kind === "link" ? button.url : button.data)));
  assert.deepEqual(twoWaysIn(left), [[CONNECT_URL], [SUPPORT_IDENTITY_CODE_TAP]], "🔴 and the two ways to say who they are now sit under it: the Telegram may be in other hands");

  // That Telegram is now somebody else's (a company line passed on, a re-hire under a new HR ID). Until
  // 23 Dec 2026 every message got the inactive text and nothing they typed was ever read as proof.
  const passedOn = makeWorld();
  passedOn.people.delete("E-1");
  passedOn.people.set("E-2", { firstName: "Karim", fullName: "Karim Samir", hrId: "E-2" });
  assert.equal(await handleSupportBotUpdate(tapped(SUPPORT_IDENTITY_CODE_TAP), passedOn.ports), "unidentified", "🔴 the button under the inactive answer is answered");
  assert.equal(lastSent(passedOn).text, bilingual("identity_ask"));
  assert.equal(await handleSupportBotUpdate(said("E-2"), passedOn.ports), "unidentified");
  assert.deepEqual(passedOn.codes.asked, [{ chatId: CHAT, identifier: "E-2" }], "a typed HR ID is read as the request for a code");
  passedOn.codes.live.set(CHAT, { code: "123456", hrId: "E-2", loginId: "karim" });
  assert.equal(await handleSupportBotUpdate(said("123456"), passedOn.ports), "answered");
  assert.equal(passedOn.identities.get(CHAT)?.hrId, "E-2", "🔴 the emailed code ties the Telegram to its new holder");
  assert.equal(lastSent(passedOn).text, english("connected", { firstName: "Karim" }));

  // A newer notification link on that Telegram is looked at, and the leaver's own link never brings them back.
  const relinkedElsewhere = makeWorld();
  relinkedElsewhere.people.delete("E-1");
  relinkedElsewhere.people.set("E-2", { firstName: "Karim", fullName: "Karim Samir", hrId: "E-2" });
  relinkedElsewhere.notificationHrIds.set(CHAT, ["E-1", "E-2"]);
  assert.equal(await handleSupportBotUpdate(commanded("start"), relinkedElsewhere.ports), "answered");
  assert.equal(relinkedElsewhere.identities.get(CHAT)?.hrId, "E-2", "the one served person this Telegram is linked to is recognised");
  const stillLinked = makeWorld();
  stillLinked.people.clear();
  stillLinked.notificationHrIds.set(CHAT, ["E-1"]);
  assert.equal(await handleSupportBotUpdate(said("hello"), stillLinked.ports), "inactive", "a leaver's own notification link is never offered back to them");

  // A tie that came from the notification connection ends with that connection. Until 23 Dec 2026 it
  // was trusted for ever: whoever held the phone next was greeted, and read for, as its first owner.
  const disconnected = makeWorld({ known: false });
  disconnected.identities.set(CHAT, { chatId: CHAT, hrId: "E-1", language: null, linkedVia: "notification_connection", loginId: null });
  assert.equal(await handleSupportBotUpdate(said("show my list"), disconnected.ports), "unidentified", "🔴 after Telegram is disconnected in Phoenix the chat is nobody again");
  assert.equal(lastSent(disconnected).text, bilingual("welcome_unknown"));
  assertNothingRead(disconnected, "🔴 a Telegram whose notification link is gone");
  assert.ok(!disconnected.log.includes("person?"), "no account is loaded for the person it used to be");
  const moved = makeWorld({ known: false });
  moved.people.set("E-2", { firstName: "Karim", fullName: "Karim Samir", hrId: "E-2" });
  moved.identities.set(CHAT, { chatId: CHAT, hrId: "E-1", language: null, linkedVia: "notification_connection", loginId: null });
  moved.notificationHrIds.set(CHAT, ["E-2"]);
  assert.equal(await handleSupportBotUpdate(commanded("start"), moved.ports), "answered");
  assert.equal(moved.identities.get(CHAT)?.hrId, "E-2", "a link that moved to another account names that account, never the old one");
  const stillConnected = makeWorld({ known: false });
  stillConnected.identities.set(CHAT, { chatId: CHAT, hrId: "E-1", language: null, linkedVia: "notification_connection", loginId: null });
  stillConnected.notificationHrIds.set(CHAT, ["e-1"]);
  assert.equal(await handleSupportBotUpdate(commanded("start"), stillConnected.ports), "answered", "while the link stands the person is served as before, however the HR ID is typed");
  assert.equal(stillConnected.log.filter((entry) => entry === "notification?").length, 1, "and the links are read once a message");
  // A tie proved by a help link or the emailed code does not rest on the notification link at all.
  const byLink = makeWorld();
  assert.equal(await handleSupportBotUpdate(commanded("start"), byLink.ports), "answered");
  assert.ok(!byLink.log.includes("notification?"), "so no notification link is asked for it");
}

// Phase 2: "an emailed six-digit code to the person's own work address for someone who cannot open Phoenix".
async function testTheEmailedCode() {
  const codeSent = renderSupportWordingBilingual("identity_code_sent", NO_OVERRIDES, { minutes: String(SUPPORT_IDENTITY_CODE_MINUTES) });

  // The button under "I need to confirm who you are": the bot says what to send, and reads nothing yet.
  const world = makeWorld({ known: false });
  assert.equal(await handleSupportBotUpdate(tapped(SUPPORT_IDENTITY_CODE_TAP), world.ports), "unidentified");
  assert.equal(lastSent(world).text, bilingual("identity_ask"));
  assert.ok(!world.log.some((entry) => entry.startsWith("code:")), "pressing the button asks for no code");
  assertNothingRead(world, "asking how to get in");

  // An HR ID, typed without its dash.
  world.log.length = 0;
  assert.equal(await handleSupportBotUpdate(said("e1"), world.ports), "unidentified");
  assert.deepEqual(world.codes.asked, [{ chatId: CHAT, identifier: "E-1" }]);
  assert.equal(lastSent(world).text, codeSent);
  assert.ok(
    world.log.indexOf("send") >= 0 && world.log.indexOf("send") < world.log.indexOf("code:request"),
    `🔴 HEADLINE 6: “a code is on its way” is sent BEFORE the account is looked up, so the wait says nothing (${world.log.join(" → ")})`,
  );
  assert.ok(!world.log.includes("person?"), "🔴 HEADLINE 6: a typed HR ID still names nobody to the desk — no account is loaded for it");
  assert.equal(world.identities.size, 0, "and it ties this Telegram to nobody");
  assertNothingRead(world, "an HR ID from somebody the desk cannot name");

  // An address that belongs to nobody is answered in exactly the same words.
  const nobody = makeWorld({ known: false });
  assert.equal(await handleSupportBotUpdate(said("no.such.person@example.test"), nobody.ports), "unidentified");
  assert.equal(lastSent(nobody).text, codeSent, "🔴 HEADLINE 6: the reply never says whether an HR ID or an address belongs to anybody");
  assert.deepEqual(nobody.codes.asked, [{ chatId: CHAT, identifier: "no.such.person@example.test" }]);

  // A wrong code names nobody, and the two ways in are offered again.
  world.codes.live.set(CHAT, { code: "123456", hrId: "E-1", loginId: "mona" });
  assert.equal(await handleSupportBotUpdate(said("654321"), world.ports), "unidentified");
  assert.equal(lastSent(world).text, bilingual("identity_code_wrong"));
  assert.deepEqual(lastSent(world).buttons?.map((row) => row.map((button) => (button.kind === "link" ? button.url : button.data))), [[CONNECT_URL], [SUPPORT_IDENTITY_CODE_TAP]]);
  assert.equal(world.identities.size, 0, "🔴 a wrong code ties this Telegram to nobody");

  // The right code, typed on a phone set to Arabic digits.
  world.log.length = 0;
  assert.equal(await handleSupportBotUpdate(said("١٢٣ ٤٥٦"), world.ports), "answered");
  assert.deepEqual(world.identities.get(CHAT), { chatId: CHAT, hrId: "E-1", language: null, linkedVia: "email_code", loginId: "mona" }, "🔴 HEADLINE 6: the emailed code is what names the person, and the tie says so");
  assert.equal(lastSent(world).text, renderSupportWording("connected", "ar", NO_OVERRIDES, { firstName: "Mona" }), "they are greeted by name, in the language their phone types");
  assert.deepEqual(lastSent(world).buttons?.map((row) => row.map((button) => (button.kind === "tap" ? button.data : "link"))), [["m:validation"], ["m:other"], ["m:owner"]], "and shown what the bot can do");
  assert.equal(world.conversations.length + world.messages.length + world.understood.length, 0, "the six digits were the proof, not a question: no ticket, nothing recorded, no model");
  assert.ok(!world.log.includes("console?"), "🔴 the code that proved who somebody is, is never taken as an owner's reply");
  assert.ok(world.log.indexOf("saveIdentity:email_code") < world.log.indexOf("person?"), "and the account is still checked afterwards, like every message");

  // Past the limit, no code is asked for at all.
  const limited = makeWorld({ known: false });
  limited.codes.limited = true;
  assert.equal(await handleSupportBotUpdate(said("E-1"), limited.ports), "unidentified");
  assert.equal(lastSent(limited).text, bilingual("identity_code_limited"));
  assert.deepEqual(limited.codes.asked, [], "🔴 one Telegram cannot make the desk email code after code");

  // A right code for an account that is no longer served: still nobody.
  const left = makeWorld({ known: false });
  left.people.clear();
  left.codes.live.set(CHAT, { code: "123456", hrId: "E-1", loginId: "mona" });
  assert.equal(await handleSupportBotUpdate(said("123456"), left.ports), "inactive");
  assert.equal(lastSent(left).text, bilingual("account_inactive"));
  assertNothingRead(left, "🔴 a code for an account that is switched off");

  // Never in a group, and never from a picture or a voice note.
  const group = makeWorld({ known: false });
  assert.equal(await handleSupportBotUpdate({ ...base(CHAT, false), kind: "text", text: "E-1" }, group.ports), "not_private");
  assert.equal(await handleSupportBotUpdate({ ...base(CHAT, false), callbackQueryId: "cb-2", data: SUPPORT_IDENTITY_CODE_TAP, kind: "tap" }, group.ports), "not_private");
  assert.ok(!group.log.some((entry) => entry.startsWith("code:")), "🔴 no code is asked for or checked in a group");
  const caption = makeWorld({ known: false });
  caption.codes.live.set(CHAT, { code: "123456", hrId: "E-1", loginId: "mona" });
  assert.equal(await handleSupportBotUpdate(pictured("123456"), caption.ports), "unidentified");
  assert.ok(!caption.log.some((entry) => entry.startsWith("code:")), "a caption is not where a code is typed");

  // Somebody the desk already knows who types six digits is asking a question, not proving anything.
  const known = makeWorld();
  known.codes.live.set(CHAT, { code: "123456", hrId: "E-2", loginId: "karim" });
  await handleSupportBotUpdate(said("123456"), known.ports);
  assert.ok(!known.log.some((entry) => entry.startsWith("code:")), "a known person's digits are never checked as a code");
  assert.equal(known.identities.get(CHAT)?.hrId, "E-1", "🔴 and can never re-tie their Telegram to somebody else");
}

// Phase 2: where the leave balance is, where a request stands, signing in, the payslip page, Report It, the
// Product Manager. 🔒 Owner, 8 Dec 2026: "the support never answer personal questions — it leads the person to
// where to get this data from the system — but never answer critical danger questions".
async function testWhatTheBotAnswersByItself() {
  const nothingRead = (world: World): boolean => !world.log.some((entry) => entry.startsWith("read:"));
  const world = makeWorld();
  world.understanding = { confident: true, intent: "leave_balance", reason: null };
  assert.equal(await handleSupportBotUpdate(said("How many leave days do I have?"), world.ports), "answered");
  assert.ok(nothingRead(world), "🔴 a leave-balance question reads nothing about the person");
  assert.equal(lastSent(world).text, english("leave_link", { link: `${PHOENIX}/employee-portals/vacation-report` }), "🔴 it is answered with the page that shows the balance");
  assert.ok(!/[0-9٠-٩]/.test(lastSent(world).text), "🔴 and no number of days is ever sent in the chat");
  assert.deepEqual(lastSent(world).buttons?.map((row) => row.map((button) => (button.kind === "tap" ? button.data : "link"))), [["a:solved"], ["a:stuck"], ["a:owner"]]);
  assert.equal(world.notices.length, 0, "what the bot answered by itself never reaches the owner");
  assert.equal(world.conversations[0]!.coach.service, "leave");

  // The same question from the menu: the same link.
  assert.equal(await handleSupportBotUpdate(tapped("h:leave"), world.ports), "answered");
  assert.equal(botKeys(world).at(-1), "leave_link");

  // "Still not working" after an answer of the bot's own: one question, read like any other message. It reads
  // as the same leave question, so the answer that did not work is not sent again: the owner.
  assert.equal(await handleSupportBotUpdate(tapped("a:stuck"), world.ports), "answered");
  const readBefore = world.understood.length;
  const linksSent = (): number => botKeys(world).filter((key) => key === "leave_link").length;
  const linksSentBefore = linksSent();
  assert.equal(await handleSupportBotUpdate(said("My report shows a different number"), world.ports), "handed_over");
  assert.deepEqual(world.understood.slice(readBefore), ["My report shows a different number"], "🔴 the person's own words after Still not working are read, so a different question can still be answered");
  assert.equal(world.conversations[0]!.handoverReason, "still_stuck");
  assert.equal(linksSent(), linksSentBefore, "🔴 the link was not sent a second time: the answer that did not work is never repeated");

  // After "Something else", a question the bot can answer is answered by the bot — never handed over unread
  // (owner, 6 Dec 2026: "when I was testing every question, it was looping it to Omar Gawish").
  const elseWorld = makeWorld();
  assert.equal(await handleSupportBotUpdate(tapped("m:other"), elseWorld.ports), "answered");
  assert.equal(await handleSupportBotUpdate(tapped("h:else"), elseWorld.ports), "answered");
  assert.equal(botKeys(elseWorld).at(-1), "other_ask");
  elseWorld.understanding = { confident: true, intent: "leave_balance", reason: null };
  assert.equal(await handleSupportBotUpdate(said("كام يوم إجازة باقي ليا"), elseWorld.ports), "answered", "🔴 after Something else, a question the bot can answer is not handed over");
  assert.deepEqual(elseWorld.understood, ["كام يوم إجازة باقي ليا"], "🔴 what is written after Something else is read");
  assert.equal(botKeys(elseWorld).at(-1), "leave_link", "🔴 and answered by the bot");
  assert.equal(elseWorld.notices.length, 0, "🔴 the owner is not reached for a question the bot answers");
  assert.equal(elseWorld.conversations[0]!.status, "open");

  // Where the payslip is: the address of the person's own page. Nothing about anybody's pay is read.
  const pay = makeWorld();
  pay.understanding = { confident: true, intent: "payslip", reason: null };
  assert.equal(await handleSupportBotUpdate(said("Where is my payslip?"), pay.ports), "answered");
  assert.equal(lastSent(pay).text, english("payslip_link", { link: `${PHOENIX}/employee-portals/payslips` }));
  assert.ok(nothingRead(pay), "🔴 HEADLINE 7: a payslip question reads nothing at all — there is no figure the bot could send");
  assert.equal(pay.notices.length, 0);

  // 🔒 A private matter — an amount of pay, a deduction, a penalty, resigning, being dismissed — is never
  // answered, not even with a page: it is the owner's at once, and the reply names none of it.
  for (const [words, page] of [
    ["What is my net salary this month?", null],
    ["Why was money deducted from my salary?", { key: SUPPORT_GUIDES[0]!.key, kind: "guide" }],
    ["عايز أقدم استقالتي", null],
  ] as const) {
    const matter = makeWorld();
    matter.approvals.set(SUPPORT_GUIDES[0]!.key, { bodyAr: null, bodyEn: null, fingerprint: supportGuideFingerprint(SUPPORT_GUIDES[0]!) });
    matter.understanding = { confident: true, intent: "private_matter", page, reason: null };
    assert.equal(await handleSupportBotUpdate(said(words), matter.ports), "handed_over", `🔴 "${words}" is handed to the owner, never answered`);
    const ticket = matter.conversations[0]!;
    assert.equal(ticket.handoverReason, "private_matter");
    assert.equal(matter.notices.length, 1, "🔴 the owner is told once");
    assert.ok(ticket.summary?.includes(words), "his ticket carries the person's own words");
    assert.ok(nothingRead(matter), "🔴 nothing about the person is read for it");
    assert.deepEqual(botKeys(matter).filter((key) => typeof key === "string" && (key.startsWith("guide_") || key.endsWith("_link"))), [], "🔴 no page and no link is sent, even when the label step named one");
    assert.ok(matter.sent.every((out) => !/salary|payslip|deduct|penalt|resign|dismiss|راتب|خصم|جزاء|استقال/i.test(out.text)), "🔴 what the person is told names none of those things");
    assert.ok(matter.log.indexOf("update:handed_over") < matter.log.lastIndexOf("send"), "saved as the owner's before the person is told");
  }

  // Signing in: the reset page and its steps. The account is not read, so no lock time and no state is said.
  const signIn = makeWorld();
  assert.equal(await handleSupportBotUpdate(tapped("h:signin"), signIn.ports), "answered");
  assert.ok(nothingRead(signIn), "🔴 a sign-in problem reads nothing about the person's account");
  assert.equal(lastSent(signIn).text, english("signin_help", { link: `${PHOENIX}/password-reset` }));
  assert.equal(signIn.notices.length, 0, "and is no ticket for the owner");
  assert.equal(await handleSupportBotUpdate(tapped("a:stuck"), signIn.ports), "answered");
  assert.equal(await handleSupportBotUpdate(said("No code arrives at my email"), signIn.ports), "handed_over");
  assert.equal(signIn.conversations[0]!.handoverReason, "cannot_sign_in", "only when the steps did not work does it reach him, saying what did not work");

  // Where a request stands: the page that lists them. They are read for ONE thing — a request stuck on someone
  // who has left (below) — and not one of them is said in the chat, readable or not.
  const requests = makeWorld();
  requests.facts.requests = { requests: [{ status: "Pending Manager", submittedOn: "2026-12-01", title: "Annual Vacation · 3 days" }], stuck: null };
  assert.equal(await handleSupportBotUpdate(tapped("h:requests"), requests.ports), "answered");
  assert.ok(requests.log.includes("read:requests:E-1"));
  assert.equal(lastSent(requests).text, english("requests_link", { link: `${PHOENIX}/employee-portals/approvals-hub` }));
  assert.ok(requests.sent.every((out) => !/Annual Vacation|Pending Manager/.test(out.text)), "🔴 no request's name or state is sent in the chat");
  requests.facts.requests = null;
  await handleSupportBotUpdate(tapped("h:requests"), requests.ports);
  assert.equal(botKeys(requests).at(-1), "requests_link", "requests that could not be read get the same page — never “you have none”");

  // A request waiting on someone who has left: the owner's, with the fact on his ticket — and only there.
  const stuck = makeWorld();
  stuck.facts.requests = { requests: [{ status: "Pending Manager", submittedOn: null, title: "Annual Vacation · 3 days" }], stuck: { title: "Annual Vacation · 3 days", waitingOn: "Test Manager One" } };
  stuck.log.length = 0;
  assert.equal(await handleSupportBotUpdate(tapped("h:requests"), stuck.ports), "handed_over");
  const saved = stuck.conversations[0]!;
  assert.equal(saved.handoverReason, "request_stuck_on_leaver");
  assert.ok(saved.summary?.includes("Annual Vacation · 3 days — waiting on Test Manager One"), "the owner's ticket says which request, and on whom it waits");
  assert.equal(stuck.notices.length, 1);
  assert.equal(lastSent(stuck).text, english("requests_stuck_handed", { ticket: formatSupportTicket(saved.ticketNumber) }));
  for (const out of stuck.sent) assert.ok(!out.text.includes("Test Manager One"), "🔴 the employee is never sent the name of the person it waits on");
  assert.ok(stuck.log.indexOf("update:handed_over") < stuck.log.indexOf("send"), "🔴 HEADLINE 3 holds: saved as the owner's before the person is told");

  // A product or medical question: the Product Manager by name. Nothing is forwarded.
  const product = makeWorld();
  product.facts.managers = ["Test Manager One"];
  product.understanding = { confident: true, intent: "product_question", reason: null };
  assert.equal(await handleSupportBotUpdate(said("What is the dose for a child?"), product.ports), "answered");
  assert.equal(lastSent(product).text, english("redirect_product_manager", { managers: "• Test Manager One" }));
  assert.equal(product.notices.length, 0, "🔴 a product question is never a ticket");
  product.facts.managers = null;
  await handleSupportBotUpdate(tapped("h:product"), product.ports);
  assert.equal(botKeys(product).at(-1), "redirect_product_manager_unnamed");

  // A patient's reaction: Report It. Never discussed, never handed over.
  const reaction = makeWorld();
  reaction.understanding = { confident: true, intent: "adverse_reaction", reason: null };
  assert.equal(await handleSupportBotUpdate(said("A patient got a rash after the syrup"), reaction.ports), "answered");
  assert.equal(lastSent(reaction).text, english("redirect_report_it", { link: `${PHOENIX}/employee-portals/report-it` }));
  assert.deepEqual(lastSent(reaction).buttons?.map((row) => row.map((button) => (button.kind === "tap" ? button.data : "link"))), [["a:solved"], ["a:owner"]]);
  assert.equal(reaction.notices.length, 0, "🔴 a patient's reaction is never handed over as a chat");

  // With no app address known, the blank is left empty — never "{link}", never a made-up address.
  const noAddress = makeWorld();
  noAddress.phoenix = null;
  await handleSupportBotUpdate(tapped("h:payslip"), noAddress.ports);
  assert.ok(!lastSent(noAddress).text.includes("{") && !lastSent(noAddress).text.includes("http"));

  // At night a hand-over is still saved and the owner's desk still told; the person is told the truth.
  const night = makeWorld();
  night.night = true;
  night.understanding = { confident: true, intent: "other", reason: null };
  assert.equal(await handleSupportBotUpdate(said("My laptop will not start"), night.ports), "answered", "a question with no page shows the menu once");
  assert.equal(await handleSupportBotUpdate(said("It is the company laptop"), night.ports), "handed_over");
  assert.equal(lastSent(night).text, english("handover_done_night", { ticket: formatSupportTicket(night.conversations[0]!.ticketNumber) }), "at night the person is told it will be seen in the morning");
  assert.equal(night.notices.length, 1, "the ticket still reaches his desk: what is held back at night is decided where alerts are sent");
  const day = makeWorld();
  day.understanding = { confident: true, intent: "other", reason: null };
  await handleSupportBotUpdate(said("My laptop will not start"), day.ports);
  await handleSupportBotUpdate(said("It is the company laptop"), day.ports);
  assert.equal(botKeys(day).at(-1), "handover_done");
}

// Phase 2: guide pages the owner approved, and the answers he saved.
async function testGuidePagesAndSavedAnswers() {
  const page = SUPPORT_GUIDES[0]!;
  const approved: SupportGuideApproval = { bodyAr: null, bodyEn: null, fingerprint: supportGuideFingerprint(page) };
  const data = (world: World) => lastSent(world).buttons?.map((row) => row.map((button) => (button.kind === "tap" ? button.data : "link")));

  // Nothing approved yet: no page is offered, and the person's own words go to the owner instead.
  const none = makeWorld();
  assert.equal(await handleSupportBotUpdate(tapped("h:guides"), none.ports), "answered");
  assert.equal(botKeys(none).at(-1), "guides_none", "🔴 HEADLINE 8: a page the owner has not approved is offered to nobody");
  assert.equal(await handleSupportBotUpdate(said("How do I plan my week?"), none.ports), "handed_over");
  assert.deepEqual(none.understood, ["How do I plan my week?"], "the person's own question is read like the first one — and with no page live to send, it is the owner's");

  // Approved: offered by its own title, and sent as the text he approved.
  const world = makeWorld();
  world.approvals.set(page.key, approved);
  assert.equal(await handleSupportBotUpdate(tapped("h:guides"), world.ports), "answered");
  assert.equal(botKeys(world).at(-1), "guides_menu");
  assert.deepEqual(lastSent(world).buttons?.map((row) => row.map((button) => button.label)), [[page.title.en], [english("btn_owner")]]);
  assert.deepEqual(data(world), [[`g:${page.key}`], ["a:owner"]]);

  assert.equal(await handleSupportBotUpdate(tapped(`g:${page.key}`), world.ports), "answered");
  assert.equal(lastSent(world).text, renderSupportGuide(page, "en", world.approvals, page.path ? `${PHOENIX}${page.path}` : null));
  assert.ok(lastSent(world).text.startsWith(page.title.en), "the page opens with its own title");
  assert.equal(botKeys(world).at(-1), `guide_${page.key}`, "the owner's thread says which page was sent");
  assert.equal(world.messages.filter((message) => message.author === "person").at(-1)?.body, page.title.en, "and shows the button the person pressed by its words");
  assert.deepEqual(data(world), [["a:solved"], ["a:stuck"], ["a:owner"]]);
  assert.equal(world.notices.length, 0);

  // His own edit of the page is what is sent, in the language he edited.
  const address = page.path ? `${PHOENIX}${page.path}` : "";
  const edited = page.body.en.includes("{link}") ? "1. Test step one: {link}\n2. Test step two." : "1. Test step one.\n2. Test step two.";
  world.approvals.set(page.key, { ...approved, bodyEn: edited });
  await handleSupportBotUpdate(tapped(`g:${page.key}`), world.ports);
  assert.equal(lastSent(world).text, `${page.title.en}\n\n${edited.replace("{link}", address)}`);
  // An edit that asks the bot to fill in something it cannot is never sent: the page as written is.
  world.approvals.set(page.key, { ...approved, bodyEn: `${edited} {salary}` });
  await handleSupportBotUpdate(tapped(`g:${page.key}`), world.ports);
  assert.equal(lastSent(world).text, renderSupportGuide(page, "en", new Map([[page.key, approved]]), address || null), "🔴 an edit that no longer passes its checks is ignored: the page as written is sent");

  // The page was rewritten since he approved it (or he withdrew it): the same old button sends nothing of it.
  world.approvals.set(page.key, { ...approved, fingerprint: "0".repeat(64) });
  assert.equal(await handleSupportBotUpdate(tapped(`g:${page.key}`), world.ports), "answered");
  assert.equal(botKeys(world).at(-1), "guides_none", "🔴 HEADLINE 8: a page changed since his approval is not sent — not even from a button on an old message");
  assert.ok(!lastSent(world).text.includes(page.title.en));
  world.approvals.delete(page.key);
  await handleSupportBotUpdate(tapped("g:page_long_gone"), world.ports);
  assert.equal(botKeys(world).at(-1), "guides_none", "a page that does not exist is not sent either");

  // What the label step is offered: the pages approved today, then the answers he saved — never another page.
  const answer: SupportDeskAnswer = { answerText: "Uniforms are handed out at the head office reception.", id: AN_ANSWER_ID, question: "Where do I get my uniform?", timesSent: 0 };
  const asked = makeWorld();
  asked.approvals.set(page.key, approved);
  asked.answers = [answer];
  asked.understanding = { confident: true, intent: "other", page: { id: AN_ANSWER_ID, kind: "answer" }, reason: null };
  assert.equal(await handleSupportBotUpdate(said("Where can I collect the uniform?"), asked.ports), "answered");
  assert.deepEqual(asked.offered, [[{ questions: page.questions, ref: { key: page.key, kind: "guide" } }, { questions: answer.question, ref: { id: AN_ANSWER_ID, kind: "answer" } }]]);
  assert.equal(lastSent(asked).text, english("saved_answer", { text: answer.answerText }), "a question he answered before is answered with his own saved words");
  assert.deepEqual(asked.answersCounted, [AN_ANSWER_ID], "and counted, so he sees which answers are used");
  assert.equal(asked.notices.length, 0, "it is no new ticket for him");

  // "Still not working" after a saved answer tells him his answer was not enough.
  await handleSupportBotUpdate(tapped("a:stuck"), asked.ports);
  assert.equal(await handleSupportBotUpdate(said("The reception says they have none"), asked.ports), "handed_over");
  assert.equal(asked.conversations[0]!.handoverReason, "saved_answer_not_enough");

  // An answer he switched off between the reading and the sending is not sent: the question is his.
  const gone = makeWorld();
  gone.understanding = { confident: true, intent: "other", page: { id: AN_ANSWER_ID, kind: "answer" }, reason: null };
  assert.equal(await handleSupportBotUpdate(said("Where can I collect the uniform?"), gone.ports), "handed_over");
  assert.deepEqual(gone.answersCounted, []);
  assert.equal(gone.conversations[0]!.handoverReason, "other_topic");

  // A guide the label step was sure of is sent straight away.
  const sure = makeWorld();
  sure.approvals.set(page.key, approved);
  sure.understanding = { confident: true, intent: "how_to", page: { key: page.key, kind: "guide" }, reason: null };
  assert.equal(await handleSupportBotUpdate(said(page.questions), sure.ports), "answered");
  assert.equal(botKeys(sure).at(-1), `guide_${page.key}`);
}

// Owner, 8 Dec 2026: "let a page Phoenix Support is sure of outrank the leave-balance topic". In the December
// question test the page was named right while the topic was wrong, and the desk followed the topic.
async function testASurePageOutranksTheLeaveBalanceTopic() {
  const guide = (key: string) => {
    const page = SUPPORT_GUIDES.find((candidate) => candidate.key === key);
    assert.ok(page, `the guide page "${key}" exists`);
    return page;
  };
  const excuse = guide("excuse_request");
  const balancePage = guide("leave_report");
  assert.equal(balancePage.path, "/employee-portals/vacation-report", "🔴 the page that keeps the leave topic is the leave report's own page — the address the leave answer links to");
  const worldWith = (understanding: SupportUnderstanding): World => {
    const world = makeWorld();
    for (const page of [excuse, balancePage]) world.approvals.set(page.key, { bodyAr: null, bodyEn: null, fingerprint: supportGuideFingerprint(page) });
    world.understanding = understanding;
    return world;
  };
  const leaveAnswered = (world: World): boolean => botKeys(world).includes("leave_link");

  // "عايز أطلب إذن ساعتين": read as the leave balance, with the two-hour excuse page named and sure.
  const other = worldWith({ confident: true, intent: "leave_balance", page: { key: excuse.key, kind: "guide" }, reason: null });
  assert.equal(await handleSupportBotUpdate(said("عايز أطلب إذن ساعتين"), other.ports), "answered");
  assert.equal(botKeys(other).at(-1), `guide_${excuse.key}`, "🔴 a page the label step is sure of outranks the leave-balance topic");
  assert.ok(!leaveAnswered(other), "🔴 and the leave answer nobody asked for is not sent");
  assert.equal(other.notices.length, 0);

  // The balance's own page named, or no page at all: the link to the person's own leave report.
  for (const page of [{ key: balancePage.key, kind: "guide" as const }, null]) {
    const own = worldWith({ confident: true, intent: "leave_balance", page, reason: null });
    assert.equal(await handleSupportBotUpdate(said("How many leave days do I have left?"), own.ports), "answered");
    assert.equal(botKeys(own).at(-1), "leave_link", "🔴 a leave question that names the leave page, or none, gets the link to the leave report");
    assert.ok(!own.log.some((entry) => entry.startsWith("read:")), "🔴 and nothing about the person is read for it");
  }

  // A saved answer named with it does not outrank it: only a GUIDE page about something else does (the rule
  // that shipped is PR 996's, guideNotAboutLeave).
  const saved = worldWith({ confident: true, intent: "leave_balance", page: { id: AN_ANSWER_ID, kind: "answer" }, reason: null });
  saved.answers = [{ answerText: "Leave carried over from last year must be used by the end of March.", id: AN_ANSWER_ID, question: "Until when can I use last year's leave?", timesSent: 0 }];
  assert.equal(await handleSupportBotUpdate(said("Until when can I use last year's leave?"), saved.ports), "answered");
  assert.equal(botKeys(saved).at(-1), "leave_link", "a saved answer named with a leave-balance reading still gets the leave link");
  assert.ok(!saved.log.some((entry) => entry.startsWith("read:")));

  // Not sure is still not sure: buttons, whatever page was named.
  const unsure = worldWith({ confident: false, intent: "leave_balance", page: { key: excuse.key, kind: "guide" }, reason: null });
  await handleSupportBotUpdate(said("إذن"), unsure.ports);
  assert.equal(botKeys(unsure).at(-1), "menu_unclear", "a reading the model was not sure of sends no page");

  // Only this one topic gives way. "Where does my request stand" still decides over a named page.
  const status = worldWith({ confident: true, intent: "request_status", page: { key: excuse.key, kind: "guide" }, reason: null });
  status.facts.requests = { requests: [], stuck: null };
  await handleSupportBotUpdate(said("Who has my excuse now?"), status.ports);
  assert.ok(status.log.includes("read:requests:E-1"), "🔴 every other topic still outranks the page — that is the owner's to change, one topic at a time");
  assert.equal(botKeys(status).at(-1), "requests_link");
}

// Phase 2: "a reply from his own Telegram" — his chat with this bot is also where he works.
async function testTheOwnersOwnChat() {
  const ownerTap = `o:send:${A_TICKET_ID}`;

  const owner = makeWorld();
  owner.console = true;
  assert.equal(await handleSupportBotUpdate(said("Use the timetable photo instead"), owner.ports), "console");
  assert.equal(await handleSupportBotUpdate(tapped(ownerTap), owner.ports), "console");
  assert.equal(owner.conversations.length + owner.messages.length + owner.understood.length + owner.sent.length, 0, "🔴 HEADLINE 9: what the owner types or presses in his own chat is never read as an employee's question");
  assert.ok(owner.log.indexOf("person?") >= 0 && owner.log.indexOf("person?") < owner.log.indexOf("console?"), "🔴 HEADLINE 9: that door is reached only after the desk knows whose chat it is, and that the account is still served");

  // Nobody reaches it unnamed, switched off, or from a group.
  const stranger = makeWorld({ known: false });
  stranger.console = true;
  assert.equal(await handleSupportBotUpdate(tapped(ownerTap), stranger.ports), "unidentified");
  const left = makeWorld();
  left.people.clear();
  left.console = true;
  assert.equal(await handleSupportBotUpdate(tapped(ownerTap), left.ports), "inactive");
  const group = makeWorld();
  group.console = true;
  assert.equal(await handleSupportBotUpdate({ ...base(CHAT, false), callbackQueryId: "cb-3", data: ownerTap, kind: "tap" }, group.ports), "not_private");
  for (const [who, world] of [["a stranger", stranger], ["somebody whose account is switched off", left], ["a group", group]] as const) {
    assert.ok(!world.log.includes("console?"), `🔴 HEADLINE 9: ${who} never reaches the owner's buttons`);
  }

  // An employee who copies one of his buttons: the console says "not mine", and they get the menu.
  const copied = makeWorld();
  assert.equal(await handleSupportBotUpdate(tapped(ownerTap), copied.ports), "answered");
  assert.equal(lastSent(copied).text, english("menu_unclear", { firstName: "Mona" }));
  assert.equal(copied.conversations.length, 0, "and nothing is opened, sent to the owner or changed by it");
}

async function testNoSignboardReachesTheOwner() {
  const world = makeWorld();
  world.understanding = { confident: true, intent: "validation_nosign", reason: null };

  // The owner's own example: "this doctor have no signboard".
  assert.equal(await handleSupportBotUpdate(said("The doctor has no signboard"), world.ports), "answered");
  assert.deepEqual(world.understood, ["The doctor has no signboard"], "the person's own words are placed once");
  assert.equal(await handleSupportBotUpdate(tapped("n:shared_no"), world.ports), "answered");
  assert.equal(await handleSupportBotUpdate(tapped("n:plate_no"), world.ports), "answered");
  assert.deepEqual(botKeys(world), ["nosign_q1", "nosign_q2", "nosign_handover_ask"], "it asks, step by step, until the problem is one it cannot solve");
  assert.equal(world.conversations.length, 1, "all on one ticket");
  assert.equal(world.conversations[0]!.coach.stage, "await_details");
  assert.equal(world.notices.length, 0, "the owner is not alerted while the bot is still helping");

  world.log.length = 0;
  const details = "Third floor, flat 6. No sign on the building and nothing at the door.";
  assert.equal(await handleSupportBotUpdate(said(details), world.ports), "handed_over");

  const saved = world.conversations[0]!;
  assert.equal(world.understood.length, 1, "🔴 HEADLINE 4: details the bot asked for are the owner's to read — no model is shown them");
  assert.equal(saved.status, "handed_over");
  assert.equal(saved.handoverReason, "no_sign_no_name");
  assert.equal(saved.unreadForOwner, 1);
  assert.ok(saved.summary?.startsWith(supportHandoverLabel("no_sign_no_name")), "the summary opens with the reason in the owner's words");
  assert.ok(saved.summary?.includes(details), "and carries what the person wrote");

  assert.equal(world.notices.length, 1, "🔴 HEADLINE 3: the owner is told once");
  assert.deepEqual(
    { kind: world.notices[0]!.kind, reason: world.notices[0]!.reason, summary: world.notices[0]!.summary, ticketNumber: world.notices[0]!.ticketNumber },
    { kind: "handover", reason: "no_sign_no_name", summary: saved.summary, ticketNumber: saved.ticketNumber },
  );

  const savedAt = world.log.indexOf("update:handed_over");
  const toldAt = world.log.indexOf("record:bot:handover_done_customer");
  const alertedAt = world.log.indexOf("notify:handover");
  assert.ok(savedAt >= 0 && toldAt >= 0 && alertedAt >= 0, `the hand-over is saved, said and alerted (${world.log.join(" → ")})`);
  assert.ok(savedAt < world.log.indexOf("send"), "🔴 HEADLINE 3: the ticket is saved as the owner's BEFORE the person is told it is with him");
  assert.ok(toldAt < alertedAt, "and the alert goes after the person's own answer");
  assert.ok(lastSent(world).text.includes(formatSupportTicket(saved.ticketNumber)), "the person is given the ticket number to quote");
  assert.equal(lastSent(world).text, english("handover_done_customer", { firstName: "Mona", ticket: formatSupportTicket(saved.ticketNumber) }), "and told to carry on: this customer is the owner's to settle");

  // ── What the person writes next is added to that ticket: acknowledged once, alerted once ──
  // A reply was suggested to the owner for what the person had said up to the hand-over (handover.ts keeps it on the ticket).
  saved.draft = "Please take a photo of the building entrance and send it here.";
  world.now += 5 * MINUTE;
  assert.equal(await handleSupportBotUpdate(said("Any news?"), world.ports), "follow_up");
  assert.equal(
    saved.draft,
    null,
    "🔴 a suggested reply is WITHDRAWN the moment the person writes more: it was written for what they had said then, and “Send this reply” on the earlier alert must not answer words it never saw",
  );
  world.now += 2 * MINUTE;
  assert.equal(await handleSupportBotUpdate(said("I am still at the clinic"), world.ports), "follow_up");
  assert.equal(world.conversations.length, 1, "a follow-up opens no second ticket");
  assert.deepEqual(personWords(world, saved.id).slice(-2), ["Any news?", "I am still at the clinic"], "both are on the owner's thread");
  assert.equal(botKeys(world).filter((key) => key === "handover_follow_up").length, 1, "two quick messages are acknowledged once");
  assert.equal(world.notices.length, 1, "and are no second alert inside half an hour of the first");
  assert.equal(saved.unreadForOwner, 3, "but each one counts as unread for the owner");
  assert.equal(world.understood.length, 1, "a ticket that is the owner's is never shown to a model again");

  world.now += 30 * MINUTE;
  assert.equal(await handleSupportBotUpdate(said("The secretary says the doctor moved here last month"), world.ports), "follow_up");
  assert.equal(world.notices.length, 2, "after half an hour a new message alerts him again");
  assert.equal(world.notices[1]!.kind, "follow_up");
  assert.equal(botKeys(world).filter((key) => key === "handover_follow_up").length, 2);

  // "Solved" pressed on an old button must not drop a customer that is the owner's to settle.
  assert.equal(await handleSupportBotUpdate(tapped("a:solved"), world.ports), "answered");
  assert.equal(saved.status, "handed_over", "🔴 the rep's Solved never closes a ticket whose customer is with the owner");

  // ── Three days of silence later, a message is a NEW question ──
  world.now += 73 * HOUR;
  world.understanding = { confident: true, intent: "validation_name", reason: null };
  assert.equal(await handleSupportBotUpdate(said("The name is not accepted"), world.ports), "answered");
  assert.equal(world.conversations.length, 2, "a ticket nobody closed does not swallow the person's next problem");
  assert.equal(saved.status, "handed_over", "and the old one stays the owner's");
  assert.equal(botKeys(world).at(-1), "guide_name");
}

// A rep's own words, 6 Dec 2026: she validated the customer, her plan still says Not validated yet, and the visit
// would not go in. The bot gives her that label's own guide; "I pressed it" makes the chat the owner's at once.
async function testValidatedButStillNotValidatedReachesTheOwner() {
  const world = makeWorld();
  world.understanding = { confident: true, intent: "validation_not_showing", reason: null };
  const words = "I put Dr Ireny in my plan and validated her, but it did not go through and I could not log the visit";

  assert.equal(await handleSupportBotUpdate(said(words), world.ports), "answered");
  assert.deepEqual(botKeys(world), ["guide_not_showing"], "her own guide, not a menu of buttons");
  assert.equal(lastSent(world).text, english("guide_not_showing"));
  assert.equal(world.notices.length, 0, "the owner is not alerted while the guide may be enough");

  assert.equal(await handleSupportBotUpdate(tapped("a:still_pending"), world.ports), "handed_over");
  const saved = world.conversations[0]!;
  assert.equal(world.conversations.length, 1, "all on one ticket");
  assert.equal(saved.status, "handed_over");
  assert.equal(saved.handoverReason, "validation_not_showing");
  assert.ok(saved.summary?.startsWith(supportHandoverLabel("validation_not_showing")), "the summary opens with the reason in the owner's words");
  assert.ok(saved.summary?.includes(words), "🔴 and carries what she already wrote: she is never asked to say it again");
  assert.equal(world.understood.length, 1, "her words were placed once");
  assert.equal(world.notices.length, 1, "the owner is told once");
  assert.equal(botKeys(world).at(-1), "handover_done");
}

// Her list of 18 customers, Thursday night: one guide, and when she asks for the owner the list is already his.
async function testAListOfStuckCustomersReachesTheOwnerWhole() {
  const world = makeWorld();
  world.understanding = { confident: true, intent: "validation_many", reason: null };
  const list = ["Good evening", "I need the validation request for", "Dr Nancy El Nemr", "Walaa El Amir", "Ireny Botros", "Gaida Centre", "all of this is stuck"].join(" / ");

  assert.equal(await handleSupportBotUpdate(said(list), world.ports), "answered");
  assert.deepEqual(botKeys(world), ["guide_many_waiting"], "one guide for the whole list");
  assert.equal(lastSent(world).text, english("guide_many_waiting"));
  assert.equal(world.notices.length, 0, "the owner is not alerted while the guide may be enough");

  assert.equal(await handleSupportBotUpdate(tapped("a:owner"), world.ports), "handed_over");
  const saved = world.conversations[0]!;
  assert.equal(saved.handoverReason, "asked_for_owner");
  assert.ok(saved.summary?.includes("Gaida Centre") && saved.summary.includes("Dr Nancy El Nemr"), "🔴 the owner reads her whole list — she is never asked to type it again");
  assert.equal(world.understood.length, 1, "the list was placed once");
  assert.equal(world.notices.length, 1, "the owner is told once");
}

async function testOtherRoutesToTheOwner() {
  // Not placed twice: handed over with everything said, never a third guess.
  const unclear = makeWorld();
  unclear.understanding = { confident: false, intent: "validation_name", reason: null };
  assert.equal(await handleSupportBotUpdate(said("it does not work"), unclear.ports), "answered");
  assert.equal(botKeys(unclear).at(-1), "menu_unclear", "🔴 a reading the model itself was not sure of is never acted on: buttons instead");
  assert.equal(await handleSupportBotUpdate(said("still the same thing"), unclear.ports), "handed_over");
  assert.equal(unclear.conversations[0]!.handoverReason, "unclear");
  assert.equal(unclear.notices.length, 1);

  // Something the bot has no fact, no page and no saved answer for shows what the bot can answer, once, with
  // the owner's button last; written again with no page, it is the owner's in the person's own words.
  const other = makeWorld();
  other.understanding = { confident: true, intent: "other", reason: null };
  assert.equal(await handleSupportBotUpdate(said("My leave balance looks wrong"), other.ports), "answered");
  assert.equal(botKeys(other).at(-1), "other_no_page");
  assert.equal(other.notices.length, 0, "🔴 not handed over at the first message the bot has no page for");
  assert.equal(await handleSupportBotUpdate(said("It says 3 days but I had 10"), other.ports), "handed_over");
  assert.equal(other.conversations[0]!.handoverReason, "other_topic");
  assert.ok(other.conversations[0]!.summary?.includes("It says 3 days but I had 10"));
  assert.equal(botKeys(other).at(-1), "handover_done");

  // /omar with nothing said yet: asked once what it is about, and the answer goes to him unread.
  const asked = makeWorld();
  assert.equal(await handleSupportBotUpdate(commanded("omar"), asked.ports), "answered");
  assert.equal(botKeys(asked).at(-1), "owner_ask");
  assert.equal(asked.notices.length, 0, "\"I want Omar\" says who, not what: no alert yet");
  assert.equal(await handleSupportBotUpdate(said("I cannot open the validation screen at all"), asked.ports), "handed_over");
  assert.equal(asked.conversations[0]!.handoverReason, "asked_for_owner");
  assert.equal(asked.understood.length, 0);

  // Solved by a guide: closed, and nobody is alerted.
  const solved = makeWorld();
  assert.equal(await handleSupportBotUpdate(tapped("v:name"), solved.ports), "answered");
  assert.equal(botKeys(solved).at(-1), "guide_name");
  assert.equal(await handleSupportBotUpdate(tapped("a:solved"), solved.ports), "closed");
  assert.deepEqual({ solved: solved.conversations[0]!.solved, status: solved.conversations[0]!.status }, { solved: true, status: "closed" });
  assert.equal(botKeys(solved).at(-1), "solved_thanks");
  assert.equal(solved.notices.length, 0, "what the bot solved never reaches the owner");
}

async function testTicketsDoNotLeakOrLinger() {
  // An open ticket left since yesterday is closed quietly and the message starts a fresh one.
  const idle = makeWorld();
  idle.understanding = { confident: true, intent: "validation_photo", reason: null };
  await handleSupportBotUpdate(said("The camera is dark"), idle.ports);
  idle.now += 13 * HOUR;
  await handleSupportBotUpdate(said("The location will not capture"), idle.ports);
  assert.equal(idle.conversations.length, 2);
  assert.equal(idle.conversations[0]!.status, "closed");
  assert.equal(idle.patches.find((entry) => entry.patch.status === "closed")?.patch.closedBy, "idle");
  assert.deepEqual(personWords(idle, "ticket-2"), ["The location will not capture"]);

  // The Telegram changed hands (a link named somebody else): the earlier person's open ticket is
  // closed, and not one word of the new person lands on it.
  const handed = makeWorld();
  handed.conversations.push(ticket(handed, { chatId: CHAT, hrId: "E-9" }));
  handed.understanding = { confident: true, intent: "validation_name", reason: null };
  await handleSupportBotUpdate(said("The name is too short"), handed.ports);
  assert.equal(handed.conversations[0]!.status, "closed", "another person's open ticket is closed");
  assert.deepEqual(personWords(handed, "ticket-1"), [], "🔴 one person's words never land on another person's ticket");
  assert.equal(handed.conversations[1]!.hrId, "E-1");

  // A ticket with the owner that belongs to somebody else is never followed up by this person.
  const waitingElsewhere = makeWorld();
  waitingElsewhere.conversations.push({ ...ticket(waitingElsewhere, { chatId: CHAT, hrId: "E-9" }), status: "handed_over" });
  assert.equal(await handleSupportBotUpdate(said("hello again"), waitingElsewhere.ports), "answered");
  assert.deepEqual(personWords(waitingElsewhere, "ticket-1"), [], "🔴 a follow-up never joins another person's ticket");

  // /tickets lists this person's own tickets only.
  const listing = makeWorld();
  listing.conversations.push(ticket(listing, { chatId: CHAT, hrId: "E-9" }));
  listing.conversations[0]!.status = "closed";
  listing.conversations.push(ticket(listing, { chatId: CHAT, hrId: "E-1" }));
  await handleSupportBotUpdate(commanded("tickets"), listing.ports);
  assert.ok(lastSent(listing).text.includes("PS-1002"));
  assert.ok(!lastSent(listing).text.includes("PS-1001"), "another person's ticket number is never listed");

  // /new closes the open ticket as the person's own choice and shows the menu.
  const fresh = makeWorld();
  await handleSupportBotUpdate(tapped("v:photo"), fresh.ports);
  await handleSupportBotUpdate(commanded("new"), fresh.ports);
  assert.equal(fresh.conversations[0]!.status, "closed");
  assert.equal(fresh.patches.at(-1)?.patch.closedBy, "person");
  assert.equal(lastSent(fresh).text, english("new_question", { firstName: "Mona" }));
}

async function testVoiceAndLanguage() {
  // A voice note nobody could write out: asked once more, and nothing is counted against the person.
  const mute = makeWorld();
  assert.equal(await handleSupportBotUpdate(voiced(), mute.ports), "answered");
  assert.equal(botKeys(mute).at(-1), "voice_unreadable");
  assert.equal(mute.conversations[0]!.coach.unclearCount, 0, "an unreadable voice note is not an unclear answer");
  assert.equal(mute.understood.length, 0);
  assert.equal(mute.messages.find((message) => message.author === "person")?.telegramFileId, "voice-file", "the owner can still play it");

  // A voice note in Arabic is read like typed Arabic, and answered in Arabic.
  const spoken = makeWorld();
  spoken.transcript = "العيادة ليس لها لافتة";
  spoken.understanding = { confident: true, intent: "validation_nosign", reason: null };
  assert.equal(await handleSupportBotUpdate(voiced(), spoken.ports), "answered");
  assert.deepEqual(spoken.understood, ["العيادة ليس لها لافتة"]);
  assert.equal(lastSent(spoken).text, renderSupportWording("nosign_q1", "ar", NO_OVERRIDES, { firstName: "Mona" }), "the reply follows the language the person spoke");
  assert.equal(spoken.conversations[0]!.language, "ar");
}

// Owner, 5 Dec 2026: "Must be able to read photos and screenshots."
async function testPicturesAreReadAndNeverRepeated() {
  const NOTICE: SupportPictureReading = {
    kind: "screenshot",
    shows: "A Phoenix screen with a red notice under a customer's name",
    text: "Validate again\nThe timetable does not show this customer's name\nBasic salary 12,345",
  };
  const STREET: SupportPictureReading = { kind: "place", shows: "A building entrance with a blue signboard", text: "Dr Hany Clinic" };
  const neverRepeated = (world: World, why: string) => {
    for (const out of world.sent) {
      for (const secret of ["12,345", "A Phoenix screen", "The timetable does not show", "Dr Hany", "A building entrance"]) {
        assert.ok(!out.text.includes(secret), `🔴 ${why}: what the bot read in a picture is never said back to the person (found "${secret}")`);
      }
    }
    for (const message of world.messages.filter((candidate) => candidate.author !== "person")) {
      assert.equal(message.pictureText ?? null, null, `${why}: a reading is kept only on the person's own picture`);
    }
  };

  // A screenshot of the notice, with not one typed word: read, understood, and answered with the fixed guide.
  const shot = makeWorld();
  shot.picture = NOTICE;
  shot.understanding = { confident: true, intent: "validation_again", reason: "schedule_other_name" };
  assert.equal(await handleSupportBotUpdate(pictured(), shot.ports), "answered");
  assert.ok(shot.log.indexOf("readPicture") !== -1 && shot.log.indexOf("readPicture") < shot.log.indexOf("understand"), "the picture is read first, and what it says is what gets labelled");
  assert.ok(shot.log.indexOf("person?") < shot.log.indexOf("readPicture"), "🔴 and only after the desk knows who is writing");
  assert.equal(shot.understood.length, 1);
  assert.ok(shot.understood[0]!.includes("It shows: A Phoenix screen with a red notice under a customer's name"), "the label step is told what the picture shows");
  assert.ok(shot.understood[0]!.includes("Words written in the picture: Validate again The timetable does not show this customer's name"), "and the words in it");
  assert.equal(botKeys(shot).at(-1), "reason_schedule_other_name", "a screenshot of the notice gets that notice's own guide");
  const kept = shot.messages.find((message) => message.author === "person")!;
  assert.equal(kept.kind, "photo");
  assert.equal(kept.body, null, "the person wrote nothing, and nothing is put in their mouth");
  assert.equal(kept.pictureText, `${NOTICE.shows}\n\n${NOTICE.text}`, "the owner reads under the picture what the bot read in it");
  assert.equal(kept.telegramFileId, "picture-file", "and can still open the picture itself");
  assert.equal(shot.conversations[0]!.lastMessagePreview, "Sent a picture: A Phoenix screen with a red notice under a customer's name");
  neverRepeated(shot, "a screenshot");

  // A street photo with no question: read for the owner, but nothing is guessed from a photograph.
  const street = makeWorld();
  street.picture = STREET;
  street.understanding = { confident: true, intent: "validation_photo", reason: null };
  assert.equal(await handleSupportBotUpdate(pictured(), street.ports), "answered");
  assert.equal(street.understood.length, 0, "🔴 a photo of a place with no question is never labelled — the bot asks, it does not guess");
  assert.equal(botKeys(street).at(-1), "photo_received");
  assert.equal(street.conversations[0]!.coach.unclearCount, 0, "and it is not counted as an unclear answer");
  assert.equal(street.messages.find((message) => message.author === "person")?.pictureText, "A building entrance with a blue signboard\n\nDr Hany Clinic");
  assert.equal(street.conversations[0]!.lastMessagePreview, "Sent a picture: A building entrance with a blue signboard");
  neverRepeated(street, "a street photo");

  // The same photo WITH a question: the person's words first, then the picture.
  const asked = makeWorld();
  asked.picture = STREET;
  asked.understanding = { confident: true, intent: "validation_name", reason: null };
  assert.equal(await handleSupportBotUpdate(pictured("the name on the sign is shorter than his full name"), asked.ports), "answered");
  assert.equal(asked.understood.length, 1);
  assert.ok(asked.understood[0]!.startsWith("the name on the sign is shorter than his full name\n[The employee sent a picture."), "the caption leads, the picture follows");
  assert.equal(asked.conversations[0]!.lastMessagePreview, "the name on the sign is shorter than his full name", "the owner's list shows the person's own words");
  assert.equal(asked.messages.find((message) => message.author === "person")?.body, "the name on the sign is shorter than his full name");
  neverRepeated(asked, "a photo with a question");

  // A picture nobody could read: kept, and the person is asked — exactly as before pictures were read.
  const blank = makeWorld();
  assert.equal(await handleSupportBotUpdate(pictured(), blank.ports), "answered");
  assert.equal(blank.understood.length, 0);
  assert.equal(botKeys(blank).at(-1), "photo_received");
  assert.equal(blank.messages.find((message) => message.author === "person")?.pictureText ?? null, null);
  assert.equal(blank.conversations[0]!.lastMessagePreview, "Sent a photo");
  // …and one that could not be read but came with words is read by its words alone.
  const captioned = makeWorld();
  captioned.understanding = { confident: true, intent: "validation_nosign", reason: null };
  assert.equal(await handleSupportBotUpdate(pictured("no signboard here"), captioned.ports), "answered");
  assert.deepEqual(captioned.understood, ["no signboard here"]);

  // An English screenshot does not switch an Arabic speaker to English: only their own words set the language.
  const arabic = makeWorld();
  arabic.identities.set(CHAT, { chatId: CHAT, hrId: "E-1", language: "ar", linkedVia: "help_link", loginId: "mona" });
  arabic.picture = NOTICE;
  arabic.understanding = { confident: true, intent: "validation_steps", reason: null };
  assert.equal(await handleSupportBotUpdate(pictured(), arabic.ports), "answered");
  assert.equal(arabic.conversations[0]!.language, "ar", "the words inside a picture never choose the language of the reply");

  // Details the bot asked for, sent as a screenshot: read for the owner, never labelled, and handed over.
  const details = makeWorld();
  details.understanding = { confident: true, intent: "validation_nosign", reason: null };
  await handleSupportBotUpdate(said("The doctor has no signboard"), details.ports);
  await handleSupportBotUpdate(tapped("n:shared_no"), details.ports);
  await handleSupportBotUpdate(tapped("n:plate_no"), details.ports);
  assert.equal(details.conversations[0]!.coach.stage, "await_details");
  details.picture = NOTICE;
  details.log.length = 0;
  assert.equal(await handleSupportBotUpdate(pictured(), details.ports), "handed_over");
  assert.ok(details.log.includes("readPicture"), "the picture is read, so the ticket shows it in words");
  assert.equal(details.understood.length, 1, "🔴 HEADLINE 4 holds for a picture too: details the bot asked for are never labelled");
  assert.equal(details.messages.filter((message) => message.author === "person").at(-1)?.pictureText, `${NOTICE.shows}\n\n${NOTICE.text}`);
  assert.ok(details.notices[0]?.summary.includes("Sent a picture: A Phoenix screen with a red notice"), "the owner's alert says a picture came, in one line");
  assert.ok(!details.notices[0]?.summary.includes("12,345"), "and carries none of the words inside it");
  neverRepeated(details, "a picture sent as details");

  // A picture that follows up a ticket the owner already has: on the thread with its reading, and no model.
  details.log.length = 0;
  details.picture = STREET;
  assert.equal(await handleSupportBotUpdate(pictured(), details.ports), "follow_up");
  assert.equal(details.understood.length, 1);
  assert.equal(details.messages.filter((message) => message.author === "person").at(-1)?.pictureText, "A building entrance with a blue signboard\n\nDr Hany Clinic");
  assert.equal(details.conversations[0]!.lastMessagePreview, "Sent a picture: A building entrance with a blue signboard");
  assert.equal(details.conversations[0]!.lastSaid, "Sent a picture: A building entrance with a blue signboard", "the last thing the ticket holds from the person is the picture, in one line");

  // Nobody's picture is read before the desk knows who sent it, and never in a group.
  const stranger = makeWorld({ known: false });
  stranger.picture = NOTICE;
  assert.equal(await handleSupportBotUpdate(pictured(), stranger.ports), "unidentified");
  assert.ok(!stranger.log.includes("readPicture"), "🔴 a stranger's picture is not read");
  assertNothingRead(stranger, "a stranger's picture");
  const group = makeWorld();
  group.picture = NOTICE;
  assert.equal(await handleSupportBotUpdate({ ...base(CHAT, false), caption: null, fileId: "f", kind: "photo" }, group.ports), "not_private");
  assert.ok(!group.log.includes("readPicture"), "🔴 a picture dropped in a group is not read");
}

async function testFailureIsNeverAFalseComfort() {
  const update = said("My validation was refused and I do not know why");

  const group = makeWorld();
  assert.equal(await handleSupportBotFailure({ ...base(CHAT, false), kind: "text", text: "x" }, group.ports), false);
  assert.equal(group.sent.length, 0);

  const stranger = makeWorld({ known: false });
  assert.equal(await handleSupportBotFailure(update, stranger.ports), false, "nobody the desk knows is told anything");
  assert.equal(stranger.sent.length + stranger.conversations.length, 0);

  const unsaved = makeWorld();
  unsaved.failUpdate = true;
  assert.equal(await handleSupportBotFailure(update, unsaved.ports), false);
  assert.equal(unsaved.sent.length, 0, "🔴 HEADLINE 5: when the ticket could not be saved, the person is NOT told the owner has it");

  const untold = makeWorld();
  untold.failNotify = true;
  assert.equal(await handleSupportBotFailure(update, untold.ports), false);
  assert.equal(untold.sent.length, 0, "🔴 HEADLINE 5: when the owner could not be told, the person is NOT told he was");

  const honest = makeWorld();
  assert.equal(await handleSupportBotFailure(update, honest.ports), true);
  const saved = honest.conversations[0]!;
  assert.deepEqual({ reason: saved.handoverReason, status: saved.status }, { reason: "bot_error", status: "handed_over" });
  assert.ok(saved.summary?.includes("My validation was refused"), "the owner reads what the person wrote when it failed");
  assert.equal(honest.notices.length, 1);
  assert.ok(honest.log.indexOf("notify:handover") < honest.log.indexOf("send"), "said only after it is true");
  assert.equal(lastSent(honest).text, english("bot_error", { firstName: "Mona", ticket: formatSupportTicket(saved.ticketNumber) }));
}

/**
 * Phase 4 (owner, 6 Dec 2026: "Mobile and home address"). A person corrects THEIR OWN mobile number or home
 * address: the bot asks for it, reads it by its shape alone (no model sees it), saves it for the owner FIRST
 * and only then says it was passed on. The detail itself is never copied into the chat. Nothing on the record
 * changes here — that is the owner's Approve (tests/support-bot-fixes.test.ts).
 */
async function testAPersonCorrectsTheirOwnRecord() {
  const withFixes = (results: Array<"failed" | "same" | "sent" | "waiting">) => {
    const world = makeWorld();
    const proposals: SupportFixProposal[] = [];
    world.ports.proposeFix = async (proposal) => {
      world.log.push(`proposeFix:${proposal.field}`);
      proposals.push(proposal);
      return results.shift() ?? "sent";
    };
    return { proposals, world };
  };
  const coachOf = (world: World) => world.conversations[world.conversations.length - 1]!.coach;
  const details = encodeSupportTap({ item: "details", kind: "help" });
  const mobile = encodeSupportTap({ field: "mobile_number", kind: "fix" });
  const address = encodeSupportTap({ field: "home_address", kind: "fix" });

  // A number: asked, a sentence refused once, the number read and passed on.
  {
    const { proposals, world } = withFixes(["sent"]);
    await handleSupportBotUpdate(tapped(details), world.ports);
    assert.equal(botKeys(world).at(-1), "fix_menu", "“My mobile number or address is wrong” asks which of the two");
    await handleSupportBotUpdate(tapped(mobile), world.ports);
    assert.equal(botKeys(world).at(-1), "fix_mobile_ask");
    assert.equal(coachOf(world).stage, "await_fix");

    await handleSupportBotUpdate(said("my new number is 01012345678 please"), world.ports);
    assert.equal(botKeys(world).at(-1), "fix_mobile_invalid", "a sentence with a number in it is not the number: asked again");
    assert.equal(proposals.length, 0);

    await handleSupportBotUpdate(said("01012345678"), world.ports);
    assert.equal(proposals.length, 1, "the number is saved for the owner");
    assert.deepEqual({ field: proposals[0]!.field, hrId: proposals[0]!.person.hrId, value: proposals[0]!.value }, { field: "mobile_number", hrId: "E-1", value: { mobile: "01012345678" } });
    assert.equal(botKeys(world).at(-1), "fix_sent");
    assert.ok(world.log.indexOf("proposeFix:mobile_number") < world.log.lastIndexOf("send"), "🔴 “passed on for approval” is said only after it was saved");
    assert.equal(world.understood.length, 0, "🔴 no model reads a detail of the person's record");
    const kept = personWords(world, world.conversations[0]!.id);
    assert.ok(kept.includes(SUPPORT_FIX_ANSWERED_LINE), "the chat keeps one line in place of the detail");
    assert.ok(!kept.some((line) => line === "01012345678"), "🔴 the detail itself is never copied into the chat");
    assert.equal(world.conversations[0]!.lastSaid, "my new number is 01012345678 please", "🔴 the detail that WAS read never becomes the last thing they said, which a later hand-over's summary quotes; what the bot refused stays as written, for the owner, exactly as the chat keeps it");
    assert.equal(coachOf(world).stage, "chatting");
    assert.equal(coachOf(world).fix, null, "nothing typed for the detail is kept on the ticket once it is passed on");
  }

  // An address: three short answers, read in order, then one change.
  {
    const { proposals, world } = withFixes(["sent"]);
    await handleSupportBotUpdate(tapped(address), world.ports);
    assert.equal(botKeys(world).at(-1), "fix_address_city_ask");
    await handleSupportBotUpdate(said("Test City"), world.ports);
    assert.equal(botKeys(world).at(-1), "fix_address_area_ask");
    await handleSupportBotUpdate(said("12"), world.ports);
    assert.equal(botKeys(world).at(-1), "fix_address_invalid", "a lone number is not an area");
    await handleSupportBotUpdate(said("Test Area"), world.ports);
    assert.equal(botKeys(world).at(-1), "fix_address_street_ask");
    await handleSupportBotUpdate(said("12 Test Street, third floor"), world.ports);
    assert.deepEqual(proposals.map((proposal) => proposal.value), [{ address: "12 Test Street, third floor", area: "Test Area", city: "Test City" }]);
    assert.equal(botKeys(world).at(-1), "fix_sent");
    assert.equal(world.understood.length, 0);
  }

  // What the save answered decides what the person reads.
  for (const [result, key] of [
    ["same", "fix_same"],
    ["waiting", "fix_waiting"],
  ] as const) {
    const { world } = withFixes([result]);
    await handleSupportBotUpdate(tapped(mobile), world.ports);
    await handleSupportBotUpdate(said("01012345678"), world.ports);
    assert.equal(botKeys(world).at(-1), key, `a save that answered “${result}” says so`);
    assert.equal(world.notices.length, 0, `${result} reaches the owner as nothing new`);
  }

  // A save that failed, or a desk with nothing to save to, becomes his ticket — never a false “passed on”.
  {
    const { world } = withFixes(["failed"]);
    await handleSupportBotUpdate(tapped(mobile), world.ports);
    await handleSupportBotUpdate(said("01012345678"), world.ports);
    assert.ok(!botKeys(world).includes("fix_sent"), "🔴 a save that failed is never told as passed on");
    assert.deepEqual({ reason: world.conversations[0]!.handoverReason, status: world.conversations[0]!.status }, { reason: "record_detail", status: "handed_over" });
    assert.equal(world.notices.length, 1);
    assert.ok(!`${world.conversations[0]!.summary ?? ""} ${world.conversations[0]!.lastSaid ?? ""}`.includes("01012345678"), "🔴 the hand-over's summary never quotes the detail");
  }
  {
    const world = makeWorld();
    await handleSupportBotUpdate(tapped(mobile), world.ports);
    await handleSupportBotUpdate(said("01012345678"), world.ports);
    assert.equal(world.conversations[0]!.status, "handed_over", "with no way to save a change, the owner gets the chat");
  }

  // Twice not what was asked: the owner reads what they wrote.
  {
    const { proposals, world } = withFixes([]);
    await handleSupportBotUpdate(tapped(mobile), world.ports);
    await handleSupportBotUpdate(said("I do not remember it"), world.ports);
    await handleSupportBotUpdate(said("call me instead"), world.ports);
    assert.equal(proposals.length, 0);
    assert.deepEqual({ reason: world.conversations[0]!.handoverReason, status: world.conversations[0]!.status }, { reason: "record_detail", status: "handed_over" });
    assert.ok(personWords(world, world.conversations[0]!.id).includes("call me instead"), "what was not the detail is kept as written, for the owner");
  }

  // A voice note while the bot waits for the number: asked to type it, and not counted against them.
  {
    const { world } = withFixes([]);
    world.transcript = "zero one zero one two";
    await handleSupportBotUpdate(tapped(mobile), world.ports);
    await handleSupportBotUpdate(voiced(), world.ports);
    assert.equal(botKeys(world).at(-1), "fix_type_it");
    assert.equal(coachOf(world).fix?.tries, 0, "a voice note is not a wrong answer");
  }
}

/**
 * The owner's own 40 questions (7 Dec 2026: "try sending the support bot questions and see what happens"),
 * run whole through the desk by the same harness that sends them to the real model
 * (scripts/support-bot-question-test.ts). Here the label step is a stand-in that names each question's page,
 * so what is pinned is the DESK's half of his complaint ("every question was looping to Omar Gawish"): a
 * message the label step places is answered, never handed over, and nothing any of the 38 pages or the
 * everyday answers says breaks a rule. Whether the real model places them is the report's question
 * (docs/support-bot-question-test-2026-12.md), never this test's.
 */
async function testTheOwnersQuestionsAreAnsweredWhenTheirPageIsNamed() {
  const approvals = new Map<string, SupportGuideApproval>(SUPPORT_GUIDES.map((page) => [page.key, { bodyAr: null, bodyEn: null, fingerprint: supportGuideFingerprint(page) }]));
  // What each typed message means, as the pages intend it: the first accepted answer of its question.
  const meant = new Map<string, string>(SUPPORT_TEST_QUESTIONS.map((text, index) => [text, SUPPORT_TEST_EXPECTED[index + 1]!.accept[0]!]));
  meant.set("it still doesn't work", "guide_crm_visit");
  const INTENT_OF: Record<string, SupportUnderstanding["intent"]> = {
    fix_menu: "record_detail",
    // Questions 26 and 36 ask for an amount of pay: a private matter, the owner's by design.
    handover: "private_matter",
    leave_link: "leave_balance",
    other_no_page: "other",
    owner_ask: "talk_to_owner",
    payslip_link: "payslip",
    signin_help: "sign_in",
    val_steps: "validation_steps",
    welcome: "greeting",
  };
  const label = (message: string, topic: "validation" | "other" | null, offered: number, understanding: SupportUnderstanding | null) => ({
    confident: understanding?.confident ?? null,
    error: null,
    inputTokens: null,
    intent: understanding?.intent ?? null,
    message,
    model: null,
    ms: 0,
    offered,
    outputTokens: null,
    page: understanding?.page?.kind === "guide" ? understanding.page.key : null,
    reason: null,
    topic,
  });
  const read: string[] = [];
  const placed: SupportTestUnderstand = async (message, topic, pages) => {
    read.push(message);
    const key = meant.get(message) ?? "other_no_page";
    const pageKey = key.startsWith("guide_") ? key.slice("guide_".length) : null;
    // Only a page that was OFFERED can be named, exactly as parseSupportUnderstanding allows.
    const page = pageKey && pages.some((offered) => offered.ref.kind === "guide" && offered.ref.key === pageKey) ? { key: pageKey, kind: "guide" as const } : null;
    const understanding: SupportUnderstanding = { confident: true, intent: page ? "how_to" : (INTENT_OF[key] ?? "other"), page, reason: null };
    return { label: label(message, topic, pages.length, understanding), understanding };
  };

  const results = await runSupportQuestionTest({ answers: [], approvals, understand: placed });
  assert.equal(results.length, 52, "40 questions, five after Something else each way, and the two Still not working flows");
  assert.equal(read.length, 54, "every typed message is read once, and a pressed button never reaches the label step");
  const handedOver = results.filter((result) => result.kind === "handover").map((result) => result.id);
  assert.deepEqual(handedOver, ["q26", "q36", "a2-40", "b"], "🔴 a placed question is answered: only the two questions about an amount of pay and the two hand-overs his flows are built to make reach the owner");
  assert.deepEqual(
    results.filter((result) => result.verdict !== "as_expected").map((result) => `${result.id}: ${result.verdict} (${result.key})`),
    [],
    "every one of his questions gets the page or everyday answer that covers it",
  );
  assert.equal(results.find((result) => result.id === "c")?.key, "leave_link", "a NEW question after Still not working is answered, not handed over");
  assert.equal(results.find((result) => result.id === "b")?.steps.at(-1)?.notices[0]?.reason, "still_stuck", "the same problem after the page did not work is the owner's, with what they said");
  assert.deepEqual(results.flatMap((result) => result.ruleProblems.map((problem) => `${result.id}: ${problem}`)), [], "nothing a page or an everyday answer says names tracking, a deduction, an amount or a password");

  // The runner itself calls it a rule break when a message read surely as a private matter is answered.
  const privateStep = (notices: Array<{ kind: "handover"; reason: "private_matter" }>) => [
    { keys: ["payslip_link"], labels: [label("What is my net salary this month?", null, 0, { confident: true, intent: "private_matter", page: null, reason: null })], notices, outcome: "answered", sent: [], step: "typed" },
  ];
  assert.deepEqual(supportReplyRuleProblems(privateStep([]), "What is my net salary this month?"), ["a private matter was answered instead of handed to the owner"], "🔴 the question test reports a private matter that was answered");
  assert.deepEqual(supportReplyRuleProblems(privateStep([{ kind: "handover", reason: "private_matter" }]), "What is my net salary this month?"), []);

  // And a first message the label step could not read at all is asked about again, never handed over.
  const unread = await runSupportQuestionTest({
    answers: [],
    approvals,
    only: SUPPORT_TEST_QUESTIONS.map((_text, index) => `q${index + 1}`),
    understand: async (message, topic, pages) => ({ label: label(message, topic, pages.length, null), understanding: null }),
  });
  assert.equal(unread.length, 40);
  assert.deepEqual(unread.filter((result) => result.kind === "handover").map((result) => result.id), [], "🔴 one unread first message never loops to the owner: the person is shown the menu");
  assert.ok(unread.every((result) => result.key === "menu_unclear"));

  // The real model's mislabel of 7 Dec 2026 (PR 988): the sales questions read as the leave balance WITH the Sales
  // vs Target page named. The desk now sends the page; a real leave question naming the leave page keeps its balance.
  const misread: SupportTestUnderstand = async (message, topic, pages) => {
    const key = message === SUPPORT_TEST_QUESTIONS[2] || message === SUPPORT_TEST_QUESTIONS[3] ? "leave_report" : "sales_vs_target";
    const page = pages.some((offered) => offered.ref.kind === "guide" && offered.ref.key === key) ? { key, kind: "guide" as const } : null;
    const understanding: SupportUnderstanding = { confident: true, intent: "leave_balance", page, reason: null };
    return { label: label(message, topic, pages.length, understanding), understanding };
  };
  const sales = await runSupportQuestionTest({ answers: [], approvals, only: ["q3", "q4", "q21", "q22"], understand: misread });
  assert.deepEqual(
    Object.fromEntries(sales.map((result) => [result.id, result.key])),
    { q21: "guide_sales_vs_target", q22: "guide_sales_vs_target", q3: "leave_link", q4: "leave_link" },
    "🔴 a sales question the model reads as the leave balance, with the sales page named, is sent Read your Sales vs Target — and a real leave question naming the leave page still gets the link to the leave report",
  );
}

/**
 * Sales vs Target and the Monthly Closing offer each other as a button (owner, 8 Dec 2026, on question 22,
 * "مبيعاتي الشهر ده فين" — where are my sales this month: "MONTHLY CLOSING & SALES VS TARGET"). Each is shown
 * under the other in its own approved title, above the usual three buttons, and only while it is live.
 */
async function testTheTwoSalesPagesOfferEachOther() {
  const approveAll = (world: World) => {
    for (const page of SUPPORT_GUIDES) world.approvals.set(page.key, { bodyAr: null, bodyEn: null, fingerprint: supportGuideFingerprint(page) });
  };
  const taps = (world: World) => lastSent(world).buttons?.map((row) => row.map((button) => (button.kind === "tap" ? button.data : "link")));
  const salesPage = findSupportGuide("sales_vs_target")!;
  const closingPage = findSupportGuide("monthly_closing")!;

  // The reading question 22 gets when the model names a page: leave balance, the Sales vs Target page, sure.
  const world = makeWorld();
  approveAll(world);
  world.understanding = { confident: true, intent: "leave_balance", page: { key: "sales_vs_target", kind: "guide" }, reason: null };
  assert.equal(await handleSupportBotUpdate(said("مبيعاتي الشهر ده فين"), world.ports), "answered");
  assert.equal(botKeys(world).at(-1), "guide_sales_vs_target", "the page outranks the leave-balance topic");
  assert.deepEqual(taps(world), [["g:monthly_closing"], ["a:solved"], ["a:stuck"], ["a:owner"]], "🔴 the Monthly Closing is one tap away, above the usual three buttons");
  assert.equal(lastSent(world).buttons?.[0]?.[0]?.label, closingPage.title.ar, "in the Monthly Closing page's own approved title, in the language she wrote in");
  // Pressed, it sends the Monthly Closing, with Sales vs Target one tap away under it.
  assert.equal(await handleSupportBotUpdate(tapped("g:monthly_closing"), world.ports), "answered");
  assert.equal(botKeys(world).at(-1), "guide_monthly_closing");
  assert.deepEqual(taps(world), [["g:sales_vs_target"], ["a:solved"], ["a:stuck"], ["a:owner"]], "🔴 and the Monthly Closing offers Sales vs Target");
  assert.equal(lastSent(world).buttons?.[0]?.[0]?.label, salesPage.title.ar);

  // In English, from "Where do I see my sales vs target?".
  const inEnglish = makeWorld();
  approveAll(inEnglish);
  inEnglish.understanding = { confident: true, intent: "other", page: { key: "sales_vs_target", kind: "guide" }, reason: null };
  assert.equal(await handleSupportBotUpdate(said("Where do I see my sales vs target?"), inEnglish.ports), "answered");
  assert.equal(lastSent(inEnglish).buttons?.[0]?.[0]?.label, closingPage.title.en);

  // The companion is offered only while it is live: withdrawn, Sales vs Target is sent with the usual three.
  const withdrawn = makeWorld();
  approveAll(withdrawn);
  withdrawn.approvals.delete("monthly_closing");
  withdrawn.understanding = { confident: true, intent: "other", page: { key: "sales_vs_target", kind: "guide" }, reason: null };
  assert.equal(await handleSupportBotUpdate(said("Where do I see my sales vs target?"), withdrawn.ports), "answered");
  assert.equal(botKeys(withdrawn).at(-1), "guide_sales_vs_target");
  assert.deepEqual(taps(withdrawn), [["a:solved"], ["a:stuck"], ["a:owner"]], "🔴 a page he withdrew is never offered as a button");

  // A page with no companion keeps the usual three.
  const plain = makeWorld();
  approveAll(plain);
  plain.understanding = { confident: true, intent: "how_to", page: { key: "crm_visit", kind: "guide" }, reason: null };
  assert.equal(await handleSupportBotUpdate(said("How do I record a visit?"), plain.ports), "answered");
  assert.deepEqual(taps(plain), [["a:solved"], ["a:stuck"], ["a:owner"]]);
}

// A reply Telegram did not take is KEPT AS IT WAS OFFERED, so the watch can offer it again (owner, 8 Dec 2026:
// "make Phoenix Support send a lost reply again later"; resend.ts). The desk keeps it only when the failure is
// one that can clear by itself, and it keeps the words AND the buttons the person would have had.
async function testALostReplyIsKeptAsItWasOffered() {
  const asking = async (answer: (count: number) => Awaited<ReturnType<World["ports"]["send"]>>) => {
    const world = makeWorld();
    world.understanding = { confident: true, intent: "leave_balance", reason: null };
    world.ports.send = async (input) => {
      world.sent.push(input);
      return answer(world.sent.length);
    };
    assert.equal(await handleSupportBotUpdate(said("How many leave days do I have?"), world.ports), "answered");
    return { kept: world.messages.filter((message) => message.author === "bot"), world };
  };

  const lost = await asking(() => ({ error: "Too Many Requests: retry after 30", mayPass: true, ok: false }));
  assert.equal(lost.kept.length, 1);
  assert.equal(lost.kept[0]!.sendError, "Too Many Requests: retry after 30", "the thread says it did not arrive");
  assert.deepEqual(
    lost.kept[0]!.resend,
    { buttons: lastSent(lost.world).buttons, kind: "turn", text: lastSent(lost.world).text, until: new Date(START + 60 * 60_000).toISOString() },
    "🔴 a reply Telegram did not take is kept exactly as it was offered — the words and the buttons — to be offered again for one hour",
  );
  assert.equal(lost.kept[0]!.resend!.buttons!.length, 3, "control: this answer has its three buttons");

  const blocked = await asking(() => ({ error: "Forbidden: bot was blocked by the user", ok: false }));
  assert.equal(blocked.kept[0]!.sendError, "Forbidden: bot was blocked by the user");
  assert.ok(!("resend" in blocked.kept[0]!), "🔴 a refusal that would only come back the same is never kept to be sent again");

  const arrived = await asking((count) => ({ messageId: String(count), ok: true }));
  assert.ok(!("resend" in arrived.kept[0]!), "a reply that arrived owes nothing");
}

// ── The assistant (owner, 9 Dec 2026) ──
// "The bot ask him what the problem you are facing … I cannot validate Dr. Muhammad Morsi … and then the bot go
// with him step by step, click by click, with links." And "Also for managers": the published closing.

const LIST_LINK = `${PHOENIX}/employee-portals/field-crm/list`;
const MORSI = { appSays: null, id: "cust-morsi", link: `${LIST_LINK}?validate=42&name=Dr.%20Mohamed%20Morsi`, listType: "AM" as const, name: "Dr. Mohamed Morsi", status: "Not validated yet (under To validate)", where: "Doctor" };

/** Gives the desk an assistant that answers from `answers`, in order; null = it could not write one. */
function withAssistant(world: World, answers: Array<SupportAssistantAnswer | null>, options: { listReadable?: boolean; manager?: boolean; rep?: boolean } = {}): SupportAssistantInput[] {
  const asked: SupportAssistantInput[] = [];
  world.ports.assistant = {
    async canAskClosing(hrId) {
      world.log.push(`closing?:${hrId}`);
      return options.manager === true;
    },
    async closingFacts(hrId) {
      world.log.push(`read:closing:${hrId}`);
      return { lines: ["CNS · November 2026 · total: sales EGP 1,000, target EGP 2,000, achievement 50.0%"], link: `${PHOENIX}/employee-portals/monthly-closing`, readable: true, scope: "your own team's areas" };
    },
    async findCustomers(hrId) {
      world.log.push(`read:list:${hrId}`);
      return options.listReadable === false ? { matches: [], readable: false } : { matches: [MORSI], readable: true };
    },
    validationLink: () => LIST_LINK,
    async canUseGuide(hrId) {
      world.log.push(`guide?:${hrId}`);
      return options.rep === true;
    },
    pageLink: (path) => `${PHOENIX}${path}`,
    async write(input) {
      world.log.push("assistant:write");
      asked.push(structuredClone(input));
      return answers.length > 0 ? answers.shift()! : null;
    },
  };
  return asked;
}

async function testTheAssistantWalksAValidation() {
  const world = makeWorld();
  const asked = withAssistant(world, [
    { customerId: "cust-morsi", kind: "reply", solved: false, text: `I found Dr. Mohamed Morsi on your List. Open him here: ${MORSI.link} — what do you see on the screen?` },
    { customerId: null, kind: "reply", solved: false, text: "Good. Now press “Take photo” and take the clinic's sign." },
    { customerId: null, kind: "reply", solved: true, text: "Done — he shows Validated now." },
  ]);
  world.understanding = { confident: true, intent: "validation_other", reason: null };
  assert.equal(await handleSupportBotUpdate(said("I cannot validate Dr. Muhammad Morsi"), world.ports), "answered");
  assert.equal(world.understood.length, 1, "the first message is still labelled: that is how the desk knows it is about validating");
  assert.ok(world.log.includes("read:list:E-1"), "the rep's OWN list is read, by the HR ID the desk proved — never one typed");
  assert.equal(lastSent(world).text, asked[0] && `I found Dr. Mohamed Morsi on your List. Open him here: ${MORSI.link} — what do you see on the screen?`, "Claude's checked reply is what the rep reads");
  assert.equal(lastSent(world).buttons, null);
  assert.equal(botKeys(world).at(-1), "assistant", "kept on the thread under its own key");
  const open = world.conversations[0]!;
  assert.equal(open.coach.stage, "assistant");
  assert.equal(open.coach.customerName, "Dr. Mohamed Morsi", "the customer it found is the ticket's customer");
  assert.equal(asked[0]!.state.history.at(-1)?.text, "I cannot validate Dr. Muhammad Morsi");
  assert.equal(asked[0]!.facts.mode, "validation");
  assert.ok(!JSON.stringify(asked[0]).includes("E-1"), "no HR ID reaches the model");

  assert.equal(await handleSupportBotUpdate(said("it says Not validated yet"), world.ports), "answered");
  assert.equal(world.understood.length, 1, "inside the conversation the label step is not asked again: Claude reads it with the thread");
  assert.deepEqual(asked[1]!.state.history.map((line) => line.who), ["person", "bot", "person"], "the whole thread goes with each message");
  assert.equal(asked[1]!.state.customerId, "cust-morsi");

  assert.equal(await handleSupportBotUpdate(said("done, it worked"), world.ports), "closed");
  assert.equal(world.conversations[0]!.status, "closed");
  assert.equal(world.conversations[0]!.solved, true, "solved by the rep's own word, through Claude");
  assert.equal(world.notices.length, 0, "the owner is not disturbed by a walk that worked");
}

async function testTheAssistantHandsOverThroughTheDesk() {
  // A private matter: saved as the owner's FIRST, then the fixed text — never Claude's own sentence.
  const pay = makeWorld();
  withAssistant(pay, [{ customerId: null, kind: "handover", reason: "private_matter" }]);
  pay.understanding = { confident: true, intent: "validation_other", reason: null };
  assert.equal(await handleSupportBotUpdate(said("I cannot validate and they took money from my salary"), pay.ports), "handed_over");
  const saved = pay.log.indexOf("update:handed_over");
  const told = pay.log.lastIndexOf("send");
  assert.ok(saved >= 0 && saved < told, "🔴 the hand-over is saved before the person is told");
  assert.equal(pay.conversations[0]!.handoverReason, "private_matter");
  assert.equal(botKeys(pay).at(-1), "handover_done", "the fixed text says it is with the owner");
  assert.deepEqual(pay.notices.map((notice) => notice.reason), ["private_matter"]);

  // No answer it was allowed to send: the owner, under its own reason.
  const silent = makeWorld();
  withAssistant(silent, [null]);
  silent.understanding = { confident: true, intent: "validation_again", reason: null };
  assert.equal(await handleSupportBotUpdate(said("validate again keeps coming back"), silent.ports), "handed_over");
  assert.equal(silent.conversations[0]!.handoverReason, "assistant_no_reply");
  assert.ok(!silent.messages.some((message) => message.wordingKey === "assistant"), "nothing Claude wrote was sent");

  // A building with no sign: the owner's own reason, and the customer stays his.
  const noSign = makeWorld();
  withAssistant(noSign, [{ customerId: "cust-morsi", kind: "handover", reason: "building_no_sign" }]);
  noSign.understanding = { confident: true, intent: "validation_nosign", reason: null };
  await handleSupportBotUpdate(said("Dr Mohamed Morsi's building has no sign"), noSign.ports);
  assert.equal(noSign.conversations[0]!.handoverReason, "building_no_sign");
  assert.equal(noSign.conversations[0]!.coach.customerName, "Dr. Mohamed Morsi");
  assert.equal(botKeys(noSign).at(-1), "handover_done_customer");

  // A walk that never ends goes to the owner whole.
  const long = makeWorld();
  withAssistant(long, Array.from({ length: 20 }, () => ({ customerId: null, kind: "reply" as const, solved: false, text: "Try the next step." })));
  long.understanding = { confident: true, intent: "validation_steps", reason: null };
  let outcome = await handleSupportBotUpdate(said("how do I validate"), long.ports);
  for (let index = 0; index < 20 && outcome !== "handed_over"; index += 1) outcome = await handleSupportBotUpdate(said("still not working"), long.ports);
  assert.equal(outcome, "handed_over");
  assert.equal(long.conversations[0]!.handoverReason, "still_stuck");
  assert.equal(long.messages.filter((message) => message.wordingKey === "assistant").length, 14, "fourteen replies, then the owner");

  // A button in the middle of the conversation leaves it for the coach's menus.
  const tap = makeWorld();
  withAssistant(tap, [{ customerId: null, kind: "reply", solved: false, text: "Which customer is it?" }]);
  tap.understanding = { confident: true, intent: "validation_other", reason: null };
  await handleSupportBotUpdate(said("validation problem"), tap.ports);
  await handleSupportBotUpdate(tapped(encodeSupportTap({ item: "validation", kind: "menu" })), tap.ports);
  assert.equal(tap.conversations[0]!.coach.stage, "chatting");
  assert.equal(tap.conversations[0]!.coach.assistant, null);
}

async function testTheAssistantStaysInItsLane() {
  // A private matter, a person and the person's own pay stay with the fixed texts — the assistant is never asked.
  for (const intent of ["private_matter", "talk_to_owner", "payslip"] as const) {
    const world = makeWorld();
    withAssistant(world, [{ customerId: null, kind: "reply", solved: false, text: "should never be sent" }], { manager: true });
    world.understanding = { confident: true, intent, reason: null };
    await handleSupportBotUpdate(said("What were my sales and my salary deduction?"), world.ports);
    assert.ok(!world.log.includes("assistant:write"), `${intent} never reaches the assistant`);
  }

  // A closing question from somebody who is not a manager: the old answer, and no figure is read.
  const rep = makeWorld();
  withAssistant(rep, [{ customerId: null, kind: "reply", solved: false, text: "should never be sent" }]);
  rep.understanding = { confident: true, intent: "how_to", reason: null };
  await handleSupportBotUpdate(said("What were the sales in November?"), rep.ports);
  assert.ok(rep.log.includes("closing?:E-1"));
  assert.ok(!rep.log.some((entry) => entry.startsWith("read:closing")), "🔴 a rep's question reads no closing at all");
  assert.ok(!rep.log.includes("assistant:write"));

  // A manager: answered from his own published closing.
  const manager = makeWorld();
  const asked = withAssistant(manager, [{ customerId: null, kind: "reply", solved: false, text: `Your team reached 50.0% in November 2026. More: ${PHOENIX}/employee-portals/monthly-closing` }], { manager: true });
  manager.understanding = { confident: true, intent: "how_to", reason: null };
  assert.equal(await handleSupportBotUpdate(said("What was my team's achievement in November?"), manager.ports), "answered");
  assert.ok(manager.log.includes("read:closing:E-1"));
  assert.equal(asked[0]!.facts.mode, "closing");
  assert.ok(lastSent(manager).text.includes("50.0%"));

  // Words about validating with no label step behind them (it failed): the coach as before.
  const unread = makeWorld();
  withAssistant(unread, [{ customerId: null, kind: "reply", solved: false, text: "should never be sent" }]);
  unread.understanding = null;
  await handleSupportBotUpdate(said("validation"), unread.ports);
  assert.ok(!unread.log.includes("assistant:write"));
}

// "Either you answer him, or you help him, or you guide him, and the last thing, you make him talk to Omar Gawish."
async function testTheAssistantGuidesARepThroughAnyPage() {
  const plan = findSupportGuide("crm_plan")!;
  const approve = (world: World, key: string) => {
    const guide = findSupportGuide(key)!;
    world.approvals.set(key, { bodyAr: null, bodyEn: null, fingerprint: supportGuideFingerprint(guide) });
  };

  // A rep's "how do I …": walked through the approved page, one step at a time, with its link.
  const world = makeWorld();
  approve(world, "crm_plan");
  approve(world, "vacancies"); // a manager's page: never handed to the assistant for a rep
  const planLink = `${PHOENIX}${plan.path}`;
  const asked = withAssistant(world, [{ customerId: null, kind: "reply", solved: false, text: `Open your Plan here:
${planLink}
Which week do you see at the top?` }], { rep: true });
  world.understanding = { confident: true, intent: "how_to", page: { key: "crm_plan", kind: "guide" }, reason: null };
  assert.equal(await handleSupportBotUpdate(said("How do I send my plan for next week?"), world.ports), "answered");
  assert.ok(world.log.includes("guide?:E-1"));
  assert.equal(asked[0]!.facts.mode, "guide");
  const pages = asked[0]!.facts.mode === "guide" ? asked[0]!.facts.pages : [];
  assert.deepEqual(pages.map((page) => page.key), ["crm_plan"], "🔴 only the pages the owner approved for a rep — never a manager's page, never one waiting for him");
  assert.equal(pages[0]!.link, planLink);
  assert.ok(pages[0]!.page.includes(planLink), "the page is handed over with its address filled in");
  assert.equal(world.conversations[0]!.coach.stage, "assistant", "the next message is answered by the guide too");
  assert.ok(lastSent(world).text.includes(planLink));

  // A page that cannot answer it: Omar Gawish, saved first, then the fixed text.
  const stuck = makeWorld();
  approve(stuck, "crm_plan");
  withAssistant(stuck, [{ customerId: null, kind: "handover", reason: "unsolved" }], { rep: true });
  stuck.understanding = { confident: true, intent: "other", reason: null };
  await handleSupportBotUpdate(said("My tablet screen is cracked, what do I do?"), stuck.ports);
  assert.equal(stuck.conversations[0]!.status, "handed_over");
  assert.equal(stuck.conversations[0]!.handoverReason, "other_topic");

  // A validation question asked as a general one: the validation walk takes it, with the rep's own List.
  const validate = makeWorld();
  approve(validate, "crm_list");
  const walked = withAssistant(validate, [{ customerId: null, kind: "handover", reason: "start_validation" }, { customerId: "cust-morsi", kind: "reply", solved: false, text: "I found Dr. Mohamed Morsi on your List. Are you at the clinic now?" }], { rep: true });
  validate.understanding = { confident: true, intent: "other", reason: null };
  assert.equal(await handleSupportBotUpdate(said("Morsi's clinic won't go through"), validate.ports), "answered");
  assert.deepEqual(walked.map((input) => input.facts.mode), ["guide", "validation"]);
  assert.ok(validate.log.includes("read:list:E-1"));
  assert.equal(lastSent(validate).text, "I found Dr. Mohamed Morsi on your List. Are you at the clinic now?");

  // Not a rep, or no page approved for a rep: the fixed texts as before, and nothing is written.
  const manager = makeWorld();
  approve(manager, "crm_plan");
  withAssistant(manager, [{ customerId: null, kind: "reply", solved: false, text: "should never be sent" }]);
  manager.understanding = { confident: true, intent: "how_to", reason: null };
  await handleSupportBotUpdate(said("How do I plan my week?"), manager.ports);
  assert.ok(!manager.log.includes("assistant:write"), "a person who is not a rep keeps the fixed texts");
  const none = makeWorld();
  withAssistant(none, [{ customerId: null, kind: "reply", solved: false, text: "should never be sent" }], { rep: true });
  none.understanding = { confident: true, intent: "how_to", reason: null };
  await handleSupportBotUpdate(said("How do I plan my week?"), none.ports);
  assert.ok(!none.log.includes("assistant:write"), "🔴 with no approved page there is nothing the assistant may say");

  // An answer the owner saved himself is sent as he wrote it.
  const saved = makeWorld();
  approve(saved, "crm_plan");
  withAssistant(saved, [{ customerId: null, kind: "reply", solved: false, text: "should never be sent" }], { rep: true });
  saved.understanding = { confident: true, intent: "other", page: { id: "answer-1", kind: "answer" }, reason: null };
  await handleSupportBotUpdate(said("Where is the new car policy?"), saved.ports);
  assert.ok(!saved.log.includes("assistant:write"), "the owner's own saved answer wins");
}

async function testGetHelpOpensTheAssistant() {
  const world = makeWorld();
  const asked = withAssistant(world, [{ customerId: "cust-morsi", kind: "reply", solved: false, text: "Let's validate Dr. Mohamed Morsi together. Are you at the clinic now?" }]);
  const context: SupportHelpContext = { customerId: "cust-morsi", customerName: "Dr. Mohamed Morsi", listType: "AM", reason: "no_signboard", step: null, topic: "validation" };
  world.links.set("help", { context, hrId: "E-1", loginId: "mona" });
  assert.equal(await handleSupportBotUpdate(commanded("start", "help"), world.ports), "answered");
  assert.equal(asked[0]!.state.history[0]!.text, supportHelpLine(context), "the press is told to Claude as a sentence naming the customer and the notice");
  assert.ok(supportHelpLine(context).includes("Dr. Mohamed Morsi") && supportHelpLine(context).includes("no_signboard"));
  assert.equal(world.conversations[0]!.coach.stage, "assistant");
  assert.equal(lastSent(world).text, "Let's validate Dr. Mohamed Morsi together. Are you at the clinic now?");
}

async function testAnHrIdAmongTheLinkedOnesIsAccepted() {
  // "HR ID + quick check": a Telegram two people linked, and the HR ID typed is one of them.
  const shared = makeWorld({ known: false });
  shared.notificationHrIds.set(CHAT, ["E-1", "E-2"]);
  assert.equal(await handleSupportBotUpdate(said("e1"), shared.ports), "answered");
  assert.equal(shared.identities.get(CHAT)?.hrId, "E-1", "the HR ID typed picks one of the two this Telegram already proved");
  assert.equal(lastSent(shared).text, english("connected", { firstName: "Mona" }), "greeted, and asked what the problem is");
  assert.ok(!shared.log.some((entry) => entry.startsWith("code:")), "no code was needed");

  // One that is NOT linked to this Telegram proves nothing: the emailed code.
  const other = makeWorld({ known: false });
  other.notificationHrIds.set(CHAT, ["E-1", "E-2"]);
  assert.equal(await handleSupportBotUpdate(said("E-9"), other.ports), "unidentified");
  assert.equal(other.identities.size, 0);
  assert.deepEqual(other.codes.asked, [{ chatId: CHAT, identifier: "E-9" }], "it only chooses which mailbox gets a code");
}

export async function runSupportBotDeskTests(): Promise<void> {
  await testTheAssistantWalksAValidation();
  await testTheAssistantHandsOverThroughTheDesk();
  await testTheAssistantStaysInItsLane();
  await testTheAssistantGuidesARepThroughAnyPage();
  await testGetHelpOpensTheAssistant();
  await testAnHrIdAmongTheLinkedOnesIsAccepted();
  await testTheOwnersQuestionsAreAnsweredWhenTheirPageIsNamed();
  await testTheTwoSalesPagesOfferEachOther();
  await testGroupsAndThrottle();
  await testWhoIsWriting();
  await testTheEmailedCode();
  await testWhatTheBotAnswersByItself();
  await testGuidePagesAndSavedAnswers();
  await testASurePageOutranksTheLeaveBalanceTopic();
  await testTheOwnersOwnChat();
  await testNoSignboardReachesTheOwner();
  await testValidatedButStillNotValidatedReachesTheOwner();
  await testAListOfStuckCustomersReachesTheOwnerWhole();
  await testOtherRoutesToTheOwner();
  await testTicketsDoNotLeakOrLinger();
  await testVoiceAndLanguage();
  await testPicturesAreReadAndNeverRepeated();
  await testFailureIsNeverAFalseComfort();
  await testAPersonCorrectsTheirOwnRecord();
  await testALostReplyIsKeptAsItWasOffered();
}
