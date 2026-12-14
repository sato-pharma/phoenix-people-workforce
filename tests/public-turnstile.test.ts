import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { isRecaptchaUnavailable } from "../src/lib/security/recaptcha.ts";
import { publicCaptchaProvider, verifyPublicCaptcha, verifyTurnstile } from "../src/lib/security/turnstile.ts";

/**
 * Cloudflare Turnstile on the public careers form (owner, 14 Dec 2026: "Cal.com - Cloudflare Turnstile").
 * It FAILS CLOSED like reCAPTCHA (audit P5-02): no secret, Cloudflare down or slow, or Cloudflare's own
 * internal error is OUR outage (503, try again); a failed challenge is the applicant's (400). No network:
 * Cloudflare is a stubbed `fetch`.
 */
export async function runPublicTurnstileTests() {
  const savedSecret = process.env.TURNSTILE_SECRET_KEY;
  const savedFetch = globalThis.fetch;
  try {
    delete process.env.TURNSTILE_SECRET_KEY;
    const unset = await verifyTurnstile("token", "1.2.3.4");
    assert.deepEqual(unset, { ok: false, reason: "not_configured" }, "no secret is a refusal, never a pass");
    assert.equal(isRecaptchaUnavailable(unset), true, "and it reads as our outage (503), not the applicant's failure");

    process.env.TURNSTILE_SECRET_KEY = "0x4AAAAAAAtestsecretvalue0000000000";

    let calls = 0;
    let sentBody = "";
    let sentUrl = "";
    globalThis.fetch = (async (url: string, init: RequestInit) => {
      calls += 1;
      sentUrl = String(url);
      sentBody = String(init.body);
      assert.ok(init.signal, "every siteverify call carries a deadline");
      return { json: async () => ({ success: true }), ok: true, status: 200 } as unknown as Response;
    }) as typeof fetch;
    assert.deepEqual(await verifyTurnstile("good-token", "9.9.9.9"), { ok: true }, "a real pass passes");
    assert.equal(sentUrl, "https://challenges.cloudflare.com/turnstile/v0/siteverify", "it asks Cloudflare's own siteverify");
    assert.match(sentBody, /response=good-token/, "the token is sent");
    assert.match(sentBody, /remoteip=9\.9\.9\.9/, "the applicant's address is sent");

    calls = 0;
    assert.deepEqual(await verifyTurnstile("", null), { ok: false, reason: "missing_token" }, "an empty token is refused");
    assert.equal(
      (await verifyTurnstile("x".repeat(2049), null)).reason,
      "challenge_failed",
      "a token longer than Cloudflare ever issues is a forgery",
    );
    assert.equal(calls, 0, "neither costs a round trip to Cloudflare");

    globalThis.fetch = (async () => {
      throw new TypeError("fetch failed");
    }) as typeof fetch;
    const down = await verifyTurnstile("token", null);
    assert.equal(down.reason, "verify_unavailable", "Cloudflare unreachable is refused");
    assert.equal(isRecaptchaUnavailable(down), true, "and reads as our outage (503)");

    globalThis.fetch = (async () => ({ ok: false, status: 502 }) as Response) as typeof fetch;
    assert.equal((await verifyTurnstile("token", null)).reason, "verify_unavailable", "a non-200 from Cloudflare is refused");

    globalThis.fetch = (async () =>
      ({ json: async () => ({ "error-codes": ["internal-error"], success: false }), ok: true, status: 200 }) as unknown as Response) as typeof fetch;
    assert.equal(
      (await verifyTurnstile("token", null)).reason,
      "verify_unavailable",
      "Cloudflare's own internal error is our outage, never the applicant's failure",
    );

    globalThis.fetch = (async () =>
      ({ json: async () => ({ "error-codes": ["invalid-input-response"], success: false }), ok: true, status: 200 }) as unknown as Response) as typeof fetch;
    const failed = await verifyTurnstile("token", null);
    assert.equal(failed.reason, "challenge_failed", "a failed challenge is refused");
    assert.equal(isRecaptchaUnavailable(failed), false, "and is the applicant's (400), not an outage");

    // --- the provider switch: only the word "turnstile" picks Turnstile ------------------------
    assert.equal(publicCaptchaProvider("turnstile"), "turnstile");
    assert.equal(publicCaptchaProvider(" Turnstile "), "turnstile");
    assert.equal(publicCaptchaProvider(null), "recaptcha", "an older website that names no provider keeps reCAPTCHA");
    assert.equal(publicCaptchaProvider("anything-else"), "recaptcha");

    globalThis.fetch = (async (url: string) => {
      sentUrl = String(url);
      return { json: async () => ({ success: true }), ok: true, status: 200 } as unknown as Response;
    }) as typeof fetch;
    await verifyPublicCaptcha("turnstile", "token", null);
    assert.match(sentUrl, /challenges\.cloudflare\.com/, "a Turnstile token goes to Cloudflare, never to Google");
  } finally {
    globalThis.fetch = savedFetch;
    if (savedSecret === undefined) delete process.env.TURNSTILE_SECRET_KEY;
    else process.env.TURNSTILE_SECRET_KEY = savedSecret;
  }

  // --- the apply route reads the new fields and keeps them out of the stored answers ------------
  const apply = readFileSync(new URL("../app/api/public/apply/route.ts", import.meta.url), "utf8");
  assert.match(apply, /verifyPublicCaptcha\(/, "the public apply route verifies through the one captcha door");
  assert.match(apply, /form\.get\("captchaToken"\) \?\? form\.get\("recaptchaToken"\)/, "the old recaptchaToken field still works");
  assert.match(apply, /key === "captchaToken" \|\| key === "captchaProvider"/, "neither field is stored as an answer");
}
