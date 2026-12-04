// Recruitment / ATS — the extracted-field shape and the pure logic around it.
//
// Split out of cv-extraction.ts for the same reason cv-field-schemas.ts is: that module pulls in
// pdf-parse, mammoth, the OpenAI client and the Supabase admin client, so a "use client" component
// can only ever import TYPES from it. The candidate profile needs to render and seed a stored
// proposal in the browser, which needs real functions — so the isomorphic half lives here (no DB,
// AI, or Node imports) and cv-extraction.ts re-exports the types it used to own.

import type { CvFieldDefinition, CvPositionSchema } from "@/lib/recruitment/cv-field-schemas";
import type { Candidate } from "@/lib/recruitment/types";

export type ExtractedFieldConfidence = "high" | "low";
export type ExtractedField<T> = { value: T; confidence: ExtractedFieldConfidence };

// One extracted value. A scalar field yields text (a YYYY-MM-DD date included), a boolean
// judgment, or a number; a repeating block (workHistory, educationHistory, certifications,
// skills, languages) yields an array of entry objects shaped by that field's `itemFields`.
// readSchemaField in cv-extraction.ts is the only code that needs to know which is which per key.
export type ExtractedCvValue = string | boolean | number | Array<Record<string, unknown>> | null;

// Generic (keyed by whatever the schema declares) rather than a fixed key list — the universal
// schema is edited as data, so nothing here changes when a field is added.
export type ExtractedCandidateFields = Record<string, ExtractedField<ExtractedCvValue>>;

// THE definition of "this field did not answer" — deliberately the only one, and it lives in this
// leaf module so the merge policy, the read score, and the ops scripts all share it rather than
// each carrying its own opinion. There were two; there must never be a third.
//
// null/undefined, a blank or whitespace-only string, and an EMPTY REPEATING BLOCK all mean the same
// thing: nothing usable was read. The empty array is the one that costs real money. readArrayField
// returns { confidence: "high", value: [] } for a CV that genuinely lists no certifications, which
// is an honest thing to STORE but is not a field with a value — and a counter that treats it as one
// turns a total failure into a success on screen. That is exactly what happened on 2026-08-21: 23
// WhatsApp photo CVs came back with every scalar null and five empty arrays (skills, languages,
// workHistory, educationHistory, certifications), the re-read script printed "READ 5 fields
// (5 high)" for each and summarised "Read: 23, Failed: 0", and the 23 rows were then deleted from
// production because they held nothing.
//
// A boolean `false` and the number 0 ARE answers ("no medical rep experience", "0 years of it") and
// stay non-empty.
export function isEmptyExtractedField(field: ExtractedField<ExtractedCvValue> | null | undefined): boolean {
  if (!field) return true;
  const { value } = field;
  if (value === null || value === undefined) return true;
  if (typeof value === "string") return value.trim().length === 0;
  if (Array.isArray(value)) return value.length === 0;
  return false;
}

// Postgres cannot store a NUL byte (U+0000) in `text` or `jsonb`. An INSERT carrying one fails with
// 22P05 — "unsupported Unicode escape sequence", detail "\u0000 cannot be converted to text" — and a
// PDF text layer can absolutely contain one, so this is a property of the applicant's FILE, not of
// anything we generate. Nothing upstream removes it: there was no sanitizer anywhere in the
// extraction path before 2026-09-04.
//
// The cost of not doing this is silent rather than loud, which is why it went unnoticed. The throw
// happens in persistCvExtraction, BEFORE the candidate write, so the read is lost whole: the
// candidate keeps ZERO extraction rows, therefore stays in the "never read by a model" target set
// forever, and every future re-run fails in exactly the same place. And a Postgres error object
// carries no `name` and no `stack`, so the bulk re-read script renders it as
// `FAILED unexpected: [object Object]` — the one shape that tells a reader nothing at all. Recover
// the real cause with JSON.stringify(err, Object.getOwnPropertyNames(err)), never String(err).
//
// Live case, production 2026-09-04: Abd Ulrahim Ahmed Abass (66cdbb28-9003-4e17-858b-953667167ca1),
// a 181 KB PDF that downloads perfectly and reads fine right up to the insert. He was the only
// failure in a run of 82.
//
// STRIP, never reject. A NUL is never meaningful text in a CV, so dropping one invisible byte is
// plainly better than dropping the whole candidate — the same fail-open instinct as `is_cv`.
//
// 🔴 THE SCRUB USED TO SIT ON THE TWO WRITES THAT HAD FAILED, AND INTAKE'S AUTO-APPLY WAS A THIRD.
// The 2026-09-04 fix cleaned the extraction row's INSERT and the re-read path, but inbound intake
// handed the raw read straight to selectAutoApplyFields and updateCandidate. Production, 21 Nov
// 17:04 and 3 Dec 22:58 Cairo: two candidates' auto-apply raised the same 22P05 and every
// high-confidence field — governorate, university and the rest — was lost, the identity-stripped
// retry included, because the NUL sat in an ordinary field. Since 2026-12-04 the scrub runs ONCE, on
// finishCvRead in cv-extraction.ts — the exported exit every CV read leaves through — so identity,
// the row and the gap-fill all receive the same clean text. Never add a scrub at a single write
// instead: the next new writer would be the next hole.
//
// A LONE UTF-16 SURROGATE is refused the same way: jsonb rejects an unpaired \uD800-\uDFFF outright
// and PostgREST will not hand a text column one either, and a damaged PDF text layer or a model
// reading one emits it. Dropped, not replaced with U+FFFD — a replacement character would read as
// something the CV said. A correctly PAIRED surrogate (an emoji, a rare script) is real text and is
// kept. The lone LOW surrogate is found with a lookbehind, not phoenix-crm jsonbSafe's
// `(^|[^\uD800-\uDBFF])` capture: that capture consumes the character before the match, so of two
// lone low surrogates in a row it removes the first and leaves the second.
const UNSTORABLE_NUL = /\u0000/g;
const UNSTORABLE_LONE_HIGH_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])/g;
const UNSTORABLE_LONE_LOW_SURROGATE = /(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

/** One string with every character Postgres refuses in `text` or `jsonb` taken out. */
export function withoutUnstorableText(text: string): string {
  return text
    .replace(UNSTORABLE_NUL, "")
    .replace(UNSTORABLE_LONE_HIGH_SURROGATE, "")
    .replace(UNSTORABLE_LONE_LOW_SURROGATE, "");
}

// Recurses because the value is not always a scalar: the universal schema stores repeating blocks
// (workHistory, educationHistory, certifications, skills, languages) as arrays of objects, and a NUL
// inside one of those entries fails the insert exactly as a top-level one does. jsonb KEYS are
// scrubbed too — a key is text and is subject to the same rule.
function scrubUnstorableText(value: unknown): unknown {
  if (typeof value === "string") return withoutUnstorableText(value);
  if (Array.isArray(value)) return value.map(scrubUnstorableText);
  if (value && typeof value === "object") {
    const cleaned: Record<string, unknown> = {};
    for (const [key, inner] of Object.entries(value as Record<string, unknown>)) {
      cleaned[withoutUnstorableText(key)] = scrubUnstorableText(inner);
    }
    return cleaned;
  }
  return value;
}

/**
 * Every extracted value with NUL bytes and lone surrogates removed, so neither the extraction row
 * nor the candidate write can raise 22P05. Confidence, booleans, numbers, null and empty blocks pass
 * through untouched.
 */
export function withoutUnstorableCharacters(fields: ExtractedCandidateFields): ExtractedCandidateFields {
  const cleaned: ExtractedCandidateFields = {};
  for (const [key, field] of Object.entries(fields)) {
    cleaned[withoutUnstorableText(key)] = { ...field, value: scrubUnstorableText(field.value) as ExtractedCvValue };
  }
  return cleaned;
}

// One stored row of ats_candidate_cv_extractions, read back for review.
export type StoredCvExtraction = {
  extractionId: string;
  positionKey: string;
  model: string | null;
  fields: ExtractedCandidateFields;
  createdAt: string | null;
  // applied_fields is written only when a reviewer saves (recordAppliedExtractionFields), so this
  // is exactly "has a human already accepted or corrected this proposal".
  reviewed: boolean;
  // Did the read judge this document to be a CV at all? NULL means NOBODY JUDGED IT, which happens
  // for two different reasons and is not a backfillable gap in either:
  //   1. every row written before 2026-08-21, when the column did not exist; and
  //   2. every rules-only or OCR read, ongoing — those never reach a model, so there is no
  //      judgement to record. See isRuleOnlyExtractionModel in cv-extraction.ts.
  // Gate on `isCv === false`, never on `!isCv`: treating the unknown as a no would discard real
  // applicants, which is the one failure this must never cause. That is not a theoretical risk —
  // rules-only reads were ~60% of one production re-read.
  isCv: boolean | null;
};

// extracted_fields is jsonb, so a row written by an older shape (or edited by hand) may hold
// anything — keep only entries shaped like the {value, confidence} pair the review board renders,
// and collapse blank strings to null so they don't read as findings.
//
// Arrays and numbers must survive this pass. Until 2026-08-14 anything that was not a string or a
// boolean was flattened to null here, which was harmless while the schema held only those two
// types — but the universal schema stores repeating blocks (workHistory and friends) as arrays and
// graduationYear as a number, and a value dropped on read-back is indistinguishable from a value
// the AI never found.
export function normalizeStoredExtractionFields(raw: unknown): ExtractedCandidateFields {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const fields: ExtractedCandidateFields = {};
  for (const [key, entry] of Object.entries(raw as Record<string, unknown>)) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const record = entry as Record<string, unknown>;
    if (!("value" in record)) continue;
    fields[key] = {
      confidence: record.confidence === "high" ? "high" : "low",
      value: normalizeStoredValue(record.value),
    };
  }
  return fields;
}

function normalizeStoredValue(value: unknown): ExtractedCvValue {
  if (typeof value === "string") return value.trim().length > 0 ? value.trim() : null;
  if (typeof value === "boolean") return value;
  // NaN/Infinity round-trip through jsonb as null anyway; reject them so they never reach a column.
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  // A repeating block. Non-object entries are dropped rather than coerced — a block entry is a
  // record of sub-fields, and a bare string in that position means the row is malformed, not that
  // it holds one unnamed value.
  if (Array.isArray(value)) {
    const entries = value.filter(
      (entry): entry is Record<string, unknown> => Boolean(entry) && typeof entry === "object" && !Array.isArray(entry),
    );
    return entries.length > 0 ? entries : null;
  }
  return null;
}

// How many fields the AI actually found, for the "N fields already read from this CV" prompt. A
// boolean `false` IS a finding ("no medical rep experience"), so only null/blank is uncounted —
// and an empty repeating block counts as blank, matching isRealFinding below. No schema is
// available here, so this cannot check declared types; countUnappliedCvFields is the one that
// drives anything a human is asked to act on.
export function countProposedCvFields(fields: ExtractedCandidateFields): number {
  return Object.values(fields).filter((field) => {
    if (!field || field.value === null || field.value === "") return false;
    if (Array.isArray(field.value)) return field.value.length > 0;
    return true;
  }).length;
}

// How many of the AI's findings are still MISSING from the candidate — the number a reviewer
// actually has to act on.
//
// This, not countProposedCvFields, is what a human-facing prompt must report. Inbound intake
// auto-applies the high-confidence, column-storage findings (cv-auto-apply.ts) without writing
// applied_fields, deliberately, so the analytics keep measuring only real human corrections. The
// consequence is that "has anyone reviewed this" and "is there anything left to review" are
// different questions: counting raw findings would announce work that intake already did, on every
// inbound candidate, forever.
export function countUnappliedCvFields(
  fields: ExtractedCandidateFields,
  candidate: Candidate,
  schema: CvPositionSchema,
): number {
  return listUnappliedCvFields(fields, candidate, schema).length;
}

/** One finding the reader produced that the candidate record still does not hold. */
export type UnappliedCvField = {
  field: CvFieldDefinition;
  /** The value the reader proposed, in the shape the schema declares. */
  value: ExtractedCvValue;
  /** The reader's own hedge. `low` is why most of these are still here — see below. */
  confidence: ExtractedFieldConfidence;
};

/**
 * WHICH findings are still missing from the candidate, not merely how many.
 *
 * `countUnappliedCvFields` is now this function's length, so the number a prompt reports and the
 * rows a screen offers can never disagree about what counts — that split is the failure this
 * module's own comments keep describing.
 *
 * ── WHY THERE ARE SO MANY, AND WHY THAT IS NOT AN EXTRACTION BUG ────────────────────────────────
 *
 * Measured on production 2026-09-05: 596 of the 597 live candidates HAVE an extraction, and 278 of
 * them still carried no `yearsExperience` on the row — 215 of those had a perfectly good number
 * sitting in the extraction (0.8, 5.6, 12.1, 17.1, 23…). 120 carried an extracted `nationalId`
 * against a null column, on a pool holding only 4 national ids in total.
 *
 * The reader found it. Nothing wrote it down. `cv-auto-apply.ts` applies a finding unattended only
 * at `confidence: "high"` — "the AI's own hedge is respected; low always waits for a human" — and
 * that gate is right and stays. The gap is the other half: for a candidate created by automatic
 * intake there was no screen where that human ever saw the proposal, so `low` waited for a review
 * that never came. This function exists to put those findings in front of the one person who is
 * already reading the CV, so accepting one costs a click rather than a re-extraction.
 *
 * Pure, and it must stay pure: the screening workstation is a client component.
 */
export function listUnappliedCvFields(
  fields: ExtractedCandidateFields,
  candidate: Candidate,
  schema: CvPositionSchema,
): UnappliedCvField[] {
  const unapplied: UnappliedCvField[] = [];
  for (const field of schema.fields) {
    const proposed = fields[field.key];
    if (!proposed || !isRealFinding(proposed.value, field)) continue;
    if (candidateFieldValue(candidate, field) !== null) continue;
    unapplied.push({ confidence: proposed.confidence, field, value: proposed.value });
  }
  return unapplied;
}

// Whether a proposal is something a human could still act on. Two gates, each closing a permanent
// nag — a count that can NEVER reach zero, because nothing downstream is able to clear it.
//
//   • An EMPTY repeating block is not a finding. readArrayField returns {confidence:"high",
//     value: []} for a CV that lists no certifications, which is the honest answer. But
//     selectAutoApplyFields skips empty arrays and selectPendingReviewFields skips arrays
//     entirely, so an empty block counted here would be reported as outstanding forever. Worse,
//     it made the intake NOTIFICATION disagree with the profile: the notification counts the
//     fresh extraction (where the value is []), while the profile banner counts the STORED row,
//     which normalizeStoredValue collapses to null. Up to 5 phantom fields per CV.
//   • A proposal whose runtime type contradicts its DECLARED type is not a finding either.
//     Auto-apply rejects it, so counting it here promises a reviewer work the UI will never offer
//     them. (A fresh extraction cannot produce one — readSchemaField dispatches per declared type —
//     but a legacy or hand-edited jsonb row can.)
function isRealFinding(value: ExtractedCvValue, field: CvFieldDefinition): boolean {
  if (value === null || value === undefined || value === "") return false;
  if (field.type === "array") return Array.isArray(value) && value.length > 0;
  if (Array.isArray(value)) return false;
  if (field.type === "boolean") return typeof value === "boolean";
  if (field.type === "number") return typeof value === "number" && Number.isFinite(value);
  // "date" values are YYYY-MM-DD strings, so they share the string check.
  return typeof value === "string" && value.trim().length > 0;
}

// What the candidate already holds for one schema field, in the same shape an extraction proposes
// it — so "is this already saved" is one comparison for every field type.
//
// The per-type reads matter for the count and the seed alike: a repeating block that read as null
// here would be reported as unapplied on every visit and would never be seeded into the review
// board, so a reviewer's saved work history would be blanked by the next save.
function candidateFieldValue(candidate: Candidate, field: CvFieldDefinition): ExtractedCvValue {
  const raw =
    field.storage === "jsonb"
      ? (candidate.positionSpecificFields ?? {})[field.key]
      : (candidate as unknown as Record<string, unknown>)[field.key];
  if (field.type === "boolean") return typeof raw === "boolean" ? raw : null;
  if (field.type === "number") return typeof raw === "number" && Number.isFinite(raw) ? raw : null;
  if (field.type === "array") return normalizeStoredValue(Array.isArray(raw) ? raw : null);
  return typeof raw === "string" && raw.trim().length > 0 ? raw.trim() : null;
}

// The review board's save writes EVERY schema field, including the ones it shows as empty — so
// handing it a bare extraction would blank whatever the candidate already has that this CV didn't
// mention (a direct WhatsApp applicant's phone comes from the sender, and no CV field would
// restore it). Seeding empty slots from the saved record makes "save" mean "apply the AI's
// findings on top of what we know", never "replace the record with what one PDF happened to say".
export function seedReviewFieldsFromCandidate(
  fields: ExtractedCandidateFields,
  candidate: Candidate,
  schema: CvPositionSchema,
): ExtractedCandidateFields {
  const seeded: ExtractedCandidateFields = { ...fields };
  for (const field of schema.fields) {
    const proposed = seeded[field.key];
    // isRealFinding, not a bare null check: a re-extraction that returns an EMPTY work history
    // would otherwise read as "the AI answered", the stored history would not be seeded, and the
    // save would blank a history a human had corrected. Same reason the queue's
    // buildReviewBoardFields prefers the stored block.
    if (proposed && isRealFinding(proposed.value, field)) continue;
    const current = candidateFieldValue(candidate, field);
    if (current === null) continue;
    // "high" = no low-confidence badge. This value is not an AI guess at all — it is what is
    // already saved on the candidate, shown so the reviewer can see (and keep) it.
    seeded[field.key] = { confidence: "high", value: current };
  }
  return seeded;
}
