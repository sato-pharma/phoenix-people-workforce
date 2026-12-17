/**
 * THE HR LETTER'S TWO PER-PRINT CHOICES — who it is addressed to, and whether it states the salary
 * (owner, 2026-12-17: "in hr forms put the same", after a letter to a bank that was to carry no
 * salary). Who SIGNS is a third choice, asked on every company paper, not only this one:
 * `paper-signer.ts`.
 *
 * Asked in the print dialog for the two HR letters only (`documentTakesLetterOptions`), carried to the
 * print route as `to=` and `salary=0`, and read by both renderers from `data.letter`.
 *
 * ABSENT IS THE LETTER AS IT ALWAYS PRINTED. Every link that predates these parameters — the preview
 * panel, an archived print, the automatic print after a signature — names no addressee ("To whom it
 * may concern") and states the base salary. Only an answer from the dialog changes either.
 */

import type { HiringPackDocument, PrintableDocument } from "@/lib/hiring-pack/types";

/** A bank's or an embassy's name fits well inside this; anything longer is not an addressee. */
export const HR_LETTER_ADDRESSEE_MAX = 120;

export type HrLetterOptions = {
  /** Who the letter is addressed to, or null for "To whom it may concern". */
  addressee: string | null;
  /** True prints an employment certificate: no salary sentence, no salary strip. */
  withoutSalary: boolean;
};

export const NO_HR_LETTER_OPTIONS: HrLetterOptions = {
  addressee: null,
  withoutSalary: false,
};

const HR_LETTER_DOCUMENTS: ReadonlySet<string> = new Set<HiringPackDocument>([
  "salaryLetterEn",
  "salaryLetterAr",
]);

/** The papers the dialog asks the three questions for — the two HR letters, nothing else. */
export function documentTakesLetterOptions(document: PrintableDocument): boolean {
  return HR_LETTER_DOCUMENTS.has(document);
}

/** One line of plain text: control characters out, runs of space collapsed, capped. */
export function cleanAddressee(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const text = raw
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, HR_LETTER_ADDRESSEE_MAX)
    .trim();
  return text.length > 0 ? text : null;
}

/**
 * The two query parameters as the renderers read them. Unknown values are dropped, never refused:
 * a paper somebody needs today is not withheld over a word nobody typed (the `marks=` precedent).
 */
export function parseHrLetterOptions(input: {
  salary?: string | null;
  to?: string | null;
}): HrLetterOptions {
  return {
    addressee: cleanAddressee(input.to),
    withoutSalary: input.salary === "0",
  };
}

/** The query string the dialog's answer travels as — empty when it changes nothing. */
export function hrLetterQuery(options: HrLetterOptions | null | undefined): string {
  if (!options) return "";
  const parts: string[] = [];
  if (options.addressee) parts.push(`to=${encodeURIComponent(options.addressee)}`);
  if (options.withoutSalary) parts.push("salary=0");
  return parts.map((part) => `&${part}`).join("");
}
