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
// THE ONE AI DOOR. The vector comes from createOpenAiEmbeddings in src/lib/ai/openai-client.ts. OpenAI only
// (Anthropic has no embeddings), so with no OpenAI key or a dead account this half answers "unavailable" and
// the search carries on with Claude's words alone.

import { createHash } from "node:crypto";

import { canCreateEmbeddings, createOpenAiEmbeddings, OPENAI_EMBEDDING_MODEL } from "@/lib/ai/openai-client";
import { assertPermission, type AccessContext } from "@/lib/auth/permissions";
import { recruitmentDb } from "@/lib/recruitment/db";
import { fetchAllRows } from "@/lib/supabase/paginated";

/** How many nearest CVs one search reads at most. */
export const CV_MEANING_RESULT_LIMIT = 50;
/** Below this cosine similarity a CV is not shown: it shares the language of CVs, not the meaning asked for. */
export const CV_MEANING_MIN_SIMILARITY = 0.3;
const EMBED_BATCH = 50;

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

export function cvMeaningHash(text: string): string {
  return createHash("sha256").update(`${OPENAI_EMBEDDING_MODEL}\n${text}`).digest("hex");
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
 * The CVs nearest in meaning to what was typed, nearest first, at CV_MEANING_MIN_SIMILARITY or closer.
 * `cv_lookup:read`, asserted here as well as by the caller: this returns candidate identities. Only the typed
 * text is sent to OpenAI; the CVs' own vectors are already in the database.
 */
export async function findCvsNearInMeaning(
  access: AccessContext,
  typed: string,
): Promise<Array<{ candidateId: string; similarity: number }>> {
  await assertPermission(access, "cv_lookup", "read");
  if (!canCreateEmbeddings()) throw new CvMeaningVectorsUnavailable();

  let vector: number[];
  try {
    const embedded = await createOpenAiEmbeddings({
      component: "cv_meaning_search",
      input: [typed],
      purpose: "cv_meaning_search_query",
    });
    vector = embedded.vectors[0] ?? [];
  } catch {
    throw new CvMeaningVectorsUnavailable();
  }

  const { data, error } = await recruitmentDb().rpc("ats_match_cv_embeddings", {
    p_limit: CV_MEANING_RESULT_LIMIT,
    p_query: toVectorLiteral(vector),
  });
  if (error) throw error; // a database failure is logged by the caller, not dressed up as "unavailable"

  return ((data ?? []) as Array<{ candidate_id?: string | null; similarity?: number | null }>)
    .filter((row) => typeof row.candidate_id === "string" && Number(row.similarity) >= CV_MEANING_MIN_SIMILARITY)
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

export type CvMeaningRefreshResult = { embedded: number; nothingToRead: number; removed: number; scanned: number; unchanged: number };

/**
 * Bring every CV's meaning vector up to date: a CV whose text changed (or that has none) is read again, an
 * unchanged one costs nothing, and one with nothing left to read loses its vector. A system job — no viewer,
 * no permission — run in the background after a meaning search (cv-meaning-refresh.ts) and by
 * `scripts/cv-meaning-backfill.ts`. `limit` caps how many are read for meaning in one run.
 */
export async function refreshCvMeaningVectors(options: { limit?: number } = {}): Promise<CvMeaningRefreshResult> {
  if (!canCreateEmbeddings()) return { embedded: 0, nothingToRead: 0, removed: 0, scanned: 0, unchanged: 0 };
  const supabase = recruitmentDb();
  const limit = Math.max(1, options.limit ?? 500);

  const [extractions, candidates, stored] = await Promise.all([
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
    fetchAllRows<{ candidate_id?: string | null; source_hash?: string | null }>(
      () => supabase.from("ats_candidate_cv_embeddings").select("candidate_id,source_hash"),
      "candidate_id",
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
  const storedHash = new Map(stored.map((row) => [row.candidate_id ?? "", row.source_hash ?? ""]));

  const due: Array<{ candidateId: string; hash: string; text: string }> = [];
  let nothingToRead = 0;
  let unchanged = 0;
  // A stored vector whose CV now has nothing to read is dropped, so it can never be found by meaning.
  const stale: string[] = [];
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
    if (!text) {
      nothingToRead += 1;
      if (storedHash.has(id)) stale.push(id);
      continue;
    }
    const hash = cvMeaningHash(text);
    if (storedHash.get(id) === hash) {
      unchanged += 1;
      continue;
    }
    due.push({ candidateId: id, hash, text });
  }

  let embedded = 0;
  for (let start = 0; start < Math.min(due.length, limit); start += EMBED_BATCH) {
    const batch = due.slice(start, Math.min(start + EMBED_BATCH, limit));
    const { model, vectors } = await createOpenAiEmbeddings({ input: batch.map((item) => item.text), purpose: "cv_meaning_index" });
    const rows = batch.map((item, index) => ({
      candidate_id: item.candidateId,
      embedded_at: new Date().toISOString(),
      embedding: toVectorLiteral(vectors[index] ?? []),
      model,
      source_hash: item.hash,
    }));
    const { error } = await supabase.from("ats_candidate_cv_embeddings").upsert(rows, { onConflict: "candidate_id" });
    if (error) throw error;
    embedded += rows.length;
  }

  let removed = 0;
  for (let start = 0; start < stale.length; start += 200) {
    const ids = stale.slice(start, start + 200);
    const { error } = await supabase.from("ats_candidate_cv_embeddings").delete().in("candidate_id", ids);
    if (error) throw error;
    removed += ids.length;
  }

  return { embedded, nothingToRead, removed, scanned: candidates.length, unchanged };
}
