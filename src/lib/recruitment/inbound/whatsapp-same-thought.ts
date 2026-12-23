// Recruitment / ATS — is a typed message the answer to the question above it, or the rest of what they were saying?
//
// An answer brings the next question within a second or two, so the second half of "4 years", "in medical sales" lands
// under a question it does not answer. Time alone cannot tell: in 150 days of real chats (read 23 Dec 2026) the answer
// to a question a TAP had brought came as little as two seconds after it, and after a TYPED message everything up to
// seven seconds later was its second half, the first real answer ten seconds after. So the message before it decides,
// read from the WhatsApp Inbox, where the webhook files every message before the bot sees it.

import { logError } from "@/lib/observability/log";
import { recruitmentDb } from "@/lib/recruitment/db";
import { QUESTION_UNSEEN_MS } from "@/lib/recruitment/inbound/whatsapp-form-waiting";
import { foldTyped } from "@/lib/recruitment/inbound/whatsapp-typed-list-answer";

/** Several messages in a row are one thought: the ones that follow the question say nothing about it. */
export const QUESTION_JUST_SENT_MS = 20_000;
/** Between two typed messages, no longer than this is one thought. */
const SAME_THOUGHT_MS = 8_000;
/** How far back the message before it is looked for. */
const LOOK_BACK_MS = 60_000;

/**
 * `before`: it was on its way before the question went out, or is an old message delivered again.
 * `same_thought`: the rest of the typed message that brought the question.
 * `after_a_tap`: they tapped, and then wrote, so it is about the question.
 * `later`: nothing says it is about anything else.
 */
export type WrittenWhen = "before" | "same_thought" | "after_a_tap" | "later";

export type TypedMessage = {
  phoneNumberId: string | null;
  /** When they sent it, by Meta's clock. */
  sentAt?: string | null;
  text: string;
  wamid?: string | null;
};

type Asked = { wa_id: string; updated_at: string | null };
type Filed = { message_type: string; received_at: string; sent_at: string; wamid: string | null };

const TAPS = new Set(["button", "interactive"]);

/** How long after the question it was written. */
export const writtenAfterMs = (asked: Pick<Asked, "updated_at">, sentAt: string | null | undefined): number =>
  (Date.parse(sentAt ?? "") || Date.now()) - Date.parse(asked.updated_at ?? "");

/** What the Inbox holds of this message, and of the one they sent before it. */
async function thisAndTheOneBefore(waId: string, message: TypedMessage): Promise<{ before: Filed | null; self: Filed | null }> {
  const nothing = { before: null, self: null };
  if (!message.wamid || !message.sentAt) return nothing;
  const { data, error } = await recruitmentDb()
    .from("whatsapp_inbox_messages")
    .select("message_type,received_at,sent_at,wamid")
    // A username sender has no phone number; the message is filed under their WhatsApp user id.
    .eq(/^\d+$/.test(waId) ? "contact_wa_id" : "contact_user_id", waId)
    .eq("direction", "inbound")
    .gte("sent_at", new Date(Date.parse(message.sentAt) - LOOK_BACK_MS).toISOString())
    .order("received_at", { ascending: false })
    .limit(50);
  if (error) {
    logError("What a WhatsApp applicant wrote just before could not be read, so only the time decides", {
      error,
      labels: { event: "whatsapp_message_before_read_failed", wamid: message.wamid },
    });
    return nothing;
  }
  const filed = (data ?? []) as Filed[];
  const self = filed.find((one) => one.wamid === message.wamid) ?? null;
  if (!self) return nothing;
  // Meta's clock counts in seconds, so within one the order they reached us decides.
  const place = (one: Filed) => [Date.parse(one.sent_at), Date.parse(one.received_at)] as const;
  const isBefore = (one: Filed, other: Filed) => {
    const [[sent, received], [otherSent, otherReceived]] = [place(one), place(other)];
    return sent < otherSent || (sent === otherSent && received < otherReceived);
  };
  const before = filed
    .filter((one) => one !== self && isBefore(one, self))
    .reduce<Filed | null>((latest, one) => (latest && isBefore(one, latest) ? latest : one), null);
  return { before, self };
}

/** When a typed message was written, against the question they are on. */
export async function writtenWhen(asked: Asked, message: TypedMessage): Promise<WrittenWhen> {
  const after = writtenAfterMs(asked, message.sentAt);
  if (after < 0) return "before";
  if (!(after < QUESTION_JUST_SENT_MS)) return "later";

  const { before, self } = await thisAndTheOneBefore(asked.wa_id, message);
  const question = Date.parse(asked.updated_at ?? "");
  // It had reached us before the question went out: WhatsApp is only delivering it again.
  if (self && Date.parse(self.received_at) < question) return "before";
  if (before && TAPS.has(before.message_type)) return "after_a_tap";
  if (after < QUESTION_UNSEEN_MS) return "before";
  const typedBeforeTheQuestion = before?.message_type === "text" && Date.parse(before.sent_at) < question;
  return self && typedBeforeTheQuestion && Date.parse(self.sent_at) - Date.parse(before.sent_at) <= SAME_THOUGHT_MS
    ? "same_thought"
    : "later";
}

/** No monthly salary here is under this, and a year or a count of years is. */
const LEAST_SALARY = 3_000;
const MOST_SALARY = 999_999;

/** "15000", "12 to 15k", "١٢ الف", "negotiable": a salary, whenever it was written. "4 years" and "since 2019" are not. */
export function saysASalary(text: string): boolean {
  const typed = foldTyped(text);
  if (/negotia|تفاوض/.test(typed)) return true;
  if (/(^| )\d+(\.\d+)? (k|thousand|الف|الاف)( |$)/.test(typed)) return true;
  return (typed.match(/(?<![^ ])[1-9]\d*(\.\d+)?(?![^ ])/g) ?? []).some((figure) => Number(figure) >= LEAST_SALARY && Number(figure) <= MOST_SALARY);
}
