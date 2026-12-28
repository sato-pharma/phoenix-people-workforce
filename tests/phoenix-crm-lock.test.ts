import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, randomBytes, sign as signWith } from "node:crypto";
import { readFileSync } from "node:fs";

import { isoCBOR } from "@simplewebauthn/server/helpers";

import type { AccessContext } from "../src/lib/auth/permissions.ts";
import { phoenixCrmChannels } from "../src/lib/notifications/phoenix-crm-channel-guard.ts";
import { clearTelegramGovernanceCache } from "../src/lib/notifications/telegram-governance.ts";
import { CRM_LOCKED_CODE, CRM_LOCK_NOT_ASKED_CODE, CRM_LOCK_OFF, CRM_LOCK_PAGES_MS, CRM_LOCK_SAVES_MS, crmLockCovers, crmLockPhonesAllowed, crmPagesOpenUntil, iphoneSavingSteps, lockAskIsOpen, lockScreenWords, lockStep, readCrmLockSettings, type LockKey, type LockPhone } from "../src/lib/phoenix-crm/lock-rules.ts";
import { buildOrgIndex, type OrgSeat } from "../src/lib/phoenix-crm/scope.ts";
import { resolvePhoenixCrmViewer, territoryForFocusPush, territoryForRepWrite, territoryForValidation, territoryForVisit, type PhoenixCrmViewer } from "../src/lib/phoenix-crm/server/access.ts";
import { createSessionToken } from "../src/lib/auth/session-token.ts";
import { createCrmLockToken, crmOpeningOf, readCrmLockToken } from "../src/lib/phoenix-crm/server/crm-lock-cookie.ts";
import { askToOpenCrm, crmLockForPage, finishCrmOpening, setCrmLockExemption, startCrmOpening } from "../src/lib/phoenix-crm/server/crm-lock.ts";
import { syncFieldCameraVisit } from "../src/lib/phoenix-crm/server/field-camera-sync.ts";
import { forgetPhoenixCrmConfig } from "../src/lib/phoenix-crm/server/settings.ts";
import { returnFocusCustomer } from "../src/lib/phoenix-crm/server/focus-list.ts";
import { decideAccountPhone, loadAccountPhones } from "../src/lib/phoenix-crm/server/visit-phones.ts";
import { canEnterVisits } from "../src/lib/phoenix-crm/server/visits.ts";
import { stripComments } from "./support/comment-strip.ts";
import { withPostgrestStandIn, writesTo, type Row, type Seen, type StandIn } from "./support/postgrest-stand-in.ts";

// ─────────────────────────────────────────────────────────────────────────────
// Phoenix CRM opens with the phone's own fingerprint or face (owner, 26 Dec 2026): one key a person, on one phone; another
// phone waits for his word; nothing is saved from a sign-in that never opened it; and with the switch off nothing changes.
// The phone here is made up, and what it signs is real: the answers go through the same library as a real phone's.
// ─────────────────────────────────────────────────────────────────────────────

const REP = "MR-0412";
const OTHER = "MR-0500";
const LOGIN = "test.rep";
const ORIGIN = "https://phoenix.example.com";
const HOUR = 3_600_000;
const iso = (ms: number) => new Date(Date.now() + ms).toISOString();

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1";
const ANDROID = "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/149.0.0.0 Mobile Safari/537.36";

const OWN = "11111111-1111-4111-8111-111111111111";
const STRANGE = "22222222-2222-4222-8222-222222222222";
const CLEARED = "33333333-3333-4333-8333-333333333333";
const FOCUS = "44444444-4444-4444-8444-444444444444";

const SEAT: OrgSeat = { seatId: "SEAT-R", parentSeatId: "SEAT-D", tier: "REP", path: ["SEAT-D", "SEAT-R"], occupantHrId: REP, lineCode: "AI", lineName: "Anti Infective", areaName: "North 1", regionName: "North", seatLabel: null };
const ORG = buildOrgIndex([SEAT, { ...SEAT, seatId: "SEAT-D", parentSeatId: null, tier: "DM", path: ["SEAT-D"], occupantHrId: "DM-0007" }]);

const ENV = {
  APP_ENV: "production", EMAIL_NOTIFICATIONS_ENABLED: "true", NOTIFICATION_EMAIL_FROM: "Phoenix <notices@example.com>", RESEND_API_KEY: "re_stand_in", TELEGRAM_BOT_TOKEN: "1:stand-in",
  NEXT_PUBLIC_APP_URL: ORIGIN, PHOENIX_AUTH_SECRET: "a-made-up-secret-for-this-test-only",
};

function runRules(): void {
  const rep = { hrId: "mr-0412", holdsTerritory: true, asThemselves: true };
  const everyone = { mode: "everyone", named: [], exempt: [] } as const;
  assert.equal(crmLockCovers(CRM_LOCK_OFF, rep), false, "🔴 off asks nobody");
  assert.equal(crmLockCovers(everyone, rep), true);
  assert.equal(crmLockCovers(everyone, { ...rep, holdsTerritory: false }), false, "a manager is never asked");
  assert.equal(crmLockCovers(everyone, { ...rep, asThemselves: false }), false, "nor a test account, the Super Admin or his View as Seat");
  assert.equal(crmLockCovers({ ...everyone, exempt: [REP] }, rep), false, "he let them in by name");
  assert.equal(crmLockCovers({ mode: "named", named: [OTHER], exempt: [] }, rep), false);
  assert.equal(crmLockCovers({ mode: "named", named: [REP], exempt: [] }, rep), true);
  assert.equal(crmLockCovers({ mode: "named", named: [REP], exempt: [REP] }, rep), false, "let in wins over named");
  assert.deepEqual(readCrmLockSettings({ lock_mode: "sometimes", lock_named_hr_ids: ["mr-1", 7, ""], lock_exempt_hr_ids: null }), { mode: "off", named: ["MR-1"], exempt: [], twoPhones: [] }, "🔴 a word Phoenix does not know is off");
  assert.deepEqual([CRM_LOCK_PAGES_MS, CRM_LOCK_SAVES_MS], [3 * HOUR, 24 * HOUR], "his 3 hours for the pages; a day for a save, so a form half filled in is never lost");
  const now = Date.now();
  assert.deepEqual([crmPagesOpenUntil(null, now), crmPagesOpenUntil(now - 2 * HOUR, now), crmPagesOpenUntil(now - 3 * HOUR, now)], [null, now + HOUR, null], "🔴 open for 3 hours from the finger, and then it asks again");

  const phone = (status: LockPhone["status"], decidedAt: string | null = null): LockPhone => ({ status, decidedAt });
  // `key` is one made on this very phone; `allowed` is one, as for everybody he did not name.
  type Asked = Omit<Partial<Parameters<typeof lockStep>[0]>, "keys">;
  const step = ({ key: made = null, ...over }: Asked & { key?: LockKey | null }) => lockStep({ allowed: 1, firstEver: false, installId: OWN, keys: made ? [made] : [], phone: null, ...over }).step;
  const key: LockKey = { deviceBound: true, createdAt: iso(-HOUR), installId: OWN, lastUsedAt: iso(-HOUR) };
  const copied: LockKey = { ...key, deviceBound: false };
  // No key yet.
  assert.equal(step({ phone: phone("own") }), "setup");
  assert.equal(step({ firstEver: true }), "setup", "a new joiner has no phone on file yet");
  assert.equal(step({}), "approval", "🔴 a phone that is not on the list never makes the first key, whatever it looks like");
  assert.equal(step({ phone: phone("waiting") }), "approval", "🔴 a phone he has a question about is not theirs yet");
  // A key on file.
  assert.equal(step({ key, phone: phone("own") }), "open");
  assert.equal(step({ key }), "open", "a key that cannot leave its phone proves the phone, whatever number its browser has");
  assert.equal(step({ key: copied }), "approval", "🔴 an iPhone's key can be copied to another iPhone, so the number is asked too");
  assert.equal(step({ key: copied, phone: phone("waiting") }), "approval");
  assert.equal(step({ key: copied, phone: phone("own") }), "open");
  assert.equal(step({ key, phone: phone("own", iso(-2 * HOUR)) }), "open", "🔴 an old yes does not take the key away from the phone in use");
  assert.equal(step({ key, phone: phone("own", iso(0)) }), "setup", "a yes after the key moves it to this phone");
  for (const made of [null, key, copied]) assert.equal(step({ key: made, phone: phone("not_own", iso(0)), firstEver: true }), "refused");

  // Somebody he named holds one on each of two phones, and nobody else ever does.
  assert.deepEqual([crmLockPhonesAllowed(CRM_LOCK_OFF, REP), crmLockPhonesAllowed({ mode: "everyone", named: [], exempt: [], twoPhones: [REP] }, "mr-0412"), crmLockPhonesAllowed({ mode: "everyone", named: [], exempt: [], twoPhones: [REP] }, OTHER)], [1, 2, 1]);
  const there: LockKey = { ...copied, installId: STRANGE, lastUsedAt: iso(-10) };
  const two = (over: Partial<Parameters<typeof lockStep>[0]>) => lockStep({ allowed: 2, firstEver: false, installId: OWN, keys: [there], phone: phone("own"), ...over });
  assert.deepEqual(two({}), { step: "setup", replaces: null }, "the second phone on their list makes its own key, and the first keeps its own");
  assert.equal(two({ allowed: 1 }).step, "open", "🔴 for everybody else it is asked for the one key on the other phone");
  for (const status of [null, "waiting"] as const) assert.equal(two({ phone: status && phone(status) }).step, "approval", "🔴 a phone that is not on the list never takes the second place");
  assert.equal(two({ phone: phone("not_own") }).step, "refused");
  assert.deepEqual(two({ keys: [copied, there] }), { step: "open", keys: [there, copied] }, "both keys are offered: the phone answers with the one it holds");
  assert.deepEqual(two({ keys: [key, there], phone: null }), { step: "open", keys: [key] }, "🔴 from a number that is not on the list only the key that cannot be copied is asked for");
  assert.deepEqual(two({ keys: [copied, there], phone: phone("own", iso(0)) }), { step: "setup", replaces: copied }, "his yes after the key makes it again on this phone, never on the other one's place");
  const third = { ...copied, installId: CLEARED };
  assert.equal(two({ keys: [third, there] }).step, "open", "a third phone finds no room");
  assert.deepEqual(two({ keys: [third, there], phone: phone("own", iso(0)) }), { step: "setup", replaces: third }, "until he says yes to it: the one used longest ago makes room");
  assert.equal(two({ keys: [third, { ...there, createdAt: iso(HOUR) }], phone: phone("own", iso(0)) }).step, "open", "🔴 an old yes takes no key made after it");
  assert.deepEqual(two({ allowed: 1, keys: [copied, there], phone: phone("own") }), { step: "open", keys: [there] }, "🔴 the second phone taken back: only the one used last still opens");

  // An iPhone with no app to keep the key opens its Settings and tells the page nothing, so the page names every switch.
  assert.equal(iphoneSavingSteps(ANDROID), null);
  const now18 = iphoneSavingSteps(IPHONE)!.join("\n");
  for (const part of ["the passcode is on", "AutoFill & Passwords", "App Store", "turn on Two-Factor Authentication", "iCloud, then Passwords, and turn on Sync this iPhone", "choose Passwords"]) assert.ok(now18.includes(part), part);
  assert.ok(now18.indexOf("AutoFill") < now18.indexOf("Sync this iPhone"), "🔴 the app first: with none in the list the iCloud switch alone changes nothing");
  const before18 = iphoneSavingSteps("Mozilla/5.0 (iPhone; CPU iPhone OS 17_5_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/149.0 Mobile/15E148 Safari/604.1")!.join("\n");
  assert.ok(before18.includes("the passcode is on") && before18.includes("turn on Two-Factor Authentication"));
  assert.ok(before18.includes("Password Options") && !before18.includes("App Store"), "🔴 there is no Passwords app to install before iOS 18");
  assert.deepEqual(iphoneSavingSteps("Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) Mobile/15E148"), iphoneSavingSteps(IPHONE));

  // An OPPO refused the face about ten times and opened once the rep was told a finger or the PIN (28 Dec 2026).
  for (const agent of [ANDROID, "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36"]) {
    const android = lockScreenWords(agent);
    for (const words of [android.button, android.text]) assert.doesNotMatch(words, /face/i, "🔴 an Android phone is never told to use the face");
    for (const words of [android.button, android.text, android.notRead]) assert.match(words, /fingerprint.*PIN/, words);
  }
  for (const agent of [IPHONE, ""]) assert.match(lockScreenWords(agent).button, /fingerprint or face/, "an iPhone's own face opens it");

  assert.equal(lockAskIsOpen({ lockAskedAt: null, decidedAt: null }), false);
  assert.equal(lockAskIsOpen({ lockAskedAt: iso(0), decidedAt: null }), true);
  assert.equal(lockAskIsOpen({ lockAskedAt: iso(0), decidedAt: iso(-HOUR) }), true, "answered before it asked again");
  assert.equal(lockAskIsOpen({ lockAskedAt: iso(-HOUR), decidedAt: iso(0) }), false);
}

function runCookie(): void {
  const secret = process.env.PHOENIX_AUTH_SECRET;
  process.env.PHOENIX_AUTH_SECRET = ENV.PHOENIX_AUTH_SECRET;
  try {
    const now = Date.now();
    const token = createCrmLockToken({ sid: "sign-in-1", openedAtMs: now });
    assert.equal(readCrmLockToken(token, "sign-in-1", now + 2 * HOUR), now);
    assert.equal(readCrmLockToken(token, "sign-in-2", now), null, "🔴 worth nothing on another sign-in: the colleague's phone, the same password");
    assert.equal(readCrmLockToken(token, "sign-in-1", now + CRM_LOCK_SAVES_MS), null, "a day old is no opening");
    assert.equal(readCrmLockToken(token, "sign-in-1", now - 2 * 60_000), null, "nor one from the future");
    const [prefix, , signature] = token.split(".");
    const forged = Buffer.from(JSON.stringify({ sid: "sign-in-1", at: now + 1 })).toString("base64url");
    assert.equal(readCrmLockToken(`${prefix}.${forged}.${signature}`, "sign-in-1", now), null, "🔴 a time written by hand is not signed");
    for (const bad of [null, "", "cl1", `${token}.x`, token.replace("cl1", "pv1"), `${prefix}.${forged}.x`]) assert.equal(readCrmLockToken(bad, "sign-in-1", now), null);
    // One person's cookies beside another's token: the header lets the request in, and the cookies lend it nothing.
    const session = createSessionToken({ hrId: OTHER, loginId: "Test.Colleague", maxAgeSeconds: 3600, role: "Medical Rep", sessionId: "sign-in-1", sessionVersion: 1 });
    const opening = (loginId: string | null) => crmOpeningOf({ sessionToken: session, lockToken: token, loginId, nowMs: now });
    assert.deepEqual(opening("test.colleague"), { sid: "sign-in-1", openedAt: now }, "their own");
    assert.deepEqual([opening(LOGIN), opening(null)], [{ sid: null, openedAt: null }, { sid: null, openedAt: null }], "🔴 a colleague's own opening never opens somebody else's account");
    process.env.PHOENIX_AUTH_SECRET = "another-secret";
    assert.equal(readCrmLockToken(token, "sign-in-1", now), null);
  } finally {
    if (secret === undefined) delete process.env.PHOENIX_AUTH_SECRET;
    else process.env.PHOENIX_AUTH_SECRET = secret;
  }
}

// ── A phone ──────────────────────────────────────────────────────────────────────────────────────────────────────────

type Sensor = { id: Buffer; make: (challenge: string, over?: SensorOver) => Row; answer: (challenge: string, over?: SensorOver) => Row };
type SensorOver = { origin?: string; finger?: boolean; count?: number };

/** A phone's own sensor. `stays` is an Android chip, which says the key can never leave it; an iPhone says it is copied. */
function sensor(stays: boolean): Sensor {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const id = randomBytes(32);
  const { x, y } = publicKey.export({ format: "jwk" }) as { x: string; y: string };
  const bytes = (value: string) => new Uint8Array(Buffer.from(value, "base64url"));
  const cose = isoCBOR.encode(new Map<number, number | Uint8Array>([[1, 2], [3, -7], [-1, 1], [-2, bytes(x)], [-3, bytes(y)]]) as never);
  const head = (flags: number, count: number) => {
    const counter = Buffer.alloc(4);
    counter.writeUInt32BE(count);
    return Buffer.concat([createHash("sha256").update(new URL(ORIGIN).hostname).digest(), Buffer.from([flags]), counter]);
  };
  const flagsOf = (over: SensorOver) => 0x01 | (over.finger === false ? 0 : 0x04) | (stays ? 0 : 0x18);
  const client = (type: string, challenge: string, over: SensorOver) => Buffer.from(JSON.stringify({ type, challenge, origin: over.origin ?? ORIGIN, crossOrigin: false }));
  const shell = (response: Row): Row => ({ id: id.toString("base64url"), rawId: id.toString("base64url"), type: "public-key", authenticatorAttachment: "platform", clientExtensionResults: {}, response });
  return {
    id,
    make(challenge, over = {}) {
      const length = Buffer.from([0, id.length]);
      const authData = new Uint8Array(Buffer.concat([head(flagsOf(over) | 0x40, over.count ?? 0), Buffer.alloc(16), length, id, cose]));
      const attestation = isoCBOR.encode(new Map<string, unknown>([["fmt", "none"], ["attStmt", new Map()], ["authData", authData]]) as never);
      return shell({ clientDataJSON: client("webauthn.create", challenge, over).toString("base64url"), attestationObject: Buffer.from(attestation).toString("base64url"), transports: ["internal"] });
    },
    answer(challenge, over = {}) {
      const authData = head(flagsOf(over), over.count ?? 0);
      const clientData = client("webauthn.get", challenge, over);
      const signature = signWith("sha256", Buffer.concat([authData, createHash("sha256").update(clientData).digest()]), privateKey);
      return shell({ clientDataJSON: clientData.toString("base64url"), authenticatorData: authData.toString("base64url"), signature: signature.toString("base64url") });
    },
  };
}

type PhoneInHand = { installId: string | null; userAgent: string; model?: string };
const pressFrom = (phone: PhoneInHand) => new Request(`${ORIGIN}/api/phoenix-crm/lock`, { headers: { origin: ORIGIN, "user-agent": phone.userAgent, ...(phone.model ? { "sec-ch-ua-model": `"${phone.model}"` } : {}) }, method: "POST" });

const viewerOf = (over: Partial<PhoenixCrmViewer> = {}) =>
  ({
    access: { loginId: LOGIN }, hrId: REP, isSuperAdmin: false, isTestPersona: false, canCreate: true, org: ORG, ownTerritories: [SEAT], waitingTerritories: [], scopeTerritories: [SEAT], waitingScopeTerritories: [],
    crmLock: { sid: "sign-in-1", openedAt: null }, ...over,
  }) as unknown as PhoenixCrmViewer;
const administrator = viewerOf({ hrId: "SA-0001", isSuperAdmin: true, crmLock: undefined });

const phoneRow = (installId: string, over: Row = {}): Row => ({
  id: `99999999-9999-4999-8999-${installId.slice(-12)}`, hr_id: REP, install_id: installId, status: "own", source: "history", user_agent: IPHONE, phone_model: null,
  first_at: iso(-30 * 24 * HOUR), last_at: iso(-2 * HOUR), decided_by_hr_id: null, decided_at: null, told_at: null, lock_asked_at: null, ...over,
});

function world(phones: Row[], settings: Row = {}): StandIn {
  const person = (hrId: string, name: string) => ({ hr_id: hrId, full_name: name, nickname: null, work_email: `${hrId.toLowerCase()}@example.com`, status: "active" });
  return {
    tables: {
      phoenix_crm_account_phones: phones,
      phoenix_crm_other_phone_visits: [],
      phoenix_crm_lock_keys: [],
      app_auth_webauthn_challenges: [],
      app_sessions: [{ id: "sign-in-1", revoked_at: null }, { id: "sign-in-2", revoked_at: null }],
      phoenix_crm_focus_customers: [{ id: FOCUS, seat_id: "SEAT-R", is_test: false, returned_at: null, review_status: "waiting" }],
      phoenix_crm_settings: [{ id: 1, grade_targets: {}, lock_mode: "everyone", lock_named_hr_ids: [], lock_exempt_hr_ids: [], lock_two_phones_hr_ids: [], ...settings }],
      phoenix_crm_line_rollout: [{ line_code: "AI", opens_on: "2026-10-01" }],
      au_v_org_tree: [SEAT, { ...SEAT, seatId: "SEAT-D", parentSeatId: null, tier: "DM", path: ["SEAT-D"], occupantHrId: "DM-0007" }].map((seat) => ({
        seat_id: seat.seatId, parent_seat_id: seat.parentSeatId, seat_tier: seat.tier, path: seat.path, occupant_hr_id: seat.occupantHrId, line_code: seat.lineCode, line_name: seat.lineName, area_name: seat.areaName, region_name: seat.regionName,
      })),
      employees: [person(REP, "Test Rep"), person(OTHER, "Test Colleague"), person("DM-0007", "Test Manager"), person("SA-0001", "Test Admin")],
      app_auth_users: [{ hr_id: "SA-0001", role: "Super Admin", is_active: true }, { hr_id: "TEST-SA", role: "Super Admin", is_active: true }],
      notification_channel_settings: [{ channel: "telegram", enabled_globally: true }],
      notification_preferences: [{ hr_id: "SA-0001", telegram_enabled: true }],
      telegram_connections: [{ hr_id: "SA-0001", status: "connected", telegram_chat_id: "4100" }],
    },
    outbound: (seen) => (seen.target.includes("telegram") ? { status: 200, body: { ok: true, result: { message_id: 1 } } } : { status: 200, body: { id: "sent" } }),
  };
}

/** One world, one body. What the last run held in memory is dropped first, so no run reads another's settings. */
async function inWorld(scene: StandIn, body: (seen: Seen[]) => Promise<void>): Promise<Seen[]> {
  clearTelegramGovernanceCache();
  forgetPhoenixCrmConfig();
  try {
    return await withPostgrestStandIn(scene, body, { env: ENV });
  } finally {
    forgetPhoenixCrmConfig();
  }
}

const keys = (scene: StandIn) => scene.tables.phoenix_crm_lock_keys!;
const phones = (scene: StandIn) => scene.tables.phoenix_crm_account_phones!;
const told = (calls: Seen[]) => writesTo(calls, "notification_events").filter((call) => call.method === "POST").map((call) => call.body as Row);

/** Press the button, let the sensor answer, and send the answer: the whole of what a rep does. */
async function open(phone: PhoneInHand, finger: Sensor, over: SensorOver = {}, viewer = viewerOf()): Promise<string> {
  const question = await startCrmOpening(viewer, pressFrom(phone), { installId: phone.installId });
  if (question.step !== "setup" && question.step !== "open") return question.step;
  const response = question.step === "setup" ? finger.make(question.options.challenge, over) : finger.answer(question.options.challenge, over);
  const { openedAt, sid } = await finishCrmOpening(viewer, pressFrom(phone), { installId: phone.installId, response });
  assert.equal(sid, "sign-in-1", "the opening is this sign-in's");
  assert.ok(Math.abs(openedAt - Date.now()) < 60_000);
  return question.step;
}

async function runOpening(): Promise<void> {
  const inHand: PhoneInHand = { installId: OWN, userAgent: ANDROID, model: "SM-A155F" };
  const colleague: PhoneInHand = { installId: STRANGE, userAgent: IPHONE };
  const scene = world([phoneRow(OWN, { user_agent: ANDROID, phone_model: "SM-A155F" })]);
  const own = sensor(true);
  const theirs = sensor(false);
  await inWorld(scene, async () => {
    assert.equal(await open(inHand, own), "setup");
    assert.deepEqual(keys(scene).map((row) => [row.hr_id, row.login_id, row.credential_id, row.device_bound, row.install_id, row.revoked_at ?? null]), [[REP, LOGIN, own.id.toString("base64url"), true, OWN, null]]);
    assert.equal(await open(inHand, own, { count: 4 }), "open", "and from then on it is asked for that one key");
    assert.deepEqual([keys(scene)[0]!.sign_count, keys(scene)[0]!.times_used], [4, 2]);
    assert.deepEqual(scene.tables.app_auth_webauthn_challenges, [], "every question is used once");

    // What the sensor must have said.
    await assert.rejects(() => open(inHand, own, { count: 5, finger: false }), /did not open/, "🔴 a press with no finger, face or PIN is no opening");
    await assert.rejects(() => open(inHand, own, { count: 5, origin: "https://phoenix.example.net" }), /did not open/, "🔴 an answer given to another site");
    await assert.rejects(() => open(inHand, own, { count: 3 }), /did not open/, "🔴 a counter that went back is a copied key");
    await assert.rejects(() => open(inHand, theirs, { count: 9 }), /did not open/, "🔴 another phone's key, on this phone's number");
    const question = await startCrmOpening(viewerOf(), pressFrom(inHand), { installId: OWN });
    assert.ok(question.step === "open");
    const answer = own.answer(question.options.challenge, { count: 6 });
    await assert.rejects(() => finishCrmOpening(viewerOf({ access: { loginId: "another.login" } as AccessContext }), pressFrom(inHand), { installId: OWN, response: answer }), /did not open/, "🔴 a question given to one login is not another's");
    await assert.rejects(() => finishCrmOpening(viewerOf(), pressFrom(inHand), { installId: OWN, response: answer }), /did not open/, "🔴 and it was used up by the try");
    await assert.rejects(() => finishCrmOpening(viewerOf(), pressFrom(inHand), { installId: OWN }), /did not arrive/);
    assert.equal(keys(scene)[0]!.sign_count, 4, "none of them moved the key");
  });

  // A colleague's phone, signed in with the person's own password: it is asked for a key it does not hold.
  const calls = await inWorld(scene, async () => {
    const question = await startCrmOpening(viewerOf(), pressFrom(colleague), { installId: STRANGE });
    assert.ok(question.step === "open", "🔴 never a second key");
    assert.deepEqual(question.options.allowCredentials?.map((entry) => [entry.id, entry.transports]), [[own.id.toString("base64url"), ["internal"]]], "🔴 this phone's own sensor alone, so the phone beside it is never offered to answer");
    await assert.rejects(() => open(colleague, theirs), /did not open/);
    await assert.rejects(() => open({ ...colleague, installId: OWN }, theirs), /did not open/, "🔴 and typing the approved phone's number by hand opens nothing");
    // "It does not open on this phone", twice.
    for (let press = 0; press < 2; press += 1) assert.deepEqual(await askToOpenCrm(viewerOf(), pressFrom(colleague), { installId: STRANGE }), { step: "approval", asked: true });
  });
  assert.equal(keys(scene).length, 1);
  assert.deepEqual(told(calls).map((event) => [event.employee_hr_id, event.event_type]), [["SA-0001", "crm_lock_asked"]], "🔴 the Super Admin alone, once a day for one phone");
  const message = calls.filter((call) => call.kind === "outbound").map((call) => [call.target, String((call.body as Row | null)?.text ?? "")]);
  assert.ok(message.every(([target]) => target!.includes("telegram")) && !phoenixCrmChannels("crm_lock_asked").includes("email"), "🔴 never by email");
  assert.match(message.map(([, words]) => words).join("\n"), /Test Rep cannot open Phoenix CRM on this phone[^]*iPhone, Safari 26[^]*Their fingerprint is on another phone: Android phone SM-A155F, Chrome 149\./);
  assert.deepEqual(phones(scene).map((row) => [row.install_id, row.status, row.source, typeof row.lock_asked_at]), [[OWN, "own", "history", "object"], [STRANGE, "waiting", "lock", "string"]]);

  // He says it is theirs: the key moves, and the old phone waits in its turn.
  await inWorld(scene, async () => {
    const page = await loadAccountPhones(administrator);
    assert.deepEqual(page.waiting.map((row) => [row.phone, row.asked !== null, row.holdsKey]), [["iPhone, Safari 26", true, false]]);
    assert.deepEqual(page.answered.map((row) => [row.phone, row.holdsKey, row.exempt]), [["Android phone SM-A155F, Chrome 149", true, false]]);
    await decideAccountPhone(administrator, { phoneId: page.waiting[0]!.id, status: "own" });
    assert.equal(await open(colleague, theirs), "setup");
    assert.deepEqual(keys(scene).map((row) => [row.install_id, row.device_bound, row.revoked_reason ?? null]), [[OWN, true, "another_phone"], [STRANGE, false, null]], "one live key, and the old one is kept, never deleted");
    assert.equal(await open(colleague, theirs), "open");
    await assert.rejects(() => open(inHand, own, { count: 9 }), /did not open/, "🔴 the old phone's key opens nothing any more");

    // An iPhone's key can be copied, so the same key from a number Phoenix has never seen waits.
    assert.equal(await open({ installId: CLEARED, userAgent: IPHONE }, theirs), "approval");

    // He says it was not theirs after all: the key goes with it.
    await decideAccountPhone(administrator, { phoneId: page.waiting[0]!.id, status: "not_own" });
    assert.equal(keys(scene)[1]!.revoked_reason, "not_their_phone");
    assert.deepEqual(scene.tables.app_sessions!.map((row) => [row.id, row.revoked_at !== null]), [["sign-in-1", true], ["sign-in-2", false]], "🔴 and the sign-in that opened it there ends at once, not after a day of saves");
    assert.equal(await open(colleague, theirs), "refused");
    assert.deepEqual(await askToOpenCrm(viewerOf(), pressFrom(colleague), { installId: STRANGE }), { step: "refused" });
  });
}

/** One rep he allowed two phones (26 Dec 2026): each phone has its own key, and neither takes the other's away. */
async function runTwoPhones(): Promise<void> {
  const first: PhoneInHand = { installId: OWN, userAgent: IPHONE };
  const second: PhoneInHand = { installId: STRANGE, userAgent: IPHONE };
  const [one, other, colleague] = [sensor(false), sensor(false), sensor(false)];
  const list = () => [phoneRow(OWN), phoneRow(STRANGE)];

  // An Android phone is asked not to let the key travel; an iPhone copies it anyway, and is asked as the sign-in asks it.
  for (const [userAgent, kept] of [[ANDROID, "discouraged"], [IPHONE, "required"]] as const) {
    await inWorld(world([phoneRow(OWN)]), async () => {
      const question = await startCrmOpening(viewerOf(), pressFrom({ installId: OWN, userAgent }), { installId: OWN });
      assert.ok(question.step === "setup");
      assert.deepEqual(question.options.authenticatorSelection, { authenticatorAttachment: "platform", residentKey: kept, requireResidentKey: kept === "required", userVerification: "required" });
    });
  }

  // 🔴 Nobody else: the second phone on their list is asked for the key on the first, and can make none.
  const single = world(list(), { lock_two_phones_hr_ids: [OTHER] });
  await inWorld(single, async () => {
    assert.equal(await open(first, one), "setup");
    await assert.rejects(() => open(second, other), /did not open/);
  });
  assert.equal(keys(single).length, 1, "🔴 one key for everybody he did not name");

  const scene = world(list(), { lock_two_phones_hr_ids: [REP] });
  const live = () => keys(scene).filter((row) => !row.revoked_at).map((row) => [row.slot, row.install_id, row.credential_id]);
  const calls = await inWorld(scene, async () => {
    assert.equal(await open(first, one), "setup");
    assert.equal(await open(second, other), "setup");
    assert.deepEqual(live(), [[1, OWN, one.id.toString("base64url")], [2, STRANGE, other.id.toString("base64url")]], "a key on each, both live");
    for (const [phone, finger] of [[first, one], [second, other], [first, one]] as const) assert.equal(await open(phone, finger), "open");
    assert.deepEqual(keys(scene).map((row) => row.times_used), [3, 2], "🔴 each opening is written on the key that gave it");
    const offered = await startCrmOpening(viewerOf(), pressFrom(second), { installId: STRANGE });
    assert.ok(offered.step === "open");
    assert.deepEqual(offered.options.allowCredentials?.map((entry) => entry.id).sort(), [one, other].map((finger) => finger.id.toString("base64url")).sort(), "🔴 asked for both: a phone does not say which one it holds");
    await finishCrmOpening(viewerOf(), pressFrom(second), { installId: STRANGE, response: other.answer(offered.options.challenge) });
    await assert.rejects(() => open(second, colleague), /did not open/, "🔴 a key of nobody's opens neither");
    assert.deepEqual(scene.tables.app_auth_webauthn_challenges, [], "and its question is used up all the same");
    assert.equal(await open({ installId: CLEARED, userAgent: IPHONE }, colleague), "approval", "🔴 a third phone waits for him");
  });
  assert.match(calls.filter((call) => call.kind === "outbound").map((call) => JSON.stringify(call.body)).join(), /Their two fingerprints are on other phones: iPhone, Safari 26 and iPhone, Safari 26\./);

  await inWorld(scene, async () => {
    // "Not their phone" takes that phone's key alone, and its place is free for the next one he says yes to.
    const page = await loadAccountPhones(administrator);
    assert.equal(page.answered.filter((row) => row.holdsKey).length, 2);
    await decideAccountPhone(administrator, { phoneId: phoneRow(OWN).id, status: "not_own" });
    assert.deepEqual(live().map(([slot, install]) => [slot, install]), [[2, STRANGE]]);
    assert.equal(await open(first, one), "refused");
    await decideAccountPhone(administrator, { phoneId: phones(scene).find((row) => row.install_id === CLEARED)!.id, status: "own" });
    assert.equal(await open({ installId: CLEARED, userAgent: IPHONE }, colleague), "setup");
    assert.deepEqual(live().map(([slot, install]) => [slot, install]), [[2, STRANGE], [1, CLEARED]], "🔴 the free place, never the other phone's");
  });
}

async function runFirstKeyAndAsking(): Promise<void> {
  // No key yet, and a number that is not on the list: it waits, whatever it looks like.
  for (const [what, phone] of [
    ["their own phone after its browser was cleared, or a colleague's of the same kind", { installId: CLEARED, userAgent: IPHONE }],
    ["another make", { installId: STRANGE, userAgent: ANDROID }],
    ["a computer, which names no make", { installId: STRANGE, userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/149.0.0.0 Safari/537.36" }],
    ["a window that keeps nothing", { installId: null, userAgent: IPHONE }],
  ] as const) {
    const scene = world([phoneRow(OWN)]);
    await inWorld(scene, async () => assert.equal(await open(phone, sensor(false)), "approval", `🔴 ${what}`));
    assert.deepEqual(keys(scene), [], what);
  }
  const colleagues = world([phoneRow(OWN), phoneRow(STRANGE, { hr_id: OTHER })]);
  const colleague: PhoneInHand = { installId: STRANGE, userAgent: IPHONE };
  const calls = await inWorld(colleagues, async () => assert.equal(await open(colleague, sensor(false)), "approval"));
  assert.match(calls.filter((call) => call.kind === "outbound").map((call) => JSON.stringify(call.body)).join(), /It is the phone Test Colleague uses for their own visits\./);
  const joiner = world([phoneRow(STRANGE, { hr_id: OTHER })]);
  await inWorld(joiner, async () => {
    assert.equal(await open(colleague, sensor(false)), "approval", "🔴 a colleague's own phone is never a new joiner's first");
  });
  const first = world([]);
  await inWorld(first, async () => assert.equal(await open({ installId: OWN, userAgent: IPHONE }, sensor(false)), "setup", "a new joiner's first phone is theirs"));
  assert.deepEqual(phones(first).map((row) => [row.install_id, row.status, row.source]), [[OWN, "own", "lock"]]);
  // He refused the only phone on file: the next number is no new joiner.
  const refused = world([phoneRow(OWN, { status: "not_own", decided_at: iso(-HOUR) })]);
  await inWorld(refused, async () => assert.equal(await open({ installId: CLEARED, userAgent: IPHONE }, sensor(false)), "approval", "🔴 clearing the browser does not undo his answer"));

  // A private window is a new phone each time: he hears of three a day, and the page keeps them all.
  const windows = world([phoneRow(OWN)]);
  const many = await inWorld(windows, async () => {
    for (let index = 0; index < 5; index += 1) await open({ installId: `5555555${index}-5555-4555-8555-555555555555`, userAgent: IPHONE }, sensor(false));
  });
  assert.deepEqual([told(many).length, phones(windows).filter((row) => row.lock_asked_at).length], [3, 5]);

  // A phone that cannot be asked: the person asks him, by name, and he lets them in.
  const cannot = world([phoneRow(OWN)]);
  const asked = await inWorld(cannot, async () => {
    assert.deepEqual(await askToOpenCrm(viewerOf(), pressFrom({ installId: OWN, userAgent: IPHONE }), { installId: OWN }), { step: "approval", asked: true });
    await askToOpenCrm(viewerOf(), pressFrom({ installId: OWN, userAgent: IPHONE }), { installId: OWN });
    assert.deepEqual(await askToOpenCrm(viewerOf(), pressFrom({ installId: null, userAgent: IPHONE }), {}), { step: "approval", asked: false }, "a window that keeps nothing has no number to approve");
    const [row] = (await loadAccountPhones(administrator)).waiting;
    assert.ok(row?.asked, "their own phone, waiting for his answer");
    for (const reader of [viewerOf(), viewerOf({ hrId: "SF-0001" })]) await assert.rejects(() => setCrmLockExemption(reader, { exempt: true, phoneId: row.id }), /Not found/, "🔴 his alone");
    for (const bad of [null, {}, { exempt: "yes", phoneId: row.id }, { exempt: true, phoneId: "x" }]) await assert.rejects(() => setCrmLockExemption(administrator, bad), /Choose the person/);
    assert.deepEqual(await setCrmLockExemption(administrator, { exempt: true, phoneId: row.id }), { exempt: true });
    assert.deepEqual(cannot.tables.phoenix_crm_settings![0]!.lock_exempt_hr_ids, [REP]);
    const after = await loadAccountPhones(administrator);
    assert.deepEqual([after.waiting.length, after.answered[0]?.exempt], [0, true], "answered, and it can be taken back there");
    await setCrmLockExemption(administrator, { exempt: false, phoneId: row.id });
    assert.deepEqual(cannot.tables.phoenix_crm_settings![0]!.lock_exempt_hr_ids, []);
  });
  assert.equal(told(asked).length, 1, "asked twice in a day, told once");
  assert.match(asked.filter((call) => call.kind === "outbound").map((call) => JSON.stringify(call.body)).join(), /They pressed/);

  // Two presses at once: the database keeps the first key.
  const twice = world([phoneRow(OWN)]);
  twice.failWrites = { phoenix_crm_lock_keys: { status: 409, body: { code: "23505", message: "duplicate key" } } };
  await inWorld(twice, async () => void (await assert.rejects(() => open({ installId: OWN, userAgent: IPHONE }, sensor(false)), /did not open/)));

  // 🔴 Nobody who is not asked has anything to open, and another address is never asked at all.
  const scene = world([phoneRow(OWN)]);
  const quiet = await inWorld(scene, async () => {
    await assert.rejects(() => startCrmOpening(viewerOf({ crmLock: undefined }), pressFrom({ installId: OWN, userAgent: IPHONE }), { installId: OWN }), (error: { code?: string; message?: string; status?: number }) => error.code === CRM_LOCK_NOT_ASKED_CODE && error.status === 404 && /already open/.test(error.message ?? ""), "🔴 the code the open screen goes away on");
    await assert.rejects(() => startCrmOpening(viewerOf({ crmLock: { sid: null, openedAt: null } }), pressFrom({ installId: OWN, userAgent: IPHONE }), { installId: OWN }), (error: { code?: string }) => error.code === "crm_lock_no_sign_in", "still asked: never told it is open, or the screen would come back for ever");
    const elsewhere = new Request("https://elsewhere.example.net/api/phoenix-crm/lock", { headers: { origin: "https://elsewhere.example.net" }, method: "POST" });
    await assert.rejects(() => startCrmOpening(viewerOf(), elsewhere, { installId: OWN }), /company's own address/);
  });
  assert.equal(quiet.length, 0, "refused before a row is read");
}

async function runViewerAndGates(): Promise<void> {
  const session = (over: Partial<AccessContext> = {}) => ({ hrId: REP, loginId: LOGIN, role: "Medical Rep", source: "session", ...over }) as AccessContext;
  const lockOn = async (settings: Row, access: AccessContext) => {
    const seen: Array<Awaited<ReturnType<typeof crmLockForPage>> | "none"> = [];
    const viewers: PhoenixCrmViewer[] = [];
    await inWorld(world([], settings), async () => {
      seen.push(await crmLockForPage(access));
      viewers.push(await resolvePhoenixCrmViewer(access));
    });
    return { page: seen[0], viewer: viewers[0]! };
  };
  const on = await lockOn({}, session());
  assert.deepEqual([on.page, on.viewer.crmLock], [{ openUntil: null }, { sid: null, openedAt: null, onComputer: false }], "🔴 a sign-in that never opened it reads the lock, not the page");
  for (const [what, settings, access] of [
    ["the switch is off", { lock_mode: "off" }, session()],
    ["it is on for somebody else", { lock_mode: "named", lock_named_hr_ids: [OTHER] }, session()],
    ["he let them in by name", { lock_exempt_hr_ids: [REP] }, session()],
    ["a manager", {}, session({ hrId: "DM-0007", role: "District Manager" })],
    ["his View as Seat", {}, session({ seatView: { byHrId: "SA-0001" } as unknown as AccessContext["seatView"] })],
    ["a test account", {}, session({ testPersona: { mirrorsHrId: REP } as unknown as AccessContext["testPersona"] })],
  ] as const) {
    const off = await lockOn(settings, access);
    assert.deepEqual([off.page, off.viewer.crmLock], [null, undefined], `not asked: ${what}`);
  }
  assert.equal((await lockOn({ lock_mode: "named", lock_named_hr_ids: [REP] }, session())).viewer.crmLock?.openedAt, null, "on for one rep, before it is on for everybody");

  // 🔴 The four doors every save of a rep goes through. The page is only a screen; this is what refuses.
  const doors = { territoryForVisit, territoryForRepWrite, territoryForValidation, territoryForFocusPush };
  for (const [name, door] of Object.entries(doors)) {
    assert.throws(() => door(viewerOf(), "SEAT-R", false), (error: { code?: string; status?: number }) => error.code === CRM_LOCKED_CODE && error.status === 423, `🔴 ${name} refuses a sign-in that never opened it`);
    assert.equal(door(viewerOf({ crmLock: { sid: "sign-in-1", openedAt: Date.now() - 20 * HOUR } }), "SEAT-R", false).seat.seatId, "SEAT-R", `${name} lets a save through all day after an opening`);
    assert.equal(door(viewerOf({ crmLock: undefined }), "SEAT-R", false).seat.seatId, "SEAT-R", `${name} asks nothing of anybody else`);
  }

  // The screen still says whose visits these are, and a rep's fifth way of changing a list asks too.
  assert.equal(canEnterVisits(viewerOf(), "SEAT-R", false), true, "🔴 a lock is not \"you cannot add a visit here\"");
  const focus = world([]);
  const kept = await inWorld(focus, async () => void (await assert.rejects(() => returnFocusCustomer(viewerOf(), { focusId: FOCUS }), (error: { code?: string }) => error.code === CRM_LOCKED_CODE)));
  assert.deepEqual(kept.filter((call) => call.kind === "write"), [], "🔴 taking a customer off his Focus list is a save like any other");

  // What cannot be read is not a lock: the page itself says why it cannot be built.
  const down = world([]);
  down.failReads = { phoenix_crm_settings: { status: 500, body: { message: "down" } } };
  await inWorld(down, async () => assert.equal(await crmLockForPage(session()), null));

  // The Phoenix Camera has no browser to give a finger in, and nothing it sends is ever refused: it gets as far as the photo.
  await assert.rejects(() => syncFieldCameraVisit(viewerOf(), {}, "app"), /The photo did not arrive/, "🔴 a locked rep's camera still sends");
  await assert.rejects(() => syncFieldCameraVisit(viewerOf(), {}, "browser"), /Not found/, "and that door is no way round for a browser");
}

function runWiring(): void {
  const code = (path: string) => stripComments(readFileSync(path, "utf8")).replace(/\r\n/g, "\n");
  // Every page of the module a rep can open stands behind it, and it is asked before the page reads anything of his.
  const base = "app/employee-portals/field-crm";
  for (const [page, load] of [["page.tsx", "await loadChooser(access)"], ["[module]/page.tsx", "loadPhoenixCrmPage("], ["day/[seatId]/[date]/page.tsx", "loadPhoenixCrmDayPage("], ["manager-day/[seatId]/[date]/page.tsx", "loadPhoenixCrmManagerDayPage("]] as const) {
    const source = code(`${base}/${page}`);
    const asked = source.indexOf("await crmLockForPage(access)");
    assert.ok(asked > 0 && asked < source.indexOf("<CrmLockedPage />"), `${page} shows the lock`);
    assert.ok(source.includes("<CrmLockWatch openUntil={lock?.openUntil ?? null} />"), `${page} asks again after 3 hours, and can show the lock the moment it is switched on`);
    assert.ok(source.lastIndexOf(load) > asked, `${page}: asked before anything of theirs is read`);
  }
  // Where there is no signal the lock steps aside, and a visit it stopped is kept on the phone as with no signal.
  const watch = code("src/components/phoenix-crm/crm-lock-watch.tsx");
  assert.match(watch, /navigator\.onLine !== false && serverNow\(\) >= until\) setLocked\(true\)/, "🔴 the server's clock, never the phone's own");
  assert.match(watch, /<CrmLock onNoSignal=\{noSignal\} onNotAsked=\{notAsked\} onOpened=\{opened\} \/>/);
  // Taken off the lock while its screen was open: over a page it goes and leaves what was typed, in place of one it asks for the page.
  assert.match(watch, /const notAsked = useCallback\(\(\) => \{\s*setUntil\(null\);\s*setLocked\(false\);\s*\}, \[\]\);/, "🔴 never a refresh here: a page asked for again loses what was typed");
  assert.match(watch, /onNotAsked=\{\(\) => router\.refresh\(\)\}/);
  assert.match(watch, /visibilityState === "visible" && navigator\.onLine !== false\) router\.refresh\(\);\s*\};\s*document\.addEventListener\("visibilitychange", back\);/, "🔴 the locked page looks again when they come back to it");
  assert.match(code("src/components/phoenix-crm/visit-log-form.tsx"), /if \(isRetryableFailure\(error\) \|\| errorCodeOf\(error\) === CRM_LOCKED_CODE\) \{\s*leaveVisitWaiting\(queueOwner, visitId\);/, "🔴 a visit is never lost to the lock");
  // The answer to a good opening is the only place that writes the cookie.
  const route = code("app/api/phoenix-crm/lock/route.ts");
  assert.ok(route.indexOf("assertSameOriginMutation(request)") < route.indexOf('assertPermission(access, "phoenix_crm", "read")') && route.indexOf("await finishCrmOpening(") < route.indexOf("cookies.set(crmLockCookie(sid, openedAt))"));
  const cookie = code("src/lib/phoenix-crm/server/crm-lock-cookie.ts");
  assert.match(cookie, /httpOnly: true/);
  assert.match(cookie, /secure: process\.env\.NODE_ENV === "production"/);
  // The key is made to stay on the phone, and never stands in for the sign-in's own passkey.
  const answers = code("src/lib/auth/webauthn-crm-lock.ts");
  assert.match(answers, /userVerification: "required" \}/);
  assert.equal((answers.match(/requireUserVerification: true/g) ?? []).length, 2);
  assert.match(answers, /`crm-lock:\$\{input\.loginId\}`/, "🔴 with the sign-in's own user id a phone would replace the person's sign-in passkey");
  assert.equal((code("src/lib/phoenix-crm/server/field-camera-sync.ts").match(/const viewer = atTheCamera\(caller\);/g) ?? []).length, 2, "both doors of the camera, its list and its photos");
  // The place a key stands in is the database's own rule, so two presses at once cannot make a third.
  const rule = readFileSync("supabase/migrations/20261226230906_phoenix_crm_lock_two_phones.sql", "utf8");
  assert.match(rule, /check \(slot in \(1, 2\)\)/);
  assert.match(rule, /create unique index if not exists \w+ on public\.phoenix_crm_lock_keys \(hr_id, slot\) where revoked_at is null;/);
  // A phone that never opens says why in its own words, and an iPhone that could not save the key is told what to turn on.
  const lock = code("src/components/phoenix-crm/crm-lock.tsx");
  assert.match(lock, /if \(errorCodeOf\(error\) === CRM_LOCK_NOT_ASKED_CODE\) return onNotAsked\(\);\s*setFailedOnce\(true\);/, "🔴 the screen of somebody who is not asked goes away, it never prints a refusal");
  assert.equal((lock.match(/\{ said: said\.current \}/g) ?? []).length, 2);
  assert.match(lock, /const steps = making\.current \? iphoneSavingSteps\(navigator\.userAgent\) : null;\s*setProblem\(steps \? \{ steps, text: NOT_SAVED_ON_IPHONE \} : \{ text: lockScreenWords\(navigator\.userAgent\)\.notRead \}\);/, "🔴 the steps are for saving the key, never for answering with it");
  // An iPhone that says before any press that it cannot save the key reads the steps at once.
  assert.match(lock, /const iphoneSteps = noSensor \? iphoneSavingSteps\(phone\) : null;\s*const shown = problem \?\? \(iphoneSteps \? \{ steps: iphoneSteps,/);
  assert.match(lock, /const words = lockScreenWords\(phone\);/);
  assert.match(lock, /shown\.steps\.map\(\(step\) => \(\s*<li key=\{step\}>\{step\}<\/li>/);
  assert.match(route, /event: "phoenix_crm_lock_no_answer", hrId: viewer\.hrId, said: body\.said\.slice\(0, 300\)/);
  // The person reads about a phone, never about a check.
  const words = [...lock.matchAll(/(?:title|text): "([^"]+)"/g)].map((found) => found[1]!).concat([ANDROID, IPHONE].flatMap((agent) => Object.values(lockScreenWords(agent))));
  assert.ok(words.length >= 13);
  for (const sentence of words) assert.doesNotMatch(sentence, /\b(cheat|fraud|fake|suspicio|colleague|somebody else|check)/i, sentence);
}

export async function runPhoenixCrmLockTests(): Promise<void> {
  runRules();
  runCookie();
  await runOpening();
  await runTwoPhones();
  await runFirstKeyAndAsking();
  await runViewerAndGates();
  runWiring();
}
