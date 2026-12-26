/**
 * Phoenix CRM's lock: the WebAuthn half (owner, 26 Dec 2026). The rules are in `src/lib/phoenix-crm/lock-rules.ts` and the
 * rows in `src/lib/phoenix-crm/server/crm-lock.ts`; as in `webauthn.ts`, nobody else talks to @simplewebauthn.
 *
 * It is NOT the sign-in passkey, and the two never stand in for each other. That one is made to travel: a phone's password
 * manager copies it to the person's other devices, and all 19 the reps had made were copied. This one is asked NOT to
 * travel (`residentKey: "discouraged"`): an Android phone then keeps it in its own chip and says so in the answer
 * (`singleDevice`). An iPhone copies every key it makes, which is why `deviceBound` is stored and the phone's own number is
 * asked there too. So an iPhone is not asked: it is asked exactly as the sign-in asks it, the way five iPhones have saved a
 * key for Phoenix. On the lock's first evening an iPhone asked the other way pressed 14 times and gave nothing.
 *
 *   - Its user id is its own (`crm-lock:<login>`), because a phone replaces a key it holds for the same site and the same
 *     user: with the sign-in's id it would have deleted the person's sign-in passkey.
 *   - The key's id is always sent with the question, and only this phone's own sensor may answer it: `internal` alone, so a
 *     phone that does not hold the key never offers to scan a code with the one that does.
 */

import { generateAuthenticationOptions, generateRegistrationOptions, verifyAuthenticationResponse, verifyRegistrationResponse } from "@simplewebauthn/server";
import type { AuthenticationResponseJSON, RegistrationResponseJSON } from "@simplewebauthn/server";

import { consumeChallenge, decodeClientDataChallenge, storeChallenge, webauthnChallengeTtlSeconds, type RelyingParty, type WebauthnPurpose } from "@/lib/auth/webauthn";
import { logWarning } from "@/lib/observability/log";

export type LockKeyMaterial = { credentialId: string; publicKey: string; signCount: number };
export type NewLockKey = LockKeyMaterial & { deviceBound: boolean };

/** Only the phone in the person's hand: never a phone beside it, never a USB key. */
const THIS_PHONE_ONLY = ["internal"];

/** The challenge this answer covers, if it was issued to this login for this purpose and is still good. Used once. */
async function challengeFor(clientDataJSON: string | null | undefined, loginId: string, purpose: WebauthnPurpose): Promise<string | null> {
  const challenge = decodeClientDataChallenge(clientDataJSON);
  if (!challenge) return null;
  const issued = await consumeChallenge({ challenge, purpose });
  return issued && (issued.loginId ?? "").toLowerCase() === loginId.toLowerCase() ? challenge : null;
}

/** The library THROWS on an answer it will not accept (another site, no finger given, an old counter). Here that is a "no", and it is logged. */
async function proven<T>(what: string, check: () => Promise<T>): Promise<T | null> {
  try {
    return await check();
  } catch (error) {
    logWarning("Phoenix CRM lock: an answer from a phone was not accepted", { error, labels: { event: "phoenix_crm_lock_not_accepted", what } });
    return null;
  }
}

const keepsEveryKeyAnyway = (userAgent: string | null): boolean => /iPhone|iPad|Macintosh/.test(userAgent ?? "");

export async function buildLockSetup(input: { loginId: string; relyingParty: RelyingParty; userAgent: string | null }) {
  const options = await generateRegistrationOptions({
    attestationType: "none",
    authenticatorSelection: { authenticatorAttachment: "platform", residentKey: keepsEveryKeyAnyway(input.userAgent) ? "required" : "discouraged", userVerification: "required" },
    rpID: input.relyingParty.rpId,
    rpName: "Phoenix CRM",
    timeout: webauthnChallengeTtlSeconds * 1000,
    // An iPhone lists it beside the sign-in passkey, so the name says which one it is.
    userDisplayName: "Phoenix CRM",
    userID: new TextEncoder().encode(`crm-lock:${input.loginId}`),
    userName: `Phoenix CRM (${input.loginId})`,
  });
  await storeChallenge({ challenge: options.challenge, loginId: input.loginId, purpose: "crm_lock_setup" });
  return options;
}

/** The new key, or null: too late, issued to somebody else, or not verified by the phone's own finger, face or PIN. */
export async function verifyLockSetup(input: { loginId: string; relyingParty: RelyingParty; response: RegistrationResponseJSON }): Promise<NewLockKey | null> {
  const expectedChallenge = await challengeFor(input.response?.response?.clientDataJSON, input.loginId, "crm_lock_setup");
  if (!expectedChallenge) return null;
  const answer = await proven("setup", () =>
    verifyRegistrationResponse({
      expectedChallenge,
      expectedOrigin: input.relyingParty.origin,
      expectedRPID: input.relyingParty.rpId,
      requireUserVerification: true,
      response: input.response,
    }),
  );
  if (!answer?.verified) return null;
  const { registrationInfo } = answer;
  return {
    credentialId: registrationInfo.credential.id,
    publicKey: Buffer.from(registrationInfo.credential.publicKey).toString("base64url"),
    signCount: registrationInfo.credential.counter,
    deviceBound: registrationInfo.credentialDeviceType === "singleDevice" && !registrationInfo.credentialBackedUp,
  };
}

export async function buildLockOpening(input: { /** One key, or the two of a person allowed two phones: the phone answers with the one it holds. */ credentialIds: readonly string[]; loginId: string; relyingParty: RelyingParty }) {
  const options = await generateAuthenticationOptions({
    allowCredentials: input.credentialIds.map((id) => ({ id, transports: THIS_PHONE_ONLY })),
    rpID: input.relyingParty.rpId,
    timeout: webauthnChallengeTtlSeconds * 1000,
    userVerification: "required",
  });
  await storeChallenge({ challenge: options.challenge, loginId: input.loginId, purpose: "crm_lock_open" });
  return options;
}

/** The key's new counter, or null for an answer that does not prove the key: a wrong one, a late one, one used before. */
export async function verifyLockOpening(input: { key: LockKeyMaterial; loginId: string; relyingParty: RelyingParty; response: AuthenticationResponseJSON }): Promise<{ signCount: number } | null> {
  const expectedChallenge = await challengeFor(input.response?.response?.clientDataJSON, input.loginId, "crm_lock_open");
  if (!expectedChallenge || input.response.id !== input.key.credentialId || input.response.authenticatorAttachment === "cross-platform") return null;
  const answer = await proven("open", () =>
    verifyAuthenticationResponse({
      credential: { counter: input.key.signCount, id: input.key.credentialId, publicKey: new Uint8Array(Buffer.from(input.key.publicKey, "base64url")) },
      expectedChallenge,
      expectedOrigin: input.relyingParty.origin,
      expectedRPID: input.relyingParty.rpId,
      requireUserVerification: true,
      response: input.response,
    }),
  );
  return answer?.verified ? { signCount: answer.authenticationInfo.newCounter } : null;
}
