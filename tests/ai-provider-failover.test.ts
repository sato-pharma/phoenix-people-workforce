import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  ANTHROPIC_ACCOUNT_BENCH_MS,
  ANTHROPIC_FAST_MODEL,
  ANTHROPIC_MESSAGES_URL,
  ANTHROPIC_STRONG_MODEL,
  AnthropicRequestError,
  anthropicEffortFor,
  anthropicErrorCodeFor,
  anthropicImageMediaType,
  anthropicOutputFormatFor,
  buildAnthropicRequest,
  callAnthropicMessages,
  cleanJsonReply,
  hasAnthropicApiKey,
  isEchoedSchema,
  isOptionalFieldRefusal,
  jsonInstructionFor,
  noteAnthropicAccountUnavailable,
  planAnthropicAccounts,
  resendShapesFor,
  resetAnthropicAccountMemory,
  resetAnthropicPlainOnlyMemory,
  resolveAnthropicModel,
  schemaForAnthropic,
} from "@/lib/ai/anthropic-fallback.ts";
import {
  AI_FAILOVER_MIN_LEG_MS,
  aiAnswerRanOutOfRoom,
  failoverLegTimeoutMs,
  hasAiApiKey,
  isOpenAiOutOfCredit,
  isOpenAiUnavailable,
  legOutcome,
  noteOpenAiAvailable,
  noteOpenAiUnavailable,
  OPENAI_FAST_MODEL,
  OPENAI_STRONG_MODEL,
  OPENAI_UNAVAILABLE_MAX_WINDOW_MS,
  OPENAI_UNAVAILABLE_WINDOW_MS,
  openAiUnavailableWindowMs,
  outOfRoomReadAgain,
  planAiProviders,
  preferAiProvider,
  resetOpenAiAvailability,
  resolveAiProviderMode,
  shouldFailOverToNextProvider,
} from "@/lib/ai/openai-client.ts";
import { readerRanOutOfRoom } from "@/lib/phoenix-crm/signboard-rules.ts";

import { stripComments } from "./support/comment-strip.ts";

// The second AI provider (2026-10-18): the OpenAI account failed to recharge, and every AI feature calls
// ONE function. These tests never reach the network — the adapter takes its fetch as a parameter, and the
// suite runs with production credentials, so nothing here may build a real client.

const TEST_KEY = "sk-ant-test-key-for-unit-tests-0001";

// What Anthropic answered the CV reader's 50-nullable-field schema with, on production 18 Oct 2026.
const CV_SCHEMA_REFUSAL = JSON.stringify({
  error: {
    message:
      "Schemas contains too many parameters with union types (50 parameters with type arrays or anyOf). This causes exponential compilation cost. Reduce the number of nullable or union-typed parameters.",
    type: "invalid_request_error",
  },
  type: "error",
});

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), { headers: { "content-type": "application/json", ...headers }, status });
}

async function expectRequestError(run: () => Promise<unknown>, code: string) {
  await assert.rejects(run, (error: unknown) => {
    assert.ok(error instanceof AnthropicRequestError, "the adapter throws its own error type");
    assert.equal(error.code, code);
    assert.doesNotMatch(error.message, /sk-ant-/, "a key must never appear in an error message");
    return true;
  });
}

function planningTests() {
  const openAiOnly = { OPENAI_API_KEY: "sk-test-openai-key-0000000000" };
  const anthropicOnly = { ANTHROPIC_API_KEY: TEST_KEY };
  const both = { ...openAiOnly, ...anthropicOnly };

  assert.deepEqual(planAiProviders(openAiOnly, 0, 0), ["openai"], "today's environment is unchanged");
  assert.deepEqual(planAiProviders({}, 0, 0), ["openai"], "no key at all still reaches the not-configured error");
  assert.deepEqual(planAiProviders(anthropicOnly, 0, 0), ["anthropic"]);
  assert.deepEqual(planAiProviders(both, 0, 0), ["openai", "anthropic"], "OpenAI first, Anthropic as the second resort");
  assert.deepEqual(
    planAiProviders(both, 1_000, 5_000),
    ["anthropic", "openai"],
    "inside the unavailable window a call goes straight to Anthropic",
  );
  assert.deepEqual(planAiProviders(both, 5_000, 5_000), ["openai", "anthropic"], "the window closes by itself");
  assert.deepEqual(planAiProviders({ ...both, AI_PROVIDER: "openai" }, 0, 0), ["openai"]);
  // 🔴 The Anthropic pin keeps Claude FIRST and OpenAI as its backup (owner, 21 Dec 2026, "OpenAI takes over"):
  //    both Anthropic keys ran out of credit together and every AI feature stopped while OpenAI was never asked.
  assert.deepEqual(
    planAiProviders({ ...both, AI_PROVIDER: " Anthropic " }, 0, 0),
    ["anthropic", "openai"],
    "the Anthropic pin asks OpenAI second, when Claude's account refuses",
  );
  assert.deepEqual(planAiProviders({ ...anthropicOnly, AI_PROVIDER: "anthropic" }, 0, 0), ["anthropic"], "no OpenAI key, no backup leg");
  assert.deepEqual(
    planAiProviders({ ...openAiOnly, AI_PROVIDER: "anthropic" }, 0, 0),
    ["anthropic"],
    "the pin with no Anthropic key still reaches the not-configured error, never OpenAI alone",
  );
  assert.deepEqual(
    planAiProviders({ ...both, AI_PROVIDER: "anthropic" }, 1_000, 5_000),
    ["anthropic"],
    "under the pin a dead OpenAI is left out until its window closes, never moved first",
  );
  assert.deepEqual(planAiProviders({ ...both, AI_PROVIDER: "anthropic" }, 5_000, 5_000), ["anthropic", "openai"]);
  assert.equal(resolveAiProviderMode({ AI_PROVIDER: "nonsense" }), "auto", "an unknown value is auto, not an error");

  // A caller's preference reorders the plan and never widens it (the signboard reader, 2026-10-18).
  assert.deepEqual(preferAiProvider(planAiProviders(both, 0, 0), "anthropic"), ["anthropic", "openai"], "Claude first, OpenAI behind it");
  assert.deepEqual(preferAiProvider(planAiProviders(both, 0, 0)), ["openai", "anthropic"], "no preference keeps the default order");
  assert.deepEqual(preferAiProvider(planAiProviders(both, 1_000, 5_000), "anthropic"), ["anthropic", "openai"]);
  assert.deepEqual(preferAiProvider(planAiProviders(openAiOnly, 0, 0), "anthropic"), ["openai"], "no Anthropic key, no Anthropic leg");
  assert.deepEqual(
    preferAiProvider(planAiProviders({ ...both, AI_PROVIDER: "openai" }, 0, 0), "anthropic"),
    ["openai"],
    "a pin wins over any caller's preference",
  );
  assert.deepEqual(
    preferAiProvider(planAiProviders({ ...both, AI_PROVIDER: "anthropic" }, 0, 0), "openai", "anthropic"),
    ["anthropic", "openai"],
    "under the Anthropic pin OpenAI is the backup only: a preference for it never puts it in front of Claude",
  );
  assert.deepEqual(preferAiProvider(["anthropic", "openai"], "openai", "auto"), ["openai", "anthropic"], "with no pin a preference still reorders");

  noteOpenAiUnavailable(10_000);
  try {
    assert.deepEqual(planAiProviders(both, 10_001), ["anthropic", "openai"], "the module remembers an unavailable OpenAI");
    assert.deepEqual(planAiProviders(both, 10_000 + OPENAI_UNAVAILABLE_WINDOW_MS), ["openai", "anthropic"]);
  } finally {
    resetOpenAiAvailability();
  }
  assert.deepEqual(planAiProviders(both, 10_001), ["openai", "anthropic"], "a reset forgets it");

  // 🔴 The wait DOUBLES while the account stays dead (18 Oct 2026: a fixed ten minutes walked every
  //    process back into the dead account six times an hour, each time with a user waiting on it).
  assert.deepEqual(
    [1, 2, 3, 4, 9].map((streak) => openAiUnavailableWindowMs(streak) / 60_000),
    [10, 20, 40, 60, 60],
    "ten minutes, doubling, capped at an hour",
  );
  assert.equal(OPENAI_UNAVAILABLE_MAX_WINDOW_MS, 60 * 60_000);
  try {
    let now = 0;
    noteOpenAiUnavailable(now);
    assert.equal(isOpenAiUnavailable(now + OPENAI_UNAVAILABLE_WINDOW_MS - 1), true);
    noteOpenAiUnavailable(now + 1_000);
    assert.equal(
      isOpenAiUnavailable(now + 1_000 + OPENAI_UNAVAILABLE_WINDOW_MS + 1),
      false,
      "a second failure INSIDE the window (calls that were already in flight) is not a new strike",
    );
    now += 1_000 + OPENAI_UNAVAILABLE_WINDOW_MS;
    noteOpenAiUnavailable(now);
    assert.equal(isOpenAiUnavailable(now + OPENAI_UNAVAILABLE_WINDOW_MS + 1), true, "dead again after the window: the wait doubles");
    assert.equal(isOpenAiUnavailable(now + 2 * OPENAI_UNAVAILABLE_WINDOW_MS), false);
    noteOpenAiAvailable();
    assert.equal(isOpenAiUnavailable(now + 1), false, "one answer from OpenAI ends the wait");
    noteOpenAiUnavailable(now);
    assert.equal(isOpenAiUnavailable(now + OPENAI_UNAVAILABLE_WINDOW_MS), false, "and the next dead answer starts from ten minutes again");
  } finally {
    resetOpenAiAvailability();
  }

  // The second provider gets what is LEFT of the caller's budget (the door budgets 8 s for the whole read).
  assert.equal(failoverLegTimeoutMs(8_000, 1_200), 6_800);
  assert.equal(failoverLegTimeoutMs(8_000, 8_000 - AI_FAILOVER_MIN_LEG_MS), AI_FAILOVER_MIN_LEG_MS);
  assert.equal(failoverLegTimeoutMs(8_000, 7_500), null, "too little left is not a call");

  assert.equal(hasAiApiKey({}), false);
  assert.equal(hasAiApiKey(openAiOnly), true);
  assert.equal(hasAiApiKey(anthropicOnly), true, "an Anthropic key alone must keep every AI feature switched on");
  assert.equal(hasAiApiKey({ ...both, AI_PROVIDER: "openai" }), true);
  assert.equal(hasAiApiKey({ ...anthropicOnly, AI_PROVIDER: "openai" }), false, "a pinned provider needs ITS key");
  assert.equal(hasAiApiKey({ ...openAiOnly, AI_PROVIDER: "anthropic" }), false);

  assert.equal(shouldFailOverToNextProvider("quota_exceeded"), true);
  assert.equal(shouldFailOverToNextProvider("auth_failed"), true);
  for (const code of ["timeout", "rate_limited", "failed", "not_configured"] as const) {
    assert.equal(shouldFailOverToNextProvider(code), false, `${code} stays with the provider that gave it`);
  }

  // 🔴 The account's real answer on 18 Oct 2026 (HTTP 429, "You have no credits remaining"). Read by its
  //    code alone it was a rate limit, and nothing failed over while every AI feature was down.
  assert.equal(isOpenAiOutOfCredit("credit_balance_exhausted", "insufficient_quota"), true, "the 18 Oct answer is out of credit");
  assert.equal(isOpenAiOutOfCredit("credit_balance_exhausted", undefined), true, "by its code alone");
  assert.equal(isOpenAiOutOfCredit(undefined, "insufficient_quota"), true, "or by its type alone");
  assert.equal(isOpenAiOutOfCredit("insufficient_quota", undefined), true, "the older answer still counts");
  assert.equal(isOpenAiOutOfCredit("rate_limit_exceeded", "requests"), false, "a real rate limit stays a rate limit");
  assert.equal(isOpenAiOutOfCredit(undefined, undefined), false);
}

function modelTests() {
  assert.equal(resolveAnthropicModel("gpt-5.4-nano", {}), ANTHROPIC_FAST_MODEL);
  assert.equal(resolveAnthropicModel("gpt-5.4-mini", {}), ANTHROPIC_FAST_MODEL);
  // 🔴 Production's text is answered by Claude, whose tier is read off the OpenAI name. A fast OpenAI name this
  //    mapping does not know is answered by the strong Claude at 20 times the price, and nothing fails.
  assert.equal(
    resolveAnthropicModel(OPENAI_FAST_MODEL, {}),
    ANTHROPIC_FAST_MODEL,
    `🔴 the fast OpenAI model (${OPENAI_FAST_MODEL}) must be answered by the fast Claude: add its name to resolveAnthropicModel`,
  );
  assert.equal(resolveAnthropicModel(OPENAI_STRONG_MODEL, {}), ANTHROPIC_STRONG_MODEL, "and the strong one by the strong Claude");
  assert.equal(resolveAnthropicModel("gpt-5.4", {}), ANTHROPIC_STRONG_MODEL);
  assert.equal(resolveAnthropicModel("gpt-5.5", {}), ANTHROPIC_STRONG_MODEL);
  assert.equal(resolveAnthropicModel("claude-opus-5-5", {}), "claude-opus-5-5", "a Claude name is left alone");
  assert.equal(resolveAnthropicModel("gpt-5.4", { ANTHROPIC_MODEL: " claude-x " }), "claude-x", "one model forced for every call");
  assert.equal(resolveAnthropicModel("gpt-5.4-nano", { ANTHROPIC_FAST_MODEL: "fast-x" }), "fast-x");
  assert.equal(resolveAnthropicModel("gpt-5.4", { ANTHROPIC_STRONG_MODEL: "strong-x" }), "strong-x");
}

function requestShapeTests() {
  const plain = buildAnthropicRequest(
    { input: "Draft a reply", instructions: "You write short emails.", maxOutputTokens: 900 },
    "claude-haiku-5-5",
  );
  assert.deepEqual(Object.keys(plain).sort(), ["max_tokens", "messages", "model", "system"], "no optional parameter is sent");
  assert.equal(plain.max_tokens, 900);
  assert.equal(plain.system, "You write short emails.");
  assert.deepEqual(plain.messages, [{ content: [{ text: "Draft a reply", type: "text" }], role: "user" }]);

  const schema = { additionalProperties: false, properties: { subject: { type: "string" } }, required: ["subject"], type: "object" };
  const withSchema = buildAnthropicRequest(
    { format: { name: "email", schema, strict: true, type: "json_schema" }, input: "x", instructions: "Base.", maxOutputTokens: 10 },
    "m",
  );
  assert.match(withSchema.system, /^Base\./);
  assert.ok(withSchema.system.includes(JSON.stringify(schema)), "the schema travels in the system prompt");
  assert.match(withSchema.system, /ONLY one JSON object/);
  assert.match(withSchema.system, /the data itself, never the schema/, "Haiku answered the signboard schema with the schema");
  assert.match(jsonInstructionFor({ type: "json_object" }) ?? "", /valid JSON object/);
  assert.equal(jsonInstructionFor({ type: "text" }), null);
  assert.equal(jsonInstructionFor(undefined), null);

  // 🔴 The caller's effort reaches Claude. Without it Claude thought at its own default while OpenAI was
  //    told "low": 3.5–3.8 s per signboard read on Haiku where low takes 2.2–2.4 s (measured 18 Oct 2026).
  assert.equal(anthropicEffortFor("low", "claude-haiku-5-5"), "low");
  assert.equal(anthropicEffortFor("minimal", "claude-sonnet-5-5"), "low");
  assert.equal(anthropicEffortFor(" Medium ", "claude-sonnet-5-5"), "medium");
  assert.equal(anthropicEffortFor("high", "claude-opus-5-5"), "high");
  assert.equal(anthropicEffortFor("xhigh", "claude-sonnet-5-5"), "high", "capped at the top level every effort model takes");
  assert.equal(anthropicEffortFor(undefined, "claude-sonnet-5-5"), null);
  assert.equal(anthropicEffortFor("turbo", "claude-sonnet-5-5"), null, "an unknown value sends nothing");
  assert.equal(anthropicEffortFor("low", "claude-haiku-4-5"), null, "Haiku 4.5 refuses effort, so it is never sent one");
  assert.equal(anthropicEffortFor("low", "m"), null);
  const withEffort = buildAnthropicRequest(
    { input: "x", instructions: "i", maxOutputTokens: 10, reasoningEffort: "medium" },
    "claude-haiku-5-5",
  );
  assert.deepEqual(withEffort.output_config, { effort: "medium" });

  // 🔴 A JSON Schema goes to Claude's own JSON outputs, and the prompt then carries no copy of it.
  const signSchema = {
    additionalProperties: false,
    properties: {
      format: { type: "string" },
      pattern: { maxLength: 40, pattern: "^[a-z]+$", type: "string" },
      signs: { items: { additionalProperties: false, properties: { email: { format: "email", type: "string" }, phone: { format: "phone", type: "string" } }, required: ["email", "phone"], type: "object" }, maxItems: 9, type: ["array", "null"] },
      score: { anyOf: [{ maximum: 100, minimum: 0, type: "integer" }, { type: "null" }] },
    },
    required: ["format", "pattern", "signs", "score"],
    strict: true,
    type: "object",
  };
  assert.deepEqual(schemaForAnthropic(signSchema), {
    additionalProperties: false,
    properties: {
      format: { type: "string" },
      pattern: { type: "string" },
      signs: { items: { additionalProperties: false, properties: { email: { format: "email", type: "string" }, phone: { type: "string" } }, required: ["email", "phone"], type: "object" }, type: ["array", "null"] },
      score: { anyOf: [{ type: "integer" }, { type: "null" }] },
    },
    required: ["format", "pattern", "signs", "score"],
    type: "object",
  }, "refused keywords are dropped at every depth; property NAMES that look like keywords are kept");
  const structured = buildAnthropicRequest(
    { format: { name: "signs", schema: signSchema, strict: true, type: "json_schema" }, input: "x", instructions: "Read signs.", maxOutputTokens: 10, reasoningEffort: "low" },
    "claude-sonnet-5-5",
  );
  assert.deepEqual(structured.output_config, { effort: "low", format: { schema: schemaForAnthropic(signSchema), type: "json_schema" } });
  assert.equal(structured.system, "Read signs.", "with JSON outputs the schema is not repeated in the prompt");
  assert.equal(anthropicOutputFormatFor({ type: "json_object" }, "claude-sonnet-5-5"), null, "json_object has no schema to constrain to");
  assert.equal(anthropicOutputFormatFor({ schema: signSchema, type: "json_schema" }, "claude-3-haiku"), null, "an older model keeps the prompt");
  const plainShape = buildAnthropicRequest(
    { format: { name: "signs", schema: signSchema, type: "json_schema" }, input: "x", instructions: "i", maxOutputTokens: 10, reasoningEffort: "low" },
    "claude-sonnet-5-5",
    { plain: true },
  );
  assert.equal(plainShape.output_config, undefined, "the plain resend carries no optional field");
  assert.ok(plainShape.system.includes(JSON.stringify(signSchema)), "and asks for the JSON in the prompt instead");
  const formatless = buildAnthropicRequest(
    { format: { name: "signs", schema: signSchema, type: "json_schema" }, input: "x", instructions: "i", maxOutputTokens: 10, reasoningEffort: "low" },
    "claude-sonnet-5-5",
    { withoutFormat: true },
  );
  assert.deepEqual(formatless.output_config, { effort: "low" }, "🔴 the format-only resend KEEPS the effort nobody refused");
  assert.ok(formatless.system.includes(JSON.stringify(signSchema)), "and asks for the JSON in the prompt instead");

  // Which resends a refusal earns: the format alone first when the refusal is about it, plain second.
  assert.deepEqual(
    resendShapesFor(CV_SCHEMA_REFUSAL, { effort: "low", format: {} }),
    ["without_format", "plain"],
    "🔴 a refused FORMAT is resent without it first, the effort kept, and plain only after that",
  );
  assert.deepEqual(resendShapesFor('{"error":{"message":"output_config.effort: not supported"}}', { effort: "low", format: {} }), ["plain"], "a refused effort goes straight to plain");
  assert.deepEqual(resendShapesFor(CV_SCHEMA_REFUSAL, { format: {} }), ["plain"], "nothing else to keep, so plain");
  assert.deepEqual(resendShapesFor('{"error":{"message":"output_config"}}', { effort: "low" }), ["plain"]);

  assert.equal(isOptionalFieldRefusal(400, '{"error":{"message":"output_config.format.schema: unsupported"}}'), true);
  // The CV reader's refusal on production, 18 Oct 2026 13:56 Cairo: it names neither field nor the bare word.
  assert.equal(isOptionalFieldRefusal(400, CV_SCHEMA_REFUSAL), true, "a schema refused for its union types is resent plain");
  assert.equal(isOptionalFieldRefusal(400, '{"error":{"message":"image exceeds 10 MB maximum"}}'), false);
  assert.equal(isOptionalFieldRefusal(429, '{"error":{"message":"output_config"}}'), false, "only a 400 is a refusal of the request's shape");

  assert.equal(isEchoedSchema(JSON.stringify(signSchema), { schema: signSchema, type: "json_schema" }), true);
  assert.equal(isEchoedSchema('{"format":"a","pattern":"b","signs":[],"score":1}', { schema: signSchema, type: "json_schema" }), false);
  assert.equal(isEchoedSchema(JSON.stringify(signSchema), { type: "json_object" }), false);

  const multimodal = buildAnthropicRequest(
    {
      input: [
        { content: [{ text: "Policy text", type: "input_text" }], role: "developer" },
        {
          content: [
            { text: "Read this CV", type: "input_text" },
            { image_url: "data:image/png;base64,AAAA", type: "input_image" },
            { file_data: "data:application/pdf;base64,BBBB", filename: "cv.pdf", type: "input_file" },
          ],
          role: "user",
        },
        { content: [{ text: "And this too", type: "input_text" }], role: "user" },
      ],
      instructions: "Extract fields.",
      maxOutputTokens: 5,
    },
    "m",
  );
  assert.equal(multimodal.system, "Extract fields.\n\nPolicy text", "developer and system items join the system prompt");
  assert.equal(multimodal.messages.length, 1, "consecutive user items merge into one turn");
  assert.deepEqual(multimodal.messages[0].content, [
    { text: "Read this CV", type: "text" },
    { source: { data: "AAAA", media_type: "image/png", type: "base64" }, type: "image" },
    { source: { data: "BBBB", media_type: "application/pdf", type: "base64" }, title: "cv.pdf", type: "document" },
    { text: "And this too", type: "text" },
  ]);

  const remoteImage = buildAnthropicRequest(
    { input: [{ content: [{ image_url: "https://example.com/a.png", type: "input_image" }], role: "user" }], instructions: "i", maxOutputTokens: 1 },
    "m",
  );
  assert.deepEqual(remoteImage.messages[0].content, [{ source: { type: "url", url: "https://example.com/a.png" }, type: "image" }]);

  // Claude reads JPEG, PNG, GIF and WebP only, and refuses a whole request whose label is anything else — so the
  // label a phone or a browser gave the upload is corrected from the image's own first bytes.
  const b64 = (bytes: number[] | string) => Buffer.from(typeof bytes === "string" ? bytes : Uint8Array.from(bytes)).toString("base64");
  const jpeg = b64([0xff, 0xd8, 0xff, 0xe0, 0, 16]);
  const png = b64([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a]);
  const webp = b64("RIFF\u0000\u0000\u0000\u0000WEBPVP8 ");
  assert.equal(anthropicImageMediaType("image/jpg", jpeg), "image/jpeg", "a phone's image/jpg goes as image/jpeg");
  assert.equal(anthropicImageMediaType("image/png", jpeg), "image/jpeg", "a JPEG labelled PNG goes as what it is");
  assert.equal(anthropicImageMediaType("image/heic", png), "image/png", "the bytes win over the label");
  assert.equal(anthropicImageMediaType("application/octet-stream", b64("GIF89a")), "image/gif");
  assert.equal(anthropicImageMediaType("image/jpeg", webp), "image/webp");
  assert.equal(anthropicImageMediaType("image/pjpeg", "AAAA"), "image/jpeg", "unreadable bytes fall back to the corrected label");
  assert.equal(anthropicImageMediaType("image/heic", b64("\u0000\u0000\u0000\u0018ftypheic")), null, "HEIC cannot be sent to Claude");
  const relabelled = buildAnthropicRequest(
    { input: [{ content: [{ image_url: `data:image/jpg;base64,${jpeg}`, type: "input_image" }], role: "user" }], instructions: "i", maxOutputTokens: 1 },
    "m",
  );
  assert.deepEqual(relabelled.messages[0].content, [{ source: { data: jpeg, media_type: "image/jpeg", type: "base64" }, type: "image" }]);
  assert.throws(
    () => buildAnthropicRequest({ input: [{ content: [{ image_url: `data:image/heic;base64,${b64("\u0000\u0000\u0000\u0018ftypheic")}`, type: "input_image" }], role: "user" }], instructions: "i", maxOutputTokens: 1 }, "m"),
    /image\/heic image \(Claude reads JPEG, PNG, GIF and WebP only\)/,
    "a HEIC photo is refused with a plain reason, never sent for Claude to reject",
  );

  assert.throws(
    () => buildAnthropicRequest({ input: [{ content: [{ type: "input_audio" }], role: "user" }], instructions: "i", maxOutputTokens: 1 }, "m"),
    AnthropicRequestError,
    "a part the adapter cannot send is refused, never dropped",
  );
  assert.throws(
    () => buildAnthropicRequest({ input: [{ content: [{ file_data: "data:text/plain;base64,QQ==", type: "input_file" }], role: "user" }], instructions: "i", maxOutputTokens: 1 }, "m"),
    AnthropicRequestError,
  );
  assert.throws(() => buildAnthropicRequest({ input: [], instructions: "i", maxOutputTokens: 1 }, "m"), AnthropicRequestError, "no user content");
  assert.throws(() => buildAnthropicRequest({ input: 42, instructions: "i", maxOutputTokens: 1 }, "m"), AnthropicRequestError);
}

function replyCleaningTests() {
  assert.equal(cleanJsonReply('{"a":1}'), '{"a":1}');
  assert.equal(cleanJsonReply('```json\n{"a":1}\n```'), '{"a":1}', "a markdown fence is stripped");
  assert.equal(cleanJsonReply('Here you go:\n{"a":{"b":2}}\nHope that helps.'), '{"a":{"b":2}}', "prose around the object is cut");
  assert.equal(cleanJsonReply("no json at all"), "no json at all", "a reply with no object is handed back for the caller to refuse");
  assert.equal(cleanJsonReply('{"a":'), '{"a":', "a truncated object is not repaired");
}

function errorCodeTests() {
  assert.equal(anthropicErrorCodeFor(401, "{}"), "auth_failed");
  assert.equal(anthropicErrorCodeFor(403, "{}"), "auth_failed");
  assert.equal(anthropicErrorCodeFor(402, "{}"), "quota_exceeded");
  assert.equal(
    anthropicErrorCodeFor(400, '{"error":{"type":"invalid_request_error","message":"Your credit balance is too low to access the Anthropic API."}}'),
    "quota_exceeded",
    "out of credit arrives as a 400 here",
  );
  assert.equal(anthropicErrorCodeFor(400, '{"error":{"message":"max_tokens is required"}}'), "failed", "an ordinary 400 is not a dead account");
  // 🔴 A workspace spend limit answers 400, not 429 (code review, 19 Oct 2026) — read as a plain failure it
  // neither failed over nor paged anyone while every call Claude answers was refused.
  assert.equal(
    anthropicErrorCodeFor(
      400,
      '{"type":"error","error":{"type":"invalid_request_error","message":"You have reached your specified API usage limits. You will regain access on 2026-11-01 at 00:00 UTC."}}',
    ),
    "quota_exceeded",
    "a spend limit reached is a dead account until it resets",
  );
  assert.equal(anthropicErrorCodeFor(429, '{"error":{"type":"rate_limit_error","message":"Number of requests exceeded"}}'), "rate_limited");
  assert.equal(anthropicErrorCodeFor(429, '{"error":{"message":"You have reached your specified API usage limits."}}'), "quota_exceeded");
  assert.equal(anthropicErrorCodeFor(529, "overloaded"), "failed");
  assert.equal(anthropicErrorCodeFor(500, ""), "failed");
}

async function callTests() {
  resetAnthropicPlainOnlyMemory();
  let seen: { body: Record<string, unknown>; headers: Record<string, string>; url: string } | null = null;
  const ok = await callAnthropicMessages({
    apiKey: TEST_KEY,
    fetchImpl: (async (url: unknown, init?: RequestInit) => {
      seen = {
        body: JSON.parse(String(init?.body)) as Record<string, unknown>,
        headers: init?.headers as Record<string, string>,
        url: String(url),
      };
      return jsonResponse(
        {
          content: [
            { text: '```json\n{"subject":', type: "text" },
            { type: "thinking" },
            { text: '"Hi"}\n```', type: "text" },
          ],
          model: "claude-sonnet-5-5-20260101",
          usage: { input_tokens: 11, output_tokens: 7 },
        },
        200,
        { "request-id": "req_123" },
      );
    }) as typeof fetch,
    format: { schema: { type: "object" }, type: "json_schema" },
    input: "hello",
    instructions: "Be brief.",
    maxOutputTokens: 100,
    maxRetries: 0,
    model: "claude-sonnet-5-5",
    timeoutMs: 5_000,
  });
  assert.equal(ok.outputText, '{"subject":"Hi"}', "text blocks join and the fenced JSON is cleaned");
  assert.equal(ok.inputTokens, 11);
  assert.equal(ok.outputTokens, 7);
  assert.equal(ok.requestId, "req_123");
  assert.equal(ok.model, "claude-sonnet-5-5-20260101");
  assert.ok(seen, "the request reached the injected fetch");
  const request = seen as unknown as { body: Record<string, unknown>; headers: Record<string, string>; url: string };
  assert.equal(request.url, ANTHROPIC_MESSAGES_URL);
  assert.equal(request.headers["x-api-key"], TEST_KEY);
  assert.equal(request.headers["anthropic-version"], "2023-06-01");
  assert.deepEqual(Object.keys(request.body).sort(), ["max_tokens", "messages", "model", "output_config", "system"]);
  assert.deepEqual(request.body.output_config, { format: { schema: { type: "object" }, type: "json_schema" } }, "the schema goes to Claude's JSON outputs");

  // 🔴 A 400 that refuses the FORMAT is answered by ONE resend without it — the effort KEPT (19 Oct 2026:
  //    dropping it too let Haiku think at its own default and run out of room on a CV) — and the pair
  //    is remembered so the next call does not pay for the refusal again.
  const sentBodies: Record<string, unknown>[] = [];
  const refusingFetch = (async (_url: unknown, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
    sentBodies.push(body);
    return (body.output_config as { format?: unknown } | undefined)?.format
      ? jsonResponse({ error: { message: "output_config.format.schema: this schema is not supported", type: "invalid_request_error" } }, 400)
      : jsonResponse({ content: [{ text: '{"subject":"Hi"}', type: "text" }] });
  }) as typeof fetch;
  const refusedCall = {
    apiKey: TEST_KEY,
    fetchImpl: refusingFetch,
    format: { name: "refused_schema", schema: { properties: { subject: { type: "string" } }, type: "object" }, type: "json_schema" },
    input: "hello",
    instructions: "Be brief.",
    maxOutputTokens: 100,
    maxRetries: 0,
    model: "claude-sonnet-5-5",
    reasoningEffort: "medium",
    timeoutMs: 5_000,
  };
  const resent = await callAnthropicMessages(refusedCall);
  assert.equal(resent.outputText, '{"subject":"Hi"}', "the format-only resend answers the call");
  assert.equal(sentBodies.length, 2);
  assert.deepEqual(sentBodies[0].output_config, { effort: "medium", format: { schema: { properties: { subject: { type: "string" } }, type: "object" }, type: "json_schema" } });
  assert.deepEqual(sentBodies[1].output_config, { effort: "medium" }, "🔴 the resend drops the format and KEEPS the effort");
  assert.match(String(sentBodies[1].system), /ONLY one JSON object/, "and asks for the JSON in the prompt");
  await callAnthropicMessages(refusedCall);
  assert.equal(sentBodies.length, 3, "the remembered pair is sent in its smaller shape straight away");
  assert.deepEqual(sentBodies[2].output_config, { effort: "medium" });
  resetAnthropicPlainOnlyMemory();

  // A refused EFFORT goes straight to plain: one resend, nothing optional left on it.
  const effortBodies: Record<string, unknown>[] = [];
  await callAnthropicMessages({
    ...refusedCall,
    fetchImpl: (async (_url: unknown, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      effortBodies.push(body);
      return body.output_config
        ? jsonResponse({ error: { message: "output_config.effort: this model does not take an effort", type: "invalid_request_error" } }, 400)
        : jsonResponse({ content: [{ text: '{"subject":"Hi"}', type: "text" }] });
    }) as typeof fetch,
  });
  assert.equal(effortBodies.length, 2, "one resend for a refused effort");
  assert.equal(effortBodies[1].output_config, undefined, "and it is plain");

  // A request refused in BOTH shapes is broken for another reason: it is not remembered.
  resetAnthropicPlainOnlyMemory();
  let refusedBoth = 0;
  await expectRequestError(
    () =>
      callAnthropicMessages({
        ...refusedCall,
        fetchImpl: (async () => {
          refusedBoth += 1;
          return jsonResponse({ error: { message: "output_config: invalid request" } }, 400);
        }) as typeof fetch,
      }),
    "failed",
  );
  assert.equal(refusedBoth, 3, "the format-only resend, then plain — at most two resends, never a loop");
  assert.ok(buildAnthropicRequest(refusedCall, "claude-sonnet-5-5").output_config, "nothing was switched off for the process");
  resetAnthropicPlainOnlyMemory();

  // 🔴 The CV reader's refusal names no field: it must still be resent plain, or every CV read fails.
  const cvBodies: Record<string, unknown>[] = [];
  const cvRead = await callAnthropicMessages({
    ...refusedCall,
    fetchImpl: (async (_url: unknown, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      cvBodies.push(body);
      return (body.output_config as { format?: unknown } | undefined)?.format
        ? new Response(CV_SCHEMA_REFUSAL, { headers: { "content-type": "application/json" }, status: 400 })
        : jsonResponse({ content: [{ text: '{"subject":"CV"}', type: "text" }] });
    }) as typeof fetch,
    format: { name: "cv_extraction", schema: { properties: { subject: { type: ["string", "null"] } }, type: "object" }, type: "json_schema" },
  });
  assert.equal(cvRead.outputText, '{"subject":"CV"}', "a schema refused for its union types still gets its answer");
  assert.equal(cvBodies.length, 2, "through one resend");
  assert.deepEqual(cvBodies[1].output_config, { effort: "medium" }, "🔴 with the effort KEPT — dropped, Haiku ran out of room on the 19 Oct 11:18 CV");
  resetAnthropicPlainOnlyMemory();

  // 🔴 Three answers that used to come back as an ordinary reply and were read as "the model found nothing".
  const answering = (reply: Record<string, unknown>, format: unknown) => () =>
    callAnthropicMessages({
      apiKey: TEST_KEY,
      fetchImpl: (async () => jsonResponse(reply)) as typeof fetch,
      format,
      input: "hello",
      instructions: "i",
      maxOutputTokens: 5,
      maxRetries: 0,
      model: "claude-haiku-5-5",
      timeoutMs: 5_000,
    });
  const echoFormat = { schema: { properties: { signs: { type: "array" } }, required: ["signs"], type: "object" }, type: "json_schema" };
  await expectRequestError(answering({ content: [], stop_reason: "refusal" }, undefined), "failed");
  await expectRequestError(answering({ content: [{ text: '{"signs":[{"te', type: "text" }], stop_reason: "max_tokens" }, echoFormat), "failed");
  await expectRequestError(answering({ content: [{ text: JSON.stringify(echoFormat.schema), type: "text" }], stop_reason: "end_turn" }, echoFormat), "failed");
  const cutPlain = await answering({ content: [{ text: "A short rep", type: "text" }], stop_reason: "max_tokens" }, undefined)();
  assert.equal(cutPlain.outputText, "A short rep", "a plain-text answer cut at max_tokens is still an answer");

  const plainText = await callAnthropicMessages({
    apiKey: TEST_KEY,
    fetchImpl: (async () => jsonResponse({ content: [{ text: "```not json```", type: "text" }] })) as typeof fetch,
    input: "hello",
    instructions: "i",
    maxOutputTokens: 5,
    maxRetries: 0,
    model: "m",
    timeoutMs: 5_000,
  });
  assert.equal(plainText.outputText, "```not json```", "a plain-text call is returned untouched");

  const failing = (status: number, body: unknown) => () =>
    callAnthropicMessages({
      apiKey: TEST_KEY,
      fetchImpl: (async () => jsonResponse(body, status)) as typeof fetch,
      input: "hello",
      instructions: "i",
      maxOutputTokens: 5,
      maxRetries: 0,
      model: "m",
      timeoutMs: 5_000,
    });
  await expectRequestError(failing(401, { error: { message: "invalid x-api-key" } }), "auth_failed");
  await expectRequestError(failing(400, { error: { message: "Your credit balance is too low to access the Anthropic API." } }), "quota_exceeded");
  await expectRequestError(failing(429, { error: { message: "slow down" } }), "rate_limited");
  await expectRequestError(failing(529, { error: { message: "Overloaded" } }), "failed");

  await expectRequestError(
    () =>
      callAnthropicMessages({
        apiKey: TEST_KEY,
        fetchImpl: (async () => {
          throw new DOMException("The operation timed out.", "TimeoutError");
        }) as typeof fetch,
        input: "hello",
        instructions: "i",
        maxOutputTokens: 5,
        maxRetries: 0,
        model: "m",
        timeoutMs: 5_000,
      }),
    "timeout",
  );

  let calls = 0;
  const retried = await callAnthropicMessages({
    apiKey: TEST_KEY,
    fetchImpl: (async () => {
      calls += 1;
      return calls === 1 ? jsonResponse({ error: { message: "busy" } }, 529) : jsonResponse({ content: [{ text: "ok", type: "text" }] });
    }) as typeof fetch,
    input: "hello",
    instructions: "i",
    maxOutputTokens: 5,
    maxRetries: 1,
    model: "m",
    timeoutMs: 5_000,
  });
  assert.equal(retried.outputText, "ok");
  assert.equal(calls, 2, "a 529 is retried once when the budget allows it");

  calls = 0;
  await expectRequestError(
    () =>
      callAnthropicMessages({
        apiKey: TEST_KEY,
        fetchImpl: (async () => {
          calls += 1;
          return jsonResponse({ error: { message: "Your credit balance is too low" } }, 429);
        }) as typeof fetch,
        input: "hello",
        instructions: "i",
        maxOutputTokens: 5,
        maxRetries: 3,
        model: "m",
        timeoutMs: 5_000,
      }),
    "quota_exceeded",
  );
  assert.equal(calls, 1, "an out-of-credit answer is never retried");

  await expectRequestError(
    () =>
      callAnthropicMessages({
        apiKey: "   ",
        fetchImpl: (async () => jsonResponse({})) as typeof fetch,
        input: "hello",
        instructions: "i",
        maxOutputTokens: 5,
        maxRetries: 0,
        model: "m",
        timeoutMs: 5_000,
      }),
    "failed",
  );

  // 🔴 A call its own caller STOPS is not a timeout. The signboard door asks two readers at once and stops
  // the one it no longer needs; read as a timeout, that stop raised "AI call failed" for a checked place.
  const waitForStop = (async (_url: unknown, init?: RequestInit) =>
    new Promise<Response>((_resolve, reject) => {
      // A real request holds the process open; `AbortSignal.timeout`'s own timer does not.
      const open = setTimeout(() => undefined, 5_000);
      init?.signal?.addEventListener("abort", () => {
        clearTimeout(open);
        reject(init.signal?.reason ?? new DOMException("stopped", "AbortError"));
      });
    })) as typeof fetch;
  const stopCall = { apiKey: TEST_KEY, fetchImpl: waitForStop, input: "hello", instructions: "i", maxOutputTokens: 5, maxRetries: 0, model: "m" };
  const stop = new AbortController();
  setTimeout(() => stop.abort(), 20);
  await assert.rejects(
    () => callAnthropicMessages({ ...stopCall, signal: stop.signal, timeoutMs: 5_000 }),
    (error: unknown) => {
      assert.ok(error instanceof AnthropicRequestError);
      assert.equal(error.code, "failed", "a stopped call is never reported as a timeout");
      assert.match(error.message, /cancelled by its caller/);
      return true;
    },
  );
  await expectRequestError(
    () => callAnthropicMessages({ ...stopCall, signal: new AbortController().signal, timeoutMs: 30 }),
    "timeout",
  );
}

function wiringTests() {
  const client = readFileSync("src/lib/ai/openai-client.ts", "utf8");
  const entry = client.slice(client.indexOf("export async function createOpenAiResponseText"));
  assert.match(
    entry,
    /planAiProviders\(process\.env, Date\.now\(\), undefined, params\.component\)/,
    "the shared entry point asks the plan which provider answers, for the calling feature (Satoslim's own key counts only for it)",
  );
  assert.match(
    entry,
    /preferAiProvider\(planAiProviders\(process\.env, Date\.now\(\), undefined, params\.component\), params\.preferProvider\)/,
    "and puts the caller's preferred provider first, inside that plan",
  );
  assert.match(
    client,
    /resolveAnthropicModel\(params\.anthropicModel\?\.trim\(\) \|\| requestedModel\)/,
    "a Claude model named by the caller is asked for by name, and ANTHROPIC_MODEL still overrides it",
  );
  assert.match(entry, /runAnthropicResponse\(legParams, requestedModel, failoverTo\)/);
  assert.match(entry, /runOpenAiResponse\(legParams, requestedModel, failoverTo\)/);
  assert.match(
    entry,
    /const failoverTo = plan\[index \+ 1\];/,
    "each leg is told which account follows it, so a failure the next one is asked to cover is not filed as an AI failure",
  );
  assert.match(
    entry,
    /failoverLegTimeoutMs\(budgetMs, Date\.now\(\) - startedAt\)[\s\S]*legParams = \{ \.\.\.params, timeoutMs: leftMs \}/,
    "the second provider is given what is left of the caller's budget, never a fresh one",
  );
  assert.match(entry, /if \(provider === "openai"\) noteOpenAiAvailable\(\);/, "an OpenAI answer ends the back-off");
  assert.match(
    entry,
    /shouldFailOverToNextProvider\(failure\.code\)\) throw failure/,
    "only a dead account fails over; any other error is thrown from the provider that gave it",
  );
  assert.match(entry, /noteOpenAiUnavailable\(\)/, "a dead OpenAI account is remembered so the next call skips it");

  const normalizer = client.slice(client.indexOf("export function normalizeOpenAiError"), client.indexOf("function openAiClient"));
  assert.match(normalizer, /const outOfCredit = isOpenAiOutOfCredit\(code, typeFrom\(error\)\);/, "out of credit is read from the code AND the type");
  assert.equal(
    normalizer.split('outOfCredit ? "quota_exceeded" : "rate_limited"').length - 1,
    2,
    "both 429 branches (the SDK's RateLimitError and a bare 429) ask it",
  );
  assert.doesNotMatch(normalizer, /code === "insufficient_quota"/, "never the code alone again");

  const anthropicRun = client.slice(client.indexOf("async function runAnthropicResponse"), client.indexOf("function normalizeAnthropicError"));
  assert.match(anthropicRun, /recordAiCall\(\{[\s\S]*status: "success"/, "an Anthropic success lands on the AI telemetry board");
  assert.match(
    anthropicRun,
    /recordAiCall\(\{[\s\S]*\.\.\.legOutcome\(normalized\.code, failoverTo, readAgain\)/,
    "an Anthropic failure raises the same alarm as an OpenAI one — and is reported as failed-over when OpenAI is asked next",
  );
  // 🔴 AN ANSWER ITS CALLER READS AGAIN IN PARTS IS NOT FILED AS A FAILURE (owner, 20 Dec 2026: "Stop the
  // false errors"). Both rows it used to write are pinned: the outcome above, and the ERROR line below,
  // which log.ts also persists to the error board.
  assert.match(
    anthropicRun,
    /const readAgain = outOfRoomReadAgain\(params, error\);\s*const normalized = normalizeAnthropicError\(error, params\.purpose, failoverTo, readAgain\);/,
    "the Claude leg asks whether its caller reads an out-of-room answer again, before it logs anything",
  );
  const anthropicNormalizer = stripComments(client.slice(client.indexOf("function normalizeAnthropicError"), client.indexOf("async function runOpenAiResponse")));
  assert.match(
    anthropicNormalizer,
    /if \(readAgain\) \{\s*logInfo\(/,
    "and logs it at INFO — never logError, whose line is also an error-board row",
  );
  assert.match(anthropicNormalizer, /event: "anthropic_out_of_room_read_again"/, "under its own event, so the log stream can still find it");
  assert.equal(
    anthropicNormalizer.indexOf("logError(") > anthropicNormalizer.indexOf("} else {"),
    true,
    "the ERROR line is only on the other branch",
  );

  // 🔴 A RESCUED LEG IS LABELLED, NOT FILED AS A FAILURE (owner, 23 Oct 2026). Both halves of the
  // mislabelling are pinned here: the telemetry row and the log line.
  assert.match(
    client,
    /function rescuedBy\(code: PhoenixOpenAiErrorCode, failoverTo: AiProviderName \| undefined\) \{\s*return failoverTo && shouldFailOverToNextProvider\(code\) \? failoverTo : undefined;/,
    "a leg counts as rescued only when there IS a next account AND the code is one that moves to it — a timeout stays a failure",
  );
  assert.match(
    client,
    /failedOverTo \? \{ failedOverTo, status: "failed_over" \} : \{ status: "error" \}/,
    "the rescued leg reports failed_over; the leg nothing follows still reports error",
  );
  assert.match(
    client,
    /event: failedOverTo \? "openai_failed_over" : "openai_request_failed"/,
    "the 520 openai_request_failed rows in the week to 23 Oct 2026 were the hourly by-design re-test: it gets its own event",
  );
  assert.match(
    client,
    /event: rescued \? "anthropic_failed_over" : "anthropic_request_failed"/,
    "and the same on the Claude leg, which fails over to OpenAI on the signboard reads",
  );
  assert.match(
    client,
    /logOpenAiError\(context, error, rescuedBy\(failure\.code, failoverTo\)\)/,
    "one log line per failure, written after the code is known — the wording depends on it",
  );
  assert.match(anthropicRun, /reasoningEffort: params\.reasoning\?\.effort \?\? "low"/, "Claude is sent the effort OpenAI is sent");
  // A call stopped by its own caller writes no failure row, logs nothing and never fails over.
  assert.match(
    anthropicRun,
    /\} catch \(error\) \{\s*if \(params\.signal\?\.aborted\) throw cancelledByCaller\(\);\s*const readAgain = outOfRoomReadAgain\(params, error\);\s*const normalized = normalizeAnthropicError/,
    "a stopped Claude call is not recorded",
  );
  assert.match(anthropicRun, /signal: params\.signal,/, "and the stop reaches the Claude request");
  const openAiRun = client.slice(client.indexOf("async function runOpenAiResponse"));
  assert.match(
    openAiRun,
    /\} catch \(error\) \{\s*if \(params\.signal\?\.aborted\) throw cancelledByCaller\(\);\s*const normalized = normalizeOpenAiError/,
    "nor a stopped OpenAI call",
  );
  assert.match(openAiRun, /\.responses\.create\(request, \{ signal: params\.signal \}\)/, "whose request gets the stop too");
  assert.match(
    entry,
    /\} catch \(error\) \{\s*if \(params\.signal\?\.aborted\) throw cancelledByCaller\(\);\s*const failure = normalizeOpenAiError/,
    "and a stopped call never moves on to the next provider",
  );

  const salesProvider = readFileSync("src/lib/sales/ai/provider.ts", "utf8");
  assert.match(
    salesProvider,
    /if \(leg\.kind === "chat" && leg\.provider\.name === "openai"\) noteOpenAiAvailable\(\);/,
    "a sales call that OpenAI answers ends the back-off too",
  );
  assert.match(
    salesProvider,
    /attempt\(leg, \{ failoverTo: next \? salesAiLegProvider\(next\) : undefined, timeoutMs \}\)/,
    "the sales loop tells each leg which account follows it, like the shared client's, and the time its budget has left",
  );
  // The three sales paths record their own rows, so each one must use the shared outcome helper or the
  // board goes back to reading a rescued OpenAI leg as a sales AI outage.
  for (const [file, body] of [
    ["src/lib/sales/ai/provider.ts", salesProvider],
    ["src/lib/sales/normalizer/ai-suggest.ts", readFileSync("src/lib/sales/normalizer/ai-suggest.ts", "utf8")],
    ["src/lib/sales/weekly/ai-verify.ts", readFileSync("src/lib/sales/weekly/ai-verify.ts", "utf8")],
  ] as const) {
    assert.doesNotMatch(
      body,
      /recordAiCall\(\{[^}]*status: "error"/,
      `${file} must report a failed leg through salesLegOutcome, never a bare status: "error"`,
    );
    assert.match(body, /salesLegOutcome\(/, `${file} must use the shared outcome helper`);
  }

  const shapeRules = readFileSync("scripts/secret-shape-rules.mjs", "utf8");
  assert.match(shapeRules, /name: "ANTHROPIC_API_KEY"/, "the new key has a shape rule before any key is pasted");
  assert.match(shapeRules, /name: "ANTHROPIC_API_KEY_2"/, "and so does the second Anthropic account's key");

  // Both callers of the Messages adapter record the first account's refusal and name the account that answered.
  for (const file of ["src/lib/ai/openai-client.ts", "src/lib/sales/ai/provider.ts"]) {
    const body = readFileSync(file, "utf8");
    assert.match(body, /onAccountFailedOver: \(refusal\) =>/, `${file} must record an account that refused and was passed over`);
    assert.match(body, /provider: refusal\.account,[\s\S]{0,80}status: "failed_over"/, `${file} must record it as failed_over, under that account`);
    assert.match(body, /provider: reply\.account,/, `${file} must bill the success row to the account that answered`);
  }
}

// 🔴 TWO ANTHROPIC ACCOUNTS (owner, 2026-10-24): OpenAI → the first Anthropic account → the second. The env
// is passed in, never read from the process, because the suite runs with production credentials.
const FIRST_KEY = "sk-ant-test-first-account-key-0001";
const BACKUP_KEY = "sk-ant-test-backup-account-key-0002";
const BOTH_ACCOUNTS = { ANTHROPIC_API_KEY: FIRST_KEY, ANTHROPIC_API_KEY_2: BACKUP_KEY };
const SATOSLIM_KEY = "sk-ant-test-satoslim-account-key-0003";
const WITH_SATOSLIM = { ...BOTH_ACCOUNTS, ANTHROPIC_API_KEY_SATOSLIM: SATOSLIM_KEY };
const CREDIT_REFUSAL = { error: { message: "Your credit balance is too low to access the Anthropic API.", type: "invalid_request_error" }, type: "error" };

function accountFetch(answers: Record<string, () => Response>) {
  const asked: string[] = [];
  const fetchImpl = (async (_url: unknown, init?: RequestInit) => {
    const key = (init?.headers as Record<string, string>)["x-api-key"];
    asked.push(key === FIRST_KEY ? "first" : key === BACKUP_KEY ? "backup" : key === SATOSLIM_KEY ? "satoslim" : "other");
    const answer = answers[key];
    if (!answer) throw new Error("a key the test did not configure was sent");
    return answer();
  }) as typeof fetch;
  return { asked, fetchImpl };
}

const claudeAnswers = () =>
  jsonResponse({ content: [{ text: "answered", type: "text" }], model: "claude-haiku-5-5", usage: { input_tokens: 3, output_tokens: 2 } });

function accountCall(fetchImpl: typeof fetch, extra: Partial<Parameters<typeof callAnthropicMessages>[0]> = {}) {
  return {
    fetchImpl,
    input: "hello",
    instructions: "Be brief.",
    maxOutputTokens: 50,
    maxRetries: 0,
    model: "claude-haiku-5-5",
    timeoutMs: 5_000,
    ...extra,
  };
}

async function secondAccountTests() {
  resetAnthropicPlainOnlyMemory();
  resetAnthropicAccountMemory();
  const names = (env: Record<string, string | undefined>, nowMs?: number) =>
    planAnthropicAccounts(env, nowMs).map((entry) => entry.account);

  assert.deepEqual(names(BOTH_ACCOUNTS), ["anthropic", "anthropic_backup"], "the first account is asked first, the second next");
  assert.deepEqual(names({ ANTHROPIC_API_KEY_2: BACKUP_KEY }), ["anthropic_backup"], "the second key alone is still an account");
  assert.equal(hasAnthropicApiKey({ ANTHROPIC_API_KEY_2: BACKUP_KEY }), true, "so Claude counts as configured with only the second key");
  assert.equal(hasAnthropicApiKey({}), false);
  assert.deepEqual(
    names({ ANTHROPIC_API_KEY: FIRST_KEY, ANTHROPIC_API_KEY_2: ` ${FIRST_KEY} ` }),
    ["anthropic"],
    "the same key pasted under both names is one account, asked once",
  );

  noteAnthropicAccountUnavailable("anthropic", 1_000);
  assert.deepEqual(names(BOTH_ACCOUNTS, 1_000), ["anthropic_backup", "anthropic"], "a refused account is asked last, never skipped");
  assert.deepEqual(
    names(BOTH_ACCOUNTS, 1_000 + ANTHROPIC_ACCOUNT_BENCH_MS),
    ["anthropic", "anthropic_backup"],
    "and first again once the bench window has passed",
  );
  resetAnthropicAccountMemory();

  // The first account out of credit: the second answers, the refusal is told once, and the next call starts there.
  for (const [status, label] of [[400, "out of credit"], [401, "a refused key"]] as const) {
    resetAnthropicAccountMemory();
    const net = accountFetch({
      [BACKUP_KEY]: claudeAnswers,
      [FIRST_KEY]: () => jsonResponse(status === 400 ? CREDIT_REFUSAL : { error: { message: "invalid x-api-key", type: "authentication_error" } }, status),
    });
    const told: unknown[] = [];
    const reply = await callAnthropicMessages(
      accountCall(net.fetchImpl, { onAccountFailedOver: ({ account, code, nextAccount }) => told.push({ account, code, nextAccount }) }),
      BOTH_ACCOUNTS,
    );
    assert.equal(reply.outputText, "answered", `${label} on the first account: the second account answers`);
    assert.equal(reply.account, "anthropic_backup", "and the reply names the account it is billed to");
    assert.deepEqual(net.asked, ["first", "backup"]);
    assert.deepEqual(
      told,
      [{ account: "anthropic", code: status === 400 ? "quota_exceeded" : "auth_failed", nextAccount: "anthropic_backup" }],
      "the first account's refusal is told once, so its own row and alarm are written",
    );
    assert.deepEqual(names(BOTH_ACCOUNTS), ["anthropic_backup", "anthropic"], "the next call goes to the second account first");
  }

  // A rate limit is not a dead account: it stays with the first, and the second is never billed for it.
  resetAnthropicAccountMemory();
  let net = accountFetch({
    [BACKUP_KEY]: claudeAnswers,
    [FIRST_KEY]: () => jsonResponse({ error: { message: "Number of requests has exceeded your rate limit", type: "rate_limit_error" } }, 429),
  });
  await assert.rejects(callAnthropicMessages(accountCall(net.fetchImpl), BOTH_ACCOUNTS), (error: unknown) => {
    assert.ok(error instanceof AnthropicRequestError);
    assert.equal(error.code, "rate_limited");
    assert.equal(error.account, "anthropic");
    return true;
  });
  assert.deepEqual(net.asked, ["first"], "a rate limit never moves the call to the second account");

  // Both accounts out of credit: the failure names the second account, the last one asked.
  resetAnthropicAccountMemory();
  net = accountFetch({ [BACKUP_KEY]: () => jsonResponse(CREDIT_REFUSAL, 400), [FIRST_KEY]: () => jsonResponse(CREDIT_REFUSAL, 400) });
  await assert.rejects(callAnthropicMessages(accountCall(net.fetchImpl), BOTH_ACCOUNTS), (error: unknown) => {
    assert.ok(error instanceof AnthropicRequestError);
    assert.equal(error.code, "quota_exceeded");
    assert.equal(error.account, "anthropic_backup", "the last refusal names the second account");
    assert.doesNotMatch(error.message, /sk-ant-/, "a key must never appear in an error message");
    return true;
  });
  assert.deepEqual(net.asked, ["first", "backup"]);

  // A pinned key asks that key and nothing else.
  resetAnthropicAccountMemory();
  net = accountFetch({ [BACKUP_KEY]: claudeAnswers, [FIRST_KEY]: () => jsonResponse(CREDIT_REFUSAL, 400) });
  await assert.rejects(callAnthropicMessages(accountCall(net.fetchImpl, { apiKey: FIRST_KEY }), BOTH_ACCOUNTS));
  assert.deepEqual(net.asked, ["first"], "a caller that pins a key is never moved to another account");

  // One account alone is never benched: with nothing to move to, it stays first.
  resetAnthropicAccountMemory();
  net = accountFetch({ [FIRST_KEY]: () => jsonResponse(CREDIT_REFUSAL, 400) });
  await assert.rejects(callAnthropicMessages(accountCall(net.fetchImpl), { ANTHROPIC_API_KEY: FIRST_KEY }));
  assert.deepEqual(names(BOTH_ACCOUNTS), ["anthropic", "anthropic_backup"], "a lone account that refused is not sent to the back");
  resetAnthropicAccountMemory();

  // 🔴 SATOSLIM'S OWN KEY (owner, 21 Dec 2026: "I will give you a key to use only in Satoslim replies"). Only the
  // Satoslim WhatsApp reader may spend it; every other feature is billed to the shared accounts and never sees it.
  const satoslimNames = (env: Record<string, string | undefined>, component?: string) =>
    planAnthropicAccounts(env, 0, component).map((entry) => entry.account);
  assert.deepEqual(
    satoslimNames(WITH_SATOSLIM, "satoslim_whatsapp"),
    ["anthropic_satoslim", "anthropic", "anthropic_backup"],
    "the Satoslim reader asks its own key first, then the shared accounts in their order",
  );
  for (const component of [undefined, "openai_client", "support_bot", "phoenix_crm_signboard", "sales_weekly_ai_verify"]) {
    assert.deepEqual(
      satoslimNames(WITH_SATOSLIM, component),
      ["anthropic", "anthropic_backup"],
      `${component ?? "no component"} never sees Satoslim's key`,
    );
  }
  const satoslimOnly = { ANTHROPIC_API_KEY_SATOSLIM: SATOSLIM_KEY };
  assert.equal(hasAnthropicApiKey(satoslimOnly), false, "Satoslim's key alone switches on no other feature");
  assert.equal(hasAnthropicApiKey(satoslimOnly, "satoslim_whatsapp"), true, "but it is enough for the Satoslim reader");
  assert.equal(hasAiApiKey(satoslimOnly), false);
  assert.equal(hasAiApiKey(satoslimOnly, "satoslim_whatsapp"), true, "so the bot's gate counts it");
  const satoslimAndOpenAi = { ...satoslimOnly, OPENAI_API_KEY: "sk-test-openai-key-0000000000" };
  assert.deepEqual(planAiProviders(satoslimAndOpenAi, 0, 0, "satoslim_whatsapp"), ["openai", "anthropic"]);
  assert.deepEqual(planAiProviders(satoslimAndOpenAi, 0, 0), ["openai"], "no other feature gains an Anthropic leg from it");
  assert.deepEqual(
    satoslimNames({ ...BOTH_ACCOUNTS, ANTHROPIC_API_KEY_SATOSLIM: ` ${FIRST_KEY} ` }, "satoslim_whatsapp"),
    ["anthropic_satoslim", "anthropic_backup"],
    "the shared first key pasted as Satoslim's is one account, asked once",
  );

  // The Satoslim key answers: nothing is billed to the shared accounts.
  resetAnthropicAccountMemory();
  net = accountFetch({ [BACKUP_KEY]: claudeAnswers, [FIRST_KEY]: claudeAnswers, [SATOSLIM_KEY]: claudeAnswers });
  let reply = await callAnthropicMessages(accountCall(net.fetchImpl, { component: "satoslim_whatsapp" }), WITH_SATOSLIM);
  assert.equal(reply.account, "anthropic_satoslim", "the reply is billed to Satoslim's account");
  assert.deepEqual(net.asked, ["satoslim"]);

  // Satoslim's key out of credit: the shared accounts carry the Satoslim call.
  resetAnthropicAccountMemory();
  net = accountFetch({ [BACKUP_KEY]: claudeAnswers, [FIRST_KEY]: claudeAnswers, [SATOSLIM_KEY]: () => jsonResponse(CREDIT_REFUSAL, 400) });
  reply = await callAnthropicMessages(accountCall(net.fetchImpl, { component: "satoslim_whatsapp" }), WITH_SATOSLIM);
  assert.equal(reply.account, "anthropic", "an empty Satoslim account moves the call to the first shared account");
  assert.deepEqual(net.asked, ["satoslim", "first"]);

  // Every other feature, even with both shared accounts refusing, never sends Satoslim's key.
  resetAnthropicAccountMemory();
  net = accountFetch({
    [BACKUP_KEY]: () => jsonResponse(CREDIT_REFUSAL, 400),
    [FIRST_KEY]: () => jsonResponse(CREDIT_REFUSAL, 400),
    [SATOSLIM_KEY]: claudeAnswers,
  });
  await assert.rejects(callAnthropicMessages(accountCall(net.fetchImpl, { component: "openai_client" }), WITH_SATOSLIM));
  assert.deepEqual(net.asked, ["first", "backup"], "🔴 Satoslim's key is never spent on another feature");

  // 🔴 THE FEATURE THAT KEY ALONE PAYS FOR (owner, 23 Dec 2026: "Yes, build it", to reading the unclear Satoslim comments
  // "paid from your Satoslim key"). No other account may be billed for it, however dead that key is.
  const everyKey = { ...WITH_SATOSLIM, OPENAI_API_KEY: "sk-test-openai-key-0000000000" };
  assert.deepEqual(satoslimNames(everyKey, "satoslim_comments"), ["anthropic_satoslim"], "🔴 one account, whatever else is set");
  assert.deepEqual(satoslimNames(BOTH_ACCOUNTS, "satoslim_comments"), [], "🔴 without that key there is no account to ask");
  for (const mode of [undefined, "anthropic", "openai"]) {
    assert.deepEqual(planAiProviders({ ...everyKey, AI_PROVIDER: mode }, 0, 0, "satoslim_comments"), ["anthropic"], `🔴 never OpenAI (AI_PROVIDER ${mode ?? "unset"})`);
  }
  assert.equal(hasAiApiKey(everyKey, "satoslim_comments"), true);
  assert.equal(hasAiApiKey({ ...BOTH_ACCOUNTS, OPENAI_API_KEY: "sk-test-openai-key-0000000000" }, "satoslim_comments"), false, "every shared key together does not switch it on");
  assert.equal(hasAnthropicApiKey(BOTH_ACCOUNTS, "satoslim_comments"), false);
  assert.equal(hasAiApiKey({ ...everyKey, AI_PROVIDER: "openai" }, "satoslim_comments"), false, "pinned to OpenAI, it is off rather than billed there");
  resetAnthropicAccountMemory();
  net = accountFetch({ [BACKUP_KEY]: claudeAnswers, [FIRST_KEY]: claudeAnswers, [SATOSLIM_KEY]: () => jsonResponse(CREDIT_REFUSAL, 400) });
  await assert.rejects(callAnthropicMessages(accountCall(net.fetchImpl, { component: "satoslim_comments" }), WITH_SATOSLIM), /credit balance/);
  assert.deepEqual(net.asked, ["satoslim"], "🔴 out of credit, it stops there: the shared accounts are never asked");
  assert.deepEqual(satoslimNames(WITH_SATOSLIM, "satoslim_whatsapp"), ["anthropic_satoslim", "anthropic", "anthropic_backup"], "and the WhatsApp bot keeps its own order");
  resetAnthropicAccountMemory();
}

// 🔴 20 Dec 2026, 13:08–13:10 Cairo (owner: "Stop the false errors"): the signboard reader's whole-photo read
// of a full doctors' board ran out of room as designed and was read again in quarters, yet every such answer
// wrote two failure rows. Only the caller that reads again may say so, and only out of room qualifies.
function outOfRoomTests() {
  const fallback = readFileSync("src/lib/ai/anthropic-fallback.ts", "utf8").match(/"(Claude ran out of room[^"]*)"/)?.[1] ?? "";
  assert.ok(fallback.length > 0, "the Claude leg still names an answer that ran out of room");
  const outOfRoom = new AnthropicRequestError("failed", fallback, { status: 200 });
  const timedOut = new AnthropicRequestError("timeout", "The Anthropic request timed out.");

  assert.equal(aiAnswerRanOutOfRoom(outOfRoom), true, "the Claude leg's own words for an answer that did not fit");
  assert.equal(aiAnswerRanOutOfRoom(timedOut), false, "a timeout is not out of room");
  for (const error of [outOfRoom, timedOut, new Error("Response incomplete: max_output_tokens"), new Error("busy")]) {
    assert.equal(
      aiAnswerRanOutOfRoom(error),
      readerRanOutOfRoom(error),
      `the door and the signboard reader agree on which answers are read again in parts: ${error.message}`,
    );
  }

  assert.equal(outOfRoomReadAgain({ outOfRoomIsReadAgain: true }, outOfRoom), true, "🔴 the caller reads it again: not a failure");
  assert.equal(outOfRoomReadAgain({}, outOfRoom), false, "a caller that does not read again keeps its failure row");
  assert.equal(outOfRoomReadAgain({ outOfRoomIsReadAgain: false }, outOfRoom), false, "nor one that says no");
  assert.equal(outOfRoomReadAgain({ outOfRoomIsReadAgain: true }, timedOut), false, "a timeout on the same read is still a lost read");

  assert.deepEqual(legOutcome("failed", "openai", true), { status: "read_again" }, "reported as read again, never as an error");
  assert.deepEqual(legOutcome("failed", "openai", false), { status: "error" }, "and without it, an error as before");
  assert.deepEqual(legOutcome("failed", undefined), { status: "error" });
  assert.deepEqual(legOutcome("quota_exceeded", "openai"), { failedOverTo: "openai", status: "failed_over" }, "a dead account still fails over");

  const reader = stripComments(readFileSync("src/lib/phoenix-crm/server/signboard-check.ts", "utf8"));
  const readSigns = reader.slice(reader.indexOf("async function readSigns("), reader.indexOf("async function readInParts("));
  assert.ok(
    readSigns.includes("outOfRoomIsReadAgain: input.partsTimeoutMs !== undefined,"),
    "the signboard reader says so exactly when the read hands a full board to the quarters",
  );
  assert.ok(
    readSigns.includes("if (input.signal?.aborted || !input.partsTimeoutMs || !readerRanOutOfRoom(error)) return null;"),
    "and the hand-over it says so for is still there",
  );
  const quarters = reader.slice(reader.indexOf("async function readInParts("));
  const quarterCallAt = quarters.indexOf("readSigns({");
  const quarterCall = quarters.slice(quarterCallAt, quarters.indexOf("})", quarterCallAt));
  assert.ok(quarterCallAt >= 0 && quarterCall.includes("jpeg: jpeg as Buffer"), "the quarters still read each part through readSigns");
  assert.ok(
    !quarterCall.includes("partsTimeoutMs") && !quarterCall.includes("outOfRoomIsReadAgain"),
    "a quarter's own read passes no partsTimeoutMs, so a quarter that runs out of room is still a failure row",
  );
}

export async function runAiProviderFailoverTests() {
  outOfRoomTests();
  planningTests();
  modelTests();
  requestShapeTests();
  replyCleaningTests();
  errorCodeTests();
  await callTests();
  await secondAccountTests();
  wiringTests();
}
