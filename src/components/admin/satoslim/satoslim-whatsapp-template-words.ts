// What the Satoslim WhatsApp page says about a message Meta reviews, in one place for its two panels.

export type MetaStanding = { name: string; language: string; status: string; rejectedReason: string | null };

export const STATUS_WORDS: Record<string, string> = {
  APPROVED: "Approved by Meta — the bot can send it.",
  DISABLED: "Disabled by Meta — reword it and submit it under a new name.",
  IN_APPEAL: "Under appeal with Meta.",
  MISSING: "Not submitted yet — Meta has no template by this name and language.",
  PAUSED: "Paused by Meta (buyers reported it) — the bot cannot send it.",
  PENDING: "Waiting for Meta's review (usually minutes, sometimes a day).",
  REJECTED: "Rejected by Meta.",
};

/** A template Meta does not hold yet may be submitted from the page. */
export const SUBMITTABLE = new Set(["MISSING"]);

export function standingWords(standing: MetaStanding | null, metaError: string | null): string {
  if (!standing) return metaError ? "Meta could not be asked." : "Asking Meta now.";
  const words = STATUS_WORDS[standing.status] ?? `Meta says ${standing.status}.`;
  return standing.rejectedReason ? `${words} Meta's reason: ${standing.rejectedReason}` : words;
}
