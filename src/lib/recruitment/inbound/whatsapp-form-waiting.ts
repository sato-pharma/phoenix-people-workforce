// Recruitment / ATS — what a message means while the one-page form is out. Pure.
//
// Once the form is sent the applicant may still write. Most of it is no answer to anything: "ok",
// "thank you", or something typed before the form reached them. Those are left alone, because the form
// is in front of them and a chat question beside it would only confuse. Anything else may mean the form
// does not open on their phone, and the chat takes over (whatsapp-form-session.ts).

/** The columns that say where a conversation with a form stands. */
export type FormTiming = {
  form_waiting?: boolean | null;
  form_sent_at?: string | null;
  updated_at?: string | null;
};

/**
 * A message this soon after the form went out was written before it was seen. Short on purpose: taking
 * "it does not open" for one of these leaves them with nothing, and the other mistake is one extra question.
 */
export const FORM_UNSEEN_MS = 4_000;
/** Nobody reads a chat question and answers it this fast: the message was already on its way. */
export const QUESTION_UNSEEN_MS = 2_000;
/** A form still being sent after this long never went out. */
export const FORM_SENDING_MS = 60_000;
/** An answer saved this long ago with nothing after it was cut short, not still being handled. */
export const INTERRUPTED_AFTER_MS = 2 * 60_000;
/** A form taken and one changed and sent again cannot be this close together: that is a repeat delivery. */
export const FORM_REPEAT_MS = 3_000;

const PLEASANTRIES = new Set(
  ("ok okay okey oky oki k thanks thank thx ty you so much very sir noted "
    + "تمام حاضر شكرا اوك اوكي اوكيه ماشي طيب جزيلا لك لحضرتك حضرتك يا فندم الله يخليك العفو").split(" "),
);

/**
 * "Ok", "thank you", "تمام", a thumbs-up: polite, and about nothing. "Done" and "yes" are NOT here: they
 * may mean the applicant believes the form went when it did not, so the chat asks.
 */
export function isPlainAcknowledgement(text: string): boolean {
  if (/[?؟]/.test(text)) return false;
  const words = text
    .toLowerCase()
    .replace(/[\u064B-\u0652\u0640]/g, "")
    .replace(/[أإآ]/g, "ا")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
  return words.every((word) => PLEASANTRIES.has(word));
}

const at = (iso: string | null | undefined): number => (iso ? Date.parse(iso) : Number.NaN);

/** While the form waits: whether this message was written before the applicant could have seen it. */
export function writtenBeforeTheForm(session: FormTiming, sentAt: string | null | undefined, nowMs = Date.now()): boolean {
  const formSent = at(session.form_sent_at);
  // Waiting with no time on it: the form is on its way out right now.
  if (!Number.isFinite(formSent)) return nowMs - at(session.updated_at) < FORM_SENDING_MS;
  const written = at(sentAt);
  return (Number.isFinite(written) ? written : nowMs) < formSent + FORM_UNSEEN_MS;
}

/**
 * A form that comes back when one was already taken: whether they opened it again, changed something and
 * sent it once more, or WhatsApp is only delivering the first one twice.
 */
export function sentAgain(answeredAt: string, sentAt: string | null | undefined): boolean {
  return at(sentAt) > at(answeredAt) + FORM_REPEAT_MS;
}

/**
 * After the chat took over from the form: whether this message was on its way before the question went
 * out. "I can't open it" and "sorry" sent together are two messages; the second is not their salary.
 */
export function writtenBeforeTheQuestion(session: FormTiming, sentAt: string | null | undefined): boolean {
  if (!session.form_sent_at || session.form_waiting) return false;
  return at(sentAt) < at(session.updated_at) + QUESTION_UNSEEN_MS;
}
