import OpenAI from "openai";

import {
  AnthropicRequestError,
  callAnthropicMessages,
  hasAnthropicApiKey,
  paidByItsOwnKeyAlone,
  resolveAnthropicModel,
} from "@/lib/ai/anthropic-fallback";
import { aiProviderLabel, recordAiCall, type AiCallComponent, type AiCallProvider, type AiCallRecord } from "@/lib/observability/ai-metrics";
import { logError, logInfo } from "@/lib/observability/log";

type OpenAiEnv = Record<string, string | undefined>;
type ResponseCreateInput = Parameters<OpenAI["responses"]["create"]>[0];

// The cheap tier, named after the TIER rather than after one of its consumers. It stopped being
// only the email default on 2026-08-27: CV extraction's text route reads on it too, and a constant
// called "email" is not something recruitment should have to import to say "the cheap model".
// $0.10/$0.50 per million input/output tokens (read 15 Dec 2026), against gpt-5.4's $2.50/$15.00.
//
// 🔴 EVERY FEATURE READS THIS NAME, NONE SPELLS THE MODEL ITSELF (owner, 15 Dec 2026: "replace the retiring
// OpenAI models with GPT-6 Luna"). Six features had the old name written out, and OpenAI closes three of the
// names Phoenix used: gpt-4o and gpt-4o-mini on 14 Jan 2027, gpt-5.4-nano on 1 Apr 2027. The next change is
// this one line — plus `resolveAnthropicModel`, which must know the new name as the FAST tier.
export const OPENAI_FAST_MODEL = "gpt-6-luna";
export const OPENAI_EMAIL_DEFAULT_MODEL = OPENAI_FAST_MODEL;
export const OPENAI_EMAIL_TIMEOUT_MS = 25_000;
export const OPENAI_MAX_RETRIES = 1;
export const OPENAI_ROUTE_BUDGET_MS = 60_000;
const OPENAI_EMAIL_MAX_OUTPUT_TOKENS = 4_096;

// Deliberately its OWN tier, not the email fast default: parsing a CEO's free-
// text payroll instructions (resolving names against a 100+ person roster,
// splitting compound clauses, inferring intent) is a much harder task than
// drafting a short email, and this call happens a handful of times per
// payroll run — not per-email volume — so accuracy is worth far more than
// speed/cost here.
// The strong tier, named after the TIER for the reason the fast constant above gives: the nightly
// signboard reader is not a copilot and should not have to import a copilot constant to say "the
// model that can actually read a faded board".
export const OPENAI_STRONG_MODEL = "gpt-5.4";
export const OPENAI_COPILOT_DEFAULT_MODEL = OPENAI_STRONG_MODEL;

export function resolveOpenAiCopilotModel(env: OpenAiEnv = process.env) {
  return env.OPENAI_COPILOT_MODEL?.trim() || env.OPENAI_MODEL?.trim() || OPENAI_COPILOT_DEFAULT_MODEL;
}

export type PhoenixOpenAiErrorCode =
  | "auth_failed"
  | "failed"
  | "not_configured"
  | "quota_exceeded"
  | "rate_limited"
  | "timeout";

export class PhoenixOpenAiError extends Error {
  code: PhoenixOpenAiErrorCode;
  requestId?: string;
  status?: number;

  constructor(
    code: PhoenixOpenAiErrorCode,
    message: string,
    options: { requestId?: string; status?: number } = {},
  ) {
    super(message);
    this.name = "PhoenixOpenAiError";
    this.code = code;
    this.requestId = options.requestId;
    this.status = options.status;
  }
}

export function resolveOpenAiEmailModel(env: OpenAiEnv = process.env) {
  return env.OPENAI_EMAIL_MODEL?.trim() || env.OPENAI_MODEL?.trim() || OPENAI_EMAIL_DEFAULT_MODEL;
}

export function hasOpenAiApiKey(env: OpenAiEnv = process.env) {
  return Boolean(env.OPENAI_API_KEY?.trim());
}

// Which provider answers. `AI_PROVIDER=openai|anthropic` pins one; anything else (or unset) is "auto":
// OpenAI first, Anthropic as the second resort once OpenAI says its account is dead.
export type AiProviderMode = "anthropic" | "auto" | "openai";
export type AiProviderName = "anthropic" | "openai";

export function resolveAiProviderMode(env: OpenAiEnv = process.env): AiProviderMode {
  const raw = env.AI_PROVIDER?.trim().toLowerCase();
  return raw === "openai" || raw === "anthropic" ? raw : "auto";
}

/**
 * Whether ANY AI provider is configured — the gate every feature asks before it offers AI. This is the
 * answer to "is AI available", which `hasOpenAiApiKey` stopped being the day Anthropic became a second
 * provider (2026-10-18): a feature gated on the OpenAI key alone would have switched itself off with
 * a perfectly good Anthropic key sitting beside it. A feature with an Anthropic key of its own (Satoslim's
 * WhatsApp reader, `component` "satoslim_whatsapp") counts that key too; no other feature does. One that only its
 * own key may pay for ("satoslim_comments") counts nothing else, so `AI_PROVIDER=openai` leaves it without any.
 */
export function hasAiApiKey(env: OpenAiEnv = process.env, component?: string) {
  const mode = resolveAiProviderMode(env);
  if (paidByItsOwnKeyAlone(component)) return mode !== "openai" && hasAnthropicApiKey(env, component);
  if (mode === "openai") return hasOpenAiApiKey(env);
  if (mode === "anthropic") return hasAnthropicApiKey(env, component);
  return hasOpenAiApiKey(env) || hasAnthropicApiKey(env, component);
}

// OpenAI answering "out of credit" or "bad key" does not heal on its own, so once it has said so the
// next calls go straight to Anthropic instead of each paying for a failed OpenAI round trip first. The
// window is per process and starts at ten minutes, so a top-up is noticed with no deploy.
//
// 🔴 IT DOUBLES WHILE THE ACCOUNT STAYS DEAD (10, 20, 40, then 60 minutes), AND ONE ANSWER FROM OPENAI
// RESETS IT. On 18 Oct 2026 the fixed ten minutes meant each process walked back into the dead account
// six times an hour: 12 of the 13 AI error rows after the failover went live were that re-test, each one
// a user waiting 1.2–2.4 s (the SDK retries the 429 once) — 6.1 s on a CV — before Claude answered.
export const OPENAI_UNAVAILABLE_WINDOW_MS = 10 * 60_000;
export const OPENAI_UNAVAILABLE_MAX_WINDOW_MS = 60 * 60_000;
let openAiUnavailableUntilMs = 0;
let openAiUnavailableStreak = 0;

/** How long OpenAI is skipped after its `streak`-th consecutive dead answer. */
export function openAiUnavailableWindowMs(streak: number) {
  return Math.min(OPENAI_UNAVAILABLE_MAX_WINDOW_MS, OPENAI_UNAVAILABLE_WINDOW_MS * 2 ** Math.max(0, streak - 1));
}

export function noteOpenAiUnavailable(nowMs = Date.now()) {
  // Only an answer from AFTER the window counts as a new strike: four reads in flight when it closed
  // fail together, and must not jump straight to the longest wait.
  if (nowMs >= openAiUnavailableUntilMs) openAiUnavailableStreak += 1;
  openAiUnavailableUntilMs = nowMs + openAiUnavailableWindowMs(openAiUnavailableStreak);
}

/** OpenAI answered: the account is alive, so the next dead answer starts the wait from ten minutes again. */
export function noteOpenAiAvailable() {
  openAiUnavailableStreak = 0;
  openAiUnavailableUntilMs = 0;
}

export function resetOpenAiAvailability() {
  noteOpenAiAvailable();
}

// Read by the sales AI paths (src/lib/sales/ai/provider.ts), which make their own raw calls but share this
// memory: once any caller has learned OpenAI's account is dead, every other caller skips the doomed attempt.
export function isOpenAiUnavailable(nowMs = Date.now()) {
  return nowMs < openAiUnavailableUntilMs;
}

/**
 * The providers to try, in order. Only an environment with BOTH keys ever gets a second entry.
 *
 * 🔴 `AI_PROVIDER=anthropic` KEEPS CLAUDE FIRST AND OPENAI AS ITS BACKUP (owner, 21 Dec 2026, "OpenAI takes
 * over"). That day both Anthropic keys were one organization out of credit and every AI feature stopped from
 * 02:25 Cairo, while the pin left OpenAI unasked. Now OpenAI is the second leg, asked only when Claude's account
 * refuses (`shouldFailOverToNextProvider`: credit or key) — never first, and skipped while its own back-off
 * window says it is dead too. With no Anthropic key the pin stays Claude alone, so "not configured" still says so.
 *
 * 🔴 A FEATURE ITS OWN ANTHROPIC KEY ALONE PAYS FOR IS NEVER OFFERED TO OPENAI, whatever the pin or the back-off says.
 */
export function planAiProviders(
  env: OpenAiEnv = process.env,
  nowMs = Date.now(),
  unavailableUntilMs = openAiUnavailableUntilMs,
  component?: string,
): AiProviderName[] {
  if (paidByItsOwnKeyAlone(component)) return ["anthropic"];
  const mode = resolveAiProviderMode(env);
  if (mode === "openai") return ["openai"];
  const openAi = hasOpenAiApiKey(env);
  const anthropic = hasAnthropicApiKey(env, component);
  if (mode === "anthropic") {
    return anthropic && openAi && nowMs >= unavailableUntilMs ? ["anthropic", "openai"] : ["anthropic"];
  }
  if (!anthropic) return ["openai"];
  if (!openAi) return ["anthropic"];
  return nowMs < unavailableUntilMs ? ["anthropic", "openai"] : ["openai", "anthropic"];
}

/**
 * The plan with `prefer` moved to the front — the caller that measured one provider reading its own
 * task better (the signboard reader, 2026-10-18). A pin or a missing key leaves the plan one entry
 * long, and no preference adds the provider it left out. Under `AI_PROVIDER=anthropic` OpenAI is the
 * backup only, so a preference for it never moves it in front of Claude.
 */
export function preferAiProvider(
  plan: AiProviderName[],
  prefer?: AiProviderName,
  mode: AiProviderMode = resolveAiProviderMode(),
): AiProviderName[] {
  if (!prefer || plan[0] === prefer || !plan.includes(prefer)) return plan;
  if (mode === "anthropic" && prefer === "openai") return plan;
  return [prefer, ...plan.filter((provider) => provider !== prefer)];
}

// The two failures that mean the ACCOUNT is dead — a retry, a wait or another model would not help, but
// another provider would. A timeout or a rate limit stays with the provider that gave it.
export function shouldFailOverToNextProvider(code: PhoenixOpenAiErrorCode) {
  return code === "quota_exceeded" || code === "auth_failed";
}

export function sanitizeOpenAiLogMessage(message: string) {
  return message
    .replace(/sk-[a-zA-Z0-9_-]{8,}/g, "sk-***")
    .replace(/Bearer\s+[^\s"'`]+/gi, "Bearer ***");
}

function requestIdFrom(error: unknown) {
  return typeof error === "object" && error !== null && "request_id" in error
    ? String((error as { request_id?: unknown }).request_id ?? "")
    : undefined;
}

function statusFrom(error: unknown) {
  return typeof error === "object" && error !== null && "status" in error
    ? Number((error as { status?: unknown }).status)
    : undefined;
}

function codeFrom(error: unknown) {
  return typeof error === "object" && error !== null && "code" in error
    ? String((error as { code?: unknown }).code ?? "")
    : undefined;
}

function typeFrom(error: unknown) {
  return typeof error === "object" && error !== null && "type" in error
    ? String((error as { type?: unknown }).type ?? "")
    : undefined;
}

// 🔴 OUT OF CREDIT IS NOT ALWAYS `code: "insufficient_quota"`. On 18 Oct 2026 the account answered
// every completion with HTTP 429, `code: "credit_balance_exhausted"` and `type: "insufficient_quota"`
// ("You have no credits remaining"). Read by its code alone that was a plain rate limit, so nothing
// failed over to Anthropic and the out-of-credit alarm stayed quiet while every AI feature was down.
export function isOpenAiOutOfCredit(code: string | undefined, type: string | undefined) {
  return code === "insufficient_quota" || code === "credit_balance_exhausted" || type === "insufficient_quota";
}

function messageFrom(error: unknown) {
  return error instanceof Error ? error.message : "unknown OpenAI error";
}

/**
 * Whether this failure is handed to another account, which is what decides how it is REPORTED.
 *
 * 🔴 A LEG THE NEXT PROVIDER IS ASKED FOR IS NOT AN AI FAILURE. Before 23 Oct 2026 every leg reported
 * `error`, so a dead OpenAI account wrote 520 `openai_request_failed` rows in seven days — the deliberate
 * hourly re-test — and 21 "account out of credit" rows against CV extraction while Claude answered all 58
 * reads. Both read as an outage. `failedOverTo` is set only when there IS a next provider AND the code is
 * one that moves to it.
 */
function rescuedBy(code: PhoenixOpenAiErrorCode, failoverTo: AiProviderName | undefined) {
  return failoverTo && shouldFailOverToNextProvider(code) ? failoverTo : undefined;
}

/** Did the answer stop because it did not fit? The Claude leg's own words for it (anthropic-fallback.ts). */
export function aiAnswerRanOutOfRoom(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error ?? "");
  return /max_tokens|max_output_tokens/i.test(message);
}

/**
 * Whether this failed leg is one its caller reads again in parts — the one failure that is reported as
 * `read_again`, with no failure row and no error line. Both halves are needed: the caller must have said it
 * reads again, AND the answer must have run out of room. A timeout on the same read is still a lost read.
 */
export function outOfRoomReadAgain(params: Pick<CreateResponseTextParams, "outOfRoomIsReadAgain">, error: unknown): boolean {
  return params.outOfRoomIsReadAgain === true && aiAnswerRanOutOfRoom(error);
}

/**
 * The outcome fields `recordAiCall` takes for a failed leg: a rescued one is `failed_over`, never `error`,
 * and one its caller reads again in parts is `read_again`. Out of room is code `failed`, which never fails
 * over, so the two cannot meet.
 */
export function legOutcome(
  code: PhoenixOpenAiErrorCode,
  failoverTo: AiProviderName | undefined,
  readAgain = false,
): Pick<AiCallRecord, "failedOverTo" | "status"> {
  if (readAgain) return { status: "read_again" };
  const failedOverTo = rescuedBy(code, failoverTo);
  return failedOverTo ? { failedOverTo, status: "failed_over" } : { status: "error" };
}

function logOpenAiError(context: string, error: unknown, failedOverTo?: AiProviderName) {
  const requestId = requestIdFrom(error);
  const status = statusFrom(error);
  const detail = sanitizeOpenAiLogMessage(messageFrom(error));
  // Never pass the raw `error` object to logError here: its serializeError() reads
  // error.message/error.stack directly, bypassing sanitizeOpenAiLogMessage entirely and
  // re-leaking the API key that `detail` above just redacted. A request/timeout/rate-limit
  // error never has a useful stack anyway (it's a network/HTTP failure, not a code defect) —
  // requestId/status/code in labels plus the sanitized message is the full diagnostic value.
  logError(
    failedOverTo
      ? `OpenAI request failed over to ${aiProviderLabel(failedOverTo)}: ${detail}`
      : `OpenAI request failed: ${detail}`,
    {
      labels: {
        // Its own event, so the error board can tell the hourly by-design failover from an outage without
        // reading the message — and so a search for openai_request_failed means what it used to mean.
        event: failedOverTo ? "openai_failed_over" : "openai_request_failed",
        context,
        status: status ?? null,
        requestId: requestId ?? null,
      },
    },
  );
}

/**
 * One PhoenixOpenAiError out of whatever the SDK threw, and ONE log line for it.
 *
 * `failoverTo` is the account this call would ask next: when the classified code is one that moves to it,
 * the line says so instead of reading as a plain failure. Classification happens first and logging once,
 * at the end, precisely because the wording depends on the code — each branch used to log for itself.
 */
export function normalizeOpenAiError(error: unknown, context = "request", failoverTo?: AiProviderName) {
  if (error instanceof PhoenixOpenAiError) return error;

  const requestId = requestIdFrom(error);
  const status = statusFrom(error);
  const code = codeFrom(error);
  const outOfCredit = isOpenAiOutOfCredit(code, typeFrom(error));
  const failure = classifyOpenAiError(error, { outOfCredit, requestId, status });
  logOpenAiError(context, error, rescuedBy(failure.code, failoverTo));
  return failure;
}

function classifyOpenAiError(
  error: unknown,
  facts: { outOfCredit: boolean; requestId?: string; status?: number },
): PhoenixOpenAiError {
  const { outOfCredit, requestId, status } = facts;

  if (error instanceof OpenAI.APIConnectionTimeoutError) {
    return new PhoenixOpenAiError("timeout", "The OpenAI request timed out.", { requestId, status });
  }

  if (error instanceof OpenAI.RateLimitError) {
    return new PhoenixOpenAiError(
      outOfCredit ? "quota_exceeded" : "rate_limited",
      messageFrom(error),
      { requestId, status },
    );
  }

  if (error instanceof OpenAI.AuthenticationError || error instanceof OpenAI.PermissionDeniedError) {
    return new PhoenixOpenAiError("auth_failed", messageFrom(error), { requestId, status });
  }

  if (error instanceof OpenAI.APIError) {
    if (status === 401 || status === 403) {
      return new PhoenixOpenAiError("auth_failed", messageFrom(error), { requestId, status });
    }
    if (status === 429) {
      return new PhoenixOpenAiError(
        outOfCredit ? "quota_exceeded" : "rate_limited",
        messageFrom(error),
        { requestId, status },
      );
    }
    return new PhoenixOpenAiError("failed", messageFrom(error), { requestId, status });
  }

  return new PhoenixOpenAiError("failed", messageFrom(error), { requestId, status });
}

function openAiClient(
  apiKey = process.env.OPENAI_API_KEY?.trim(),
  timeoutMs = OPENAI_EMAIL_TIMEOUT_MS,
  maxRetries = OPENAI_MAX_RETRIES,
) {
  if (!apiKey) {
    throw new PhoenixOpenAiError("not_configured", "OPENAI_API_KEY is not configured.");
  }
  return new OpenAI({
    apiKey,
    maxRetries,
    timeout: timeoutMs,
  });
}

export type CreateResponseTextParams = {
  // A plain string (the common case — text-only prompts) or a structured content-parts
  // array (role + input_text/input_image parts) for multimodal calls, e.g. CV extraction's
  // scanned-image path (src/lib/recruitment/cv-extraction.ts). Reuses the SDK's own type
  // rather than hand-rolling one, so it never drifts from what the installed `openai`
  // package actually accepts.
  input: ResponseCreateInput["input"];
  instructions: string;
  maxOutputTokens?: number;
  model?: string;
  purpose: string;
  /**
   * Which component this call belongs to on the AI telemetry board and the out-of-credit alarm.
   *
   * Defaults to `"openai_client"`, which every existing caller keeps. A caller that is its own
   * feature — the Needs You written summary, say — passes its own so a cost or failure question
   * can be answered per feature rather than per shared helper, and so the out-of-credit alert can
   * name the right account.
   */
  component?: AiCallComponent;
  reasoning?: ResponseCreateInput["reasoning"];
  text: NonNullable<ResponseCreateInput["text"]>;
  /**
   * Overrides the default (email, fast-tier) request timeout — OPENAI_EMAIL_TIMEOUT_MS (25s)
   * is calibrated for the fast/cheap default model and a "high" effort gpt-5.4 call routinely
   * exceeds it (owner report, 2026-07-22: the email-template AI Assist's first real call
   * timed out after the model upgrade). Any caller passing a stronger model + higher
   * reasoning effort should pass a longer timeout explicitly (e.g. OPENAI_ROUTE_BUDGET_MS,
   * previously declared but never actually wired into a client timeout anywhere).
   */
  timeoutMs?: number;
  /**
   * Overrides OPENAI_MAX_RETRIES for ONE call. The SDK retries a timed-out request with the same timeout,
   * so a caller that budgets its own deadline (`timeoutMs` IS the budget) gets twice the budget unless it
   * passes 0: the signboard read at the door budgeted 8 s and waited 16.4 s, five times in three days.
   */
  maxRetries?: number;
  /**
   * Stops the call once its answer is no longer needed. A call stopped this way is NOT a failure: it writes
   * no failure row, logs nothing and never moves on to the next provider. The signboard door asks two
   * readers at once and stops the one it no longer needs (`firstInListToAnswer`); before this, the
   * abandoned read ran on and wrote "AI call failed — timeout" for a place that had already been checked.
   */
  signal?: AbortSignal;
  /**
   * The caller reads the same picture again in smaller parts when this answer runs out of room — the
   * signboard reader's whole-photo read, which hands a full board to `readInParts`. Set, an answer that ran
   * out of room is NOT an AI failure: it writes no failure row, logs at INFO and reports `read_again`
   * (`outOfRoomReadAgain`). Unset — every other caller, and each quarter's own read — it is a failure like
   * any other. Only the Claude leg can run out of room here: OpenAI hands back its cut answer as an answer.
   */
  outOfRoomIsReadAgain?: boolean;
  /**
   * Which provider answers FIRST when both keys are set and `AI_PROVIDER` pins neither — the other is
   * still the second resort when this one's account is dead. Unset keeps the default order.
   */
  preferProvider?: AiProviderName;
  /**
   * The Claude model this call asks for when Anthropic answers. Unset maps `model` onto a Claude tier
   * (`resolveAnthropicModel`); `ANTHROPIC_MODEL` still overrides both.
   */
  anthropicModel?: string;
};

/**
 * One AI text call, answered by whichever provider `planAiProviders` names first (the caller's
 * `preferProvider`, when it gives one and both keys are set) and — only when that
 * provider's ACCOUNT is dead (out of credit, key rejected) — by the next. The name predates Anthropic and
 * is kept: renaming it would touch every AI feature and a dozen source-pinning tests for no behaviour.
 * What comes back is the same `{ model, outputText, requestId, usage }` whichever provider answered; `usage`
 * is the token count that provider reported for this one call (`AiCallUsage`).
 */
export async function createOpenAiResponseText(params: CreateResponseTextParams) {
  const requestedModel = params.model?.trim() || resolveOpenAiEmailModel();
  const plan = preferAiProvider(planAiProviders(process.env, Date.now(), undefined, params.component), params.preferProvider);
  const budgetMs = params.timeoutMs ?? OPENAI_EMAIL_TIMEOUT_MS;
  const startedAt = Date.now();
  let lastFailure: PhoenixOpenAiError | null = null;

  for (const [index, provider] of plan.entries()) {
    let legParams = params;
    if (index > 0) {
      // The second provider gets what is LEFT of the caller's budget, not a fresh one: a door read
      // budgeted 8 s must not wait 1.2 s for a dead OpenAI and then 8 s more for Claude.
      const leftMs = failoverLegTimeoutMs(budgetMs, Date.now() - startedAt);
      if (leftMs === null) throw lastFailure ?? new PhoenixOpenAiError("timeout", "No time was left for the second AI provider.");
      legParams = { ...params, timeoutMs: leftMs };
    }
    try {
      // The account this leg would hand a dead-account failure to, so the leg reports a rescued failure as
      // `failed_over` rather than as an AI failure. Undefined on the last leg: nothing follows it.
      const failoverTo = plan[index + 1];
      const reply = provider === "anthropic"
        ? await runAnthropicResponse(legParams, requestedModel, failoverTo)
        : await runOpenAiResponse(legParams, requestedModel, failoverTo);
      if (provider === "openai") noteOpenAiAvailable();
      return reply;
    } catch (error) {
      if (params.signal?.aborted) throw cancelledByCaller();
      const failure = normalizeOpenAiError(error, params.purpose);
      lastFailure = failure;
      if (provider === "openai" && shouldFailOverToNextProvider(failure.code) && hasAnthropicApiKey()) {
        noteOpenAiUnavailable();
      }
      if (index === plan.length - 1 || !shouldFailOverToNextProvider(failure.code)) throw failure;
    }
  }

  // Unreachable: `plan` is never empty and its last entry always throws above. Present for the compiler.
  throw new PhoenixOpenAiError("failed", "No AI provider was attempted.");
}

/**
 * What one answered call used, as the provider itself counted it. A caller that keeps its own cost meter
 * (Phoenix Support, `src/lib/support-bot/cost.ts`) reads it from the answer; nothing here stores it. A count
 * the provider did not report is null — never a zero that would read as "free".
 */
export type AiCallUsage = { inputTokens: number | null; outputTokens: number | null; provider: AiCallProvider };

function aiCallUsage(provider: AiCallProvider, inputTokens: unknown, outputTokens: unknown): AiCallUsage {
  const count = (value: unknown) => (typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.round(value) : null);
  return { inputTokens: count(inputTokens), outputTokens: count(outputTokens), provider };
}

// Under a second is not a call, it is a timeout with a model call attached to it.
export const AI_FAILOVER_MIN_LEG_MS = 1_000;

/** What a call stopped by its own caller's `signal` throws: never recorded, never logged, never failed over. */
function cancelledByCaller() {
  return new PhoenixOpenAiError("failed", "The AI call was cancelled by its caller: its answer was no longer needed.");
}

/** The timeout the next provider gets: what is left of `budgetMs`, or null when too little is left. */
export function failoverLegTimeoutMs(budgetMs: number, elapsedMs: number) {
  const leftMs = budgetMs - elapsedMs;
  return leftMs >= AI_FAILOVER_MIN_LEG_MS ? leftMs : null;
}

async function runAnthropicResponse(
  params: CreateResponseTextParams,
  requestedModel: string,
  failoverTo?: AiProviderName,
) {
  const component = params.component ?? "openai_client";
  const model = resolveAnthropicModel(params.anthropicModel?.trim() || requestedModel);
  const startedAt = Date.now();

  try {
    if (!hasAnthropicApiKey(process.env, component)) {
      throw new PhoenixOpenAiError("not_configured", "ANTHROPIC_API_KEY is not configured.");
    }
    const reply = await callAnthropicMessages({
      // A feature with a key of its own (Satoslim's WhatsApp reader) is asked on it first; no other feature sees it.
      component,
      format: params.text.format,
      input: params.input,
      instructions: params.instructions,
      maxOutputTokens: params.maxOutputTokens ?? OPENAI_EMAIL_MAX_OUTPUT_TOKENS,
      maxRetries: params.maxRetries ?? OPENAI_MAX_RETRIES,
      model,
      // The same effort the OpenAI leg sends (its default is "low" too, in runOpenAiResponse).
      reasoningEffort: params.reasoning?.effort ?? "low",
      signal: params.signal,
      timeoutMs: params.timeoutMs ?? OPENAI_EMAIL_TIMEOUT_MS,
      // The first Anthropic account refused for credit or its key and the second is being asked: its own
      // row, so the out-of-credit alarm still pages for the first although the call is answered.
      onAccountFailedOver: (refusal) =>
        recordAiCall({
          component,
          errorCode: refusal.code,
          failedOverTo: refusal.nextAccount,
          latencyMs: refusal.latencyMs,
          model,
          provider: refusal.account,
          purpose: params.purpose,
          status: "failed_over",
        }),
    });

    recordAiCall({
      component,
      inputTokens: reply.inputTokens,
      latencyMs: Date.now() - startedAt,
      model: reply.model,
      outputTokens: reply.outputTokens,
      provider: reply.account,
      purpose: params.purpose,
      status: "success",
    });

    return {
      model: reply.model,
      outputText: reply.outputText,
      requestId: reply.requestId,
      usage: aiCallUsage(reply.account, reply.inputTokens, reply.outputTokens),
    };
  } catch (error) {
    if (params.signal?.aborted) throw cancelledByCaller();
    const readAgain = outOfRoomReadAgain(params, error);
    const normalized = normalizeAnthropicError(error, params.purpose, failoverTo, readAgain);
    recordAiCall({
      component,
      errorCode: normalized.code,
      latencyMs: Date.now() - startedAt,
      model,
      // The account that gave the last refusal: the second, when the first was out of credit too.
      provider: error instanceof AnthropicRequestError ? (error.account ?? "anthropic") : "anthropic",
      purpose: params.purpose,
      ...legOutcome(normalized.code, failoverTo, readAgain),
    });
    throw normalized;
  }
}

// The Anthropic twin of `normalizeOpenAiError`: one PhoenixOpenAiError out, the key redacted from what
// is logged, and nothing but status / request id / code in the labels.
function normalizeAnthropicError(error: unknown, context: string, failoverTo?: AiProviderName, readAgain = false) {
  if (error instanceof PhoenixOpenAiError) return error;
  const failure = error instanceof AnthropicRequestError ? error : null;
  const detail = sanitizeOpenAiLogMessage(messageFrom(error));
  const rescued = rescuedBy(failure?.code ?? "failed", failoverTo);
  const where = { context, status: failure?.status ?? null, requestId: failure?.requestId ?? null };
  if (readAgain) {
    // INFO, never ERROR: an ERROR line is also an error-board row (log.ts persists every one), and this
    // answer is already being read again in parts. Its own event keeps it findable in the log stream.
    logInfo(`Anthropic answer ran out of room, and its caller reads the picture again in parts: ${detail}`, {
      labels: { event: "anthropic_out_of_room_read_again", ...where },
    });
  } else {
    logError(
      rescued ? `Anthropic request failed over to ${aiProviderLabel(rescued)}: ${detail}` : `Anthropic request failed: ${detail}`,
      {
        labels: {
          event: rescued ? "anthropic_failed_over" : "anthropic_request_failed",
          ...where,
        },
      },
    );
  }
  return new PhoenixOpenAiError(failure?.code ?? "failed", detail, {
    requestId: failure?.requestId,
    status: failure?.status,
  });
}

async function runOpenAiResponse(params: CreateResponseTextParams, model: string, failoverTo?: AiProviderName) {
  const component = params.component ?? "openai_client";
  const startedAt = Date.now();

  try {
    const request = {
      input: params.input,
      instructions: params.instructions,
      max_output_tokens: params.maxOutputTokens ?? OPENAI_EMAIL_MAX_OUTPUT_TOKENS,
      model,
      reasoning: params.reasoning ?? { effort: "low" },
      store: false,
      text: params.text,
    } satisfies ResponseCreateInput;
    const { data, request_id: requestId } = await openAiClient(undefined, params.timeoutMs, params.maxRetries).responses.create(request, { signal: params.signal }).withResponse();

    recordAiCall({
      component,
      inputTokens: data.usage?.input_tokens,
      latencyMs: Date.now() - startedAt,
      model,
      outputTokens: data.usage?.output_tokens,
      provider: "openai",
      purpose: params.purpose,
      status: "success",
    });

    return {
      model,
      outputText: data.output_text ?? "",
      requestId: requestId || (data as { _request_id?: string })._request_id,
      usage: aiCallUsage("openai", data.usage?.input_tokens, data.usage?.output_tokens),
    };
  } catch (error) {
    if (params.signal?.aborted) throw cancelledByCaller();
    const normalized = normalizeOpenAiError(error, params.purpose, failoverTo);
    recordAiCall({
      component,
      errorCode: normalized.code,
      latencyMs: Date.now() - startedAt,
      model,
      provider: "openai",
      purpose: params.purpose,
      ...legOutcome(normalized.code, failoverTo),
    });
    throw normalized;
  }
}

/** The meaning model: multilingual (Arabic and English in one space), 1,536 numbers per text. */
export const OPENAI_EMBEDDING_MODEL = "text-embedding-3-small";
export const OPENAI_EMBEDDING_DIMENSIONS = 1536;
const OPENAI_EMBEDDING_TIMEOUT_MS = 20_000;

/** Whether a meaning vector can be made at all. OpenAI only, so this is the one place that asks for its key. */
export function canCreateEmbeddings(env: OpenAiEnv = process.env): boolean {
  return hasOpenAiApiKey(env);
}

/**
 * The tokens an embedding call read, as OpenAI counted them (`usage.prompt_tokens`). An embedding has no
 * output tokens, so this is the whole bill: without it Langfuse prices the call at $0 (15 Dec 2026, the
 * first night of traces showed CV meaning search's vector calls as free). A count OpenAI did not report is
 * left out, never sent as a zero that would read as "free".
 */
export function embeddingInputTokens(usage: unknown): number | undefined {
  const tokens = usage && typeof usage === "object" ? (usage as { prompt_tokens?: unknown }).prompt_tokens : undefined;
  return aiCallUsage("openai", tokens, null).inputTokens ?? undefined;
}

export type CreateEmbeddingsParams = {
  component?: AiCallComponent;
  input: string[];
  purpose: string;
  timeoutMs?: number;
};

/**
 * Meaning vectors for a batch of texts, one per input, in order. OpenAI only: Anthropic offers no
 * embeddings, so there is no second account to move on to, and a caller treats a failure as "meaning
 * search unavailable" (the keyword search still answers). Recorded on the AI board like every other call.
 */
export async function createOpenAiEmbeddings(params: CreateEmbeddingsParams): Promise<{ model: string; vectors: number[][] }> {
  const component = params.component ?? "openai_client";
  const startedAt = Date.now();
  try {
    const input = params.input.map((text) => text.trim().slice(0, 24_000));
    if (input.length === 0 || input.some((text) => text.length === 0)) {
      throw new PhoenixOpenAiError("failed", "There is nothing to read for meaning.");
    }
    const response = await openAiClient(undefined, params.timeoutMs ?? OPENAI_EMBEDDING_TIMEOUT_MS).embeddings.create({
      dimensions: OPENAI_EMBEDDING_DIMENSIONS,
      encoding_format: "float",
      input,
      model: OPENAI_EMBEDDING_MODEL,
    });
    const vectors = [...response.data].sort((a, b) => a.index - b.index).map((row) => row.embedding);
    if (vectors.length !== input.length || vectors.some((vector) => vector.length !== OPENAI_EMBEDDING_DIMENSIONS)) {
      throw new PhoenixOpenAiError("failed", "The meaning model answered with the wrong shape.");
    }
    recordAiCall({
      component,
      inputTokens: embeddingInputTokens(response.usage),
      latencyMs: Date.now() - startedAt,
      model: OPENAI_EMBEDDING_MODEL,
      provider: "openai",
      purpose: params.purpose,
      status: "success",
    });
    return { model: OPENAI_EMBEDDING_MODEL, vectors };
  } catch (error) {
    const normalized = normalizeOpenAiError(error, params.purpose);
    recordAiCall({
      component,
      errorCode: normalized.code,
      latencyMs: Date.now() - startedAt,
      model: OPENAI_EMBEDDING_MODEL,
      provider: "openai",
      purpose: params.purpose,
      status: "error",
    });
    throw normalized;
  }
}

/**
 * OpenAI's moderation model (free-integrations list, item 14, owner 15 Dec 2026: "OpenAI Moderation"). It reads a
 * text for self-harm, violence, threats, harassment, hate and sexual content, in Arabic and English, and costs
 * nothing per call. Anthropic offers no moderation, so this is OpenAI only, and a caller treats "no verdict" as
 * "not screened" — the screen never stops a message on its own failure.
 */
export const OPENAI_MODERATION_MODEL = "omni-moderation-latest";
const OPENAI_MODERATION_TIMEOUT_MS = 8_000;
/** Longer texts are screened by their first part — enough to carry what the screen is for. */
export const OPENAI_MODERATION_MAX_CHARS = 8_000;

export type ModerationVerdict = { categories: string[]; flagged: boolean; model: string };

/**
 * The verdict out of a moderation answer: flagged or not, and the names of the categories that fired, in
 * order. Null when the answer is not the shape asked for. Pure, so the test reads the real shape.
 */
export function moderationVerdictFrom(body: unknown): ModerationVerdict | null {
  if (!body || typeof body !== "object") return null;
  const results = (body as { results?: unknown }).results;
  const first = Array.isArray(results) ? (results[0] as { categories?: unknown; flagged?: unknown } | undefined) : undefined;
  if (!first || typeof first.flagged !== "boolean") return null;
  const categories =
    first.categories && typeof first.categories === "object"
      ? Object.entries(first.categories as Record<string, unknown>)
          .filter(([, fired]) => fired === true)
          .map(([name]) => name)
          .sort()
      : [];
  const model = (body as { model?: unknown }).model;
  return { categories, flagged: first.flagged, model: typeof model === "string" && model ? model : OPENAI_MODERATION_MODEL };
}

export type CreateModerationParams = {
  component?: AiCallComponent;
  input: string;
  purpose: string;
  timeoutMs?: number;
};

/**
 * Screens one text. Null when there is no OpenAI key, nothing to read, or the call failed — it never throws, so
 * a caller can put it in front of anything. Recorded on the AI board like every other call; the text itself is
 * never logged.
 */
export async function createOpenAiModeration(params: CreateModerationParams): Promise<ModerationVerdict | null> {
  const input = params.input.trim().slice(0, OPENAI_MODERATION_MAX_CHARS);
  if (!input || !hasOpenAiApiKey()) return null;
  const component = params.component ?? "openai_client";
  const startedAt = Date.now();
  try {
    const response = await openAiClient(undefined, params.timeoutMs ?? OPENAI_MODERATION_TIMEOUT_MS, 0).moderations.create({
      input,
      model: OPENAI_MODERATION_MODEL,
    });
    const verdict = moderationVerdictFrom(response);
    if (!verdict) throw new PhoenixOpenAiError("failed", "The moderation model answered with the wrong shape.");
    recordAiCall({
      component,
      latencyMs: Date.now() - startedAt,
      model: verdict.model,
      provider: "openai",
      purpose: params.purpose,
      status: "success",
    });
    return verdict;
  } catch (error) {
    const normalized = normalizeOpenAiError(error, params.purpose);
    recordAiCall({
      component,
      errorCode: normalized.code,
      latencyMs: Date.now() - startedAt,
      model: OPENAI_MODERATION_MODEL,
      provider: "openai",
      purpose: params.purpose,
      status: "error",
    });
    return null;
  }
}
