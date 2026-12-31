/**
 * Which pharmacy a typed distributor code was meant for, when no distributor's list holds that code.
 *
 * Owner, 26 Dec 2026: "Build the suggestion". Reps type "44", "000000", a digit too many, or the right number under the
 * wrong distributor. Phoenix still accepts the code and flags it (his ruling, 12 Aug 2026); this names the shop of the
 * lists it was meant to be, and he confirms.
 *
 * WHAT COUNTS, in order: the shop's name (the pharmacy register's own name rule, never a second one), the typed number
 * itself (the same number in another distributor's list, or one digit away), and where the photo was taken.
 *
 * MEASURED on production, 26 Dec 2026, by hiding the code of every Marketing pharmacy that has one and asking again: where
 * one shop stood out it was that code's in 142 of 162 by the photo and 172 of 194 by the doctor's place. So nothing here
 * is ever saved without a person.
 *
 * 🔴 A ONE-WORD NAME NEVER STANDS OUT BESIDE A SECOND ONE. Two pharmacies in الساحل answer to «هناء», and the one
 * whose list says exactly «هناء» was the wrong one: the photo stood in the other one's street. Both are shown, with their addresses.
 *
 * Pure: no read and no server, React or Next import.
 */

import { isASlip, nameRelation, type NamedShop, type NameRelation } from "@/lib/pharmacy-register/match-rules";
import { named } from "@/lib/pharmacy-register/sheet-shops";
import { foldSheetText, lettersApart, readSheetName, soundOf } from "@/lib/pharmacy-register/sheet-text";
import { pharmacyCodeKey } from "@/lib/phoenix-crm/pharmacy-details-rules";
import { haversineKm, type Point } from "@/lib/pharmacy-search/geo";
import { SHOP_BOOK_NAME, type ShopBook } from "@/lib/venues/shop-books";
import { isCertainWholesalerVenue } from "@/lib/venues/wholesaler-venue-guard";

/** Bricks looked in around the photo: 95% of the right shops stand in the 18 nearest, and none is offered past 15 km. */
export const SUGGESTION_BRICKS = 18;
export const SUGGESTION_KM = 15;
/** How many shops one code is offered. */
export const SUGGESTIONS_SHOWN = 3;
/** Below this a shop shares too little with what was typed to be worth his time. */
const LEAST_SCORE = 1;

/** The pharmacy the code was typed for. `at` is the photo's place, or its doctor's where the pharmacy has none. */
export type SuggestionSubject = { at: Point; book: ShopBook | null; name: string; typedCode: string };

/** One row of a distributor's list, in a brick near the pharmacy. */
export type ListedShop = {
  address: string | null;
  book: ShopBook;
  brickId: string;
  brickName: string | null;
  code: string;
  distributorCode: string;
  /** From the photo to the middle of the shop's brick. */
  brickKm: number;
  name: string;
};

/** What is known of a listed shop beyond its row: where the map puts it, and the pharmacy the register says it is. */
export type ListedShopFacts = { point: Point | null; registerId: string | null };

type NumberMatch = "same" | "one_digit" | null;

export type SuggestedShop = {
  address: string | null;
  book: ShopBook;
  brickName: string | null;
  code: string;
  distributorCode: string;
  name: string;
  /** Why, in words, the strongest first. */
  reasons: string[];
};

export type CodeSuggestion = { shops: SuggestedShop[]; standsOut: boolean };

export type AgreeingShop = ListedShop & {
  numberMatch: NumberMatch;
  /** Only one of the two names says "الجديدة". */
  oneIsNew: boolean;
  relation: NameRelation;
};

type ReadName = NamedShop & { isNew: boolean };

/** Reads names for one run, each once: the same bricks answer for many codes. */
export type NameReader = (raw: string) => ReadName;

export function openNameReader(): NameReader {
  const read = new Map<string, ReadName>();
  return (raw) => {
    const known = read.get(raw);
    if (known) return known;
    const own = readSheetName(raw);
    // "ابراهيم الخولى" and "ابراهيم الخولى الجديدة" are two shops 8 km apart: the word is no name, and it parts them.
    const name = { ...named(own.words), isNew: /جديد|حديث/.test(foldSheetText(raw)), numbers: own.numbers };
    read.set(raw, name);
    return name;
  };
}

/** Whether a listed number is the typed one, or it with one digit changed, added or dropped. "44" and "000000" are nobody's. */
export function numberMatchOf(typed: string, listed: string): NumberMatch {
  const [left, right] = [pharmacyCodeKey(typed), pharmacyCodeKey(listed)];
  if (!/^\d{5,}$/.test(left) || !/^\d{5,}$/.test(right) || !/[1-9]/.test(left)) return null;
  if (left === right) return "same";
  return lettersApart(left, right, 1) <= 1 ? "one_digit" : null;
}

/** The shops whose name can be the pharmacy's. A name that only ends alike needs the number to agree as well. */
export function agreeingShops(
  subject: Pick<SuggestionSubject, "name" | "typedCode">,
  shops: readonly ListedShop[],
  nameOf: NameReader = openNameReader(),
): AgreeingShop[] {
  const own = nameOf(subject.name);
  if (!own.key) return [];
  // Two names that agree share the start of a word; most of a brick's shops share none, and are passed over here.
  const starts = own.words.map((word) => soundOf(word).slice(0, 3));
  let uses: Map<string, number> | null = null;
  const usesOf = (sound: string): number => {
    if (!uses) {
      uses = new Map();
      for (const shop of shops) for (const word of new Set(nameOf(shop.name).words.map(soundOf))) uses.set(word, (uses.get(word) ?? 0) + 1);
    }
    return uses.get(sound) ?? 0;
  };
  return shops.flatMap((shop): AgreeingShop[] => {
    const listed = nameOf(shop.name);
    if (!starts.some((start) => listed.sound.includes(start))) return [];
    const relation = nameRelation(own, listed);
    if (!relation) return [];
    const numberMatch = numberMatchOf(subject.typedCode, shop.code);
    if (relation === "family_name" && !numberMatch) return [];
    // محمد and محمود are two people, both in common use.
    if (relation === "misspelt" && !isASlip(own, listed, usesOf)) return [];
    if (isCertainWholesalerVenue(shop.name)) return [];
    return [{ ...shop, numberMatch, oneIsNew: own.isNew !== listed.isNew, relation }];
  });
}

const NAME_POINTS: Readonly<Record<NameRelation, number>> = { same: 4, misspelt: 3, inside: 3, one_word: 1.5, reordered: 1.5, family_name: 0.5 };

function scoreOf(subject: SuggestionSubject, words: number, shop: AgreeingShop, metres: number | null): number {
  let score = NAME_POINTS[shop.relation];
  if (shop.relation === "same") score = words === 1 ? 2.5 : words >= 3 ? 5 : 4;
  if (shop.numberMatch) score += shop.numberMatch === "same" ? 6 : 4;
  if (metres !== null) score += metres <= 150 ? 3 : metres <= 400 ? 2 : metres > 2_000 ? -1.5 : 0;
  if (subject.book === shop.book) score += 1.5;
  if (shop.oneIsNew) score -= 1;
  return score - shop.brickKm / 4;
}

const NAME_REASON: Readonly<Record<NameRelation, string>> = {
  same: "same name",
  misspelt: "same name, spelled another way",
  inside: "the full and the short form of one name",
  one_word: "one word of the name agrees",
  reordered: "the same words in another order",
  family_name: "part of the name agrees",
};

function distanceWords(metres: number): string {
  return metres < 1_000 ? `${Math.max(10, Math.round(metres / 10) * 10)} m` : `${(metres / 1_000).toFixed(1)} km`;
}

function reasonsOf(subject: SuggestionSubject, shop: AgreeingShop, metres: number | null, from: string): string[] {
  const list = SHOP_BOOK_NAME[shop.book];
  const reasons: string[] = [];
  if (shop.numberMatch === "same") reasons.push(subject.book === shop.book ? "the typed number" : `the typed number, in ${list}'s list`);
  if (shop.numberMatch === "one_digit") reasons.push("one digit from the typed number");
  reasons.push(NAME_REASON[shop.relation]);
  // 🔴 The map's point was found by searching the shop's name, so it ranks and is said; it never proves.
  if (metres !== null) reasons.push(`${distanceWords(metres)} from ${from} on the map`);
  return reasons;
}

/** Ibn Sina's and Pharma Overseas's codes validate a pharmacy, so a shop sold to by several is written under one of them. */
const BOOK_ORDER: readonly ShopBook[] = ["pharma_overseas", "ibn_sina"];
const bookRank = (book: ShopBook, typed: ShopBook | null) => (book === typed ? -1 : BOOK_ORDER.includes(book) ? BOOK_ORDER.indexOf(book) : BOOK_ORDER.length);

/**
 * The shops the code can have been meant for, the likeliest first, and whether the first stands out. The register's word
 * makes two lists' rows one shop, written under the distributor the rep chose where it sells there.
 */
export function suggestShops(
  subject: SuggestionSubject,
  agreeing: readonly AgreeingShop[],
  factsOf: (shop: ListedShop) => ListedShopFacts,
  from: "the photo" | "the doctor",
  nameOf: NameReader = openNameReader(),
): CodeSuggestion {
  const words = nameOf(subject.name).words.length;
  const judged = agreeing.map((shop) => {
    const { point, registerId } = factsOf(shop);
    const metres = point ? haversineKm(subject.at, point) * 1_000 : null;
    return { metres, registerId, score: scoreOf(subject, words, shop, metres), shop };
  });
  const groups = new Map<string, typeof judged>();
  for (const entry of judged) {
    // One code in two copies of a book (Ibn Sina's three lists) is one shop as well.
    const key = entry.registerId ? `register:${entry.registerId}` : `${entry.shop.book}::${pharmacyCodeKey(entry.shop.code)}`;
    groups.set(key, [...(groups.get(key) ?? []), entry]);
  }
  const ranked = [...groups.values()]
    .map((entries) => {
      const best = entries.reduce((left, right) => (right.score > left.score ? right : left));
      const [written] = [...entries].sort((left, right) =>
        bookRank(left.shop.book, subject.book) - bookRank(right.shop.book, subject.book)
        || right.score - left.score
        // One code in Ibn Sina's three lists is written under the main one.
        || left.shop.distributorCode.length - right.shop.distributorCode.length);
      return { best, written };
    })
    .filter(({ best }) => best.score >= LEAST_SCORE)
    .sort((left, right) => right.best.score - left.best.score);
  if (ranked.length === 0) return { shops: [], standsOut: false };

  const [first, second] = ranked;
  const byNumber = first.best.shop.numberMatch !== null;
  const weakName = first.best.shop.relation === "one_word" || first.best.shop.relation === "reordered" || first.best.shop.relation === "family_name";
  const lead = second ? first.best.score - second.best.score : Number.POSITIVE_INFINITY;
  return {
    shops: ranked.slice(0, SUGGESTIONS_SHOWN).map(({ best, written }) => ({
      address: written.shop.address ?? best.shop.address,
      book: written.shop.book,
      brickName: written.shop.brickName,
      code: written.shop.code,
      distributorCode: written.shop.distributorCode,
      name: written.shop.name,
      reasons: reasonsOf(subject, best.shop, best.metres, from),
    })),
    standsOut: byNumber ? lead >= 1 : !weakName && lead >= (words === 1 ? 2 : 1),
  };
}

/** What Direct Orders did with the code: every fix of 26 Dec 2026 had to be made there a second time by hand. */
export type DirectOrderOutcome = "added" | "failed" | "has_its_codes" | "held_elsewhere" | "not_there";

const IN_DIRECT_ORDERS: Readonly<Record<DirectOrderOutcome, string>> = {
  added: "in Marketing and in Direct Orders.",
  failed: "in Marketing. Direct Orders could not be updated, so its record there still has no code.",
  has_its_codes: "in Marketing. Its Direct Orders record already carries a code, which stays.",
  held_elsewhere: "in Marketing. Another Direct Orders pharmacy already has this code, so its record there stays without one.",
  not_there: "in Marketing. It has no Direct Orders record.",
};

export function correctedSentence(pharmacyName: string, shop: string, directOrders: DirectOrderOutcome): string {
  return `${pharmacyName} is now ${shop} ${IN_DIRECT_ORDERS[directOrders]}`;
}
