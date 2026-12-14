// Server-side Cloudflare Turnstile verification for the public careers form — the free, privacy-friendly
// replacement for Google reCAPTCHA (owner, 14 Dec 2026: "Cal.com - Cloudflare Turnstile").
//
// The website renders Turnstile instead of reCAPTCHA once it has a Turnstile site key, and says so by
// posting captchaProvider=turnstile beside the token. `verifyPublicCaptcha` below picks the verifier from
// that field, so both keep working side by side: the switch is the website's site key, nothing here.
//
// 🔴 IT FAILS CLOSED, exactly like reCAPTCHA (src/lib/security/recaptcha.ts, audit P5-02): no secret →
// refused "not_configured"; Cloudflare unreachable, slow or non-200 → refused "verify_unavailable"; a
// failed challenge → refused "challenge_failed". A token is never let through unchecked.

import { logError } from "@/lib/observability/log";
import { verifyRecaptcha, type RecaptchaResult } from "@/lib/security/recaptcha";

const SITEVERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
// A Cloudflare hang must not hold the applicant's submission open; a timeout is refused like any outage.
const TURNSTILE_TIMEOUT_MS = 5000;
// Cloudflare refuses a token longer than this, so a longer one is a forgery and costs no round trip.
const MAX_TOKEN_LENGTH = 2048;

let loggedMissingSecret = false;

export async function verifyTurnstile(token: string | null | undefined, remoteIp?: string | null): Promise<RecaptchaResult> {
  const secret = process.env.TURNSTILE_SECRET_KEY?.trim();
  if (!secret) {
    if (!loggedMissingSecret) {
      loggedMissingSecret = true;
      logError("Turnstile is not configured — a public application sent with a Turnstile token is REFUSED until TURNSTILE_SECRET_KEY is set", {
        labels: { event: "turnstile_secret_unset" },
      });
    }
    return { ok: false, reason: "not_configured" };
  }

  const response = String(token ?? "").trim();
  if (!response) return { ok: false, reason: "missing_token" };
  if (response.length > MAX_TOKEN_LENGTH) return { ok: false, reason: "challenge_failed" };

  try {
    const body = new URLSearchParams({ response, secret });
    if (remoteIp) body.set("remoteip", remoteIp);

    const res = await fetch(SITEVERIFY_URL, {
      body,
      headers: { "content-type": "application/x-www-form-urlencoded" },
      method: "POST",
      signal: AbortSignal.timeout(TURNSTILE_TIMEOUT_MS),
    });
    if (!res.ok) {
      logError("Turnstile siteverify returned a non-200", {
        labels: { event: "turnstile_verify_http_error", status: String(res.status) },
      });
      return { ok: false, reason: "verify_unavailable" };
    }

    const data = (await res.json()) as { success?: boolean; "error-codes"?: string[] };
    if (data.success === true) return { ok: true };
    // Cloudflare's own fault ("internal-error") is an outage on our side, never the applicant's failure.
    if (data["error-codes"]?.includes("internal-error")) return { ok: false, reason: "verify_unavailable" };
    return { ok: false, reason: "challenge_failed" };
  } catch (error) {
    logError("Turnstile siteverify request failed", { error, labels: { event: "turnstile_verify_request_failed" } });
    return { ok: false, reason: "verify_unavailable" };
  }
}

export type PublicCaptchaProvider = "recaptcha" | "turnstile";

/** Which check the browser solved: the form says "turnstile" when it rendered Turnstile; anything else is reCAPTCHA. */
export function publicCaptchaProvider(value: unknown): PublicCaptchaProvider {
  return String(value ?? "").trim().toLowerCase() === "turnstile" ? "turnstile" : "recaptcha";
}

/** The one door for the public form: Turnstile when the browser rendered it, reCAPTCHA otherwise. Both fail closed. */
export function verifyPublicCaptcha(provider: PublicCaptchaProvider, token: string | null, remoteIp: string | null): Promise<RecaptchaResult> {
  return provider === "turnstile" ? verifyTurnstile(token, remoteIp) : verifyRecaptcha(token, remoteIp);
}
