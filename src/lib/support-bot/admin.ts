// Phoenix Support — the owner's side of the desk: his list, a ticket's thread, his reply, "I'll handle it",
// closing a ticket, saving an answer for next time, the bot's wording, and connecting the bot.
//
// WHO MAY CALL WHAT. Employees' chats (the list, a thread, a reply, "I'll handle it", closing) are the
// Super Admin's — and, only while his away switch is on, the one stand-in he named (owner, 6 Dec 2026:
// "EVERYTHING"; `supportDeskRole`, rules.ts). The desk itself — the wording, the connection, the Get help
// dial, saved answers, guide pages, the away switch — is the Super Admin's alone (`canManageSupportBot`).
// Every route asks before it calls anything here, and so does the owner's console on Telegram (console.ts).
// What this file hands a browser carries no Telegram number and no HR id: a person is their name, a ticket
// is PS-1001, and every time is already written out in Cairo's clock — on the server, so the phone and the
// server can never draw two different strings.

import { writeAuditLog } from "@/lib/admin/audit";
import { hasAiApiKey } from "@/lib/ai/openai-client";
import { ApiError, validationError } from "@/lib/http/api-errors";
import { isUuid } from "@/lib/http/uuid";
import { logError } from "@/lib/observability/log";
import { supportLoggable } from "@/lib/support-bot/loggable";
import { isSupportPictureReadingConfigured } from "@/lib/support-bot/picture-reader";
import {
  SUPPORT_ADMIN_API,
  SUPPORT_BOT_LANGUAGES,
  SUPPORT_OWNER_REPLY_MAX,
  formatSupportTicket,
  supportHandoverLabel,
  supportPreviewLine,
  supportResendPlan,
  supportSendProblem,
  type SupportBotLanguage,
  type SupportDeskRole,
} from "@/lib/support-bot/rules";
import { SUPPORT_ANSWER_QUESTION_PENDING, createSupportAnswer, listSupportAnswers, type SupportSavedAnswer } from "@/lib/support-bot/owner-store";
import {
  countSupportConversations,
  getSupportConversation,
  listSupportConversations,
  listSupportMessages,
  loadSupportPerson,
  loadSupportWordingOverrides,
  markSupportConversationsRead,
  recordSupportMessage,
  resetSupportWording,
  saveSupportWording,
  updateSupportConversation,
  type SupportConversation,
  type SupportConversationStatus,
  type SupportMessage,
} from "@/lib/support-bot/store";
import {
  getSupportBotWebhookStatus,
  provisionSupportBot,
  resolveSupportBotUsername,
  sendSupportBotMessage,
  supportBotToken,
  type SupportBotProvisionReport,
} from "@/lib/support-bot/telegram-api";
import { isSupportVoiceConfigured } from "@/lib/support-bot/voice";
import {
  SUPPORT_WORDING,
  SUPPORT_WORDING_GROUPS,
  isSupportWordingKey,
  renderSupportWording,
  supportWordingDefault,
  supportWordingOverrideKey,
  supportWordingTokens,
  supportWordingViolations,
  type SupportWordingGroup,
} from "@/lib/support-bot/wording";

const LIST_LIMIT = 200;
/** What the desk writes where a ticket carries no name. */
export const SUPPORT_NAME_NOT_ON_FILE = "Name not on file";

/**
 * Who is acting on the desk. `role` is the answer `supportDeskRole` gave for this request (absent = the
 * owner, which is all Phase 1 had). `name` is the person's own name: a stand-in's words reach the employee
 * under it, never under the owner's.
 */
export type SupportDeskActor = { hrId: string | null; loginId: string | null; name?: string | null; role?: SupportDeskRole };

/** What a stand-in is called when their name could not be read. Never the owner's name. */
const STAND_IN_FALLBACK = { ar: "الموارد البشرية", en: "Human Resources" } as const;

function standInName(actor: SupportDeskActor, language: SupportBotLanguage): string | null {
  if (actor.role !== "stand_in") return null;
  return actor.name?.trim() || STAND_IN_FALLBACK[language];
}

const CAIRO = new Intl.DateTimeFormat("en-GB", { day: "numeric", hour: "2-digit", hour12: false, minute: "2-digit", month: "short", timeZone: "Africa/Cairo", year: "numeric" });

/** "5 Dec 2026, 22:14" on Cairo's clock, or null for a time that is not one. */
export function supportCairoTime(iso: string | null | undefined): string | null {
  const at = iso ? Date.parse(iso) : Number.NaN;
  return Number.isFinite(at) ? CAIRO.format(new Date(at)) : null;
}

const CAIRO_CLOCK = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hour12: false, minute: "2-digit", timeZone: "Africa/Cairo" });

/** "22:14" on Cairo's clock, or null for a time that is not one. For a moment inside the next hour. */
export function supportCairoClock(iso: string | null | undefined): string | null {
  const at = iso ? Date.parse(iso) : Number.NaN;
  return Number.isFinite(at) ? CAIRO_CLOCK.format(new Date(at)) : null;
}

/**
 * What `supportSendProblem` is told about a message the watch is still offering again (resend.ts), or null
 * once its hour has passed: a notice must never promise a try that can no longer start.
 */
function stillTrying(until: string | null | undefined, now: Date): { untilText: string | null } | null {
  const at = until ? Date.parse(until) : Number.NaN;
  return Number.isFinite(at) && at > now.getTime() ? { untilText: supportCairoClock(until) } : null;
}

// ── The list and a thread ──

export type SupportTicketView = {
  closedAtText: string | null;
  createdAtText: string | null;
  customerName: string | null;
  /** A reply drafted for whoever answers the ticket. Sent to nobody until they press Send. */
  draft: string | null;
  handedOverAtText: string | null;
  /** Who pressed "I'll handle it", and when; null while nobody has. */
  handlingAtText: string | null;
  handlingBy: string | null;
  id: string;
  language: SupportBotLanguage;
  lastMessageAtText: string | null;
  lastMessagePreview: string | null;
  personName: string;
  /** Why it reached the owner, in his words; null while the bot is still helping. */
  reason: string | null;
  solved: boolean | null;
  status: SupportConversationStatus;
  summary: string | null;
  ticket: string;
  topic: "validation" | "other" | null;
  unread: number;
};

export type SupportMessageView = {
  author: SupportMessage["author"];
  body: string | null;
  /** True for a reply the stand-in sent, so the screen never shows it as the Super Admin's own. */
  byStandIn: boolean;
  createdAtText: string | null;
  /** Where the owner's browser opens the voice note or photo, or null when the message has none. */
  fileUrl: string | null;
  id: string;
  kind: SupportMessage["kind"];
  /** When a later try reached the person, for a message that did not arrive on its first sending. Null otherwise. */
  lateAtText: string | null;
  /** What the bot read in a picture the person sent: what it shows, then the words in it. */
  pictureText: string | null;
  /**
   * Why it did not reach the person, in plain words (`supportSendProblem`). Null when it was delivered.
   * While the watch is still offering it again, the words say so and say not to send it again.
   */
  sendError: string | null;
};

export type SupportThreadView = { messages: SupportMessageView[]; ticket: SupportTicketView };
export type SupportDeskCounts = Record<SupportConversationStatus, number>;
export type SupportDeskBoard = { counts: SupportDeskCounts; thread: SupportThreadView | null; tickets: SupportTicketView[] };

export function supportTicketView(conversation: SupportConversation): SupportTicketView {
  return {
    closedAtText: supportCairoTime(conversation.closedAt),
    createdAtText: supportCairoTime(conversation.createdAt),
    customerName: conversation.coach.customerName,
    draft: conversation.status === "handed_over" ? conversation.draft : null,
    handedOverAtText: supportCairoTime(conversation.handedOverAt),
    handlingAtText: supportCairoTime(conversation.handlingAt),
    handlingBy: conversation.handlingAt ? conversation.handlingBy?.trim() || "Somebody" : null,
    id: conversation.id,
    language: conversation.language,
    lastMessageAtText: supportCairoTime(conversation.lastMessageAt),
    lastMessagePreview: conversation.lastMessagePreview,
    personName: conversation.personName?.trim() || SUPPORT_NAME_NOT_ON_FILE,
    reason: conversation.handoverReason ? supportHandoverLabel(conversation.handoverReason) : null,
    solved: conversation.solved,
    status: conversation.status,
    summary: conversation.summary,
    ticket: formatSupportTicket(conversation.ticketNumber),
    topic: conversation.topic,
    unread: conversation.unreadForOwner,
  };
}

export function supportFileUrl(conversationId: string, messageId: string): string {
  return `${SUPPORT_ADMIN_API}/file?ticket=${encodeURIComponent(conversationId)}&message=${encodeURIComponent(messageId)}`;
}

export function supportMessageView(conversationId: string, message: SupportMessage, now: Date = new Date()): SupportMessageView {
  return {
    author: message.author,
    body: message.body,
    byStandIn: message.author === "owner" && message.wordingKey === "standin_reply",
    createdAtText: supportCairoTime(message.createdAt),
    fileUrl: message.hasFile ? supportFileUrl(conversationId, message.id) : null,
    id: message.id,
    kind: message.kind,
    lateAtText: message.sendError ? null : supportCairoTime(message.resentAt),
    pictureText: message.pictureText,
    sendError: supportSendProblem(message.sendError, stillTrying(message.resendUntil, now)),
  };
}

async function requireTicket(conversationId: string): Promise<SupportConversation> {
  const conversation = isUuid(conversationId) ? await getSupportConversation(conversationId) : null;
  if (!conversation) throw new ApiError(404, "not_found", "That ticket could not be found.");
  return conversation;
}

export async function loadSupportDeskCounts(): Promise<SupportDeskCounts> {
  const [handedOver, open, closed] = await Promise.all([countSupportConversations("handed_over"), countSupportConversations("open"), countSupportConversations("closed")]);
  return { closed, handed_over: handedOver, open };
}

export async function loadSupportTickets(status: SupportConversationStatus): Promise<SupportTicketView[]> {
  return (await listSupportConversations(status, LIST_LIMIT)).map(supportTicketView);
}

/**
 * One ticket with everything said in it. Opening it is reading it: the unread count is cleared here, so
 * the list's number and the bell agree with what the owner has actually seen.
 *
 * The clearing is the NARROW write, the one All chats uses: the count and nothing else, and only while
 * nothing has been said on the ticket since it was read here. Never `updateSupportConversation` for this:
 * that writes the ticket's whole saved state back from the copy read above, so a follow-up that arrived in
 * between was marked as read unseen, and the bot's record of when it last acknowledged the person and
 * alerted the owner went back to the older one (6 Dec 2026).
 */
export async function loadSupportThread(conversationId: string): Promise<SupportThreadView> {
  const conversation = await requireTicket(conversationId);
  const messages = await listSupportMessages(conversation.id);
  if (conversation.unreadForOwner > 0) await markSupportConversationsRead([conversation]);
  return { messages: messages.map((message) => supportMessageView(conversation.id, message)), ticket: supportTicketView({ ...conversation, unreadForOwner: 0 }) };
}

export async function loadSupportDeskBoard(input: { status: SupportConversationStatus; ticketId: string | null }): Promise<SupportDeskBoard> {
  const thread = input.ticketId && isUuid(input.ticketId) ? await loadSupportThread(input.ticketId).catch(() => null) : null;
  const [counts, tickets] = await Promise.all([loadSupportDeskCounts(), loadSupportTickets(thread?.ticket.status ?? input.status)]);
  return { counts, thread, tickets };
}

// ── His reply, and closing ──

function auditActor(actor: SupportDeskActor): string | null {
  return actor.loginId ?? actor.hrId ?? null;
}

function notWithOwner(conversation: SupportConversation): ApiError {
  return new ApiError(
    409,
    "not_with_owner",
    conversation.status === "closed" ? "This ticket is closed. The person can write to the bot again to open a new one." : "The bot is still helping with this ticket. It reaches you if the bot cannot solve it.",
  );
}

/** `unrecorded`: the reply REACHED the person but could not be kept on the ticket. It must not be sent again. */
export type SupportReplyResult = { delivered: boolean; error: string | null; unrecorded: boolean };

/**
 * Sends the owner's own words to the person, under his name, and keeps them on the thread — or, while he
 * is away, the stand-in's words under THE STAND-IN'S name ("on behalf of Omar Gawish"). A message Telegram
 * refused is still kept — marked not delivered — so the thread never claims a reply the person did not
 * get. Only a ticket that is with the owner can be answered: one the bot is still helping with is
 * read-only, and a closed one is finished ("write to me again" opens a new ticket). A sent reply clears
 * the drafted one: a suggestion is for the first answer, not for every answer after it.
 *
 * 🔴 ONCE THE WORDS ARE WITH THE PERSON, THIS NEVER THROWS. Keeping the reply on the ticket comes after
 * the send, and a database that fails then must not turn a delivered reply into "it failed": he would
 * type it and send it again, and the employee would be answered twice. It answers `unrecorded: true`
 * instead, and both the screen and his Telegram say so in words.
 */
export async function replyToSupportTicket(input: { actor: SupportDeskActor; conversationId: string; text: string }): Promise<SupportReplyResult> {
  const text = input.text.replace(/\r\n/g, "\n").trim();
  if (!text) throw validationError("Write the reply first.");
  if (text.length > SUPPORT_OWNER_REPLY_MAX) throw validationError(`This reply is ${text.length} characters; one message holds ${SUPPORT_OWNER_REPLY_MAX}. Send it in two parts.`);
  const conversation = await requireTicket(input.conversationId);
  if (conversation.status !== "handed_over") throw notWithOwner(conversation);

  const wording = await loadSupportWordingOverrides();
  const standIn = standInName(input.actor, conversation.language);
  const wordingKey = standIn ? "standin_reply" : "owner_reply";
  // The words as the person reads them, under the name they go out under. Kept as they were offered when
  // Telegram did not take them: a later try sends exactly this, never a text rendered again.
  const rendered = renderSupportWording(wordingKey, conversation.language, wording, standIn ? { name: standIn, text } : { text });
  const sent = await sendSupportBotMessage({ chatId: conversation.chatId, text: rendered });
  const now = new Date();
  const at = now.toISOString();
  const resend = supportResendPlan(sent, { kind: "reply", text: rendered }, now);
  try {
    await recordSupportMessage({
      author: "owner",
      body: text,
      conversationId: conversation.id,
      direction: "out",
      kind: "text",
      ...(resend ? { resend } : {}),
      sendError: sent.ok ? null : sent.error,
      sentByHrId: input.actor.hrId,
      telegramMessageId: sent.ok ? sent.messageId : null,
      wordingKey,
    });
    // The list is read by the owner and, while he is away, by the stand-in: a stand-in's line carries their name.
    await updateSupportConversation(conversation, {
      // Answered only when the words reached the person: a refused send leaves the ticket waiting.
      ...(sent.ok ? { answeredAt: at } : {}),
      draft: null,
      lastMessageAt: at,
      lastMessagePreview: `${standIn ?? "You"}: ${supportPreviewLine(text) ?? ""}`,
      unreadForOwner: 0,
    });
    await writeAuditLog({
      actorLoginId: auditActor(input.actor),
      entityId: conversation.id,
      entityType: "support_bot_ticket",
      newValues: { delivered: sent.ok, length: text.length, standIn: Boolean(standIn), ticket: formatSupportTicket(conversation.ticketNumber) },
      summary: `Replied on Phoenix Support ticket ${formatSupportTicket(conversation.ticketNumber)}${standIn ? " as the stand-in" : ""}.`,
    });
  } catch (error) {
    // Nothing reached the person: "it failed" is true, and trying again answers nobody twice.
    if (!sent.ok) throw error;
    logError("A Phoenix Support reply reached the person but could not be kept on the ticket.", { error: supportLoggable(error), labels: { event: "support_bot_reply_unrecorded" } });
    return { delivered: true, error: null, unrecorded: true };
  }
  // The reply is on the ticket by here, so a kept one WILL be offered again: only then does the notice say so.
  return { delivered: sent.ok, error: sent.ok ? null : supportSendProblem(sent.error, stillTrying(resend?.until, now)), unrecorded: false };
}

/** Closes a ticket and tells the person so, in their language. Works on a ticket the bot is still helping with too. */
export async function closeSupportTicket(input: { actor: SupportDeskActor; conversationId: string; solved: boolean }): Promise<{ delivered: boolean; error: string | null }> {
  const conversation = await requireTicket(input.conversationId);
  if (conversation.status === "closed") throw new ApiError(409, "already_closed", "This ticket is already closed.");
  const wording = await loadSupportWordingOverrides();
  const standIn = standInName(input.actor, conversation.language);
  const wordingKey = standIn ? "closed_by_standin" : "closed_by_owner";
  const ticket = formatSupportTicket(conversation.ticketNumber);
  const body = renderSupportWording(wordingKey, conversation.language, wording, standIn ? { name: standIn, ticket } : { ticket });
  const at = new Date().toISOString();
  // Closed first: a person who is told "closed" must not be able to keep adding to it.
  await updateSupportConversation(conversation, { closedAt: at, closedBy: "owner", lastMessageAt: at, solved: input.solved, status: "closed", unreadForOwner: 0 });
  const sent = await sendSupportBotMessage({ chatId: conversation.chatId, text: body });
  const now = new Date();
  const resend = supportResendPlan(sent, { kind: "note", text: body }, now);
  await recordSupportMessage({
    author: "bot",
    body,
    conversationId: conversation.id,
    direction: "out",
    kind: "text",
    ...(resend ? { resend } : {}),
    sendError: sent.ok ? null : sent.error,
    sentByHrId: input.actor.hrId,
    telegramMessageId: sent.ok ? sent.messageId : null,
    wordingKey,
  });
  await writeAuditLog({
    actorLoginId: auditActor(input.actor),
    entityId: conversation.id,
    entityType: "support_bot_ticket",
    newValues: { delivered: sent.ok, solved: input.solved, standIn: Boolean(standIn), status: "closed", ticket },
    oldValues: { status: conversation.status },
    summary: `Closed Phoenix Support ticket ${ticket} as ${input.solved ? "solved" : "not solved"}${standIn ? ", as the stand-in" : ""}.`,
  });
  return { delivered: sent.ok, error: sent.ok ? null : supportSendProblem(sent.error, stillTrying(resend?.until, now)) };
}

/** The acting Super Admin's own name for the desk's list; the screen's request carries none, Telegram's does. */
async function ownerNameOf(actor: SupportDeskActor): Promise<string> {
  const given = actor.name?.trim();
  if (given) return given;
  const person = actor.hrId ? await loadSupportPerson(actor.hrId).catch(() => null) : null;
  return person?.fullName.trim() || "The HR Manager";
}

/**
 * "I'll handle it": the ticket is marked as being dealt with by a named person, and the employee is told
 * somebody has seen it. It stays with the owner and can still be answered or closed; what changes is that
 * it stops being repeated in the digests, and everybody who can open the desk sees who took it.
 */
export async function takeSupportTicket(input: { actor: SupportDeskActor; conversationId: string }): Promise<{ delivered: boolean; error: string | null }> {
  const conversation = await requireTicket(input.conversationId);
  if (conversation.status !== "handed_over") throw notWithOwner(conversation);
  if (conversation.handlingAt) throw new ApiError(409, "already_handling", `${conversation.handlingBy?.trim() || "Somebody"} is already handling this ticket.`);

  const wording = await loadSupportWordingOverrides();
  const standIn = standInName(input.actor, conversation.language);
  const wordingKey = standIn ? "standin_handling" : "owner_handling";
  const ticket = formatSupportTicket(conversation.ticketNumber);
  const body = renderSupportWording(wordingKey, conversation.language, wording, standIn ? { name: standIn, ticket } : { ticket });
  const at = new Date().toISOString();
  // Marked first: the digest must stop repeating it even when Telegram refuses the note to the employee.
  await updateSupportConversation(conversation, { handlingAt: at, handlingBy: standIn ?? (await ownerNameOf(input.actor)), unreadForOwner: 0 });
  const sent = await sendSupportBotMessage({ chatId: conversation.chatId, text: body });
  const now = new Date();
  const resend = supportResendPlan(sent, { kind: "note", text: body }, now);
  await recordSupportMessage({
    author: "bot",
    body,
    conversationId: conversation.id,
    direction: "out",
    kind: "text",
    ...(resend ? { resend } : {}),
    sendError: sent.ok ? null : sent.error,
    sentByHrId: input.actor.hrId,
    telegramMessageId: sent.ok ? sent.messageId : null,
    wordingKey,
  });
  await writeAuditLog({
    actorLoginId: auditActor(input.actor),
    entityId: conversation.id,
    entityType: "support_bot_ticket",
    newValues: { delivered: sent.ok, handling: true, standIn: Boolean(standIn), ticket },
    summary: `Took Phoenix Support ticket ${ticket} to handle personally${standIn ? ", as the stand-in" : ""}.`,
  });
  return { delivered: sent.ok, error: sent.ok ? null : supportSendProblem(sent.error, stillTrying(resend?.until, now)) };
}

// ── An answer worth keeping ──

/** A saved answer's question is one line the label step reads; this is the longest the table keeps. */
export const SUPPORT_ANSWER_QUESTION_MAX = 500;

const oneLine = (value: string | null | undefined): string => String(value ?? "").replace(/\s+/g, " ").trim();

/**
 * What "Save this answer for next time" would save for a ticket: the last reply THE OWNER sent that
 * reached the person, and the question it answered — the person's own last words before that reply.
 * Pure, so the choice is tested without a database. Null when there is no delivered reply of his to save.
 *
 * A stand-in's reply is never offered: a saved answer is sent to other employees as "Omar Gawish answered
 * this question before", so it has to be his.
 *
 * 🔴 THE QUESTION IS ONLY EVER THE PERSON'S OWN TYPED WORDS. When there are none before the reply (they
 * tapped buttons, or sent a picture with no caption) the question comes back EMPTY and the caller asks
 * for one. The ticket's summary is never used in its place: it is written for the owner and can name a
 * customer, or the colleague a request is waiting on — and a saved question is shown to the label step
 * for every employee who writes afterwards.
 */
export function supportAnswerFromThread(messages: readonly SupportMessage[]): { answerText: string; question: string } | null {
  let replyAt = -1;
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index]!;
    if (message.author === "owner" && message.wordingKey === "owner_reply" && !message.sendError && oneLine(message.body)) {
      replyAt = index;
      break;
    }
  }
  if (replyAt < 0) return null;
  let question = "";
  for (let index = replyAt - 1; index >= 0 && !question; index -= 1) {
    const message = messages[index]!;
    if (message.author === "person" && (message.kind === "text" || message.kind === "voice" || message.kind === "photo")) question = oneLine(message.body);
  }
  if (question.length < 3) question = "";
  return { answerText: String(messages[replyAt]!.body ?? "").trim(), question: question.slice(0, SUPPORT_ANSWER_QUESTION_MAX) };
}

/**
 * Keeps the owner's reply on a ticket as an answer the bot may give again (plan: "an approved answer goes
 * into the guide"). Pressing Save is the approval — the text is his own, already sent under his name.
 * The Super Admin's alone, like every other text the bot may send by itself.
 *
 * `pending`: the ticket holds no typed question of the person's and none was given, so the answer is kept
 * SWITCHED OFF under a placeholder until he writes its question on the Saved answers tab. It is never
 * filed under the ticket's summary instead (see `supportAnswerFromThread`).
 */
export async function saveSupportAnswerFromTicket(input: {
  actor: SupportDeskActor;
  conversationId: string;
  question?: string | null;
}): Promise<{ already: boolean; answer: SupportSavedAnswer; pending: boolean }> {
  if (input.actor.role === "stand_in") throw new ApiError(403, "forbidden", "Only the Super Admin can save an answer for the bot to give again.");
  const conversation = await requireTicket(input.conversationId);
  const found = supportAnswerFromThread(await listSupportMessages(conversation.id));
  if (!found) throw validationError("Send your reply on this ticket first. The answer that is saved is the last reply of yours that reached the person.");
  const typed = (oneLine(input.question) || found.question).slice(0, SUPPORT_ANSWER_QUESTION_MAX);
  const pending = typed.length < 3 || typed === SUPPORT_ANSWER_QUESTION_PENDING;
  const question = pending ? SUPPORT_ANSWER_QUESTION_PENDING : typed;
  const same = (await listSupportAnswers()).find((answer) => answer.answerText === found.answerText && answer.question === question);
  if (same) return { already: true, answer: same, pending };
  const answer = await createSupportAnswer({ actorHrId: input.actor.hrId, answerText: found.answerText, conversationId: conversation.id, isActive: !pending, language: conversation.language, question });
  await writeAuditLog({
    actorLoginId: auditActor(input.actor),
    entityId: answer.id,
    entityType: "support_bot_settings",
    newValues: { answerLength: answer.answerText.length, question, switchedOn: !pending, ticket: formatSupportTicket(conversation.ticketNumber) },
    summary: pending
      ? `Kept the reply on Phoenix Support ticket ${formatSupportTicket(conversation.ticketNumber)} as a saved answer, switched off until its question is written.`
      : `Saved the reply on Phoenix Support ticket ${formatSupportTicket(conversation.ticketNumber)} as an answer the bot may give again.`,
  });
  return { already: false, answer, pending };
}

// ── The bot's wording ──

export type SupportWordingRowView = {
  button: boolean;
  group: SupportWordingGroup;
  key: string;
  texts: Record<SupportBotLanguage, { original: string; saved: string | null }>;
  /** The blanks the bot fills in when it sends this text, e.g. ["ticket"]. */
  tokens: string[];
  when: string;
};

export type SupportWordingView = { groups: ReadonlyArray<{ id: SupportWordingGroup; title: string }>; rows: SupportWordingRowView[] };

export async function loadSupportWordingView(): Promise<SupportWordingView> {
  const saved = await loadSupportWordingOverrides();
  const rows = SUPPORT_WORDING.map((entry): SupportWordingRowView => ({
    button: entry.group === "buttons",
    group: entry.group,
    key: entry.key,
    texts: {
      ar: { original: entry.ar, saved: saved.get(supportWordingOverrideKey(entry.key, "ar")) ?? null },
      en: { original: entry.en, saved: saved.get(supportWordingOverrideKey(entry.key, "en")) ?? null },
    },
    tokens: supportWordingTokens(entry.en),
    when: entry.when,
  }));
  return { groups: SUPPORT_WORDING_GROUPS, rows };
}

function wordingTarget(key: unknown, language: unknown): { key: Parameters<typeof supportWordingDefault>[0]; language: SupportBotLanguage } {
  const found = SUPPORT_BOT_LANGUAGES.find((candidate) => candidate === language);
  if (!isSupportWordingKey(key) || !found) throw validationError("That is not a text the bot uses.");
  return { key, language: found };
}

export async function saveSupportWordingByOwner(input: { actor: SupportDeskActor; bodyText: unknown; key: unknown; language: unknown }): Promise<void> {
  const target = wordingTarget(input.key, input.language);
  const bodyText = typeof input.bodyText === "string" ? input.bodyText.replace(/\r\n/g, "\n").trim() : "";
  const problems = supportWordingViolations({ bodyText, ...target });
  if (problems.length > 0) throw validationError(problems.join(" "));
  // Saving the original back is a reset: no row is kept that would go stale when the original is improved.
  if (bodyText === supportWordingDefault(target.key, target.language)) await resetSupportWording(target);
  else await saveSupportWording({ actorHrId: input.actor.hrId, bodyText, ...target });
  await writeAuditLog({
    actorLoginId: auditActor(input.actor),
    entityId: `${target.key}:${target.language}`,
    entityType: "support_bot_settings",
    newValues: { bodyText, key: target.key, language: target.language },
    oldValues: { bodyText: supportWordingDefault(target.key, target.language) },
    summary: `Changed the Phoenix Support wording "${target.key}" (${target.language === "ar" ? "Arabic" : "English"}).`,
  });
}

export async function resetSupportWordingByOwner(input: { actor: SupportDeskActor; key: unknown; language: unknown }): Promise<void> {
  const target = wordingTarget(input.key, input.language);
  await resetSupportWording(target);
  await writeAuditLog({
    actorLoginId: auditActor(input.actor),
    entityId: `${target.key}:${target.language}`,
    entityType: "support_bot_settings",
    newValues: { key: target.key, language: target.language, reset: true },
    summary: `Put the Phoenix Support wording "${target.key}" (${target.language === "ar" ? "Arabic" : "English"}) back to the original.`,
  });
}

// ── Connecting the bot ──

export type SupportConnectionView = {
  /** Whether the bot can read what people write (without it, it works with buttons alone). */
  aiReady: boolean;
  botUsername: string | null;
  /** Whether the bot's key is set on this server. */
  keySet: boolean;
  /** Whether the bot can read a photo or a screenshot (without it, a picture is kept and the person is asked). */
  pictureReady: boolean;
  /** One plain sentence on where things stand. */
  state: "connected" | "key_missing" | "not_connected" | "unreachable";
  voiceReady: boolean;
  webhookError: string | null;
  webhookErrorAtText: string | null;
  waitingMessages: number | null;
};

export async function loadSupportConnection(): Promise<SupportConnectionView> {
  const base = { aiReady: hasAiApiKey(), pictureReady: isSupportPictureReadingConfigured(), voiceReady: isSupportVoiceConfigured() };
  if (!supportBotToken()) {
    return { ...base, botUsername: null, keySet: false, state: "key_missing", waitingMessages: null, webhookError: null, webhookErrorAtText: null };
  }
  const [botUsername, webhook] = await Promise.all([resolveSupportBotUsername(), getSupportBotWebhookStatus()]);
  const state: SupportConnectionView["state"] = !webhook.checked || !botUsername ? "unreachable" : webhook.urlMatchesExpected === true ? "connected" : "not_connected";
  return {
    ...base,
    botUsername,
    keySet: true,
    state,
    waitingMessages: webhook.pendingUpdateCount,
    webhookError: webhook.lastErrorMessage ?? webhook.error,
    webhookErrorAtText: supportCairoTime(webhook.lastErrorAt),
  };
}

/** Points the bot at this Phoenix and publishes its menu and description. Safe to press again. */
export async function connectSupportBot(actor: SupportDeskActor): Promise<{ connection: SupportConnectionView; report: Pick<SupportBotProvisionReport, "ok" | "steps"> }> {
  const report = await provisionSupportBot();
  await writeAuditLog({
    actorLoginId: auditActor(actor),
    entityId: "connection",
    entityType: "support_bot_settings",
    newValues: { ok: report.ok, steps: report.steps.map((step) => ({ ok: step.ok, step: step.step })) },
    summary: report.ok ? "Connected the Phoenix Support bot to Phoenix." : "Tried to connect the Phoenix Support bot; it is not connected yet.",
  });
  return { connection: await loadSupportConnection(), report: { ok: report.ok, steps: report.steps } };
}
