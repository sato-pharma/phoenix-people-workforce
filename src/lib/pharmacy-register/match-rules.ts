/**
 * The pharmacy register: whether two distributors' sheet rows are one pharmacy (owner, 24 Dec 2026).
 *
 * His words: *"audit all distributors' pharmacy names, separate by region, area and brick, and suspected same name do the
 * linkage … to be accurate"*. A wrong tie puts one pharmacy's sales on another, so a pair is judged on measured odds:
 *
 *   1. how the two NAMES stand to each other, and how many bricks elsewhere hold that name;
 *   2. what the two ADDRESSES say;
 *   3. whether either distributor has a second shop of that name in the brick;
 *   4. what a person already recorded, and how far apart the two stand, where that is known.
 *
 * 🔴 A NAME BY ITSELF IS NOT EVIDENCE WHEN IT IS COMMON. Measured on production on 24 Dec 2026 by laying bricks of
 * different regions on top of each other: of the pairs one brick shows for a name found in 16 to 40 other bricks, 1 in 4
 * is what two unrelated shops give by chance; for a name found nowhere else, none. `CHANCE` holds those shares.
 *
 * 🔴 THE MAP PARTS TWO SHOPS, IT NEVER JOINS THEM. A sheet shop is placed by searching the map for its name, so namesakes
 * land on one point: 208 places hold two codes of one distributor, many of them in two villages. Only a point a person
 * stood at counts for a pair.
 *
 * Judged by the codes people recorded at a pharmacy, kept out of the decision: of 97 pairs they can judge, 84 are one
 * pharmacy, 12 are one name at one address that two people recorded apart, and 1 cannot be told.
 *
 * Pure: no read and no server, React or Next import.
 */

import { foldSheetText, lettersApart, soundOf } from "@/lib/pharmacy-register/sheet-text";

// ── The name ───────────────────────────────────────────────────────────────────────────────────

export type NamedShop = {
  /** The words that name the shop, without the place. */
  words: readonly string[];
  /** The same, joined, and by sound. */
  key: string;
  sound: string;
  sortedSound: string;
  /** A branch's own number. */
  numbers: readonly string[];
};

export type NameRelation = "same" | "reordered" | "misspelt" | "inside" | "one_word" | "family_name";

const oneSlip = (left: string, right: string) => left.length >= 5 && lettersApart(soundOf(right), soundOf(left), 1) <= 1;

/** How two names stand to each other, or null when they are two names. */
export function nameRelation(left: NamedShop, right: NamedShop): NameRelation | null {
  if (!left.key || !right.key) return null;
  if (left.numbers.length > 0 && right.numbers.length > 0 && left.numbers.join() !== right.numbers.join()) return null;
  if (left.key === right.key || left.sound === right.sound) return "same";
  // "احمد عبدالعزيز" and "عبدالعزيز احمد" are two people more often than one.
  if (left.sortedSound === right.sortedSound) return "reordered";
  const shorter = Math.min(left.sound.length, right.sound.length);
  if (shorter >= 6 && lettersApart(left.sound, right.sound, 2) <= (shorter >= 12 ? 2 : 1)) return "misspelt";

  const [few, many] = left.words.length <= right.words.length ? [left.words, right.words] : [right.words, left.words];
  if (few.length === many.length) return null;
  let at = 0;
  for (const word of few) {
    while (at < many.length && !(soundOf(many[at]) === soundOf(word) || oneSlip(word, many[at]))) at += 1;
    if (at >= many.length) return null;
    at += 1;
  }
  const startsTheSame = soundOf(few[0]) === soundOf(many[0]);
  if (!startsTheSame) return "family_name";
  return few.length >= 2 ? "inside" : "one_word";
}

/**
 * Whether a misspelling is one: محمد and محمود are one letter apart and are two people, because both are names in common
 * use. `uses` says how many shops carry a word.
 */
export function isASlip(left: NamedShop, right: NamedShop, uses: (sound: string) => number): boolean {
  if (left.words.length !== right.words.length) return true;
  const only = (own: readonly string[], other: readonly string[]) => own.map(soundOf).filter((word) => !other.map(soundOf).includes(word));
  const [leftOnly, rightOnly] = [only(left.words, right.words), only(right.words, left.words)];
  return !leftOnly.some((word) => uses(word) >= 4 && rightOnly.some((other) => uses(other) >= 4));
}

/** Whether a sheet writes the shop's first word with "ال": "المنى" and "منى محمود" are two names. Null when it cannot say. */
export function writesTheArticle(rawName: string, firstWord: string): boolean | null {
  const word = foldSheetText(rawName)
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .split(" ")
    .find((said) => said === firstWord || said === `ال${firstWord}`);
  return word === undefined ? null : word !== firstWord;
}

// ── The evidence ───────────────────────────────────────────────────────────────────────────────

export type AddressVerdict = "same" | "partly" | "different" | "none";

export type PairEvidence = {
  relation: NameRelation;
  /** One of the two names is a single word ("الشرقية"), which a town, a street or a school also carries. */
  oneWord: boolean;
  /** Both names have three words or more ("ضياء عبدالمعطى عبدالله"): the pharmacist's own full name. */
  fullName: boolean;
  /** Bricks outside the shop's own area that hold the shorter name. */
  bricksElsewhere: number;
  address: AddressVerdict;
  /** 1 a house number agrees, -1 both have one and none agrees, 0 nothing to compare. */
  houseNumbers: -1 | 0 | 1;
  /** Both rows write one village or street that few shops of the brick write. */
  sameVillage: boolean;
  /** One row's name states a place the other row does not have. */
  namesAnotherPlace: boolean;
  /** Neither distributor has a second shop of that name in the brick. */
  onlyOneOfTheName: boolean;
  /** "ال" on one side of a one-word name and not on the other. */
  articleDiffers: boolean;
  /** Who tied the two codes before: the Drug Authority's own location code, a person who validated the pharmacy, or a rep's link. */
  recorded: "authority" | "person" | "rep" | null;
  /** Metres between the two on the map, when both are placed. */
  metresApart: number | null;
  /** A person stood at both. */
  bothSeen: boolean;
};

export type PairJudgement = { likelihood: number; certain: boolean; reason: string };

/**
 * The share of a pair like this that two different shops give by chance, by how many bricks elsewhere hold the name:
 * 0 · 1 · 2-3 · 4-7 · 8-15 · 16-40 · 41 and over. Measured 24 Dec 2026 and rounded up.
 */
const CHANCE: Readonly<Record<NameRelation, readonly number[]>> = {
  same: [0.004, 0.015, 0.04, 0.09, 0.14, 0.28, 0.35],
  inside: [0.01, 0.05, 0.11, 0.22, 0.55, 0.7, 0.8],
  one_word: [0.35, 0.35, 0.35, 0.64, 0.75, 0.85, 0.95],
  misspelt: [0.02, 0.3, 0.3, 0.8, 0.8, 0.8, 0.8],
  reordered: [0.6, 0.6, 0.6, 0.6, 0.6, 0.6, 0.7],
  family_name: [0.35, 0.75, 0.8, 0.8, 0.9, 0.95, 0.95],
};
const CHANCE_BANDS = [0, 1, 3, 7, 15, 40] as const;

/** At this likelihood and over a pair is tied without asking; below it he is asked. */
export const CERTAIN_FROM = 0.99;
/** Below this a pair is not worth asking about. */
export const ASK_FROM = 0.6;
/** Two shops this far apart on the map are two shops. */
export const ONE_PLACE_METRES = 300;

/**
 * How much each answer of the address moves the odds: how often two unrelated shops of one brick give it (84,911 pairs)
 * against how often one shop does. A shared address is 69 times likelier from one shop than from two.
 */
function addressWeight(evidence: PairEvidence): number {
  const numbersDiffer = evidence.houseNumbers < 0;
  if (evidence.address === "same") return numbersDiffer ? 8 : evidence.houseNumbers > 0 ? 270 : 69;
  const weight = numbersDiffer ? 0.23 : { partly: 3.4, none: 0.76, different: 0.24 }[evidence.address];
  return evidence.sameVillage ? weight * 8 : weight;
}

const NAME_REASON: Readonly<Record<NameRelation, string>> = {
  same: "same name",
  misspelt: "name misspelt",
  inside: "full and short name",
  one_word: "one-word and full name",
  reordered: "same words in another order",
  family_name: "one name inside the other",
};

/** A record that stands by itself: the map does not part two codes it holds together. */
export const isOnRecord = (recorded: PairEvidence["recorded"]): boolean => recorded === "authority" || recorded === "person";

function addressReason(evidence: PairEvidence): string {
  if (evidence.recorded === "authority") return "one Drug Authority location code";
  if (evidence.recorded === "person") return "recorded by a person";
  if (evidence.address === "same") return evidence.houseNumbers < 0 ? "same street, another house number" : "same address";
  if (evidence.sameVillage) return "same village or street";
  if (evidence.address === "partly") return "address partly agrees";
  if (evidence.address === "none") return "no address to compare";
  return evidence.houseNumbers < 0 ? "house numbers differ" : "addresses differ";
}

/** What Phoenix makes of a pair: how likely it is one pharmacy, whether that is certain, and why in words. */
export function judgePair(evidence: PairEvidence): PairJudgement {
  const band = CHANCE_BANDS.findIndex((most) => evidence.bricksElsewhere <= most);
  const chance = CHANCE[evidence.relation][band < 0 ? CHANCE_BANDS.length : band];
  const person = isOnRecord(evidence.recorded);
  const farApart = evidence.metresApart !== null && evidence.metresApart > ONE_PLACE_METRES;

  let odds = ((1 - chance) / chance) * addressWeight(evidence) * (evidence.onlyOneOfTheName ? 2.5 : 0.5);
  if (evidence.namesAnotherPlace) odds *= 0.17;
  if (evidence.recorded) odds *= person ? 200 : 12;
  if (farApart) odds *= 0.02;
  else if (evidence.metresApart !== null && evidence.bothSeen) odds *= 5;
  const likelihood = odds / (1 + odds);

  const oneAddress = evidence.address === "same" && evidence.houseNumbers >= 0;
  const somethingAgrees = oneAddress || evidence.sameVillage || evidence.address === "partly" || (evidence.houseNumbers > 0 && !evidence.oneWord);
  // Two sheets describe one street in two ways ("خلف المستشفى", "ش الجمهورية"). A pharmacist's full name says more than the
  // wording does; the odds let it through only when no other brick holds it and neither distributor has a second one.
  const byFullName = evidence.relation === "same" && evidence.fullName;
  // 🔴 What the odds may never decide alone. A person's own record passes all of it but the map.
  const heldBack =
    evidence.houseNumbers < 0 ||
    (evidence.address === "different" && !somethingAgrees && !byFullName) ||
    ((evidence.relation === "inside" || evidence.relation === "misspelt" || evidence.oneWord) && !somethingAgrees) ||
    ((evidence.relation === "one_word" || evidence.relation === "reordered") && !oneAddress) ||
    evidence.articleDiffers;
  const certain = likelihood >= CERTAIN_FROM && !farApart && evidence.relation !== "family_name" && (person || !heldBack);
  return { likelihood, certain, reason: `${NAME_REASON[evidence.relation]}, ${addressReason(evidence)}` };
}
