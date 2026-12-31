import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { phoenixCrmChannels } from "../src/lib/notifications/phoenix-crm-channel-guard.ts";
import { clearTelegramGovernanceCache } from "../src/lib/notifications/telegram-governance.ts";
import { fakeLocationNotice, splitMapLinks, type FakeLocationFacts } from "../src/lib/phoenix-crm/fake-location-notice.ts";
import { buildOrgIndex, type OrgSeat } from "../src/lib/phoenix-crm/scope.ts";
import type { PhoenixCrmViewer } from "../src/lib/phoenix-crm/server/access.ts";
import { startDay } from "../src/lib/phoenix-crm/server/day-start.ts";
import { refuseFakeLocation } from "../src/lib/phoenix-crm/server/fake-location.ts";
import { isOwnHomeLine, loadLocationPatterns, LOCATION_PATTERNS, PATTERN_TITLE, patternInWords, watchLocationPatterns } from "../src/lib/phoenix-crm/server/location-patterns.ts";
import { stripComments } from "./support/comment-strip.ts";
import { rpcCalls, withPostgrestStandIn, writesTo, type Row, type StandIn } from "./support/postgrest-stand-in.ts";

// ─────────────────────────────────────────────────────────────────────────────
// What several saves of one person say together about where the phone was (owner, 26 Dec 2026: "enhance detecting").
// The finding is a database function's; here is what Phoenix does with it: kept once, told to HR once, shown to HR alone,
// and never a cost to the person who pressed.
// ─────────────────────────────────────────────────────────────────────────────

const REP = "MR-0412";
const OTHER = "MR-0500";
const NOW = new Date("2026-12-26T12:00:00.000Z");
const DAY = 86_400_000;
const SEAT: OrgSeat = { seatId: "SEAT-R", parentSeatId: "SEAT-D", tier: "REP", path: ["SEAT-D", "SEAT-R"], occupantHrId: REP, lineCode: "AI", lineName: "Anti Infective", areaName: "North 1", regionName: "North", seatLabel: null };
const ORG = buildOrgIndex([SEAT, { ...SEAT, seatId: "SEAT-D", parentSeatId: null, tier: "DM", path: ["SEAT-D"], occupantHrId: "DM-0007" }]);

const HELD: Row = {
  rep_hr_id: REP, pattern: "held_point", other_hr_id: "", saves: 4, days: 2, first_at: "2026-12-24T09:00:00.000Z", last_at: "2026-12-26T11:55:00.000Z",
  detail: { examples: [{ at: "2026-12-26T11:55:00.000Z", minutes: 32, lat: 30.1, lon: 31.2, error: 5.5, error_before: 5, customer_id: "c-1", customer_before: "c-2" }] },
};
const HOME: Row = {
  rep_hr_id: REP, pattern: "home_line", other_hr_id: "", saves: 1, days: 1, first_at: "2026-12-25T08:00:00.000Z", last_at: "2026-12-26T08:00:00.000Z",
  detail: { farthest_metres: 33_175, examples: [{ at: "2026-12-26T08:00:00.000Z", before_at: "2026-12-25T08:00:00.000Z", metres: 33_175, kind: "day_start", kind_before: "visit", lat: 30.4, lon: 31.2, lat_before: 30.1, lon_before: 31.2, customer_id: null, customer_before: "c-1" }] },
};
const STYLES: Row = { rep_hr_id: REP, pattern: "two_number_styles", other_hr_id: "", saves: 54, days: 8, first_at: "2026-12-13T09:00:00.000Z", last_at: "2026-12-25T11:00:00.000Z", detail: { ordinary: 4, whole_errors: 54 } };
const SHARED: Row = { rep_hr_id: REP, pattern: "one_phone_two_people", other_hr_id: OTHER, saves: 10, days: 3, first_at: "2026-12-18T09:00:00.000Z", last_at: "2026-12-24T11:00:00.000Z", detail: { phones: 1 } };
const LONG: Row = { rep_hr_id: REP, pattern: "long_points", other_hr_id: "", saves: 3, days: 2, first_at: "2026-12-20T09:00:00.000Z", last_at: "2026-12-23T11:00:00.000Z", detail: { phones: 1 } };
const STILL: Row = { rep_hr_id: REP, pattern: "still_readings", other_hr_id: "", saves: 2, days: 2, first_at: "2026-12-21T09:00:00.000Z", last_at: "2026-12-22T11:00:00.000Z", detail: { readings: 46 } };
const HEIGHT: Row = {
  rep_hr_id: REP, pattern: "made_up_height", other_hr_id: "", saves: 1, days: 1, first_at: "2026-12-26T09:00:00.000Z", last_at: "2026-12-26T09:00:00.000Z",
  detail: { ordinary: 39, examples: [{ at: "2026-12-26T09:00:00.000Z", lat: 30.1, lon: 31.2, height: 101.73882365884, customer_id: "c-1" }] },
};
const GROUND: Row = {
  rep_hr_id: REP, pattern: "height_off_ground", other_hr_id: "", saves: 2, days: 1, first_at: "2026-12-26T07:00:00.000Z", last_at: "2026-12-26T08:30:00.000Z",
  detail: { farthest_metres: 75, examples: [
    { at: "2026-12-26T08:30:00.000Z", lat: 30.1, lon: 31.2, height: 102, off: 75, people: 2, customer_id: "c-1" },
    { at: "2026-12-26T07:00:00.000Z", lat: 30.2, lon: 31.2, height: -46, off: -73, people: 3, customer_id: "c-2" },
  ] },
};
/** The last file that writes the finder: every rule about it is read here. */
const FINDER = "supabase/migrations/20261231033059_phoenix_crm_height_check.sql";

const ENV = { APP_ENV: "production", EMAIL_NOTIFICATIONS_ENABLED: "true", NOTIFICATION_EMAIL_FROM: "Phoenix <phoenix@satopharma.com>", RESEND_API_KEY: "re_stand_in", TELEGRAM_BOT_TOKEN: "1:stand-in", NEXT_PUBLIC_APP_URL: "https://phoenix-hr.satopharma.com" };

function world(found: Row[]): StandIn & { found: Row[] } {
  const person = (hrId: string, name: string) => ({ hr_id: hrId, full_name: name, nickname: null, work_email: `${hrId.toLowerCase()}@satopharma.com`, status: "active" });
  const scene: StandIn & { found: Row[] } = {
    found,
    tables: {
      phoenix_crm_location_patterns: [],
      phoenix_crm_refused_readings: [],
      phoenix_crm_visits: [],
      phoenix_crm_places: [],
      phoenix_crm_day_starts: [],
      phoenix_crm_customers: [{ id: "c-1", name: "Doctor One", list_type: "PM" }, { id: "c-2", name: "Doctor Two", list_type: "AM" }],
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
    rpc: { phoenix_crm_find_location_patterns: () => scene.found },
    outbound: (seen) => (seen.target.includes("telegram") ? { status: 200, body: { ok: true, result: { message_id: 1 } } } : { status: 200, body: { id: "sent" } }),
  };
  return scene;
}

async function look(scene: StandIn, at: Date = NOW) {
  clearTelegramGovernanceCache();
  const calls = await withPostgrestStandIn(scene, async () => watchLocationPatterns(REP, at), { env: ENV });
  const events = writesTo(calls, "notification_events").filter((call) => call.method === "POST").map((call) => call.body as Row);
  const out = calls.filter((call) => call.kind === "outbound");
  return { calls, events, telegram: out.filter((call) => call.target.includes("telegram")).map((call) => JSON.stringify(call.body)), mail: out.filter((call) => !call.target.includes("telegram")) };
}

async function runWatch(): Promise<void> {
  const scene = world([HELD]);
  const kept = () => scene.tables.phoenix_crm_location_patterns!;

  const first = await look(scene);
  assert.deepEqual(rpcCalls(first.calls, "phoenix_crm_find_location_patterns").map((call) => call.body), [{ p_hr_id: REP }], "one person is asked about, over the function's own 14 days");
  assert.deepEqual(kept().map((row) => [row.rep_hr_id, row.pattern, row.saves, row.days]), [[REP, "held_point", 4, 2]]);
  assert.equal(kept()[0]!.told_at, NOW.toISOString());
  assert.deepEqual(first.events.map((event) => [event.employee_hr_id, event.event_type]), [["SA-0001", "location_pattern"]], "🔴 HR alone: not the manager, not the SFE Manager, not a test login, not the person");
  assert.equal(first.telegram.length > 0, true, "and it reaches his Telegram");
  assert.match(first.telegram.join("\n"), /One exact point at different customers: Test Rep/);
  assert.deepEqual(first.mail, [], "🔴 never by email");
  assert.ok(!phoenixCrmChannels("location_pattern").includes("email"));

  // The next visit finds the same thing: the counts move, nobody is told twice, and the first day stands.
  scene.found = [{ ...HELD, saves: 5, first_at: "2026-12-25T09:00:00.000Z", last_at: "2026-12-27T11:00:00.000Z" }];
  const again = await look(scene, new Date(NOW.getTime() + DAY));
  assert.deepEqual(again.events, [], "🔴 told once, not once a visit");
  assert.deepEqual(kept().map((row) => [row.saves, row.first_at, row.last_at]), [[5, HELD.first_at, "2026-12-27T11:00:00.000Z"]], "one row, with the latest counts and the very first day");

  // Back after more than 14 days without it: news again.
  scene.found = [{ ...HELD, first_at: "2027-01-12T09:00:00.000Z", last_at: "2027-01-13T09:00:00.000Z" }];
  assert.equal((await look(scene, new Date("2027-01-13T09:01:00.000Z"))).events.length, 1, "it went away and came back");

  // A second pattern of the same person is its own news.
  scene.found = [{ ...HELD, last_at: "2027-01-13T10:00:00.000Z" }, STYLES];
  assert.deepEqual((await look(scene, new Date("2027-01-13T10:01:00.000Z"))).events.map((event) => /two ways of writing/.test(JSON.stringify(event))), [true]);

  // A height is the same kind of news, by the same road: to HR alone, once each, and never by email.
  const heights = world([HEIGHT, GROUND]);
  const told = await look(heights);
  assert.deepEqual(told.events.map((event) => [event.employee_hr_id, event.event_type]), [["SA-0001", "location_pattern"], ["SA-0001", "location_pattern"]]);
  assert.match(told.telegram.join("\n"), /One phone, two ways of writing a height: Test Rep/);
  assert.match(told.telegram.join("\n"), /A height that does not match the ground: Test Rep/);
  assert.deepEqual(told.mail, []);
  assert.deepEqual((await look(heights, new Date(NOW.getTime() + 60_000))).events, [], "told once");

  // Filed by hand and marked as told: the first fill sends nothing.
  const filled = world([HELD]);
  filled.tables.phoenix_crm_location_patterns = [{ ...HELD, id: "p-1", told_at: "2026-12-26T10:00:00.000Z" }];
  assert.deepEqual((await look(filled)).events, []);

  // 🔴 What cannot be read is never "new", and nothing here ever throws into a save.
  const unread = world([HELD]);
  unread.failReads = { phoenix_crm_location_patterns: { status: 500, body: { message: "down" } } };
  assert.deepEqual((await look(unread)).events, [], "an unread list tells nobody");
  const broken = world([HELD]);
  broken.rpc = { phoenix_crm_find_location_patterns: () => ({ status: 500, body: { message: "down" } }) };
  assert.deepEqual((await look(broken)).events, []);
  const none = world([{ ...HELD, pattern: "made_up" }]);
  assert.deepEqual((await look(none)).calls.filter((call) => call.kind === "write"), [], "a pattern this code does not know is left alone");
}

async function runPage(): Promise<void> {
  const scene = world([]);
  scene.tables.phoenix_crm_location_patterns = [HELD, HOME, STYLES, SHARED].map((row, index) => ({ ...row, id: `p-${index}`, told_at: null }));
  const as = (hrId: string, isSuperAdmin = false) => ({ hrId, isSuperAdmin, org: ORG }) as unknown as PhoenixCrmViewer;
  await withPostgrestStandIn(scene, async () => {
    for (const reader of ["DM-0007", "SF-0001", REP]) await assert.rejects(() => loadLocationPatterns(as(reader)), /Not found/, `🔴 HR's alone: ${reader}`);
    const rows = await loadLocationPatterns(as("SA-0001", true));
    assert.deepEqual(rows.map((row) => row.title), [PATTERN_TITLE.held_point, PATTERN_TITLE.home_line, PATTERN_TITLE.two_number_styles, PATTERN_TITLE.one_phone_two_people], "the latest first");
    assert.equal(rows[0]!.person, "Test Rep");
    assert.match(rows[0]!.territory, /North 1/);
    // Each customer's name keeps its own direction (U+2068 … U+2069): without it "12.4 km" jumped to the other side of an Arabic one.
    assert.match(rows[0]!.examples[0]!, /^26 Dec 2026, 01:55 PM: \u2068Doctor One\u2069, 32 minutes after \u2068Doctor Two\u2069\. The same point, with an error of 5 m and then 5\.5 m\. https/);
    assert.match(rows[1]!.examples[0]!, /\u2068Doctor One\u2069\. https\S+ Then 26 Dec 2026, 10:00 AM: “I started working”, 33\.2 km away\. https/);
    assert.equal(splitMapLinks(rows[1]!.examples[0]!).filter((part) => part.isMap).length, 2, "both ends open on a map");
    assert.deepEqual([rows[2]!.examples, rows[3]!.examples], [[], []]);
    assert.match(rows[3]!.said, /the phone Test Colleague uses/);
    assert.match(rows[0]!.seen, /on 2 of them\. First seen 24 Dec 2026/);
  });
  const heights = world([]);
  heights.tables.phoenix_crm_location_patterns = [HEIGHT, GROUND].map((row, index) => ({ ...row, id: `h-${index}`, told_at: null }));
  await withPostgrestStandIn(heights, async () => {
    const [written, ground] = await loadLocationPatterns(as("SA-0001", true));
    assert.match(written!.examples[0]!, /^26 Dec 2026, 11:00 AM: \u2068Doctor One\u2069\. The phone gave a height of 101\.73882365884 m\. https/, "the figure as the phone wrote it: its length is the evidence");
    assert.match(ground!.examples[0]!, /\u2068Doctor One\u2069\. The phone gave a height of 102 m, 75 m above what the phones of 2 other people read nearby\. https/);
    assert.match(ground!.examples[1]!, /\u2068Doctor Two\u2069\. The phone gave a height of -46 m, 73 m below what the phones of 3 other people read nearby\. https/);
  });
  // The address a save came from is where somebody lives: it is never printed, on the page or in a message.
  const source = stripComments(readFileSync("src/lib/phoenix-crm/server/location-patterns.ts", "utf8"));
  assert.doesNotMatch(source, /network_address/, "🔴 no address leaves the database");
  assert.doesNotMatch(readFileSync("app/employee-portals/suspicious/page.tsx", "utf8"), /pattern/i, "🔴 and a manager's page never speaks of it");
  assert.match(stripComments(readFileSync("app/(admin)/admin/phoenix-crm/suspicious/page.tsx", "utf8")), /loadLocationPatterns\(viewer\)[^]*<LocationPatternsView rows=\{patterns\} \/>/);
}

function runWords(): void {
  const said = (row: Row, other = "") => patternInWords({ pattern: row.pattern as (typeof LOCATION_PATTERNS)[number], saves: Number(row.saves), detail: row.detail as Row }, other);
  assert.match(said(HOME), /^1 save came through .* 33\.2 km at the most\./);
  assert.match(said({ ...HOME, saves: 3 }), /^3 saves came/);
  assert.match(said(HELD), /^4 times the phone/);
  assert.match(said(STYLES), /^54 visits carry .*, and 4 from the same phone carry an ordinary one\./);
  assert.match(said(SHARED), /borrowed phone/, "the honest explanation stands beside the count");
  assert.match(said(LONG), /^3 visits carry .* more decimals than Android writes.*ask to see the phone first\.$/);
  assert.match(said({ ...LONG, saves: 1 }), /^1 visit carries /);
  assert.match(said(STILL), /^2 visits were saved from a phone that gave one single point in up to 46 readings/);
  assert.match(said(HEIGHT), /^1 visit carries a height written more finely than Android writes one, and 39 from the same phone carry an ordinary one\..*ask to see this one first\.$/);
  assert.match(said(GROUND), /^2 visits give a height far from the ground there, 75 m off at the most\..*a question to ask first\.$/);
  for (const row of [HOME, HELD, STYLES, SHARED, LONG, STILL, HEIGHT, GROUND]) assert.doesNotMatch(said(row, "Test Colleague"), /\b(lied|cheat|fraud|guilty|faked)\b/i, "it speaks about the phone, never about the person");
  for (const pattern of LOCATION_PATTERNS) {
    const check = /pattern_check\s+check \(([^;]*)\);/.exec(readFileSync(FINDER, "utf8"))![1]!;
    assert.match(check, new RegExp(`'${pattern}'`), `the table takes ${pattern}`);
  }
}

/** A blocked try says when the phone was at home, to HR alone, and a start of work is looked at after it is saved. */
async function runSaves(): Promise<void> {
  const facts: FakeLocationFacts = {
    subjectKind: "visit", person: "Test Rep", territory: "North 1", manager: null, customer: "Doctor One", customerList: "PM", visitKind: "single", companions: [], products: [], comment: null, at: "26 December 2026, 1:00 PM",
    lat: 30.1, lon: 31.2, accuracyMeters: 0, marks: null, metresFromPlace: 4, phone: null, fromHome: true, lastOrdinary: null, attempt: null, app: null, toldManagers: [], reasons: ["Because."],
  };
  const lineIn = (reader: "hr" | "manager", over: Partial<FakeLocationFacts> = {}) => fakeLocationNotice({ ...facts, ...over }, reader).rows.some((row) => row.label === "Internet line");
  assert.equal(lineIn("hr"), true);
  assert.equal(lineIn("manager"), false, "🔴 where he lives is not his manager's to read");
  assert.equal(lineIn("hr", { fromHome: false }), false, "and it is said only when it is known");

  await withPostgrestStandIn({ tables: {}, rpc: { phoenix_crm_is_home_line: (args) => args.p_hr_id === REP && args.p_address === "203.0.113.7" } }, async () => {
    assert.equal(await isOwnHomeLine(REP.toLowerCase(), "203.0.113.7"), true);
    assert.equal(await isOwnHomeLine(OTHER, "203.0.113.7"), false);
  });
  await withPostgrestStandIn({ tables: {}, rpc: { phoenix_crm_is_home_line: () => ({ status: 500, body: { message: "down" } }) } }, async () => {
    assert.equal(await isOwnHomeLine(REP, "203.0.113.7"), false, "an unread answer says nothing");
  });

  // Outside a request there is no address, so the refusal is filed as before with none, and no home line is claimed.
  const refused = world([]);
  await withPostgrestStandIn(refused, async (seen) => {
    await assert.rejects(() => refuseFakeLocation({ subjectKind: "visit", raw: { accuracyMeters: 0 }, fix: { lat: 30.1, lon: 31.2, deviceMocked: null, readerReplaced: false }, org: ORG, seat: ORG.seats.get("SEAT-R")!, senderHrId: REP, isTest: false, customerId: "c-1" }, undefined, NOW));
    assert.equal(refused.tables.phoenix_crm_refused_readings![0]!.network_address, null);
    assert.equal(rpcCalls(seen, "phoenix_crm_is_home_line").length, 0);
  });

  const viewer = { hrId: REP, isSuperAdmin: false, isTestPersona: false, canCreate: true, org: ORG, visitDay: "2026-12-26", ownTerritories: [ORG.seats.get("SEAT-R")!], waitingTerritories: [], scopeTerritories: [ORG.seats.get("SEAT-R")!], waitingScopeTerritories: [] } as unknown as PhoenixCrmViewer;
  for (const [created, looks] of [[true, 1], [false, 0]] as const) {
    const start = world([]);
    start.rpc = { ...start.rpc, phoenix_crm_start_day: () => ({ created, day_start: { id: "d-1", started_at: NOW.toISOString(), planned_am_minute: null } }) };
    clearTelegramGovernanceCache();
    const calls = await withPostgrestStandIn(start, async () => void (await startDay(viewer, { seatId: "SEAT-R", lat: 30.1, lon: 31.2, accuracyMeters: 6.4 })), { env: ENV });
    assert.equal(rpcCalls(calls, "phoenix_crm_find_location_patterns").length, looks, created ? "a start of work is looked at" : "a second press is not a second start");
  }

  // The visit's own save: the address first, then the look, because the look reads the row just filed.
  const visits = stripComments(readFileSync("src/lib/phoenix-crm/server/visits.ts", "utf8"));
  assert.match(visits, /await recordCaptureProvenance\(\{[^]*?\}\);\s*if \(!isTest && !viewer\.isSuperAdmin\) \{\s*await watchLocationPatterns\(viewer\.hrId\);/);
  const provenance = stripComments(readFileSync("src/lib/phoenix-crm/server/capture-provenance.ts", "utf8"));
  assert.match(provenance, /return clientAddress\(\{ headers: await headers\(\) \}\)/, "🔴 the edge's own answer, never a header the caller can write");
  assert.match(provenance, /network_address: await requestAddress\(\)/);

  // 🔴 A visit kept on the phone without signal arrives later, often from home, with a position taken at the clinic.
  const finder = readFileSync(FINDER, "utf8");
  assert.match(finder, /coalesce\(c\.queued_seconds, 0\) > 120 or coalesce\(c\.fix_age_seconds, 0\) > 120 as read_earlier/);
  assert.match(finder, /'visit'::text as kind from v where v\.a < 100 and not v\.read_earlier/);
  // A visit HR already left out of the figures is settled: it is never news a second time.
  assert.equal((finder.match(/and not v\.left_out/g) ?? []).length, 4, "long points, still readings and both heights");
  assert.equal((finder.match(/not exists \(select 1 from public\.phoenix_crm_visits_left_out l where l\.visit_id = x\.id\)/g) ?? []).length, 2, "nor is a made-up height ever the ground others are measured against");
  // 🔴 A Huawei writes every height finely and honestly, and a new one may call itself plain Android: only a phone that also writes
  // ordinary ones is named. An iPhone is on another level and never asked how it writes.
  assert.match(finder, /'\(HMSCore\|Huawei\|Harmony\)' or abs\(p_height\) > 1e6 then null/);
  assert.match(finder, /not public\.phoenix_crm_is_free_height\(v\.height\)\s+group by v\.phone having count\(\*\) >= 3/);
  assert.match(finder, /from v join ordinary_height own on own\.phone = v\.phone/);
  assert.match(finder, /where v\.a < 1000 and not v\.left_out and public\.phoenix_crm_is_android_chrome\(v\.ua\) and public\.phoenix_crm_is_free_height\(v\.height\)/);
  // A height the phone itself is unsure of is neither judged nor ground, and nor is a made-up one of somebody else's.
  assert.match(finder, /from v where v\.a < 50 and not v\.left_out and v\.level_height is not null and v\.height_error <= 30/);
  assert.match(finder, /'altitudeAccuracy'\)::double precision, 0\) <= 30/);
  assert.match(finder, /and not \(public\.phoenix_crm_is_android_chrome\(c\.user_agent\) and public\.phoenix_crm_is_free_height\(/);
  // 🔴 The ground is other people's phones, never his own, and one odd reading or one tall building is not news.
  assert.match(finder, /where e\.p <> v\.p and e\.level_height is not null/);
  assert.match(finder, /near\.n >= 3 and near\.people >= 2 and abs\(v\.level_height - near\.middle\) > 60 and near\.nearest > 45/);
  assert.match(finder, /from off_ground g group by g\.p having count\(\*\) >= 2 and count\(distinct g\.customer_id\) >= 2/);
  assert.match(finder, /interval '3 days'[^]*?\) < 8\s+union all\s+select g\.p, 'height_off_ground'/, "🔴 when many people's phones write so at once it is Google's change, and nobody's news");
  assert.equal((finder.match(/public\.phoenix_crm_is_fine_error\(\(c\.reading_marks->>'accuracy'\)::double precision\)/g) ?? []).length, 1, "a made-up error counts beside a made-up place in the pattern");
  const door = readFileSync("supabase/migrations/20261226184317_phoenix_crm_long_points.sql", "utf8").split("function public.phoenix_crm_find_location_patterns(")[0]!;
  assert.equal((door.match(/public\.phoenix_crm_is_fine_error\(\(c\.reading_marks->>'accuracy'\)::double precision\)/g) ?? []).length, 2, "and in both counts at the door");
  assert.match(stripComments(readFileSync("src/lib/phoenix-crm/server/fake-location.ts", "utf8")), /networkAddress && \(capture\.queuedSeconds \?\? 0\) <= 120 \? isOwnHomeLine\(/);
}

export async function runPhoenixCrmLocationPatternsTests(): Promise<void> {
  runWords();
  await runWatch();
  await runPage();
  await runSaves();
}
