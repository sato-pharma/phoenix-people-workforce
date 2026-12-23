// ── All the distributor files of a month, dropped together ───────────────────────────────────────
//
// The owner, 2026-12-23: "make me able 2 ways, as today and the one drop upload". Sales Upload keeps
// its two screens exactly as they are, and gains a third that takes every file at once, says whose each
// one is, checks them all and imports them on one confirm.
//
// WHOSE FILE IS IT is decided here, and it takes TWO witnesses. Measured on his own November files
// (15 of them): the columns alone name two wrong with high confidence: Sofico Tender's file reads as
// Sofico, EGD Hospital's as EGD. The name alone is a habit, not a fact. So a file is placed without
// asking only when its columns fit the distributor AND the distributor's earlier files carried the same
// name; anything else waits for his choice. A wrong guess here files a whole month under the wrong
// source, so "ask" is always the safe answer.
//
// Nothing here checks or stores a row. Each distributor's files go through the same analyze and commit
// the other two screens use, so every import rule holds unchanged.
//
// Pure and free of heavy imports: the screen is a client component.

import type { SourceOfSalesUploadBatch } from "@/lib/sales/monthly-distributor-import";
import type { BulkSlotStage } from "@/lib/sales/bulk-import-gating";
import { salesDistributorCode } from "@/lib/sales/normalizer/distributor-templates";
import { EPDA_BULK_CODE, EPDA_PHARMACIES_CODE } from "@/lib/sales/normalizer/epda-codes";
import { foldArabicDigits, normalizeHeaderKey } from "@/lib/sales/normalizer/header-normalize";
import { normalizeCodeKey } from "@/lib/sales/normalizer/resolvers";
import { isOfficeDistributorCode } from "@/lib/sales/office-distributor";

/** The most files one drop takes: a month is about twenty, with room for a distributor's several sheets. */
export const MAX_FILES_TOGETHER = 40;

/**
 * What a dropped file is: a workbook this can read, a leftover the computer keeps in a folder (Excel's own
 * "~$" lock file, a hidden file), which is passed over in silence, or something else, which is named to him.
 */
export function droppedFileKind(fileName: string): "workbook" | "leftover" | "other" {
  const name = fileName.trim();
  if (name.startsWith("~$") || name.startsWith(".") || /^(thumbs\.db|desktop\.ini)$/i.test(name)) return "leftover";
  return /\.xlsx$/i.test(name) ? "workbook" : "other";
}

/**
 * The order the distributors go in: as given, with Office last. The Office file has no areas of its own:
 * its units are spread by the sales already stored for that month (office-allocation.ts), so it has to
 * find every other distributor of the drop there.
 */
export function importOrder<T extends { code: string }>(slots: readonly T[]): T[] {
  return [...slots.filter((s) => !isOfficeDistributorCode(s.code)), ...slots.filter((s) => isOfficeDistributorCode(s.code))];
}

export type TogetherBatch = Pick<
  SourceOfSalesUploadBatch,
  "createdAt" | "distributorCode" | "fileName" | "fileSha256" | "period" | "status" | "templateKey"
>;

export type TogetherDistributor = { code: string; name: string };

// Month words and "copy" say when a file was made or how often it was saved, never whose it is. They are
// compared after foldName, so the Arabic ones are written with a bare alef, ya and ha.
const NOT_A_NAME = new Set([
  "jan", "january", "feb", "february", "mar", "march", "apr", "april", "may", "jun", "june", "jul", "july",
  "aug", "august", "sep", "sept", "september", "oct", "october", "nov", "november", "dec", "december", "month",
  "يناير", "فبراير", "مارس", "ابريل", "مايو", "يونيو", "يونيه", "يوليو", "يوليه", "اغسطس", "سبتمبر", "اكتوبر", "نوفمبر", "ديسمبر", "شهر",
  "copy", "of", "نسخه", "final",
]);

function foldName(value: string): string {
  // The header normalizer already folds what Arabic file names vary on (alef, ya, tatweel, harakat,
  // Arabic digits); a file name also swaps ة and ه.
  return normalizeHeaderKey(foldArabicDigits(value)).replace(/ة/g, "ه");
}

/**
 * What of a file name says whose it is: its letters, without the extension, the numbers, the month and
 * "copy". "office 11.xlsx", "Office 10 (1).xlsx" and "Copy of OFFICE Nov.xlsx" are all "office". Empty
 * when nothing is left ("11-2026.xlsx").
 */
export function fileNameKey(fileName: string): string {
  const base = foldName(fileName).replace(/\.(xlsx|xlsm|xls|csv)$/i, "");
  return base
    .split(/[^\p{L}]+/u)
    .filter((word) => word && !NOT_A_NAME.has(word))
    .join("");
}

/** Which distributors earlier files of each name were filed under. */
export type NameHistory = ReadonlyMap<string, ReadonlySet<string>>;

/** One code as every list here holds it: the real distributor of a second template, in capitals. */
export function togetherCode(code: string): string {
  return normalizeCodeKey(salesDistributorCode(code));
}

/**
 * The names his earlier files carried, read off the validated uploads. A batch read from several sheets
 * keeps their names joined by " + " (combinedFileName), and each is a name of its own here. The Direct
 * Orders module writes batches no person uploaded, so they teach nothing.
 */
export function buildNameHistory(batches: readonly TogetherBatch[]): NameHistory {
  const history = new Map<string, Set<string>>();
  for (const batch of batches) {
    if (batch.status !== "validated" || batch.templateKey === "direct_orders") continue;
    const code = togetherCode(batch.distributorCode);
    if (!code) continue;
    for (const name of String(batch.fileName ?? "").split(" + ")) {
      const key = fileNameKey(name);
      if (!key) continue;
      history.set(key, (history.get(key) ?? new Set<string>()).add(code));
    }
  }
  return history;
}

const TENDER_WORD = /tender|مناقص/;

/** True when a file or distributor name says it is a tender book. */
export function saysTender(name: string): boolean {
  return TENDER_WORD.test(foldName(name));
}

export type TogetherReason =
  | "columns_and_name" // both agree on one distributor
  | "columns_only" // a name never seen, columns that fit one distributor and no other
  | "office_name" // the Office sheet has no columns of its own; its name is how it is known
  | "name_only" // the columns were not read (a file over 4 MB); the check reads them before anything is stored
  | "several_fit" // more than one distributor is possible
  | "disagree" // the columns fit one distributor, the name belonged to another
  | "not_read" // the columns were not read and the name is new
  | "tender" // the name says tender, the distributor found is not a tender book
  | "unknown"; // nothing points at a distributor

export type TogetherPlacement = {
  /** The distributor the file goes under without asking; null when he has to choose. */
  code: string | null;
  reason: TogetherReason;
  /** The likely ones, for the top of his list. */
  likely: string[];
};

/**
 * Whose file it is, or that he has to say.
 *
 * `fits` is every distributor whose required columns the sheet carries — never the detector's one best
 * guess, which is the reading that was wrong on two of his files. null means the columns were not read.
 */
export function placeFile(input: {
  fileName: string;
  fits: readonly string[] | null;
  history: NameHistory;
  distributors: readonly TogetherDistributor[];
  /** The rows of each EPDA book in the sheet, when EPDA's own rule could count them. */
  epda?: EpdaBooks | null;
}): TogetherPlacement {
  const known = new Map(input.distributors.map((d) => [togetherCode(d.code), d.name]));
  const offered = (codes: Iterable<string>) => [...new Set([...codes].map(togetherCode))].filter((code) => known.has(code));
  const byName = offered(input.history.get(fileNameKey(input.fileName)) ?? []);
  let byColumns = input.fits === null ? null : offered(input.fits);
  // EPDA's two books share their columns AND the file name "Sato Sales Report", so neither tells them
  // apart. The rows do: a sheet whose every row is one book's is that book's file.
  const epdaBook = onlyEpdaBook(input.epda);
  if (epdaBook && byColumns) byColumns = byColumns.filter((code) => code === epdaBook || !EPDA_BOOK_CODES.includes(code));

  const settle = (code: string, reason: TogetherReason): TogetherPlacement => {
    // Sofico Tender's sheet wears Sofico's columns, so a name that says tender is never overruled.
    if (saysTender(input.fileName) && !saysTender(known.get(code) ?? "")) {
      const tenders = [...known].filter(([, name]) => saysTender(name)).map(([tender]) => tender);
      return { code: null, reason: "tender", likely: [...new Set([...tenders, code])] };
    }
    return { code, reason, likely: [code] };
  };

  if (byColumns === null) {
    if (byName.length === 1) return settle(byName[0], "name_only");
    return { code: null, reason: byName.length > 1 ? "several_fit" : "not_read", likely: byName };
  }
  const both = byName.filter((code) => byColumns.includes(code));
  if (both.length === 1) return settle(both[0], "columns_and_name");
  if (both.length > 1) return { code: null, reason: "several_fit", likely: both };
  if (byName.length === 0) {
    if (byColumns.length === 1) return settle(byColumns[0], "columns_only");
    return { code: null, reason: byColumns.length > 1 ? "several_fit" : "unknown", likely: byColumns };
  }
  if (byColumns.length === 0) {
    if (byName.length === 1 && isOfficeDistributorCode(byName[0])) return settle(byName[0], "office_name");
    return { code: null, reason: byName.length > 1 ? "several_fit" : "disagree", likely: byName };
  }
  return { code: null, reason: "disagree", likely: [...new Set([...byName, ...byColumns])] };
}

/** Why the file sits where it sits, in his words. `names` are the likely distributors' names. */
export function placementWords(reason: TogetherReason, names: readonly string[]): string {
  const list = names.length > 1 ? `${names.slice(0, -1).join(", ")} or ${names[names.length - 1]}` : (names[0] ?? "");
  switch (reason) {
    case "columns_and_name":
      return "Its columns and its name both match.";
    case "columns_only":
      return "A new file name; its columns fit this distributor and no other.";
    case "office_name":
      return "Known by its name.";
    case "name_only":
      return "Known by its name. Its columns are read in the check.";
    case "several_fit":
      return list ? `It could be ${list}.` : "It could be more than one distributor.";
    case "disagree":
      return list ? `Its name and its columns do not agree: ${list}.` : "Its name and its columns do not agree.";
    case "tender":
      return "Its name says tender. Choose the tender book or the ordinary one.";
    case "not_read":
      return "Its name is new and its columns could not be read here.";
    case "unknown":
      return "Neither its name nor its columns match a distributor.";
  }
}

/** EPDA's one sheet holding both of its books: rows of each, as EPDA's own rule splits them. */
export type EpdaBooks = { bulk: number; pharmacies: number };

const EPDA_BOOK_CODES = [EPDA_BULK_CODE, EPDA_PHARMACIES_CODE].map(togetherCode);

/** The one EPDA book every row of the sheet belongs to; null when it holds both, or none could be counted. */
function onlyEpdaBook(books: EpdaBooks | null | undefined): string | null {
  if (!books || (books.bulk > 0) === (books.pharmacies > 0)) return null;
  return togetherCode(books.bulk > 0 ? EPDA_BULK_CODE : EPDA_PHARMACIES_CODE);
}

/** True when the sheet carries rows of both EPDA books, so no single distributor is right for it. */
export function holdsBothEpdaBooks(books: EpdaBooks | null | undefined): boolean {
  return Boolean(books && books.bulk > 0 && books.pharmacies > 0);
}

/** The Source Normalizer, where that sheet is split (its own rule: the split lives there and nowhere else). */
export const EPDA_ONE_SHEET_HREF = "/sales/normalizer";

/** The upload that already holds these exact bytes for this month, or null. */
export function sameFileUploaded<T extends TogetherBatch>(batches: readonly T[], sha256: string | null, period: string): T | null {
  const digest = String(sha256 ?? "").trim().toLowerCase();
  if (!digest || !period) return null;
  return batches.find((b) => b.status === "validated" && b.period === period && String(b.fileSha256 ?? "").trim().toLowerCase() === digest) ?? null;
}

/** The upload this distributor already has for this month, or null. */
export function monthUpload<T extends TogetherBatch>(batches: readonly T[], code: string, period: string): T | null {
  const wanted = togetherCode(code);
  if (!wanted || !period) return null;
  return batches.find((b) => b.status === "validated" && b.period === period && togetherCode(b.distributorCode) === wanted) ?? null;
}

/** Two files with the same bytes: the later one's index → the earlier one's. */
export function repeatedFiles(digests: readonly (string | null)[]): Map<number, number> {
  const first = new Map<string, number>();
  const repeated = new Map<number, number>();
  digests.forEach((digest, index) => {
    if (!digest) return;
    const seen = first.get(digest);
    if (seen === undefined) first.set(digest, index);
    else repeated.set(index, seen);
  });
  return repeated;
}

/** What one distributor's files are waiting for; null = nothing, they go in on the next confirm. */
export type TogetherWait = "check" | "refused" | "tick" | null;

export type TogetherSlotFacts = {
  stage: BulkSlotStage | undefined;
  /** Products left out in earlier months still wait for his word (MonthlyUpload holds the slot at "working"). */
  needsReview: boolean;
  /** Ticks he has not given yet: an upload it replaces, rows dated in another month. */
  ticksLeft: number;
};

/**
 * What a distributor's files wait for. A failed import is offered again; one that is in waits for
 * nothing. "working" and "idle" otherwise mean the check has not answered yet.
 */
export function slotWait(facts: TogetherSlotFacts): TogetherWait {
  if (facts.stage === "committed") return null;
  if (facts.stage === "rejected") return "refused";
  if (facts.needsReview) return "tick";
  if (facts.stage !== "ready" && facts.stage !== "commit_failed") return "check";
  return facts.ticksLeft > 0 ? "tick" : null;
}

/** True when this distributor's files go in on the next confirm. */
export function slotGoesIn(facts: TogetherSlotFacts): boolean {
  return (facts.stage === "ready" || facts.stage === "commit_failed") && slotWait(facts) === null;
}

/**
 * What the check warns about, in its own titles, for the distributor's row: a list confirmed at once must
 * not say only "Ready" over a month worth a fifth of the last one. Two are left to where they are answered:
 * rows dated in another month have their own tick, and "looks like a different distributor" is the
 * columns-only reading `placeFile` settled, so it is said only when the file was not placed by both.
 */
export function rowWarnings(findings: readonly { code: string; severity: string; title: string }[], placedByBoth: boolean): string[] {
  const answered = new Set(["rows_redated", ...(placedByBoth ? ["detector_disagrees_with_pick"] : [])]);
  return [...new Set(findings.filter((f) => f.severity === "warning" && !answered.has(f.code)).map((f) => f.title))];
}

/**
 * The refused distributors Office waits for. Each has nothing stored for the month, so Office's units
 * would be spread without its sales. Fixing the file or leaving it out lets Office go; a distributor
 * refused because its month is already in holds nobody up.
 */
export function officeWaitsFor<T extends { code: string; stored: boolean; wait: TogetherWait }>(slots: readonly T[]): T[] {
  return slots.filter((s) => s.wait === "refused" && !s.stored && !isOfficeDistributorCode(s.code));
}

/**
 * Runs jobs a few at a time, in the order they came. Each check opens a whole workbook on the server, so
 * twenty at once would be twenty workbooks in its memory. A job already waiting or running is not added
 * twice, and one that fails never holds up the next.
 */
export function createWorkLine(atOnce: number) {
  const waiting: { key: string; run: () => Promise<unknown> }[] = [];
  const running = new Set<string>();
  function next() {
    while (running.size < atOnce) {
      const job = waiting.shift();
      if (!job) return;
      running.add(job.key);
      void Promise.resolve()
        .then(job.run)
        .catch(() => undefined)
        .finally(() => {
          running.delete(job.key);
          next();
        });
    }
  }
  return {
    add(key: string, run: () => Promise<unknown>) {
      if (running.has(key) || waiting.some((job) => job.key === key)) return;
      waiting.push({ key, run });
      // Started after the caller is done, so a job dropped in the same breath never runs.
      queueMicrotask(next);
    },
    /** Takes a job out of the line; one already running finishes. */
    drop(key: string) {
      const index = waiting.findIndex((job) => job.key === key);
      if (index >= 0) waiting.splice(index, 1);
    },
  };
}

/** "2026-11" → "November 2026". */
export function monthWords(period: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(period);
  const names = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  return match && names[Number(match[2]) - 1] ? `${names[Number(match[2]) - 1]} ${match[1]}` : period;
}

/** The month before this one, "YYYY-MM": the month whose files arrive now. */
export function monthBefore(year: number, month: number): string {
  return month === 1 ? `${year - 1}-12` : `${year}-${String(month - 1).padStart(2, "0")}`;
}
