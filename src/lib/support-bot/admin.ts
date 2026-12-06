// Phoenix Support — the owner's side of the desk: his list, a ticket's thread, his reply, closing a ticket,
// the bot's wording, and connecting the bot.
//
// THE SCREEN IS THE SUPER ADMIN'S ALONE and every route asks `canManageSupportBot` before it calls anything
// here (rules.ts). What this file hands a browser carries no Telegram number and no HR id: a person is their
// name, a ticket is PS-1001, and every time is already written out in Cairo's clock — on the server, so the
// phone and the server can never draw two different strings.

import { writeAuditLog } from "@/lib/admin/audit";
import { hasAiApiKey } from "@/lib/ai/openai-client";
import { ApiError, validationError } from "@/lib/http/api-errors";
import { isUuid } from "@/lib/http/uuid";
import { isSupportPictureReadingConfigured } from "@/lib/support-bot/picture-reader";
import {
  SUPPORT_ADMIN_API,
  SUPPORT_BOT_LANGUAGES,
  SUPPORT_OWNER_REPLY_MAX,
  formatSupportTicket,
  supportHandoverLabel,
  supportPreviewLine,
  supportSendProblem,
  type SupportBotLanguage,
} from "@/lib/support-bot/rules";
import {
  countSupportConversations,
  getSupportConversation,
  listSupportConversations,
  listSupportMessages,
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

export type SupportDeskActor = { hrId: string | null; loginId: string | null };

const CAIRO = new Intl.DateTimeFormat("en-GB", { day: "numeric", hour: "2-digit", hour12: false, minute: "2-digit", month: "short", timeZone: "Africa/Cairo", year: "numeric" });

/** "5 Dec 2026, 22:14" on Cairo's clock, or null for a time that is not one. */
export function supportCairoTime(iso: string | null | undefined): string | null {
  const at = iso ? Date.parse(iso) : Number.NaN;
  return Number.isFinite(at) ? CAIRO.format(new Date(at)) : null;
}

// ── The list and a thread ──

export type SupportTicketView = {
  closedAtText: string | null;
  createdAtText: string | null;
  customerName: string | null;
  handedOverAtText: string | null;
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
  createdAtText: string | null;
  /** Where the owner's browser opens the voice note or photo, or null when the message has none. */
  fileUrl: string | null;
  id: string;
  kind: SupportMessage["kind"];
  /** What the bot read in a picture the person sent: what it shows, then the words in it. */
  pictureText: string | null;
  /** Why it did not reach the person, in plain words (`supportSendProblem`). Null when it was delivered. */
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
    handedOverAtText: supportCairoTime(conversation.handedOverAt),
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

export function supportMessageView(conversationId: string, message: SupportMessage): SupportMessageView {
  return {
    author: message.author,
    body: message.body,
    createdAtText: supportCairoTime(message.createdAt),
    fileUrl: message.hasFile ? supportFileUrl(conversationId, message.id) : null,
    id: message.id,
    kind: message.kind,
    pictureText: message.pictureText,
    sendError: supportSendProblem(message.sendError),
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

/**
 * Sends the owner's own words to the person, under his name, and keeps them on the thread. A message
 * Telegram refused is still kept — marked not delivered — so the thread never claims a reply the person
 * did not get. Only a ticket that is with the owner can be answered: one the bot is still helping with is
 * read-only, and a closed one is finished ("write to me again" opens a new ticket).
 */
export async function replyToSupportTicket(input: { actor: SupportDeskActor; conversationId: string; text: string }): Promise<{ delivered: boolean; error: string | null }> {
  const text = input.text.replace(/\r\n/g, "\n").trim();
  if (!text) throw validationError("Write the reply first.");
  if (text.length > SUPPORT_OWNER_REPLY_MAX) throw validationError(`This reply is ${text.length} characters; one message holds ${SUPPORT_OWNER_REPLY_MAX}. Send it in two parts.`);
  const conversation = await requireTicket(input.conversationId);
  if (conversation.status !== "handed_over") {
    throw new ApiError(409, "not_with_owner", conversation.status === "closed" ? "This ticket is closed. The person can write to the bot again to open a new one." : "The bot is still helping with this ticket. It reaches you if the bot cannot solve it.");
  }

  const wording = await loadSupportWordingOverrides();
  const sent = await sendSupportBotMessage({ chatId: conversation.chatId, text: renderSupportWording("owner_reply", conversation.language, wording, { text }) });
  const at = new Date().toISOString();
  await recordSupportMessage({
    author: "owner",
    body: text,
    conversationId: conversation.id,
    direction: "out",
    kind: "text",
    sendError: sent.ok ? null : sent.error,
    sentByHrId: input.actor.hrId,
    telegramMessageId: sent.ok ? sent.messageId : null,
    wordingKey: "owner_reply",
  });
  await updateSupportConversation(conversation, { lastMessageAt: at, lastMessagePreview: `You: ${supportPreviewLine(text) ?? ""}`, unreadForOwner: 0 });
  await writeAuditLog({
    actorLoginId: auditActor(input.actor),
    entityId: conversation.id,
    entityType: "support_bot_ticket",
    newValues: { delivered: sent.ok, length: text.length, ticket: formatSupportTicket(conversation.ticketNumber) },
    summary: `Replied on Phoenix Support ticket ${formatSupportTicket(conversation.ticketNumber)}.`,
  });
  return { delivered: sent.ok, error: sent.ok ? null : supportSendProblem(sent.error) };
}

/** Closes a ticket and tells the person so, in their language. Works on a ticket the bot is still helping with too. */
export async function closeSupportTicket(input: { actor: SupportDeskActor; conversationId: string; solved: boolean }): Promise<{ delivered: boolean; error: string | null }> {
  const conversation = await requireTicket(input.conversationId);
  if (conversation.status === "closed") throw new ApiError(409, "already_closed", "This ticket is already closed.");
  const wording = await loadSupportWordingOverrides();
  const body = renderSupportWording("closed_by_owner", conversation.language, wording, { ticket: formatSupportTicket(conversation.ticketNumber) });
  const at = new Date().toISOString();
  // Closed first: a person who is told "closed" must not be able to keep adding to it.
  await updateSupportConversation(conversation, { closedAt: at, closedBy: "owner", lastMessageAt: at, solved: input.solved, status: "closed", unreadForOwner: 0 });
  const sent = await sendSupportBotMessage({ chatId: conversation.chatId, text: body });
  await recordSupportMessage({
    author: "bot",
    body,
    conversationId: conversation.id,
    direction: "out",
    kind: "text",
    sendError: sent.ok ? null : sent.error,
    sentByHrId: input.actor.hrId,
    telegramMessageId: sent.ok ? sent.messageId : null,
    wordingKey: "closed_by_owner",
  });
  await writeAuditLog({
    actorLoginId: auditActor(input.actor),
    entityId: conversation.id,
    entityType: "support_bot_ticket",
    newValues: { delivered: sent.ok, solved: input.solved, status: "closed", ticket: formatSupportTicket(conversation.ticketNumber) },
    oldValues: { status: conversation.status },
    summary: `Closed Phoenix Support ticket ${formatSupportTicket(conversation.ticketNumber)} as ${input.solved ? "solved" : "not solved"}.`,
  });
  return { delivered: sent.ok, error: sent.ok ? null : supportSendProblem(sent.error) };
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
