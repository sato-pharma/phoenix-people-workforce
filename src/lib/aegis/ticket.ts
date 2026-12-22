import { randomBytes, sign, type KeyObject } from "node:crypto";

/**
 * THE WAY IN TO AEGIS: a ticket that names one person, good for one use within two minutes.
 *
 * Phoenix signs it after the person typed their Phoenix password again; AEGIS checks it with the public
 * half of the key and opens the page where they choose an AEGIS password. It signs nobody in, there or
 * here. It travels in the part of the address after "#", which a browser never sends to a server, so it
 * is in no access log on the way.
 *
 * The shape is a contract with AEGIS (src/lib/phoenix-entry.ts there): change both or neither.
 */
export const AEGIS_TICKET_SECONDS = 120;
const PREFIX = "aegis-entry.v1.";

export function signAegisTicket(hrId: string, key: KeyObject, now = Date.now()): string {
  const iat = Math.floor(now / 1000);
  const payload = Buffer.from(
    JSON.stringify({ aud: "aegis", by: "password", exp: iat + AEGIS_TICKET_SECONDS, hr: hrId, iat, jti: randomBytes(18).toString("base64url") }),
  ).toString("base64url");
  return `${payload}.${sign(null, Buffer.from(PREFIX + payload), key).toString("base64url")}`;
}

export function aegisEntryAddress(origin: string, ticket: string): string {
  return `${origin}/set-up/phoenix#t=${ticket}`;
}
