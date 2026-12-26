import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { phoenixCrmChannels } from "../src/lib/notifications/phoenix-crm-channel-guard.ts";
import { clearTelegramGovernanceCache } from "../src/lib/notifications/telegram-governance.ts";
import { buildOrgIndex, type OrgSeat } from "../src/lib/phoenix-crm/scope.ts";
import type { PhoenixCrmViewer } from "../src/lib/phoenix-crm/server/access.ts";
import { phoneModelOf } from "../src/lib/phoenix-crm/server/capture-provenance.ts";
import { decideAccountPhone, fileFirstPhoneList, loadAccountPhones, watchVisitPhones, type FirstList } from "../src/lib/phoenix-crm/server/visit-phones.ts";
import {
  changesNumberOften,
  firstPhoneList,
  gapInWords,
  judgeVisitPhone,
  OTHER_PHONE_REASONS,
  otherPhoneInWords,
  PHONE_STATUSES,
  phoneNamed,
  strongerReason,
  toldHowOften,
  type KnownPhone,
  type VisitPhone,
} from "../src/lib/phoenix-crm/visit-phone-rules.ts";
import { stripComments } from "./support/comment-strip.ts";
import { rpcCalls, withPostgrestStandIn, writesTo, type Row, type StandIn } from "./support/postgrest-stand-in.ts";

// ─────────────────────────────────────────────────────────────────────────────
// A visit saved from a phone that is not on the account's list (owner, 26 Dec 2026): kept as a question, told to the Super
// Admin alone, answered by him, and never a cost to the person who pressed.
// ─────────────────────────────────────────────────────────────────────────────

const REP = "MR-0412";
const OTHER = "MR-0500";
const NOW = new Date("2026-12-27T10:00:00.000Z");
const MINUTE = 60_000;
const DAY = 86_400_000;
const iso = (ms: number) => new Date(NOW.getTime() + ms).toISOString();

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1";
const OLDER_IPHONE = IPHONE.replace("Version/26.1", "Version/18.5");
const android = (version: number) => `Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${version}.0.0.0 Mobile Safari/537.36`;

const OWN = "11111111-1111-4111-8111-111111111111";
const STRANGE = "22222222-2222-4222-8222-222222222222";
const THIRD = "33333333-3333-4333-8333-333333333333";

const SEAT: OrgSeat = { seatId: "SEAT-R", parentSeatId: "SEAT-D", tier: "REP", path: ["SEAT-D", "SEAT-R"], occupantHrId: REP, lineCode: "AI", lineName: "Anti Infective", areaName: "North 1", regionName: "North", seatLabel: null };
const ORG = buildOrgIndex([SEAT, { ...SEAT, seatId: "SEAT-D", parentSeatId: null, tier: "DM", path: ["SEAT-D"], occupantHrId: "DM-0007" }]);

function runRules(): void {
  const own: KnownPhone = { installId: OWN, status: "own", userAgent: IPHONE, model: null };
  const visit = (over: Partial<VisitPhone> = {}): VisitPhone => ({ installId: STRANGE, at: iso(0), userAgent: IPHONE, model: null, numbers14d: 1, steady14d: 1, ownerHrId: null, other: null, ...over });
  const other = (minutes: number, sameLine: boolean | null) => ({ at: iso(minutes * MINUTE), userAgent: IPHONE, sameLine });

  assert.equal(judgeVisitPhone(visit({ installId: OWN, userAgent: android(150), ownerHrId: OTHER, other: other(0, false) }), [own]), null, "🔴 their own phone is silent, whatever else is going on");
  assert.equal(judgeVisitPhone(visit(), []), null, "the first phone of an account is nobody else's");
  assert.equal(judgeVisitPhone(visit(), [own, { ...own, installId: STRANGE, status: "not_own" }]), "not_own");
  assert.equal(judgeVisitPhone(visit({ ownerHrId: OTHER, other: other(1, false) }), [own]), "another_person");
  assert.equal(judgeVisitPhone(visit({ other: other(10, false) }), [own]), "elsewhere");
  assert.equal(judgeVisitPhone(visit({ other: other(-10, false) }), [own]), "elsewhere", "before the visit as well as after it");
  assert.equal(judgeVisitPhone(visit({ other: other(11, false) }), [own]), "new_number", "past ten minutes it says nothing");
  assert.equal(judgeVisitPhone(visit({ other: other(1, true) }), [own]), "new_number", "the same line can be one person with two phones");
  assert.equal(judgeVisitPhone(visit({ other: other(1, null) }), [own]), "new_number", "🔴 not known is never another line");
  assert.equal(judgeVisitPhone(visit({ userAgent: android(150) }), [own]), "another_make");
  assert.equal(judgeVisitPhone(visit({ userAgent: android(150) }), [own, { ...own, installId: THIRD, userAgent: android(149) }]), "new_number", "they own one of each make");
  assert.equal(judgeVisitPhone(visit({ userAgent: null }), [own]), "new_number", "a phone that does not say its make is not another make");

  const samsung: KnownPhone = { ...own, userAgent: android(149), model: "SM-A155F" };
  assert.equal(judgeVisitPhone(visit({ userAgent: android(149), model: "SM-S928B" }), [samsung]), "another_model");
  assert.equal(judgeVisitPhone(visit({ userAgent: android(149), model: "SM-A155F" }), [samsung]), "new_number", "the same model: a cleared browser");
  assert.equal(judgeVisitPhone(visit({ userAgent: android(149), model: "SM-S928B" }), [{ ...samsung, model: null }]), "new_number", "🔴 a phone that never said its model may be this one");
  assert.equal(judgeVisitPhone(visit({ userAgent: OLDER_IPHONE }), [own]), "older_system");
  assert.equal(judgeVisitPhone(visit({ userAgent: IPHONE.replace("26.1", "26.2") }), [own]), "new_number", "a newer one is an update");
  assert.equal(judgeVisitPhone(visit({ userAgent: IPHONE.replace("Version/26.1", "CriOS/140.0.1") }), [own]), "new_number", "two browsers are never compared");

  // A private window: a new number at every visit, none of them ever used again.
  const often = { numbers14d: 5, steady14d: 0 };
  assert.equal(changesNumberOften(often), true);
  assert.equal(changesNumberOften({ numbers14d: 5, steady14d: 1 }), false, "one of them lasted, so the number means something");
  assert.equal(judgeVisitPhone(visit(often), [own]), null);
  assert.equal(judgeVisitPhone(visit({ ...often, userAgent: android(150) }), [own]), "another_make", "🔴 the habit hides the number and nothing else");
  assert.equal(judgeVisitPhone(visit(often), [own, { ...own, installId: STRANGE, status: "waiting" }]), "new_number", "a phone he was asked about stays a question");
  assert.equal(judgeVisitPhone(visit(), [{ ...own, installId: THIRD, status: "not_own" }]), "new_number", "with no phone of their own left, a new one is still a question");

  assert.deepEqual(OTHER_PHONE_REASONS.map(toldHowOften), ["every_visit", "every_visit", "every_visit", "once_a_day", "once_a_day", "once_a_day", "once"]);
  assert.equal(strongerReason("new_number", "elsewhere"), "elsewhere");
  assert.equal(strongerReason("another_make", "new_number"), "another_make");

  assert.equal(phoneNamed({ userAgent: android(150), model: "SM-A155F" }), "Android phone SM-A155F, Chrome 150");
  assert.equal(phoneNamed({ userAgent: IPHONE, model: null }), "iPhone, Safari 26");
  assert.equal(gapInWords(iso(0), iso(5_000)), "5 seconds after");
  assert.equal(gapInWords(iso(0), iso(-4 * MINUTE)), "4 minutes before");
  assert.equal(gapInWords(iso(0), iso(400)), "at the same second");
  for (const reason of OTHER_PHONE_REASONS) {
    const said = otherPhoneInWords(reason, visit({ other: other(1, false) }), "Test Colleague");
    assert.match(said, /Another sign-in of this account \(iPhone, Safari 26\) was in use 60 seconds after, on another internet line\./);
    assert.doesNotMatch(said, /\b(cheat|fraud|fake|lied|guilty)\b/i, "it speaks about the phone, never about the person");
  }
  assert.match(otherPhoneInWords("new_number", visit(), ""), /after its browser was cleared/);
  assert.match(otherPhoneInWords("new_number", visit(), "", true), /their own was used again after it/, "🔴 an old number that is still used was never cleared");
  const table = readFileSync("supabase/migrations/20261226194815_phoenix_crm_visit_phones.sql", "utf8");
  for (const word of [...OTHER_PHONE_REASONS, ...PHONE_STATUSES]) assert.match(table, new RegExp(`'${word}'`), `the table takes ${word}`);

  // What the browser sends, quotes and all.
  assert.deepEqual([phoneModelOf('"SM-A155F"'), phoneModelOf('""'), phoneModelOf(null), phoneModelOf(`"${"x".repeat(90)}"`)?.length], ["SM-A155F", null, null, 60]);

  // The first list: the phone used most is theirs, one that took over from it too, one used beside it is a question.
  const usage = (installId: string, visits: number, first: number, last: number) => ({ installId, visits, firstAt: iso(first * DAY), lastAt: iso(last * DAY), userAgent: IPHONE, model: null });
  const since = iso(-30 * DAY);
  assert.deepEqual([...firstPhoneList([usage(OWN, 90, -20, -1), usage(STRANGE, 9, -10, -2), usage(THIRD, 40, -40, -21)], since)], [[OWN, "own"], [THIRD, "own"], [STRANGE, "waiting"]]);
  assert.deepEqual([...firstPhoneList([usage(OWN, 90, -20, -1), usage(THIRD, 400, -90, -31)], since)], [[OWN, "own"]], "a phone gone for a month is left out");
  assert.deepEqual([...firstPhoneList([usage(OWN, 90, -20, -1), usage(STRANGE, 9, -19, -16), usage(THIRD, 9, -21, -20.5)], since, iso(-14 * DAY))], [[OWN, "own"], [THIRD, "own"]], "and one not seen for two weeks is no question until it comes back");
  assert.equal(firstPhoneList([usage(OWN, 9, -90, -40)], since).size, 0);
}

const ENV = { APP_ENV: "production", EMAIL_NOTIFICATIONS_ENABLED: "true", NOTIFICATION_EMAIL_FROM: "Phoenix <notices@example.com>", RESEND_API_KEY: "re_stand_in", TELEGRAM_BOT_TOKEN: "1:stand-in", NEXT_PUBLIC_APP_URL: "https://phoenix.example.com" };

let visitNumber = 0;
const fact = (installId: string, at: string, over: Row = {}): Row => {
  visitNumber += 1;
  return {
    visit_id: `00000000-0000-4000-8000-${String(visitNumber).padStart(12, "0")}`, hr_id: REP, at, seat_id: "SEAT-R", customer_id: "c-1", list_type: "AM", install_id: installId, user_agent: IPHONE, phone_model: null,
    numbers_14d: 1, steady_14d: 1, owner_hr_id: null, other_at: null, other_user_agent: null, other_same_line: null, ...over,
  };
};
const phoneRow = (installId: string, over: Row = {}): Row => ({
  id: `99999999-9999-4999-8999-${installId.slice(-12)}`, hr_id: REP, install_id: installId, status: "own", source: "history", user_agent: IPHONE, phone_model: null,
  first_at: iso(-30 * DAY), last_at: iso(-2 * DAY), decided_by_hr_id: null, decided_at: null, told_at: null, ...over,
});

function world(phones: Row[], facts: Row[]): StandIn & { facts: Row[] } {
  const person = (hrId: string, name: string) => ({ hr_id: hrId, full_name: name, nickname: null, work_email: `${hrId.toLowerCase()}@example.com`, status: "active" });
  const scene: StandIn & { facts: Row[] } = {
    facts,
    tables: {
      phoenix_crm_account_phones: phones,
      phoenix_crm_other_phone_visits: [],
      phoenix_crm_customers: [{ id: "c-1", name: "Hospital One" }],
      phoenix_crm_team_starts: [{ team_seat_id: "SEAT-D", starts_on: "2026-10-03", stops_on: null }],
      employees: [person(REP, "Test Rep"), person(OTHER, "Test Colleague"), person("DM-0007", "Test Manager"), person("SA-0001", "Test Admin"), person("SF-0001", "Test Sfe")],
      app_auth_users: [
        { hr_id: "SA-0001", role: "Super Admin", is_active: true },
        { hr_id: "SF-0001", role: "SFE Manager", is_active: true },
        { hr_id: "TEST-SA", role: "Super Admin", is_active: true },
      ],
      notification_channel_settings: [{ channel: "telegram", enabled_globally: true }],
      notification_preferences: [{ hr_id: "SA-0001", telegram_enabled: true }],
      telegram_connections: [{ hr_id: "SA-0001", status: "connected", telegram_chat_id: "4100" }],
    },
    rpc: { phoenix_crm_visit_phone_facts: () => scene.facts, phoenix_crm_account_phone_use: () => [] },
    outbound: (seen) => (seen.target.includes("telegram") ? { status: 200, body: { ok: true, result: { message_id: 1 } } } : { status: 200, body: { id: "sent" } }),
  };
  return scene;
}

async function look(scene: StandIn, at: Date = NOW) {
  clearTelegramGovernanceCache();
  const calls = await withPostgrestStandIn(scene, async () => watchVisitPhones(REP.toLowerCase(), ORG, at), { env: ENV });
  const events = writesTo(calls, "notification_events").filter((call) => call.method === "POST").map((call) => call.body as Row);
  const out = calls.filter((call) => call.kind === "outbound");
  return { calls, events, telegram: out.filter((call) => call.target.includes("telegram")).map((call) => String((call.body as Row | null)?.text ?? JSON.stringify(call.body))), mail: out.filter((call) => !call.target.includes("telegram")) };
}

async function runWatch(): Promise<void> {
  // The account's first phone ever is written down and nobody is told.
  const first = world([], [fact(OWN, iso(-MINUTE))]);
  const registered = await look(first);
  assert.deepEqual(first.tables.phoenix_crm_account_phones!.map((row) => [row.hr_id, row.install_id, row.status, row.source]), [[REP, OWN, "own", "first_phone"]]);
  assert.deepEqual([registered.events.length, first.tables.phoenix_crm_other_phone_visits!.length], [0, 0]);
  const asked = rpcCalls(registered.calls, "phoenix_crm_visit_phone_facts")[0]!.body as Row;
  assert.equal(asked.p_hr_id, REP, "one account is asked about");
  assert.equal(Date.parse(String(asked.p_to)) - Date.parse(String(asked.p_from)), 72 * 3_600_000 + 5 * MINUTE, "over three days, and a little ahead of this clock");

  // Their own phone again: its last day moves, its status is never written.
  const own = world([phoneRow(OWN)], [fact(OWN, iso(-MINUTE), { user_agent: IPHONE.replace("26.1", "26.2") })]);
  const quiet = await look(own);
  assert.deepEqual(quiet.events, []);
  assert.deepEqual([own.tables.phoenix_crm_account_phones![0]!.last_at, String(own.tables.phoenix_crm_account_phones![0]!.user_agent).includes("26.2")], [iso(-MINUTE), true]);
  for (const call of writesTo(quiet.calls, "phoenix_crm_account_phones")) assert.ok(!("status" in (call.body as Row)), "🔴 he may be answering on the page at this very moment");

  // An Android phone on an iPhone account: told once that day, again the next day, and to him alone.
  const scene = world([phoneRow(OWN)], [fact(STRANGE, iso(-3 * MINUTE), { user_agent: android(150), phone_model: "SM-A155F" })]);
  const phones = () => scene.tables.phoenix_crm_account_phones!;
  const visits = () => scene.tables.phoenix_crm_other_phone_visits!;
  const told = await look(scene);
  assert.deepEqual(told.events.map((event) => [event.employee_hr_id, event.event_type]), [["SA-0001", "visit_other_phone"]], "🔴 the Super Admin alone: not the manager, not the SFE Manager, not a test login, not the person");
  assert.deepEqual(told.mail, [], "🔴 never by email");
  assert.ok(!phoenixCrmChannels("visit_other_phone").includes("email"));
  const message = told.telegram.join("\n");
  assert.match(message, /Another phone: Test Rep/);
  assert.match(message, /Android phone SM-A155F, Chrome 150/);
  assert.match(message, /It is another make of phone\./);
  assert.match(message, /Their own: iPhone, Safari 26/);
  assert.match(message, /The visit was saved and counts\. Nobody else is told\./);
  assert.deepEqual(phones().map((row) => [row.install_id, row.status]), [[OWN, "own"], [STRANGE, "waiting"]]);
  assert.deepEqual(visits().map((row) => [row.reason, row.told_at]), [["another_make", NOW.toISOString()]]);

  scene.facts.push(fact(STRANGE, iso(20 * MINUTE), { user_agent: android(150) }));
  assert.deepEqual((await look(scene, new Date(NOW.getTime() + 21 * MINUTE))).events, [], "once a phone a day");
  assert.equal(visits().length, 2, "and every visit is kept");
  scene.facts.push(fact(STRANGE, iso(DAY), { user_agent: android(150) }));
  assert.equal((await look(scene, new Date(NOW.getTime() + DAY + MINUTE))).events.length, 1, "the next day it is news again, once, for the new visit only");

  // The proof comes a minute after the visit, and the next save finds it: what was quiet is told, once.
  const late = world([phoneRow(OWN), phoneRow(STRANGE, { status: "waiting", told_at: iso(-5 * DAY) })], [fact(STRANGE, iso(-60 * MINUTE))]);
  assert.deepEqual((await look(late)).events, [], "a number already asked about says nothing new by itself");
  Object.assign(late.facts[0]!, { other_at: iso(-59 * MINUTE), other_user_agent: IPHONE, other_same_line: false });
  const risen = await look(late, new Date(NOW.getTime() + MINUTE));
  assert.equal(risen.events.length, 1, "🔴 proof is news, whatever was said before");
  assert.match(risen.telegram.join("\n"), /was in use 60 seconds after, on another internet line/);
  assert.deepEqual((await look(late, new Date(NOW.getTime() + 2 * MINUTE))).events, [], "once a visit");
  assert.equal(late.tables.phoenix_crm_other_phone_visits![0]!.reason, "elsewhere");
  // And of a visit he was already told about as something weaker.
  const twice = world([phoneRow(OWN)], [fact(STRANGE, iso(-60 * MINUTE), { user_agent: android(150) })]);
  assert.equal((await look(twice)).events.length, 1);
  Object.assign(twice.facts[0]!, { other_at: iso(-59 * MINUTE), other_user_agent: IPHONE, other_same_line: false });
  assert.equal((await look(twice, new Date(NOW.getTime() + MINUTE))).events.length, 1, "🔴 told again when it turns into proof");
  assert.deepEqual((await look(twice, new Date(NOW.getTime() + 2 * MINUTE))).events, [], "and then no more");

  // A phone he refused: every visit after his answer, none from before it.
  const refused = world([phoneRow(OWN), phoneRow(STRANGE, { status: "not_own", decided_by_hr_id: "SA-0001", decided_at: iso(-30 * MINUTE), told_at: iso(-60 * MINUTE) })], [fact(STRANGE, iso(-60 * MINUTE)), fact(STRANGE, iso(-20 * MINUTE)), fact(STRANGE, iso(-10 * MINUTE))]);
  assert.equal((await look(refused)).events.length, 2);
  assert.deepEqual((await look(refused, new Date(NOW.getTime() + MINUTE))).events, []);
  const shared = world([phoneRow(OWN)], [fact(STRANGE, iso(-MINUTE), { owner_hr_id: OTHER })]);
  assert.match((await look(shared)).telegram.join("\n"), /It is the phone Test Colleague uses for their own visits\./);

  // A private window fills nobody's list.
  const often = world([phoneRow(OWN)], [fact(STRANGE, iso(-2 * MINUTE), { numbers_14d: 9, steady_14d: 0 }), fact(THIRD, iso(-MINUTE), { numbers_14d: 10, steady_14d: 0 })]);
  assert.deepEqual([(await look(often)).events.length, often.tables.phoenix_crm_account_phones!.length, often.tables.phoenix_crm_other_phone_visits!.length], [0, 1, 0]);

  // 🔴 What cannot be read is never "new", and nothing here ever throws into a save.
  for (const table of ["phoenix_crm_account_phones", "phoenix_crm_other_phone_visits"]) {
    const unread = world([phoneRow(OWN)], [fact(STRANGE, iso(-MINUTE), { user_agent: android(150) })]);
    unread.failReads = { [table]: { status: 500, body: { message: "down" } } };
    assert.deepEqual((await look(unread)).events, [], `${table} unread tells nobody`);
  }
  const broken = world([], []);
  broken.rpc = { phoenix_crm_visit_phone_facts: () => ({ status: 500, body: { message: "down" } }) };
  assert.deepEqual((await look(broken)).calls.filter((call) => call.kind === "write" && String(call.table).startsWith("phoenix_crm")), []);
}

async function runPageAndAnswer(): Promise<void> {
  const scene = world([phoneRow(OWN), phoneRow(STRANGE, { status: "waiting", user_agent: android(150), last_at: iso(-DAY) })], []);
  const detail = { customer_id: "c-1", list_type: "AM", user_agent: android(150), other_at: iso(-DAY + 5_000), other_user_agent: IPHONE, other_same_line: false };
  scene.tables.phoenix_crm_other_phone_visits = [1, 2, 3, 4].map((index) => ({ visit_id: `v-${index}`, hr_id: REP, install_id: STRANGE, at: iso(-DAY - index * MINUTE), reason: "elsewhere", detail, told_at: null }));
  scene.tables.phoenix_crm_other_phone_visits.push({ visit_id: "v-own", hr_id: REP, install_id: OWN, at: iso(-DAY), reason: "new_number", detail, told_at: null });
  const as = (hrId: string, isSuperAdmin = false) => ({ hrId, isSuperAdmin, org: ORG }) as unknown as PhoenixCrmViewer;
  const strangeId = String(phoneRow(STRANGE).id);
  await withPostgrestStandIn(scene, async (seen) => {
    for (const reader of ["DM-0007", "SF-0001", REP]) {
      await assert.rejects(() => loadAccountPhones(as(reader)), /Not found/, `🔴 his alone: ${reader}`);
      await assert.rejects(() => decideAccountPhone(as(reader), { phoneId: strangeId, status: "own" }), /Not found/);
    }
    assert.equal(seen.length, 0, "and refused before a row is read");

    const page = await loadAccountPhones(as("SA-0001", true));
    assert.deepEqual(page.waiting.map((row) => [row.person, row.phone, row.own, row.visits.length, row.more]), [["Test Rep", "Android phone, Chrome 150", "iPhone, Safari 26", 3, 1]]);
    assert.match(page.waiting[0]!.territory, /North 1/);
    assert.equal(page.waiting[0]!.visits[0]!.customer, "\u2068Hospital One\u2069 (AM)");
    assert.match(page.waiting[0]!.visits[0]!.why, /Another sign-in of this account \(iPhone, Safari 26\)/);
    assert.deepEqual(page.answered.map((row) => [row.status, row.visits.length]), [["own", 0]], "a phone he said is theirs has nothing left to explain");

    // A private window: a hundred numbers of their own are three rows.
    const many = Array.from({ length: 6 }, (_, index) => phoneRow(OWN, { id: `n-${index}`, install_id: `n-${index}`, last_at: iso(-(index + 3) * DAY) }));
    scene.tables.phoenix_crm_account_phones!.push(...many);
    assert.deepEqual((await loadAccountPhones(as("SA-0001", true))).answered.map((row) => row.id), [String(phoneRow(OWN).id), "n-0", "n-1"]);

    for (const bad of [{}, { phoneId: "x", status: "own" }, { phoneId: strangeId, status: "waiting" }]) await assert.rejects(() => decideAccountPhone(as("SA-0001", true), bad));
    await assert.rejects(() => decideAccountPhone(as("SA-0001", true), { phoneId: THIRD, status: "own" }), /no longer on the list/);
    assert.deepEqual(await decideAccountPhone(as("SA-0001", true), { phoneId: strangeId, status: "not_own" }), { phoneId: strangeId, status: "not_own" });
    const row = scene.tables.phoenix_crm_account_phones!.find((entry) => entry.id === strangeId)!;
    assert.deepEqual([row.status, row.decided_by_hr_id, typeof row.decided_at], ["not_own", "SA-0001", "string"]);
    assert.deepEqual((await loadAccountPhones(as("SA-0001", true))).waiting, []);
  });
}

async function runFirstList(): Promise<void> {
  const usage = (hrId: string, installId: string, visits: number, first: number, last: number, userAgent = IPHONE): Row => ({ hr_id: hrId, install_id: installId, visits, days: visits, first_at: iso(first * DAY), last_at: iso(last * DAY), user_agent: userAgent, phone_model: null });
  const scene = world([], [fact(OWN, iso(-3 * DAY)), fact(STRANGE, iso(-2 * DAY), { user_agent: android(150) })]);
  scene.rpc!.phoenix_crm_account_phone_use = () => [
    usage(REP, OWN, 90, -60, -1), usage(REP, STRANGE, 9, -20, -2, android(150)),
    usage(OTHER, STRANGE, 80, -50, -1, android(150)), usage("TEST-MR", THIRD, 5, -9, -1), usage("SA-0001", THIRD, 5, -9, -1),
  ];
  const run = async (apply: boolean) => {
    const lists: FirstList[] = [];
    const calls = await withPostgrestStandIn(scene, async () => void lists.push(await fileFirstPhoneList({ apply, now: NOW })));
    return { list: lists[0]!, writes: calls.filter((call) => call.kind === "write") };
  };
  const dry = await run(false);
  assert.deepEqual(dry.writes, [], "🔴 dry by default writes nothing");
  assert.deepEqual(dry.list.phones.map((phone) => [phone.hrId, phone.installId, phone.status]), [[REP, OWN, "own"], [REP, STRANGE, "waiting"], [OTHER, STRANGE, "own"]], "no test account and no administrator");
  assert.deepEqual(dry.list.visits.map((visit) => [visit.installId, visit.reason, visit.ownerHrId]), [[STRANGE, "another_person", OTHER]]);
  await run(true);
  assert.deepEqual(scene.tables.phoenix_crm_account_phones!.map((row) => [row.status, row.source, row.told_at]), [["own", "history", null], ["waiting", "history", NOW.toISOString()], ["own", "history", null]]);
  assert.deepEqual(scene.tables.phoenix_crm_other_phone_visits!.map((row) => row.told_at), [NOW.toISOString()], "🔴 what is already on file is never sent to him again");
  const again = await run(true);
  assert.deepEqual([again.list.phones.length, again.list.skipped], [0, 3], "a second run changes nothing");
}

function runWiring(): void {
  const code = (path: string) => stripComments(readFileSync(path, "utf8"));
  assert.match(code("src/lib/phoenix-crm/server/visits.ts"), /if \(!isTest && !viewer\.isSuperAdmin\) \{\s*await watchLocationPatterns\(viewer\.hrId\);\s*await watchVisitPhones\(viewer\.hrId, viewer\.org\);\s*\}/, "after the row is filed, and never for a test entry or his own desk");
  const provenance = code("src/lib/phoenix-crm/server/capture-provenance.ts");
  assert.match(provenance, /phone_model: await requestPhoneModel\(\)/);
  assert.match(provenance, /session_id: await requestSessionId\(\)/);
  assert.match(provenance, /return isUuid\(sid\) \? sid : null;/, "🔴 a sign-in of another shape would lose the whole row");
  assert.match(code("next.config.ts"), /key: "Accept-CH",\s*value: "Sec-CH-UA-Model"/);
  assert.match(code("app/api/activity/track/route.ts"), /const networkAddress = clientAddress\(request\);/);
  assert.match(code("src/lib/activity/service.ts"), /network_address: input\.networkAddress/);

  // The address a phone came from is where somebody lives: it never leaves the database.
  for (const path of ["src/lib/phoenix-crm/server/visit-phones.ts", "src/components/admin/account-phones-view.tsx"]) assert.doesNotMatch(code(path), /network_?address/i, "🔴 no address is read or drawn");
  assert.doesNotMatch(code("app/employee-portals/suspicious/page.tsx"), /phones/i, "🔴 and a manager's page never speaks of it");
  assert.match(code("app/(admin)/admin/phoenix-crm/suspicious/page.tsx"), /loadAccountPhones\(viewer\)[^]*<AccountPhonesView answered=\{phones\.answered\} waiting=\{phones\.waiting\} \/>/);
  const route = code("app/api/admin/phoenix-crm/account-phones/route.ts");
  assert.ok(route.indexOf("assertSameOriginMutation(request)") < route.indexOf('assertPermission(access, "phoenix_crm", "update")') && route.indexOf("await assertPermission(") < route.indexOf("await decideAccountPhone(viewer"), "the door, then the permission, then the answer");
}

export async function runPhoenixCrmVisitPhonesTests(): Promise<void> {
  runRules();
  await runWatch();
  await runPageAndAnswer();
  await runFirstList();
  runWiring();
}
