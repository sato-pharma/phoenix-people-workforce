/**
 * Phoenix CRM opens with a fingerprint or a face: the server half (owner, 26 Dec 2026). The rules are pure and live in
 * `lock-rules.ts`; the phone's answer is checked in `src/lib/auth/webauthn-crm-lock.ts`.
 *
 * 🔴 ONE KEY A PERSON, ON ONE PHONE. Another phone makes one only after the Super Admin said the phone is theirs, and then
 * the old one stops working. Somebody he named holds one on each of two phones, `slot` 1 and 2. The phones are the ones he already answers about on Suspicious (`visit-phones.ts`).
 *
 * 🔴 THE PERSON READS ABOUT A PHONE, NEVER ABOUT A SUSPICION: "HR has to approve this phone". The Super Admin alone is told
 * that it asked, by Telegram, in the app and on the phone, never by email, once a day for one phone.
 *
 * 🔴 NOTHING A BROWSER SAYS OPENS ANYTHING BY ITSELF. The number it carries can be typed by hand; what opens the CRM is an
 * answer signed by the key, to a question used once, given to this login alone.
 *
 * Account: docs/phoenix-crm-lock.md.
 */

import type { AuthenticationResponseJSON, RegistrationResponseJSON } from "@simplewebauthn/server";

import type { AccessContext } from "@/lib/auth/permissions";
import { resolveRelyingParty, type RelyingParty } from "@/lib/auth/webauthn";
import { buildLockOpening, buildLockSetup, verifyLockOpening, verifyLockSetup } from "@/lib/auth/webauthn-crm-lock";
import { cairoDateTime12h } from "@/lib/format/cairo-datetime";
import { afterResponse } from "@/lib/http/after-response";
import { ApiError, notFoundError, validationError } from "@/lib/http/api-errors";
import { phoenixCrmChannels } from "@/lib/notifications/phoenix-crm-channel-guard";
import { resolveHrIdsForRole } from "@/lib/notifications/role-recipients";
import { createSystemNotificationForRecipients } from "@/lib/notifications/system";
import { cairoBusinessDay } from "@/lib/phoenix-crm/calendar";
import { CRM_LOCK_NOT_ASKED_CODE, CRM_LOCK_OFF, crmLockPhonesAllowed, crmPagesOpenUntil, lockAskIsOpen, lockStep, type CrmLockAnswer, type LockPhone } from "@/lib/phoenix-crm/lock-rules";
import { isUuid } from "@/lib/phoenix-crm/plan-rules";
import { ownTerritories, personKey, territoryName } from "@/lib/phoenix-crm/scope";
import { resolvePhoenixCrmViewer, type PhoenixCrmViewer } from "@/lib/phoenix-crm/server/access";
import { phoneModelOf } from "@/lib/phoenix-crm/server/capture-provenance";
import { throwIfError } from "@/lib/phoenix-crm/server/db";
import { PHOENIX_CRM_NOTIFICATION_CATEGORY, PHOENIX_CRM_NOTIFICATION_MODULE } from "@/lib/phoenix-crm/server/notifications";
import { loadPeopleNames, nameOf } from "@/lib/phoenix-crm/server/people";
import { loadPhoenixCrmConfig, readCrmLockSettingsNow, saveCrmLockSettings } from "@/lib/phoenix-crm/server/settings";
import { SUSPICIOUS_VISITS_PATHS } from "@/lib/phoenix-crm/suspicious-paths";
import { PHONE_STATUSES, phoneNamed, type KnownPhone } from "@/lib/phoenix-crm/visit-phone-rules";
import { getSupabaseAdmin } from "@/lib/supabase/server";

type Row = Record<string, unknown>;
const text = (value: unknown): string | null => (typeof value === "string" && value !== "" ? value : null);

// ── The page ─────────────────────────────────────────────────────────────────────────────────────────────────────────

/** Null for everybody who is not asked. `openUntil` is null while the page must show the lock instead of itself. */
export type CrmLockOnPage = { openUntil: number | null };

export async function crmLockForPage(access: AccessContext): Promise<CrmLockOnPage | null> {
  // The settings are in memory, so while the lock is off this costs no page anything.
  const config = await loadPhoenixCrmConfig().catch(() => null);
  // What cannot be read is not locked here: the page asks for the same two itself, and says why it cannot be built.
  if ((config?.lock ?? CRM_LOCK_OFF).mode === "off" || access.source !== "session") return null;
  const viewer = await resolvePhoenixCrmViewer(access).catch(() => null);
  // A computer is not asked: the list and the plan open on it, and no visit is saved from it (visit-device-rules.ts).
  if (!viewer?.crmLock || viewer.crmLock.onComputer) return null;
  return { openUntil: crmPagesOpenUntil(viewer.crmLock.openedAt, Date.now()) };
}

// ── Opening it ───────────────────────────────────────────────────────────────────────────────────────────────────────

type Phone = LockPhone & KnownPhone & { id: string; lockAskedAt: string | null };
type LockKeyRow = { id: string; slot: number; credentialId: string; publicKey: string; signCount: number; deviceBound: boolean; createdAt: string; lastUsedAt: string | null; timesUsed: number; installId: string; userAgent: string | null; model: string | null };
/** What the browser that is asking says of itself, and the site it is on. */
type Browser = { installId: string | null; userAgent: string | null; model: string | null; relyingParty: RelyingParty };
type Asking = { viewer: PhoenixCrmViewer; login: string; hrId: string; sid: string };

const PHONE_COLUMNS = "id, install_id, status, user_agent, phone_model, decided_at, lock_asked_at";
const KEY_COLUMNS = "id, slot, credential_id, public_key, sign_count, device_bound, created_at, last_used_at, times_used, install_id, user_agent, phone_model";

function toPhone(row: Row): Phone[] {
  const status = PHONE_STATUSES.find((entry) => entry === row.status);
  const installId = text(row.install_id);
  return status && installId
    ? [{ id: String(row.id), installId, status, userAgent: text(row.user_agent), model: text(row.phone_model), decidedAt: text(row.decided_at), lockAskedAt: text(row.lock_asked_at) }]
    : [];
}

async function readState(hrId: string): Promise<{ allowed: number; keys: LockKeyRow[]; phones: Phone[] }> {
  const supabase = getSupabaseAdmin();
  const [settings, keys, phones] = await Promise.all([
    readCrmLockSettingsNow(),
    supabase.from("phoenix_crm_lock_keys").select(KEY_COLUMNS).eq("hr_id", hrId).is("revoked_at", null),
    supabase.from("phoenix_crm_account_phones").select(PHONE_COLUMNS).eq("hr_id", hrId),
  ]);
  throwIfError(keys.error);
  throwIfError(phones.error);
  return {
    allowed: crmLockPhonesAllowed(settings, hrId),
    keys: ((keys.data ?? []) as Row[]).map((row) => ({ id: String(row.id), slot: Number(row.slot) || 1, credentialId: String(row.credential_id), publicKey: String(row.public_key), signCount: Number(row.sign_count) || 0, deviceBound: row.device_bound === true, createdAt: String(row.created_at), lastUsedAt: text(row.last_used_at), timesUsed: Number(row.times_used) || 0, installId: String(row.install_id ?? ""), userAgent: text(row.user_agent), model: text(row.phone_model) })),
    phones: ((phones.data ?? []) as Row[]).flatMap(toPhone),
  };
}

/** Whose own phone this is, when it is another person's. */
async function ownerOf(installId: string, hrId: string): Promise<string | null> {
  const { data, error } = await getSupabaseAdmin().from("phoenix_crm_account_phones").select("hr_id").eq("install_id", installId).eq("status", "own").neq("hr_id", hrId).limit(1);
  throwIfError(error);
  return text((data as Row[] | null)?.[0]?.hr_id);
}

/** This phone's place in the rules, read fresh for the question and again for the answer. */
async function whereItStands(hrId: string, browser: Browser) {
  const { allowed, keys, phones } = await readState(hrId);
  const phone = phones.find((entry) => entry.installId === browser.installId) ?? null;
  const ownerHrId = phone?.status !== "own" && browser.installId ? await ownerOf(browser.installId, hrId) : null;
  const next = lockStep({ allowed, firstEver: phones.length === 0 && browser.installId !== null && ownerHrId === null, installId: browser.installId, keys, phone });
  return { allowed, keys, next, ownerHrId, phone, phones };
}
type Standing = Awaited<ReturnType<typeof whereItStands>>;

function askingPerson(viewer: PhoenixCrmViewer): Asking {
  const login = viewer.access.loginId?.trim();
  const sid = viewer.crmLock?.sid;
  // Taken off the lock while its screen was open on their phone. The screen goes by itself on this code; one from before that
  // reads the words, and Phoenix opened from its icon has no reload to press.
  if (!viewer.crmLock || viewer.crmLock.onComputer) throw new ApiError(404, CRM_LOCK_NOT_ASKED_CODE, "Phoenix CRM is already open for you. Close Phoenix and open it again.");
  if (!login || !sid) throw new ApiError(409, "crm_lock_no_sign_in", "Sign out of Phoenix, sign in again, then press the button once more.");
  return { viewer, login, hrId: viewer.hrId.toUpperCase(), sid };
}

function browserOf(request: Request, body: Row): Browser {
  const relyingParty = resolveRelyingParty(request);
  if (!relyingParty) throw validationError("Phoenix CRM opens only on the company's own address. Open Phoenix from its usual link.");
  const installId = isUuid(body.installId) ? String(body.installId).toLowerCase() : null;
  return { installId, userAgent: request.headers.get("user-agent")?.slice(0, 400) || null, model: phoneModelOf(request.headers.get("sec-ch-ua-model")), relyingParty };
}

/** The first press: the question for the phone's sensor, or why this phone cannot be asked. */
export async function startCrmOpening(viewer: PhoenixCrmViewer, request: Request, body: Row): Promise<CrmLockAnswer> {
  const asking = askingPerson(viewer);
  const browser = browserOf(request, body);
  const stands = await whereItStands(asking.hrId, browser);
  const { next } = stands;
  if (next.step === "setup") return { step: "setup", options: await buildLockSetup({ loginId: asking.login, relyingParty: browser.relyingParty, userAgent: browser.userAgent }) };
  if (next.step === "open") return { step: "open", options: await buildLockOpening({ credentialIds: next.keys.map((key) => key.credentialId), loginId: asking.login, relyingParty: browser.relyingParty }) };
  if (next.step === "refused") return { step: "refused" };
  await askForPhone(asking, browser, stands);
  return { step: "approval", asked: browser.installId !== null };
}

/** The phone's answer. Everything is decided again here: the first press only handed out the question. */
export async function finishCrmOpening(viewer: PhoenixCrmViewer, request: Request, body: Row): Promise<{ sid: string; openedAt: number }> {
  const asking = askingPerson(viewer);
  const browser = browserOf(request, body);
  const response = body.response && typeof body.response === "object" ? body.response : null;
  if (!response) throw validationError("The fingerprint did not arrive. Try once more.");
  const { keys, next, phone } = await whereItStands(asking.hrId, browser);
  const now = new Date();
  if (next.step === "setup") {
    const made = await verifyLockSetup({ loginId: asking.login, relyingParty: browser.relyingParty, response: response as RegistrationResponseJSON });
    if (!made) throw notOpened();
    // The place of the key it replaces, or the free one. The database holds one live key a place.
    const slot = next.replaces?.slot ?? (keys.some((key) => key.slot === 1) ? 2 : 1);
    await keepKey(asking, browser, made, { replaces: next.replaces?.id ?? null, slot }, now);
  } else if (next.step === "open") {
    // Of the keys it was asked for, the one it answered with. A key of nobody's is judged against the first, and refused there.
    const key = next.keys.find((entry) => entry.credentialId === (response as AuthenticationResponseJSON).id) ?? next.keys[0]!;
    const used = await verifyLockOpening({ key, loginId: asking.login, relyingParty: browser.relyingParty, response: response as AuthenticationResponseJSON });
    if (!used) throw notOpened();
    const { error } = await getSupabaseAdmin().from("phoenix_crm_lock_keys").update({ sign_count: used.signCount, install_id: browser.installId ?? key.installId, last_used_at: now.toISOString(), times_used: key.timesUsed + 1, opened_sid: asking.sid }).eq("id", key.id);
    throwIfError(error);
  } else {
    throw notOpened();
  }
  await keepPhoneAsOwn(asking.hrId, browser, phone, now);
  return { sid: asking.sid, openedAt: now.getTime() };
}

const notOpened = () => new ApiError(409, "crm_lock_not_opened", "Phoenix CRM did not open. Press the button and try once more.");

async function keepKey(asking: Asking, browser: Browser, made: { credentialId: string; publicKey: string; signCount: number; deviceBound: boolean }, place: { replaces: string | null; slot: number }, now: Date): Promise<void> {
  const supabase = getSupabaseAdmin();
  if (place.replaces) {
    const { error } = await supabase.from("phoenix_crm_lock_keys").update({ revoked_at: now.toISOString(), revoked_reason: "another_phone" }).eq("id", place.replaces).is("revoked_at", null);
    throwIfError(error);
  }
  const { error } = await supabase.from("phoenix_crm_lock_keys").insert({
    login_id: asking.login,
    hr_id: asking.hrId,
    slot: place.slot,
    credential_id: made.credentialId,
    public_key: made.publicKey,
    sign_count: made.signCount,
    device_bound: made.deviceBound,
    install_id: browser.installId ?? "",
    user_agent: browser.userAgent,
    phone_model: browser.model,
    created_at: now.toISOString(),
    last_used_at: now.toISOString(),
    times_used: 1,
    opened_sid: asking.sid,
  });
  // Two presses at once: the other one's key stands, and this phone answers with it on the next press.
  if (error?.code === "23505") throw notOpened();
  throwIfError(error);
}

/**
 * The key proved this phone, so the number its browser carries today is theirs: its visits are no question for anybody.
 * Never over his "not theirs": `lockStep` refuses such a phone before it gets here.
 */
async function keepPhoneAsOwn(hrId: string, browser: Browser, phone: Phone | null, now: Date): Promise<void> {
  if (!browser.installId || phone?.status === "own") return;
  const at = now.toISOString();
  const supabase = getSupabaseAdmin();
  const { error } = phone
    ? await supabase.from("phoenix_crm_account_phones").update({ status: "own", updated_at: at }).eq("id", phone.id).eq("status", "waiting")
    : await supabase.from("phoenix_crm_account_phones").upsert(
        { hr_id: hrId, install_id: browser.installId, status: "own", source: "lock", user_agent: browser.userAgent, phone_model: browser.model, first_at: at, last_at: at, updated_at: at },
        { onConflict: "hr_id,install_id", ignoreDuplicates: true },
      );
  throwIfError(error);
}

// ── Asking the administrator ─────────────────────────────────────────────────────────────────────────────────────────

/**
 * After this many phones of one person in a day he has heard enough: the rest wait on the page without a message. A private
 * window is a new phone every time it is opened, and so is a number typed by hand.
 */
const PHONES_TOLD_A_DAY = 3;

/** The button under the sensor's own refusal. */
export async function askToOpenCrm(viewer: PhoenixCrmViewer, request: Request, body: Row): Promise<CrmLockAnswer> {
  const asking = askingPerson(viewer);
  const browser = browserOf(request, body);
  const stands = await whereItStands(asking.hrId, browser);
  if (stands.next.step === "refused") return { step: "refused" };
  await askForPhone(asking, browser, stands);
  return { step: "approval", asked: browser.installId !== null };
}

async function askForPhone(asking: Asking, browser: Browser, stands: Standing): Promise<void> {
  // A browser that keeps nothing has no number to approve; the screen says to open an ordinary window instead.
  if (!browser.installId) return;
  const { phone, phones } = stands;
  const now = new Date();
  const at = now.toISOString();
  const askedToday = (entry: Phone) => entry.lockAskedAt !== null && cairoBusinessDay(new Date(entry.lockAskedAt)) === cairoBusinessDay(now);
  // Asked and not answered yet, today: he has it.
  if (phone && lockAskIsOpen(phone) && askedToday(phone)) return;
  const supabase = getSupabaseAdmin();
  const { error } = phone
    ? await supabase.from("phoenix_crm_account_phones").update({ lock_asked_at: at, last_at: at, updated_at: at }).eq("id", phone.id)
    : await supabase.from("phoenix_crm_account_phones").upsert(
        { hr_id: asking.hrId, install_id: browser.installId, status: "waiting", source: "lock", user_agent: browser.userAgent, phone_model: browser.model, first_at: at, last_at: at, lock_asked_at: at, told_at: at, updated_at: at },
        { onConflict: "hr_id,install_id" },
      );
  throwIfError(error);
  if (phones.filter(askedToday).length >= PHONES_TOLD_A_DAY) return;
  await afterResponse("phoenix-crm lock: a phone asks to open it", () => tellAdministrator(asking, browser, stands, now));
}

async function tellAdministrator(asking: Asking, browser: Browser, stands: Standing, now: Date): Promise<void> {
  const { ownerHrId } = stands;
  const [admins, names] = await Promise.all([
    resolveHrIdsForRole("Super Admin", "Phoenix CRM — a phone asks to open it"),
    loadPeopleNames([asking.hrId, ...(ownerHrId ? [ownerHrId] : [])]),
  ]);
  const recipients = admins.hrIds.filter((hrId) => !hrId.startsWith("TEST-"));
  if (recipients.length === 0) return;
  const person = nameOf(names, asking.hrId, "Someone");
  const seat = ownTerritories(asking.viewer.org, asking.hrId)[0];
  await createSystemNotificationForRecipients(
    {
      actionUrl: SUSPICIOUS_VISITS_PATHS.admin,
      category: PHOENIX_CRM_NOTIFICATION_CATEGORY,
      channels: phoenixCrmChannels("crm_lock_asked"),
      eventType: "crm_lock_asked",
      message: [
        `${person} cannot open Phoenix CRM on this phone and waits for your answer.`,
        `Who: ${person}${seat ? `, ${territoryName(seat)}` : ""}`,
        `Phone: ${phoneNamed(browser)}`,
        `When: ${cairoDateTime12h(now.toISOString())}, Cairo`,
        `Why: ${lockAskInWords(stands, browser.installId, ownerHrId ? nameOf(names, ownerHrId, "") : "")}`,
        "Answer on Suspicious: their phone, not theirs, or let them in without a fingerprint.",
      ].join("\n"),
      metadata: { aboutHrId: personKey(asking.hrId), idempotencyKey: `phoenix_crm:crm_lock_asked:${asking.hrId}:${browser.installId}:${cairoBusinessDay(now)}` },
      module: PHOENIX_CRM_NOTIFICATION_MODULE,
      priority: "high",
      telegram: { ctaLabel: "Open Suspicious", ctaUrl: SUSPICIOUS_VISITS_PATHS.admin },
      title: `Phoenix CRM is closed for ${person}`,
    },
    recipients,
  );
}

/** 🔴 It says so when the key is on ANOTHER phone, and which: letting them in without one would take the lock off them. */
function lockAskInWords({ allowed, keys, next }: Pick<Standing, "allowed" | "keys" | "next">, installId: string | null, ownerName: string): string {
  if (ownerName) return `It is the phone ${ownerName} uses for their own visits.`;
  if (keys.length >= allowed && keys.every((key) => key.installId !== installId))
    return keys.length > 1 ? `Their two fingerprints are on other phones: ${keys.map(phoneNamed).join(" and ")}.` : `Their fingerprint is on another phone: ${phoneNamed(keys[0]!)}.`;
  return next.step === "approval" ? "Phoenix does not know this phone as theirs." : "They pressed “It does not open on this phone”.";
}

// ── His answer ───────────────────────────────────────────────────────────────────────────────────────────────────────

/** Let one person in without a fingerprint, or ask them for it again. The Super Admin's alone, by name (his answer, 26 Dec 2026). */
export async function setCrmLockExemption(viewer: PhoenixCrmViewer, raw: unknown): Promise<{ exempt: boolean }> {
  if (!viewer.isSuperAdmin) throw notFoundError("Not found.");
  const body = (raw && typeof raw === "object" ? raw : {}) as Row;
  if (typeof body.exempt !== "boolean" || !isUuid(body.phoneId)) throw validationError("Choose the person.");
  const { data, error } = await getSupabaseAdmin().from("phoenix_crm_account_phones").select("hr_id").eq("id", String(body.phoneId).toLowerCase()).maybeSingle();
  throwIfError(error);
  const hrId = text((data as Row | null)?.hr_id);
  if (!hrId) throw notFoundError("This phone is no longer on the list. Reload the page.");
  const others = (await readCrmLockSettingsNow()).exempt.filter((entry) => entry !== hrId);
  await saveCrmLockSettings(viewer.hrId, { exempt: body.exempt ? [...others, hrId] : others });
  if (body.exempt) {
    // Answered: the phones of this person that were asking wait for nothing now.
    const at = new Date().toISOString();
    const settled = await getSupabaseAdmin().from("phoenix_crm_account_phones").update({ lock_asked_at: null, updated_at: at }).eq("hr_id", hrId).not("lock_asked_at", "is", null);
    throwIfError(settled.error);
  }
  return { exempt: body.exempt };
}
