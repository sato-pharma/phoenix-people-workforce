import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  CLOUDFLARE_EMBEDDING_BATCH,
  CLOUDFLARE_EMBEDDING_BATCH_CHARS,
  CLOUDFLARE_EMBEDDING_DIMENSIONS,
  CLOUDFLARE_EMBEDDING_MAX_CHARS,
  CLOUDFLARE_EMBEDDING_MODEL,
  canCreateCloudflareEmbeddings,
  cloudflareErrorCodeFor,
  cloudflareInputTokensFrom,
  cloudflareRefusalFrom,
  cloudflareRequestsFor,
  cloudflareVectorsFrom,
  createCloudflareEmbeddings,
} from "../src/lib/ai/cloudflare-embeddings.ts";
import { OPENAI_MODERATION_MODEL, PhoenixOpenAiError, moderationVerdictFrom } from "../src/lib/ai/openai-client.ts";
import { aiProviderKeyVariable, buildAiKeyRejectedMessage } from "../src/lib/notifications/ai-quota-alert.ts";
import { aiProviderLabel } from "../src/lib/observability/ai-metrics.ts";
import {
  CV_MEANING_MIN_SIMILARITY,
  CV_MEANING_MIN_SIMILARITY_BGE_M3,
  CV_MEANING_READERS,
  cvMeaningHash,
  readTypedForMeaning,
  type CvMeaningReader,
} from "../src/lib/recruitment/cv-meaning-vectors.ts";
import { supportUnderstandingForModeration } from "../src/lib/support-bot/understanding.ts";

// ─────────────────────────────────────────────────────────────────────────────
// TWO FREE AI INTEGRATIONS (owner, 15 Dec 2026: "OpenAI Moderation   Cloudflare Workers AI embeddings").
//   1. OpenAI's moderation model screens every Phoenix Support message BEFORE Claude labels it. A flagged
//      message is a private matter — the owner's, at once — and a screen with no verdict lets the message
//      through as before. Never the other way round.
//   2. Workers AI's bge-m3 is the second reader of text for meaning behind OpenAI. The two read into different
//      spaces, so each keeps its own table and a search compares only within the reader that answered.
// ─────────────────────────────────────────────────────────────────────────────

const vector = (length: number, value = 0.01) => Array.from({ length }, () => value);

function reader(name: CvMeaningReader["name"], options: { available?: boolean; fails?: boolean; length?: number } = {}): CvMeaningReader & { asked: number } {
  const stand = {
    asked: 0,
    available: () => options.available ?? true,
    batch: 50,
    embed: async (input: string[]) => {
      stand.asked += 1;
      if (options.fails) throw new PhoenixOpenAiError("quota_exceeded", "out of credit");
      return { model: name, vectors: input.map(() => vector(options.length ?? 4)) };
    },
    match: name === "openai" ? ("ats_match_cv_embeddings" as const) : ("ats_match_cv_embeddings_bge_m3" as const),
    minSimilarity: 0.3,
    model: name,
    name,
    table: name === "openai" ? ("ats_candidate_cv_embeddings" as const) : ("ats_candidate_cv_embeddings_bge_m3" as const),
  };
  return stand;
}

export async function runAiModerationAndSecondReaderTests() {
  // ── 1 · The moderation verdict, read off the real answer shape ─────────────────────────────────────
  const flagged = moderationVerdictFrom({
    model: "omni-moderation-2024-09-26",
    results: [{ categories: { harassment: false, "self-harm": true, "self-harm/intent": true, violence: false }, flagged: true }],
  });
  assert.deepEqual(flagged, { categories: ["self-harm", "self-harm/intent"], flagged: true, model: "omni-moderation-2024-09-26" });
  assert.deepEqual(moderationVerdictFrom({ results: [{ categories: {}, flagged: false }] }), {
    categories: [],
    flagged: false,
    model: OPENAI_MODERATION_MODEL,
  });
  assert.equal(moderationVerdictFrom({ results: [] }), null, "no result is no verdict, never 'clean'");
  assert.equal(moderationVerdictFrom({ results: [{ flagged: "yes" }] }), null, "a flag that is not a boolean is no verdict");
  assert.equal(moderationVerdictFrom(null), null);

  // ── 2 · The screen in front of Phoenix Support's label step ────────────────────────────────────────
  assert.deepEqual(
    supportUnderstandingForModeration(flagged),
    { confident: true, intent: "private_matter", page: null, reason: null },
    "a flagged message is a private matter: the owner's at once, and Claude never reads it",
  );
  assert.equal(
    supportUnderstandingForModeration({ categories: [], flagged: false, model: OPENAI_MODERATION_MODEL }),
    null,
    "a clean message goes on to the label step",
  );
  assert.equal(supportUnderstandingForModeration(null), null, "no verdict (no key, a failed call) never stops a message");

  // ── 3 · Workers AI's answer, read off the real shape ───────────────────────────────────────────────
  const two = { result: { data: [vector(CLOUDFLARE_EMBEDDING_DIMENSIONS), vector(CLOUDFLARE_EMBEDDING_DIMENSIONS)], shape: [2, 1024] }, success: true };
  assert.equal(cloudflareVectorsFrom(two, 2)?.length, 2);
  assert.equal(cloudflareVectorsFrom(two, 3), null, "a vector missing for one text is the wrong shape");
  assert.equal(cloudflareVectorsFrom({ result: { data: [vector(1536)] } }, 1), null, "an OpenAI-sized vector is never taken as a bge-m3 one");
  assert.equal(cloudflareVectorsFrom({ result: { data: [[...vector(1023), Number.NaN]] } }, 1), null, "a value that is not a number is refused");
  assert.equal(cloudflareErrorCodeFor(401), "auth_failed");
  assert.equal(cloudflareErrorCodeFor(403), "auth_failed");
  assert.equal(cloudflareErrorCodeFor(429), "rate_limited", "the free daily allowance ends by itself: never 'out of credit', so it never pages a top-up");
  assert.equal(cloudflareErrorCodeFor(500), "failed");

  // ── 4 · The Workers AI call: off with no token, and what it sends ──────────────────────────────────
  const savedToken = process.env.CLOUDFLARE_AI_TOKEN;
  try {
    delete process.env.CLOUDFLARE_AI_TOKEN;
    assert.equal(canCreateCloudflareEmbeddings(), false, "no token, no second reader");
    await assert.rejects(
      createCloudflareEmbeddings({ input: ["pharmacist"], purpose: "test" }, async () => {
        throw new Error("must not be called without a token");
      }),
      (error: unknown) => error instanceof PhoenixOpenAiError && error.code === "not_configured",
    );

    process.env.CLOUDFLARE_AI_TOKEN = "test-token";
    assert.equal(canCreateCloudflareEmbeddings(), true);
    let sent: { body: { text: string[] }; url: string; auth: string } | null = null;
    const answered = await createCloudflareEmbeddings({ input: ["  صيدلي خبرة مبيعات  ", "x".repeat(CLOUDFLARE_EMBEDDING_MAX_CHARS + 50)], purpose: "test" }, async (url, init) => {
      sent = {
        auth: String((init?.headers as Record<string, string>).Authorization),
        body: JSON.parse(String(init?.body)) as { text: string[] },
        url: String(url),
      };
      return new Response(JSON.stringify(two), { status: 200 });
    });
    assert.equal(answered.model, CLOUDFLARE_EMBEDDING_MODEL);
    assert.equal(answered.vectors.length, 2);
    const request = sent as unknown as { body: { text: string[] }; url: string; auth: string };
    assert.equal(request.url, "https://api.cloudflare.com/client/v4/accounts/15aa5c71198df37660713ab8fdde0f15/ai/run/@cf/baai/bge-m3", "the address is written out, never read from a variable");
    assert.equal(request.auth, "Bearer test-token");
    assert.equal(request.body.text[0], "صيدلي خبرة مبيعات", "the text is trimmed");
    assert.equal(request.body.text[1]?.length, CLOUDFLARE_EMBEDDING_MAX_CHARS, "a long CV is read by its first part, inside the model's window");

    await assert.rejects(
      createCloudflareEmbeddings({ input: ["a"], purpose: "test" }, async () => new Response("{}", { status: 429 })),
      (error: unknown) => error instanceof PhoenixOpenAiError && error.code === "rate_limited",
    );

    // ── 4b · One request holds at most 60,000 tokens in all (measured on production, 15 Dec 2026) ─────
    // Fifty real CVs came to 75,550 tokens and Workers AI refused the whole batch, so a batch is cut by length.
    const fifty = Array.from({ length: 50 }, (_, index) => `${index}`.padEnd(CLOUDFLARE_EMBEDDING_MAX_CHARS, "x"));
    const requests = cloudflareRequestsFor(fifty);
    assert.ok(requests.length > 1, "fifty full-length CVs never go in one request");
    for (const part of requests) {
      const chars = part.reduce((sum, text) => sum + text.length, 0);
      assert.ok(chars <= CLOUDFLARE_EMBEDDING_BATCH_CHARS, `a request holds at most ${CLOUDFLARE_EMBEDDING_BATCH_CHARS} characters, got ${chars}`);
      assert.ok(part.length <= CLOUDFLARE_EMBEDDING_BATCH);
    }
    assert.deepEqual(requests.flat(), fifty, "every text is sent once, in order");
    assert.ok(CLOUDFLARE_EMBEDDING_BATCH_CHARS <= 60_000, "even at one token a character the budget stays inside the model's 60,000");
    assert.deepEqual(cloudflareRequestsFor(["a".repeat(70_000), "b"]).map((part) => part.length), [1, 1], "an over-long text still goes, alone");
    assert.equal(cloudflareRequestsFor(Array.from({ length: 120 }, () => "short")).length, 3, "short texts still go fifty at a time");
    assert.deepEqual(cloudflareRequestsFor([]), []);

    let calls = 0;
    const split = await createCloudflareEmbeddings({ input: fifty, purpose: "test" }, async (_url, init) => {
      calls += 1;
      const texts = (JSON.parse(String(init?.body)) as { text: string[] }).text;
      return new Response(JSON.stringify({ result: { data: texts.map((text) => vector(CLOUDFLARE_EMBEDDING_DIMENSIONS, Number(text.split("x")[0]))) } }), { status: 200 });
    });
    assert.equal(calls, requests.length, "one call per request");
    assert.equal(split.vectors.length, 50, "one vector per CV across the requests");
    assert.deepEqual(split.vectors.map((row) => row[0]), fifty.map((_, index) => vector(CLOUDFLARE_EMBEDDING_DIMENSIONS, index)[0]), "the vectors come back in the CVs' order");

    const overflow = { errors: [{ code: 8007, message: "AiError: AiError: Max context reached 75550 tokens but model supports only 60000 (9cabfd76)" }], success: false };
    assert.equal(cloudflareRefusalFrom(overflow), "AiError: AiError: Max context reached 75550 tokens but model supports only 60000 (9cabfd76) (code 8007)");
    assert.equal(cloudflareRefusalFrom({}), null);
    assert.equal(cloudflareRefusalFrom(null), null);
    await assert.rejects(
      createCloudflareEmbeddings({ input: ["a"], purpose: "test" }, async () => new Response(JSON.stringify(overflow), { status: 400 })),
      (error: unknown) => error instanceof PhoenixOpenAiError && error.code === "failed" && /Max context reached/.test(error.message),
      "the log says WHY Workers AI refused, not only its status",
    );

    // ── 4c · What a call read is traced, so Langfuse prices it (15 Dec 2026) ──────────────────────────
    // The real answer's shape, measured on production: two short texts, 16 tokens, the vectors beside it.
    const meta = (tokens: number) => ({ cost_metric_name_1: "input_tokens", cost_metric_value_1: tokens, cost_metric_name_2: null, cost_metric_value_2: null, cost_metric_name_3: null, cost_metric_value_3: null, neurons: 0.017193407 });
    assert.equal(cloudflareInputTokensFrom({ result: { data: [], meta: meta(16) } }), 16);
    assert.equal(cloudflareInputTokensFrom({ result: { data: [] } }), undefined, "an answer that does not say is left out, never a zero");
    assert.equal(cloudflareInputTokensFrom({ result: { meta: { cost_metric_name_1: "output_tokens", cost_metric_value_1: 9 } } }), undefined, "only the metric named input_tokens is a token count");
    assert.equal(cloudflareInputTokensFrom({ result: { meta: { cost_metric_name_2: "input_tokens", cost_metric_value_2: 7 } } }), 7, "whichever of the three slots carries it");
    assert.equal(cloudflareInputTokensFrom({ result: { meta: meta(Number.NaN) } }), undefined);
    assert.equal(cloudflareInputTokensFrom({ result: { meta: meta(-1) } }), undefined);
    assert.equal(cloudflareInputTokensFrom(null), undefined);

    const counted = await createCloudflareEmbeddings({ input: fifty, purpose: "test" }, async (_url, init) => {
      const texts = (JSON.parse(String(init?.body)) as { text: string[] }).text;
      return new Response(JSON.stringify({ result: { data: texts.map(() => vector(CLOUDFLARE_EMBEDDING_DIMENSIONS)), meta: meta(texts.length * 100) } }), { status: 200 });
    });
    assert.equal(counted.inputTokens, 5_000, "the tokens of every request the call was cut into, added up");
    let answered2 = 0;
    const partly = await createCloudflareEmbeddings({ input: fifty, purpose: "test" }, async (_url, init) => {
      answered2 += 1;
      const texts = (JSON.parse(String(init?.body)) as { text: string[] }).text;
      const result = { data: texts.map(() => vector(CLOUDFLARE_EMBEDDING_DIMENSIONS)), ...(answered2 === 1 ? { meta: meta(100) } : {}) };
      return new Response(JSON.stringify({ result }), { status: 200 });
    });
    assert.equal(partly.inputTokens, undefined, "one request that does not say leaves the total unknown, never an undercount");
    const source = readFileSync("src/lib/ai/cloudflare-embeddings.ts", "utf8");
    assert.ok(source.includes(`record("success", undefined, inputTokens)`), "the success record carries the total to the trace");
    assert.ok(source.includes("...(inputTokens !== undefined ? { inputTokens } : {}),"), "the record passes it on as inputTokens, the field Langfuse prices");
  } finally {
    if (savedToken === undefined) delete process.env.CLOUDFLARE_AI_TOKEN;
    else process.env.CLOUDFLARE_AI_TOKEN = savedToken;
  }

  // ── 5 · The account is named on the AI board and in its alarm ──────────────────────────────────────
  assert.equal(aiProviderLabel("cloudflare"), "Cloudflare Workers AI");
  assert.equal(aiProviderKeyVariable("cloudflare"), "CLOUDFLARE_AI_TOKEN", "the alarm names the variable to replace");
  const alarm = buildAiKeyRejectedMessage({ component: "cv_meaning_search", errorCode: "auth_failed", latencyMs: 1, model: CLOUDFLARE_EMBEDDING_MODEL, provider: "cloudflare", purpose: "x", status: "error" });
  assert.ok(alarm.includes("Cloudflare Workers AI") && alarm.includes("meaning search"), "a refused Workers AI token says what it switched off");
  assert.ok(!alarm.includes("Sales AI"), "never the sales wording, which is another account's");

  // ── 6 · Two readers, two spaces: OpenAI first, Workers AI when OpenAI cannot answer ───────────────
  assert.deepEqual(
    CV_MEANING_READERS.map((entry) => [entry.name, entry.table, entry.match, entry.minSimilarity]),
    [
      ["openai", "ats_candidate_cv_embeddings", "ats_match_cv_embeddings", CV_MEANING_MIN_SIMILARITY],
      ["cloudflare", "ats_candidate_cv_embeddings_bge_m3", "ats_match_cv_embeddings_bge_m3", CV_MEANING_MIN_SIMILARITY_BGE_M3],
    ],
    "each reader searches only its own table: a bge-m3 vector is never compared with an OpenAI one",
  );
  assert.ok(CV_MEANING_MIN_SIMILARITY_BGE_M3 > CV_MEANING_MIN_SIMILARITY, "bge-m3's space runs higher, so its floor does too");
  // Measured on the 654 production CVs, 15 Dec 2026: off-topic searches peak at 0.442 in bge-m3's space, and
  // "quality control chemist" keeps only 13 CVs at 0.55 where OpenAI keeps 100.
  assert.ok(CV_MEANING_MIN_SIMILARITY_BGE_M3 >= 0.47, "the floor stands clear of the measured off-topic noise (0.442), or a cake recipe finds CVs");
  assert.ok(CV_MEANING_MIN_SIMILARITY_BGE_M3 <= 0.52, "a floor near 0.55 drops real job searches to a handful of CVs");
  assert.notEqual(cvMeaningHash("a", "text-embedding-3-small"), cvMeaningHash("a", CLOUDFLARE_EMBEDDING_MODEL), "one CV text is due once in each space");
  assert.equal(cvMeaningHash("a"), cvMeaningHash("a", "text-embedding-3-small"), "OpenAI's stored hashes stay valid: no CV is read again for this change");

  const openai = reader("openai");
  const cloudflare = reader("cloudflare");
  assert.equal((await readTypedForMeaning("pharmacist", [openai, cloudflare]))?.reader.name, "openai", "OpenAI answers first");
  assert.equal(cloudflare.asked, 0, "the second reader is not asked while the first answers");

  const deadOpenai = reader("openai", { fails: true });
  const second = reader("cloudflare");
  assert.equal((await readTypedForMeaning("pharmacist", [deadOpenai, second]))?.reader.name, "cloudflare", "OpenAI out of credit: Workers AI reads it");
  assert.equal(deadOpenai.asked, 1);

  const off = reader("openai", { available: false });
  const only = reader("cloudflare");
  assert.equal((await readTypedForMeaning("pharmacist", [off, only]))?.reader.name, "cloudflare", "no OpenAI key: Workers AI alone");
  assert.equal(off.asked, 0, "a reader that is switched off is never asked");

  assert.equal(await readTypedForMeaning("pharmacist", [reader("openai", { fails: true }), reader("cloudflare", { fails: true })]), null, "both down: unavailable");
  assert.equal(await readTypedForMeaning("pharmacist", [reader("openai", { available: false }), reader("cloudflare", { available: false })]), null);
}
