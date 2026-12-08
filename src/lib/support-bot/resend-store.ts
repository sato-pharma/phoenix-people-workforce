// Phoenix Support — the rows behind a lost reply that is offered again later (resend.ts).
//
// Server only (the service role). This file reads and writes rows of `support_bot_messages` and holds ONE
// rule, where it is enforced:
//   🔒 ONE FIRE SENDS A MESSAGE, NEVER TWO. A later try is CLAIMED before it is sent
//      (`claimOwedSupportMessage`): the count of tries is moved from the value this fire read, in the same
//      statement that checks it, so two fires that read the same row cannot both take it. A fire that reads
//      the row AFTER another claimed it sees when (`claimedAt`) and leaves it alone (resend.ts).
// Whether a message is still worth sending, and what happens to it, is decided in rules.ts and resend.ts.
//
// A message is OWED while `resend_until` is set. Its exact text and buttons sit in `resend_payload` for that
// long and no longer: both are emptied the moment it is delivered or given up.

import { getSupabaseAdmin } from "@/lib/supabase/server";
import { supportMessageIsFromDesk, type SupportResendLater } from "@/lib/support-bot/rules";

type Row = Record<string, unknown>;

const MESSAGES = "support_bot_messages";
const CONVERSATIONS = "support_bot_conversations";
/** How much of a ticket's later talk is read to judge one owed message. A ticket says far less inside an hour. */
const LATER_LIMIT = 200;
/** How many of a person's other tickets are looked at for something they wrote since. */
const OTHER_TICKETS_LIMIT = 20;

const text = (value: unknown): string | null => (typeof value === "string" && value.trim() ? value.trim() : null);

function throwIfError(error: unknown): void {
  if (error) throw error;
}

export type SupportOwedMessage = {
  /** When another fire last started a try for it, or null. */
  claimedAt: string | null;
  conversationId: string;
  createdAt: string;
  id: string;
  /** What was offered to Telegram, as the row keeps it. Read by `parseSupportResendPayload`, never trusted as it stands. */
  payload: unknown;
  tries: number;
  until: string;
  wordingKey: string | null;
};

/** The messages still owed, oldest first, so a ticket's replies go out in the order they were said. */
export async function listOwedSupportMessages(limit: number): Promise<SupportOwedMessage[]> {
  const { data, error } = await getSupabaseAdmin()
    .from(MESSAGES)
    .select("id,conversation_id,wording_key,resend_payload,resend_until,resend_tries,resend_claimed_at,created_at")
    .not("resend_until", "is", null)
    .order("created_at", { ascending: true })
    .limit(limit);
  throwIfError(error);
  return ((data ?? []) as Row[]).flatMap((row) => {
    const id = text(row.id);
    const conversationId = text(row.conversation_id);
    const until = text(row.resend_until);
    const createdAt = text(row.created_at);
    if (!id || !conversationId || !until || !createdAt) return [];
    const tries = typeof row.resend_tries === "number" && Number.isFinite(row.resend_tries) ? Math.max(0, Math.trunc(row.resend_tries)) : 0;
    return [{ claimedAt: text(row.resend_claimed_at), conversationId, createdAt, id, payload: row.resend_payload ?? null, tries, until, wordingKey: text(row.wording_key) }];
  });
}

/**
 * What was said after an owed message: everything later on its own ticket, and anything the person wrote
 * since on another ticket of the same chat (a closed ticket's answer is lost, they write again, and a new
 * ticket opens). `supportResendVerdict` reads it.
 */
export async function listSupportTalkSince(input: { chatId: string; conversationId: string; since: string }): Promise<SupportResendLater[]> {
  const db = getSupabaseAdmin();
  const own = await db
    .from(MESSAGES)
    .select("direction,author,send_error,sent_by_hr_id,wording_key")
    .eq("conversation_id", input.conversationId)
    .gt("created_at", input.since)
    .order("created_at", { ascending: true })
    .limit(LATER_LIMIT);
  throwIfError(own.error);
  const later = ((own.data ?? []) as Row[]).map((row): SupportResendLater => {
    const author = row.author === "bot" || row.author === "owner" ? row.author : "person";
    return {
      author,
      delivered: !text(row.send_error),
      direction: row.direction === "out" ? "out" : "in",
      fromDesk: supportMessageIsFromDesk({ author, sentByHrId: text(row.sent_by_hr_id), wordingKey: text(row.wording_key) }),
    };
  });

  const others = await db.from(CONVERSATIONS).select("id").eq("chat_id", input.chatId).neq("id", input.conversationId).gt("last_message_at", input.since).limit(OTHER_TICKETS_LIMIT);
  throwIfError(others.error);
  const otherIds = ((others.data ?? []) as Row[]).map((row) => text(row.id)).filter((id): id is string => id !== null);
  if (otherIds.length === 0) return later;
  const wrote = await db.from(MESSAGES).select("id").in("conversation_id", otherIds).eq("direction", "in").gt("created_at", input.since).limit(1);
  throwIfError(wrote.error);
  if ((wrote.data ?? []).length > 0) later.push({ author: "person", delivered: true, direction: "in", fromDesk: false });
  return later;
}

/**
 * Takes one owed message for this fire. False when it is no longer this fire's to send: another fire moved
 * the count first, or the message stopped being owed in between.
 */
export async function claimOwedSupportMessage(message: Pick<SupportOwedMessage, "id" | "tries">, at: string): Promise<boolean> {
  const { data, error } = await getSupabaseAdmin()
    .from(MESSAGES)
    .update({ resend_claimed_at: at, resend_tries: message.tries + 1 })
    .eq("id", message.id)
    .eq("resend_tries", message.tries)
    .not("resend_until", "is", null)
    .select("id");
  throwIfError(error);
  return (data ?? []).length > 0;
}

/** A later try reached the person: the message is delivered, late, and owes nothing more. */
export async function markOwedSupportMessageDelivered(id: string, input: { at: string; telegramMessageId: string | null }): Promise<void> {
  const { error } = await getSupabaseAdmin()
    .from(MESSAGES)
    .update({ resend_claimed_at: null, resend_payload: null, resend_until: null, resent_at: input.at, send_error: null, telegram_message_id: input.telegramMessageId })
    .eq("id", id);
  throwIfError(error);
}

/**
 * Telegram again did not take it, in a way that can still clear: it stays owed for the next fire, and the
 * row keeps Telegram's latest reason. The claim is let go, so the next fire is free to try.
 */
export async function keepOwedSupportMessage(id: string, sendError: string): Promise<void> {
  const { error } = await getSupabaseAdmin().from(MESSAGES).update({ resend_claimed_at: null, send_error: sendError }).eq("id", id);
  throwIfError(error);
}

/**
 * The message is given up: it stays on its ticket as not delivered, and what was kept to send it is emptied.
 * `sendError` replaces the row's reason only when a later try was refused for good (a blocked bot).
 *
 * True when THIS call ended it. False when it was no longer owed: another fire ended or delivered it first.
 * The desk is told of a give-up only on true (resend.ts), so two fires that read the same row tell it once.
 */
export async function endOwedSupportMessage(id: string, sendError: string | null = null): Promise<boolean> {
  const { data, error } = await getSupabaseAdmin()
    .from(MESSAGES)
    .update({ resend_claimed_at: null, resend_payload: null, resend_until: null, ...(sendError ? { send_error: sendError } : {}) })
    .eq("id", id)
    .not("resend_until", "is", null)
    .select("id");
  throwIfError(error);
  return (data ?? []).length > 0;
}
