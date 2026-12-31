import { createSign } from "node:crypto";
import { readOutsideJson } from "@/lib/http/outside-reply";

/**
 * A Google sign-in for a service account and ONE scope (the standard JWT bearer flow).
 *
 * A token minted for one scope answers 403 on another service, so the caller names its scope and nothing here is
 * shared between services. The Android Management, Search Console, Drive and Sheets readers each spell this flow for
 * themselves from before this file existed.
 */

const TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";

export type GoogleServiceAccountKey = { client_email: string; private_key: string };

/** A service-account JSON, raw or base64. Null when it cannot be read; the value itself is never in an error. */
export function parseServiceAccountKey(value: string): GoogleServiceAccountKey | null {
  try {
    const text = value.trim();
    const raw = text.startsWith("{") ? text : Buffer.from(text, "base64").toString("utf8");
    // A leading BOM survives several copy paths and makes JSON.parse fail on character 0.
    const parsed = JSON.parse(raw.replace(/^\uFEFF/, "")) as Partial<GoogleServiceAccountKey>;
    if (typeof parsed.client_email !== "string" || typeof parsed.private_key !== "string") return null;
    return { client_email: parsed.client_email, private_key: parsed.private_key };
  } catch {
    return null;
  }
}

const base64Url = (value: Buffer | string) => Buffer.from(value).toString("base64url");

export async function mintServiceAccountToken(input: {
  key: GoogleServiceAccountKey;
  scope: string;
  fetchImpl: typeof fetch;
  nowMs: number;
  timeoutMs: number;
}): Promise<string> {
  const nowSeconds = Math.floor(input.nowMs / 1000);
  const claims = { aud: TOKEN_ENDPOINT, exp: nowSeconds + 3600, iat: nowSeconds, iss: input.key.client_email, scope: input.scope };
  const unsigned = `${base64Url(JSON.stringify({ alg: "RS256", typ: "JWT" }))}.${base64Url(JSON.stringify(claims))}`;
  const signer = createSign("RSA-SHA256");
  signer.update(unsigned);
  const assertion = `${unsigned}.${base64Url(signer.sign(input.key.private_key))}`;

  const response = await input.fetchImpl(TOKEN_ENDPOINT, {
    body: new URLSearchParams({ assertion, grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer" }),
    headers: { "content-type": "application/x-www-form-urlencoded" },
    method: "POST",
    signal: AbortSignal.timeout(input.timeoutMs),
  });
  if (!response.ok) throw new Error(`Google refused the sign-in (${response.status})`);
  const payload = (await readOutsideJson(response, "Google")) as { access_token?: string };
  if (!payload.access_token) throw new Error("Google's sign-in returned no token");
  return payload.access_token;
}
