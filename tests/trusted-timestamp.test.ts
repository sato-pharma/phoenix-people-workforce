import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";

import {
  buildTimeStampRequest,
  canonicalJson,
  der,
  parseTimeStampResponse,
  requestTimestamp,
  stampRecord,
} from "../src/lib/documents/trusted-timestamp.ts";

// Trusted timestamps (owner, 14 Dec 2026: "Trusted timestamps (FreeTSA, DigiCert)") — each accepted offer
// and each recorded resignation is sealed by an outside RFC 3161 authority. These tests build the
// authority's answer by hand, so they run offline, and pin the three refusals that make a stamp worth
// anything: a token for another hash, a token for another request (nonce), and a refused status.

const SHA256_ALGORITHM = der(0x30, Buffer.from([0x06, 0x09, 0x60, 0x86, 0x48, 0x01, 0x65, 0x03, 0x04, 0x02, 0x01, 0x05, 0x00]));
const SIGNED_DATA_OID = Buffer.from([0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x07, 0x02]);
const TST_INFO_OID = Buffer.from([0x06, 0x0b, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x09, 0x10, 0x01, 0x04]);
const POLICY_OID = Buffer.from([0x06, 0x03, 0x2a, 0x03, 0x04]);

function nonceInteger(nonce: Buffer): Buffer {
  return der(0x02, nonce[0] & 0x80 ? Buffer.concat([Buffer.from([0]), nonce]) : nonce);
}

/** A TimeStampResp as an authority sends it — the signature is not checked here, only the TSTInfo. */
function response(input: { hash: Buffer; nonce: Buffer; status?: number; genTime?: string; serial?: Buffer }): { body: Buffer; token: Buffer } {
  const tstInfo = der(
    0x30,
    Buffer.concat([
      der(0x02, Buffer.from([1])),
      POLICY_OID,
      der(0x30, Buffer.concat([SHA256_ALGORITHM, der(0x04, input.hash)])),
      der(0x02, input.serial ?? Buffer.from([0x0a, 0xc8])),
      der(0x18, Buffer.from(input.genTime ?? "20261215003012.5Z", "ascii")),
      nonceInteger(input.nonce),
    ]),
  );
  const signedData = der(
    0x30,
    Buffer.concat([der(0x02, Buffer.from([3])), der(0x31, Buffer.alloc(0)), der(0x30, Buffer.concat([TST_INFO_OID, der(0xa0, der(0x04, tstInfo))]))]),
  );
  const token = der(0x30, Buffer.concat([SIGNED_DATA_OID, der(0xa0, signedData)]));
  const body = der(0x30, Buffer.concat([der(0x30, der(0x02, Buffer.from([input.status ?? 0]))), token]));
  return { body, token };
}

const HASH = Buffer.alloc(32, 0x5a);
const OTHER_HASH = Buffer.alloc(32, 0x5b);
const NONCE = Buffer.from([0x81, 2, 3, 4, 5, 6, 7, 8]);

async function serve(handler: (req: IncomingMessage, res: ServerResponse) => void) {
  const server = createServer(handler);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("expected a TCP address");
  return { url: `http://127.0.0.1:${address.port}/tsr`, close: () => new Promise<void>((resolve) => server.close(() => resolve())) };
}

export async function runTrustedTimestampTests() {
  // --- the request carries our hash, our nonce and asks for the certificate ----------------------
  const request = buildTimeStampRequest(HASH, NONCE);
  assert.equal(request[0], 0x30, "a TimeStampReq is a DER SEQUENCE");
  assert.ok(request.includes(HASH), "the request carries the record's SHA-256");
  assert.deepEqual([...request.subarray(-3)], [0x01, 0x01, 0xff], "certReq TRUE, so the token carries the authority's certificate for a later verify");
  assert.throws(() => buildTimeStampRequest(Buffer.alloc(31), NONCE), /32-byte/, "only a SHA-256 is ever sent");

  // --- a granted answer for OUR hash and OUR nonce is read --------------------------------------
  const good = response({ hash: HASH, nonce: NONCE });
  const parsed = parseTimeStampResponse(good.body, { nonce: NONCE, sha256: HASH });
  assert.equal(parsed.genTime.toISOString(), "2026-12-15T00:30:12.500Z", "the authority's own time, fractions kept");
  assert.equal(parsed.serialNumber, "0ac8");
  assert.ok(parsed.token.equals(good.token), "the whole TimeStampToken is kept — it is what a verifier needs");
  assert.equal(parseTimeStampResponse(response({ hash: HASH, nonce: NONCE, status: 1 }).body, { nonce: NONCE, sha256: HASH }).serialNumber, "0ac8", "grantedWithMods is still a stamp");

  // --- the three refusals that make a stamp worth anything --------------------------------------
  assert.throws(
    () => parseTimeStampResponse(response({ hash: OTHER_HASH, nonce: NONCE }).body, { nonce: NONCE, sha256: HASH }),
    /different hash/,
    "a token for another document is refused — it would 'prove' a record that was never stamped",
  );
  assert.throws(
    () => parseTimeStampResponse(response({ hash: HASH, nonce: Buffer.from([9, 9, 9, 9, 9, 9, 9, 9]) }).body, { nonce: NONCE, sha256: HASH }),
    /nonce/,
    "a token answering another request (a replayed or cached answer) is refused",
  );
  assert.throws(
    () => parseTimeStampResponse(response({ hash: HASH, nonce: NONCE, status: 2 }).body, { nonce: NONCE, sha256: HASH }),
    /refused/,
    "a rejection (PKIStatus 2) is never saved as a stamp",
  );
  assert.throws(() => parseTimeStampResponse(Buffer.from([0x30, 0x05, 0x01]), { nonce: NONCE, sha256: HASH }), /DER/, "garbage is refused, not half-read");

  // --- the same record always hashes to the same bytes ------------------------------------------
  assert.equal(
    canonicalJson({ b: 1, a: { d: 2, c: [3, { f: 1, e: 2 }] }, skipped: undefined }),
    '{"a":{"c":[3,{"e":2,"f":1}],"d":2},"b":1}',
    "keys sorted at every level, undefined dropped — otherwise a re-check of the same record would not match its stamp",
  );
  assert.equal(canonicalJson({ name: "عمر" }), '{"name":"عمر"}', "Arabic answers stay as written");
  assert.equal(canonicalJson({ at: new Date("2026-12-23T10:00:00Z") }), '{"at":"2026-12-23T10:00:00.000Z"}', "a Date is its time, never {}");
  const holdsItself: Record<string, unknown> = {};
  holdsItself.self = holdsItself;
  assert.equal(await stampRecord({ record: holdsItself, subjectId: "x", subjectType: "resignation" }), "not_saved", "a record that cannot be written out never fails the save it follows");

  // --- FreeTSA down → DigiCert; both down → a failure, never a throw ----------------------------
  const hangUp = await serve((req) => req.socket.destroy());
  const authority = await serve((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      const body = Buffer.concat(chunks);
      // TimeStampReq: 30 len | 02 01 01 | imprint (51 bytes, hash at 24..56) | 02 len nonce | 01 01 ff
      const hash = body.subarray(24, 56);
      const nonce = body.subarray(58, 58 + body[57]);
      res.writeHead(200, { "content-type": "application/timestamp-reply" });
      res.end(response({ hash, nonce }).body);
    });
  });
  try {
    const fallback = await requestTimestamp(HASH, [
      { id: "freetsa", url: hangUp.url },
      { id: "digicert", url: authority.url },
    ]);
    assert.equal(fallback.ok, true, `when the first authority is down the second one stamps${fallback.ok ? "" : ` (${fallback.error})`}`);
    assert.equal(fallback.ok && fallback.authority, "digicert");

    const none = await requestTimestamp(HASH, [
      { id: "freetsa", url: hangUp.url },
      { id: "digicert", url: hangUp.url },
    ]);
    assert.equal(none.ok, false, "no authority answering is a recorded failure");
    assert.match(!none.ok ? none.error : "", /freetsa: .*digicert: /, "the failure names both authorities");
  } finally {
    await hangUp.close();
    await authority.close();
  }

  // --- an oversized answer is refused at the limit, never read whole ------------------------------
  // One says how long it is; the other streams with no length. Both pass 64 KB and both are refused.
  const declaresTooMuch = await serve((_req, res) => {
    res.writeHead(200, { "content-length": String(200 * 1024), "content-type": "application/timestamp-reply" });
    res.end(Buffer.alloc(200 * 1024));
  });
  const streamsTooMuch = await serve((_req, res) => {
    res.writeHead(200, { "content-type": "application/timestamp-reply" });
    res.write(Buffer.alloc(48 * 1024));
    res.end(Buffer.alloc(48 * 1024));
  });
  try {
    const tooLarge = await requestTimestamp(HASH, [
      { id: "freetsa", url: declaresTooMuch.url },
      { id: "digicert", url: streamsTooMuch.url },
    ]);
    assert.equal(tooLarge.ok, false, "an answer past the limit is never a stamp");
    assert.match(
      !tooLarge.ok ? tooLarge.error : "",
      /freetsa: response too large; digicert: response too large/,
      "refused by its declared length, and refused mid-stream when it declares none",
    );
  } finally {
    await declaresTooMuch.close();
    await streamsTooMuch.close();
  }

  // --- wired where the owner asked, after the response, photos by digest only -------------------
  const offer = readFileSync(new URL("../app/api/public/offer-acceptance/[token]/route.ts", import.meta.url), "utf8");
  assert.match(offer, /afterResponse\("trusted_timestamp_offer_acceptance"[\s\S]*?subjectType: "offer_acceptance"/, "the accepted offer is stamped, after the candidate's answer has gone");
  assert.match(offer, /sha256Hex\(photo\.bytes\)/, "ID photos enter the stamped record as SHA-256 digests, never copied");
  const resign = readFileSync(new URL("../app/api/employees/[hrId]/resign/route.ts", import.meta.url), "utf8");
  assert.match(resign, /afterResponse\("trusted_timestamp_resignation"[\s\S]*?subjectType: "resignation"/, "the recorded resignation is stamped, after the reply");
}
