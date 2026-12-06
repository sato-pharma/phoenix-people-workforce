// Phoenix Support — the rows behind the owner's side of Phase 2: which guide pages he approved, the answers
// he saved, the desk's own hours and stand-in, and which of the bot's messages in HIS chat stand for which
// ticket. Server only (the service role). No rule lives here but the ones stated where they are enforced.
//
// Every read the BOT makes on a person's message fails SOFT, exactly like the wording (store.ts): approvals
// that cannot be read mean no guide page is sent, answers that cannot be read mean none is offered, and a
// desk setting that cannot be read is the default — nobody is away and the night hours stand. A read the
// OWNER's screen makes throws, so he is never shown an empty list that is really a failure.

import { hrIdForStorage } from "@/lib/hr-id";
import { logError } from "@/lib/observability/log";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import type { SupportGuideApproval, SupportGuideApprovals } from "@/lib/support-bot/guides";
import { supportLoggable } from "@/lib/support-bot/loggable";
import { SUPPORT_OWNER_DESK_DEFAULT, SUPPORT_OWNER_DESK_SETTING, parseSupportOwnerDesk, type SupportBotLanguage, type SupportOwnerDesk } from "@/lib/support-bot/rules";

type Row = Record<string, unknown>;

const APPROVALS = "support_bot_guide_approvals";
const ANSWERS = "support_bot_answers";
const CONSOLE = "support_bot_console_messages";
const SETTINGS = "support_bot_settings";
const CACHE_MS = 30_000;

const text = (value: unknown): string | null => (typeof value === "string" && value.trim() ? value.trim() : null);

function throwIfError(error: unknown): void {
  if (error) throw error;
}

// ── Guide pages he approved ──

let approvalsCache: { at: number; value: Map<string, SupportGuideApproval> } | null = null;

export function invalidateSupportGuideApprovalsCache(): void {
  approvalsCache = null;
}

async function readApprovals(): Promise<Map<string, SupportGuideApproval>> {
  const { data, error } = await getSupabaseAdmin().from(APPROVALS).select("guide_key,approved_fingerprint,body_en,body_ar");
  throwIfError(error);
  const approvals = new Map<string, SupportGuideApproval>();
  for (const row of (data ?? []) as Row[]) {
    const key = text(row.guide_key);
    const fingerprint = text(row.approved_fingerprint);
    if (key && fingerprint) approvals.set(key, { bodyAr: text(row.body_ar), bodyEn: text(row.body_en), fingerprint });
  }
  return approvals;
}

/** For the owner's screen: throws when the table cannot be read. */
export async function listSupportGuideApprovals(): Promise<SupportGuideApprovals> {
  return readApprovals();
}

/** For the bot: NEVER THROWS. Approvals that cannot be read mean no page may be sent, not every page. */
export async function loadSupportGuideApprovals(): Promise<SupportGuideApprovals> {
  if (approvalsCache && Date.now() - approvalsCache.at < CACHE_MS) return approvalsCache.value;
  try {
    const value = await readApprovals();
    approvalsCache = { at: Date.now(), value };
    return value;
  } catch (error) {
    logError("Phoenix Support guide approvals could not be read; no guide page is sent.", { error: supportLoggable(error), labels: { event: "support_bot_guide_approvals_load_failed" } });
    return new Map();
  }
}

export async function saveSupportGuideApproval(input: { actorHrId: string | null; bodyAr: string | null; bodyEn: string | null; fingerprint: string; key: string }): Promise<void> {
  const now = new Date().toISOString();
  const { error } = await getSupabaseAdmin()
    .from(APPROVALS)
    .upsert(
      { approved_at: now, approved_by_hr_id: hrIdForStorage(input.actorHrId), approved_fingerprint: input.fingerprint, body_ar: input.bodyAr, body_en: input.bodyEn, guide_key: input.key, updated_at: now },
      { onConflict: "guide_key" },
    );
  throwIfError(error);
  invalidateSupportGuideApprovalsCache();
}

/** Withdraws a page: the row is deleted, so the page is sent to nobody until he approves it again. */
export async function removeSupportGuideApproval(key: string): Promise<void> {
  const { error } = await getSupabaseAdmin().from(APPROVALS).delete().eq("guide_key", key);
  throwIfError(error);
  invalidateSupportGuideApprovalsCache();
}

// ── Answers he saved ──

export type SupportSavedAnswer = {
  answerText: string;
  id: string;
  isActive: boolean;
  language: SupportBotLanguage;
  question: string;
  timesSent: number;
  updatedAt: string;
};

/**
 * What an answer is filed under until its question is written. It is saved from a ticket where the person
 * typed no question (they tapped buttons, or sent a picture with no words). An answer under it is kept
 * SWITCHED OFF, cannot be switched on (owner-admin.ts), and is never offered to the label step even if a
 * row somehow says it is on — the bot must never match a new message to a sentence that is not a question.
 */
export const SUPPORT_ANSWER_QUESTION_PENDING = "The question is not written yet";

/** How many saved answers the label step is offered at once: the ones he touched most recently. */
export const SUPPORT_ANSWERS_OFFERED = 40;

const ANSWER_COLUMNS = "id,question,answer_text,language,is_active,times_sent,updated_at";

function answerFrom(row: Row): SupportSavedAnswer {
  return {
    answerText: String(row.answer_text ?? ""),
    id: String(row.id ?? ""),
    isActive: row.is_active === true,
    language: row.language === "ar" ? "ar" : "en",
    question: String(row.question ?? ""),
    timesSent: Number(row.times_sent ?? 0),
    updatedAt: String(row.updated_at ?? ""),
  };
}

let answersCache: { at: number; value: SupportSavedAnswer[] } | null = null;

export function invalidateSupportAnswersCache(): void {
  answersCache = null;
}

/** For the owner's screen: every answer, newest first. Throws when the table cannot be read. */
export async function listSupportAnswers(): Promise<SupportSavedAnswer[]> {
  const { data, error } = await getSupabaseAdmin().from(ANSWERS).select(ANSWER_COLUMNS).order("updated_at", { ascending: false }).limit(500);
  throwIfError(error);
  return ((data ?? []) as Row[]).map(answerFrom);
}

/** For the bot: the answers switched on, newest first. NEVER THROWS — unreadable means none is offered. */
export async function loadActiveSupportAnswers(): Promise<SupportSavedAnswer[]> {
  if (answersCache && Date.now() - answersCache.at < CACHE_MS) return answersCache.value;
  try {
    const { data, error } = await getSupabaseAdmin().from(ANSWERS).select(ANSWER_COLUMNS).eq("is_active", true).order("updated_at", { ascending: false }).limit(SUPPORT_ANSWERS_OFFERED);
    throwIfError(error);
    const value = ((data ?? []) as Row[]).map(answerFrom).filter((answer) => answer.question !== SUPPORT_ANSWER_QUESTION_PENDING);
    answersCache = { at: Date.now(), value };
    return value;
  } catch (error) {
    logError("Phoenix Support saved answers could not be read; none is offered.", { error: supportLoggable(error), labels: { event: "support_bot_answers_load_failed" } });
    return [];
  }
}

export async function getSupportAnswer(id: string): Promise<SupportSavedAnswer | null> {
  const { data, error } = await getSupabaseAdmin().from(ANSWERS).select(ANSWER_COLUMNS).eq("id", id).maybeSingle();
  throwIfError(error);
  return data ? answerFrom(data as Row) : null;
}

export async function createSupportAnswer(input: {
  actorHrId: string | null;
  answerText: string;
  conversationId: string | null;
  /** False keeps the answer switched off (its question is not written yet). On when left out. */
  isActive?: boolean;
  language: SupportBotLanguage;
  question: string;
}): Promise<SupportSavedAnswer> {
  const actor = hrIdForStorage(input.actorHrId);
  const { data, error } = await getSupabaseAdmin()
    .from(ANSWERS)
    .insert({
      answer_text: input.answerText,
      created_by_hr_id: actor,
      is_active: input.isActive !== false,
      language: input.language,
      question: input.question,
      source_conversation_id: input.conversationId,
      updated_by_hr_id: actor,
    })
    .select(ANSWER_COLUMNS)
    .single();
  throwIfError(error);
  invalidateSupportAnswersCache();
  return answerFrom(data as Row);
}

export async function updateSupportAnswer(input: { actorHrId: string | null; answerText?: string; id: string; isActive?: boolean; language?: SupportBotLanguage; question?: string }): Promise<void> {
  const row: Row = { updated_at: new Date().toISOString(), updated_by_hr_id: hrIdForStorage(input.actorHrId) };
  if (input.answerText !== undefined) row.answer_text = input.answerText;
  if (input.question !== undefined) row.question = input.question;
  if (input.language !== undefined) row.language = input.language;
  if (input.isActive !== undefined) row.is_active = input.isActive;
  const { error } = await getSupabaseAdmin().from(ANSWERS).update(row).eq("id", input.id);
  throwIfError(error);
  invalidateSupportAnswersCache();
}

export async function deleteSupportAnswer(id: string): Promise<void> {
  const { error } = await getSupabaseAdmin().from(ANSWERS).delete().eq("id", id);
  throwIfError(error);
  invalidateSupportAnswersCache();
}

/** Counts one more time an answer was sent. Best effort: the count is for the owner's eyes, never a rule. */
export async function countSupportAnswerSent(answer: Pick<SupportSavedAnswer, "id" | "timesSent">): Promise<void> {
  const { error } = await getSupabaseAdmin().from(ANSWERS).update({ times_sent: answer.timesSent + 1 }).eq("id", answer.id);
  if (error) logError("Phoenix Support could not count a sent answer.", { error: supportLoggable(error), labels: { event: "support_bot_answer_count_failed" } });
}

// ── The desk's own hours and stand-in ──

let deskCache: { at: number; value: SupportOwnerDesk } | null = null;

export function invalidateSupportOwnerDeskCache(): void {
  deskCache = null;
}

/**
 * NEVER THROWS, and anything unreadable is the default: nobody is away, and the night hours stand.
 * `fresh` skips the half-minute cache: WHO MAY OPEN A CHAT is asked of the database itself, so the moment
 * the away switch goes off the stand-in is out on every server, not half a minute later on some of them.
 */
export async function loadSupportOwnerDesk(options: { fresh?: boolean } = {}): Promise<SupportOwnerDesk> {
  if (!options.fresh && deskCache && Date.now() - deskCache.at < CACHE_MS) return deskCache.value;
  try {
    const { data, error } = await getSupabaseAdmin().from(SETTINGS).select("value").eq("setting_key", SUPPORT_OWNER_DESK_SETTING).limit(1);
    throwIfError(error);
    const value = parseSupportOwnerDesk(((data ?? []) as Row[])[0]?.value);
    deskCache = { at: Date.now(), value };
    return value;
  } catch (error) {
    logError("The Phoenix Support desk settings could not be read; the defaults are used.", { error: supportLoggable(error), labels: { event: "support_bot_owner_desk_load_failed" } });
    return SUPPORT_OWNER_DESK_DEFAULT;
  }
}

export async function saveSupportOwnerDesk(input: { actorHrId: string | null; desk: SupportOwnerDesk }): Promise<void> {
  const { error } = await getSupabaseAdmin()
    .from(SETTINGS)
    .upsert({ setting_key: SUPPORT_OWNER_DESK_SETTING, updated_at: new Date().toISOString(), updated_by_hr_id: hrIdForStorage(input.actorHrId), value: input.desk }, { onConflict: "setting_key" });
  throwIfError(error);
  invalidateSupportOwnerDeskCache();
}

/** A small marker of the desk's own (which digest hour was last sent). Null when it was never written. */
export async function readSupportSetting(key: string): Promise<unknown> {
  const { data, error } = await getSupabaseAdmin().from(SETTINGS).select("value").eq("setting_key", key).limit(1);
  throwIfError(error);
  return ((data ?? []) as Row[])[0]?.value ?? null;
}

export async function writeSupportSetting(key: string, value: unknown): Promise<void> {
  const { error } = await getSupabaseAdmin().from(SETTINGS).upsert({ setting_key: key, updated_at: new Date().toISOString(), value }, { onConflict: "setting_key" });
  throwIfError(error);
}

// ── The bot's messages in the owner's own chat ──

export type SupportConsoleMessage = { chatId: string; conversationId: string; createdAt: string; id: string; kind: "reply_prompt" | "ticket"; telegramMessageId: string };

function consoleFrom(row: Row): SupportConsoleMessage {
  return {
    chatId: String(row.chat_id ?? ""),
    conversationId: String(row.conversation_id ?? ""),
    createdAt: String(row.created_at ?? ""),
    id: String(row.id ?? ""),
    kind: row.kind === "reply_prompt" ? "reply_prompt" : "ticket",
    telegramMessageId: String(row.telegram_message_id ?? ""),
  };
}

const CONSOLE_COLUMNS = "id,conversation_id,chat_id,telegram_message_id,kind,created_at";

export async function recordSupportConsoleMessage(input: { chatId: string; conversationId: string; kind: SupportConsoleMessage["kind"]; telegramMessageId: string }): Promise<void> {
  const { error } = await getSupabaseAdmin()
    .from(CONSOLE)
    .upsert({ chat_id: input.chatId, conversation_id: input.conversationId, kind: input.kind, telegram_message_id: input.telegramMessageId }, { onConflict: "chat_id,telegram_message_id" });
  throwIfError(error);
}

/** The ticket one of the bot's messages in this chat stands for — what a swiped reply is answering. */
export async function findSupportConsoleMessage(chatId: string, telegramMessageId: string): Promise<SupportConsoleMessage | null> {
  const { data, error } = await getSupabaseAdmin().from(CONSOLE).select(CONSOLE_COLUMNS).eq("chat_id", chatId).eq("telegram_message_id", telegramMessageId).maybeSingle();
  throwIfError(error);
  return data ? consoleFrom(data as Row) : null;
}

/** The newest "type your reply" prompt in this chat made after `since`, or null. */
export async function findSupportReplyPrompt(chatId: string, since: Date): Promise<SupportConsoleMessage | null> {
  const { data, error } = await getSupabaseAdmin()
    .from(CONSOLE)
    .select(CONSOLE_COLUMNS)
    .eq("chat_id", chatId)
    .eq("kind", "reply_prompt")
    .gte("created_at", since.toISOString())
    .order("created_at", { ascending: false })
    .limit(1);
  throwIfError(error);
  const row = ((data ?? []) as Row[])[0];
  return row ? consoleFrom(row) : null;
}

/** Forgets every "type your reply" prompt of a chat: one was used, or cancelled. */
export async function clearSupportReplyPrompts(chatId: string): Promise<void> {
  const { error } = await getSupabaseAdmin().from(CONSOLE).delete().eq("chat_id", chatId).eq("kind", "reply_prompt");
  throwIfError(error);
}
