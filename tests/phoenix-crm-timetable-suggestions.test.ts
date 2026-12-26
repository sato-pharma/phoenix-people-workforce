import assert from "node:assert/strict";

import type { PhoenixCrmViewer } from "../src/lib/phoenix-crm/server/access.ts";
import { loadPhoenixCrmOrg } from "../src/lib/phoenix-crm/server/org.ts";
import { forgetPhoenixCrmConfig } from "../src/lib/phoenix-crm/server/settings.ts";
import { answerTimetableSuggestion, countTimetableSuggestions, loadTimetableSuggestions, readSuggestionHours } from "../src/lib/phoenix-crm/server/timetable-suggestions.ts";
import { HOURS_NOT_READ, hoursFromReading, planTimetableSuggestions, storedSuggestionHours, suggestionKey, type SuggestionInput } from "../src/lib/phoenix-crm/timetable-suggestions.ts";
import { rpcCalls, withPostgrestStandIn, writesTo, writtenRow, type Row, type Seen, type StandIn } from "./support/postgrest-stand-in.ts";

/**
 * Phoenix CRM — "Named on a timetable" on Place checks (owner, 27 Dec 2026, "Build it"): the customers still
 * waiting whom their own building's timetable already names.
 *
 * 1. The rule: two words or more, the building of the same list, a photo that is evidence, a line nobody seated
 *    there holds, and never a pair answered "Not this customer".
 * 2. The hours: a day with no hour is given none, and hours that do not hold together are dropped.
 * 3. The list on the server: the Super Admin's alone, without a customer who holds a place, waits to be dropped
 *    or has a held name, and without an older photo of the building.
 * 4. The answer: "Validate" writes the hours by his id, seats him and has him approved, in that order; it writes
 *    nothing when the pair has gone; "Not this customer" keeps one row and takes it back.
 *
 * Break direction: drop the seated check in `planTimetableSuggestions` and "a line already his" fails; drop the
 * `boardOf` comparison in the loader and "an older photo" fails; drop the fresh read in `suggestionPressed` and
 * "the pair has gone" fails; swap the hours and the seating and the order case fails.
 */

const SEAT = "SEAT-TS-NASR";
const OTHER_SEAT = "SEAT-TS-HELIO";
const REP = "TS-REP-1";
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const BUILDING = id(900);
const BOARD = "ts/board.jpg";
const PAGE = "ts/page-2.jpg";

// ── 1. The rule ─────────────────────────────────────────────────────────────────────────────────────

const input = (over: Partial<SuggestionInput> = {}): SuggestionInput => ({
  buildings: [{ boardPath: BOARD, id: "b1", seatId: "s1" }],
  dismissed: new Set(),
  readings: [{ names: ["د. سامر نبيل فؤاد"], path: BOARD, problem: null, sharedPlaceId: "b1" }],
  seated: new Map(),
  waiting: [{ id: "c1", name: "سامر نبيل فؤاد", seatId: "s1" }],
  ...over,
});
const reading = (names: string[], problem: string | null = null) => [{ names, path: BOARD, problem, sharedPlaceId: "b1" }];
const foundIn = (over: Partial<SuggestionInput>) => planTimetableSuggestions(input(over)).map((row) => row.customerId);

function theRule(): void {
  const [plain] = planTimetableSuggestions(input());
  assert.equal(plain.customerId, "c1");
  assert.equal(plain.whole, true, "every word of the name is on the timetable");
  assert.equal(plain.photoPath, BOARD);
  assert.equal(plain.photoUnsure, false);

  assert.equal(planTimetableSuggestions(input({ readings: reading(["د. سامر نبيل"]) }))[0].whole, false, "part of the name is said to be part");
  assert.deepEqual(foundIn({ readings: reading(["د. سامر"]) }), [], "one word names nobody");
  assert.deepEqual(foundIn({ waiting: [{ id: "c1", name: "سامر نبيل فؤاد", seatId: "s2" }] }), [], "a building of another list");
  assert.deepEqual(foundIn({ readings: reading(["د. سامر نبيل فؤاد"], "on_a_screen") }), [], "a photo of a screen is no evidence");
  assert.deepEqual(foundIn({ readings: reading(["د. سامر نبيل فؤاد"], "not_a_timetable") }), [], "a photo that is not a timetable is no evidence");
  assert.deepEqual(foundIn({ seated: new Map([["b1", ["سامر نبيل فؤاد حسن"]]]) }), [], "a line already his: somebody seated there holds it");
  assert.deepEqual(foundIn({ dismissed: new Set([suggestionKey("c1", "b1")]) }), [], "answered Not this customer");
  assert.deepEqual(foundIn({ dismissed: new Set([suggestionKey("c1", "b2")]) }), ["c1"], "the answer was about another building");

  const two = planTimetableSuggestions(
    input({ readings: reading(["د. سامر نبيل"]), waiting: [{ id: "c1", name: "سامر نبيل فؤاد", seatId: "s1" }, { id: "c2", name: "سامر نبيل حسني", seatId: "s1" }] }),
  );
  assert.deepEqual(two.map((row) => row.sharedWith), [["سامر نبيل حسني"], ["سامر نبيل فؤاد"]], "one line, two waiting customers: each card names the other");

  const twice = planTimetableSuggestions(input({ readings: reading(["د. سامر نبيل", "د. سامر نبيل فؤاد"]) }));
  assert.deepEqual(twice.map((row) => row.nameOnBoard), ["د. سامر نبيل فؤاد"], "named twice: the fuller line is shown, once");
}

// ── 2. The hours ────────────────────────────────────────────────────────────────────────────────────

function theHours(): void {
  const read = hoursFromReading({ half_of_day_written: true, days: [{ day: "sat", sittings: [{ start: "18:00", end: "20:00" }, { start: "18:00", end: null }] }, { day: "mon", sittings: [{ start: null, end: null }] }, { day: "tue", sittings: [] }] });
  assert.deepEqual(read.timings.map((timing) => [timing.weekday, timing.startMinute, timing.endMinute]), [[6, 18 * 60, 20 * 60]], "the same sitting read twice is one");
  assert.deepEqual(read.daysWithoutHour, [1], "a day with no hour is given none");
  assert.match(read.note ?? "", /Monday with no hour/);

  assert.match(hoursFromReading({ half_of_day_written: false, days: [{ day: "sun", sittings: [{ start: "19:00", end: null }] }] }).note ?? "", /morning or evening/);
  assert.deepEqual(hoursFromReading({ half_of_day_written: true, days: [{ day: "sun", sittings: [{ start: "20:00", end: "18:00" }] }] }).timings, [], "an end before its start drops the hours whole");
  const twice = hoursFromReading({ half_of_day_written: true, days: [{ day: "sat", sittings: [{ start: "11:00", end: "13:00" }, { start: "22:00", end: null }] }] });
  assert.deepEqual(twice.timings.map((timing) => timing.startMinute), [11 * 60, 22 * 60], "two sittings on one day are both kept");
  // Two people of one name on one day (27 Dec 2026, a dermatologist at 6 and a surgeon at 6.30): neither hour is chosen for him.
  const clash = hoursFromReading({ half_of_day_written: true, days: [{ day: "sat", sittings: [{ start: "18:00", end: null }, { start: "18:30", end: null }] }] });
  assert.deepEqual(clash.timings, []);
  assert.match(clash.note ?? "", /do not fit together/);
  assert.match(hoursFromReading({ half_of_day_written: false, days: [] }).note ?? "", /shows no hours beside this name/);
  assert.equal(hoursFromReading(null).note, HOURS_NOT_READ);
  assert.equal(storedSuggestionHours({ timings: "x" }), null, "a row this code cannot use is read again");
}

// ── 3 and 4. The list and the answer, on the real server code ───────────────────────────────────────

const seatRow = (seatId: string, occupant: string): Row => ({
  seat_id: seatId, parent_seat_id: null, seat_tier: "REP", path: [seatId], occupant_hr_id: occupant, line_code: "PED", line_name: "Pedia", area_code: "CA1", area_name: "Cairo 1",
  region_code: "CA", region_name: "Cairo", seat_label: seatId, is_other_pseudo_dm: false,
});
const customer = (n: number, name: string, over: Row = {}): Row => ({
  id: id(n), seat_id: SEAT, line_code: "PED", list_type: "PM", name, speciality: null, customer_type: null, grade: "A", status: "pending", is_test: false, full_name_held: null, ...over,
});
/** A place as the loader's aliases hand it over. */
const place = (n: number, customerId: string, over: Row = {}): Row => ({
  id: id(n), customer_id: customerId, seat_id: SEAT, shared_place_id: BUILDING, status: "active", is_test: false, photo_path: BOARD, names: [], problem: null, pages: null, schedule_check: {}, ...over,
});
const SEATED = customer(1, "منى رأفت شوقي", { status: "active" });
const WAITING = customer(2, "سامر نبيل فؤاد");

const world = (tables: Record<string, Row[]> = {}, rpc: StandIn["rpc"] = {}): StandIn => ({
  rpc: {
    phoenix_crm_customer_merged_away: () => false,
    phoenix_crm_load_list_customers: () => ({ hours_set: [{ customer_id: WAITING.id }], hours_skipped: [] }),
    phoenix_crm_seat_waiting_customers_in_venue: () => ({ seated: [{ customer_id: WAITING.id, customer_name: WAITING.name, place_id: id(500) }], shared_place_name: "Test Clinics" }),
    phoenix_crm_settle_venue_timetable: () => ({ held: [], validated: [id(500)] }),
    ...rpc,
  },
  tables: {
    au_v_org_tree: [seatRow(SEAT, REP), seatRow(OTHER_SEAT, "TS-REP-2")],
    employees: [], in_app_notifications: [], phoenix_crm_line_rollout: [], phoenix_crm_list_events: [], phoenix_crm_list_requests: [], phoenix_crm_photo_uploads: [],
    phoenix_crm_ramadan_overrides: [], phoenix_crm_settings: [], phoenix_crm_timetable_pages: [], phoenix_crm_timetable_suggestions: [], phoenix_crm_validation_reviews: [], phoenix_crm_visits: [],
    phoenix_crm_customers: [SEATED, WAITING],
    phoenix_crm_places: [place(100, String(SEATED.id), { names: ["د. منى رأفت شوقي", "د. سامر نبيل فؤاد"] })],
    phoenix_crm_shared_places: [
      { id: BUILDING, seat_id: SEAT, name: "Test Clinics", kind: "polyclinic", lat: 30.05, lon: 31.23, status: "active", is_test: false, schedule_photo_path: BOARD, schedule_photo_captured_at: "2026-12-01T10:00:00+00:00", photo_path: "ts/door.jpg" },
    ],
    ...tables,
  },
});
const run = (standIn: StandIn, body: (seen: Seen[]) => Promise<void>) => withPostgrestStandIn(structuredCloneTables(standIn), body, { resets: [forgetPhoenixCrmConfig] });
const structuredCloneTables = (standIn: StandIn): StandIn => ({ ...standIn, tables: structuredClone(standIn.tables) });

async function viewerOf(over: Partial<PhoenixCrmViewer> = {}): Promise<PhoenixCrmViewer> {
  const org = await loadPhoenixCrmOrg();
  const seats = [org.seats.get(SEAT)!, org.seats.get(OTHER_SEAT)!];
  return {
    hrId: "B-10", role: "Super Admin", access: {}, isSuperAdmin: true, isSfeManager: false, isTestPersona: false, canCreate: true, canApprove: true, canUpdate: true, org,
    config: { settings: {} }, cairoToday: "2026-12-27", visitDay: "2026-12-27", openLines: new Set(["PED"]), ownTerritories: [], waitingTerritories: [],
    scopeTerritories: seats, waitingScopeTerritories: [], managerSeats: [], ...over,
  } as unknown as PhoenixCrmViewer;
}

async function namesListed(tables: Record<string, Row[]>): Promise<string[]> {
  let listed: string[] = [];
  await run(world(tables), async () => {
    listed = (await loadTimetableSuggestions(await viewerOf())).rows.map((row) => row.name);
  });
  return listed;
}

async function theList(): Promise<void> {
  const visit = (n: number, lat: number): Row => ({ id: id(n), customer_id: WAITING.id, is_test: false, archived_at: null, lat, lon: 31.23 });
  await run(world({ phoenix_crm_visits: [visit(300, 30.05), visit(301, 30.5)] }), async (seen) => {
    const { rows } = await loadTimetableSuggestions(await viewerOf());
    assert.equal(rows.length, 1);
    assert.equal(rows[0].name, WAITING.name);
    assert.equal(rows[0].buildingName, "Test Clinics");
    assert.deepEqual([rows[0].visits, rows[0].visitsHere], [2, 1], "one visit at the building, one far away");
    assert.equal(rows[0].hours, null, "nobody has read the hours yet");
    assert.equal(seen.filter((entry) => entry.kind === "write").length, 0, "opening the list writes nothing");
    assert.equal(await countTimetableSuggestions(await viewerOf()), 1, "the tab's number is the list's");
  });

  for (const over of [{ isSuperAdmin: false, isSfeManager: true }, { isTestPersona: true }] as Partial<PhoenixCrmViewer>[]) {
    await run(world(), async (seen) => {
      const viewer = await viewerOf(over);
      const before = seen.length;
      await assert.rejects(loadTimetableSuggestions(viewer), /Only the Super Admin/);
      await assert.rejects(readSuggestionHours(viewer, { customerId: WAITING.id, sharedPlaceId: BUILDING }), /Only the Super Admin/);
      await assert.rejects(answerTimetableSuggestion(viewer, { answer: "not_him", customerId: WAITING.id, sharedPlaceId: BUILDING }), /Only the Super Admin/);
      assert.equal(await countTimetableSuggestions(viewer), null);
      assert.equal(seen.length, before, "refused before a row is read");
    });
  }

  const seatedPlace = place(100, String(SEATED.id), { names: ["د. سامر نبيل فؤاد"] });
  assert.deepEqual(await namesListed({ phoenix_crm_places: [seatedPlace, place(101, String(WAITING.id), { names: null, photo_path: "ts/own.jpg", shared_place_id: null })] }), [], "he holds a place of his own");
  assert.deepEqual(await namesListed({ phoenix_crm_list_requests: [{ id: id(700), customer_id: WAITING.id, kind: "drop", status: "pending" }] }), [], "somebody asked to take him off the list");
  assert.deepEqual(await namesListed({ phoenix_crm_customers: [SEATED, { ...WAITING, full_name_held: "سامر نبيل" }] }), [], "his full name is held on its own tab");
  assert.deepEqual(await namesListed({ phoenix_crm_customers: [SEATED, { ...WAITING, is_test: true }] }), [], "a test row");
  assert.deepEqual(await namesListed({ phoenix_crm_places: [{ ...seatedPlace, photo_path: "ts/older.jpg" }] }), [], "an older photo of the building");

  // Rejected in this building: he comes back only on a photo taken since (27 Dec 2026, a customer the owner had rejected was offered again).
  const refusedSeat = place(102, String(WAITING.id), { status: "retired" });
  const rejection = { id: id(800), place_id: id(102), status: "rejected", decided_at: "2026-12-05T10:00:00+00:00" };
  const sinceThen = { photo_path: PAGE, first_photo_path: BOARD, shared_place_id: BUILDING, added_at: "2026-12-06T10:00:00+00:00", names: ["د. سامر نبيل فؤاد"], problem: null, reading: {} };
  assert.deepEqual(await namesListed({ phoenix_crm_places: [seatedPlace, refusedSeat], phoenix_crm_validation_reviews: [rejection] }), [], "rejected here, and no newer photo");
  assert.deepEqual(await namesListed({ phoenix_crm_places: [seatedPlace, refusedSeat], phoenix_crm_timetable_pages: [sinceThen], phoenix_crm_validation_reviews: [rejection] }), [WAITING.name], "a photo taken since names him");
  assert.deepEqual(await namesListed({ phoenix_crm_places: [seatedPlace, { ...refusedSeat, shared_place_id: id(901) }], phoenix_crm_validation_reviews: [rejection] }), [WAITING.name], "rejected in another building");

  // An added photo that was read speaks for itself; one that was not leaves the photo unsure, and the card shows both.
  const page = (names: string[] | null): Row => ({ photo_path: PAGE, first_photo_path: BOARD, shared_place_id: BUILDING, added_at: "2026-12-02T10:00:00+00:00", names, problem: null, reading: {} });
  const merged = { ...seatedPlace, pages: 2 };
  await run(world({ phoenix_crm_places: [merged], phoenix_crm_timetable_pages: [page(["د. سامر نبيل فؤاد"])] }), async () => {
    const [row] = (await loadTimetableSuggestions(await viewerOf())).rows;
    assert.deepEqual([row.photoPath, row.otherPhotos], [PAGE, []], "the photo that writes the name is the one shown");
  });
  await run(world({ phoenix_crm_places: [merged], phoenix_crm_timetable_pages: [page(null)] }), async () => {
    const [row] = (await loadTimetableSuggestions(await viewerOf())).rows;
    assert.deepEqual([row.photoPath, row.otherPhotos], [BOARD, [PAGE]], "which photo writes the name is not known, so every photo is shown");
  });
}

const TIMINGS = [{ end: "20:00", season: "normal", start: "18:00", weekday: 6 }];
const PAIR = { customerId: WAITING.id, sharedPlaceId: BUILDING };

async function theAnswer(): Promise<void> {
  await run(world(), async (seen) => {
    const saved = await answerTimetableSuggestion(await viewerOf(), { ...PAIR, answer: "validate", timings: TIMINGS });
    assert.deepEqual(saved, { answer: "validate", validated: true });
    const order = seen.filter((entry) => entry.kind === "rpc").map((entry) => entry.rpc);
    const at = (name: string) => order.indexOf(name);
    assert.ok(at("phoenix_crm_load_list_customers") >= 0, "the hours are saved");
    assert.ok(at("phoenix_crm_load_list_customers") < at("phoenix_crm_seat_waiting_customers_in_venue"), "before he is seated: a seated customer's hours are never rewritten");
    const [load] = rpcCalls(seen, "phoenix_crm_load_list_customers");
    const { p } = load.body as { p: Row };
    assert.deepEqual(p.customers, [], "no customer is added");
    const [hours] = p.hours as Row[];
    assert.equal(hours.customer_id, WAITING.id, "by his id: two customers can share a name");
    assert.deepEqual((hours.timings as Row[]).map((timing) => timing.weekday), [6]);
    const [seat] = rpcCalls(seen, "phoenix_crm_seat_waiting_customers_in_venue");
    assert.deepEqual((seat.body as { p: Row }).p.customer_ids, [WAITING.id]);
    assert.equal((seat.body as { p: Row }).p.shared_place_id, BUILDING);
  });

  // The hours first: with none, or with ones that do not hold together, nothing is even looked up.
  for (const timings of [[], [{ end: "18:00", season: "normal", start: "20:00", weekday: 6 }]]) {
    await run(world(), async (seen) => {
      const viewer = await viewerOf();
      const before = seen.length;
      await assert.rejects(answerTimetableSuggestion(viewer, { ...PAIR, answer: "validate", timings }));
      assert.equal(seen.length, before, "no hours, no save");
    });
  }

  // The pair has gone since the page was drawn: his rep seated him.
  await run(world({ phoenix_crm_customers: [SEATED, { ...WAITING, status: "active" }] }), async (seen) => {
    await assert.rejects(answerTimetableSuggestion(await viewerOf(), { ...PAIR, answer: "validate", timings: TIMINGS }), /no longer waiting/);
    assert.equal(seen.filter((entry) => entry.kind === "rpc" && /load_list|seat_waiting|settle/.test(entry.rpc ?? "")).length, 0, "the pair has gone, so nothing is written");
  });

  // The database refused the hours: he is not seated without them.
  await run(world({}, { phoenix_crm_load_list_customers: () => ({ hours_set: [], hours_skipped: [{ name: WAITING.name, reason: "not waiting" }] }) }), async (seen) => {
    await assert.rejects(answerTimetableSuggestion(await viewerOf(), { ...PAIR, answer: "validate", timings: TIMINGS }), /no longer waiting/);
    assert.equal(rpcCalls(seen, "phoenix_crm_seat_waiting_customers_in_venue").length, 0);
  });

  await run(world(), async (seen) => {
    const viewer = await viewerOf();
    assert.deepEqual(await answerTimetableSuggestion(viewer, { ...PAIR, answer: "not_him" }), { answer: "not_him", validated: false });
    const [write] = writesTo(seen, "phoenix_crm_timetable_suggestions");
    assert.equal(writtenRow(write).dismissed_by_hr_id, "B-10");
    assert.deepEqual((await loadTimetableSuggestions(viewer)).rows, [], "off the list");
    await answerTimetableSuggestion(viewer, { ...PAIR, answer: "undo" });
    assert.equal((await loadTimetableSuggestions(viewer)).rows.length, 1, "and back again");
    assert.equal(seen.filter((entry) => entry.kind === "rpc" && /load_list|seat_waiting|settle/.test(entry.rpc ?? "")).length, 0, "neither answer validates anybody");
  });

  // A photo that could not be read says so, and is asked again: no empty answer is kept.
  await run(world(), async (seen) => {
    assert.equal((await readSuggestionHours(await viewerOf(), PAIR)).note, HOURS_NOT_READ);
    assert.equal(writesTo(seen, "phoenix_crm_timetable_suggestions").length, 0);
  });
  // Hours kept for this photo are not read again; ones kept for an older photo are not shown.
  const stored = { timings: [], daysWithoutHour: [6], note: "kept" };
  const kept = (path: string): Row => ({ customer_id: WAITING.id, shared_place_id: BUILDING, hours: stored, hours_photo_path: path, hours_read_at: "2026-12-27T00:00:00+00:00", dismissed_at: null });
  await run(world({ phoenix_crm_timetable_suggestions: [kept(BOARD)] }), async () => {
    assert.equal((await readSuggestionHours(await viewerOf(), PAIR)).note, "kept");
  });
  await run(world({ phoenix_crm_timetable_suggestions: [kept("ts/older.jpg")] }), async () => {
    assert.equal((await loadTimetableSuggestions(await viewerOf())).rows[0].hours, null, "hours read off an older photo");
  });
}

export async function runPhoenixCrmTimetableSuggestionsTests(): Promise<void> {
  theRule();
  theHours();
  await theList();
  await theAnswer();
}
