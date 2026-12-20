// Every AI call's outcome, sent to Langfuse as one trace (owner, 14 Dec 2026: "Langfuse.").
//
// WHAT IT ANSWERS: which AI features run, how often, on which account and model, how long each took, how many
// tokens each used and which failed — per feature, over days. The failure table (ai-metrics.ts) writes a row
// only when something breaks, so until now nothing anywhere showed the calls that worked.
//
// 🔴 WHAT IT NEVER SENDS: the question or the answer. Phoenix's prompts carry CVs, salaries, names and visit
// comments, so a trace holds only what `AiCallRecord` holds — the feature, a fixed purpose label, the model,
// the account, the outcome, the time taken and the token counts. `AiCallRecord` has no field for text, and
// tests/langfuse-traces.test.ts pins that the span carries nothing else.
//
// WHERE IT GOES: Langfuse's EU cloud (Frankfurt), written out below and never read from a variable — the same
// rule as an AI address, and production data stays in Europe. Its OpenTelemetry endpoint, because Langfuse
// retired its older ingestion API on 16 Nov 2026.
//
// OFF UNTIL BOTH KEYS ARE SET: LANGFUSE_SECRET_KEY and LANGFUSE_PROJECT_ID. Off in the test suite and under
// `next dev`. Best-effort by contract: nothing here throws into the call it describes or makes it wait — the
// spans are queued and sent a few seconds later in one request.
//
// A SCRIPT THAT ENDS SENDS ITS SPANS FIRST (15 Dec 2026). The batch timer never keeps a process alive, so a
// one-off script that finished inside the wait used to exit with its spans still queued: the meaning cut-off
// measurement made 30 Cloudflare calls and 9 reached Langfuse. Now a process about to end on its own sends what
// is queued and waits for the answer (`beforeExit`), and a script that ends itself — `process.exit`, or a
// top-level `await` that throws — calls `await flushAiCallTraces()` first. The live app never ends, so it
// keeps the batching unchanged.
//
// THE FREE PLAN: Langfuse Hobby includes 50,000 units a month and sells no more; one AI call is two units (its
// trace and its one observation). So each server process sends at most LANGFUSE_DAILY_ANSWER_CAP answered
// calls a Cairo day; a failed or failed-over call is always sent, because those are the ones that matter.

import type { AiCallRecord } from "@/lib/observability/ai-metrics";

/** Langfuse's EU cloud, OpenTelemetry traces. Written out, never read from a variable. */
export const LANGFUSE_TRACES_URL = "https://cloud.langfuse.com/api/public/otel/v1/traces";

/** Answered calls one process sends a Cairo day: about 21,000 a month, so 42,000 units, under the 50,000. */
export const LANGFUSE_DAILY_ANSWER_CAP = 700;
/** How long a span waits for others before the batch is sent. */
export const LANGFUSE_FLUSH_MS = 5_000;
/** The most spans one request carries. */
export const LANGFUSE_MAX_BATCH = 50;
/** A send that has not answered in this time is dropped. */
export const LANGFUSE_SEND_TIMEOUT_MS = 10_000;

export type LangfuseConfig = { secretKey: string; projectId: string; environment: string };

type Env = Record<string, string | undefined>;

/** The two keys, or null when Langfuse is not configured — the supported state until he creates the project. */
export function langfuseConfig(env: Env = process.env): LangfuseConfig | null {
  const secretKey = env.LANGFUSE_SECRET_KEY?.trim();
  const projectId = env.LANGFUSE_PROJECT_ID?.trim();
  if (!secretKey || !projectId) return null;
  // Langfuse accepts lowercase letters, digits, "-" and "_" for an environment name.
  const environment = (env.APP_ENV || env.NODE_ENV || "production").toLowerCase().replace(/[^a-z0-9_-]/g, "-");
  return { secretKey, projectId, environment };
}

/** Whether THIS process may send at all: never from the suite, never from a laptop's `next dev`. */
export function langfuseSendingAllowed(env: Env = process.env): boolean {
  if (env.PHOENIX_TEST_SUITE === "1") return false;
  if (env.NODE_ENV === "test" || env.NODE_ENV === "development") return false;
  return langfuseConfig(env) !== null;
}

/** The Cairo calendar day an instant falls on, as YYYY-MM-DD. */
export function cairoDayOf(nowMs: number): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(nowMs));
}

export type TraceCapState = { day: string; answered: number };

/**
 * Whether this call may be sent, keeping to the free plan. Pure — the caller owns the state. A failure or a
 * failed-over leg is always sent; an answered call is sent until the day's cap, and the count starts again
 * on the next Cairo day.
 */
export function takeTraceSlot(record: Pick<AiCallRecord, "status">, state: TraceCapState, nowMs: number, cap = LANGFUSE_DAILY_ANSWER_CAP): boolean {
  if (record.status !== "success") return true;
  const day = cairoDayOf(nowMs);
  if (state.day !== day) {
    state.day = day;
    state.answered = 0;
  }
  if (state.answered >= cap) return false;
  state.answered += 1;
  return true;
}

type OtlpValue = { stringValue: string } | { intValue: string } | { arrayValue: { values: { stringValue: string }[] } };
type OtlpAttribute = { key: string; value: OtlpValue };
export type OtlpSpan = {
  traceId: string;
  spanId: string;
  name: string;
  kind: number;
  startTimeUnixNano: string;
  endTimeUnixNano: string;
  attributes: OtlpAttribute[];
  status: { code: number; message?: string };
};

const text = (key: string, value: string): OtlpAttribute => ({ key, value: { stringValue: value } });
const whole = (key: string, value: number): OtlpAttribute => ({ key, value: { intValue: String(Math.round(value)) } });

function hexId(length: 32 | 16): string {
  return crypto.randomUUID().replace(/-/g, "").slice(0, length);
}

/**
 * One AI call as one OpenTelemetry span that Langfuse reads as a GENERATION. Only the fields of
 * `AiCallRecord`, named — never a prompt, an answer, a person or a request id.
 */
export function buildAiCallSpan(
  record: AiCallRecord,
  endMs: number,
  environment: string,
  ids: { traceId: string; spanId: string } = { traceId: hexId(32), spanId: hexId(16) },
): OtlpSpan {
  const latencyMs = Math.max(0, Math.round(record.latencyMs));
  const startMs = endMs - latencyMs;
  const name = `${record.component}.${record.purpose}`;
  // A leg the next account covered, or one its caller reads again in parts, is a warning — never an AI failure.
  const level = record.status === "success" ? "DEFAULT" : record.status === "failed_over" || record.status === "read_again" ? "WARNING" : "ERROR";
  const attributes: OtlpAttribute[] = [
    text("langfuse.observation.type", "generation"),
    text("langfuse.trace.name", name),
    text("langfuse.environment", environment),
    { key: "langfuse.trace.tags", value: { arrayValue: { values: [{ stringValue: record.component }, { stringValue: record.provider }] } } },
    text("gen_ai.request.model", record.model),
    text("langfuse.observation.level", level),
    text("langfuse.observation.metadata.component", record.component),
    text("langfuse.observation.metadata.purpose", record.purpose),
    text("langfuse.observation.metadata.account", record.provider),
    text("langfuse.observation.metadata.outcome", record.status),
  ];
  if (typeof record.inputTokens === "number" && Number.isFinite(record.inputTokens)) attributes.push(whole("gen_ai.usage.input_tokens", record.inputTokens));
  if (typeof record.outputTokens === "number" && Number.isFinite(record.outputTokens)) attributes.push(whole("gen_ai.usage.output_tokens", record.outputTokens));
  if (record.errorCode) attributes.push(text("langfuse.observation.metadata.error_code", record.errorCode));
  if (record.failedOverTo) attributes.push(text("langfuse.observation.metadata.failed_over_to", record.failedOverTo));

  const statusMessage = record.status === "success"
    ? undefined
    : record.status === "failed_over"
      ? `failed over to ${record.failedOverTo ?? "the next account"}: ${record.errorCode ?? "no error code"}`
      : record.status === "read_again"
        ? `ran out of room, read again in parts by its caller: ${record.errorCode ?? "no error code"}`
        : record.errorCode ?? "no error code";
  if (statusMessage) attributes.push(text("langfuse.observation.status_message", statusMessage));

  return {
    traceId: ids.traceId,
    spanId: ids.spanId,
    name,
    kind: 3, // CLIENT: Phoenix calling a provider.
    startTimeUnixNano: `${startMs}000000`,
    endTimeUnixNano: `${endMs}000000`,
    attributes,
    // OK = 1, ERROR = 2. A failed-over leg is an error of that leg, and its level above says it was covered.
    status: record.status === "success" ? { code: 1 } : { code: 2, message: statusMessage },
  };
}

/** The OTLP/HTTP JSON body for a batch of spans. */
export function buildOtlpBody(spans: OtlpSpan[]) {
  return {
    resourceSpans: [
      {
        resource: { attributes: [text("service.name", "phoenix-workforce")] },
        scopeSpans: [{ scope: { name: "phoenix-ai-door" }, spans }],
      },
    ],
  };
}

/** The request one batch is sent with. Pure, so the suite reads its address and headers without sending. */
export function buildLangfuseRequest(spans: OtlpSpan[], config: LangfuseConfig): { url: string; init: RequestInit } {
  return {
    url: LANGFUSE_TRACES_URL,
    init: {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.secretKey}`,
        "Content-Type": "application/json",
        "langfuse-project-id": config.projectId,
        // Without it Langfuse may hold directly sent spans for up to 10 minutes.
        "x-langfuse-ingestion-version": "4",
      },
      body: JSON.stringify(buildOtlpBody(spans)),
    },
  };
}

// ── The live queue ───────────────────────────────────────────────────────────────────────────────────────

const capState: TraceCapState = { day: "", answered: 0 };
let pending: OtlpSpan[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;
let warned = false;
/** Sends not yet answered, so a script can wait for them before it exits. */
const inFlight = new Set<Promise<void>>();
let exitHookInstalled = false;

function flush(config: LangfuseConfig): void {
  timer = null;
  while (pending.length > 0) {
    const batch = pending.slice(0, LANGFUSE_MAX_BATCH);
    pending = pending.slice(LANGFUSE_MAX_BATCH);
    const { url, init } = buildLangfuseRequest(batch, config);
    const send: Promise<void> = fetch(url, { ...init, signal: AbortSignal.timeout(LANGFUSE_SEND_TIMEOUT_MS) })
      .then((response) => {
        // One warning a process, never a row in the error table: a tracing outage is not a Phoenix error,
        // and the first refusal (a wrong key) says everything the next thousand would.
        if (!response.ok && !warned) {
          warned = true;
          console.warn(`[langfuse] traces refused: HTTP ${response.status}`);
        }
      })
      .catch(() => {
        // Best-effort by contract: a lost trace costs nothing but the trace.
      })
      .finally(() => {
        inFlight.delete(send);
      });
    inFlight.add(send);
  }
}

/**
 * Send every queued span now and wait until each send has answered or timed out (at most
 * LANGFUSE_SEND_TIMEOUT_MS). Never throws. A script calls it before `process.exit`; the live app never needs to.
 */
export async function flushAiCallTraces(): Promise<void> {
  try {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    if (pending.length > 0) {
      const config = langfuseConfig();
      if (config) flush(config);
      else pending = [];
    }
    await Promise.allSettled([...inFlight]);
  } catch {
    // Best-effort by contract.
  }
}

/**
 * A process that is about to end on its own (its work is done and only the unref'd batch timer is left) sends
 * what is queued first. The send keeps the process alive until Langfuse answers; then the queue is empty and
 * the process ends. `beforeExit` never fires for `process.exit` or a crash — those call flushAiCallTraces().
 */
function installExitFlush(): void {
  if (exitHookInstalled) return;
  exitHookInstalled = true;
  if (typeof process === "undefined" || typeof process.on !== "function") return;
  process.on("beforeExit", () => {
    if (pending.length > 0) void flushAiCallTraces();
  });
}

/** Queue one call's trace. Never throws, never awaited, never delays the call it describes. */
export function sendAiCallTrace(record: AiCallRecord, nowMs: number = Date.now()): void {
  try {
    if (!langfuseSendingAllowed()) return;
    const config = langfuseConfig();
    if (!config) return;
    if (!takeTraceSlot(record, capState, nowMs)) return;
    pending.push(buildAiCallSpan(record, nowMs, config.environment));
    installExitFlush();
    if (pending.length >= LANGFUSE_MAX_BATCH) {
      if (timer) clearTimeout(timer);
      flush(config);
      return;
    }
    if (!timer) {
      timer = setTimeout(() => flush(config), LANGFUSE_FLUSH_MS);
      // A waiting batch never keeps a process alive that is otherwise finished.
      timer.unref?.();
    }
  } catch {
    // Best-effort by contract.
  }
}
