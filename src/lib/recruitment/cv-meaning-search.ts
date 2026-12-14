// Recruitment — CV MEANING SEARCH: find CVs by what they MEAN, in Arabic and English (pgvector).
//
// Free-integrations list, item 30 (15 Dec 2026). The keyword CV Lookup (cv-lookup.ts) finds a CV that
// contains the words typed; this finds one that is ABOUT them — "صيدلي خبرة مبيعات" reaches a pharmacist
// with sales experience whose CV says "pharmacist" and "territory sales", and "pediatrics medical rep"
// reaches one written in Arabic.
//
// THE SAME GATE AS CV LOOKUP. `cv_lookup:read`, asserted here and at the route: this returns candidate
// identities, and the seat it serves (HR Operations) deliberately does not hold `candidates:read`. It
// returns only the nearest matches, never the pool, so the reasoning at the head of cv-lookup.ts holds.
//
// WHAT LEAVES FOR THE MEANING MODEL. Only a CV's professional content — what they studied, where they
// worked, what they did, what they know. NEVER the name, phone, WhatsApp, e-mail, national ID, address,
// date or place of birth, marital or military status, LinkedIn, gender or salary: CV_MEANING_FIELDS is an
// allow-list, so a field the extractor learns later is left out until someone adds it on purpose.
//
// THE ONE AI DOOR. The vector comes from createOpenAiEmbeddings in src/lib/ai/openai-client.ts. OpenAI only
// (Anthropic has no embeddings), so with no OpenAI key or a dead account the search says it is unavailable
// and the keyword search still answers — never a silent empty list.

import { createHash } from "node:crypto";

import { canCreateEmbeddings, createOpenAiEmbeddings, OPENAI_EMBEDDING_MODEL } from "@/lib/ai/openai-client";
import { assertPermission } from "@/lib/auth/permissions";
import type { AccessContext } from "@/lib/auth/types";
import { loadCvLookupHits, type CvLookupResult } from "@/lib/recruitment/cv-lookup";
import { recruitmentDb } from "@/lib/recruitment/db";
import { fetchAllRows } from "@/lib/supabase/paginated";

export const CV_MEANING_MIN_QUERY_LENGTH = 3;
/** How many nearest CVs a search returns at most. */
export const CV_MEANING_RESULT_LIMIT = 30;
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

/** The text a CV is read for meaning from: allow-listed professional fields only. "" = nothing to read. */
export function buildCvMeaningText(fields: Record<string, unknown> | null | undefined): string {
  if (!fields || typeof fields !== "object") return "";
  const lines: string[] = [];
  for (const [key, label] of CV_MEANING_FIELDS) {
    if (NEVER.has(key)) continue;
    const value = flatten(fields[key]).slice(0, MAX_FIELD_CHARS);
    if (value && value !== "false") lines.push(`${label}: ${value}`);
  }
  return lines.join("\n");
}

export function cvMeaningHash(text: string): string {
  return createHash("sha256").update(`${OPENAI_EMBEDDING_MODEL}\n${text}`).digest("hex");
}

/** pgvector's text form, which PostgREST passes straight to a `vector` column or argument. */
export function toVectorLiteral(vector: number[]): string {
  if (!vector.every((value) => Number.isFinite(value))) throw new Error("A meaning vector holds a value that is not a number.");
  return `[${vector.join(",")}]`;
}

export class CvMeaningSearchUnavailable extends Error {
  constructor(message = "Meaning search is not available right now. The word search still works.") {
    super(message);
    this.name = "CvMeaningSearchUnavailable";
  }
}

/**
 * The CVs nearest in meaning to what was typed, best first. `cv_lookup:read`, asserted here as well as at
 * the route. `matchedOn` says how close each one is, so a row says why it is here.
 */
export async function searchCvsByMeaning(access: AccessContext, query: string): Promise<CvLookupResult> {
  await assertPermission(access, "cv_lookup", "read");

  const cleaned = String(query ?? "").trim().replace(/\s+/g, " ").slice(0, 500);
  if (cleaned.length < CV_MEANING_MIN_QUERY_LENGTH) return { hits: [], query: cleaned, truncated: false };
  if (!canCreateEmbeddings()) throw new CvMeaningSearchUnavailable();

  let vector: number[];
  try {
    const embedded = await createOpenAiEmbeddings({ input: [cleaned], purpose: "cv_meaning_search_query" });
    vector = embedded.vectors[0] ?? [];
  } catch {
    throw new CvMeaningSearchUnavailable();
  }

  const { data, error } = await recruitmentDb().rpc("ats_match_cv_embeddings", {
    p_limit: CV_MEANING_RESULT_LIMIT,
    p_query: toVectorLiteral(vector),
  });
  if (error) throw error;

  const order = ((data ?? []) as Array<{ candidate_id?: string | null; similarity?: number | null }>)
    .filter((row) => typeof row.candidate_id === "string" && Number(row.similarity) >= CV_MEANING_MIN_SIMILARITY)
    .map((row) => ({
      candidateId: row.candidate_id as string,
      matchedOn: `Meaning match ${Math.round(Number(row.similarity) * 100)}%`,
    }));

  const hits = await loadCvLookupHits(order);
  return { hits, query: cleaned, truncated: false };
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

export type CvMeaningRefreshResult = { embedded: number; nothingToRead: number; scanned: number; unchanged: number };

/**
 * Bring every CV's meaning vector up to date: a CV whose text changed (or that has none) is read again;
 * an unchanged one costs nothing. A system job — no viewer, no permission — run on the hourly worker and
 * by `scripts/cv-meaning-backfill.ts`. `limit` caps how many are read for meaning in one run.
 */
export async function refreshCvMeaningVectors(options: { limit?: number } = {}): Promise<CvMeaningRefreshResult> {
  if (!canCreateEmbeddings()) return { embedded: 0, nothingToRead: 0, scanned: 0, unchanged: 0 };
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

  return { embedded, nothingToRead, scanned: candidates.length, unchanged };
}
