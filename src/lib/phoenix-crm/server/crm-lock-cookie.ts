/**
 * Phoenix CRM's lock: the signed cookie that says this sign-in opened it, and when.
 *
 * Modelled on `src/lib/auth/seat-view-token.ts`: its own format and its own key, derived from PHOENIX_AUTH_SECRET with a
 * fixed label, so no other token can pass as one and it can pass as no other. It never stands alone: it names the sign-in
 * (`sid`) it was given to and is honoured on top of that one only, so signing out, or signing in on another phone with the
 * same password, leaves it worth nothing.
 */

import { createHmac, timingSafeEqual } from "node:crypto";

import { cookies } from "next/headers";

import { phoenixSessionCookieName, verifySessionToken } from "@/lib/auth/session-token";
import { CRM_LOCK_SAVES_MS } from "@/lib/phoenix-crm/lock-rules";

export const CRM_LOCK_COOKIE_NAME = "phoenix_crm_open";
const TOKEN_PREFIX = "cl1";
const KEY_LABEL = "phoenix-crm-lock-v1";

function sign(value: string): string {
  const secret = process.env.PHOENIX_AUTH_SECRET?.trim();
  if (!secret) throw new Error("PHOENIX_AUTH_SECRET is required to open Phoenix CRM.");
  const signingKey = createHmac("sha256", secret).update(KEY_LABEL).digest();
  return createHmac("sha256", signingKey).update(value).digest("base64url");
}

export function createCrmLockToken(input: { sid: string; openedAtMs: number }): string {
  const body = `${TOKEN_PREFIX}.${Buffer.from(JSON.stringify({ sid: input.sid, at: input.openedAtMs })).toString("base64url")}`;
  return `${body}.${sign(body)}`;
}

/** When this sign-in opened the CRM, or null: no cookie, a forged one, another sign-in's, or one a day old. */
export function readCrmLockToken(token: string | null | undefined, sid: string, nowMs: number): number | null {
  const [prefix, payload, signature, ...rest] = (token ?? "").split(".");
  if (prefix !== TOKEN_PREFIX || !payload || !signature || rest.length > 0) return null;
  const received = Buffer.from(signature);
  const wanted = Buffer.from(sign(`${prefix}.${payload}`));
  if (received.length !== wanted.length || !timingSafeEqual(received, wanted)) return null;
  try {
    const { sid: owner, at } = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { sid?: unknown; at?: unknown };
    if (owner !== sid || typeof at !== "number" || at > nowMs + 60_000 || nowMs - at >= CRM_LOCK_SAVES_MS) return null;
    return at;
  } catch {
    return null;
  }
}

export type CrmOpening = { sid: string | null; openedAt: number | null };

/**
 * 🔴 THE COOKIE MUST BE THE SIGN-IN OF THE PERSON WHO WAS LET IN. A request can carry one person's cookies and another's token
 * in its header: the header lets it in, and the cookies would then have lent it somebody else's opening.
 */
export function crmOpeningOf(input: { sessionToken: string | null | undefined; lockToken: string | null | undefined; loginId: string | null | undefined; nowMs: number }): CrmOpening {
  const session = verifySessionToken(input.sessionToken);
  const same = session && input.loginId && session.loginId.trim().toLowerCase() === input.loginId.trim().toLowerCase();
  const sid = same ? session.sid : null;
  return { sid, openedAt: sid ? readCrmLockToken(input.lockToken, sid, input.nowMs) : null };
}

/** The sign-in this login's request came from, and when it last opened the CRM. Both null where there is no browser behind it. */
export async function currentCrmOpening(loginId: string | null | undefined): Promise<CrmOpening> {
  try {
    const store = await cookies();
    return crmOpeningOf({ sessionToken: store.get(phoenixSessionCookieName)?.value, lockToken: store.get(CRM_LOCK_COOKIE_NAME)?.value, loginId, nowMs: Date.now() });
  } catch {
    // Read as "not opened", never as "opened".
    return { sid: null, openedAt: null };
  }
}

/** The cookie the answer to a good opening carries. It outlives the 3 hours of the pages, so a form still being filled in can be saved. */
export function crmLockCookie(sid: string, openedAtMs: number) {
  return {
    httpOnly: true,
    maxAge: CRM_LOCK_SAVES_MS / 1000,
    name: CRM_LOCK_COOKIE_NAME,
    path: "/",
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    value: createCrmLockToken({ sid, openedAtMs }),
  };
}
