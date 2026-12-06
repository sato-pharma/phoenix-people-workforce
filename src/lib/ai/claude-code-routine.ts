// Starting a Claude Code session from Phoenix — the one door to Anthropic that is NOT a model call.
//
// A Claude Code scheduled task ("routine") can be started over HTTPS with a token made for that one task:
//   POST https://api.anthropic.com/v1/claude_code/routines/<task>/fire
//   Authorization: Bearer <token>   anthropic-beta: experimental-cc-routine-2026-04-01
//   body { "text": "<what this run is about>" }
//   → { "type": "routine_fire", "claude_code_session_id": "…", "claude_code_session_url": "https://claude.ai/code/session_…" }
// Read from Anthropic's documentation on 6 Dec 2026, when it was a research preview: the beta header names
// the version this file was written against, and an answer in any other shape is "bad_answer", never a guess.
//
// WHY IT LIVES HERE. tests/ai-one-door.test.ts allows Anthropic's address under src/lib/ai/ alone. This file
// asks no model anything, so it does not go through `createOpenAiResponseText`, and it NEVER reads
// ANTHROPIC_API_KEY: the session runs on the owner's own Claude subscription, under a token that can start
// that one task and nothing else.
//
// THE TWO SETTINGS (both set by the owner in Railway, never typed into a chat, never in Git):
//   PHOENIX_SUPPORT_FIX_FIRE_URL   the task's own address, exactly as claude.ai shows it
//   PHOENIX_SUPPORT_FIX_TOKEN      the token generated for that task (shown once)
// With either missing, or an address that is not the shape above, nothing is ever sent.
//
// A test account's call is answered and never sent (src/lib/auth/test-dry-run.ts, `isClaudeCodeWorkAddress`).
// Never log the token or the address from here; a failure is a short code, never the answer's body.

export const CLAUDE_CODE_ROUTINE_BETA = "experimental-cc-routine-2026-04-01";
export const CLAUDE_CODE_ROUTINE_TIMEOUT_MS = 20_000;
/** The most text one start may carry. The brief is a few lines; this only stops a mistake. */
export const CLAUDE_CODE_ROUTINE_TEXT_MAX = 4_000;

const FIRE_URL = /^https:\/\/api\.anthropic\.com\/v1\/claude_code\/routines\/[A-Za-z0-9_-]{1,120}\/fire$/;
const SESSION_URL = /^https:\/\/claude\.ai\/[A-Za-z0-9_\-/]{1,300}$/;

/**
 * Whether an outgoing request STARTS WORK in Claude Code rather than asking a model a question: a task fired
 * from here can push a branch and open a pull request. The test-account dry run answers it and never sends it
 * (src/lib/auth/test-dry-run.ts), like an email or a Telegram. Pure.
 */
export function isClaudeCodeWorkAddress(url: URL): boolean {
  return url.hostname === "api.anthropic.com" && url.pathname.startsWith("/v1/claude_code/");
}

export type ClaudeCodeRoutineConfig = { token: string; url: string };

/** The two settings, or null when either is missing or the address is not a task's own. */
export function claudeCodeRoutineConfig(env: NodeJS.ProcessEnv = process.env): ClaudeCodeRoutineConfig | null {
  const url = env.PHOENIX_SUPPORT_FIX_FIRE_URL?.trim() ?? "";
  const token = env.PHOENIX_SUPPORT_FIX_TOKEN?.trim() ?? "";
  if (!token || !FIRE_URL.test(url)) return null;
  return { token, url };
}

export type ClaudeCodeRoutineFire = { ok: true; sessionId: string; sessionUrl: string } | { code: string; ok: false };

/**
 * Starts one session with `text` as what this run is about. NEVER THROWS: a failure is a short code
 * (`not_configured`, `timeout`, `network`, `http_<status>`, `bad_answer`) that is safe to store and to show.
 */
export async function fireClaudeCodeRoutine(text: string, options: { env?: NodeJS.ProcessEnv; fetchImpl?: typeof fetch; timeoutMs?: number } = {}): Promise<ClaudeCodeRoutineFire> {
  const config = claudeCodeRoutineConfig(options.env);
  if (!config) return { code: "not_configured", ok: false };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? CLAUDE_CODE_ROUTINE_TIMEOUT_MS);
  try {
    const response = await (options.fetchImpl ?? fetch)(config.url, {
      body: JSON.stringify({ text: text.slice(0, CLAUDE_CODE_ROUTINE_TEXT_MAX) }),
      headers: {
        "anthropic-beta": CLAUDE_CODE_ROUTINE_BETA,
        "anthropic-version": "2023-06-01",
        Authorization: `Bearer ${config.token}`,
        "Content-Type": "application/json",
      },
      method: "POST",
      signal: controller.signal,
    });
    if (!response.ok) return { code: `http_${response.status}`, ok: false };
    const answer = (await response.json().catch(() => null)) as Record<string, unknown> | null;
    const sessionId = typeof answer?.claude_code_session_id === "string" ? answer.claude_code_session_id.trim() : "";
    const sessionUrl = typeof answer?.claude_code_session_url === "string" ? answer.claude_code_session_url.trim() : "";
    // Only an address on claude.ai is ever stored or shown as "the session".
    if (!sessionId || sessionId.length > 200 || !SESSION_URL.test(sessionUrl)) return { code: "bad_answer", ok: false };
    return { ok: true, sessionId, sessionUrl };
  } catch (error) {
    return { code: error instanceof Error && error.name === "AbortError" ? "timeout" : "network", ok: false };
  } finally {
    clearTimeout(timer);
  }
}
