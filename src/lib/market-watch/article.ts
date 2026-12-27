// Market Watch — what an article says about a medicine, beyond its headline. The reading is one request; the rest is pure.
//
// On 24 Dec 2026 seven papers ran "price cuts for more than 40 medicines". None of the headlines named one, and inside
// the list stood two products of ours with their old and new prices. So each kept article is opened once, the sentences
// that carry a medicine's name are kept, and the prices in them are read out.

import { foldText } from "./fold";
import { carriesName, nameCarried, newsMentions } from "./names";
import type { WatchedProduct } from "./types";

const HEADERS = { "user-agent": "market-news-reader/1.0" };
const TIMEOUT_MS = 20_000;
const MAX_SENTENCES = 40;
const MAX_SENTENCE = 600;
/** A link this long is another story's headline, not a word of this one. */
const LONG_LINK = 25;

const ENTITIES: Record<string, string> = { amp: "&", gt: ">", laquo: "«", ldquo: "“", lt: "<", mdash: "-", nbsp: " ", ndash: "-", quot: '"', raquo: "»", rdquo: "”", rsquo: "’" };

export function plainLines(html: string): string[] {
  return html
    .replace(/<(script|style|noscript|nav|header|footer|aside)[\s>][\s\S]*?<\/\1>/gi, "\n")
    .replace(/<a[\s>][\s\S]*?<\/a>/gi, (link) => (link.replace(/<[^>]+>/g, "").trim().length > LONG_LINK ? "\n" : link))
    .replace(/<(?:br|\/p|\/li|\/td|\/tr|\/h\d|\/div|\/section)[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&#x([0-9a-f]+);/gi, (_, code: string) => String.fromCodePoint(Number.parseInt(code, 16)))
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&([a-z]+);/gi, (whole, name: string) => ENTITIES[name.toLowerCase()] ?? whole)
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean);
}

/** Commas that part a list, never the one inside 1,200. */
const COMMA = /\s*(?:،|؛|;|,(?!\d))\s*/u;

export function sentences(line: string): string[] {
  return line.split(/(?<=[.؟?!])\s+/u).flatMap((sentence) => {
    if (sentence.length <= MAX_SENTENCE) return [sentence];
    const parts: string[] = [];
    for (const clause of sentence.split(COMMA)) {
      const last = parts.at(-1);
      if (last !== undefined && last.length + clause.length + 2 <= MAX_SENTENCE) parts[parts.length - 1] = `${last}، ${clause}`;
      else parts.push(clause);
    }
    return parts.filter((part) => part.length <= MAX_SENTENCE);
  });
}

/** Medicine names stand in English letters inside an Arabic story, so those sentences are kept for names added later. */
const ENGLISH_NAME = /[A-Za-z]{4}/;

export function namedSentences(html: string, language: string, products: readonly WatchedProduct[]): string[] {
  const all = [...new Set(plainLines(html).flatMap(sentences))];
  const naming = all.filter((sentence) => newsMentions({ about: "", title: sentence }, products).length > 0);
  const others = language === "ar" ? all.filter((sentence) => !naming.includes(sentence) && ENGLISH_NAME.test(sentence) && /[\u0600-\u06ff]{3}/.test(sentence)) : [];
  return [...naming, ...others].slice(0, MAX_SENTENCES);
}

export async function readArticle(news: { url: string; language: string }, products: readonly WatchedProduct[], fetchImpl: typeof fetch = fetch): Promise<string[]> {
  const response = await fetchImpl(news.url, { headers: HEADERS, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!response.ok) throw new Error(`The paper answered ${response.status}`);
  return namedSentences(await response.text(), news.language, products);
}

export type PriceMove = { label: string; from: number; to: number };

const ARABIC_DIGITS = "٠١٢٣٤٥٦٧٨٩";

function digits(text: string): string {
  return text.replace(/[٠-٩]/g, (digit) => String(ARABIC_DIGITS.indexOf(digit))).replace(/(\d)٫(\d)/g, "$1.$2");
}

const FROM_TO = /(?:من|from)\s+(?:نحو\s+|حوالي\s+|EGP\s+|LE\s+)?(\d[\d.,]*)\s*(?:جنيه\S*|EGP|LE|pounds)?\s+(?:إلى|الى|ل|to)\s*(?:نحو\s+|حوالي\s+|EGP\s+|LE\s+)?(\d[\d.,]*)/giu;
const STRENGTH = /(\d+(?:\.\d+)?)\s*(?:mg|مجم|ملجم|مج|ملليجرام|مللي جرام)(\s*\/\s*(?:ml|مل))?/iu;

function amount(text: string): number {
  return Number(text.replace(/[.,]+$/, "").replace(/,(?=\d{3})/g, ""));
}

function moveIn(clause: string): { from: number; to: number } | null {
  const found = [...clause.matchAll(FROM_TO)];
  if (found.length !== 1) return null;
  const [from, to] = [amount(found[0]![1]!), amount(found[0]![2]!)];
  // "from 2025 to 2026" is a time, and no pack goes up or down twentyfold.
  if (!(from > 0) || !(to > 0) || from === to || (from >= 1990 && from <= 2100 && to >= 1990 && to <= 2100) || from / to > 20 || to / from > 20) return null;
  return { from, to };
}

/**
 * The price moves a story prints for these names: "Dopaminect 1 mg from 54 to 27 pounds". The price must stand in the
 * name's own clause, or in the next one while that names nothing else; one that could belong to another medicine is left.
 */
export function priceMoves(sentencesOfStory: readonly string[], names: readonly string[], ownName: string | null): PriceMove[] {
  const moves = new Map<string, PriceMove>();
  for (const sentence of sentencesOfStory) {
    const clauses = digits(sentence).split(COMMA);
    clauses.forEach((clause, at) => {
      const name = nameCarried(clause, names);
      if (!name) return;
      const next = clauses[at + 1] ?? "";
      const own = moveIn(clause);
      const move = own ?? (ENGLISH_NAME.test(next) ? null : moveIn(next));
      if (!move) return;
      const strength = STRENGTH.exec(clause.slice(Math.max(0, foldIndex(clause, name))));
      // Ours by its proper name, a competitor's by the name it was found under.
      const medicine = ownName ?? name.charAt(0).toUpperCase() + name.slice(1);
      const label = strength ? `${medicine} ${strength[1]} mg${strength[2] ? "/ml" : ""}` : medicine;
      moves.set(`${label} ${move.from} ${move.to}`, { label, ...move });
    });
  }
  return [...moves.values()];
}

/** Where the name begins in the text as printed; 0 when only its folded form is there. */
function foldIndex(text: string, name: string): number {
  return text.toLowerCase().indexOf(name.toLowerCase());
}

const LONGEST_QUOTE = 280;

/** The one sentence worth showing for these names: the shortest that carries a price, else the first that fits. */
export function bestSentence(sentencesOfStory: readonly string[], names: readonly string[]): string | null {
  const carrying = sentencesOfStory.filter((sentence) => carriesName(sentence, names));
  const fitting = carrying.filter((sentence) => sentence.length <= LONGEST_QUOTE);
  const priced = fitting.filter((sentence) => digits(sentence).match(FROM_TO)).sort((left, right) => left.length - right.length)[0];
  if (priced ?? fitting[0]) return priced ?? fitting[0]!;
  // A list in one long sentence: the clauses around the name, whole ones only.
  for (const sentence of carrying) {
    const clauses = sentence.split(COMMA);
    const at = clauses.findIndex((clause) => carriesName(clause, names));
    if (at < 0) continue;
    const shown = [clauses[at]!];
    for (let step = at + 1; step < clauses.length && shown.join("، ").length + clauses[step]!.length <= LONGEST_QUOTE; step += 1) shown.push(clauses[step]!);
    if (shown.join("، ").length <= LONGEST_QUOTE) return shown.join("، ");
  }
  return null;
}

/** Papers cut their summary near this many letters, often inside a word. */
const PAPERS_CUT_AT = 140;

/** The paper's own summary, ended where a sentence or a clause ends. Null when it says nothing the headline does not. */
export function wholeSummary(about: string, title: string): string | null {
  const text = about.replace(/\s*\|\s*[^|]{2,30}$/u, "").trim();
  const clean = text.replace(/\s*(?:\.{2,}|…)$/u, "").trim();
  if (clean.length < 40 || foldText(clean) === foldText(title)) return null;
  const ended = /[.؟?!]$/u.test(clean) || (clean === text && clean.length < PAPERS_CUT_AT);
  if (ended && clean.length <= LONGEST_QUOTE) return clean;
  const ends = [...clean.slice(0, LONGEST_QUOTE).matchAll(/[.؟?!،؛](?=\s)/gu)].map((match) => match.index).filter((index) => index >= 40);
  return ends.length > 0 ? clean.slice(0, ends.at(-1)).trim() : null;
}
