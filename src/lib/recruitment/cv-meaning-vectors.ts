// Recruitment — CV MEANING VECTORS (pgvector): the half of the CV meaning search that reads each CV for meaning.
//
// Free-integrations list, item 30 (15 Dec 2026). cv-meaning-search.ts runs two ways at once and merges them:
// Claude widening the typed words (searched through CV Lookup's own index) and THIS — the CVs whose stored
// meaning vector is nearest to the typed text's. The owner chose "both" on 15 Dec 2026 once production had a
// working OpenAI key: the vectors find a CV that says the same thing in other words, the widened words keep
// the search answering if OpenAI fails.
//
// WHAT LEAVES FOR THE MEANING MODEL. Only a CV's professional content — what they studied, where they
// worked, what they did, what they know. NEVER the name, phone, WhatsApp, e-mail, national ID, address,
// date or place of birth, marital or military status, LinkedIn, gender or salary: CV_MEANING_FIELDS is an
// allow-list, so a field the extractor learns later is left out until someone adds it on purpose.
//
// THE ONE AI DOOR. The vector comes from createOpenAiEmbeddings in src/lib/ai/openai-client.ts, and — when
// OpenAI has no key or does not answer — from createCloudflareEmbeddings (src/lib/ai/cloudflare-embeddings.ts),
// Workers AI's bge-m3 (owner, 15 Dec 2026: "Cloudflare Workers AI embeddings"). 🔴 The two models read into
// DIFFERENT spaces, so every CV is kept in each reader's own table and a search compares the typed words only
// with CVs read by the SAME reader (CV_MEANING_READERS). With neither reader answering this half says
// "unavailable" and the search carries on with Claude's words alone.

import { createHash } from "node:crypto";

import {
  canCreateCloudflareEmbeddings,
  CLOUDFLARE_EMBEDDING_BATCH,
  CLOUDFLARE_EMBEDDING_MODEL,
  createCloudflareEmbeddings,
} from "@/lib/ai/cloudflare-embeddings";
import { canCreateEmbeddings, createOpenAiEmbeddings, OPENAI_EMBEDDING_MODEL } from "@/lib/ai/openai-client";
import type { AiCallComponent } from "@/lib/observability/ai-metrics";
import { assertPermission, type AccessContext } from "@/lib/auth/permissions";
import { logWarning } from "@/lib/observability/log";
import { recruitmentDb } from "@/lib/recruitment/db";
import { fetchAllRows } from "@/lib/supabase/paginated";

/** How many nearest CVs one search reads at most. */
export const CV_MEANING_RESULT_LIMIT = 50;
/** Below this cosine similarity a CV is not shown: it shares the language of CVs, not the meaning asked for. */
export const CV_MEANING_MIN_SIMILARITY = 0.3;
/**
 * The same floor in bge-m3's space, which runs higher than OpenAI's. MEASURED 15 Dec 2026 on all 654 production
 * CVs: five off-topic searches (a cake recipe in English and Arabic, football, a car engine, a rocket) came
 * nearest at 0.442, so the first guess of 0.45 sat on the noise; "driver", which OpenAI finds nowhere, still
 * kept 64 CVs at 0.45 and none at 0.50. At 0.50 every off-topic search and "driver" find nothing while real job
 * searches still fill the page; at 0.55 "quality control chemist" fell to 13 CVs where OpenAI keeps 100.
 */
export const CV_MEANING_MIN_SIMILARITY_BGE_M3 = 0.5;
const EMBED_BATCH = 50;

type EmbedBatch = (input: string[], purpose: string, component?: AiCallComponent) => Promise<{ model: string; vectors: number[][] }>;

/** One reader of text for meaning: who makes the vector, and where its CVs' vectors live. */
export type CvMeaningReader = {
  available: () => boolean;
  batch: number;
  embed: EmbedBatch;
  /** The read that returns the CVs nearest a query vector, in this reader's space. */
  match: "ats_match_cv_embeddings" | "ats_match_cv_embeddings_bge_m3";
  minSimilarity: number;
  model: string;
  name: "cloudflare" | "openai";
  table: "ats_candidate_cv_embeddings" | "ats_candidate_cv_embeddings_bge_m3";
};

/**
 * The readers, in the order a search asks them: OpenAI first, Workers AI when OpenAI cannot answer. Every
 * reader that is switched on keeps its own copy of every CV, so either can answer alone.
 */
export const CV_MEANING_READERS: readonly CvMeaningReader[] = [
  {
    available: () => canCreateEmbeddings(),
    batch: EMBED_BATCH,
    embed: (input, purpose, component) => createOpenAiEmbeddings({ component, input, purpose }),
    match: "ats_match_cv_embeddings",
    minSimilarity: CV_MEANING_MIN_SIMILARITY,
    model: OPENAI_EMBEDDING_MODEL,
    name: "openai",
    table: "ats_candidate_cv_embeddings",
  },
  {
    available: () => canCreateCloudflareEmbeddings(),
    batch: CLOUDFLARE_EMBEDDING_BATCH,
    embed: (input, purpose, component) => createCloudflareEmbeddings({ component, input, purpose }),
    match: "ats_match_cv_embeddings_bge_m3",
    minSimilarity: CV_MEANING_MIN_SIMILARITY_BGE_M3,
    model: CLOUDFLARE_EMBEDDING_MODEL,
    name: "cloudflare",
    table: "ats_candidate_cv_embeddings_bge_m3",
  },
];

/** The professional fields read for meaning, in reading order, with the label the text gives each. */
export const CV_MEANING_FIELDS: ReadonlyArray<readonly [key: string, label: string]> = [
  ["appliedForJobTitle", "Applied for"],
  ["currentJobTitle", "Current job"],
  ["currentEmployer", "Current employer"],
  ["currentRoleResponsibilities", "Responsibilities"],
  ["yearsExperience", "Years of experience"],
  ["hasMedicalRepExperience", "Medical rep experience"],
  ["medicalRepEmployer", "Medical rep employer"],
  ["workHistory", "Work history"],
  ["degree", "Degree"],
  ["faculty", "Faculty"],
  ["university", "University"],
  ["graduationYear", "Graduation year"],
  ["grade", "Grade"],
  ["educationHistory", "Education"],
  ["certifications", "Certifications"],
  ["skills", "Skills"],
  ["languages", "Languages"],
  ["governorate", "Governorate"],
  ["professionalSummary", "Summary"],
];

/** Never read for meaning, whatever the allow-list later says — the test pins the two lists apart. */
export const CV_MEANING_NEVER_FIELDS = [
  "fullName",
  "phone",
  "whatsapp",
  "email",
  "nationalId",
  "address",
  "dateOfBirth",
  "placeOfBirth",
  "maritalStatus",
  "militaryStatus",
  "linkedinUrl",
  "gender",
  "nationality",
  "expectedSalary",
] as const;

const NEVER = new Set<string>(CV_MEANING_NEVER_FIELDS);
const MAX_FIELD_CHARS = 2_000;

function flatten(value: unknown, depth = 0): string {
  if (value === null || value === undefined || depth > 3) return "";
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value)) return value.map((item) => flatten(item, depth + 1)).filter(Boolean).join("; ");
  if (typeof value === "object") {
    return Object.entries(value as Record<string, unknown>)
      .filter(([key]) => !NEVER.has(key))
      .map(([key, item]) => {
        const inner = flatten(item, depth + 1);
        return inner ? `${key}: ${inner}` : "";
      })
      .filter(Boolean)
      .join(", ");
  }
  return "";
}

/**
 * The text a CV is read for meaning from: allow-listed professional fields only. "" = nothing to read.
 *
 * THE JOB APPLIED FOR ALONE IS NOTHING TO READ. Measured on production, 15 Dec 2026: 44 of the first 699
 * vectors came from candidates with no CV reading at all, whose whole text was "Applied for: Medical
 * Representative" (33 people) or another title. Those vectors were identical, said nothing about the person,
 * and filled the top of every rep search. A CV is read only when something besides that title is known.
 */
export function buildCvMeaningText(fields: Record<string, unknown> | null | undefined): string {
  if (!fields || typeof fields !== "object") return "";
  const lines: string[] = [];
  let somethingBesidesTheTitle = false;
  for (const [key, label] of CV_MEANING_FIELDS) {
    if (NEVER.has(key)) continue;
    const value = flatten(fields[key]).slice(0, MAX_FIELD_CHARS);
    if (!value || value === "false") continue;
    lines.push(`${label}: ${value}`);
    if (key !== "appliedForJobTitle") somethingBesidesTheTitle = true;
  }
  return somethingBesidesTheTitle ? lines.join("\n") : "";
}

export function cvMeaningHash(text: string, model: string = OPENAI_EMBEDDING_MODEL): string {
  return createHash("sha256").update(`${model}\n${text}`).digest("hex");
}

/** pgvector's text form, which PostgREST passes straight to a `vector` column or argument. */
export function toVectorLiteral(vector: number[]): string {
  if (!vector.every((value) => Number.isFinite(value))) throw new Error("A meaning vector holds a value that is not a number.");
  return `[${vector.join(",")}]`;
}

/** Why the vector half did not answer — the search carries on without it. */
export class CvMeaningVectorsUnavailable extends Error {
  constructor(message = "The CV meaning vectors are not available right now.") {
    super(message);
    this.name = "CvMeaningVectorsUnavailable";
  }
}

/**
 * The typed words read by the first reader that answers, in the order CV_MEANING_READERS gives, with that
 * reader. Null when none is switched on or none answered. `readers` is a parameter so the test can stand
 * the two in.
 */
export async function readTypedForMeaning(
  typed: string,
  readers: readonly CvMeaningReader[] = CV_MEANING_READERS,
): Promise<{ reader: CvMeaningReader; vector: number[] } | null> {
  for (const reader of readers) {
    if (!reader.available()) continue;
    try {
      const embedded = await reader.embed([typed], "cv_meaning_search_query", "cv_meaning_search");
      const vector = embedded.vectors[0];
      if (vector && vector.length > 0) return { reader, vector };
    } catch {
      // This reader is down (no credit, refused, timed out): the next one is asked. Its failure is already on
      // the AI board through the reader's own recordAiCall.
    }
  }
  return null;
}

/**
 * The CVs nearest in meaning to what was typed, nearest first, at the answering reader's floor or closer.
 * `cv_lookup:read`, asserted here as well as by the caller: this returns candidate identities. Only the typed
 * text is sent to the reader; the CVs' own vectors are already in the database, in that reader's own table.
 */
export async function findCvsNearInMeaning(
  access: AccessContext,
  typed: string,
): Promise<Array<{ candidateId: string; similarity: number }>> {
  await assertPermission(access, "cv_lookup", "read");
  const read = await readTypedForMeaning(typed);
  if (!read) throw new CvMeaningVectorsUnavailable();

  const { data, error } = await recruitmentDb().rpc(read.reader.match, {
    p_limit: CV_MEANING_RESULT_LIMIT,
    p_query: toVectorLiteral(read.vector),
  });
  if (error) throw error; // a database failure is logged by the caller, not dressed up as "unavailable"

  return ((data ?? []) as Array<{ candidate_id?: string | null; similarity?: number | null }>)
    .filter((row) => typeof row.candidate_id === "string" && Number(row.similarity) >= read.reader.minSimilarity)
    .map((row) => ({ candidateId: row.candidate_id as string, similarity: Number(row.similarity) }));
}

type ExtractionRow = { candidate_id?: string | null; created_at?: string | null; extracted_fields?: unknown; id?: string | null; is_cv?: boolean | null };
type CandidateFallbackRow = {
  applied_for_job_title?: string | null;
  current_employer?: string | null;
  current_job_title?: string | null;
  governorate?: string | null;
  id?: string | null;
  professional_summary?: string | null;
  university?: string | null;
};

/** What one reader did in a refresh. `failed` is the error code when it stopped part-way; the rest still ran. */
export type CvMeaningReaderRefresh = { embedded: number; failed?: string; removed: number; unchanged: number };

export type CvMeaningRefreshResult = {
  /** Summed over every reader that ran. */
  embedded: number;
  nothingToRead: number;
  readers: Partial<Record<CvMeaningReader["name"], CvMeaningReaderRefresh>>;
  removed: number;
  scanned: number;
  unchanged: number;
};

type CvMeaningSource = { candidateId: string; text: string };

/**
 * Bring every CV's meaning vector up to date, in EACH reader's space: a CV whose text changed (or that has none
 * in that space) is read again, an unchanged one costs nothing, and one with nothing left to read loses its
 * vector. A reader that fails part-way keeps what it wrote and the other reader still runs; only when every
 * reader failed does the refresh throw. A system job — no viewer, no permission — run in the background after a
 * meaning search (cv-meaning-refresh.ts) and by `scripts/cv-meaning-backfill.ts`. `limit` caps how many CVs
 * each reader reads for meaning in one run.
 */
export async function refreshCvMeaningVectors(options: { limit?: number } = {}): Promise<CvMeaningRefreshResult> {
  const readers = CV_MEANING_READERS.filter((reader) => reader.available());
  if (readers.length === 0) return { embedded: 0, nothingToRead: 0, readers: {}, removed: 0, scanned: 0, unchanged: 0 };
  const supabase = recruitmentDb();
  const limit = Math.max(1, options.limit ?? 500);

  const [extractions, candidates] = await Promise.all([
    fetchAllRows<ExtractionRow>(
      () => supabase.from("ats_candidate_cv_extractions").select("id,candidate_id,created_at,extracted_fields,is_cv"),
      "id",
    ),
    fetchAllRows<CandidateFallbackRow>(
      () =>
        supabase
          .from("ats_candidates")
          .select("id,applied_for_job_title,current_job_title,current_employer,university,governorate,professional_summary"),
      "id",
    ),
  ]);

  // The newest real CV reading per candidate.
  const latest = new Map<string, ExtractionRow>();
  for (const row of extractions) {
    const id = row.candidate_id ?? "";
    if (!id || row.is_cv === false) continue;
    const held = latest.get(id);
    if (!held || String(row.created_at ?? "") > String(held.created_at ?? "")) latest.set(id, row);
  }

  // The text each candidate is read for meaning from — the same text for every reader.
  const sources: CvMeaningSource[] = [];
  const nothing = new Set<string>();
  for (const candidate of candidates) {
    const id = candidate.id ?? "";
    if (!id) continue;
    const extracted = latest.get(id)?.extracted_fields;
    const fields: Record<string, unknown> = {
      appliedForJobTitle: candidate.applied_for_job_title,
      currentEmployer: candidate.current_employer,
      currentJobTitle: candidate.current_job_title,
      governorate: candidate.governorate,
      professionalSummary: candidate.professional_summary,
      university: candidate.university,
      ...(extracted && typeof extracted === "object" && !Array.isArray(extracted) ? (extracted as Record<string, unknown>) : {}),
    };
    const text = buildCvMeaningText(fields);
    if (text) sources.push({ candidateId: id, text });
    else nothing.add(id);
  }

  const result: CvMeaningRefreshResult = { embedded: 0, nothingToRead: nothing.size, readers: {}, removed: 0, scanned: candidates.length, unchanged: 0 };
  let firstFailure: unknown = null;
  for (const reader of readers) {
    const done: CvMeaningReaderRefresh = { embedded: 0, removed: 0, unchanged: 0 };
    try {
      await refreshOneReader(reader, sources, nothing, limit, done);
    } catch (error) {
      done.failed = error && typeof error === "object" && "code" in error ? String((error as { code: unknown }).code) : "failed";
      firstFailure ??= error;
      logWarning("CV meaning vectors could not be refreshed by one reader — the other still ran", {
        error,
        labels: { event: "cv_meaning_reader_refresh_failed", reader: reader.name },
      });
    }
    result.readers[reader.name] = done;
    result.embedded += done.embedded;
    result.removed += done.removed;
    result.unchanged += done.unchanged;
  }
  if (firstFailure && readers.every((reader) => result.readers[reader.name]?.failed)) throw firstFailure;
  return result;
}

/** One reader's pass: read again what changed, drop what has nothing left to read. Counts into `done` as it goes. */
async function refreshOneReader(
  reader: CvMeaningReader,
  sources: readonly CvMeaningSource[],
  nothing: ReadonlySet<string>,
  limit: number,
  done: CvMeaningReaderRefresh,
): Promise<void> {
  const supabase = recruitmentDb();
  const stored = await fetchAllRows<{ candidate_id?: string | null; source_hash?: string | null }>(
    () => supabase.from(reader.table).select("candidate_id,source_hash"),
    "candidate_id",
  );
  const storedHash = new Map(stored.map((row) => [row.candidate_id ?? "", row.source_hash ?? ""]));

  const due: Array<{ candidateId: string; hash: string; text: string }> = [];
  for (const source of sources) {
    const hash = cvMeaningHash(source.text, reader.model);
    if (storedHash.get(source.candidateId) === hash) done.unchanged += 1;
    else due.push({ ...source, hash });
  }
  // A stored vector whose CV now has nothing to read is dropped, so it can never be found by meaning.
  const stale = [...nothing].filter((id) => storedHash.has(id));

  const reading = due.slice(0, limit);
  for (let start = 0; start < reading.length; start += reader.batch) {
    const batch = reading.slice(start, start + reader.batch);
    const { model, vectors } = await reader.embed(
      batch.map((item) => item.text),
      "cv_meaning_index",
    );
    const rows = batch.map((item, index) => ({
      candidate_id: item.candidateId,
      embedded_at: new Date().toISOString(),
      embedding: toVectorLiteral(vectors[index] ?? []),
      model,
      source_hash: item.hash,
    }));
    const { error } = await supabase.from(reader.table).upsert(rows, { onConflict: "candidate_id" });
    if (error) throw error;
    done.embedded += rows.length;
  }

  for (let start = 0; start < stale.length; start += 200) {
    const ids = stale.slice(start, start + 200);
    const { error } = await supabase.from(reader.table).delete().in("candidate_id", ids);
    if (error) throw error;
    done.removed += ids.length;
  }
}
