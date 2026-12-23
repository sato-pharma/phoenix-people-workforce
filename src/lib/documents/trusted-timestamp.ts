// Trusted timestamps (RFC 3161) on accepted offers and resignations (owner, 14 Dec 2026: "Trusted timestamps
// (FreeTSA, DigiCert)"). When one of those records is saved, its exact content (canonical JSON) is hashed
// with SHA-256 and the HASH ALONE is sent to an outside timestamp authority, which signs "this hash existed
// at this time". The signed token and the hashed bytes are kept in public.document_trusted_timestamps, so the
// record can later be proven to have existed, unchanged, at that moment — by anyone, with openssl:
//   openssl ts -verify -data <document bytes> -in <token> -token_in -CAfile <authority's CA>
//
// FreeTSA first (free, no key), DigiCert's public timestamp server second (free, no key). Nothing personal
// leaves Phoenix: a SHA-256 hash reveals nothing about what was hashed.
//
// A stamp is BEST EFFORT and never in the way: it runs after the reply (afterResponse), each authority has a
// 8-second deadline, and when both fail the row is written as status 'failed' with the reason, so a missing
// stamp is visible rather than silent.

import { createHash, randomBytes } from "node:crypto";

import { logError } from "@/lib/observability/log";
import { getSupabaseAdmin } from "@/lib/supabase/server";

export type TimestampAuthority = { id: "freetsa" | "digicert"; url: string };

export const TIMESTAMP_AUTHORITIES: readonly TimestampAuthority[] = [
  { id: "freetsa", url: "https://freetsa.org/tsr" },
  // DigiCert serves RFC 3161 over plain HTTP only; the token is signed, so the transport adds nothing to trust.
  { id: "digicert", url: "http://timestamp.digicert.com" },
];

const TSA_TIMEOUT_MS = 8000;
const MAX_RESPONSE_BYTES = 64 * 1024;

// ── DER, just enough of it ────────────────────────────────────────────────────────────────────────

function derLength(length: number): Buffer {
  if (length < 0x80) return Buffer.from([length]);
  const bytes: number[] = [];
  for (let rest = length; rest > 0; rest >>= 8) bytes.unshift(rest & 0xff);
  return Buffer.from([0x80 | bytes.length, ...bytes]);
}

export function der(tag: number, content: Buffer): Buffer {
  return Buffer.concat([Buffer.from([tag]), derLength(content.length), content]);
}

/** A DER INTEGER from unsigned big-endian bytes (a leading 0x00 keeps it positive). */
function derUnsignedInteger(bytes: Buffer): Buffer {
  let start = 0;
  while (start < bytes.length - 1 && bytes[start] === 0) start += 1;
  const trimmed = bytes.subarray(start);
  return der(0x02, trimmed[0] & 0x80 ? Buffer.concat([Buffer.from([0]), trimmed]) : trimmed);
}

// 2.16.840.1.101.3.4.2.1 — SHA-256.
const SHA256_OID = Buffer.from([0x06, 0x09, 0x60, 0x86, 0x48, 0x01, 0x65, 0x03, 0x04, 0x02, 0x01]);
const SHA256_ALGORITHM = der(0x30, Buffer.concat([SHA256_OID, Buffer.from([0x05, 0x00])]));

/** TimeStampReq { version 1, messageImprint { sha-256, hash }, nonce, certReq TRUE }. */
export function buildTimeStampRequest(sha256: Buffer, nonce: Buffer): Buffer {
  if (sha256.length !== 32) throw new Error("A timestamp request needs a 32-byte SHA-256 hash.");
  const imprint = der(0x30, Buffer.concat([SHA256_ALGORITHM, der(0x04, sha256)]));
  return der(
    0x30,
    Buffer.concat([der(0x02, Buffer.from([0x01])), imprint, derUnsignedInteger(nonce), Buffer.from([0x01, 0x01, 0xff])]),
  );
}

type Tlv = { tag: number; start: number; contentStart: number; end: number };

function readTlv(buffer: Buffer, offset: number): Tlv {
  if (offset + 2 > buffer.length) throw new Error("truncated DER");
  const tag = buffer[offset];
  let length = buffer[offset + 1];
  let cursor = offset + 2;
  if (length & 0x80) {
    const count = length & 0x7f;
    if (count === 0 || count > 4 || cursor + count > buffer.length) throw new Error("bad DER length");
    length = 0;
    for (let i = 0; i < count; i += 1) length = length * 256 + buffer[cursor + i];
    cursor += count;
  }
  const end = cursor + length;
  if (end > buffer.length) throw new Error("truncated DER");
  return { contentStart: cursor, end, start: offset, tag };
}

function children(buffer: Buffer, parent: Tlv): Tlv[] {
  const out: Tlv[] = [];
  for (let offset = parent.contentStart; offset < parent.end; ) {
    const child = readTlv(buffer, offset);
    out.push(child);
    offset = child.end;
  }
  return out;
}

function content(buffer: Buffer, tlv: Tlv): Buffer {
  return buffer.subarray(tlv.contentStart, tlv.end);
}

function expectTag(tlv: Tlv | undefined, tag: number, what: string): Tlv {
  if (!tlv || tlv.tag !== tag) throw new Error(`unexpected DER in ${what}`);
  return tlv;
}

/** "20261215003012.5Z" → a Date. */
function parseGeneralizedTime(text: string): Date {
  const match = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})(?:[.,](\d+))?Z$/.exec(text);
  if (!match) throw new Error(`unreadable genTime ${text}`);
  const [, y, mo, d, h, mi, s, frac] = match;
  const ms = frac ? Math.round(Number(`0.${frac}`) * 1000) : 0;
  return new Date(Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(s), ms));
}

export type ParsedTimeStamp = { genTime: Date; serialNumber: string; token: Buffer };

/**
 * Reads a TimeStampResp: refuses anything but "granted" (0) or "grantedWithMods" (1), then reads the TSTInfo
 * inside the token and checks it is about OUR hash and OUR nonce — an authority answering for another request
 * is refused. The token's signature itself is checked by whoever verifies it later (openssl ts -verify).
 */
export function parseTimeStampResponse(response: Buffer, expected: { sha256: Buffer; nonce: Buffer }): ParsedTimeStamp {
  const root = expectTag(readTlv(response, 0), 0x30, "TimeStampResp");
  const [statusInfo, tokenTlv] = children(response, root);
  const status = expectTag(children(response, expectTag(statusInfo, 0x30, "PKIStatusInfo"))[0], 0x02, "PKIStatus");
  const statusValue = content(response, status).readUIntBE(0, Math.min(6, status.end - status.contentStart));
  if (statusValue !== 0 && statusValue !== 1) throw new Error(`timestamp refused (PKIStatus ${statusValue})`);
  const token = expectTag(tokenTlv, 0x30, "TimeStampToken");

  // ContentInfo { OID signedData, [0] { SignedData { version, digestAlgorithms, encapContentInfo, … } } }
  const [, explicitSigned] = children(response, token);
  const signedData = expectTag(children(response, expectTag(explicitSigned, 0xa0, "ContentInfo content"))[0], 0x30, "SignedData");
  const encap = expectTag(children(response, signedData)[2], 0x30, "EncapsulatedContentInfo");
  const eContentWrapper = expectTag(children(response, encap)[1], 0xa0, "eContent");
  const eContent = expectTag(children(response, eContentWrapper)[0], 0x04, "eContent OCTET STRING");
  const tstBytes = content(response, eContent);

  // TSTInfo { version, policy, messageImprint, serialNumber, genTime, accuracy?, ordering?, nonce?, … }
  const tst = expectTag(readTlv(tstBytes, 0), 0x30, "TSTInfo");
  const fields = children(tstBytes, tst);
  const imprint = expectTag(fields[2], 0x30, "messageImprint");
  const hashed = expectTag(children(tstBytes, imprint)[1], 0x04, "hashedMessage");
  if (!content(tstBytes, hashed).equals(expected.sha256)) throw new Error("the timestamp is for a different hash");
  const serial = expectTag(fields[3], 0x02, "serialNumber");
  const genTime = parseGeneralizedTime(content(tstBytes, expectTag(fields[4], 0x18, "genTime")).toString("ascii"));
  const nonceField = fields.slice(5).find((field) => field.tag === 0x02);
  const nonce = nonceField ? content(tstBytes, nonceField) : null;
  const strip = (bytes: Buffer) => {
    let start = 0;
    while (start < bytes.length - 1 && bytes[start] === 0) start += 1;
    return bytes.subarray(start);
  };
  if (!nonce || !strip(nonce).equals(strip(expected.nonce))) throw new Error("the timestamp does not answer our nonce");

  return {
    genTime,
    serialNumber: content(tstBytes, serial).toString("hex"),
    token: Buffer.from(response.subarray(token.start, token.end)),
  };
}

// ── Asking an authority ───────────────────────────────────────────────────────────────────────────

export type StampResult =
  | { ok: true; authority: TimestampAuthority["id"]; genTime: Date; serialNumber: string; token: Buffer }
  | { ok: false; error: string };

/**
 * An authority's answer, refused past `maxBytes` WITHOUT holding the rest in memory: the declared
 * length is checked first, then the body is read chunk by chunk and dropped at the limit. A real
 * token is a few kilobytes; one authority is reached over plain HTTP, so a faulty or intercepted
 * reply must not be able to fill the web process before it is judged too large.
 */
async function readBoundedBody(res: Response, maxBytes: number): Promise<Buffer> {
  const declared = Number(res.headers.get("content-length") ?? "");
  if (Number.isFinite(declared) && declared > maxBytes) {
    await res.body?.cancel().catch(() => undefined);
    throw new Error("response too large");
  }
  if (!res.body) {
    const whole = Buffer.from(await res.arrayBuffer());
    if (whole.length > maxBytes) throw new Error("response too large");
    return whole;
  }
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      throw new Error("response too large");
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

export async function requestTimestamp(sha256: Buffer, authorities: readonly TimestampAuthority[] = TIMESTAMP_AUTHORITIES): Promise<StampResult> {
  const errors: string[] = [];
  for (const authority of authorities) {
    const nonce = randomBytes(8);
    try {
      const res = await fetch(authority.url, {
        body: new Uint8Array(buildTimeStampRequest(sha256, nonce)),
        headers: { "content-type": "application/timestamp-query" },
        method: "POST",
        signal: AbortSignal.timeout(TSA_TIMEOUT_MS),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = await readBoundedBody(res, MAX_RESPONSE_BYTES);
      const parsed = parseTimeStampResponse(body, { nonce, sha256 });
      return { authority: authority.id, ok: true, ...parsed };
    } catch (error) {
      errors.push(`${authority.id}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return { error: errors.join("; "), ok: false };
}

// ── What is stamped ──────────────────────────────────────────────────────────────────────────────

/** JSON with keys sorted at every level, so the same record always hashes to the same bytes. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value ?? null);
  // A Date has no keys of its own: left to the object branch it hashed as {} and two times read alike.
  if (value instanceof Date) return JSON.stringify(Number.isNaN(value.getTime()) ? null : value.toISOString());
  if (Array.isArray(value)) return `[${value.map((item) => canonicalJson(item)).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, item]) => item !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`).join(",")}}`;
}

export type StampSubject = "offer_acceptance" | "resignation";

/** SHA-256 in hex — how a photo enters a stamped record: its digest proves it, without copying it. */
export function sha256Hex(bytes: Buffer): string {
  return createHash("sha256").update(bytes).digest("hex");
}

/**
 * Stamps one record and keeps the result. Never throws: a stamp must never fail the save it follows.
 * Returns the row's status for the caller's log.
 */
export async function stampRecord(input: { subjectType: StampSubject; subjectId: string; record: unknown }): Promise<"stamped" | "failed" | "not_saved"> {
  let document: string;
  let hash: Buffer;
  try {
    document = canonicalJson({ record: input.record, stampedAs: input.subjectType, subjectId: input.subjectId, v: 1 });
    hash = createHash("sha256").update(document, "utf8").digest();
  } catch (error) {
    // A record that cannot be written out (one that holds itself, say) is not stamped; the save it follows stands.
    logError("A record could not be written out for its trusted timestamp", {
      error,
      labels: { event: "trusted_timestamp_not_saved", subject: input.subjectType },
    });
    return "not_saved";
  }
  const result = await requestTimestamp(hash);
  const row = result.ok
    ? {
        authority: result.authority,
        gen_time: result.genTime.toISOString(),
        serial_number: result.serialNumber,
        status: "stamped",
        token_base64: result.token.toString("base64"),
      }
    : { error: result.error.slice(0, 1000), status: "failed" };
  if (!result.ok) {
    logError("No timestamp authority answered — the record is kept without a trusted timestamp", {
      labels: { event: "trusted_timestamp_failed", subject: input.subjectType },
    });
  }
  try {
    const { error } = await getSupabaseAdmin()
      .from("document_trusted_timestamps")
      .insert({ document, sha256: hash.toString("hex"), subject_id: input.subjectId, subject_type: input.subjectType, ...row });
    if (error) throw error;
    return result.ok ? "stamped" : "failed";
  } catch (error) {
    logError("A trusted timestamp could not be saved", { error, labels: { event: "trusted_timestamp_not_saved", subject: input.subjectType } });
    return "not_saved";
  }
}
