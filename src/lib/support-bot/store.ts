// Phoenix Support — the desk's own tables, and the two reads it makes of somebody else's.
//
// Server only (the service role). Everything the desk decides is decided in coach.ts and desk.ts; this file
// reads and writes rows and holds no rule but three, each stated where it is enforced:
//   • a Telegram update is taken in once (`claimSupportUpdate`),
//   • a help link works once and for fifteen minutes (`consumeSupportHelpLink`),
//   • a person is somebody with an ACTIVE login and an employment that has not ended (`loadSupportPerson`).
//
// `telegram_connections` belongs to the notification bot. It is READ here and never written.

import { createHash, randomBytes } from "node:crypto";

import { isTerminalEmploymentStatus } from "@/lib/auth/session-lifecycle";
import { canonicalHrIdKey, hrIdForStorage, hrIdLookupKeys } from "@/lib/hr-id";
import { logError } from "@/lib/observability/log";
import { fetchAllRowsKeyset } from "@/lib/supabase/paginated";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { parseCoachState, type CoachState } from "@/lib/support-bot/coach";
import { supportLoggable } from "@/lib/support-bot/loggable";
import {
  SUPPORT_HELP_AUDIENCE_OFF,
  SUPPORT_HELP_AUDIENCE_SETTING,
  SUPPORT_HELP_LINK_TTL_MINUTES,
  parseSupportHelpAudience,
  parseSupportHelpContext,
  type SupportBotLanguage,
  type SupportHelpAudience,
  type SupportHelpContext,
  type SupportResendPlan,
} from "@/lib/support-bot/rules";
import {
  isSupportWordingKey,
  supportWordingOverrideKey,
  supportWordingViolations,
  type SupportWordingOverrides,
} from "@/lib/support-bot/wording";

type Row = Record<string, unknown>;

const IDENTITIES = "support_bot_identities";
const HELP_LINKS = "support_bot_help_links";
const CONVERSATIONS = "support_bot_conversations";
const MESSAGES = "support_bot_messages";
const UPDATES = "support_bot_updates";
const WORDING = "support_bot_wording";
const SETTINGS = "support_bot_settings";

const CONVERSATION_COLUMNS =
  "id,ticket_number,chat_id,hr_id,person_name,status,topic,language,context,summary,handover_reason,handed_over_at,closed_at,closed_by,solved,unread_for_owner,last_message_at,last_message_preview,created_at";
const MESSAGE_COLUMNS = "id,conversation_id,direction,author,kind,body,picture_text,wording_key,telegram_file_id,send_error,resend_until,resent_at,created_at";

const text = (value: unknown): string | null => (typeof value === "string" && value.trim() ? value.trim() : null);
const isUniqueViolation = (error: unknown) => Boolean(error && typeof error === "object" && (error as { code?: unknown }).code === "23505");

function throwIfError(error: unknown): void {
  if (error) throw error;
}

// ── Telegram's update numbers ──

/**
 * Takes one update in. False when Telegram already delivered it (a retry), and the caller then does nothing.
 * Written BEFORE the update is acted on, so a slow answer that Telegram retries is never answered twice.
 */
export async function claimSupportUpdate(updateId: number): Promise<boolean> {
  const { error } = await getSupabaseAdmin().from(UPDATES).insert({ update_id: updateId });
  if (!error) return true;
  if (isUniqueViolation(error)) return false;
  throw error;
}

// ── Who a chat belongs to ──

export type SupportIdentity = {
  chatId: string;
  hrId: string;
  language: SupportBotLanguage | null;
  /** `email_code`: tied by a six-digit code this desk emailed to the person's own work address. */
  linkedVia: "email_code" | "help_link" | "notification_connection";
  loginId: string | null;
};

export async function findSupportIdentity(chatId: string): Promise<SupportIdentity | null> {
  const { data, error } = await getSupabaseAdmin().from(IDENTITIES).select("chat_id,hr_id,login_id,linked_via,language").eq("chat_id", chatId).maybeSingle();
  throwIfError(error);
  const row = data as Row | null;
  const hrId = text(row?.hr_id);
  if (!row || !hrId) return null;
  return {
    chatId,
    hrId,
    language: row.language === "ar" || row.language === "en" ? row.language : null,
    linkedVia: row.linked_via === "help_link" || row.linked_via === "email_code" ? row.linked_via : "notification_connection",
    loginId: text(row.login_id),
  };
}

export async function saveSupportIdentity(identity: SupportIdentity): Promise<void> {
  const now = new Date().toISOString();
  const { error } = await getSupabaseAdmin()
    .from(IDENTITIES)
    .upsert(
      {
        chat_id: identity.chatId,
        hr_id: hrIdForStorage(identity.hrId) || identity.hrId,
        language: identity.language,
        last_seen_at: now,
        linked_at: now,
        linked_via: identity.linkedVia,
        login_id: identity.loginId,
        updated_at: now,
      },
      { onConflict: "chat_id" },
    );
  throwIfError(error);
}

/**
 * The Telegram chat a person last confirmed with this bot, or null when they never opened it. This is how a
 * hand-over reaches the owner in his own chat with Phoenix Support: he is a person the bot knows, like
 * anybody else, and only that chat is ever written to.
 */
export async function findSupportChatOfPerson(hrId: string): Promise<string | null> {
  const keys = hrIdLookupKeys(hrId);
  if (keys.length === 0) return null;
  const { data, error } = await getSupabaseAdmin().from(IDENTITIES).select("chat_id").in("hr_id", keys).order("last_seen_at", { ascending: false }).limit(1);
  throwIfError(error);
  return text(((data ?? []) as Row[])[0]?.chat_id);
}

/** The language the person last wrote in, and that they were here. Best effort: a failure is logged, not thrown. */
export async function touchSupportIdentity(chatId: string, language: SupportBotLanguage | null): Promise<void> {
  const now = new Date().toISOString();
  const { error } = await getSupabaseAdmin()
    .from(IDENTITIES)
    .update({ last_seen_at: now, updated_at: now, ...(language ? { language } : {}) })
    .eq("chat_id", chatId);
  if (error) logError("Phoenix Support could not stamp an identity as seen.", { error: supportLoggable(error), labels: { event: "support_bot_identity_touch_failed" } });
}

/**
 * The Phoenix people whose NOTIFICATION connection is this same Telegram, each once.
 *
 * One person → the support bot may greet them by name without asking: Telegram gives a person the same
 * number in every bot, and they proved that number was theirs when they connected notifications from their
 * own signed-in Phoenix. Two or more → nobody is recognised (measured 5 Dec 2026: none of the 44 live
 * connections shared a Telegram, and this is what holds if one ever does).
 */
export async function findNotificationHrIds(chatId: string): Promise<string[]> {
  const { data, error } = await getSupabaseAdmin().from("telegram_connections").select("hr_id").eq("telegram_chat_id", chatId).eq("status", "connected");
  throwIfError(error);
  const byKey = new Map<string, string>();
  for (const row of (data ?? []) as Row[]) {
    const hrId = text(row.hr_id);
    const key = hrId ? canonicalHrIdKey(hrId) : null;
    if (hrId && key) byKey.set(key, hrId);
  }
  return [...byKey.values()];
}

// ── The one-time links behind "Get help" ──

const HELP_TOKEN = /^[A-Za-z0-9_-]{24,64}$/;

export function hashSupportHelpToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** Mints a link for the signed-in person. Only its hash is stored; the token goes into the Telegram address. */
export async function mintSupportHelpLink(input: { context: SupportHelpContext | null; hrId: string; loginId: string | null }): Promise<string> {
  // 24 random bytes as base64url: 32 characters of exactly the alphabet Telegram's start parameter allows.
  const token = randomBytes(24).toString("base64url");
  const { error } = await getSupabaseAdmin()
    .from(HELP_LINKS)
    .insert({
      context: input.context ?? {},
      expires_at: new Date(Date.now() + SUPPORT_HELP_LINK_TTL_MINUTES * 60_000).toISOString(),
      hr_id: hrIdForStorage(input.hrId) || input.hrId,
      login_id: input.loginId,
      token_hash: hashSupportHelpToken(token),
    });
  throwIfError(error);
  return token;
}

/**
 * Uses a link up. Null for a token that is unknown, already used or past its fifteen minutes.
 *
 * ONE STATEMENT, so two Telegrams opening the same link cannot both win: the update itself carries
 * "not used yet and not expired", and only the request whose update matched a row gets the person back.
 */
export async function consumeSupportHelpLink(token: string, chatId: string): Promise<{ context: SupportHelpContext | null; hrId: string; loginId: string | null } | null> {
  if (!HELP_TOKEN.test(token)) return null;
  const now = new Date().toISOString();
  const { data, error } = await getSupabaseAdmin()
    .from(HELP_LINKS)
    .update({ used_at: now, used_by_chat_id: chatId })
    .eq("token_hash", hashSupportHelpToken(token))
    .is("used_at", null)
    .gt("expires_at", now)
    .select("hr_id,login_id,context");
  throwIfError(error);
  const row = ((data ?? []) as Row[])[0];
  const hrId = text(row?.hr_id);
  if (!row || !hrId) return null;
  return { context: parseSupportHelpContext(row.context), hrId, loginId: text(row.login_id) };
}

// ── The person ──

export type SupportPerson = { firstName: string; fullName: string; hrId: string };

/** The first word of a name, for "Hello Ahmed". Titles the directory writes in front are skipped. */
export function supportFirstName(fullName: string): string {
  const words = fullName.replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  const first = words.find((word) => !/^(dr|dr\.|mr|mr\.|mrs|mrs\.|ms|ms\.|eng|eng\.|د|د\.|م|م\.)$/i.test(word));
  return first ?? words[0] ?? "";
}

/**
 * The person behind an HR id, or null when they may not be served.
 *
 * Asked on EVERY message, not once at connection: somebody who left the company last week still holds the
 * Telegram that was connected, and the answer must change the day their account does. A person is served
 * only with a login that is active and is not a test persona, and an employment that has not ended.
 */
export async function loadSupportPerson(hrId: string): Promise<SupportPerson | null> {
  const keys = hrIdLookupKeys(hrId);
  if (keys.length === 0) return null;
  const db = getSupabaseAdmin();
  const [accounts, employees] = await Promise.all([
    db.from("app_auth_users").select("hr_id,name,is_active,is_test_persona").in("hr_id", keys),
    db.from("employees").select("hr_id,full_name,employment_status").in("hr_id", keys),
  ]);
  throwIfError(accounts.error);
  throwIfError(employees.error);
  const account = ((accounts.data ?? []) as Row[]).find((row) => row.is_active === true && row.is_test_persona !== true);
  if (!account) return null;
  const employee = ((employees.data ?? []) as Row[])[0] ?? null;
  if (employee && isTerminalEmploymentStatus(text(employee.employment_status))) return null;
  const fullName = text(employee?.full_name) ?? text(account.name) ?? "";
  return { firstName: supportFirstName(fullName), fullName, hrId: text(employee?.hr_id) ?? text(account.hr_id) ?? hrId };
}

// ── Tickets ──

export type SupportConversationStatus = "open" | "handed_over" | "closed";

export type SupportConversation = {
  /**
   * When the owner or his stand-in last sent a reply that reached the person. A ticket is "still waiting"
   * while this is empty or older than the person's latest message — that is what the digests repeat.
   */
  answeredAt: string | null;
  chatId: string;
  closedAt: string | null;
  coach: CoachState;
  createdAt: string;
  /**
   * A reply the bot drafted FOR THE OWNER when the ticket reached him. It is sent to nobody until he (or
   * his stand-in) presses Send, and it is his to change first. Null when none could be drafted.
   */
  draft: string | null;
  /** When the person was last told "added to your ticket", so three quick messages get one acknowledgement. */
  followUpAckAt: string | null;
  /** When the owner or his stand-in pressed "I'll handle it", and who — a name, for the screen. */
  handlingAt: string | null;
  handlingBy: string | null;
  handedOverAt: string | null;
  handoverReason: string | null;
  hrId: string;
  id: string;
  language: SupportBotLanguage;
  lastMessageAt: string;
  lastMessagePreview: string | null;
  /** The person's latest own words, kept so a hand-over made by a tap still carries what they said. */
  lastSaid: string | null;
  /** When the owner was last alerted about this ticket, so a run of follow-ups is one alert. */
  ownerNoticeAt: string | null;
  personName: string | null;
  solved: boolean | null;
  status: SupportConversationStatus;
  summary: string | null;
  ticketNumber: number;
  topic: "validation" | "other" | null;
  unreadForOwner: number;
};

function conversationFrom(row: Row): SupportConversation {
  const context = row.context && typeof row.context === "object" && !Array.isArray(row.context) ? (row.context as Row) : {};
  const status = row.status === "handed_over" || row.status === "closed" ? row.status : "open";
  return {
    answeredAt: text(context.answeredAt),
    chatId: String(row.chat_id ?? ""),
    closedAt: text(row.closed_at),
    coach: parseCoachState(context.coach),
    createdAt: String(row.created_at ?? ""),
    draft: text(context.draft),
    followUpAckAt: text(context.followUpAckAt),
    handlingAt: text(context.handlingAt),
    handlingBy: text(context.handlingBy),
    handedOverAt: text(row.handed_over_at),
    handoverReason: text(row.handover_reason),
    hrId: String(row.hr_id ?? ""),
    id: String(row.id ?? ""),
    language: row.language === "ar" ? "ar" : "en",
    lastMessageAt: String(row.last_message_at ?? ""),
    lastMessagePreview: text(row.last_message_preview),
    lastSaid: text(context.lastSaid),
    ownerNoticeAt: text(context.ownerNoticeAt),
    personName: text(row.person_name),
    solved: typeof row.solved === "boolean" ? row.solved : null,
    status,
    summary: text(row.summary),
    ticketNumber: Number(row.ticket_number ?? 0),
    topic: row.topic === "validation" || row.topic === "other" ? row.topic : null,
    unreadForOwner: Number(row.unread_for_owner ?? 0),
  };
}

export async function findOpenSupportConversation(chatId: string): Promise<SupportConversation | null> {
  const { data, error } = await getSupabaseAdmin().from(CONVERSATIONS).select(CONVERSATION_COLUMNS).eq("chat_id", chatId).eq("status", "open").maybeSingle();
  throwIfError(error);
  return data ? conversationFrom(data as Row) : null;
}

export async function findHandedOverSupportConversation(chatId: string): Promise<SupportConversation | null> {
  const { data, error } = await getSupabaseAdmin()
    .from(CONVERSATIONS)
    .select(CONVERSATION_COLUMNS)
    .eq("chat_id", chatId)
    .eq("status", "handed_over")
    .order("last_message_at", { ascending: false })
    .limit(1);
  throwIfError(error);
  const row = ((data ?? []) as Row[])[0];
  return row ? conversationFrom(row) : null;
}

export async function listSupportConversationsOfChat(chatId: string, limit: number): Promise<SupportConversation[]> {
  const { data, error } = await getSupabaseAdmin().from(CONVERSATIONS).select(CONVERSATION_COLUMNS).eq("chat_id", chatId).order("created_at", { ascending: false }).limit(limit);
  throwIfError(error);
  return ((data ?? []) as Row[]).map(conversationFrom);
}

export async function getSupportConversation(id: string): Promise<SupportConversation | null> {
  const { data, error } = await getSupabaseAdmin().from(CONVERSATIONS).select(CONVERSATION_COLUMNS).eq("id", id).maybeSingle();
  throwIfError(error);
  return data ? conversationFrom(data as Row) : null;
}

export type SupportConversationDraft = {
  chatId: string;
  coach: CoachState;
  hrId: string;
  language: SupportBotLanguage;
  personName: string | null;
  topic: "validation" | "other" | null;
};

/**
 * Opens a ticket. When the chat already has an open one — two messages arrived together and the other
 * request won the unique index — that ticket is returned instead, so the two messages share it.
 */
export async function createSupportConversation(draft: SupportConversationDraft): Promise<SupportConversation> {
  const { data, error } = await getSupabaseAdmin()
    .from(CONVERSATIONS)
    .insert({
      chat_id: draft.chatId,
      context: { coach: draft.coach },
      hr_id: hrIdForStorage(draft.hrId) || draft.hrId,
      language: draft.language,
      person_name: draft.personName,
      topic: draft.topic,
    })
    .select(CONVERSATION_COLUMNS)
    .single();
  if (error && isUniqueViolation(error)) {
    const existing = await findOpenSupportConversation(draft.chatId);
    if (existing) return existing;
  }
  throwIfError(error);
  return conversationFrom(data as Row);
}

export type SupportConversationPatch = {
  answeredAt?: string | null;
  closedAt?: string | null;
  closedBy?: "person" | "owner" | "idle" | null;
  coach?: CoachState;
  draft?: string | null;
  followUpAckAt?: string | null;
  handedOverAt?: string | null;
  handlingAt?: string | null;
  handlingBy?: string | null;
  handoverReason?: string | null;
  language?: SupportBotLanguage;
  lastMessageAt?: string;
  lastMessagePreview?: string | null;
  lastSaid?: string | null;
  ownerNoticeAt?: string | null;
  solved?: boolean | null;
  status?: SupportConversationStatus;
  summary?: string | null;
  topic?: "validation" | "other" | null;
  unreadForOwner?: number;
};

/** The JSON a ticket keeps beside its columns. One writer, so its keys are always written together. */
export function supportConversationContext(current: SupportConversation, patch: SupportConversationPatch): Row {
  return {
    answeredAt: patch.answeredAt === undefined ? current.answeredAt : patch.answeredAt,
    coach: patch.coach ?? current.coach,
    draft: patch.draft === undefined ? current.draft : patch.draft,
    followUpAckAt: patch.followUpAckAt === undefined ? current.followUpAckAt : patch.followUpAckAt,
    handlingAt: patch.handlingAt === undefined ? current.handlingAt : patch.handlingAt,
    handlingBy: patch.handlingBy === undefined ? current.handlingBy : patch.handlingBy,
    lastSaid: patch.lastSaid === undefined ? current.lastSaid : patch.lastSaid,
    ownerNoticeAt: patch.ownerNoticeAt === undefined ? current.ownerNoticeAt : patch.ownerNoticeAt,
  };
}

/** How many times a ticket is read again when something else was saved on it between this save's read and its write. */
const CONVERSATION_SAVE_ATTEMPTS = 4;

/**
 * 🔴 A TICKET IS SAVED ONTO WHAT IT HOLDS NOW, NEVER ONTO THE COPY THE CALLER READ. The caller's copy can be seconds
 * old (the AI reading sits between its read and this save), and two messages of one person, or a message and the
 * owner's press, arrive together. So the ticket is read again here, the change is laid over THAT, and it is written
 * only where nothing else was saved meanwhile (`updated_at` still the one just read); a miss reads again. A note this
 * change does not name is therefore never put back to an older one, and an unread count moves by what the caller
 * added to its own copy, so two messages are two. Zero stays zero: that is the owner having read it, or the end.
 * The last attempt writes whatever happens: a busy ticket is still saved, onto the newest read.
 */
export async function updateSupportConversation(current: SupportConversation, patch: SupportConversationPatch): Promise<void> {
  for (let attempt = 1; attempt <= CONVERSATION_SAVE_ATTEMPTS; attempt += 1) {
    const read = await getSupabaseAdmin().from(CONVERSATIONS).select(`${CONVERSATION_COLUMNS},updated_at`).eq("id", current.id).maybeSingle();
    throwIfError(read.error);
    if (!read.data) return;
    const stored = read.data as Row;
    const now = conversationFrom(stored);
    const row: Row = { context: supportConversationContext(now, patch), updated_at: new Date().toISOString() };
    if (patch.status !== undefined) row.status = patch.status;
    if (patch.topic !== undefined) row.topic = patch.topic;
    if (patch.language !== undefined) row.language = patch.language;
    if (patch.summary !== undefined) row.summary = patch.summary;
    if (patch.handoverReason !== undefined) row.handover_reason = patch.handoverReason;
    if (patch.handedOverAt !== undefined) row.handed_over_at = patch.handedOverAt;
    if (patch.closedAt !== undefined) row.closed_at = patch.closedAt;
    if (patch.closedBy !== undefined) row.closed_by = patch.closedBy;
    if (patch.solved !== undefined) row.solved = patch.solved;
    if (patch.unreadForOwner !== undefined) {
      const wanted = Math.trunc(patch.unreadForOwner);
      row.unread_for_owner = Math.max(0, wanted === 0 ? 0 : now.unreadForOwner + (wanted - current.unreadForOwner));
    }
    if (patch.lastMessageAt !== undefined) row.last_message_at = patch.lastMessageAt;
    if (patch.lastMessagePreview !== undefined) row.last_message_preview = patch.lastMessagePreview;
    const lastAttempt = attempt === CONVERSATION_SAVE_ATTEMPTS;
    const readAt = text(stored.updated_at);
    let write = getSupabaseAdmin().from(CONVERSATIONS).update(row).eq("id", current.id);
    if (!lastAttempt) write = readAt ? write.eq("updated_at", readAt) : write.is("updated_at", null);
    const saved = await write.select("id");
    throwIfError(saved.error);
    if (lastAttempt || (saved.data ?? []).length > 0) return;
  }
}

// ── Messages ──

export type SupportMessageDraft = {
  author: "person" | "bot" | "owner";
  body: string | null;
  conversationId: string;
  direction: "in" | "out";
  kind: "text" | "voice" | "photo" | "tap" | "command";
  /** What the bot read in a picture the person sent. For the owner; never sent back to the person. */
  pictureText?: string | null;
  /**
   * For a message Telegram did not take, in a way that can clear by itself: exactly what was offered, and
   * until when the watch offers it again (`supportResendPlan`, rules.ts). Absent for every other message.
   */
  resend?: SupportResendPlan | null;
  sendError?: string | null;
  sentByHrId?: string | null;
  telegramFileId?: string | null;
  telegramMessageId?: string | null;
  wordingKey?: string | null;
};

export async function recordSupportMessage(draft: SupportMessageDraft): Promise<void> {
  const { error } = await getSupabaseAdmin()
    .from(MESSAGES)
    .insert({
      author: draft.author,
      body: draft.body ? draft.body.slice(0, 8000) : null,
      conversation_id: draft.conversationId,
      direction: draft.direction,
      kind: draft.kind,
      picture_text: draft.pictureText ? draft.pictureText.slice(0, 4000) : null,
      // Kept only for a message that did not go out: a delivered one owes nothing, whatever the caller handed in.
      ...(draft.resend && draft.sendError
        ? { resend_payload: { buttons: draft.resend.buttons, kind: draft.resend.kind, text: draft.resend.text }, resend_until: draft.resend.until }
        : {}),
      send_error: draft.sendError ?? null,
      sent_by_hr_id: hrIdForStorage(draft.sentByHrId),
      telegram_file_id: draft.telegramFileId ?? null,
      telegram_message_id: draft.telegramMessageId ?? null,
      wording_key: draft.wordingKey ?? null,
    });
  throwIfError(error);
}

export type SupportMessage = {
  author: "person" | "bot" | "owner";
  body: string | null;
  /** The ticket it was said on. A person's whole chat is read across tickets, and each message still knows its own. */
  conversationId: string;
  createdAt: string;
  direction: "in" | "out";
  hasFile: boolean;
  id: string;
  kind: SupportMessageDraft["kind"];
  pictureText: string | null;
  /** Set while the watch is still offering this message again: the last moment a new try may start. */
  resendUntil: string | null;
  /** When a later try reached the person. Null for a message that arrived on its first sending, or never did. */
  resentAt: string | null;
  sendError: string | null;
  wordingKey: string | null;
};

function messageFrom(row: Row): SupportMessage {
  return {
    author: row.author === "bot" || row.author === "owner" ? row.author : "person",
    body: text(row.body),
    conversationId: String(row.conversation_id ?? ""),
    createdAt: String(row.created_at ?? ""),
    direction: row.direction === "out" ? "out" : "in",
    hasFile: Boolean(text(row.telegram_file_id)),
    id: String(row.id ?? ""),
    kind: (["voice", "photo", "tap", "command"] as const).find((kind) => kind === row.kind) ?? "text",
    pictureText: text(row.picture_text),
    resendUntil: text(row.resend_until),
    resentAt: text(row.resent_at),
    sendError: text(row.send_error),
    wordingKey: text(row.wording_key),
  };
}

export async function listSupportMessages(conversationId: string): Promise<SupportMessage[]> {
  const { data, error } = await getSupabaseAdmin().from(MESSAGES).select(MESSAGE_COLUMNS).eq("conversation_id", conversationId).order("created_at", { ascending: true }).limit(500);
  throwIfError(error);
  return ((data ?? []) as Row[]).map(messageFrom);
}

/** The Telegram file behind one message of one ticket, or null. The ticket is part of the key on purpose. */
export async function findSupportMessageFile(conversationId: string, messageId: string): Promise<{ fileId: string; kind: "voice" | "photo" } | null> {
  const { data, error } = await getSupabaseAdmin().from(MESSAGES).select("kind,telegram_file_id").eq("id", messageId).eq("conversation_id", conversationId).maybeSingle();
  throwIfError(error);
  const row = data as Row | null;
  const fileId = text(row?.telegram_file_id);
  if (!row || !fileId) return null;
  return { fileId, kind: row.kind === "voice" ? "voice" : "photo" };
}

// ── The owner's list ──

export async function listSupportConversations(status: SupportConversationStatus, limit: number): Promise<SupportConversation[]> {
  const { data, error } = await getSupabaseAdmin().from(CONVERSATIONS).select(CONVERSATION_COLUMNS).eq("status", status).order("last_message_at", { ascending: false }).limit(limit);
  throwIfError(error);
  return ((data ?? []) as Row[]).map(conversationFrom);
}

export async function countSupportConversations(status: SupportConversationStatus): Promise<number> {
  const { count, error } = await getSupabaseAdmin().from(CONVERSATIONS).select("id", { count: "exact", head: true }).eq("status", status);
  throwIfError(error);
  return count ?? 0;
}

// ── Every chat, and one person's whole chat (the owner's All chats tab) ──
//
// "Every chat and every reply" is the owner's own wording (6 Dec 2026), so these reads take NO ceiling: a
// limit here would quietly drop somebody's tickets or the oldest part of a long chat. They are read a page
// at a time by seeking on the row's id (src/lib/supabase/paginated.ts), which neither skips nor repeats a
// row while the bot is writing. The rows come back in no promised order; all-chats.ts puts them in order.

const SEEK_BY_ID = { cursorColumn: "id", cursorOf: (row: Row) => text(row.id) };
/** How many ids one `in (…)` carries: a longer list outgrows the address PostgREST will take. */
const IDS_PER_READ = 100;

function idChunks(ids: readonly string[]): string[][] {
  // An empty or null id never reaches `in (…)`: one null fails the whole read, and an empty list matches nothing without saying so.
  const wanted = [...new Set(ids.filter((id) => typeof id === "string" && id.length > 0))];
  const chunks: string[][] = [];
  for (let start = 0; start < wanted.length; start += IDS_PER_READ) chunks.push(wanted.slice(start, start + IDS_PER_READ));
  return chunks;
}

/** Every ticket there is. */
export async function listEverySupportConversation(): Promise<SupportConversation[]> {
  const rows = await fetchAllRowsKeyset<Row>(() => getSupabaseAdmin().from(CONVERSATIONS).select(CONVERSATION_COLUMNS), SEEK_BY_ID);
  return rows.map(conversationFrom);
}

/** Every ticket one person ever opened, on whichever Telegram they wrote from. */
export async function listSupportConversationsOfPerson(hrId: string): Promise<SupportConversation[]> {
  const keys = hrIdLookupKeys(hrId);
  if (keys.length === 0) return [];
  const rows = await fetchAllRowsKeyset<Row>(() => getSupabaseAdmin().from(CONVERSATIONS).select(CONVERSATION_COLUMNS).in("hr_id", keys), SEEK_BY_ID);
  return rows.map(conversationFrom);
}

/** Everything said on these tickets. */
export async function listSupportMessagesOfTickets(conversationIds: readonly string[]): Promise<SupportMessage[]> {
  const messages: SupportMessage[] = [];
  for (const chunk of idChunks(conversationIds)) {
    const rows = await fetchAllRowsKeyset<Row>(() => getSupabaseAdmin().from(MESSAGES).select(MESSAGE_COLUMNS).in("conversation_id", chunk), SEEK_BY_ID);
    messages.push(...rows.map(messageFrom));
  }
  return messages;
}

/**
 * Marks tickets as read by the owner — each one ONLY IF nothing has been said on it since the copy the
 * caller is holding was read (its last-message time is still the same). A whole chat takes several reads
 * to gather; a message that arrives while they run is not on the page yet, so its ticket is left unread and
 * the next read of the chat clears it.
 *
 * NARROW ON PURPOSE: it writes the count and nothing else, and only while nothing has been said since.
 * `updateSupportConversation` has no such condition on the last message: it would mark a follow-up that arrived
 * during the reads as read unseen. This cannot.
 */
export async function markSupportConversationsRead(tickets: ReadonlyArray<Pick<SupportConversation, "id" | "lastMessageAt">>): Promise<void> {
  for (const ticket of tickets) {
    if (!ticket.id || !ticket.lastMessageAt) continue;
    const { error } = await getSupabaseAdmin()
      .from(CONVERSATIONS)
      .update({ unread_for_owner: 0, updated_at: new Date().toISOString() })
      .eq("id", ticket.id)
      .eq("last_message_at", ticket.lastMessageAt)
      .gt("unread_for_owner", 0);
    throwIfError(error);
  }
}

// ── The owner's edits to the wording ──

const WORDING_CACHE_MS = 30_000;
let wordingCache: { at: number; overrides: Map<string, string> } | null = null;

export function invalidateSupportWordingCache(): void {
  wordingCache = null;
}

/**
 * The owner's saved edits. NEVER THROWS: a wording table that cannot be read means the bot speaks its
 * defaults, not that it goes silent. A row for a key the bot no longer uses, or an edit that no longer
 * passes the checks, is skipped and logged — the default is sent in its place.
 */
export async function loadSupportWordingOverrides(): Promise<SupportWordingOverrides> {
  if (wordingCache && Date.now() - wordingCache.at < WORDING_CACHE_MS) return wordingCache.overrides;
  const overrides = new Map<string, string>();
  try {
    const { data, error } = await getSupabaseAdmin().from(WORDING).select("wording_key,language,body_text");
    if (error) throw error;
    for (const row of (data ?? []) as Row[]) {
      const key = text(row.wording_key);
      const language = row.language === "ar" ? "ar" : row.language === "en" ? "en" : null;
      const body = text(row.body_text);
      if (!key || !language || !body || !isSupportWordingKey(key)) continue;
      if (supportWordingViolations({ bodyText: body, key, language }).length > 0) {
        logError("A saved Phoenix Support wording no longer passes its checks; the default is sent instead.", { labels: { event: "support_bot_wording_skipped", wording_key: key } });
        continue;
      }
      overrides.set(supportWordingOverrideKey(key, language), body);
    }
  } catch (error) {
    logError("Phoenix Support wording could not be loaded; the defaults are sent.", { error: supportLoggable(error), labels: { event: "support_bot_wording_load_failed" } });
    return new Map();
  }
  wordingCache = { at: Date.now(), overrides };
  return overrides;
}

/** Saves one edit. The caller has already run `supportWordingViolations`. */
export async function saveSupportWording(input: { actorHrId: string | null; bodyText: string; key: string; language: SupportBotLanguage }): Promise<void> {
  const { error } = await getSupabaseAdmin()
    .from(WORDING)
    .upsert(
      { body_text: input.bodyText.trim(), language: input.language, updated_at: new Date().toISOString(), updated_by_hr_id: hrIdForStorage(input.actorHrId), wording_key: input.key },
      { onConflict: "wording_key,language" },
    );
  throwIfError(error);
  invalidateSupportWordingCache();
}

/** Back to the default: the row is deleted, never rewritten with a copy of the default that would then go stale. */
export async function resetSupportWording(input: { key: string; language: SupportBotLanguage }): Promise<void> {
  const { error } = await getSupabaseAdmin().from(WORDING).delete().eq("wording_key", input.key).eq("language", input.language);
  throwIfError(error);
  invalidateSupportWordingCache();
}

// ── Who is shown the "Get help" button ──

const AUDIENCE_CACHE_MS = 60_000;
let audienceCache: { at: number; audience: SupportHelpAudience } | null = null;

export function invalidateSupportHelpAudienceCache(): void {
  audienceCache = null;
}

/**
 * The dial, as saved. NEVER THROWS, and every way it can fail reads as OFF: a table that cannot be read, a
 * row nobody saved yet and a value that is not one of the three shapes all show the button to nobody. Kept a
 * minute in this process, because every open of the rep's CRM page asks it.
 */
export async function loadSupportHelpAudience(): Promise<SupportHelpAudience> {
  if (audienceCache && Date.now() - audienceCache.at < AUDIENCE_CACHE_MS) return audienceCache.audience;
  let audience = SUPPORT_HELP_AUDIENCE_OFF;
  try {
    const { data, error } = await getSupabaseAdmin().from(SETTINGS).select("value").eq("setting_key", SUPPORT_HELP_AUDIENCE_SETTING).limit(1);
    if (error) throw error;
    audience = parseSupportHelpAudience(((data ?? []) as Row[])[0]?.value);
  } catch (error) {
    // Not cached: the next open asks again rather than holding a failure for a minute.
    logError("The Phoenix Support Get help dial could not be read; the button is shown to nobody.", { error: supportLoggable(error), labels: { event: "support_bot_audience_load_failed" } });
    return SUPPORT_HELP_AUDIENCE_OFF;
  }
  audienceCache = { at: Date.now(), audience };
  return audience;
}

/** Saves the dial. The caller has already checked that a team is one that exists. */
export async function saveSupportHelpAudience(input: { actorHrId: string | null; audience: SupportHelpAudience }): Promise<void> {
  const { error } = await getSupabaseAdmin()
    .from(SETTINGS)
    .upsert(
      { setting_key: SUPPORT_HELP_AUDIENCE_SETTING, updated_at: new Date().toISOString(), updated_by_hr_id: hrIdForStorage(input.actorHrId), value: input.audience },
      { onConflict: "setting_key" },
    );
  throwIfError(error);
  invalidateSupportHelpAudienceCache();
}
