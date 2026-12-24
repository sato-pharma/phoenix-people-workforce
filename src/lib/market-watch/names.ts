// Market Watch — does this text name our product, or a competitor's? Pure.
//
// The Authority types product names by hand ("DiclacAmpoule 75 mg", "TAVANIC 500 MG5 Film"), so on a notice a
// name counts from the start of a word, whatever is glued after it. In the news it must stand as its own word,
// with the short letters Arabic joins to a word allowed in front of it.

import type { LetterFacts, ListedNotice, Mention, NewsHeadline, WatchedProduct } from "./types";

/** Small letters, one spelling of each Arabic letter, no marks, words and digits apart, single spaces. */
export function foldText(value: string): string {
  return value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/(\p{L})(\p{N})/gu, "$1 $2")
    .replace(/(\p{N})(\p{L})/gu, "$1 $2")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

const ARABIC = /[\u0600-\u06ff]/;
/** و ف ب ك ل, and ال with or without one of them, as they are written joined to a word. */
const JOINED = "(?:وال|فال|بال|كال|ال|لل|و|ف|ب|ك|ل)?";
const patterns = new Map<string, RegExp | null>();

function pattern(name: string, gluedAfter: boolean): RegExp | null {
  const key = `${gluedAfter} ${name}`;
  const known = patterns.get(key);
  if (known !== undefined) return known;
  const folded = foldText(name);
  // The fold leaves letters, digits and spaces only, so nothing here has a meaning of its own in a pattern.
  const made = folded.length < 3 ? null : new RegExp(`(?:^| )${ARABIC.test(folded) ? JOINED : ""}${folded}${gluedAfter ? "" : "(?: |$)"}`, "u");
  patterns.set(key, made);
  return made;
}

/** The first of these names the folded text carries. */
function firstNamed(folded: string, names: readonly string[], gluedAfter: boolean): string | null {
  return names.find((name) => pattern(name, gluedAfter)?.test(folded)) ?? null;
}

function capital(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Our own company, as a letter prints a maker. */
const OUR_COMPANY = /(?:^| )(?:sato pharma|satopharma|ساتو فارما)/u;

function mentions(input: { text: string; maker: string | null; gluedAfter: boolean }, products: readonly WatchedProduct[]): Mention[] {
  const text = foldText(input.text);
  const ours = products.filter((product) => firstNamed(text, product.ownNames, input.gluedAfter));
  if (ours.length > 0) return ours.map(({ productName, watchId }) => ({ kind: "ours", productName, watchId, why: "Our product" }));
  if (input.maker && OUR_COMPANY.test(foldText(input.maker))) return [{ kind: "ours", productName: "Sato Pharma", watchId: null, why: "Made by us" }];

  const found: Mention[] = [];
  for (const product of products) {
    if (product.watchId === null) continue;
    if (firstNamed(text, product.leaveOut, false)) continue;
    const ingredient = firstNamed(text, product.ingredients, true);
    const brand = ingredient ? null : firstNamed(text, product.competitorNames, input.gluedAfter);
    if (!ingredient && !brand) continue;
    found.push({ kind: "competitor", productName: product.productName, watchId: product.watchId, why: ingredient ? `Same ingredient: ${ingredient}` : `Found by the name ${capital(brand!)}` });
  }
  return found;
}

export function noticeMentions(notice: Pick<ListedNotice, "product"> & Pick<LetterFacts, "maker">, products: readonly WatchedProduct[]): Mention[] {
  return mentions({ gluedAfter: true, maker: notice.maker, text: notice.product }, products);
}

export function newsMentions(news: Pick<NewsHeadline, "title" | "about">, products: readonly WatchedProduct[]): Mention[] {
  return mentions({ gluedAfter: false, maker: null, text: `${news.title} ${news.about}` }, products);
}

export const MAX_NAMES = 40;

/** What a person typed in one box: names with a comma or a new line between them. */
export function readNames(value: unknown): { ok: true; names: string[] } | { ok: false; message: string } {
  const parts = (Array.isArray(value) ? value.map(String) : typeof value === "string" ? value.split(/[,،;\n]/) : []).map((part) => part.replace(/\s+/g, " ").trim()).filter(Boolean);
  const names = [...new Map(parts.map((part) => [foldText(part), part])).values()];
  const bad = names.find((name) => foldText(name).replaceAll(" ", "").length < 4 || name.length > 60);
  if (bad) return { message: `"${bad.slice(0, 60)}" is too ${bad.length > 60 ? "long" : "short"} to look for. Write the full name.`, ok: false };
  if (names.length > MAX_NAMES) return { message: `Use at most ${MAX_NAMES} names in each box.`, ok: false };
  return { names, ok: true };
}
