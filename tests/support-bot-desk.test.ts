import assert from "node:assert/strict";

import type { SupportUnderstanding } from "../src/lib/support-bot/coach.ts";
import { handleSupportBotFailure, handleSupportBotUpdate, type SupportDeskPorts, type SupportOwnerNotice } from "../src/lib/support-bot/desk.ts";
import { formatSupportTicket, supportHandoverLabel, type SupportBotLanguage, type SupportHelpContext } from "../src/lib/support-bot/rules.ts";
import type { SupportConversation, SupportConversationPatch, SupportIdentity, SupportMessageDraft, SupportPerson } from "../src/lib/support-bot/store.ts";
import type { SupportBotSendInput } from "../src/lib/support-bot/telegram-api.ts";
import type { SupportBotCommand, SupportBotUpdate } from "../src/lib/support-bot/telegram-update.ts";
import { renderSupportWording, renderSupportWordingBilingual, type SupportWordingKey } from "../src/lib/support-bot/wording.ts";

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
// ─────────────────────────────────────────────────────────────────────────────

const CHAT = "501";
const CONNECT_URL = "https://phoenix.example.test/api/support-bot/connect";
const NO_OVERRIDES = new Map<string, string>();
const START = Date.parse("2026-12-05T10:00:00.000Z");
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

type Link = { context: SupportHelpContext | null; hrId: string; loginId: string | null };

type World = {
  connectUrl: string | null;
  conversations: SupportConversation[];
  failNotify: boolean;
  failUpdate: boolean;
  identities: Map<string, SupportIdentity>;
  links: Map<string, Link>;
  /** Everything the desk did through its ports, in order. */
  log: string[];
  messages: SupportMessageDraft[];
  notices: SupportOwnerNotice[];
  notificationHrIds: Map<string, string[]>;
  now: number;
  patches: Array<{ id: string; patch: SupportConversationPatch }>;
  people: Map<string, SupportPerson>;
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
    chatId: values.chatId,
    closedAt: null,
    coach: { customerId: null, customerName: null, heard: false, lastGuide: null, listType: null, pendingReason: null, reason: null, stage: "chatting", step: null, topic: null, unclearCount: 0 },
    createdAt: at,
    followUpAckAt: null,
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
    connectUrl: CONNECT_URL,
    conversations: [],
    failNotify: false,
    failUpdate: false,
    identities: new Map(),
    links: new Map(),
    log: [],
    messages: [],
    notices: [],
    notificationHrIds: new Map(),
    now: START,
    patches: [],
    people: new Map([["E-1", MONA]]),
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
    async recordMessage(draft) {
      world.log.push(`record:${draft.author}:${draft.wordingKey ?? draft.kind}`);
      world.messages.push(draft);
    },
    async saveIdentity(identity) {
      world.log.push(`saveIdentity:${identity.linkedVia}`);
      world.identities.set(identity.chatId, identity);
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
    async understand(message) {
      world.log.push("understand");
      world.understood.push(message);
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
  return { chatId, firstName: "Mona", fromId: privateChat ? chatId : "777", isPrivate: privateChat, languageHint: null, messageId: "1", updateId: nextUpdateId, username: null };
}
const said = (text: string, chatId?: string): SupportBotUpdate => ({ ...base(chatId), kind: "text", text });
const tapped = (data: string, chatId?: string): SupportBotUpdate => ({ ...base(chatId), callbackQueryId: "cb-1", data, kind: "tap" });
const commanded = (command: SupportBotCommand, argument: string | null = null, chatId?: string): SupportBotUpdate => ({ ...base(chatId), argument, command, kind: "command" });
const voiced = (): SupportBotUpdate => ({ ...base(), durationSeconds: 4, fileId: "voice-file", kind: "voice", mimeType: "audio/ogg" });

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
    stranger.sent[0]!.buttons?.map((row) => row.map((button) => (button.kind === "link" ? button.url : "tap"))),
    [[CONNECT_URL]],
    "with one button, and it opens the signed-in Phoenix address",
  );

  const noAddress = makeWorld({ known: false });
  noAddress.connectUrl = null;
  await handleSupportBotUpdate(said("hello"), noAddress.ports);
  assert.equal(noAddress.sent[0]!.buttons, null, "with no app address there is no button — never a dead link");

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
  world.now += 5 * MINUTE;
  assert.equal(await handleSupportBotUpdate(said("Any news?"), world.ports), "follow_up");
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

async function testOtherRoutesToTheOwner() {
  // Not placed twice: handed over with everything said, never a third guess.
  const unclear = makeWorld();
  unclear.understanding = { confident: false, intent: "validation_name", reason: null };
  assert.equal(await handleSupportBotUpdate(said("it does not work"), unclear.ports), "answered");
  assert.equal(botKeys(unclear).at(-1), "menu_unclear", "🔴 a reading the model itself was not sure of is never acted on: buttons instead");
  assert.equal(await handleSupportBotUpdate(said("still the same thing"), unclear.ports), "handed_over");
  assert.equal(unclear.conversations[0]!.handoverReason, "unclear");
  assert.equal(unclear.notices.length, 1);

  // Phase 1 guides validation only: anything else, in the person's own words, is the owner's.
  const other = makeWorld();
  other.understanding = { confident: true, intent: "other", reason: null };
  assert.equal(await handleSupportBotUpdate(said("My leave balance looks wrong"), other.ports), "handed_over");
  assert.equal(other.conversations[0]!.handoverReason, "other_topic");
  assert.ok(other.conversations[0]!.summary?.includes("My leave balance looks wrong"));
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

export async function runSupportBotDeskTests(): Promise<void> {
  await testGroupsAndThrottle();
  await testWhoIsWriting();
  await testNoSignboardReachesTheOwner();
  await testOtherRoutesToTheOwner();
  await testTicketsDoNotLeakOrLinger();
  await testVoiceAndLanguage();
  await testFailureIsNeverAFalseComfort();
}
