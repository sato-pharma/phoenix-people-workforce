import { strict as assert } from "node:assert";

import { buildOrgIndex, type OrgSeat } from "../src/lib/phoenix-crm/scope.ts";
import type { PhoenixCrmViewer } from "../src/lib/phoenix-crm/server/access.ts";
import { loadTeamVisitsReport, type TeamVisitDay } from "../src/lib/phoenix-crm/server/team-visits.ts";
import { withPostgrestStandIn, type Failure, type Row, type Seen, type StandIn } from "./support/postgrest-stand-in.ts";

// 25 Dec 2026, "Fix Team Visits". Visits — Yesterday and Today made its reads one after another, eight to nine waits in
// a row, and cut the customers and places into twenties. These run the REAL loader on the shared stand-in: the figures
// are the same, nothing waits for a read it does not use, and a read that fails is still said, never read as a zero.

const VISITS = "phoenix_crm_countable_visits_with_history";
const OWN = "phoenix_crm_manager_visits";
const PLANS = "phoenix_crm_manager_plans";
const LEAVE = "v2_vacation_requests";
const ACTIVITIES = "phoenix_crm_day_activities";
const CUSTOMERS = "phoenix_crm_customers";
const PLACES = "phoenix_crm_places";
const VENUES = "phoenix_crm_shared_places";
/** A Sunday, so yesterday is the Saturday that opens the week. */
const TODAY = "2026-12-20";
const YESTERDAY = "2026-12-19";
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const PHOTO = { lat: 31.2001, lon: 29.9187 };
const FIX = { lat: 31.20187, lon: 29.9187 };

const seat = (seatId: string, tier: string, path: string[], occupantHrId: string | null, regionName: string): OrgSeat => ({
  areaName: `${seatId} area`, lineCode: "x", lineName: "X", occupantHrId, parentSeatId: path.at(-1) ?? null, path: [...path, seatId], regionName, seatId, seatLabel: seatId, tier,
});
const SEATS = [
  seat("RSM-1", "RSM", [], "T-9", "North"),
  seat("DM-1", "DM", ["RSM-1"], "T-1", "Delta"),
  seat("DM-2", "DM", ["RSM-1"], "T-2", "Sea"),
  seat("REP-1", "REP", ["RSM-1", "DM-1"], "R-1", "Delta"),
  seat("REP-2", "REP", ["RSM-1", "DM-1"], null, "Delta"),
  seat("REP-3", "REP", ["RSM-1", "DM-2"], "R-3", "Sea"),
];
const viewer = (patch: Partial<PhoenixCrmViewer> = {}, today = TODAY): PhoenixCrmViewer =>
  ({
    cairoToday: today, hrId: "T-9", isSfeManager: false, isSuperAdmin: false, isTestPersona: false, managerSeats: [SEATS[0]], org: buildOrgIndex(SEATS),
    ownTerritories: [], scopeTerritories: SEATS.filter((entry) => entry.tier === "REP"), visitDay: today, ...patch,
  }) as unknown as PhoenixCrmViewer;

const visit = (n: number, seatId: string, day: string, patch: Row = {}): Row => ({
  captured_at: `${day}T10:00:00Z`, customer_id: id(100 + n), customer_validated: true, entered_by_hr_id: "R-1", id: id(n), imported_from_ireports360_at: null, is_test: false,
  is_unplanned: false, lat: FIX.lat, list_type: "PM", lon: FIX.lon, manager_hr_id: null, pharmacy_name: null, place_id: id(200 + n), rep_hr_id: "R-1", seat_id: seatId, senior_hr_id: null, visit_date: day, ...patch,
});
const own = (n: number, manager: string, day: string, customer: number, patch: Row = {}): Row => ({
  captured_at: `${day}T08:00:00Z`, created_at: `${day}T08:00:00Z`, customer_id: id(customer), entered_by_hr_id: manager, half: "AM", id: id(n), is_test: false, is_unplanned: false,
  lat: FIX.lat, lon: FIX.lon, manager_hr_id: manager, visit_date: day, ...patch,
});
const activity = (n: number, seatId: string, day: string, type: string, isTest = false): Row => ({
  activity_date: day, activity_type: type, entered_by_hr_id: "R-3", half_day: false, id: id(n), is_test: isTest, note: null, rep_hr_id: "R-3", seat_id: seatId,
});

function database(): StandIn {
  return {
    tables: {
      [VISITS]: [visit(1, "REP-1", TODAY), visit(2, "REP-1", YESTERDAY, { list_type: "AM" }), visit(3, "REP-3", TODAY, { customer_validated: false })],
      [CUSTOMERS]: [1, 2, 3].map((n) => ({ id: id(100 + n), list_type: "PM", name: `Customer ${n}` })).concat([{ id: id(150), list_type: "AM", name: "His own hospital" }]),
      [PLACES]: [
        { customer_id: id(101), id: id(201), photo_lat: PHOTO.lat, photo_lon: PHOTO.lon, shared_place_id: null, status: "active" },
        // No photo of its own: the venue's.
        { customer_id: id(102), id: id(202), photo_lat: null, photo_lon: null, shared_place_id: id(300), status: "active" },
        { customer_id: id(103), id: id(203), photo_lat: null, photo_lon: null, shared_place_id: null, status: "active" },
        { customer_id: id(150), id: id(250), photo_lat: PHOTO.lat, photo_lon: PHOTO.lon, shared_place_id: null, status: "active" },
      ],
      [VENUES]: [{ id: id(300), photo_lat: PHOTO.lat, photo_lon: PHOTO.lon }],
      [OWN]: [own(701, "T-1", TODAY, 150)],
      [PLANS]: [{ id: id(800), is_test: false, line_code: "x", manager_hr_id: "T-1", manager_seat_id: "DM-1", planner_kind: "dm", status: "approved", week_start: YESTERDAY }],
      phoenix_crm_manager_plan_slots: [
        { area_name: "Nasr City", half: "AM", id: id(801), kind: "single_visit", plan_date: TODAY, plan_id: id(800) },
      ],
      phoenix_crm_manager_plan_customers: [],
      [ACTIVITIES]: [activity(901, "REP-3", YESTERDAY, "meeting")],
      [LEAVE]: [{ employee_hr_id: "R-3", end_date: TODAY, id: id(950), start_date: TODAY, status: "approved", total_days: 1, vacation_type: "annual" }],
      employees: ["R-1", "R-3", "T-1", "T-2", "T-9"].map((hr_id) => ({ full_name: `Person ${hr_id}`, hire_date: "2025-01-05", hr_id, status: "active" })),
    },
  };
}

const reads = (seen: Seen[], table: string) => seen.filter((entry) => entry.table === table && entry.kind === "read");
const figures = (day: TeamVisitDay) => `${day.am}/${day.pm}/${day.pharmacies}+${day.waiting}`;
const failing = (table: string): Record<string, Failure> => ({ [table]: { body: { code: "57014", message: "timed out" }, status: 500 } });
const rep = (report: Awaited<ReturnType<typeof loadTeamVisitsReport>>, seatId: string) => report.districts.flatMap((district) => district.reps).find((entry) => entry.seatId === seatId)!;
const district = (report: Awaited<ReturnType<typeof loadTeamVisitsReport>>, hrId: string) => report.districts.find((entry) => entry.managerHrId === hrId)!;

async function everyFigureIsOnItsOwnRow(): Promise<void> {
  await withPostgrestStandIn(database(), async () => {
    const report = await loadTeamVisitsReport(viewer());
    assert.deepEqual(report.districts.map((entry) => [entry.regionName, entry.managerHrId, entry.managerHireDate, entry.reps.map((row) => row.seatId)]), [
      ["Delta", "T-1", "2025-01-05", ["REP-1", "REP-2"]],
      ["Sea", "T-2", "2025-01-05", ["REP-3"]],
    ]);
    const first = rep(report, "REP-1");
    assert.deepEqual([figures(first.yesterday), figures(first.today)], ["1/0/0+0", "0/1/0+0"]);
    assert.deepEqual([first.today.times[0].customer, first.yesterday.times[0].customer], ["Customer 1", "Customer 2"]);
    assert.ok(first.today.times[0].metres! > 190, "measured from the place's own photo");
    assert.equal(first.yesterday.times[0].metres, first.today.times[0].metres, "and from the venue's where the place has none");
    assert.equal(rep(report, "REP-3").today.times[0].distanceNote, "No live photo for this place");
    assert.equal(figures(rep(report, "REP-3").today), "0/0/0+1", "a visit to a customer nobody validated waits");
    assert.equal(rep(report, "REP-2").vacant, true);
    assert.equal(rep(report, "REP-3").yesterday.away?.length, 1, "the meeting is in yesterday's square");
    assert.ok(rep(report, "REP-3").today.away?.[0]?.startsWith("On leave · "), "and the leave in today's");
    const manager = district(report, "T-1");
    assert.deepEqual([manager.managerOwn!.today.am, manager.managerOwn!.today.times[0].customer], [1, "His own hospital"]);
    assert.equal(manager.managerOwn!.today.times[0].metres, first.today.times[0].metres, "his own visit is measured the same way");
    assert.equal(manager.managerDay!.today.headline, "Single visit day");
    assert.equal(district(report, "T-2").managerDay!.today.headline, "Nothing planned");
    assert.deepEqual([figures(report.totals.yesterday), figures(report.totals.today), report.leaveUnread, report.activitiesUnread], ["1/0/0+0", "0/1/0+1", false, false]);
  });
}

/** What each table is asked for is known from the seats alone, so none of them waits for the visits to come back. */
async function noReadWaitsForOneItDoesNotUse(): Promise<void> {
  await withPostgrestStandIn(database(), async (seen) => {
    await loadTeamVisitsReport(viewer());
    const first = (table: string) => seen.findIndex((entry) => entry.table === table && entry.kind === "read");
    const secondWave = Math.min(first(CUSTOMERS), first(PLACES), first("phoenix_crm_manager_plan_slots"));
    assert.ok(secondWave > 0);
    for (const table of [VISITS, OWN, PLANS, LEAVE, ACTIVITIES, "employees"]) {
      assert.ok(first(table) >= 0 && first(table) < secondWave, `${table} is asked for before anything that needs an answer first`);
    }
  });
  // On a Saturday today and yesterday sit in two weeks, both are asked for at once, and each day reads its own.
  const saturday = database();
  saturday.tables.phoenix_crm_manager_plan_slots.push({ area_name: "Nasr City", half: "AM", id: id(802), kind: "single_visit", plan_date: YESTERDAY, plan_id: id(800) });
  await withPostgrestStandIn(saturday, async (seen) => {
    const day = district(await loadTeamVisitsReport(viewer({}, YESTERDAY)), "T-1").managerDay!;
    assert.deepEqual([day.yesterday.headline, day.today.headline], ["Nothing planned", "Single visit day"], "the new week's plan is today's, and last week had none");
    const weeks = reads(seen, PLANS).map((entry) => entry.params.get("week_start"));
    assert.deepEqual(weeks.sort(), ["eq.2026-12-12", `eq.${YESTERDAY}`]);
    const slots = seen.findIndex((entry) => entry.table === "phoenix_crm_manager_plan_slots");
    assert.ok(slots > seen.findLastIndex((entry) => entry.table === PLANS), "the second week does not wait for the first");
  });
}

async function namesAndPhotosAreAskedForAHundredAtATime(): Promise<void> {
  const world = database();
  const many = Array.from({ length: 230 }, (_, index) => 1000 + index);
  world.tables[VISITS] = many.map((n) => visit(n, "REP-1", TODAY, { customer_id: id(n + 1000), place_id: id(n + 2000) }));
  world.tables[CUSTOMERS] = many.map((n) => ({ id: id(n + 1000), name: `Customer ${n}` }));
  world.tables[PLACES] = many.map((n) => ({ customer_id: id(n + 1000), id: id(n + 2000), photo_lat: PHOTO.lat, photo_lon: PHOTO.lon, shared_place_id: null, status: "active" }));
  world.tables[OWN] = [];
  await withPostgrestStandIn(world, async (seen) => {
    const today = rep(await loadTeamVisitsReport(viewer()), "REP-1").today;
    assert.equal(today.pm, 230);
    assert.equal(new Set(today.times.map((time) => time.customer)).size, 230, "every one of them is named");
    assert.ok(today.times.every((time) => time.metres !== null), "and measured");
    assert.deepEqual([reads(seen, CUSTOMERS).length, reads(seen, PLACES).length], [3, 3], "230 of each in three requests, never twelve");
  });
}

async function aFailedReadIsSaid(): Promise<void> {
  for (const table of [VISITS, CUSTOMERS, PLACES, OWN]) {
    await withPostgrestStandIn({ ...database(), failReads: failing(table) }, async () => {
      await assert.rejects(loadTeamVisitsReport(viewer()), `${table} failing is an error, never a day of zeros`);
    });
  }
  await withPostgrestStandIn({ ...database(), failReads: failing(PLANS) }, async () => {
    const report = await loadTeamVisitsReport(viewer());
    for (const hrId of ["T-1", "T-2"]) assert.equal(district(report, hrId).managerDay!.today.headline, "Plan could not be read");
    assert.equal(report.totals.today.pm, 1, "and the visits still show");
  });
  await withPostgrestStandIn({ ...database(), failReads: failing(LEAVE) }, async () => {
    const report = await loadTeamVisitsReport(viewer());
    assert.deepEqual([report.leaveUnread, report.activitiesUnread], [true, false]);
  });
  await withPostgrestStandIn({ ...database(), failReads: failing(ACTIVITIES) }, async () => {
    const report = await loadTeamVisitsReport(viewer());
    assert.deepEqual([report.leaveUnread, report.activitiesUnread], [false, true]);
  });
}

/** A test account reads the real team and its own test work beside it; where both hold a day, the real one shows. */
async function aTestAccountReadsBothWorlds(): Promise<void> {
  const world = database();
  world.tables[ACTIVITIES] = [activity(902, "REP-3", YESTERDAY, "training", true), ...world.tables[ACTIVITIES], activity(903, "REP-1", YESTERDAY, "training", true)];
  world.tables[OWN].push(own(702, "T-2", TODAY, 150, { is_test: true }));
  world.tables[VISITS].push(visit(4, "REP-1", TODAY, { customer_id: null, is_test: true, place_id: null }));
  let real: string[] | undefined;
  await withPostgrestStandIn(database(), async () => {
    real = rep(await loadTeamVisitsReport(viewer()), "REP-3").yesterday.away;
  });
  assert.equal(real?.length, 1);
  await withPostgrestStandIn(world, async () => {
    const report = await loadTeamVisitsReport(viewer({ isTestPersona: true }));
    assert.deepEqual(rep(report, "REP-3").yesterday.away, real, "the real day wins over the test one");
    assert.equal(rep(report, "REP-1").yesterday.away?.length, 1, "a day only the test world holds shows");
    assert.equal(rep(report, "REP-1").today.pm, 2);
    assert.equal(district(report, "T-2").managerOwn!.today.am, 1);
  });
  // The test world failing leaves what the real one said on the screen, and says something is missing.
  const half = (seen: Seen): Failure | null => (seen.params.get("is_test") === "eq.true" ? failing(ACTIVITIES)[ACTIVITIES] : null);
  await withPostgrestStandIn({ ...world, failReads: { [ACTIVITIES]: half } }, async () => {
    const report = await loadTeamVisitsReport(viewer({ isTestPersona: true }));
    assert.equal(report.activitiesUnread, true);
    assert.deepEqual(rep(report, "REP-3").yesterday.away, real);
  });
}

export async function runPhoenixCrmTeamVisitsTogetherTests(): Promise<void> {
  await everyFigureIsOnItsOwnRow();
  await noReadWaitsForOneItDoesNotUse();
  await namesAndPhotosAreAskedForAHundredAtATime();
  await aFailedReadIsSaid();
  await aTestAccountReadsBothWorlds();
}
