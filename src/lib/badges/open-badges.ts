// Open Badges 3.0 (owner, 15 Dec 2026: "Open Badges 3.0"; earned by "Coaching completed" and "Training
// passed" — the second from BOTH an HR-recorded pass and the signed PV training sheets, his "both").
// Each badge is a W3C Verifiable Credential of type
// OpenBadgeCredential, signed as a VC-JWT with Ed25519 (EdDSA). Anyone can check one without Phoenix
// being asked anything: the issuer profile and its public key are public pages, and the JWT carries the
// public key in its header.
//
// The private key is the owner's: OPEN_BADGES_SIGNING_KEY holds it (PKCS#8 PEM, Ed25519), set by him on
// Railway. Until it is set, nothing is issued and nothing fails — `badgeSigningKey()` answers null.

import { createHash, createPrivateKey, createPublicKey, randomBytes, sign, verify, type KeyObject } from "node:crypto";

import { badgeDayLabel } from "./badge-day";

export const BADGE_ACHIEVEMENTS = {
  "coaching-completed": {
    achievementType: "Achievement",
    criteria: "Completed a field coaching with their manager, signed off in Phoenix.",
    description: "Awarded by Sato Pharma when an employee completes a field coaching with their manager.",
    name: "Coaching completed",
  },
  // HR records the pass on /admin/training-passes (owner, 15 Dec 2026: "both").
  "training-passed": {
    achievementType: "Achievement",
    criteria: "Passed a Sato Pharma training, recorded by Human Resources in Phoenix.",
    description: "Awarded by Sato Pharma when an employee passes one of its trainings.",
    name: "Training passed",
  },
  // A signed pharmacovigilance training sheet (PV-FM-008) names the employee as attending — attendance,
  // never a score, so the badge says "completed" and not "passed".
  "pv-training-completed": {
    achievementType: "Achievement",
    criteria: "Attended Sato Pharma's pharmacovigilance training, on a training sheet signed by the attendee (PV-FM-008).",
    description: "Awarded by Sato Pharma when an employee completes its pharmacovigilance training.",
    name: "Pharmacovigilance training completed",
  },
  // The Super Admin awards it on /admin/training-passes (owner, 26 Dec 2026: "Badges for projects").
  "project-completed": {
    achievementType: "Achievement",
    criteria: "Was part of the team that completed this Sato Pharma project.",
    description: "Awarded by Sato Pharma to the people who completed one of its projects.",
    name: "Project completed",
  },
} as const;

export type BadgeAchievementId = keyof typeof BADGE_ACHIEVEMENTS;

export function isBadgeAchievementId(value: unknown): value is BadgeAchievementId {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(BADGE_ACHIEVEMENTS, value);
}

export { badgeDayLabel };

/** "Field coaching, 12 Dec 2026" — the day of the coaching, as the badge shows it. */
export function coachingBadgeTitle(visitDate: string): string {
  const day = badgeDayLabel(visitDate);
  return day ? `Field coaching, ${day}` : "Field coaching";
}

/** "Cardiology product training, 14 Dec 2026" — the training or the project, and its day. */
export function trainingBadgeTitle(trainingTitle: string, passedOn: string): string {
  const title = trainingTitle.trim().replace(/\s+/g, " ");
  const day = badgeDayLabel(passedOn);
  return day ? `${title}, ${day}` : title;
}

export const ISSUER_NAME = "Sato Pharma";
export const OB3_CONTEXT = [
  "https://www.w3.org/2018/credentials/v1",
  "https://purl.imsglobal.org/spec/ob/v3p0/context-3.0.3.json",
] as const;

// ── Where everything lives (absolute, so a badge copied anywhere still points home) ──────────────────

export function badgeUrls(baseUrl: string) {
  const base = baseUrl.replace(/\/+$/, "");
  return {
    achievement: (id: BadgeAchievementId) => `${base}/api/public/badges/achievements/${id}`,
    credential: (id: string) => `${base}/badges/${id}`,
    issuer: `${base}/api/public/badges/issuer`,
    jwks: `${base}/api/public/badges/jwks`,
  };
}

// ── The key ────────────────────────────────────────────────────────────────────────────────────────

export type BadgeKey = { privateKey: KeyObject; publicJwk: { kty: "OKP"; crv: "Ed25519"; x: string; kid: string } };

/** The owner's Ed25519 key, or null when it is not set (or is not an Ed25519 key — never a guess). */
export function badgeSigningKey(pem: string | undefined = process.env.OPEN_BADGES_SIGNING_KEY): BadgeKey | null {
  const text = pem?.trim().replace(/\\n/g, "\n");
  if (!text) return null;
  try {
    const privateKey = createPrivateKey(text);
    if (privateKey.asymmetricKeyType !== "ed25519") return null;
    const jwk = createPublicKey(privateKey).export({ format: "jwk" }) as { x?: string };
    if (!jwk.x) return null;
    const kid = createHash("sha256").update(jwk.x).digest("base64url").slice(0, 16);
    return { privateKey, publicJwk: { crv: "Ed25519", kid, kty: "OKP", x: jwk.x } };
  } catch {
    return null;
  }
}

// ── The credential ─────────────────────────────────────────────────────────────────────────────────

/** The recipient is named by a SALTED hash of their work email — the badge never carries the email itself. */
export function recipientIdentity(email: string, salt: string) {
  const digest = createHash("sha256").update(email.trim().toLowerCase() + salt).digest("hex");
  return { hashed: true, identityHash: `sha256$${digest}`, identityType: "emailAddress", salt, type: "IdentityObject" } as const;
}

export type BadgeInput = {
  id: string;
  achievement: BadgeAchievementId;
  recipientName: string;
  recipientEmail: string | null;
  /** What exactly was earned, e.g. the training's title — shown on the badge. */
  detail: string | null;
  issuedAt: Date;
};

export function buildCredential(input: BadgeInput, baseUrl: string, salt = randomBytes(8).toString("hex")) {
  const urls = badgeUrls(baseUrl);
  const achievement = BADGE_ACHIEVEMENTS[input.achievement];
  return {
    "@context": [...OB3_CONTEXT],
    credentialSubject: {
      achievement: {
        achievementType: achievement.achievementType,
        criteria: { narrative: achievement.criteria },
        description: achievement.description,
        id: urls.achievement(input.achievement),
        name: achievement.name,
        type: ["Achievement"],
      },
      ...(input.recipientEmail ? { identifier: [recipientIdentity(input.recipientEmail, salt)] } : {}),
      ...(input.detail ? { result: [{ type: ["Result"], value: input.detail }] } : {}),
      name: input.recipientName,
      type: ["AchievementSubject"],
    },
    id: urls.credential(input.id),
    issuanceDate: input.issuedAt.toISOString(),
    issuer: { id: urls.issuer, name: ISSUER_NAME, type: ["Profile"] },
    name: input.detail ? `${achievement.name}: ${input.detail}` : achievement.name,
    type: ["VerifiableCredential", "OpenBadgeCredential"],
  };
}

export type OpenBadgeCredential = ReturnType<typeof buildCredential>;

// ── VC-JWT (Open Badges 3.0 §8.2) ─────────────────────────────────────────────────────────────────

const b64url = (value: unknown) => Buffer.from(JSON.stringify(value), "utf8").toString("base64url");

export function signCredential(credential: OpenBadgeCredential, key: BadgeKey): string {
  const header = { alg: "EdDSA", jwk: { crv: key.publicJwk.crv, kty: key.publicJwk.kty, x: key.publicJwk.x }, kid: key.publicJwk.kid, typ: "JWT" };
  const payload = {
    iss: credential.issuer.id,
    jti: credential.id,
    nbf: Math.floor(new Date(credential.issuanceDate).getTime() / 1000),
    sub: credential.id,
    vc: credential,
  };
  const signingInput = `${b64url(header)}.${b64url(payload)}`;
  const signature = sign(null, Buffer.from(signingInput, "ascii"), key.privateKey).toString("base64url");
  return `${signingInput}.${signature}`;
}

/** The signature a badge ends with: the last of a JWT's three parts. */
export const badgeSignature = (jwt: string): string => jwt.slice(jwt.lastIndexOf(".") + 1);

export type VerifiedBadge = { ok: true; credential: OpenBadgeCredential } | { ok: false; reason: string };

/**
 * Checks a badge JWT against the public key it must be signed with (the issuer's, never the one the JWT
 * names for itself) and that its payload agrees with the credential inside it.
 */
export function verifyBadgeJwt(jwt: string, publicJwk: { x: string }): VerifiedBadge {
  const parts = jwt.split(".");
  if (parts.length !== 3) return { ok: false, reason: "not a JWT" };
  try {
    const header = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8")) as { alg?: string };
    if (header.alg !== "EdDSA") return { ok: false, reason: "not signed with EdDSA" };
    const publicKey = createPublicKey({ format: "jwk", key: { crv: "Ed25519", kty: "OKP", x: publicJwk.x } });
    const good = verify(null, Buffer.from(`${parts[0]}.${parts[1]}`, "ascii"), publicKey, Buffer.from(parts[2], "base64url"));
    if (!good) return { ok: false, reason: "the signature does not match Sato Pharma's key" };
    const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8")) as { iss?: string; jti?: string; vc?: OpenBadgeCredential };
    if (!payload.vc || payload.jti !== payload.vc.id || payload.iss !== payload.vc.issuer?.id) return { ok: false, reason: "the badge's claims do not agree" };
    return { credential: payload.vc, ok: true };
  } catch {
    return { ok: false, reason: "unreadable badge" };
  }
}

/** The issuer's public profile — what `issuer.id` resolves to. */
export function issuerProfile(baseUrl: string) {
  const urls = badgeUrls(baseUrl);
  return {
    "@context": [...OB3_CONTEXT],
    id: urls.issuer,
    name: ISSUER_NAME,
    type: ["Profile"],
    url: baseUrl.replace(/\/+$/, ""),
  };
}
