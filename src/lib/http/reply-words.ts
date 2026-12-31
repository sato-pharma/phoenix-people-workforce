/**
 * What a screen SAYS when Phoenix answered and the answer was no.
 *
 * A refusal travels as `{ error: "employee_save_failed", message: "A sentence." }`. Some routes send the code
 * alone, and a screen written `payload.message ?? payload.error` then prints "forbidden" to a person. This
 * reads the reply in the right order: the sentence; an `error` that is itself a sentence; plain words for the
 * few codes that mean the same thing everywhere; else what the screen was trying to do.
 *
 * WORDS ONLY. A screen that has to ACT on a code still reads `payload.error` itself.
 * A request that never reached Phoenix is another matter: src/lib/http/connection-words.ts.
 */

const EVERYWHERE: Readonly<Record<string, string>> = {
  forbidden: "You do not have access to do this.",
  no_session: "You have been signed out. Refresh the page and sign in again.",
  not_authenticated: "You have been signed out. Refresh the page and sign in again.",
  not_found: "This is no longer here. Refresh the page.",
  rate_limited: "Too many tries in a short time. Wait a minute, then try again.",
  too_large: "This file is too large.",
  unauthenticated: "You have been signed out. Refresh the page and sign in again.",
  unauthorized: "You have been signed out. Refresh the page and sign in again.",
};

/** A code is one run of small letters, "not_found"; anything else was written for a person. */
const CODE = /^[a-z0-9]+(?:[_.-][a-z0-9]+)*$/;

function sentence(value: unknown): string {
  const text = typeof value === "string" ? value.trim() : "";
  return CODE.test(text) ? "" : text;
}

export function replyMessage(reply: { error?: unknown; message?: unknown } | null | undefined, fallback: string): string {
  const code = typeof reply?.error === "string" ? reply.error.trim().toLowerCase() : "";
  return sentence(reply?.message) || sentence(reply?.error) || (Object.hasOwn(EVERYWHERE, code) ? EVERYWHERE[code] : fallback);
}
