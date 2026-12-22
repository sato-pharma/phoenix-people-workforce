/**
 * CHOOSING AN AEGIS PASSWORD FROM INSIDE PHOENIX: `POST /api/aegis/entry` { password }.
 *
 * Phoenix vouches for the person once: they are signed in here, and they have just typed their Phoenix
 * password again. It answers with the address of the page in AEGIS where they choose their AEGIS password,
 * carrying a ticket good for one use within two minutes (ticket.ts). No code is sent to anyone.
 *
 * WHY THE PASSWORD, AND NEVER A PASSKEY. The risk is a session used by somebody else: an unlocked
 * laptop, a copied cookie. Whoever holds one can add a passkey of their own to most accounts without
 * knowing anything (second-step-management.ts), so a passkey proves nothing here. The password does.
 *
 * WHO. The person themself, from their own account: never a View as Seat, a test account or a developer's
 * preview. Whether AEGIS is open to them is AEGIS's decision, read from what it last said (aegis_link),
 * and AEGIS decides again when the ticket arrives: whoever controls documents, approves, or administers
 * AEGIS sets a password there with their authenticator, not from here.
 */
import { aegisEntryKey, aegisOrigin } from "@/lib/aegis/config";
import { aegisPersonOf, loadAegisLink, type AegisLink } from "@/lib/aegis/link";
import { aegisEntryAddress, signAegisTicket } from "@/lib/aegis/ticket";
import { writeRequiredAuditLog } from "@/lib/admin/audit";
import { getRequestIp, writeAuthAudit } from "@/lib/auth/audit";
import type { AccessContext } from "@/lib/auth/permissions";
import { isPreviewSession } from "@/lib/auth/preview-session-guard";
import { accountPasswordMatches } from "@/lib/auth/second-step-management";
import { isForbiddenError, resolveAccessContext } from "@/lib/auth/server";
import { logError } from "@/lib/observability/log";
import { ApiRateLimitError, assertApiRateLimit, rateLimitIdentity } from "@/lib/security/api-rate-limit";
import { rejectUntrustedForwardedOrigin } from "@/lib/security/origins";

/**
 * Typing a password again is asked for a few times at most: a person who forgot it resets it at sign-in. The tries are the
 * ones of "change my password" (app/api/auth/change-password), in the same bucket: this page is no second set of guesses.
 */
export const AEGIS_ENTRY_LIMIT = { limit: 5, scope: "auth:change-password", windowMs: 15 * 60_000 } as const;
const LONGEST_PASSWORD = 200;
const NOT_THE_PERSON = "Only the person themself can do this, from their own account.";

/** Why this session can never vouch for a person, or null. */
export function whyNotThisSession(access: Pick<AccessContext, "hrId" | "loginId" | "seatView" | "source" | "testPersona">): "signed_out" | "not_the_person" | null {
  if (access.source === "guest" || !access.loginId) return "signed_out";
  return isPreviewSession(access) || access.testPersona || access.source !== "session" || !access.hrId ? "not_the_person" : null;
}

export type AegisEntryDeps = {
  access: (request: Request) => Promise<AccessContext>;
  audit: typeof writeRequiredAuditLog;
  auditRefusal: typeof writeAuthAudit;
  env: Record<string, string | undefined>;
  limit: (loginId: string, request: Request) => Promise<void>;
  link: () => Promise<AegisLink | null>;
  now: () => number;
  passwordMatches: (loginId: string, password: string) => Promise<boolean>;
};

const REAL: AegisEntryDeps = {
  access: resolveAccessContext,
  audit: writeRequiredAuditLog,
  auditRefusal: writeAuthAudit,
  env: process.env,
  limit: (loginId, request) => assertApiRateLimit({ ...AEGIS_ENTRY_LIMIT, identifier: rateLimitIdentity({ actor: loginId, request }) }),
  link: loadAegisLink,
  now: Date.now,
  passwordMatches: accountPasswordMatches,
};

const answer = (status: number, body: Record<string, unknown>, headers: Record<string, string> = {}) =>
  Response.json(body, { headers: { "Cache-Control": "private, no-store, max-age=0", ...headers }, status });
const refuse = (status: number, error: string, message: string, headers?: Record<string, string>) => answer(status, { error, message }, headers);

export async function handleAegisEntryRequest(request: Request, given: Partial<AegisEntryDeps> = {}): Promise<Response> {
  const deps = { ...REAL, ...given };
  try {
    if (rejectUntrustedForwardedOrigin(request)) return refuse(400, "invalid_origin", "Request origin is not trusted.");

    const access = await deps.access(request);
    const why = whyNotThisSession(access);
    if (why === "signed_out") return refuse(401, "unauthenticated", "Sign in to Phoenix first.");
    const loginId = access.loginId;
    if (why || !loginId) return refuse(403, "forbidden", NOT_THE_PERSON);

    // After who is asking, never before: somebody signed out is told nothing about what Phoenix is connected to.
    const origin = aegisOrigin(deps.env);
    const key = aegisEntryKey(deps.env);
    if (!origin || !key) return refuse(503, "not_connected", "AEGIS is not connected to Phoenix yet.");

    // AEGIS's own spelling of the HR id goes on the ticket, so it finds the same person.
    const person = aegisPersonOf(await deps.link(), access.hrId);
    if (!person?.mayChoose) return refuse(403, "not_open", "AEGIS does not take your password from here. Ask Quality how you sign in.");

    try {
      await deps.limit(loginId, request);
    } catch (error) {
      if (!(error instanceof ApiRateLimitError)) throw error;
      return refuse(429, "rate_limited", "Too many attempts. Wait 15 minutes, then try again.", { "Retry-After": String(error.retryAfterSeconds) });
    }

    const body = (await request.json().catch(() => null)) as { password?: unknown } | null;
    const password = typeof body?.password === "string" ? body.password : "";
    const about = { actorLoginId: loginId, entityId: loginId };
    if (!password || password.length > LONGEST_PASSWORD || !(await deps.passwordMatches(loginId, password))) {
      await deps
        .auditRefusal({ ...about, newValues: { ip: getRequestIp(request), reason: "wrong_password" }, summary: "Way in to AEGIS refused: wrong Phoenix password" })
        .catch(() => undefined);
      return refuse(403, "wrong_password", "That is not your Phoenix password.");
    }

    // Written before the ticket exists: a way in that left no trace is not given.
    await deps.audit({ ...about, entityType: "auth_session", newValues: { aegisHrId: person.hrId, ip: getRequestIp(request) }, summary: "Went to AEGIS to choose a password there" });
    return answer(200, { url: aegisEntryAddress(origin, signAegisTicket(person.hrId, key, deps.now())) });
  } catch (error) {
    // A View as Seat and a test account are refused where every request is (auth/server.ts), before a line of this runs.
    if (isForbiddenError(error)) return refuse(403, "forbidden", NOT_THE_PERSON);
    logError("The way in to AEGIS failed", { error, labels: { event: "aegis_entry_failed" } });
    return refuse(500, "failed", "Phoenix could not do this now. Try again in a minute.");
  }
}
