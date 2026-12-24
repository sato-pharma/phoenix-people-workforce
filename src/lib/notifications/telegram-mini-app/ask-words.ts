/**
 * What a person typed to the Phoenix bot, when it asks for leave or an excuse (24 Dec 2026): "/leave",
 * "leave", "I need a vacation tomorrow", "اجازة", "عايز اذن". The answer is a button that opens the form, never a
 * request filed from the sentence: the days, the type and the evidence are chosen on the form.
 *
 * Pure, and deliberately modest. Only a SHORT message counts, so a paragraph that happens to say "leave"
 * is left alone like every other message the bot does not answer.
 */
import type { TelegramAskForm } from "@/lib/notifications/telegram";

/** When Phoenix cannot tell whether a request was saved. It claims neither, because a second excuse is spent for good. */
export const ASK_UNCONFIRMED =
  "Phoenix could not confirm this, so it may or may not have been sent. Go back and look at your last requests before sending again.";

const LONGEST_ASK = 60;

/** "Leave it with me", "excuse me": the word, never the request. */
const NOT_ASKING = /\b(?:leave|excuse) (?:it|me|them|us)\b/i;

const EXCUSE_WORDS = new Set(["excuse", "excuses", "permission", "اذن", "الاذن", "استاذان", "استاذن", "استئذان"]);
const LEAVE_WORDS = new Set(["leave", "vacation", "vacations", "اجازه", "اجازات", "الاجازه", "سنوي", "سنويه", "عارضه", "مرضي", "مرضيه"]);

/** أ إ آ ٱ to ا, ة to ه, ى to ي, and the vowel marks and tatweel gone, so one spelling matches them all. */
function fold(value: string): string {
  return value
    .toLowerCase()
    .replace(/[\u064B-\u0652\u0640]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي");
}

export function askFormFromText(text: string | null | undefined): TelegramAskForm | null {
  const trimmed = String(text ?? "").trim();
  if (!trimmed || trimmed.length > LONGEST_ASK) return null;
  const command = trimmed.match(/^\/(leave|excuse)(?:@\w+)?(?:\s|$)/i);
  if (command) return command[1].toLowerCase() as TelegramAskForm;
  if (trimmed.startsWith("/") || NOT_ASKING.test(trimmed)) return null;
  const words = fold(trimmed).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  // Both words in one line is rare; the excuse is the narrower ask, and the other form is one tap away.
  if (words.some((word) => EXCUSE_WORDS.has(word))) return "excuse";
  if (words.some((word) => LEAVE_WORDS.has(word))) return "leave";
  return null;
}
