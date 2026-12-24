// Market Watch — what a Drug Authority letter says, read for free from the file's own text.
//
// Every letter is one page with a form on it: a label on the right, its value on the left. All 217 of 2025 and 2026
// read this way (24 Dec 2026), so no outside account is asked. The file writes "لا" back to front ("االنتهاء"), so an
// Arabic sentence is never shown from here: the reason is put into plain English, or left to the letter itself.

import "@/lib/recruitment/pdf-dommatrix-polyfill";

import { PDFParse } from "pdf-parse";

import { foldText } from "./names";
import type { LetterFacts } from "./types";

const MAX_LETTER_BYTES = 10 * 1024 * 1024;

/** The Authority's standard sentences. The first that fits is the reason: a copy that also failed a test is a copy. */
const REASONS: [RegExp, string][] = [
  [/سحبطوعي/, "The company withdrew the batch itself."],
  [/التصنيعالجيد/, "The batch breaks good manufacturing practice."],
  [/عدموجودمصنع/, "No factory with the name on the pack exists."],
  [/لميتمتصنيعها|لميقمبتصنيع|ليستمنانتاج|ا?لا?تخصها/, "The company named on the pack says it did not make these packs."],
  [/مقلد|تقليد|مغشوش|مزيف|مزور/, "The company reports copies of this product on the market."],
  [/غيرمسجل|غيرمدونعليهرقمتسجيل|رقمتسجيل/, "Packs with no valid registration are on the market."],
  [/مجهول/, "Packs of unknown origin are on the market."],
  [/قراراللجنه/, "A committee of the Authority stopped it."],
  [/معامل/, "The batch failed the Authority's laboratory tests."],
  [/عدممطابق|غيرمطابق|مخالف/, "The batch does not meet its specifications."],
];

const MONTHS = ["يناير", "فبراير", "مارس", "ابريل", "مايو", "يونيو", "يوليو", "اغسطس", "سبتمبر", "اكتوبر", "نوفمبر", "ديسمبر"];

/** The fold with every space gone: the file breaks Arabic words apart anywhere. */
function tight(value: string): string {
  return foldText(value).replaceAll(" ", "");
}

export function reasonInEnglish(arabic: string): string | null {
  const text = tight(arabic);
  return REASONS.find(([pattern]) => pattern.test(text))?.[1] ?? null;
}

/** "ديسمبر 2026" → "2026-12" */
export function printedMonth(text: string): string | null {
  const words = foldText(text);
  for (const [index, month] of MONTHS.entries()) {
    const year = new RegExp(`(?:^| )${month} (20\\d\\d)(?: |$)`, "u").exec(words)?.[1];
    if (year) return `${year}-${String(index + 1).padStart(2, "0")}`;
  }
  return null;
}

function clean(cells: readonly string[], max: number): string | null {
  const values = cells.map((cell) => cell.replace(/\s+/g, " ").trim()).filter((cell) => /[\p{L}\p{N}]/u.test(cell));
  // Dates and lists are often typed with the wrong slash.
  const text = [...new Set(values)].join(", ").replace(/\\\s+/g, ", ").replaceAll("\\", "/");
  return text && text.length <= max ? text : null;
}

/** The form's rows, the label last in each, and the page's text. Null when there is no reason and no batch: not this form. */
export function letterFacts(tables: readonly (readonly (readonly string[])[])[], text: string): LetterFacts | null {
  const facts: LetterFacts = { batches: null, expiry: null, issuedMonth: printedMonth(text), maker: null, reason: null };
  for (const row of tables.flat()) {
    const label = tight(row.at(-1) ?? "");
    const cells = row.slice(0, -1);
    if (label.includes("سببالتحذير")) facts.reason ??= reasonInEnglish(cells.join(" "));
    else if (label.includes("الشركه")) facts.maker ??= latinOnly(clean(cells, 200));
    else if (label.includes("تشغيل")) facts.batches ??= /جميع|كافه/.test(tight(cells.join(" "))) ? "All batches" : batchNumbers(latinOnly(clean(cells, 300)));
    else if (/انتهاء|االنتهاء|اانتهاء/.test(label)) facts.expiry ??= latinOnly(clean(cells, 120));
  }
  return facts.reason || facts.batches ? facts : null;
}

/** Arabic comes out of the file with its letters out of order, so only what is printed in English or digits is kept. */
function latinOnly(value: string | null): string | null {
  return value && !/\p{Script=Arabic}/u.test(value) ? value : null;
}

/** A word in the batch row is the product's name typed in the wrong place. */
function batchNumbers(value: string | null): string | null {
  return value && /\d/.test(value) && !/\p{L}{5,}/u.test(value) ? value : null;
}

/** Reads one letter. Throws when it cannot: the caller keeps the notice and tries again at the next run. */
export async function readLetter(bytes: Uint8Array): Promise<LetterFacts> {
  if (bytes.length === 0 || bytes.length > MAX_LETTER_BYTES || Buffer.from(bytes.subarray(0, 5)).toString("latin1") !== "%PDF-") throw new Error("The letter is not a file that can be read.");
  const parser = new PDFParse({ data: bytes });
  try {
    const [{ pages }, { text }] = [await parser.getTable(), await parser.getText()];
    const facts = letterFacts(pages.flatMap((page) => page.tables), text);
    if (!facts) throw new Error("The letter does not have the usual form.");
    return facts;
  } finally {
    await parser.destroy();
  }
}
