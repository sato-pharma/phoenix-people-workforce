/**
 * A request for an SOS sign-in code ("SOS code PSEG5V"), sent to the recruitment WhatsApp number.
 *
 * The Source of Sales uses the same number (owner, 12 Dec 2026) with its own Meta app. Its sign-in page opens
 * WhatsApp with these words already typed, and SOS answers them itself, in the same chat, with the code. They are
 * never an applicant's words, so recruitment must not answer, record or report them: on 12 Dec 2026 the owner asked
 * for a code and was told to send his CV.
 *
 * 🔴 NARROW ON PURPOSE. A message this matches is taken OUT of the recruitment pipeline, so it needs the words
 * "SOS code" followed by the six-character reference. The reference never holds 0, O, 1, I or L, as SOS makes it.
 * Pure: no imports, so the unit suite reads it without a database.
 */
const SOS_CODE_REQUEST = /(?:^|[^A-Za-z0-9])SOS\s+code\s*:?\s+[A-HJKMNP-Z2-9]{6}(?![A-Za-z0-9])/i;

export function isSosCodeRequest(text: string | null | undefined): boolean {
  return Boolean(text) && SOS_CODE_REQUEST.test(text as string);
}
