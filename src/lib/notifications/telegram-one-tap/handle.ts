/**
 * Telegram one-tap approvals — what happens when a button is pressed, or a reason is written
 * (owner, 14 Dec 2026). Every read and every Telegram call comes in through `OneTapDeps`, so the rules
 * below are tested without a database or a bot (tests/telegram-one-tap.test.ts).
 *
 * THE RULES.
 * 1. WHO PRESSED IT is the chat, never the button. A press counts only in a private chat (the chat is
 *    the person), and only for an HR ID linked to that chat whose signature the token carries. Anyone
 *    else's press — a forwarded message, a group, an old link — is refused and decides nothing.
 * 2. The decision goes through THE SAME SERVICE the decision page calls, as that person: their own
 *    account, role and scope. Every turn check, "only the assigned manager" rule, balance and notice
 *    applies exactly as on the page. The stalled-approver override is never asked for.
 * 3. A rejection, a return and a refusal ALWAYS carry the reason the person types: the button only
 *    asks for it; the reply decides.
 * 4. Leave is not approved over an EARLIER leave of the same person still waiting (the approved-first
 *    one takes the paid balance — vacation/earlier-waiting.ts). The tap says so and points at Phoenix.
 * 5. Anything the service refuses is shown to the person in its own words, and nothing changes.
 */
import type { AccessContext } from "@/lib/auth/permissions";
import { clientSafeErrorMessage } from "@/lib/http/api-errors";
import {
  dayNumber,
  decodeOneTapToken,
  oneTapWords,
  readReasonLink,
  reasonLinkUrl,
  resignOneTapToken,
  verifyOneTapToken,
  type InlineButton,
  type OneTapKind,
  type OneTapToken,
} from "@/lib/notifications/telegram-one-tap/token";

export type OneTapDecision = "approve" | "reject";

export type TelegramChat = { id?: number | string; type?: string };
export type TelegramMessageButton = { text?: string; url?: string; callback_data?: string };
export type TelegramEntity = { type?: string; url?: string; offset?: number; length?: number };

export type TelegramCallbackQuery = {
  id?: string;
  data?: string;
  from?: { id?: number | string };
  message?: {
    message_id?: number;
    chat?: TelegramChat;
    reply_markup?: { inline_keyboard?: TelegramMessageButton[][] };
  };
};

export type TelegramInboundMessage = {
  message_id?: number;
  chat?: TelegramChat;
  from?: { id?: number | string; is_bot?: boolean };
  text?: string;
  reply_to_message?: {
    from?: { is_bot?: boolean };
    entities?: TelegramEntity[];
  };
};

export type OneTapDeps = {
  /** The HR IDs connected to this Telegram chat. */
  chatHrIds: (chatId: string) => Promise<string[]>;
  /** The person's own access, or null when they have no active, real account. */
  accessFor: (hrId: string) => Promise<AccessContext | null>;
  /** Decides through the module's own service, as `access`. Throws the service's refusal. */
  decide: (input: { kind: OneTapKind; access: AccessContext; id: string; decision: OneTapDecision; reason: string | null; version: number }) => Promise<void>;
  /** Leave only: the "approve the earlier one first" sentence, or null. */
  earlierWaiting: (leaveRequestId: string) => Promise<string | null>;
  /** The request's page, when the message itself has no link to it. */
  fallbackUrl: (kind: OneTapKind, id: string) => string | null;
  secret: () => string | null;
  now: () => Date;
  telegram: {
    answer: (callbackQueryId: string, text: string, alert?: boolean) => Promise<void>;
    editButtons: (chatId: string, messageId: number, rows: InlineButton[][]) => Promise<void>;
    askReason: (input: { chatId: string; replyToMessageId: number | null; text: string; linkText: string; linkUrl: string }) => Promise<boolean>;
    line: (chatId: string, text: string) => Promise<void>;
  };
};

export type OneTapOutcome =
  | "not_one_tap"
  | "not_private"
  | "not_yours"
  | "no_account"
  | "earlier_waiting"
  | "reason_asked"
  | "reason_empty"
  | "approved"
  | "rejected"
  | "refused_by_service"
  | "unavailable";

/** The longest reason kept; the services cap their notes too. */
export const ONE_TAP_REASON_MAX = 500;
const OPEN_IN_PHOENIX = "Open it in Phoenix to decide.";
const REASON_LINK_TEXT = "Open the request";

function chatIdOf(chat: TelegramChat | undefined): string | null {
  const id = chat?.id;
  return id === undefined || id === null || String(id).trim() === "" ? null : String(id);
}

/** A press or a reply counts only in the person's own private chat with the bot. */
function isPrivateChatOf(chat: TelegramChat | undefined, fromId: number | string | undefined): boolean {
  const chatId = chatIdOf(chat);
  return chatId !== null && chat?.type === "private" && fromId !== undefined && String(fromId) === chatId;
}

async function approverFor(token: OneTapToken, chatId: string, deps: OneTapDeps): Promise<string | null> {
  const secret = deps.secret();
  if (!secret) return null;
  const today = dayNumber(deps.now());
  const hrIds = await deps.chatHrIds(chatId);
  return hrIds.find((hrId) => verifyOneTapToken(token, hrId, secret, today)) ?? null;
}

function cairoTime(at: Date): string {
  return new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hour12: false, minute: "2-digit", timeZone: "Africa/Cairo" }).format(at);
}

/** The message's own link to the request (the first link button), else the module's page. */
function openUrlOf(rows: TelegramMessageButton[][] | undefined, kind: OneTapKind, id: string, deps: OneTapDeps): string | null {
  for (const row of rows ?? []) {
    for (const button of row ?? []) {
      if (typeof button?.url === "string" && /^https?:\/\//i.test(button.url)) return button.url;
    }
  }
  return deps.fallbackUrl(kind, id);
}

/** What the message's buttons become once it is decided: one link to the request, saying what was done. */
export function decidedButtons(kind: OneTapKind, decision: OneTapDecision, at: Date, openUrl: string | null): InlineButton[][] {
  const words = oneTapWords(kind).past;
  const label = `${decision === "approve" ? "✅" : "❌"} ${decision === "approve" ? words.approved : words.rejected} by you · ${cairoTime(at)}`;
  return openUrl ? [[{ text: label, url: openUrl }]] : [];
}

function whoReads(kind: OneTapKind): string {
  return kind === "leave" || kind === "excuse" ? "The employee" : "The rep";
}

function reasonQuestion(kind: OneTapKind): string {
  const verb = oneTapWords(kind).reject.replace(/^\S+\s/, "").toLowerCase();
  return `Reply to this message with the reason to ${verb}. ${whoReads(kind)} reads it. Nothing is ${verb === "return" ? "returned" : verb === "refuse" ? "refused" : "rejected"} until you send it.`;
}

/**
 * Telegram's alert holds 200 characters. A longer text keeps its whole sentences that fit — never an
 * ellipsis (owner rule) — or, with no full sentence that fits, its whole words.
 */
export function fitAlert(text: string, max = 200): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  const sentences = clean.match(/[^.!?]+[.!?]+(\s|$)/g) ?? [];
  let kept = "";
  for (const sentence of sentences) {
    if ((kept + sentence).trim().length > max) break;
    kept += sentence;
  }
  if (kept.trim()) return kept.trim();
  const cut = clean.slice(0, max);
  const lastSpace = cut.lastIndexOf(" ");
  return (lastSpace > 0 ? cut.slice(0, lastSpace) : cut).trim();
}

/** A button press. "not_one_tap" when the press is not one of these buttons (the caller ignores it). */
export async function handleOneTapPress(query: TelegramCallbackQuery, deps: OneTapDeps): Promise<OneTapOutcome> {
  const token = decodeOneTapToken(query.data);
  if (!token || token.action === "x") return "not_one_tap";
  const callbackId = String(query.id ?? "");
  const answer = (text: string, alert = true) => (callbackId ? deps.telegram.answer(callbackId, fitAlert(text), alert) : Promise.resolve());
  const message = query.message;
  const chatId = chatIdOf(message?.chat);
  if (!chatId || !isPrivateChatOf(message?.chat, query.from?.id) || typeof message?.message_id !== "number") {
    await answer(`This button works only in your own chat with the Phoenix bot. ${OPEN_IN_PHOENIX}`);
    return "not_private";
  }
  const approverHrId = await approverFor(token, chatId, deps);
  if (!approverHrId) {
    await answer(`This button is not yours, or it has expired. ${OPEN_IN_PHOENIX}`);
    return "not_yours";
  }
  const openUrl = openUrlOf(message.reply_markup?.inline_keyboard, token.kind, token.id, deps);

  if (token.action === "r") {
    const secret = deps.secret();
    const reasonToken = secret ? resignOneTapToken(token, "x", approverHrId, secret) : null;
    if (!reasonToken || !openUrl) {
      await answer(OPEN_IN_PHOENIX);
      return "unavailable";
    }
    const asked = await deps.telegram.askReason({
      chatId,
      linkText: REASON_LINK_TEXT,
      linkUrl: reasonLinkUrl(openUrl, reasonToken, message.message_id),
      replyToMessageId: message.message_id,
      text: `${reasonQuestion(token.kind)}\n\n${REASON_LINK_TEXT}`,
    });
    await answer(asked ? "Write the reason in your reply." : OPEN_IN_PHOENIX, !asked);
    return asked ? "reason_asked" : "unavailable";
  }

  const access = await deps.accessFor(approverHrId);
  if (!access) {
    await answer(`Your Phoenix account is not active. ${OPEN_IN_PHOENIX}`);
    return "no_account";
  }
  if (token.kind === "leave") {
    const earlier = await deps.earlierWaiting(token.id);
    if (earlier) {
      await answer(earlier);
      return "earlier_waiting";
    }
  }
  try {
    await deps.decide({ access, decision: "approve", id: token.id, kind: token.kind, reason: null, version: token.version });
  } catch (error) {
    await answer(clientSafeErrorMessage(error, `This could not be decided here. ${OPEN_IN_PHOENIX}`));
    return "refused_by_service";
  }
  await deps.telegram.editButtons(chatId, message.message_id, decidedButtons(token.kind, "approve", deps.now(), openUrl));
  await answer(`✅ ${oneTapWords(token.kind).past.approved}.`, false);
  return "approved";
}

/**
 * A reply to the reason prompt. Returns "not_one_tap" when the message is not one, so the caller goes
 * on with its own handling (connect links, /start).
 */
export async function handleOneTapReason(message: TelegramInboundMessage, deps: OneTapDeps): Promise<OneTapOutcome> {
  const reply = message.reply_to_message;
  if (!reply || reply.from?.is_bot !== true) return "not_one_tap";
  const link = (reply.entities ?? [])
    .filter((entity) => entity?.type === "text_link")
    .map((entity) => readReasonLink(entity.url))
    .find((value) => value !== null);
  if (!link) return "not_one_tap";
  const chatId = chatIdOf(message.chat);
  if (!chatId || !isPrivateChatOf(message.chat, message.from?.id)) return "not_private";
  const say = (text: string) => deps.telegram.line(chatId, text);

  const approverHrId = await approverFor(link.token, chatId, deps);
  if (!approverHrId) {
    await say(`This reason could not be matched to a request of yours, or the request has expired. ${OPEN_IN_PHOENIX}`);
    return "not_yours";
  }
  const reason = String(message.text ?? "").trim().replace(/\s+/g, " ");
  if (!reason || reason.startsWith("/")) {
    await say("Write the reason as text, in a reply to the question.");
    return "reason_empty";
  }
  const access = await deps.accessFor(approverHrId);
  if (!access) {
    await say(`Your Phoenix account is not active. ${OPEN_IN_PHOENIX}`);
    return "no_account";
  }
  try {
    await deps.decide({
      access,
      decision: "reject",
      id: link.token.id,
      kind: link.token.kind,
      reason: reason.slice(0, ONE_TAP_REASON_MAX),
      version: link.token.version,
    });
  } catch (error) {
    await say(clientSafeErrorMessage(error, `This could not be decided here. ${OPEN_IN_PHOENIX}`));
    return "refused_by_service";
  }
  if (link.originalMessageId) {
    await deps.telegram.editButtons(chatId, link.originalMessageId, decidedButtons(link.token.kind, "reject", deps.now(), link.openUrl || null));
  }
  await say(`❌ ${oneTapWords(link.token.kind).past.rejected}. ${whoReads(link.token.kind)} will read your reason.`);
  return "rejected";
}
