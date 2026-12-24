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
  const batches: string[] = [];
  for (const row of tables.flat()) {
    const label = tight(row.at(-1) ?? "");
    const cells = row.slice(0, -1);
    if (label.includes("سببالتحذير")) facts.reason ??= reasonInEnglish(cells.join(" "));
    else if (label.includes("الشركه")) facts.maker ??= latinOnly(clean(cells, 200));
    // A copy's dates are "the date printed on the copy of the batch shown": a date row first, whatever else it says.
    else if (label.includes("تاريخ")) facts.expiry ??= label.includes("نتهاء") ? expiryDates(cells, label.includes("نتاج")) : null;
    else if (label.includes("تشغيل")) batches.push(...batchNumbers(cells));
  }
  facts.batches = [...new Set(batches)].join(", ").slice(0, 300) || null;
  return facts.reason || facts.batches ? facts : null;
}

/** Arabic comes out of the file with its letters out of order, so only what is printed in English or digits is kept. */
function latinOnly(value: string | null): string | null {
  return value && !/\p{Script=Arabic}/u.test(value) ? value : null;
}

/** The batches of one row. A long word there is the product's name typed in the wrong place. */
function batchNumbers(cells: readonly string[]): string[] {
  const all = /جميع|كافه/.test(tight(cells.join(" ")));
  const numbers = cells
    // "و" is "and"; a line that ends in a dash runs on to the next.
    .flatMap((cell) => cell.replace(/([-–])\s*\n\s*/g, "$1").split(/\s*(?:و|\\|\n|,)\s*/u))
    .map((part) => latinOnly(clean([part], 100)))
    .filter((part): part is string => part !== null && !/\p{L}{5,}(?![\p{L}\d])/u.test(part));
  if (all) return [numbers.length ? `${[...new Set(numbers)].join(", ")} and every pack like it` : "All batches"];
  return numbers;
}

const MONTH_THEN_YEAR = /(?<!\d)(\d{1,2})\/(20\d\d|\d\d)(?![\d/])/g;

/** The expiry as printed. A row that also carries the day it was made gives the later of its two dates. */
function expiryDates(cells: readonly string[], withMade: boolean): string | null {
  const dates = cells.map((cell) => {
    const text = latinOnly(clean([cell], 120));
    const joined = /^20(\d\d)(0[1-9]|1[0-2])$/.exec(text ?? "");
    if (joined) return `${joined[2]}/20${joined[1]}`;
    return text && withMade ? laterDate(text) : text;
  });
  return clean(dates.filter((date) => date !== null), 120);
}

function laterDate(text: string): string | null {
  const slashed = text.replace(/\s*([/.])\s*/g, "/");
  const found: [number, string][] = [
    ...[...slashed.matchAll(/(?<!\d)(\d{1,2})([/-])(\d{1,2})\2(20\d\d)(?!\d)/g)].map((m): [number, string] => [Number(m[4]) * 12 + Number(m[3]), `${m[1]}/${m[3]}/${m[4]}`]),
    ...[...slashed.matchAll(/(\p{L}{3,9}) (20\d\d)/gu)].map((m): [number, string] => [Number(m[2]) * 12, m[0]]),
  ];
  // "24/08/27" under "made and expires": August of both years.
  const oneMonth = /^\d*?(\d\d)\/(\d{1,2})\/\d*?(\d\d)$/.exec(slashed);
  if (!found.length && oneMonth) return `${oneMonth[2]}/20${Math.max(Number(oneMonth[1]), Number(oneMonth[3]))}`;
  if (!found.length) for (const m of slashed.matchAll(MONTH_THEN_YEAR)) found.push([(Number(m[2]) % 100 + 2000) * 12 + Number(m[1]), `${m[1]}/20${m[2]!.slice(-2)}`]);
  return found.sort((a, b) => b[0] - a[0])[0]?.[1] ?? null;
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
