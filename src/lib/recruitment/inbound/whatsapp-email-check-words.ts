/** What the bot says about an email address that cannot receive mail, until the owner rewords it on Screening Questions. */
export const EMAIL_CHECK_DEFAULT = [
  "We read this email address for you:",
  "{email}",
  "",
  "It cannot receive email, so our replies would not reach you. Please send your correct email address here.",
].join("\n");

export const EMAIL_SAVED_DEFAULT = "Thank you. We received your email address: {email}";

/** Longer than any "my email is ..." and shorter than a cover note, which stays what goes with the CV. */
const LONGEST_ANSWER = 120;
const ADDRESS = /[^\s<>()[\],;:"'،؛]+@[^\s<>()[\],;:"'،؛]+/g;

/**
 * The address in a message that is only there to give one: "sara@gmail.com", "my email is sara@gmail.com.".
 * Null for two addresses, or for a long message that mentions one.
 */
export function emailAnswerIn(text: string | null | undefined): string | null {
  const value = String(text ?? "").trim();
  if (!value || value.length > LONGEST_ANSWER) return null;
  const found = value.match(ADDRESS) ?? [];
  if (found.length !== 1) return null;
  return found[0].replace(/^[.*_~]+|[.*_~!?؟]+$/g, "").toLowerCase() || null;
}
