/**
 * Private calendar — the doctors a review request NAMES, found on the person's own Phoenix CRM list.
 *
 * Owner, 5 Dec 2026: "Whenever anyone submit doctors in calendar disputes, and they can be, you find them
 * in their list, add them, count them as visits, instead of me then taking them manual doing." Yara Youssef
 * explained 1–3 Dec with the doctors she saw, one per line, and the owner was entering them by hand.
 *
 * This file is PURE: it reads the request's words and a list, and says which customer each line names.
 * Entering the visits is `named-visit-entry.ts`'s, through the Super Admin's own missed-record doors.
 *
 * 🔴 ONLY A NAME THAT CAN BE FOUND ON THE PERSON'S OWN LIST, AND ONLY WHEN IT FINDS EXACTLY ONE. A line is
 * read as a name when it is short (at most {@link NAMED_VISIT_MAX_WORDS} words): a sentence is never
 * mined for names. A line matches a customer when the two names agree on the FIRST and the LAST word and
 * the shorter is the longer with words left out ("محمود فرعون" is "محمود السيد فرعون"), with at least two
 * words on each side — or when the two are the same name word for word. A one-word name matches only a
 * pharmacy line against a pharmacy of the same one-word name. Two candidates is nobody: a namesake is
 * real, and a wrong doctor credited is worse than one left for the owner.
 *
 * Spelling is folded as the database folds a customer's name (`customerNameKey`: hamza forms, ى/ي, ة/ه,
 * marks, honorifics such as د and Dr), and a space is a spelling too: "عبد الله" is "عبدالله", "ابو النجا"
 * is "ابوالنجا" (owner walk, 26 Nov 2026, on the same rule in `foldedWordsMatch`).
 *
 * A trailing speciality ("ent", "chest", "بيديا") is a hint, never a name word: a customer whose own
 * speciality is a different one is not the doctor meant ("احمد الجواد chest" is not a Pediatrics doctor).
 * A line led by "ص", "صيدلية" or "pharmacy" names pharmacies, and only a pharmacy can answer it.
 */

import { createHash } from "node:crypto";

import { explainDayLabel, type ExplainReasonCode } from "@/lib/dispute-center/explain-reasons.ts";
import { customerNameKey } from "@/lib/phoenix-crm/name-fold.ts";

/**
 * The reasons whose words can name visits. Training and Meeting name the trainer or the colleague in the
 * room ("Dr. Hossam and Dr. Salma can also confirm the Learning Journey training"), never a visit.
 */
export const NAMED_VISIT_REASONS: ReadonlySet<ExplainReasonCode> = new Set<ExplainReasonCode>(["other", "double_visit"]);

/** A longer line is a sentence, and a sentence is never mined for names. */
export const NAMED_VISIT_MAX_WORDS = 6;

/** One customer the person could have visited, from his own list. */
export type NamedVisitCustomer = {
  /** The id the visit is entered against (a rep customer's id, or `m:<id>` for a manager's own list). */
  key: string;
  name: string;
  speciality: string | null;
  isPharmacy: boolean;
  /**
   * Which list, in the order it is searched: 0 is the person's own (the rep's list, a manager's own list),
   * 1 the territories a manager reaches. A line found on list 0 is never looked for on list 1.
   */
  tier?: number;
};

type SpecialityFamily = "ped" | "ent" | "chest" | "gp" | "im";

/** One line of the request, read as a name. */
export type NamedVisitPhrase = {
  /** The words as typed, trimmed — what the record shows. */
  text: string;
  /** The name's folded words, the honorifics, the list label and the speciality taken off. */
  words: string[];
  /** Led by a pharmacy word, or on a line that is. */
  pharmacy: boolean;
  speciality: SpecialityFamily | null;
};

export type NamedVisitMatch<C extends NamedVisitCustomer> = {
  /** Each customer found, once, with the line that named him. */
  matched: Array<{ phrase: string; customer: C }>;
  /** A line that fits more than one customer: left out, with the names it could have been. */
  ambiguous: Array<{ phrase: string; names: string[] }>;
  /** A short line that is nobody on the list. */
  notOnList: string[];
};

/** Folded, so "Pediatrics", "Pedia" and "بيديا" all read as one. */
const SPECIALITY_WORDS: ReadonlyMap<string, SpecialityFamily> = new Map<string, SpecialityFamily>([
  ["ped", "ped"],
  ["peds", "ped"],
  ["pedia", "ped"],
  ["pediatric", "ped"],
  ["pediatrics", "ped"],
  ["paediatric", "ped"],
  ["paediatrics", "ped"],
  ["بيديا", "ped"],
  ["اطفال", "ped"],
  ["ent", "ent"],
  ["انف", "ent"],
  ["chest", "chest"],
  ["صدر", "chest"],
  ["صدريه", "chest"],
  ["gp", "gp"],
  ["im", "im"],
  ["internal", "im"],
  ["باطنه", "im"],
]);

/** What a customer's own speciality says, per family. A customer with none on file is never refused for it. */
const SPECIALITY_ON_FILE: Record<SpecialityFamily, RegExp> = {
  ped: /pa?ediatric|pedia|اطفال/i,
  ent: /\bent\b|otolaryng|otorhin|\bear\b|انف/i,
  chest: /chest|pulmon|respir|thora|صدر/i,
  gp: /general|family|\bgp\b/i,
  im: /internal|باطن/i,
};

const PHARMACY_WORDS: ReadonlySet<string> = new Set(["ص", "صيدليه", "صيدليات", "pharmacy", "pharmacies", "ph"]);

/** A line's own label, never part of a name: "Am: مستشفى الصدر". */
const LABEL_WORDS: ReadonlySet<string> = new Set(["am", "pm"]);

/** Written with or without the space, one name: عبد الله / عبدالله, ابو النجا / ابوالنجا. */
const JOINED_WITH_NEXT: ReadonlySet<string> = new Set(["عبد", "ابو"]);

const ARABIC_LETTER = /[ء-ي]/;
const LATIN_WORD = /^[a-z]+$/;

function joinedWords(words: readonly string[]): string[] {
  const out: string[] = [];
  for (let index = 0; index < words.length; index += 1) {
    const word = words[index]!;
    const next = words[index + 1];
    if (JOINED_WITH_NEXT.has(word) && next !== undefined) {
      out.push(word + next);
      index += 1;
    } else {
      out.push(word);
    }
  }
  return out;
}

/** A name's words as the database keys it, with a space read as a spelling. */
function foldedWords(text: string): string[] {
  // "اكرم خميسPed": a speciality typed onto the name with no space is still two words.
  const key = customerNameKey(text)
    .replace(/([ء-ي])([a-z])/g, "$1 $2")
    .replace(/([a-z])([ء-ي])/g, "$1 $2");
  return key ? joinedWords(key.split(/\s+/).filter(Boolean)) : [];
}

/**
 * The request's lines, each read as a name — one per line, or several on a line split by commas
 * ("ص شكري، ايمان عبدالفتاح، رأفت"). A line longer than a name is left out entirely.
 */
export function namedVisitPhrases(detailText: string): NamedVisitPhrase[] {
  const out: NamedVisitPhrase[] = [];
  for (const line of String(detailText ?? "").split(/\r?\n/)) {
    const items = line.split(/[,،;؛]/).map((item) => item.trim()).filter(Boolean);
    let linePharmacy = false;
    items.forEach((item, position) => {
      let words = foldedWords(item);
      while (words.length > 0 && LABEL_WORDS.has(words[0]!)) words = words.slice(1);
      let pharmacy = linePharmacy;
      if (words.length > 0 && PHARMACY_WORDS.has(words[0]!)) {
        pharmacy = true;
        words = words.slice(1);
        if (position === 0) linePharmacy = true;
      }
      const families = new Set<SpecialityFamily>();
      while (words.length > 0 && SPECIALITY_WORDS.has(words[words.length - 1]!)) {
        families.add(SPECIALITY_WORDS.get(words[words.length - 1]!)!);
        words = words.slice(0, -1);
      }
      // A name is written in one script. On an Arabic line a Latin word is a note ("Pes", "ba7ry"), never a name.
      if (words.some((word) => ARABIC_LETTER.test(word))) words = words.filter((word) => !LATIN_WORD.test(word));
      if (words.length === 0 || words.length > NAMED_VISIT_MAX_WORDS) return;
      out.push({ text: item, words, pharmacy, speciality: families.size === 1 ? [...families][0]! : null });
    });
  }
  return out;
}

type FoldedCustomer<C> = { customer: C; words: string[]; pharmacy: boolean; tier: number };

function foldCustomer<C extends NamedVisitCustomer>(customer: C): FoldedCustomer<C> {
  let words = foldedWords(customer.name);
  let pharmacy = customer.isPharmacy;
  if (words.length > 1 && PHARMACY_WORDS.has(words[0]!)) {
    pharmacy = true;
    words = words.slice(1);
  }
  return { customer, words, pharmacy, tier: customer.tier ?? 0 };
}

/** Exact, partial (first and last word the same, the shorter inside the longer, in order), or no. */
function nameFit(phrase: readonly string[], customer: readonly string[], oneWordAllowed: boolean): "exact" | "partial" | null {
  if (phrase.length === 0 || customer.length === 0) return null;
  if (phrase.length === customer.length && phrase.every((word, index) => word === customer[index])) {
    return phrase.length >= 2 || oneWordAllowed ? "exact" : null;
  }
  const [shorter, longer] = phrase.length <= customer.length ? [phrase, customer] : [customer, phrase];
  if (shorter.length < 2) return null;
  if (shorter[0] !== longer[0] || shorter[shorter.length - 1] !== longer[longer.length - 1]) return null;
  let found = 0;
  for (const word of longer) if (word === shorter[found]) found += 1;
  return found === shorter.length ? "partial" : null;
}

function specialityAgrees(phrase: NamedVisitPhrase, speciality: string | null): boolean {
  if (!phrase.speciality || !speciality || !speciality.trim()) return true;
  return SPECIALITY_ON_FILE[phrase.speciality].test(speciality);
}

/** Which customer each line of the request names, by the rule at the top of this file. */
export function matchNamedVisits<C extends NamedVisitCustomer>(detailText: string, customers: readonly C[]): NamedVisitMatch<C> {
  const seen = new Set<string>();
  const folded: Array<FoldedCustomer<C>> = [];
  for (const customer of customers) {
    if (seen.has(customer.key)) continue;
    seen.add(customer.key);
    folded.push(foldCustomer(customer));
  }

  const result: NamedVisitMatch<C> = { matched: [], ambiguous: [], notOnList: [] };
  const taken = new Set<string>();
  for (const phrase of namedVisitPhrases(detailText)) {
    const fits: Array<{ entry: FoldedCustomer<C>; fit: "exact" | "partial" }> = [];
    for (const entry of folded) {
      if (phrase.pharmacy && !entry.pharmacy) continue;
      const fit = nameFit(phrase.words, entry.words, phrase.pharmacy && entry.pharmacy);
      if (!fit || !specialityAgrees(phrase, entry.customer.speciality)) continue;
      fits.push({ entry, fit });
    }
    if (fits.length === 0) {
      result.notOnList.push(phrase.text);
      continue;
    }
    const nearest = Math.min(...fits.map((candidate) => candidate.entry.tier));
    const onList = fits.filter((candidate) => candidate.entry.tier === nearest);
    const exact = onList.filter((candidate) => candidate.fit === "exact");
    const chosen = exact.length === 1 ? exact[0]! : onList.length === 1 ? onList[0]! : null;
    if (!chosen) {
      result.ambiguous.push({ phrase: phrase.text, names: onList.map((candidate) => candidate.entry.customer.name) });
      continue;
    }
    // Named twice is one visit: a customer is visited once a day.
    if (taken.has(chosen.entry.customer.key)) continue;
    taken.add(chosen.entry.customer.key);
    result.matched.push({ phrase: phrase.text, customer: chosen.entry.customer });
  }
  return result;
}

/**
 * The visit id for one request and one customer — the same on every run, in the uuid shape the missed-record
 * doors accept. A second accept, a re-run of the backfill or a retry is answered "already entered" and writes
 * nothing, and a rejection after a reopen finds exactly the visits this request put there.
 */
export function namedVisitId(disputeId: string, customerKey: string): string {
  const hex = createHash("sha256").update(`private-calendar:named-visit:${disputeId.toLowerCase()}:${customerKey.toLowerCase()}`).digest("hex");
  const variant = ((parseInt(hex[16]!, 16) & 0x3) | 0x8).toString(16);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

/** The comment the visit carries, so whoever opens it sees where it came from. */
export function namedVisitComment(disputeDate: string): string {
  return `Entered from the calendar review request for ${explainDayLabel(disputeDate)}.`;
}

/** Why a request names no visit to enter, in words for the record; null when its words are read. */
export type NamedVisitSkip =
  | "not_accepted"
  | "names_an_item"
  | "no_explanation"
  | "reason_names_no_visit"
  | "several_days";

export const NAMED_VISIT_SKIP_TEXT: Readonly<Record<NamedVisitSkip, string>> = {
  not_accepted: "The request is not accepted.",
  names_an_item: "The request is about one entry of the calendar, not an empty day.",
  no_explanation: "The request was filed before the reason list, so it names no visits.",
  reason_names_no_visit: "Training and Meeting name who was in the room, never a visit.",
  several_days: "The explanation covers several days, so which day each visit was on cannot be told.",
};

/**
 * Whether a request's words are read for visits at all: an ACCEPTED request about a whole empty day (no item),
 * explained from the reason list with a reason that can name visits, for ONE day. Pure, so the accept button
 * and the backfill job ask the same question.
 */
export function namedVisitRequestSkip(input: {
  status: string;
  itemSource: string | null;
  explanation: { reasonCode: ExplainReasonCode; dates: readonly string[] } | null | undefined;
}): NamedVisitSkip | null {
  if (input.status !== "accepted") return "not_accepted";
  if (input.itemSource) return "names_an_item";
  if (!input.explanation) return "no_explanation";
  if (!NAMED_VISIT_REASONS.has(input.explanation.reasonCode)) return "reason_names_no_visit";
  if (new Set(input.explanation.dates).size !== 1) return "several_days";
  return null;
}
