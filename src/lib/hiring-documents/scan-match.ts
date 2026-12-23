// ─────────────────────────────────────────────────────────────────────────────────────────────
// The office scanner's inbox, the pure half: whose paper is this, which paper is it, and is Phoenix sure
// enough to file it without asking (owner, 23 Dec 2026: "Office scanner" — scan a signed paper and it files
// itself under the right employee).
//
// THE BAR FOR FILING ALONE IS TWO CERTAINTIES, AND EVERYTHING ELSE IS A QUESTION.
//   • The person: the national ID on the paper is exactly one employee's, or the full Arabic name is exactly one
//     employee's. An ID and a name that point at different people, a name two employees share, a name that fits
//     only in part, and the person who SIGNS for the company are all questions.
//   • The paper: the reader named one slot of the live checklist and said it was certain, the file holds one
//     paper, and a paper that has to be signed carries a signature.
// A question keeps the best guess, so the answer is one press. A paper filed under the wrong person is the one
// mistake nobody would notice, which is why "probably" is never enough here.
//
// Pure and client-safe: the screen imports the reasons from here.
// ─────────────────────────────────────────────────────────────────────────────────────────────

import { PAPER_SIGNERS } from "@/lib/hiring-pack/paper-signer";
import { foldArabic } from "@/lib/text/arabic-fold";

/** What the reader saw on one scanned file, already cleaned. */
export type ScanRead = {
  /** The checklist slot, or null when no slot fits. */
  documentId: string | null;
  documentCertain: boolean;
  /** Null when the paper prints none, or prints one no Egyptian ID could be. */
  nationalId: string | null;
  nameAr: string | null;
  nameEn: string | null;
  severalPapers: boolean;
  signed: boolean;
};

export type ScanRosterPerson = {
  /** Works here now. Someone who left can still owe a signed exit paper. */
  current: boolean;
  fullName: string;
  hrId: string;
  /** Every Arabic spelling on record: the employee record's, and the one read off the ID card. */
  namesAr: string[];
  nationalId: string | null;
};

export type ScanSlot = {
  id: string;
  /** A paper the company prints and the person signs, joining or leaving. */
  needsSignature: boolean;
};

export const SCAN_CHECK_REASONS = {
  company_signer: "This person signs papers for the company. Check whose paper it is.",
  id_differs: "The ID number on the paper is not the one on this employee’s record.",
  name_differs: "The ID number is this employee’s, but the name on the paper is different.",
  name_in_part: "The name on the paper fits this employee only in part.",
  no_person: "Phoenix found no employee for this paper.",
  not_read: "Phoenix could not read this file. Choose the person and the paper.",
  not_signed: "This paper looks unsigned.",
  paper_unclear: "Phoenix is not sure which paper this is.",
  several_papers: "This file holds more than one paper. Scan each paper as its own file.",
  too_many_pages: "This file is too long to file without a look.",
  two_people: "More than one employee has this name.",
} as const;
export type ScanCheckReason = keyof typeof SCAN_CHECK_REASONS;

export type ScanMatchedBy = "name" | "national_id";

export type ScanDecision =
  | { action: "check"; documentId: string | null; employeeHrId: string | null; reason: ScanCheckReason }
  | { action: "file"; documentId: string; employeeHrId: string; matchedBy: ScanMatchedBy };

/** A paper of more pages than this is never filed without a person's look: the reader sees only its opening pages. */
export const SCAN_MAX_READ_PAGES = 8;

// ── Names ────────────────────────────────────────────────────────────────────────────────────────

/** عبد, أبو and ابن are half a name: عبد الله is one name, whether a paper prints it with a space or without. */
const JOINED_TO_THE_NEXT = new Set(["عبد", "ابو", "ابن", "ام"]);

/** One Arabic name as its parts, every spelling folded: "عبد الرحمن أحمد" → ["عبدالرحمن", "احمد"]. */
export function arabicNameParts(name: string | null | undefined): string[] {
  const words = foldArabic(name ?? "")
    .replace(/[^\p{Script=Arabic}\s]/gu, " ")
    .replace(/[\u0621\u0626\u0624]/g, "")
    .split(/\s+/)
    .filter(Boolean);
  const parts: string[] = [];
  for (let i = 0; i < words.length; i += 1) {
    const word = words[i] ?? "";
    const next = words[i + 1];
    if (JOINED_TO_THE_NEXT.has(word) && next) {
      parts.push(word + next);
      i += 1;
    } else {
      parts.push(word);
    }
  }
  return parts;
}

function latinNameParts(name: string | null | undefined): string[] {
  return (name ?? "")
    .toLowerCase()
    .replace(/^\s*(dr|mr|mrs|ms|eng)\b[./\s]*/i, "")
    .replace(/[^a-z\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
}

/** Every part of `few` is in `many`, in the same order. */
function inOrder(few: readonly string[], many: readonly string[]): boolean {
  let at = 0;
  for (const part of many) {
    if (at < few.length && part === few[at]) at += 1;
  }
  return at === few.length;
}

/**
 * `whole`: the same person's full name, sure enough to file on — the first three names agree in place, the rest
 * agree in order, and four names are compared (three only when the two are the very same).
 * `part`: enough to suggest somebody and never to file. محمد أحمد علي is three names a stranger can also have.
 */
export function compareNames(paper: readonly string[], record: readonly string[]): "none" | "part" | "whole" {
  if (paper.length < 2 || record.length < 2 || paper[0] !== record[0]) return "none";
  const [few, many] = paper.length <= record.length ? [paper, record] : [record, paper];
  if (!inOrder(few, many)) return "none";
  const firstThree = few.length >= 3 && few[1] === many[1] && few[2] === many[2];
  if (firstThree && (few.length >= 4 || few.length === many.length)) return "whole";
  return "part";
}

function bestNameMatch(read: ScanRead, person: ScanRosterPerson): "none" | "part" | "whole" {
  const paper = arabicNameParts(read.nameAr);
  let best: "none" | "part" | "whole" = "none";
  for (const name of person.namesAr) {
    const match = compareNames(paper, arabicNameParts(name));
    if (match === "whole") return "whole";
    if (match === "part") best = "part";
  }
  // An English spelling only ever suggests: Mohamed, Mohammed and Muhammad are one name in three spellings.
  if (best === "none" && compareNames(latinNameParts(read.nameEn), latinNameParts(person.fullName)) !== "none") best = "part";
  return best;
}

// ── The person ───────────────────────────────────────────────────────────────────────────────────

type PersonMatch =
  | { hrId: string; matchedBy: ScanMatchedBy; status: "sure" }
  | { hrId: string | null; reason: ScanCheckReason; status: "ask" };

const COMPANY_SIGNERS = new Set<string>(Object.values(PAPER_SIGNERS).map((signer) => signer.hrId));

/** One person out of several: the one who works here now, when that is one person. */
function onlyCurrent(people: readonly ScanRosterPerson[]): ScanRosterPerson | null {
  const current = people.filter((person) => person.current);
  return current.length === 1 ? (current[0] ?? null) : null;
}

export function matchScanPerson(read: ScanRead, roster: readonly ScanRosterPerson[]): PersonMatch {
  if (read.nationalId) {
    const holders = roster.filter((person) => person.nationalId === read.nationalId);
    const holder = holders.length === 1 ? holders[0] : onlyCurrent(holders);
    if (holder) {
      // The mother's or the father's name on a birth certificate can sit beside the child's ID number, so a
      // first name that disagrees is a question even with the right number.
      const paperFirst = arabicNameParts(read.nameAr)[0];
      const recordFirsts = holder.namesAr.map((name) => arabicNameParts(name)[0]).filter(Boolean);
      if (paperFirst && recordFirsts.length > 0 && !recordFirsts.includes(paperFirst)) {
        return { hrId: holder.hrId, reason: "name_differs", status: "ask" };
      }
      return { hrId: holder.hrId, matchedBy: "national_id", status: "sure" };
    }
    if (holders.length > 1) return { hrId: null, reason: "two_people", status: "ask" };
  }

  const matches = roster.map((person) => ({ match: bestNameMatch(read, person), person }));
  const whole = matches.filter((entry) => entry.match === "whole").map((entry) => entry.person);
  if (whole.length === 1) {
    const person = whole[0]!;
    if (read.nationalId && person.nationalId) return { hrId: person.hrId, reason: "id_differs", status: "ask" };
    return { hrId: person.hrId, matchedBy: "name", status: "sure" };
  }
  if (whole.length > 1) return { hrId: onlyCurrent(whole)?.hrId ?? null, reason: "two_people", status: "ask" };

  const part = matches.filter((entry) => entry.match === "part").map((entry) => entry.person);
  const suggestion = part.length === 1 ? part[0]! : onlyCurrent(part);
  if (suggestion) return { hrId: suggestion.hrId, reason: "name_in_part", status: "ask" };
  return { hrId: null, reason: part.length > 1 ? "two_people" : "no_person", status: "ask" };
}

// ── The decision ─────────────────────────────────────────────────────────────────────────────────

export function decideScan(input: {
  /** A picture is one page. */
  pageCount: number;
  read: ScanRead;
  roster: readonly ScanRosterPerson[];
  slots: readonly ScanSlot[];
}): ScanDecision {
  const { read, roster, slots } = input;
  const slot = slots.find((candidate) => candidate.id === read.documentId) ?? null;
  const person = matchScanPerson(read, roster);
  const ask = (reason: ScanCheckReason): ScanDecision => ({
    action: "check",
    documentId: slot?.id ?? null,
    employeeHrId: person.hrId,
    reason,
  });

  if (read.severalPapers) return ask("several_papers");
  if (person.status === "ask") return ask(person.reason);
  if (!slot || !read.documentCertain) return ask("paper_unclear");
  // The CEO's and the HR Manager's names are printed on the papers they sign for the company, so a paper that
  // reads as THEIRS is the likeliest misread there is. Their own papers take one press.
  if (slot.needsSignature && COMPANY_SIGNERS.has(person.hrId)) return ask("company_signer");
  if (slot.needsSignature && !read.signed) return ask("not_signed");
  if (input.pageCount > SCAN_MAX_READ_PAGES) return ask("too_many_pages");
  return { action: "file", documentId: slot.id, employeeHrId: person.hrId, matchedBy: person.matchedBy };
}

// ── What the screen is told ──────────────────────────────────────────────────────────────────────

/** The answer for one scanned file. The ID number read off the paper never leaves the server. */
export type ScanInboxAnswer =
  | {
      documentId: string;
      documentName: string;
      employeeHrId: string;
      employeeName: string;
      fileId: string;
      matchedBy: ScanMatchedBy;
      outcome: "already_on_file" | "filed";
    }
  | {
      documentId: string | null;
      employeeHrId: string | null;
      nameOnPaper: string | null;
      outcome: "check";
      reason: ScanCheckReason;
    };
