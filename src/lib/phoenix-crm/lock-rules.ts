/**
 * Phoenix CRM opens with a fingerprint or a face (owner, 26 Dec 2026).
 *
 * His words, in Arabic: everything stays as it is, the sign-in is the usual one, *but Phoenix CRM opens with the finger or
 * the face*; it asks every 3 hours; a phone that cannot do it is let in by him, by name; and *"only one fingerprint is
 * approved"*. Why: on that day nine visits of five accounts were saved from other people's phones, every one signed in with
 * the account's own password. A password can be told to a colleague. This key stays on the phone it was made on.
 *
 * 🔴 WHOSE FINGER IT WAS, NOBODY CAN SAY: no browser tells it, and the phone's own PIN always stands in for a finger. What
 * is certain is the PHONE. So there is one key a person, on one phone, and another phone waits for his word.
 *
 * 🔴 A VISIT IS NEVER LOST TO THE LOCK. The pages ask again after 3 hours and keep what is on them; a save is refused only
 * from a sign-in that was not opened in the last 24, and the phone keeps the refused visit and sends it once it is open.
 *
 * Pure: no clock, no database. The server half is `server/crm-lock.ts`. Account: docs/phoenix-crm-lock.md.
 */

import type { PublicKeyCredentialCreationOptionsJSON, PublicKeyCredentialRequestOptionsJSON } from "@simplewebauthn/browser";

export const CRM_LOCK_MODES = ["off", "named", "everyone"] as const;
export type CrmLockMode = (typeof CRM_LOCK_MODES)[number];

/** The three settings, as `phoenix_crm_settings` holds them. */
export type CrmLockSettings = { mode: CrmLockMode; named: readonly string[]; exempt: readonly string[] };
export const CRM_LOCK_OFF: CrmLockSettings = { mode: "off", named: [], exempt: [] };

/** How long one opening keeps the pages open (his answer, 26 Dec 2026: "every 3 hours"). */
export const CRM_LOCK_PAGES_MS = 3 * 60 * 60 * 1000;
/** How long the same opening lets a save through: a form he was still filling in, a visit kept without signal. */
export const CRM_LOCK_SAVES_MS = 24 * 60 * 60 * 1000;

/** Until when the pages stay open, or null when they ask again. */
export function crmPagesOpenUntil(openedAt: number | null, nowMs: number): number | null {
  const until = openedAt === null ? 0 : openedAt + CRM_LOCK_PAGES_MS;
  return until > nowMs ? until : null;
}

/** The refusal's code. The screens open the lock on it, and a visit held on the phone waits for it (visit-outbox.ts). */
export const CRM_LOCKED_CODE = "crm_locked";
export const CRM_LOCKED_MESSAGE = "Open Phoenix CRM with your fingerprint or face, then try once more.";
/** What `api.ts` tells the page when a save met the lock. */
export const CRM_LOCKED_EVENT = "phx-crm-locked";

const key = (hrId: string): string => hrId.trim().toUpperCase();
const lists = (people: readonly string[], hrId: string): boolean => people.some((entry) => key(entry) === key(hrId));

export function readCrmLockSettings(row: { lock_mode?: unknown; lock_named_hr_ids?: unknown; lock_exempt_hr_ids?: unknown }): CrmLockSettings {
  const people = (value: unknown): string[] => (Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string" && entry.trim() !== "").map(key) : []);
  return { mode: CRM_LOCK_MODES.find((mode) => mode === row.lock_mode) ?? "off", named: people(row.lock_named_hr_ids), exempt: people(row.lock_exempt_hr_ids) };
}

export type CrmLockPerson = {
  hrId: string;
  /** Holds a rep's territory, open or still waiting to open. Managers are not asked. */
  holdsTerritory: boolean;
  /** Signed in as themselves: not a test account, not the Super Admin, not his View as Seat. */
  asThemselves: boolean;
};

/** Is this person asked for a fingerprint at all? */
export function crmLockCovers(settings: CrmLockSettings, person: CrmLockPerson): boolean {
  if (settings.mode === "off" || !person.asThemselves || !person.holdsTerritory) return false;
  if (lists(settings.exempt, person.hrId)) return false;
  return settings.mode === "everyone" || lists(settings.named, person.hrId);
}

// ── The switch on Settings ──

/** One person who holds a territory, as the switch lists them: named, never coded. */
export type CrmLockRep = { hrId: string; name: string; territory: string; /** Ticked for "chosen reps". */ named: boolean; /** He let them in without a fingerprint. */ letIn: boolean };
export type CrmLockSwitchView = { mode: CrmLockMode; reps: CrmLockRep[] };

/** Who would be asked under these settings, by the very rule the app asks them by. */
export function crmLockAsks<T extends { hrId: string }>(settings: CrmLockSettings, reps: readonly T[]): T[] {
  return reps.filter((rep) => crmLockCovers(settings, { hrId: rep.hrId, holdsTerritory: true, asThemselves: true }));
}

/** Why a change to the switch cannot be saved, or null. "Chosen reps" that asks nobody would read as on and be off. */
export function crmLockSwitchProblem(next: CrmLockSettings, reps: readonly { hrId: string }[]): string | null {
  if (next.mode !== "named") return null;
  if (next.named.length === 0) return "Tick at least one rep.";
  if (next.named.some((hrId) => !lists(reps.map((rep) => rep.hrId), hrId))) return "Somebody you ticked holds no territory any more. Reload the page and tick again.";
  return crmLockAsks(next, reps).length > 0 ? null : "Everybody you ticked is let in without a fingerprint. Tick one more rep.";
}

export type LockKey = { deviceBound: boolean; createdAt: string };
export type LockPhone = { status: "own" | "not_own" | "waiting"; decidedAt: string | null };

/**
 * What happens when this phone asks to open the CRM.
 *
 *   - `setup`: it makes the person's key here, and the key they had stops working;
 *   - `open`: it answers with the key they have;
 *   - `approval`: it waits for the administrator;
 *   - `refused`: he said this phone is not theirs.
 *
 * 🔴 ANOTHER PHONE NEVER MAKES A KEY WITHOUT HIS WORD, AND HIS WORD MUST BE LATER THAN THE KEY: a phone he approved last
 * month does not take the key away from the one in use today. With no key yet, only a phone on the person's list makes it.
 *
 * 🔴 "IT LOOKS LIKE THEIR PHONE" IS NOT ENOUGH, not even for the first key: a computer names no make, an iPhone never names
 * its model, and most of the phones on the list never did either, so a colleague's phone looks like theirs most of the
 * time. The one who presses first would have kept the key, and nobody would have been told.
 */
export function lockStep(input: {
  key: LockKey | null;
  phone: LockPhone | null;
  /** The first phone Phoenix ever sees of this person, and nobody else's: a new joiner. Never one whose phones he refused. */
  firstEver: boolean;
}): "setup" | "open" | "approval" | "refused" {
  const { key: made, phone } = input;
  if (phone?.status === "not_own") return "refused";
  const own = phone?.status === "own";
  if (!made) return own || input.firstEver ? "setup" : "approval";
  if (own && phone?.decidedAt && Date.parse(phone.decidedAt) > Date.parse(made.createdAt)) return "setup";
  // A key that cannot leave its phone proves the phone by itself, whatever number the browser carries today.
  return made.deviceBound || own ? "open" : "approval";
}

/** What `/api/phoenix-crm/lock` answers the screen. */
export type CrmLockAnswer =
  | { step: "setup"; options: PublicKeyCredentialCreationOptionsJSON }
  | { step: "open"; options: PublicKeyCredentialRequestOptionsJSON }
  /** Waits for HR. `asked` is whether HR has the question already. */
  | { step: "approval"; asked: boolean }
  | { step: "refused" }
  | { step: "done"; openedAt: number };

/** A phone waits for his answer from the moment it asks until he answers after it. */
export function lockAskIsOpen(phone: { lockAskedAt: string | null; decidedAt: string | null }): boolean {
  return phone.lockAskedAt !== null && (phone.decidedAt === null || Date.parse(phone.decidedAt) < Date.parse(phone.lockAskedAt));
}
