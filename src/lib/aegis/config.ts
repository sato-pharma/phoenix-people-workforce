/**
 * AEGIS INSIDE PHOENIX: what the host has to say before anything of it runs (docs/aegis-in-phoenix.md).
 *
 * AEGIS is the company's quality system: its own code, database, sign-in and hosting. Phoenix does three
 * things for it, and nothing else: it shows people the short messages AEGIS prepared for them; it
 * vouches for a person who wants to choose their first AEGIS password (they are signed in here and typed
 * their Phoenix password again); and it shows HR what a leaver still holds there, and its audit and
 * training days (hr.ts).
 *
 * Three variables, each off until it is set, so the code can ship before any of them exists:
 *   - AEGIS_URL                 the address of AEGIS (https). Unset: no page, no messages, no way in.
 *   - AEGIS_MESSAGES_TOKEN      the token AEGIS knows Phoenix by when it reads the messages, and what HR sees
 *                               of it (32+ characters). The worker needs it for the first, the page server for
 *                               the second.
 *   - AEGIS_ENTRY_PRIVATE_KEY   the private half of the Ed25519 key the way in is signed with: its 32 bytes,
 *                               base64url, 43 characters. AEGIS holds the public half only.
 */
import { createPrivateKey, type KeyObject } from "node:crypto";

type Env = Record<string, string | undefined>;

/** The address of AEGIS with nothing after the host, or null. Plain http is for a developer's own machine only. */
export function aegisOrigin(env: Env = process.env): string | null {
  try {
    const url = new URL(env.AEGIS_URL?.trim() ?? "");
    if (url.username || url.password) return null;
    return url.protocol === "https:" || (url.protocol === "http:" && url.hostname === "localhost") ? url.origin : null;
  } catch {
    return null;
  }
}

export function aegisMessagesToken(env: Env = process.env): string | null {
  const token = env.AEGIS_MESSAGES_TOKEN?.trim() ?? "";
  return /^\S{32,500}$/.test(token) ? token : null;
}

/** An Ed25519 private key as DER is this fixed head, then its 32 bytes (RFC 8410). */
const PKCS8_HEAD = Buffer.from("302e020100300506032b657004220420", "hex");

export function aegisEntryKey(env: Env = process.env): KeyObject | null {
  const value = env.AEGIS_ENTRY_PRIVATE_KEY?.trim() ?? "";
  if (!/^[A-Za-z0-9_-]{43}$/.test(value)) return null;
  return createPrivateKey({ format: "der", key: Buffer.concat([PKCS8_HEAD, Buffer.from(value, "base64url")]), type: "pkcs8" });
}
