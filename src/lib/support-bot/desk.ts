// Phoenix Support — the desk: one Telegram update in, the replies out.
//
// This file decides WHO is writing, WHICH ticket the message belongs to, and what happens to that ticket.
// WHAT to say is the coach's (coach.ts) and the words are the catalogue's (wording.ts). Everything it
// touches outside itself comes through `SupportDeskPorts`, so the whole desk runs in a test with no
// database, no Telegram and no model (tests/support-bot-desk.test.ts).
//
// THE ORDER IS THE SAFETY:
//   1. Not a private chat → one line, and nobody is identified (telegram-update.ts explains why).
//   2. Who is it → a one-time link from Phoenix, else the identity already saved, else the SAME Telegram
//      on the notification bot when it belongs to exactly one person. Anything else is asked to confirm in
//      Phoenix — or, for somebody who cannot open Phoenix at all, by a six-digit code this desk emails to
//      the work address on that person's record (identity-code.ts). An HR ID or an address typed here only
//      chooses the mailbox; it never decides who somebody is, and the bot never asks for a password.
//   3. Is their account still active → asked on every message (store.ts, `loadSupportPerson`).
//   4. Is it the owner (or the stand-in he named) pressing one of HIS buttons or typing a reply → his
//      console deals with it (console.ts), and it is never read as an employee's message.
//   5. Only then is a word of theirs read, recorded or answered.

import { hrIdsMatch } from "@/lib/hr-id";
import {
  SUPPORT_ASSISTANT_TURNS_MAX,
  initialSupportAssistant,
  supportAssistantRemember,
  supportValidationGuide,
  type SupportAssistantFacts,
  type SupportAssistantHandoverReason,
  type SupportAssistantMode,
  type SupportAssistantPorts,
  type SupportAssistantState,
} from "@/lib/support-bot/assistant";
import { supportAsksAboutClosing } from "@/lib/support-bot/assistant-closing";
import { supportRepGuideFacts } from "@/lib/support-bot/assistant-guide";
import {
  SUPPORT_MAIN_MENU,
  coachFixResolve,
  coachResolve,
  coachStep,
  initialCoachState,
  supportDetailsAreLabelled,
  type CoachButton,
  type CoachEvent,
  type CoachReply,
  type CoachState,
  type SupportFacts,
  type SupportFixResult,
  type SupportLookup,
  type SupportUnderstanding,
} from "@/lib/support-bot/coach";
import { parseSupportFixAnswer, type SupportFixValue } from "@/lib/support-bot/fix-rules";
import { findSupportGuide, liveSupportGuides, renderSupportGuide, type SupportGuideApprovals } from "@/lib/support-bot/guides";
import type { SupportIdentityCodes } from "@/lib/support-bot/identity-code";
import {
  SUPPORT_FOLLOW_UP_ACK_MINUTES,
  SUPPORT_FOLLOW_UP_HOURS,
  SUPPORT_HANDOVER_REASONS,
  SUPPORT_IDENTITY_CODE_MINUTES,
  SUPPORT_IDENTITY_CODE_TAP,
  SUPPORT_IDLE_HOURS,
  SUPPORT_OWNER_NOTICE_MINUTES,
  decodeSupportTap,
  detectSupportLanguage,
  encodeSupportTap,
  formatSupportTicket,
  handoverLeavesCustomerWithOwner,
  parseSupportIdentityClaim,
  supportHandoverSummary,
  supportPreviewLine,
  supportResendPlan,
  type SupportBotLanguage,
  type SupportFixField,
  type SupportHandoverReason,
  type SupportHelpContext,
  type SupportTap,
} from "@/lib/support-bot/rules";
import type {
  SupportConversation,
  SupportConversationDraft,
  SupportConversationPatch,
  SupportIdentity,
  SupportMessageDraft,
  SupportPerson,
} from "@/lib/support-bot/store";
import { supportPictureLine, supportPictureNote, supportPictureWords, type SupportPictureReading } from "@/lib/support-bot/picture";
import type { SupportSelfServicePorts } from "@/lib/support-bot/self-service";
import type { SupportBotSendInput, SupportBotSendResult } from "@/lib/support-bot/telegram-api";
import type { SupportBotCommand, SupportBotUpdate } from "@/lib/support-bot/telegram-update";
import type { SupportOfferedPage } from "@/lib/support-bot/understanding";
import {
  isSupportWordingKey,
  renderSupportWording,
  renderSupportWordingBilingual,
  type SupportWordingKey,
  type SupportWordingOverrides,
} from "@/lib/support-bot/wording";

/** What the owner is told. `summary` is already in his words (rules.ts, `supportHandoverSummary`). */
export type SupportOwnerNotice = {
  conversationId: string;
  hrId: string;
  kind: "follow_up" | "handover";
  personName: string | null;
  reason: SupportHandoverReason | null;
  summary: string;
  ticketNumber: number;
};

/** A correction somebody asked for on their own record, as the desk hands it on to be saved for the owner. */
export type SupportFixProposal = {
  chatId: string;
  conversationId: string;
  field: SupportFixField;
  language: SupportBotLanguage;
  person: SupportPerson;
  value: SupportFixValue;
};

/** An answer the owner saved, as the desk needs it: what it answers, and what he said. */
export type SupportDeskAnswer = { answerText: string; id: string; question: string; timesSent: number };

export type SupportDeskPorts = {
  /**
   * The assistant (owner, 9 Dec 2026): Claude writes the replies of a validation walk or a manager's closing
   * question, from what Phoenix reads for it. Optional so a desk with nothing behind it (an older test) keeps the
   * coach's fixed texts.
   */
  assistant?: SupportAssistantPorts;
  /** Stops the spinner on a pressed button. Never throws. */
  answerTap(callbackQueryId: string): Promise<void>;
  /** False when this chat has written more than a person plausibly would; the update is then dropped. */
  claimThrottle(chatId: string): Promise<boolean>;
  /** The signed-in Phoenix address that connects a person, or null when the app's own address is unknown. */
  connectUrl(): string | null;
  consumeHelpLink(token: string, chatId: string): Promise<{ context: SupportHelpContext | null; hrId: string; loginId: string | null } | null>;
  /** Counts one more time a saved answer was sent. Best effort; never throws. */
  countAnswerSent(answer: SupportDeskAnswer): Promise<void>;
  createConversation(draft: SupportConversationDraft): Promise<SupportConversation>;
  findHandedOver(chatId: string): Promise<SupportConversation | null>;
  findIdentity(chatId: string): Promise<SupportIdentity | null>;
  findNotificationHrIds(chatId: string): Promise<string[]>;
  findOpen(chatId: string): Promise<SupportConversation | null>;
  /** The guide pages the owner approved. Never throws: approvals that cannot be read are none. */
  guideApprovals(): Promise<SupportGuideApprovals>;
  /** The emailed six-digit code, for somebody who cannot open Phoenix (identity-code.ts). */
  identityCodes: SupportIdentityCodes;
  /** True during the hours the owner set as night: a hand-over made then waits for the morning. Never throws. */
  isNight(now: Date): Promise<boolean>;
  listOfChat(chatId: string, limit: number): Promise<SupportConversation[]>;
  loadPerson(hrId: string): Promise<SupportPerson | null>;
  loadWording(): Promise<SupportWordingOverrides>;
  notifyOwner(notice: SupportOwnerNotice): Promise<void>;
  now(): Date;
  /**
   * The owner's (or his stand-in's) own buttons and typed replies, in his own chat with this bot. True when
   * the update was one of those and has been dealt with; false for everything else, which is then read as
   * any person's message. Never throws.
   */
  ownerConsole(input: { person: SupportPerson; update: SupportBotUpdate }): Promise<boolean>;
  /** An absolute Phoenix address for one of the portal's own paths, or null when the app's address is unknown. */
  phoenixUrl(path: string): string | null;
  /**
   * Phase 3: tells somebody who has just written in about an outage notice that is on — once per notice,
   * claimed by its key — and answers how many they were told. Never throws, and never holds their own
   * answer back. Optional so that a desk with no outreach behind it (a test) simply tells nobody.
   */
  tellOfOutages?(input: { chatId: string; language: SupportBotLanguage | null; person: SupportPerson }): Promise<number>;
  /**
   * Phase 4: saves a correction the person asked for on their OWN record, for the owner to approve, and tells
   * him. It changes nothing on the record. Never throws: whatever went wrong is "failed", and the chat is
   * then handed to him instead. Optional so that a desk with nothing behind it hands every such ask over.
   */
  proposeFix?(input: SupportFixProposal): Promise<SupportFixResult>;
  /** What a picture shows and the words in it, or null when it could not be read. Never throws. */
  readPicture(fileId: string): Promise<SupportPictureReading | null>;
  recordMessage(draft: SupportMessageDraft): Promise<void>;
  saveIdentity(identity: SupportIdentity): Promise<void>;
  /** The answers the owner saved and left switched on, newest first. Never throws: unreadable is none. */
  savedAnswers(): Promise<SupportDeskAnswer[]>;
  /** The person's own facts, read live by the functions their own Phoenix pages use (self-service-live.ts). */
  selfService: SupportSelfServicePorts;
  /** Never throws: a failed send comes back as `{ ok: false }` and is written on the thread. */
  send(input: SupportBotSendInput): Promise<SupportBotSendResult>;
  touchIdentity(chatId: string, language: SupportBotLanguage | null): Promise<void>;
  /** A voice note written out, or null when it could not be. Never throws. */
  transcribe(fileId: string, mimeType: string | null): Promise<string | null>;
  typing(chatId: string): Promise<void>;
  /** Which of the coach's intents a message is, and which offered page answers it, or null. Never throws. */
  understand(message: string, topic: "validation" | "other" | null, pages: readonly SupportOfferedPage[]): Promise<SupportUnderstanding | null>;
  updateConversation(current: SupportConversation, patch: SupportConversationPatch): Promise<void>;
};

export type SupportDeskOutcome =
  | "answered"
  | "closed"
  | "console"
  | "follow_up"
  | "handed_over"
  | "inactive"
  | "link_invalid"
  | "not_private"
  | "shared_identity"
  | "throttled"
  | "unidentified";

type Turn = {
  chatId: string;
  firstName: string;
  language: SupportBotLanguage;
  now: Date;
  person: SupportPerson;
  ports: SupportDeskPorts;
  wording: SupportWordingOverrides;
};

/** What a person sent in their own words, as the thread keeps it. */
type Heard = {
  fileId: string | null;
  kind: "photo" | "text" | "voice";
  /** For a photo: what the bot read in it, or null when it could not be read. */
  picture?: SupportPictureReading | null;
  /** The person's own words: what they typed, what they said aloud, or a photo's caption. */
  words: string | null;
};

const HOUR_MS = 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;

function olderThan(iso: string | null, now: Date, ms: number): boolean {
  const at = iso ? Date.parse(iso) : Number.NaN;
  return !Number.isFinite(at) || now.getTime() - at > ms;
}

const preview = supportPreviewLine;

/** The label a pressed button carried, so the owner's thread shows what the person chose. */
export function supportTapLabelKey(tap: SupportTap): SupportWordingKey | null {
  const key =
    tap.kind === "menu"
      ? `btn_${tap.item}`
      : tap.kind === "validation"
        ? `btn_val_${tap.item}`
        : tap.kind === "reason"
          ? `btn_reason_${tap.reason}`
          : tap.kind === "step"
            ? `btn_step_${tap.step}`
            : tap.kind === "help"
              ? `btn_help_${tap.item}`
              : tap.kind === "guide"
                ? ""
                : tap.kind === "fix"
                  ? `btn_fix_${tap.field}`
                  : `btn_${tap.answer}`;
  return isSupportWordingKey(key) ? key : null;
}

function keyboard(buttons: readonly CoachButton[] | undefined, language: SupportBotLanguage, wording: SupportWordingOverrides): SupportBotSendInput["buttons"] {
  if (!buttons || buttons.length === 0) return null;
  // One button a row: every label is a sentence, and two side by side are cut short on a phone.
  return buttons.map((button) => [
    { data: encodeSupportTap(button.tap), kind: "tap" as const, label: "title" in button ? (language === "ar" ? button.title.ar : button.title.en) : renderSupportWording(button.label, language, wording) },
  ]);
}

/**
 * The words of one reply and the name the thread keeps for them. A guide page is the owner's approved
 * text (guides.ts), asked for again at the moment of sending: a page he withdrew a second ago is not sent.
 */
async function replyText(turn: Turn, conversation: SupportConversation | null, reply: CoachReply): Promise<{ key: string; text: string }> {
  if ("guide" in reply) {
    const guide = findSupportGuide(reply.guide);
    const approvals = await turn.ports.guideApprovals();
    if (guide && liveSupportGuides(approvals).some((page) => page.key === guide.key)) {
      return { key: `guide_${guide.key}`, text: renderSupportGuide(guide, turn.language, approvals, guide.path ? turn.ports.phoenixUrl(guide.path) : null) };
    }
    return { key: "guides_none", text: renderSupportWording("guides_none", turn.language, turn.wording) };
  }
  const tokens = {
    customer: conversation?.coach.customerName ?? "",
    firstName: turn.firstName,
    ticket: conversation ? formatSupportTicket(conversation.ticketNumber) : "",
    // A Phoenix address the coach named by its path. With no app address known, the blank is left empty.
    ...(reply.linkPath ? { link: turn.ports.phoenixUrl(reply.linkPath) ?? "" } : {}),
    ...(reply.tokens ?? {}),
  };
  return { key: reply.key, text: renderSupportWording(reply.key, turn.language, turn.wording, tokens) };
}

/** Sends one fixed text, and writes it on the ticket's thread when there is a ticket. */
async function say(turn: Turn, conversation: SupportConversation | null, reply: CoachReply): Promise<void> {
  const { key, text } = await replyText(turn, conversation, reply);
  const buttons = keyboard(reply.buttons, turn.language, turn.wording);
  const sent = await turn.ports.send({ buttons, chatId: turn.chatId, text });
  if (!conversation) return;
  // A reply Telegram did not take, in a way that can clear by itself, is kept as it was offered — the words
  // AND the buttons — and the watch offers it again for an hour (resend.ts). With no ticket there is no row
  // to keep it on, so a reply to somebody the desk does not know yet is still one sending.
  const resend = supportResendPlan(sent, { buttons, kind: "turn", text }, turn.now);
  await turn.ports.recordMessage({
    author: "bot",
    body: text,
    conversationId: conversation.id,
    direction: "out",
    kind: "text",
    ...(resend ? { resend } : {}),
    sendError: sent.ok ? null : sent.error,
    telegramMessageId: sent.ok ? sent.messageId : null,
    wordingKey: key,
  });
}

/** The pages the label step may name today: the guide pages he approved, then the answers he saved. */
async function offeredPages(turn: Turn): Promise<SupportOfferedPage[]> {
  const [approvals, answers] = await Promise.all([turn.ports.guideApprovals(), turn.ports.savedAnswers()]);
  return [
    ...liveSupportGuides(approvals).map((guide): SupportOfferedPage => ({ questions: guide.questions, ref: { key: guide.key, kind: "guide" } })),
    ...answers.map((answer): SupportOfferedPage => ({ questions: answer.question, ref: { id: answer.id, kind: "answer" } })),
  ];
}

/** Reads what the coach asked for. Unreadable stays `null`; nothing read about the person is sent to them. */
async function lookUpFacts(turn: Turn, lookup: SupportLookup): Promise<SupportFacts> {
  const hrId = turn.person.hrId;
  switch (lookup.service) {
    case "requests":
      return { reading: await turn.ports.selfService.requests(hrId), service: "requests" };
    case "product":
      return { managers: await turn.ports.selfService.productManagers(hrId), service: "product" };
    case "guides":
      return { guides: liveSupportGuides(await turn.ports.guideApprovals()).map((guide) => ({ key: guide.key, title: guide.title })), service: "guides" };
    case "guide": {
      // The companion page is offered only while it is live too: a button never leads to a page he withdrew.
      const live = liveSupportGuides(await turn.ports.guideApprovals());
      const page = live.find((guide) => guide.key === lookup.key) ?? null;
      const also = page?.alsoSee ? (live.find((guide) => guide.key === page.alsoSee) ?? null) : null;
      return { alsoSee: also ? { key: also.key, title: also.title } : null, key: lookup.key, live: page !== null, service: "guide" };
    }
    case "answer": {
      const found = (await turn.ports.savedAnswers()).find((answer) => answer.id === lookup.id) ?? null;
      if (found) await turn.ports.countAnswerSent(found);
      return { id: lookup.id, service: "answer", text: found?.answerText ?? null };
    }
  }
}

async function hear(turn: Turn, conversation: SupportConversation, draft: Pick<SupportMessageDraft, "body" | "kind" | "pictureText"> & { fileId?: string | null }): Promise<void> {
  await turn.ports.recordMessage({
    author: "person",
    body: draft.body,
    conversationId: conversation.id,
    direction: "in",
    kind: draft.kind,
    pictureText: draft.pictureText ?? null,
    telegramFileId: draft.fileId ?? null,
  });
}

/** A person's message as the thread keeps it: their own words, and beside a picture what the bot read in it. */
function heardDraft(heard: Heard): Pick<SupportMessageDraft, "body" | "kind" | "pictureText"> & { fileId: string | null } {
  return { body: heard.words, fileId: heard.fileId, kind: heard.kind, pictureText: heard.picture ? supportPictureNote(heard.picture) : null };
}

/** One line for the owner's list when the person sent no words of their own. */
function wordlessLine(heard: Heard): string | null {
  if (heard.kind === "voice") return "Sent a voice note";
  return heard.kind === "photo" ? supportPictureLine(heard.picture ?? null) : null;
}

async function openTicket(turn: Turn, coach: CoachState): Promise<SupportConversation> {
  return turn.ports.createConversation({
    chatId: turn.chatId,
    coach,
    hrId: turn.person.hrId,
    language: turn.language,
    personName: turn.person.fullName || null,
    topic: coach.topic,
  });
}

async function closeTicket(turn: Turn, conversation: SupportConversation, by: "idle" | "person", solved: boolean | null): Promise<void> {
  await turn.ports.updateConversation(conversation, { closedAt: turn.now.toISOString(), closedBy: by, solved, status: "closed" });
}

/** The ticket of this person that is with the owner and still taking what they write, or null. */
async function ticketWithOwner(turn: Turn): Promise<SupportConversation | null> {
  const waiting = await turn.ports.findHandedOver(turn.chatId);
  if (!waiting || !hrIdsMatch(waiting.hrId, turn.person.hrId)) return null;
  return olderThan(waiting.lastMessageAt, turn.now, SUPPORT_FOLLOW_UP_HOURS * HOUR_MS) ? null : waiting;
}

/** Runs one coach step on a ticket: saves where it now stands, sends the replies, tells the owner. */
async function step(turn: Turn, conversation: SupportConversation, event: CoachEvent, heard: { preview: string | null; said: string | null }): Promise<SupportDeskOutcome> {
  // A button, a command or a wordless photo in the middle of the assistant's conversation leaves it: the coach
  // answers from a plain chatting state, and the assistant's thread is dropped with it (coach.ts, `settle`).
  const from: CoachState = conversation.coach.stage === "assistant" ? { ...conversation.coach, assistant: null, stage: "chatting" } : conversation.coach;
  let outcome = coachStep(from, event);
  // An answer that needs a fact: read it, then ask the coach what to say (it may hand the chat over).
  if (outcome.effect?.type === "lookup") outcome = coachResolve(outcome.state, await lookUpFacts(turn, outcome.effect.lookup));
  // A correction to their own record: saved for the owner FIRST, and only then is the person told it was
  // passed on. A save that failed comes back as a hand-over, so what they asked for still reaches him.
  if (outcome.effect?.type === "fix") {
    const proposal: SupportFixProposal = { chatId: turn.chatId, conversationId: conversation.id, field: outcome.effect.field, language: turn.language, person: turn.person, value: outcome.effect.value };
    outcome = coachFixResolve(outcome.state, turn.ports.proposeFix ? await turn.ports.proposeFix(proposal) : "failed");
  }
  const at = turn.now.toISOString();
  const said = heard.said ?? conversation.lastSaid;
  const patch: SupportConversationPatch = {
    coach: outcome.state,
    language: turn.language,
    lastMessageAt: at,
    lastMessagePreview: preview(heard.preview) ?? conversation.lastMessagePreview,
    lastSaid: said,
    topic: outcome.state.topic,
  };
  let result: SupportDeskOutcome = "answered";
  let notice: SupportOwnerNotice | null = null;
  let replies = outcome.replies;

  if (outcome.effect?.type === "handover") {
    const summary = supportHandoverSummary({ customerName: outcome.state.customerName, detail: outcome.effect.detail, reason: outcome.effect.reason, said });
    // At night nothing is sent to the owner, so the person is told the truth: it will be read in the morning.
    if (await turn.ports.isNight(turn.now)) replies = replies.map((reply) => ("key" in reply && reply.key === "handover_done" ? { ...reply, key: "handover_done_night" as const } : reply));
    Object.assign(patch, { handedOverAt: at, handoverReason: outcome.effect.reason, ownerNoticeAt: at, status: "handed_over", summary, unreadForOwner: 1 } satisfies SupportConversationPatch);
    notice = { conversationId: conversation.id, hrId: conversation.hrId, kind: "handover", personName: conversation.personName, reason: outcome.effect.reason, summary, ticketNumber: conversation.ticketNumber };
    result = "handed_over";
  } else if (outcome.effect?.type === "close") {
    Object.assign(patch, { closedAt: at, closedBy: "person", solved: true, status: "closed" } satisfies SupportConversationPatch);
    result = "closed";
  }

  // Saved BEFORE anything is sent: a ticket the person was told is with the owner must already be his.
  await turn.ports.updateConversation(conversation, patch);
  const now = { ...conversation, coach: outcome.state };
  for (const reply of replies) await say(turn, now, reply);
  if (notice) await turn.ports.notifyOwner(notice);
  return result;
}

/** Something written to a ticket that is already the owner's: added to it, acknowledged once, alerted once. */
async function followUp(turn: Turn, waiting: SupportConversation, heard: Heard): Promise<SupportDeskOutcome> {
  await hear(turn, waiting, heardDraft(heard));
  const at = turn.now.toISOString();
  const acknowledge = olderThan(waiting.followUpAckAt, turn.now, SUPPORT_FOLLOW_UP_ACK_MINUTES * MINUTE_MS);
  const alert = olderThan(waiting.ownerNoticeAt, turn.now, SUPPORT_OWNER_NOTICE_MINUTES * MINUTE_MS);
  const line = preview(heard.words) ?? wordlessLine(heard);
  await turn.ports.updateConversation(waiting, {
    // 🔴 The suggested reply was written for what the person had said THEN. Once they write more it is
    // withdrawn, so "Send this reply" on the earlier alert cannot answer words it never saw.
    draft: null,
    language: turn.language,
    lastMessageAt: at,
    lastMessagePreview: line ?? waiting.lastMessagePreview,
    lastSaid: heard.words ?? (heard.picture ? supportPictureLine(heard.picture) : null) ?? waiting.lastSaid,
    unreadForOwner: waiting.unreadForOwner + 1,
    ...(acknowledge ? { followUpAckAt: at } : {}),
    ...(alert ? { ownerNoticeAt: at } : {}),
  });
  if (acknowledge) await say(turn, waiting, { key: "handover_follow_up" });
  if (alert) {
    await turn.ports.notifyOwner({
      conversationId: waiting.id,
      hrId: waiting.hrId,
      kind: "follow_up",
      personName: waiting.personName,
      reason: null,
      summary: line ?? "Added to the ticket",
      ticketNumber: waiting.ticketNumber,
    });
  }
  return "follow_up";
}

/** What the thread keeps in place of a detail the bot read: the detail itself lives on the change, and is wiped with it. */
export const SUPPORT_FIX_ANSWERED_LINE = "Answered the bot's question about their record (the detail is kept on the change, not in the chat)";

/**
 * Something sent while the bot waits for a detail of the person's own record. It is read by its shape alone
 * (fix-rules.ts) — no model sees it. A detail that WAS read is not copied into the chat: the thread keeps
 * one line saying so. Anything that was not the detail is kept as written, for the owner to read.
 */
async function answerFix(turn: Turn, conversation: SupportConversation, heard: Heard): Promise<SupportDeskOutcome> {
  const typed = heard.kind === "text";
  const value = typed ? parseSupportFixAnswer(conversation.coach.fix?.step ?? null, heard.words) : null;
  if (value === null) {
    await hear(turn, conversation, heardDraft(heard));
    const said = heard.words ?? (heard.picture ? supportPictureLine(heard.picture) : null);
    return step(turn, conversation, { kind: "fix_answer", typed, value: null }, { preview: said ?? wordlessLine(heard), said });
  }
  await hear(turn, conversation, { body: SUPPORT_FIX_ANSWERED_LINE, kind: "text" });
  return step(turn, conversation, { kind: "fix_answer", typed: true, value }, { preview: SUPPORT_FIX_ANSWERED_LINE, said: null });
}

// ── The assistant: a real conversation (owner, 9 Dec 2026) ──
//
// "The bot ask him what the problem you are facing … I cannot validate Dr. Muhammad Morsi … and then the bot go
// with him step by step, click by click, with links." Once a message is about validating a customer — or is a
// manager's question about the published closing — the ticket moves into the assistant's conversation, and every
// message after it is answered by Claude from what Phoenix reads for it at that moment (assistant.ts). The checks
// on what it may say live there. A hand-over is still the desk's: saved first, then the fixed text.

/** The assistant's reasons, as the owner's list names them. */
function assistantHandoverReason(reason: SupportAssistantHandoverReason | "no_reply", mode: SupportAssistantMode): SupportHandoverReason {
  switch (reason) {
    case "no_reply":
      return "assistant_no_reply";
    case "unsolved":
    case "start_validation":
      return mode === "validation" ? "still_stuck" : "other_topic";
    default:
      return reason;
  }
}

/** Which conversation, if any, a message opens. Only a chat that is just chatting can move into one. */
async function assistantModeFor(turn: Turn, conversation: SupportConversation, words: string, understanding: SupportUnderstanding | null): Promise<SupportAssistantMode | null> {
  const assistant = turn.ports.assistant;
  if (!assistant || conversation.coach.stage !== "chatting" || !understanding) return null;
  if (understanding.intent.startsWith("validation_")) return "validation";
  // A private matter, a person, a sign-in and the person's own pay or leave stay with the coach's fixed texts.
  const kept: ReadonlySet<SupportUnderstanding["intent"]> = new Set(["private_matter", "talk_to_owner", "sign_in", "payslip", "leave_balance", "request_status", "adverse_reaction", "record_detail"]);
  if (kept.has(understanding.intent)) return null;
  if (supportAsksAboutClosing(words) && (await assistant.canAskClosing(turn.person.hrId))) return "closing";
  // Any other question a medical rep asks about Phoenix: the guide mode, from the pages the owner approved (owner,
  // 9 Dec 2026). A greeting and a product question keep their fixed texts, and an answer the owner saved himself
  // is sent as he wrote it.
  if (understanding.intent !== "how_to" && understanding.intent !== "other") return null;
  if (understanding.page?.kind === "answer") return null;
  return (await assistant.canUseGuide(turn.person.hrId)) ? "guide" : null;
}

/** Hands an assistant's chat to the owner: saved first, then the fixed text, then his alert. */
async function assistantHandover(turn: Turn, conversation: SupportConversation, state: SupportAssistantState, reason: SupportHandoverReason, said: string | null): Promise<SupportDeskOutcome> {
  const at = turn.now.toISOString();
  const coach: CoachState = { ...conversation.coach, assistant: null, customerId: state.customerId ?? conversation.coach.customerId, customerName: state.customerName ?? conversation.coach.customerName, heard: true, stage: "chatting" };
  const summary = supportHandoverSummary({ customerName: coach.customerName, reason, said });
  const night = await turn.ports.isNight(turn.now);
  await turn.ports.updateConversation(conversation, {
    coach,
    handedOverAt: at,
    handoverReason: reason,
    language: turn.language,
    lastMessageAt: at,
    lastMessagePreview: preview(said) ?? conversation.lastMessagePreview,
    lastSaid: said ?? conversation.lastSaid,
    ownerNoticeAt: at,
    status: "handed_over",
    summary,
    topic: coach.topic,
    unreadForOwner: 1,
  });
  const now = { ...conversation, coach };
  const key = handoverLeavesCustomerWithOwner(reason) ? "handover_done_customer" : night ? "handover_done_night" : "handover_done";
  await say(turn, now, { key });
  await turn.ports.notifyOwner({ conversationId: conversation.id, hrId: conversation.hrId, kind: "handover", personName: conversation.personName, reason, summary, ticketNumber: conversation.ticketNumber });
  return "handed_over";
}

/** Sends one reply Claude wrote (already checked by assistant.ts) and keeps it on the thread. */
async function sayWritten(turn: Turn, conversation: SupportConversation, text: string): Promise<void> {
  const sent = await turn.ports.send({ buttons: null, chatId: turn.chatId, text });
  const resend = supportResendPlan(sent, { buttons: null, kind: "turn", text }, turn.now);
  await turn.ports.recordMessage({
    author: "bot",
    body: text,
    conversationId: conversation.id,
    direction: "out",
    kind: "text",
    ...(resend ? { resend } : {}),
    sendError: sent.ok ? null : sent.error,
    telegramMessageId: sent.ok ? sent.messageId : null,
    wordingKey: "assistant",
  });
}

/**
 * One turn of the assistant's conversation. `line` is what the person said, in words (a photo as what it shows,
 * a Get help press as a sentence naming the customer). Returns null when the assistant could not even start —
 * the caller then answers with the coach as before.
 */
async function converse(turn: Turn, conversation: SupportConversation, start: SupportAssistantState, line: string, said: string | null): Promise<SupportDeskOutcome | null> {
  const assistant = turn.ports.assistant;
  if (!assistant) return null;
  let state = supportAssistantRemember(start, { text: line, who: "person" });
  const hrId = turn.person.hrId;
  await turn.ports.typing(turn.chatId);
  const facts: SupportAssistantFacts =
    state.mode === "validation"
      ? { customers: await assistant.findCustomers(hrId, line, state.customerId), guide: supportValidationGuide(turn.wording), mode: "validation", validationLink: assistant.validationLink() }
      : state.mode === "guide"
        ? { mode: "guide", pages: supportRepGuideFacts(await turn.ports.guideApprovals(), (path) => assistant.pageLink(path)) }
        : { closing: await assistant.closingFacts(hrId), mode: "closing" };
  // No page the owner has approved for a rep: nothing to walk him through, and the coach answers as before.
  if (facts.mode === "guide" && facts.pages.length === 0) return null;
  const answer = await assistant.write({ facts, firstName: turn.firstName, language: turn.language, state });
  // A question about validating a customer, asked in the guide mode: the validation walk takes it from here.
  if (answer?.kind === "handover" && answer.reason === "start_validation" && state.mode === "guide") {
    return converse(turn, conversation, initialSupportAssistant("validation", null), line, said);
  }
  if (answer?.customerId && facts.mode === "validation") {
    const named = facts.customers?.matches.find((customer) => customer.id === answer.customerId);
    if (named) state = { ...state, customerId: named.id, customerName: named.name };
  }
  if (!answer || answer.kind === "handover") return assistantHandover(turn, conversation, state, assistantHandoverReason(answer ? answer.reason : "no_reply", state.mode), said ?? line);
  state = { ...supportAssistantRemember(state, { text: answer.text, who: "bot" }), turns: state.turns + 1 };
  // A walk that has not ended is not going to: the owner takes it, with the whole chat.
  if (!answer.solved && state.turns > SUPPORT_ASSISTANT_TURNS_MAX) return assistantHandover(turn, conversation, state, assistantHandoverReason("unsolved", state.mode), said ?? line);

  const at = turn.now.toISOString();
  const coach: CoachState = answer.solved
    ? { ...conversation.coach, assistant: null, customerId: state.customerId, customerName: state.customerName, heard: true, stage: "chatting", topic: state.mode === "validation" ? "validation" : "other" }
    : { ...conversation.coach, assistant: state, customerId: state.customerId, customerName: state.customerName, heard: true, stage: "assistant", topic: state.mode === "validation" ? "validation" : "other" };
  await turn.ports.updateConversation(conversation, {
    coach,
    language: turn.language,
    lastMessageAt: at,
    lastMessagePreview: preview(said ?? line) ?? conversation.lastMessagePreview,
    lastSaid: said ?? conversation.lastSaid,
    topic: coach.topic,
    ...(answer.solved ? { closedAt: at, closedBy: "person" as const, solved: true, status: "closed" as const } : {}),
  });
  await sayWritten(turn, { ...conversation, coach }, answer.text);
  return answer.solved ? "closed" : "answered";
}

/** What a Get help press says to the assistant, as a sentence: the customer, the step and the reason the screen showed. */
export function supportHelpLine(context: SupportHelpContext): string {
  const parts = [`I pressed Get help on ${context.customerName ?? "a customer"}${context.listType ? ` (${context.listType} list)` : ""}.`];
  if (context.step) parts.push(`I am at the step "${context.step}".`);
  if (context.reason) parts.push(`The screen gave the reason "${context.reason}".`);
  parts.push("Please help me validate this customer.");
  return parts.join(" ");
}

/** Words, a voice note or a photo from the person. */
async function listen(turn: Turn, open: SupportConversation | null, heard: Heard): Promise<SupportDeskOutcome> {
  let conversation = open;
  if (!conversation) {
    const waiting = await ticketWithOwner(turn);
    if (waiting) return followUp(turn, waiting, heard);
    conversation = await openTicket(turn, initialCoachState());
  }
  if (conversation.coach.stage === "await_fix") return answerFix(turn, conversation, heard);
  await hear(turn, conversation, heardDraft(heard));
  const awaited = conversation.coach.stage === "await_details";
  // What there is to label: the person's own words, and for a picture what it shows and says (picture.ts).
  // What the picture says is never sent back to the person — every reply is still a fixed text.
  const words = heard.kind === "photo" ? supportPictureWords(heard.picture ?? null, heard.words) : heard.words;
  // What the owner's list and the hand-over line carry: the person's own words, else one line on the picture.
  const said = heard.words ?? (heard.picture ? supportPictureLine(heard.picture) : null);

  if (!words) {
    // A photo with no words that states no problem by itself (a street photo, or one that could not be read).
    if (heard.kind === "photo") return step(turn, conversation, { kind: "photo" }, { preview: wordlessLine(heard), said });
    // A voice note nobody could write out. When the bot had asked for details it still goes to the owner,
    // who can play it; otherwise the person is asked once more and nothing is counted against them.
    if (awaited) return step(turn, conversation, { kind: "said", understanding: null }, { preview: "Sent a voice note", said: null });
    await turn.ports.updateConversation(conversation, { language: turn.language, lastMessageAt: turn.now.toISOString(), lastMessagePreview: "Sent a voice note" });
    await say(turn, conversation, { key: "voice_unreadable" });
    return "answered";
  }

  // Details asked FOR the owner are his to read: the label step is not consulted about them (coach.ts). The
  // person's own question after "Something else" or "Still not working" is read like their first message, so
  // the bot can still answer it (`supportDetailsAreLabelled`). A voice note is still written out and a picture
  // still read, so the ticket shows both in words.
  // Already in the assistant's conversation: Claude answers every message until it is solved or handed over.
  if (conversation.coach.stage === "assistant" && conversation.coach.assistant) {
    const answered = await converse(turn, conversation, conversation.coach.assistant, words, said);
    if (answered) return answered;
  }

  let understanding: SupportUnderstanding | null = null;
  if (!awaited || supportDetailsAreLabelled(conversation.coach)) {
    await turn.ports.typing(turn.chatId);
    understanding = await turn.ports.understand(words, conversation.coach.topic, await offeredPages(turn));
  }
  // A customer that will not validate, or a manager's question about the closing: the assistant's conversation.
  const mode = awaited ? null : await assistantModeFor(turn, conversation, words, understanding);
  if (mode) {
    const customer = conversation.coach.customerId && conversation.coach.customerName ? { id: conversation.coach.customerId, name: conversation.coach.customerName } : null;
    const answered = await converse(turn, conversation, initialSupportAssistant(mode, mode === "validation" ? customer : null), words, said);
    if (answered) return answered;
  }
  return step(turn, conversation, { kind: "said", understanding }, { preview: said, said });
}

async function startAfresh(turn: Turn, open: SupportConversation | null): Promise<SupportDeskOutcome> {
  if (open) await closeTicket(turn, open, "person", null);
  await say(turn, null, { buttons: [...SUPPORT_MAIN_MENU], key: "new_question" });
  return "answered";
}

async function listTickets(turn: Turn, open: SupportConversation | null): Promise<SupportDeskOutcome> {
  const tickets = (await turn.ports.listOfChat(turn.chatId, 5)).filter((ticket) => hrIdsMatch(ticket.hrId, turn.person.hrId));
  if (tickets.length === 0) {
    await say(turn, open, { key: "tickets_none" });
    return "answered";
  }
  const lines = tickets.map((ticket) => {
    const state = renderSupportWording(ticket.status === "open" ? "ticket_open" : ticket.status === "handed_over" ? "ticket_with_owner" : "ticket_closed", turn.language, turn.wording);
    return `${formatSupportTicket(ticket.ticketNumber)} — ${state}${ticket.coach.customerName ? ` — ${ticket.coach.customerName}` : ""}`;
  });
  await say(turn, open, { key: "tickets_list", tokens: { tickets: lines.join("\n") } });
  return "answered";
}

async function askForOwner(turn: Turn, open: SupportConversation | null): Promise<SupportDeskOutcome> {
  if (open) {
    await hear(turn, open, { body: "/omar", kind: "command" });
    return step(turn, open, { kind: "ask_owner" }, { preview: null, said: null });
  }
  // Already with him: say so with the ticket's number, and open nothing new.
  const waiting = await ticketWithOwner(turn);
  if (waiting) {
    await say(turn, waiting, { key: "handover_done" });
    return "answered";
  }
  const conversation = await openTicket(turn, initialCoachState());
  await hear(turn, conversation, { body: "/omar", kind: "command" });
  return step(turn, conversation, { kind: "ask_owner" }, { preview: null, said: null });
}

async function pressed(turn: Turn, open: SupportConversation | null, data: string): Promise<SupportDeskOutcome> {
  const tap = decodeSupportTap(data);
  if (!tap) {
    await say(turn, open, { buttons: [...SUPPORT_MAIN_MENU], key: "menu_unclear" });
    return "answered";
  }
  if (tap.kind === "menu" && tap.item === "new") return startAfresh(turn, open);

  const labelKey = supportTapLabelKey(tap);
  const page = tap.kind === "guide" ? findSupportGuide(tap.key) : null;
  const label = labelKey ? renderSupportWording(labelKey, turn.language, turn.wording) : page ? (turn.language === "ar" ? page.title.ar : page.title.en) : data;
  let conversation = open;

  if (!conversation && tap.kind === "after") {
    // A button on an old message, pressed after its ticket moved on.
    const waiting = await ticketWithOwner(turn);
    if (waiting) {
      await hear(turn, waiting, { body: label, kind: "tap" });
      const kept = customerStaysWithOwner(waiting.handoverReason);
      if (tap.answer === "solved" && !kept) {
        await closeTicket(turn, waiting, "person", true);
        await say(turn, waiting, { key: "solved_thanks" });
        return "closed";
      }
      await say(turn, waiting, { key: kept ? "handover_done_customer" : "handover_done" });
      return "answered";
    }
    if (tap.answer === "solved") {
      await say(turn, null, { buttons: [...SUPPORT_MAIN_MENU], key: "welcome" });
      return "answered";
    }
  }

  // Every button says what it means on its own, so one pressed with no ticket simply opens one.
  conversation ??= await openTicket(turn, initialCoachState());
  await hear(turn, conversation, { body: label, kind: "tap" });
  return step(turn, conversation, { kind: "tap", tap }, { preview: label, said: null });
}

/** True when the ticket's customer is the owner's to validate another way: the rep's "Solved" must not drop it. */
function customerStaysWithOwner(reason: string | null): boolean {
  const known = SUPPORT_HANDOVER_REASONS.find((candidate) => candidate === reason);
  return known ? handoverLeavesCustomerWithOwner(known) : false;
}

async function command(turn: Turn, open: SupportConversation | null, name: SupportBotCommand, context: SupportHelpContext | null, connectedNow: boolean): Promise<SupportDeskOutcome> {
  switch (name) {
    case "privacy":
      await say(turn, open, { key: "privacy" });
      return "answered";
    case "tickets":
      return listTickets(turn, open);
    case "new":
      return startAfresh(turn, open);
    case "omar":
      return askForOwner(turn, open);
    case "start": {
      if (!context) {
        await say(turn, open, { buttons: [...SUPPORT_MAIN_MENU], key: connectedNow ? "connected" : "welcome" });
        return "answered";
      }
      // Get help on a customer: that customer is a ticket of its own.
      if (open) await closeTicket(turn, open, "person", null);
      const conversation = await openTicket(turn, initialCoachState(context));
      const about = context.customerName ? ` — ${context.customerName}` : "";
      await hear(turn, conversation, { body: `Pressed Get help${about}`, kind: "command" });
      // The assistant walks them through this customer from the first message (owner, 9 Dec 2026).
      if (turn.ports.assistant) {
        const customer = context.customerId && context.customerName ? { id: context.customerId, name: context.customerName } : null;
        const answered = await converse(turn, conversation, initialSupportAssistant("validation", customer), supportHelpLine(context), null);
        if (answered) return answered;
      }
      return step(turn, conversation, { context, kind: "open" }, { preview: `Get help${about}`, said: null });
    }
  }
}

type UnknownKey = "account_inactive" | "identity_code_limited" | "identity_code_wrong" | "identity_shared" | "link_invalid" | "welcome_unknown";

/** A button's words for somebody whose language the bot does not know yet: both, when both fit one line. */
function bothLanguages(key: SupportWordingKey, update: SupportBotUpdate, wording: SupportWordingOverrides): string {
  const english = renderSupportWording(key, "en", wording);
  const arabic = renderSupportWording(key, "ar", wording);
  const both = `${english} · ${arabic}`;
  return both.length <= 60 ? both : update.languageHint === "ar" ? arabic : english;
}

/**
 * Somebody the bot cannot name yet: both languages, the button that opens Phoenix, and under it the way in
 * for somebody who cannot open Phoenix at all.
 */
async function askToConfirm(update: SupportBotUpdate, ports: SupportDeskPorts, wording: SupportWordingOverrides, key: UnknownKey): Promise<void> {
  const url = ports.connectUrl();
  await ports.send({
    buttons: [
      ...(url ? [[{ kind: "link" as const, label: bothLanguages("btn_confirm_in_phoenix", update, wording), url }]] : []),
      [{ data: SUPPORT_IDENTITY_CODE_TAP, kind: "tap" as const, label: bothLanguages("btn_cannot_open_phoenix", update, wording) }],
    ],
    chatId: update.chatId,
    text: renderSupportWordingBilingual(key, wording),
  });
}

/**
 * Somebody the bot cannot name. The only things read from them are the two it asked for: an HR ID or work
 * address (which mailbox gets a code) and the six digits themselves. Returns the identity a correct code
 * just proved, or how the message was answered.
 *
 * 🔒 "A code is on its way" is sent BEFORE the account is looked up, in the same words whoever was named —
 * so neither the reply nor the time it takes says whether an HR ID or an address belongs to anybody.
 *
 * `inactive`: this Telegram's saved tie names somebody who is no longer served. A message that proves
 * nothing still hears the inactive answer, now with the two ways in under it.
 */
async function unidentified(update: SupportBotUpdate, ports: SupportDeskPorts, wording: SupportWordingOverrides, shared: boolean, inactive = false): Promise<SupportDeskOutcome | SupportIdentity> {
  if (update.kind === "tap" && update.data === SUPPORT_IDENTITY_CODE_TAP) {
    await ports.send({ chatId: update.chatId, text: renderSupportWordingBilingual("identity_ask", wording) });
    return "unidentified";
  }
  const claim = update.kind === "text" ? parseSupportIdentityClaim(update.text) : null;
  if (claim?.kind === "identifier") {
    if (!(await ports.identityCodes.mayAsk(update.chatId))) {
      await askToConfirm(update, ports, wording, "identity_code_limited");
      return "unidentified";
    }
    await ports.send({ chatId: update.chatId, text: renderSupportWordingBilingual("identity_code_sent", wording, { minutes: String(SUPPORT_IDENTITY_CODE_MINUTES) }) });
    await ports.identityCodes.request(update.chatId, claim.identifier);
    return "unidentified";
  }
  if (claim?.kind === "code") {
    const proved = await ports.identityCodes.verify(update.chatId, claim.code);
    if (proved) return { chatId: update.chatId, hrId: proved.hrId, language: null, linkedVia: "email_code", loginId: proved.loginId };
    await askToConfirm(update, ports, wording, "identity_code_wrong");
    return "unidentified";
  }
  if (inactive && !shared) {
    await askToConfirm(update, ports, wording, "account_inactive");
    return "inactive";
  }
  await askToConfirm(update, ports, wording, shared ? "identity_shared" : "welcome_unknown");
  return shared ? "shared_identity" : "unidentified";
}

/** What the person wrote in letters, when the update carries any — the only thing a language is judged by. */
function writtenWords(update: SupportBotUpdate): string | null {
  if (update.kind === "text") return update.text;
  if (update.kind === "photo") return update.caption;
  return null;
}

export async function handleSupportBotUpdate(update: SupportBotUpdate, ports: SupportDeskPorts): Promise<SupportDeskOutcome> {
  if (update.kind === "tap") await ports.answerTap(update.callbackQueryId);
  if (!(await ports.claimThrottle(update.chatId))) return "throttled";
  const wording = await ports.loadWording();

  if (!update.isPrivate) {
    // A group hears one line, and only when it spoke to the bot in words.
    if (update.kind === "command" || update.kind === "text") await ports.send({ chatId: update.chatId, text: renderSupportWordingBilingual("not_private", wording) });
    return "not_private";
  }

  // ── Who is it ──
  const saved = await ports.findIdentity(update.chatId);
  const linkToken = update.kind === "command" && update.command === "start" ? update.argument : null;
  let identity = saved;
  let context: SupportHelpContext | null = null;
  let connectedNow = false;
  /** True when this very message was the proof (the emailed code, or an HR ID one of this Telegram's links names): it is not their question. */
  let provedByCode = false;
  /** This Telegram's notification links, read once however many checks below ask. */
  let linkedHrIds: string[] | null = null;
  const notificationHrIds = async () => (linkedHrIds ??= await ports.findNotificationHrIds(update.chatId));

  if (linkToken) {
    const link = await ports.consumeHelpLink(linkToken, update.chatId);
    if (link) {
      identity = { chatId: update.chatId, hrId: link.hrId, language: saved?.language ?? null, linkedVia: "help_link", loginId: link.loginId };
      await ports.saveIdentity(identity);
      context = link.context;
      connectedNow = !saved || !hrIdsMatch(saved.hrId, link.hrId);
    } else if (!saved) {
      await askToConfirm(update, ports, wording, "link_invalid");
      return "link_invalid";
    }
  }

  // A tie that rests on the notification connection lasts only as long as that connection does: once the
  // person disconnects Telegram in Phoenix, or the link moves to another account, this chat is nobody
  // again and is asked who it is. (The saved row itself is never removed on a disconnect.)
  if (saved && identity === saved && saved.linkedVia === "notification_connection") {
    if (!(await notificationHrIds()).some((hrId) => hrIdsMatch(hrId, saved.hrId))) identity = null;
  }

  let person = identity ? await ports.loadPerson(identity.hrId) : null;
  // The saved tie names somebody who is no longer served, but the Telegram may be in other hands now (a
  // company line passed on, a re-hire under a new HR ID). The tie is set aside and the chat is asked who
  // it is, so the Confirm button, the emailed code and a newer notification link are all reached.
  const setAsideHrId = saved && identity === saved && !person ? saved.hrId : null;
  if (setAsideHrId) identity = null;

  if (!identity) {
    const hrIds = (await notificationHrIds()).filter((hrId) => !setAsideHrId || !hrIdsMatch(hrId, setAsideHrId));
    // A Telegram linked to several people, and the HR ID typed is one of them: that Telegram is already proved
    // to belong to it, so it is accepted at once (owner, 9 Dec 2026: "HR ID + quick check"). Anybody else, and
    // an HR ID that is not one of them, still gets the emailed code.
    const claimed = hrIds.length > 1 && update.kind === "text" ? parseSupportIdentityClaim(update.text) : null;
    const linked = claimed?.kind === "identifier" ? hrIds.find((hrId) => hrIdsMatch(hrId, claimed.identifier)) : undefined;
    if (hrIds.length === 1 || linked) {
      identity = { chatId: update.chatId, hrId: linked ?? hrIds[0]!, language: null, linkedVia: "notification_connection", loginId: null };
      if (linked) provedByCode = true;
    } else {
      const answered = await unidentified(update, ports, wording, hrIds.length > 1, setAsideHrId !== null);
      if (typeof answered === "string") return answered;
      identity = answered;
      provedByCode = true;
    }
    await ports.saveIdentity(identity);
    person = await ports.loadPerson(identity.hrId);
  }

  if (!person) {
    await ports.send({ chatId: update.chatId, text: renderSupportWordingBilingual("account_inactive", wording) });
    return "inactive";
  }

  // ── The owner's own buttons and replies, in his own chat ──
  if (!provedByCode && (await ports.ownerConsole({ person, update }))) return "console";

  // ── Which ticket ──
  const now = ports.now();
  let open = await ports.findOpen(update.chatId);
  const base: Omit<Turn, "language"> = { chatId: update.chatId, firstName: person.firstName || update.firstName || "", now, person, ports, wording };
  const fallback: SupportBotLanguage = open?.language ?? identity.language ?? update.languageHint ?? "en";

  if (open && (!hrIdsMatch(open.hrId, person.hrId) || olderThan(open.lastMessageAt, now, SUPPORT_IDLE_HOURS * HOUR_MS))) {
    // Left since yesterday, or another person's: closed quietly, and this message starts a fresh ticket.
    await closeTicket({ ...base, language: fallback }, open, "idle", null);
    open = null;
  }

  const written = detectSupportLanguage(writtenWords(update));
  let turn: Turn = { ...base, language: written ?? fallback };
  if (written) await ports.touchIdentity(update.chatId, written);

  // ── A screen the owner said is failing: told once, before their own message is answered ──
  if (ports.tellOfOutages) await ports.tellOfOutages({ chatId: update.chatId, language: turn.language, person });

  if (provedByCode) {
    // The six digits were the proof, not a question: greet them by name and show what the bot can do.
    await say(turn, open, { buttons: [...SUPPORT_MAIN_MENU], key: "connected" });
    return "answered";
  }

  switch (update.kind) {
    case "other":
      // A sticker, a file, a location: nothing to read. The menu, and the ticket is left as it stands.
      await say(turn, open, { buttons: [...SUPPORT_MAIN_MENU], key: "menu_unclear" });
      return "answered";
    case "command":
      return command(turn, open, update.command, context, connectedNow);
    case "tap":
      return pressed(turn, open, update.data);
    case "text":
      return listen(turn, open, { fileId: null, kind: "text", words: update.text });
    case "photo": {
      await ports.typing(update.chatId);
      // Read before anything is decided: a screenshot of a notice says what is wrong without a typed word.
      const picture = await ports.readPicture(update.fileId);
      return listen(turn, open, { fileId: update.fileId, kind: "photo", picture, words: update.caption });
    }
    case "voice": {
      await ports.typing(update.chatId);
      const words = (await ports.transcribe(update.fileId, update.mimeType))?.trim() || null;
      const spoken = detectSupportLanguage(words);
      if (spoken) {
        turn = { ...turn, language: spoken };
        await ports.touchIdentity(update.chatId, spoken);
      }
      return listen(turn, open, { fileId: update.fileId, kind: "voice", words });
    }
  }
}

/**
 * The desk itself failed on a message. The person is told so ONLY when the sentence is true — the ticket
 * exists and the owner has it ("Your message is saved and Omar Gawish has been told"). When even that
 * cannot be done, nothing is sent: a false comfort is worse than a silence the error log already carries.
 * Returns whether the person was told. It never throws.
 */
export async function handleSupportBotFailure(update: SupportBotUpdate, ports: SupportDeskPorts): Promise<boolean> {
  if (!update.isPrivate) return false;
  try {
    const identity = await ports.findIdentity(update.chatId);
    const person = identity ? await ports.loadPerson(identity.hrId) : null;
    if (!identity || !person) return false;
    const wording = await ports.loadWording();
    const now = ports.now();
    const found = await ports.findOpen(update.chatId);
    const language: SupportBotLanguage = detectSupportLanguage(writtenWords(update)) ?? found?.language ?? identity.language ?? update.languageHint ?? "en";
    const turn: Turn = { chatId: update.chatId, firstName: person.firstName || update.firstName || "", language, now, person, ports, wording };
    const conversation = found && hrIdsMatch(found.hrId, person.hrId) ? found : found ? null : await openTicket(turn, initialCoachState());
    if (!conversation) return false;

    const said = writtenWords(update) ?? conversation.lastSaid;
    const summary = supportHandoverSummary({ customerName: conversation.coach.customerName, reason: "bot_error", said });
    const at = now.toISOString();
    await ports.updateConversation(conversation, {
      handedOverAt: at,
      handoverReason: "bot_error",
      lastMessageAt: at,
      lastMessagePreview: preview(said) ?? conversation.lastMessagePreview,
      lastSaid: said,
      ownerNoticeAt: at,
      status: "handed_over",
      summary,
      unreadForOwner: conversation.unreadForOwner + 1,
    });
    await ports.notifyOwner({ conversationId: conversation.id, hrId: conversation.hrId, kind: "handover", personName: conversation.personName, reason: "bot_error", summary, ticketNumber: conversation.ticketNumber });
    await say(turn, conversation, { key: "bot_error" });
    return true;
  } catch {
    return false;
  }
}
