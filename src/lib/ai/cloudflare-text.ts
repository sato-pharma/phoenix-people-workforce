// Cloudflare Workers AI, asked a short question in words (owner, 31 Dec 2026: "use a free ai key with larger requests a
// day"). Fino asks it which of his own questions a person means (src/lib/fino/ai-reader.ts). It writes nothing anybody reads.
//
// WHY THIS ONE. It is on the free daily allowance Phoenix already has for the CVs (10,000 "neurons" a day, from midnight
// UTC), and one question of a medical rep costs about 17. Cloudflare says it neither keeps nor trains on what it is sent
// (developers.cloudflare.com/workers-ai/platform/data-usage). Measured on 31 Dec 2026 on 30 sentences written for it,
// with no real name: 28 right, against 11 for Fino's own words. Groq's free key was as good and stops at 100 a day.
//
// 🔴 A CALLER HOLDS ITS OWN DAILY CAP. The CV search reads on the same allowance, and on a paid plan the rest is billed.
//
// THE ONE AI DOOR. This file and cloudflare-embeddings.ts alone hold the Workers AI address and read CLOUDFLARE_AI_TOKEN
// (tests/ai-one-door.test.ts). A refused key pages the owner; a used-up day is `rate_limited` and pages nobody.
//
// When Cloudflare retires the model it answers 410 (qwen3-30b went that way on 20 Nov 2026): the call fails, the AI board
// says so, and the caller goes on without it. The next one is one line below.

import { cloudflareErrorCodeFor, cloudflareRefusalFrom } from "@/lib/ai/cloudflare-embeddings";
import { PhoenixOpenAiError, type PhoenixOpenAiErrorCode } from "@/lib/ai/openai-client";
import { recordAiCall, type AiCallComponent } from "@/lib/observability/ai-metrics";

export const CLOUDFLARE_TEXT_MODEL = "@cf/google/gemma-4-26b-a4b-it";
/** The Sato Pharma Cloudflare account, written out like the other AI addresses. An account number, not a secret. */
const CLOUDFLARE_TEXT_URL = "https://api.cloudflare.com/client/v4/accounts/15aa5c71198df37660713ab8fdde0f15/ai/v1/chat/completions";

export function canAskCloudflareText(env: Record<string, string | undefined> = process.env): boolean {
  return Boolean(env.CLOUDFLARE_AI_TOKEN?.trim());
}

export type CloudflareTextParams = {
  component: AiCallComponent;
  input: string;
  instructions: string;
  maxOutputTokens: number;
  purpose: string;
  timeoutMs: number;
};

type Answer = { choices?: Array<{ message?: { content?: unknown } }>; usage?: { completion_tokens?: unknown; prompt_tokens?: unknown } };
const count = (value: unknown): number | undefined => (typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined);

/** The words it answered. Throws a PhoenixOpenAiError the caller treats as "not there just now". */
export async function askCloudflareText(params: CloudflareTextParams, fetchImpl: typeof fetch = fetch): Promise<string> {
  const startedAt = Date.now();
  const token = process.env.CLOUDFLARE_AI_TOKEN?.trim();
  if (!token) throw new PhoenixOpenAiError("not_configured", "CLOUDFLARE_AI_TOKEN is not configured.");
  const record = (errorCode?: PhoenixOpenAiErrorCode, usage?: Answer["usage"]) => {
    const [inputTokens, outputTokens] = [count(usage?.prompt_tokens), count(usage?.completion_tokens)];
    recordAiCall({
      component: params.component,
      ...(errorCode ? { errorCode } : {}),
      ...(inputTokens !== undefined ? { inputTokens } : {}),
      latencyMs: Date.now() - startedAt,
      model: CLOUDFLARE_TEXT_MODEL,
      ...(outputTokens !== undefined ? { outputTokens } : {}),
      provider: "cloudflare",
      purpose: params.purpose,
      status: errorCode ? "error" : "success",
    });
  };
  const fail = (code: PhoenixOpenAiErrorCode, message: string, status?: number): never => {
    record(code);
    throw new PhoenixOpenAiError(code, message, status === undefined ? undefined : { status });
  };

  let response: Response;
  let body: unknown;
  try {
    response = await fetchImpl(CLOUDFLARE_TEXT_URL, {
      body: JSON.stringify({
        // It thinks aloud unless told not to, and the thinking would fill the few words it has.
        chat_template_kwargs: { enable_thinking: false },
        max_tokens: params.maxOutputTokens,
        messages: [
          { content: params.instructions, role: "system" },
          { content: params.input, role: "user" },
        ],
        model: CLOUDFLARE_TEXT_MODEL,
        temperature: 0,
      }),
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      method: "POST",
      signal: AbortSignal.timeout(params.timeoutMs),
    });
    body = await response.json().catch((error: unknown) => {
      if (error instanceof SyntaxError) return null;
      throw error;
    });
  } catch (error) {
    const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
    return fail(timedOut ? "timeout" : "failed", timedOut ? "Workers AI did not answer in time." : "Workers AI could not be reached.");
  }
  if (!response.ok) {
    const refusal = cloudflareRefusalFrom(body);
    return fail(cloudflareErrorCodeFor(response.status), `Workers AI answered ${response.status}${refusal ? `: ${refusal}` : "."}`, response.status);
  }
  const answer = body as Answer | null;
  const text = answer?.choices?.[0]?.message?.content;
  if (typeof text !== "string" || !text.trim()) return fail("failed", "Workers AI answered with no words.");
  record(undefined, answer?.usage);
  return text.trim();
}
