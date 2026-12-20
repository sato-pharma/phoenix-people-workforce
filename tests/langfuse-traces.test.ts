import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";

import { embeddingInputTokens } from "../src/lib/ai/openai-client.ts";
import { dispatchAiCall, type AiCallRecord, type AiCallSinks, type AiCallState } from "../src/lib/observability/ai-metrics.ts";
import {
  buildAiCallSpan,
  buildLangfuseRequest,
  cairoDayOf,
  LANGFUSE_DAILY_ANSWER_CAP,
  LANGFUSE_TRACES_URL,
  langfuseConfig,
  langfuseSendingAllowed,
  takeTraceSlot,
  type TraceCapState,
} from "../src/lib/observability/langfuse-traces.ts";

// Every AI call's outcome goes to Langfuse as one trace (owner, 14 Dec 2026: "Langfuse.") — the feature, the
// model, the account, the outcome, the time and the tokens, and never the question or the answer.
export function runLangfuseTracesTests() {
  const keys = { LANGFUSE_SECRET_KEY: "sk-lf-test", LANGFUSE_PROJECT_ID: "proj-test", APP_ENV: "production", NODE_ENV: "production" };

  // --- off until both keys are set, and never from the suite or a laptop ------------------------------------
  assert.equal(langfuseConfig({}), null, "no keys is the supported state until the project exists");
  assert.equal(langfuseConfig({ LANGFUSE_SECRET_KEY: "sk-lf-test" }), null, "a secret key alone sends nothing");
  assert.equal(langfuseConfig({ LANGFUSE_PROJECT_ID: "proj-test" }), null, "a project alone sends nothing");
  assert.deepEqual(langfuseConfig(keys), { secretKey: "sk-lf-test", projectId: "proj-test", environment: "production" });
  assert.equal(langfuseConfig({ ...keys, APP_ENV: "Staging Box" })?.environment, "staging-box", "Langfuse's environment name charset");
  assert.equal(langfuseSendingAllowed(keys), true);
  assert.equal(langfuseSendingAllowed({ ...keys, PHOENIX_TEST_SUITE: "1" }), false, "the suite holds production credentials and must never send");
  assert.equal(langfuseSendingAllowed({ ...keys, NODE_ENV: "development" }), false, "a laptop's next dev points at production and must not fill the free plan");
  assert.equal(langfuseSendingAllowed({ ...keys, NODE_ENV: "test" }), false);

  // --- the address is Langfuse's EU cloud, written out ------------------------------------------------------
  assert.equal(LANGFUSE_TRACES_URL, "https://cloud.langfuse.com/api/public/otel/v1/traces", "EU (Frankfurt): production data stays in Europe");
  const source = readFileSync("src/lib/observability/langfuse-traces.ts", "utf8");
  assert.doesNotMatch(source, /env\.\w*(HOST|URL|BASE)/, "no variable can move the traces to another host");

  // --- one span, and nothing but the record's own fields -----------------------------------------------------
  const answered: AiCallRecord = {
    component: "phoenix_crm_signboard",
    provider: "openai",
    purpose: "signboard_read",
    model: "gpt-5.4-nano",
    status: "success",
    latencyMs: 1_250,
    inputTokens: 812,
    outputTokens: 64,
  };
  const span = buildAiCallSpan(answered, 1_700_000_000_000, "production", { traceId: "a".repeat(32), spanId: "b".repeat(16) });
  assert.equal(span.name, "phoenix_crm_signboard.signboard_read");
  assert.equal(span.endTimeUnixNano, "1700000000000000000");
  assert.equal(span.startTimeUnixNano, "1699999998750000000", "the call began its latency before it was recorded");
  assert.deepEqual(span.status, { code: 1 });
  const attr = (key: string) => span.attributes.find((entry) => entry.key === key)?.value;
  assert.deepEqual(attr("langfuse.observation.type"), { stringValue: "generation" }, "Langfuse reads it as a model call");
  assert.deepEqual(attr("gen_ai.request.model"), { stringValue: "gpt-5.4-nano" });
  assert.deepEqual(attr("gen_ai.usage.input_tokens"), { intValue: "812" });
  assert.deepEqual(attr("gen_ai.usage.output_tokens"), { intValue: "64" });
  assert.deepEqual(attr("langfuse.observation.level"), { stringValue: "DEFAULT" });
  assert.deepEqual(attr("langfuse.observation.metadata.account"), { stringValue: "openai" });

  // 🔴 The list of what leaves Phoenix. A new key here is a decision about what a third party receives —
  // never a prompt, an answer, a person or a request id. Widening it means widening this list on purpose.
  const ALLOWED = new Set([
    "langfuse.observation.type",
    "langfuse.trace.name",
    "langfuse.environment",
    "langfuse.trace.tags",
    "gen_ai.request.model",
    "gen_ai.usage.input_tokens",
    "gen_ai.usage.output_tokens",
    "langfuse.observation.level",
    "langfuse.observation.status_message",
    "langfuse.observation.metadata.component",
    "langfuse.observation.metadata.purpose",
    "langfuse.observation.metadata.account",
    "langfuse.observation.metadata.outcome",
    "langfuse.observation.metadata.error_code",
    "langfuse.observation.metadata.failed_over_to",
  ]);
  const failed: AiCallRecord = { ...answered, status: "error", errorCode: "quota_exceeded", inputTokens: undefined, outputTokens: undefined };
  const rescued: AiCallRecord = { ...answered, status: "failed_over", errorCode: "auth_failed", failedOverTo: "anthropic" };
  for (const record of [answered, failed, rescued]) {
    for (const entry of buildAiCallSpan(record, 1_700_000_000_000, "production").attributes) {
      assert.ok(ALLOWED.has(entry.key), `${entry.key} would leave Phoenix — add it to the allowed list only on purpose`);
    }
  }

  const failedSpan = buildAiCallSpan(failed, 1_700_000_000_000, "production");
  assert.deepEqual(failedSpan.status, { code: 2, message: "quota_exceeded" });
  assert.ok(!failedSpan.attributes.some((entry) => entry.key.startsWith("gen_ai.usage")), "a count the provider did not report is left out, never sent as zero");
  assert.deepEqual(failedSpan.attributes.find((entry) => entry.key === "langfuse.observation.level")?.value, { stringValue: "ERROR" });
  const rescuedSpan = buildAiCallSpan(rescued, 1_700_000_000_000, "production");
  assert.deepEqual(rescuedSpan.attributes.find((entry) => entry.key === "langfuse.observation.level")?.value, { stringValue: "WARNING" }, "a leg the next account covered is a warning, never an AI failure");
  assert.match(String(rescuedSpan.status.message), /failed over to anthropic/);
  const readAgainSpan = buildAiCallSpan({ ...answered, status: "read_again", errorCode: "failed" }, 1_700_000_000_000, "production");
  assert.deepEqual(
    readAgainSpan.attributes.find((entry) => entry.key === "langfuse.observation.level")?.value,
    { stringValue: "WARNING" },
    "an answer its caller reads again in parts is a warning, never an AI failure (20 Dec 2026)",
  );
  assert.match(String(readAgainSpan.status.message), /read again in parts/);
  assert.match(buildAiCallSpan(answered, 0, "production").traceId, /^[0-9a-f]{32}$/, "an OpenTelemetry trace id is 32 hex characters");
  assert.match(buildAiCallSpan(answered, 0, "production").spanId, /^[0-9a-f]{16}$/);

  // --- the request ------------------------------------------------------------------------------------------
  const config = langfuseConfig(keys);
  assert.ok(config);
  const { url, init } = buildLangfuseRequest([span], config);
  assert.equal(url, LANGFUSE_TRACES_URL);
  const headers = init.headers as Record<string, string>;
  assert.equal(headers.Authorization, "Bearer sk-lf-test");
  assert.equal(headers["langfuse-project-id"], "proj-test");
  assert.equal(headers["x-langfuse-ingestion-version"], "4", "or Langfuse may hold the spans for ten minutes");
  const body = JSON.parse(String(init.body));
  assert.equal(body.resourceSpans[0].scopeSpans[0].spans.length, 1);

  // --- the free plan: answered calls are capped a Cairo day, failures never --------------------------------
  assert.ok(LANGFUSE_DAILY_ANSWER_CAP * 2 * 31 < 50_000, "a month of the cap, two units a call, stays under Hobby's 50,000 units");
  const state: TraceCapState = { day: "", answered: 0 };
  const noon = Date.parse("2026-12-14T10:00:00Z");
  assert.equal(takeTraceSlot(answered, state, noon, 2), true);
  assert.equal(takeTraceSlot(answered, state, noon, 2), true);
  assert.equal(takeTraceSlot(answered, state, noon, 2), false, "the day's answered calls are used up");
  assert.equal(takeTraceSlot(failed, state, noon, 2), true, "a failure is always sent");
  assert.equal(takeTraceSlot(rescued, state, noon, 2), true, "a failed-over leg is always sent");
  // 23:30 Cairo on 14 Dec is 21:30 UTC; 00:30 Cairo on 15 Dec is 22:30 UTC — the count starts again at Cairo midnight.
  assert.equal(cairoDayOf(Date.parse("2026-12-14T21:30:00Z")), "2026-12-14");
  assert.equal(cairoDayOf(Date.parse("2026-12-14T22:30:00Z")), "2026-12-15");
  assert.equal(takeTraceSlot(answered, state, Date.parse("2026-12-14T22:30:00Z"), 2), true, "a new Cairo day, a new count");

  // --- every call reaches the trace, the answered ones included -----------------------------------------------
  // A success returns before any row is written, so the trace must be taken BEFORE that return.
  const traced: string[] = [];
  const sinks: AiCallSinks = {
    askAnswering: () => undefined,
    pageAlarm: () => undefined,
    writeRow: () => undefined,
    traceCall: (record) => traced.push(record.status),
  };
  const aiState: AiCallState = { answeringChecked: new Set(), lastReportedAt: new Map(), refusedSinceCheck: new Set() };
  dispatchAiCall(answered, sinks, aiState, 1_000);
  dispatchAiCall(failed, sinks, aiState, 2_000);
  dispatchAiCall(failed, sinks, aiState, 3_000);
  assert.deepEqual(traced, ["success", "error", "error"], "every call is traced, and the failure-row throttle does not thin the traces");
  const metrics = readFileSync("src/lib/observability/ai-metrics.ts", "utf8");
  assert.ok(metrics.includes("traceCall: (record) => sendAiCallTrace(record)"), "the live recorder sends to Langfuse");

  // --- an embedding call carries the tokens it read, or Langfuse prices it at $0 (15 Dec 2026) --------------
  assert.equal(embeddingInputTokens({ prompt_tokens: 412, total_tokens: 412 }), 412);
  assert.equal(embeddingInputTokens(undefined), undefined, "no usage reported is left out, never a zero");
  assert.equal(embeddingInputTokens({ prompt_tokens: Number.NaN }), undefined);
  assert.equal(embeddingInputTokens({ prompt_tokens: -3 }), undefined);
  const client = readFileSync("src/lib/ai/openai-client.ts", "utf8");
  const embeddings = client.slice(client.indexOf("export async function createOpenAiEmbeddings"));
  const success = embeddings.slice(0, embeddings.indexOf('status: "success"'));
  assert.ok(
    success.includes("inputTokens: embeddingInputTokens(response.usage)"),
    "the embedding success record passes OpenAI's token count to the trace",
  );

  // --- a script that ends sends its spans first (15 Dec 2026) ---------------------------------------------------
  // The batch timer never keeps a process alive, so a script that finished inside the wait exited with its spans
  // still queued: the meaning cut-off measurement made 30 Cloudflare calls and 9 reached Langfuse. Each case runs
  // a real child process against the real module, with fetch replaced before anything is sent — nothing leaves.
  const childEnv = {
    PATH: process.env.PATH,
    SystemRoot: process.env.SystemRoot,
    LANGFUSE_SECRET_KEY: "sk-lf-test",
    LANGFUSE_PROJECT_ID: "proj-test",
    NODE_ENV: "production" as const,
    APP_ENV: "script-exit-test",
  };
  const runChild = (body: string) => {
    const code = [
      'import { writeSync } from "node:fs";',
      "globalThis.fetch = (url, init) => {",
      "  const spans = JSON.parse(String(init.body)).resourceSpans[0].scopeSpans[0].spans.length;",
      "  writeSync(1, `sent ${spans} to ${url}\\n`);",
      // A real send keeps the process alive until it answers; so does this one.
      "  return new Promise((done) => setTimeout(() => { writeSync(1, 'answered\\n'); done(new Response(null, { status: 200 })); }, 150));",
      "};",
      'const traces = await import("./src/lib/observability/langfuse-traces.ts");',
      'const record = { component: "cv_meaning_search", provider: "cloudflare", purpose: "cv_meaning_floor_measure", model: "@cf/baai/bge-m3", status: "success", latencyMs: 200 };',
      body,
    ].join("\n");
    const result = spawnSync(process.execPath, ["--experimental-strip-types", "--input-type=module", "-e", code], {
      encoding: "utf8",
      env: childEnv,
      timeout: 30_000,
    });
    assert.equal(result.status, 0, `the child script failed: ${result.stderr}`);
    return result.stdout;
  };

  const naturalEnd = runChild("traces.sendAiCallTrace(record); traces.sendAiCallTrace(record); traces.sendAiCallTrace(record);");
  assert.match(naturalEnd, /^sent 3 to https:\/\/cloud\.langfuse\.com\//m, "a script that ends on its own sends every queued span before it exits, not 5 seconds later into nothing");
  assert.match(naturalEnd, /^answered$/m, "and stays alive until Langfuse has answered");
  assert.equal(naturalEnd.match(/^sent /gm)?.length, 1, "one request for the batch, not one a span");

  const endsItself = runChild("traces.sendAiCallTrace({ ...record, status: 'error', errorCode: 'http_400' }); traces.sendAiCallTrace(record); await traces.flushAiCallTraces(); process.exit(0);");
  assert.match(endsItself, /^sent 2 to /m, "flushAiCallTraces sends the queue at once, a refused call's span included");
  assert.match(endsItself, /^answered$/m, "and waits for the answer, so a process.exit straight after it loses nothing");

  const nothingQueued = runChild("await traces.flushAiCallTraces(); process.exit(0);");
  assert.doesNotMatch(nothingQueued, /sent/, "an empty queue sends nothing");

  // The two scripts that end on a top-level await, which a throw ends without beforeExit, flush in a finally.
  for (const script of ["scripts/cv-meaning-backfill.ts", "scripts/recruitment-reread-legacy-schema-cvs.ts"]) {
    const scriptSource = readFileSync(script, "utf8");
    assert.match(scriptSource, /\} finally \{\s*await flushAiCallTraces\(\);\s*\}\s*$/, `${script} sends its traces before it ends, a crash included`);
  }
}
