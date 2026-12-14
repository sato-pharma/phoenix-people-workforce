import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { readFileSync } from "node:fs";

import {
  BADGE_ACHIEVEMENTS,
  badgeSigningKey,
  buildCredential,
  coachingBadgeTitle,
  recipientIdentity,
  signCredential,
  verifyBadgeJwt,
} from "../src/lib/badges/open-badges.ts";

// Open Badges 3.0 (owner, 15 Dec 2026): a completed field coaching earns the coached rep a badge, signed
// with Sato Pharma's Ed25519 key, that anyone can check. The key here is a throwaway made by the test.

const BASE = "https://phoenix-hr.satopharma.com";

function throwawayPem(): string {
  return generateKeyPairSync("ed25519").privateKey.export({ format: "pem", type: "pkcs8" }).toString();
}

export function runOpenBadgesTests() {
  // --- the key: only an Ed25519 key is ever used; unset means nothing is issued --------------------
  assert.equal(badgeSigningKey(undefined), null, "no key set: nothing is issued, nothing fails");
  assert.equal(badgeSigningKey("   "), null);
  assert.equal(badgeSigningKey("not a key"), null, "an unreadable key is refused, never guessed at");
  const rsa = generateKeyPairSync("rsa", { modulusLength: 1024 }).privateKey.export({ format: "pem", type: "pkcs8" }).toString();
  assert.equal(badgeSigningKey(rsa), null, "only Ed25519 signs a badge");
  const pem = throwawayPem();
  const key = badgeSigningKey(pem);
  assert.ok(key, "a PKCS#8 Ed25519 key is read");
  assert.ok(badgeSigningKey(pem.replace(/\n/g, "\\n")), "a key pasted on one line with \\n still reads (Railway variables)");

  // --- the credential is an Open Badges 3.0 OpenBadgeCredential -------------------------------------
  const credential = buildCredential(
    { achievement: "coaching-completed", detail: coachingBadgeTitle("2026-12-12"), id: "6f1c2a1e-0000-4000-8000-000000000001", issuedAt: new Date("2026-12-15T08:00:00Z"), recipientEmail: "Rep@SatoPharma.com", recipientName: "A Rep" },
    BASE,
    "fixedsalt",
  );
  assert.deepEqual(credential.type, ["VerifiableCredential", "OpenBadgeCredential"]);
  assert.ok(credential["@context"].includes("https://purl.imsglobal.org/spec/ob/v3p0/context-3.0.3.json"), "the Open Badges 3.0 context");
  assert.equal(credential.id, `${BASE}/badges/6f1c2a1e-0000-4000-8000-000000000001`, "the badge points to its own public check page");
  assert.equal(credential.issuer.id, `${BASE}/api/public/badges/issuer`);
  assert.equal(credential.credentialSubject.achievement.name, BADGE_ACHIEVEMENTS["coaching-completed"].name);
  assert.equal(credential.name, "Coaching completed: Field coaching, 12 Dec 2026");
  const serialized = JSON.stringify(credential);
  assert.ok(!serialized.toLowerCase().includes("rep@satopharma.com"), "the work email never appears in a badge — only its salted hash");
  assert.deepEqual(credential.credentialSubject.identifier?.[0], recipientIdentity("rep@satopharma.com", "fixedsalt"), "the email is hashed lower-cased, with the badge's own salt");

  // --- signed and verified; every forgery refused ------------------------------------------------
  const jwt = signCredential(credential, key);
  const checked = verifyBadgeJwt(jwt, key.publicJwk);
  assert.equal(checked.ok, true, "a badge Sato Pharma signed checks against Sato Pharma's key");
  assert.deepEqual(checked.ok && checked.credential, credential);

  const [header, payload, signature] = jwt.split(".");
  const forged = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
  forged.vc.credentialSubject.name = "Someone Else";
  const forgedJwt = `${header}.${Buffer.from(JSON.stringify(forged)).toString("base64url")}.${signature}`;
  assert.equal(verifyBadgeJwt(forgedJwt, key.publicJwk).ok, false, "a badge edited after signing (another name) is refused");

  const other = badgeSigningKey(throwawayPem());
  assert.ok(other);
  assert.equal(verifyBadgeJwt(signCredential(credential, other), key.publicJwk).ok, false, "a badge signed by any other key is refused — even one that names itself in its header");

  const unsigned = `${Buffer.from(JSON.stringify({ alg: "none", typ: "JWT" })).toString("base64url")}.${payload}.`;
  assert.equal(verifyBadgeJwt(unsigned, key.publicJwk).ok, false, "alg none is refused");
  assert.equal(verifyBadgeJwt("garbage", key.publicJwk).ok, false);

  // --- the date on the badge ---------------------------------------------------------------------
  assert.equal(coachingBadgeTitle("2026-01-05"), "Field coaching, 5 Jan 2026");
  assert.equal(coachingBadgeTitle("not a date"), "Field coaching");

  // --- wired where the chain completes, after the reply, once per report --------------------------
  const service = readFileSync(new URL("../src/lib/coaching/rep-development/service.ts", import.meta.url), "utf8");
  const secondLine = service.slice(service.indexOf(`if (action === "second-line-acknowledge")`), service.indexOf(`if (action === "not-held")`));
  assert.match(secondLine, /afterResponse\("open_badge_coaching_completed"[\s\S]*?issueBadge\(\{ achievement: "coaching-completed", hrId: existing\.rep_hr_id/, "the coached rep earns the badge when the second line completes the chain");
  const migration = readFileSync(new URL("../supabase/migrations/20261215003709_employee_open_badges.sql", import.meta.url), "utf8");
  assert.match(migration, /unique \(achievement, source_type, source_id, hr_id\)/, "one badge per report and rep — a repeated acknowledgement never issues a second");
  const page = readFileSync(new URL("../app/badges/[id]/page.tsx", import.meta.url), "utf8");
  assert.ok(!/hr_?id/i.test(page.replace(/loadPublicBadge/g, "")), "the public badge page never shows an HR id");
}
