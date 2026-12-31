// Recruitment / ATS — the one-page WhatsApp form's own words, editable by the owner. Pure: the admin
// screen imports it for its boxes and limits, the sender for the words it sends.
//
// The QUESTIONS on the form are the Screening Questions screen's own wording. These are the few words
// around them: the message that carries the form, and the form's buttons and labels. They are English
// by default like every word an applicant reads, and he can reword each one on the screen (owner,
// 3 Oct 2026). A blank or missing one means the default here; no default is ever stored.

export const WHATSAPP_FORM_ENABLED_KEY = "whatsapp_form_enabled";
export const WHATSAPP_FORM_WORDS_KEY = "whatsapp_form_words";

export type ScreeningFormWordKey = "invite" | "open" | "title" | "choose" | "answer" | "continue" | "send";
export type ScreeningFormWords = Record<ScreeningFormWordKey, string>;

export type ScreeningFormWordRule = {
  key: ScreeningFormWordKey;
  label: string;
  fallback: string;
  max: number;
  long?: boolean;
  /** WhatsApp refuses the whole message over an emoji here. */
  noEmoji?: boolean;
};

/** `max` is WhatsApp's own limit on that part: over it, Meta refuses the whole message. */
export const SCREENING_FORM_WORDS: readonly ScreeningFormWordRule[] = [
  {
    fallback:
      "Thank you. Please answer a few questions about yourself on this short form, then send it. It takes about two minutes.\n\nIf the form does not open on your phone, write to me here and I will ask you the questions in the chat.",
    key: "invite",
    label: "The message that carries the form",
    long: true,
    max: 1024,
  },
  { fallback: "Open the form", key: "open", label: "The button that opens it", max: 20, noEmoji: true },
  { fallback: "Your application", key: "title", label: "The title at the top of the form", max: 30 },
  { fallback: "Choose one", key: "choose", label: "Above a list of answers", max: 20 },
  { fallback: "Your answer", key: "answer", label: "On a box to type in", max: 20 },
  { fallback: "Continue", key: "continue", label: "The button to the next page", max: 35 },
  { fallback: "Send my answers", key: "send", label: "The button that sends the form", max: 35 },
];

/** What WhatsApp would refuse about this word, in plain words, or null. Used by the screen and the save. */
export function screeningFormWordProblem(rule: ScreeningFormWordRule, value: string): string | null {
  if (value.length > rule.max) return `${value.length} characters. WhatsApp allows ${rule.max}.`;
  if (rule.noEmoji && /\p{Extended_Pictographic}/u.test(value)) return "WhatsApp allows no emoji here.";
  return null;
}

/** The words in force: his where he saved one that WhatsApp accepts, the default otherwise. */
export function resolveScreeningFormWords(stored: unknown): ScreeningFormWords {
  const saved = stored && typeof stored === "object" && !Array.isArray(stored) ? (stored as Record<string, unknown>) : {};
  const words = {} as ScreeningFormWords;
  for (const rule of SCREENING_FORM_WORDS) {
    const raw = saved[rule.key];
    const value = typeof raw === "string" ? raw.trim() : "";
    words[rule.key] = value && !screeningFormWordProblem(rule, value) ? value : rule.fallback;
  }
  return words;
}

/**
 * What to store for the words typed on the screen, and what is wrong with them. A word left blank, or
 * typed back to its default, is not stored, so it follows the default if that is ever improved.
 */
export function screeningFormWordsToStore(typed: unknown): { words: Record<string, string>; problems: string[] } {
  const given = typed && typeof typed === "object" && !Array.isArray(typed) ? (typed as Record<string, unknown>) : {};
  const words: Record<string, string> = {};
  const problems: string[] = [];
  for (const rule of SCREENING_FORM_WORDS) {
    const raw = given[rule.key];
    const value = typeof raw === "string" ? raw.trim() : "";
    if (!value || value === rule.fallback) continue;
    const problem = screeningFormWordProblem(rule, value);
    if (problem) {
      problems.push(`${rule.label}: ${problem}`);
      continue;
    }
    words[rule.key] = value;
  }
  return { problems, words };
}
