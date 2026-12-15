// Cloudflare Workers AI — the SECOND reader of text for meaning, behind OpenAI (free-integrations list, item 15,
// owner 15 Dec 2026: "Cloudflare Workers AI embeddings").
//
// WHY A SECOND READER. CV Lookup's meaning search reads the typed words into a meaning vector and compares it
// with every CV's (src/lib/recruitment/cv-meaning-vectors.ts). Until now only OpenAI could make that vector
// (Anthropic sells no embeddings), so an OpenAI account out of credit switched the vector half off. Workers AI's
// `@cf/baai/bge-m3` reads Arabic and English into one space, on Cloudflare's free daily allowance (10,000
// "neurons" a day; one CV costs a few).
//
// 🔴 TWO MODELS, TWO SPACES. A bge-m3 vector (1,024 numbers) can only be compared with other bge-m3 vectors,
// never with OpenAI's (1,536). So every CV is kept in BOTH spaces — ats_candidate_cv_embeddings (OpenAI) and
// ats_candidate_cv_embeddings_bge_m3 (this one) — and a search asks the space of whichever reader answered.
//
// THE ONE AI DOOR. This file is the only place that holds the Workers AI address and reads CLOUDFLARE_AI_TOKEN
// (tests/ai-one-door.test.ts). The address is written out in full, account included, never read from a
// variable (platform-ai: "an AI address is written out in the code"). The token is made from Cloudflare's
// "Workers AI" template (Workers AI Read + Edit) on the Sato Pharma Cloudflare account; with no token this
// reader is simply off.
//
// 🔴 ONE REQUEST HOLDS AT MOST 60,000 TOKENS IN ALL — measured 15 Dec 2026 on production: the first 50 real CVs
// came to 75,550 tokens and Workers AI refused the whole request (400, code 8007; 413 with code 5021 for the
// same overflow on synthetic text), while each CV alone and ten together were read fine. So a batch is cut by
// its total length (CLOUDFLARE_EMBEDDING_BATCH_CHARS), never by a count alone.
//
// WHAT IT COSTS IS TRACED (15 Dec 2026). Every answer carries the tokens it read in `result.meta` (measured on
// production: `cost_metric_name_1: "input_tokens"`, `cost_metric_value_1: 16` for two short texts), and the call
// passes their total to its trace, so Langfuse prices it ($0.012 per million input tokens, Cloudflare's price).
//
// A Cloudflare refusal of the daily allowance is `rate_limited` (it ends by itself at midnight UTC), never
// `quota_exceeded`, so it never pages the owner to top up an account that has nothing to top up.

import { PhoenixOpenAiError, type PhoenixOpenAiErrorCode } from "@/lib/ai/openai-client";
import { recordAiCall, type AiCallComponent } from "@/lib/observability/ai-metrics";

type CloudflareEnv = Record<string, string | undefined>;

/** The meaning model: multilingual (Arabic and English in one space), 1,024 numbers per text. */
export const CLOUDFLARE_EMBEDDING_MODEL = "@cf/baai/bge-m3";
export const CLOUDFLARE_EMBEDDING_DIMENSIONS = 1024;
/** The Sato Pharma Cloudflare account (the one that holds satopharma.com). An account number, not a secret. */
const CLOUDFLARE_EMBEDDING_URL =
  "https://api.cloudflare.com/client/v4/accounts/15aa5c71198df37660713ab8fdde0f15/ai/run/@cf/baai/bge-m3";
const CLOUDFLARE_EMBEDDING_TIMEOUT_MS = 20_000;
/** bge-m3 reads up to 8,192 tokens; Arabic runs to about two characters a token, so 6,000 stays inside it. */
export const CLOUDFLARE_EMBEDDING_MAX_CHARS = 6_000;
/** Texts in one request at most (Workers AI accepts a list; kept well under its ceiling). */
export const CLOUDFLARE_EMBEDDING_BATCH = 50;
/**
 * Characters in one request at most, all texts together. The model's ceiling is 60,000 TOKENS per request; real
 * CVs ran to about half a token a character, so 40,000 characters stays under it even at one token a character.
 */
export const CLOUDFLARE_EMBEDDING_BATCH_CHARS = 40_000;

/**
 * The input cut into requests Workers AI will take: each at most CLOUDFLARE_EMBEDDING_BATCH texts and
 * CLOUDFLARE_EMBEDDING_BATCH_CHARS characters, in order, every text in exactly one. A text longer than the
 * character budget on its own still goes, alone. Pure.
 */
export function cloudflareRequestsFor(
  input: readonly string[],
  maxChars: number = CLOUDFLARE_EMBEDDING_BATCH_CHARS,
  maxTexts: number = CLOUDFLARE_EMBEDDING_BATCH,
): string[][] {
  const requests: string[][] = [];
  let current: string[] = [];
  let chars = 0;
  for (const text of input) {
    if (current.length > 0 && (current.length >= maxTexts || chars + text.length > maxChars)) {
      requests.push(current);
      current = [];
      chars = 0;
    }
    current.push(text);
    chars += text.length;
  }
  if (current.length > 0) requests.push(current);
  return requests;
}

/** Cloudflare's own words for a refusal, for the log — its answer never echoes the text sent. Pure. */
export function cloudflareRefusalFrom(body: unknown): string | null {
  const errors = body && typeof body === "object" ? (body as { errors?: unknown }).errors : null;
  if (!Array.isArray(errors) || errors.length === 0) return null;
  const first = errors[0] as { code?: unknown; message?: unknown } | null;
  const message = typeof first?.message === "string" ? first.message.replace(/\s+/g, " ").trim().slice(0, 240) : "";
  const code = typeof first?.code === "number" || typeof first?.code === "string" ? String(first.code) : "";
  if (!message && !code) return null;
  return code ? `${message} (code ${code})`.trim() : message;
}

/**
 * The input tokens one Workers AI answer says it read (`result.meta`, the cost metric named "input_tokens"), or
 * undefined when it does not say — never a zero. Pure, so the test reads the real shape.
 */
export function cloudflareInputTokensFrom(body: unknown): number | undefined {
  const result = body && typeof body === "object" ? (body as { result?: unknown }).result : undefined;
  const meta = result && typeof result === "object" ? (result as { meta?: unknown }).meta : undefined;
  if (!meta || typeof meta !== "object") return undefined;
  const fields = meta as Record<string, unknown>;
  for (const slot of [1, 2, 3]) {
    if (fields[`cost_metric_name_${slot}`] !== "input_tokens") continue;
    const value = fields[`cost_metric_value_${slot}`];
    return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined;
  }
  return undefined;
}

/** Whether Workers AI can make a meaning vector at all: its token is set. */
export function canCreateCloudflareEmbeddings(env: CloudflareEnv = process.env): boolean {
  return Boolean(env.CLOUDFLARE_AI_TOKEN?.trim());
}

/** Which of Phoenix's error codes a Workers AI answer is. Pure. */
export function cloudflareErrorCodeFor(status: number): PhoenixOpenAiErrorCode {
  if (status === 401 || status === 403) return "auth_failed";
  // The free daily allowance, or too many at once: both end by themselves, so neither pages a top-up.
  if (status === 429) return "rate_limited";
  return "failed";
}

/**
 * The vectors out of a Workers AI answer, in input order, or null when the answer is not the shape asked for
 * (wrong count, wrong length, a value that is not a number). Pure, so the test reads the real shape.
 */
export function cloudflareVectorsFrom(body: unknown, expected: number): number[][] | null {
  if (!body || typeof body !== "object") return null;
  const result = (body as { result?: unknown }).result;
  const data = result && typeof result === "object" ? (result as { data?: unknown }).data : undefined;
  if (!Array.isArray(data) || data.length !== expected) return null;
  const vectors: number[][] = [];
  for (const row of data) {
    if (!Array.isArray(row) || row.length !== CLOUDFLARE_EMBEDDING_DIMENSIONS) return null;
    if (!row.every((value) => typeof value === "number" && Number.isFinite(value))) return null;
    vectors.push(row as number[]);
  }
  return vectors;
}

export type CreateCloudflareEmbeddingsParams = {
  component?: AiCallComponent;
  input: string[];
  purpose: string;
  timeoutMs?: number;
};

/**
 * Meaning vectors for a batch of texts from Workers AI, one per input, in order. Throws a PhoenixOpenAiError
 * the caller treats as "this reader is unavailable". Recorded on the AI board (and in Langfuse) like every
 * other AI call, under the account `cloudflare`.
 */
export async function createCloudflareEmbeddings(
  params: CreateCloudflareEmbeddingsParams,
  fetchImpl: typeof fetch = fetch,
): Promise<{ inputTokens?: number; model: string; vectors: number[][] }> {
  const component = params.component ?? "openai_client";
  const startedAt = Date.now();
  const record = (status: "error" | "success", errorCode?: PhoenixOpenAiErrorCode, inputTokens?: number) =>
    recordAiCall({
      component,
      ...(errorCode ? { errorCode } : {}),
      ...(inputTokens !== undefined ? { inputTokens } : {}),
      latencyMs: Date.now() - startedAt,
      model: CLOUDFLARE_EMBEDDING_MODEL,
      provider: "cloudflare",
      purpose: params.purpose,
      status,
    });

  const token = process.env.CLOUDFLARE_AI_TOKEN?.trim();
  if (!token) throw new PhoenixOpenAiError("not_configured", "CLOUDFLARE_AI_TOKEN is not configured.");
  const input = params.input.map((text) => text.trim().slice(0, CLOUDFLARE_EMBEDDING_MAX_CHARS));
  if (input.length === 0 || input.some((text) => text.length === 0)) {
    throw new PhoenixOpenAiError("failed", "There is nothing to read for meaning.");
  }

  const vectors: number[][] = [];
  // The tokens every request read, for the trace; one request that does not say leaves the total unknown, never short.
  let inputTokens: number | undefined = 0;
  for (const request of cloudflareRequestsFor(input)) {
    const answer = await readOneRequest(request, token, params.timeoutMs, fetchImpl, record);
    vectors.push(...answer.vectors);
    inputTokens = inputTokens === undefined || answer.inputTokens === undefined ? undefined : inputTokens + answer.inputTokens;
  }
  record("success", undefined, inputTokens);
  return { ...(inputTokens !== undefined ? { inputTokens } : {}), model: CLOUDFLARE_EMBEDDING_MODEL, vectors };
}

/** One Workers AI request: its vectors in order and the tokens it read, or a thrown PhoenixOpenAiError recorded on the AI board. */
async function readOneRequest(
  input: string[],
  token: string,
  timeoutMs: number | undefined,
  fetchImpl: typeof fetch,
  record: (status: "error" | "success", errorCode?: PhoenixOpenAiErrorCode) => void,
): Promise<{ inputTokens?: number; vectors: number[][] }> {
  let response: Response;
  try {
    response = await fetchImpl(CLOUDFLARE_EMBEDDING_URL, {
      body: JSON.stringify({ text: input }),
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      method: "POST",
      signal: AbortSignal.timeout(timeoutMs ?? CLOUDFLARE_EMBEDDING_TIMEOUT_MS),
    });
  } catch (error) {
    const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
    const code: PhoenixOpenAiErrorCode = timedOut ? "timeout" : "failed";
    record("error", code);
    throw new PhoenixOpenAiError(code, timedOut ? "Workers AI did not answer in time." : "Workers AI could not be reached.");
  }

  if (!response.ok) {
    const code = cloudflareErrorCodeFor(response.status);
    const refusal = cloudflareRefusalFrom(await response.json().catch(() => null));
    record("error", code);
    throw new PhoenixOpenAiError(code, `Workers AI answered ${response.status}${refusal ? `: ${refusal}` : "."}`, {
      status: response.status,
    });
  }

  const body: unknown = await response.json().catch(() => null);
  const vectors = cloudflareVectorsFrom(body, input.length);
  if (!vectors) {
    record("error", "failed");
    throw new PhoenixOpenAiError("failed", "Workers AI answered with the wrong shape.");
  }
  return { inputTokens: cloudflareInputTokensFrom(body), vectors };
}
