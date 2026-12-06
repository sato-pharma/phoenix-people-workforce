// Phoenix Support — reading one Telegram update into the few shapes the desk acts on. Pure: no I/O.
//
// THE PRIVATE-CHAT GUARD LIVES HERE. Telegram gives a person the same number in every bot, and in a private chat the
// chat's number IS the person's number — that is what lets this bot recognise somebody the notification bot already
// linked. It holds in a private chat only. In a group the chat number is the group's and every member would speak as
// whoever linked it, so `isPrivate` is true only when Telegram says the chat is private AND its number equals the
// sender's. Everything that is not private is answered with one line and never identified.

export type SupportBotCommand = "new" | "omar" | "privacy" | "start" | "tickets";

type Base = {
  /** The chat to answer in. */
  chatId: string;
  firstName: string | null;
  /** The sender's own Telegram number. */
  fromId: string;
  /** True only for a one-to-one chat whose number is the sender's own. */
  isPrivate: boolean;
  /** The language the person's own Telegram is set to, when it is one the desk speaks. A first guess only. */
  languageHint: "ar" | "en" | null;
  /** Telegram's message number in that chat, when the update carries one. */
  messageId: string | null;
  /** The number of the message this one was written as a reply to (a swipe), when it was. */
  replyToMessageId: string | null;
  /** Telegram's own number for the update — the key a retried delivery is recognised by. */
  updateId: number;
  username: string | null;
};

export type SupportBotUpdate =
  | (Base & { argument: string | null; command: SupportBotCommand; kind: "command" })
  | (Base & { kind: "text"; text: string })
  | (Base & { durationSeconds: number | null; fileId: string; kind: "voice"; mimeType: string | null })
  | (Base & { caption: string | null; fileId: string; kind: "photo" })
  | (Base & { callbackQueryId: string; data: string; kind: "tap" })
  | (Base & { kind: "other" });

const COMMANDS: readonly SupportBotCommand[] = ["new", "omar", "privacy", "start", "tickets"];

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function idText(value: unknown): string | null {
  if (typeof value === "number" && Number.isFinite(value)) return String(Math.trunc(value));
  if (typeof value === "string" && /^-?\d+$/.test(value.trim())) return value.trim();
  return null;
}

function nameText(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim().slice(0, 120) : null;
}

/** Telegram sends "ar", "en", "en-GB"…; anything else is no hint at all. */
function languageHint(value: unknown): "ar" | "en" | null {
  const code = typeof value === "string" ? value.trim().toLowerCase().slice(0, 2) : "";
  return code === "ar" || code === "en" ? code : null;
}

/** `/start abc`, `/new`, `/omar@PhoenixSupportBot` — the command and what follows it, or null for ordinary text. */
export function parseSupportBotCommand(text: string): { argument: string | null; command: SupportBotCommand } | null {
  const match = text.trim().match(/^\/([a-z]+)(?:@\w+)?(?:\s+(\S[\s\S]*))?$/i);
  if (!match) return null;
  const command = match[1]!.toLowerCase() as SupportBotCommand;
  if (!COMMANDS.includes(command)) return null;
  return { argument: match[2]?.trim() || null, command };
}

/** One update as the desk reads it, or null when it carries no chat and no sender (nothing can be answered). */
export function parseSupportBotUpdate(body: unknown): SupportBotUpdate | null {
  const update = record(body);
  if (!update) return null;
  const updateId = typeof update.update_id === "number" && Number.isFinite(update.update_id) ? Math.trunc(update.update_id) : null;
  if (updateId === null) return null;

  const callback = record(update.callback_query);
  const message = record(callback ? callback.message : update.message);
  const from = record(callback ? callback.from : message?.from);
  const chat = record(message?.chat);
  const chatId = idText(chat?.id);
  const fromId = idText(from?.id);
  if (!chatId || !fromId) return null;

  const base: Base = {
    chatId,
    firstName: nameText(from?.first_name),
    fromId,
    isPrivate: chat?.type === "private" && chatId === fromId,
    languageHint: languageHint(from?.language_code),
    messageId: idText(message?.message_id),
    // A pressed button belongs to the message it sits under; that is not a reply the person wrote.
    replyToMessageId: callback ? null : idText(record(message?.reply_to_message)?.message_id),
    updateId,
    username: nameText(from?.username),
  };

  if (callback) {
    const data = typeof callback.data === "string" ? callback.data : "";
    const callbackQueryId = typeof callback.id === "string" ? callback.id : "";
    if (!data || !callbackQueryId) return { ...base, kind: "other" };
    return { ...base, callbackQueryId, data, kind: "tap" };
  }
  if (!message) return null;

  const voice = record(message.voice) ?? record(message.audio);
  if (voice && typeof voice.file_id === "string" && voice.file_id) {
    return {
      ...base,
      durationSeconds: typeof voice.duration === "number" ? voice.duration : null,
      fileId: voice.file_id,
      kind: "voice",
      mimeType: typeof voice.mime_type === "string" ? voice.mime_type : null,
    };
  }

  if (Array.isArray(message.photo) && message.photo.length > 0) {
    // Telegram lists a photo's sizes smallest first; the last is the one a person can read.
    const largest = record(message.photo[message.photo.length - 1]);
    if (largest && typeof largest.file_id === "string" && largest.file_id) {
      return { ...base, caption: typeof message.caption === "string" && message.caption.trim() ? message.caption.trim() : null, fileId: largest.file_id, kind: "photo" };
    }
  }

  // A screenshot sent "as a file" arrives as a document, uncompressed. It is a picture all the same, and
  // whether it really is one is settled later from the file's own first bytes (picture.ts), not from this label.
  const document = record(message.document);
  if (document && typeof document.file_id === "string" && document.file_id && typeof document.mime_type === "string" && document.mime_type.trim().toLowerCase().startsWith("image/")) {
    return { ...base, caption: typeof message.caption === "string" && message.caption.trim() ? message.caption.trim() : null, fileId: document.file_id, kind: "photo" };
  }

  const text = typeof message.text === "string" ? message.text.trim() : "";
  if (!text) return { ...base, kind: "other" };
  const command = parseSupportBotCommand(text);
  if (command) return { ...base, ...command, kind: "command" };
  return { ...base, kind: "text", text: text.slice(0, 4000) };
}
