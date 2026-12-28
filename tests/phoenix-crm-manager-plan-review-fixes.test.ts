import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { stripComments } from "./support/comment-strip.ts";

import {
  askHoldsItsDate,
  countManagerOutcomes,
  isClientRefCollision,
  managerEvidenceKey,
  oneVisitNamesEveryone,
  plannedVisitsAfterResave,
  repDayState,
  singleVisitLocationRequired,
} from "../src/lib/phoenix-crm/manager-plan-rules.ts";
import { buildOrgIndex, heldManagerSeats, type OrgSeat } from "../src/lib/phoenix-crm/scope.ts";
import type { PhoenixCrmViewer } from "../src/lib/phoenix-crm/server/access.ts";
import { districtRepWeekLine } from "../src/lib/phoenix-crm/server/district-plans-summary.ts";
import { isVacantOwnListArea, managerAreaChoices } from "../src/lib/phoenix-crm/server/manager-customers.ts";
import { computeManagerReports } from "../src/lib/phoenix-crm/server/manager-plan-report.ts";
import { answerManagerPlanConflict, raiseManagerPlanConflict } from "../src/lib/phoenix-crm/server/manager-plan-sharing.ts";
import { settlePlannedVisitsOfDay } from "../src/lib/phoenix-crm/server/manager-planned-visit-links.ts";
import { logManagerVisit } from "../src/lib/phoenix-crm/server/manager-visits.ts";
import { withPostgrestStandIn, writesTo, writtenRow, type Row, type StandIn } from "./support/postgrest-stand-in.ts";

// The managers' plans, as the code review of 23 Dec 2026 left them. Each block names the fault it holds shut.
// The decisions are pure functions and are CALLED here; a source line is read only to prove a server file
// reaches the decision (comments stripped, line ends folded, so a comment or a CRLF checkout never answers).
// What the database is WRITTEN is asserted by running the write against the in-memory stand-in, never by its text.

const MIGRATION = "supabase/migrations/20261223212847_phoenix_crm_manager_plan_review_fixes.sql";

function read(path: string): string {
  return readFileSync(new URL(`../${path}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
}

function code(path: string): string {
  return stripComments(read(path));
}

/** A function's text: from its declaration to the next top-level declaration. */
function bodyOf(text: string, declaration: string): string {
  const start = text.indexOf(declaration);
  assert.notEqual(start, -1, `${declaration} is in the file`);
  const rest = text.slice(start + declaration.length);
  const next = rest.search(/\n(?:export )?(?:async )?(?:function|const|type) /);
  return next === -1 ? rest : rest.slice(0, next);
}

function seat(seatId: string, areaName: string, occupantHrId: string | null): OrgSeat {
  return { seatId, parentSeatId: null, tier: "REP", path: [seatId], occupantHrId, lineCode: "PED", lineName: "Pedia", areaCode: areaName, areaName } as unknown as OrgSeat;
}

const DAY = "2026-12-21";
const MANAGER = "B-12";
const VISITS_TABLE = "phoenix_crm_manager_visits";
const CONFLICTS_TABLE = "phoenix_crm_manager_plan_conflicts";

type Half = { id: string; half: "AM" | "PM"; kind?: "single_visit" | "with_senior" | "admin"; people?: string[]; customers: string[] };

/** What the database does when half-days are saved: new slot rows, and every visit on an old one loses its half-day. */
function saveHalves(world: StandIn, halves: Half[]): void {
  world.tables.phoenix_crm_manager_plan_slots = halves.map((half) => ({
    id: half.id,
    plan_id: "plan-1",
    plan_date: DAY,
    half: half.half,
    kind: half.kind ?? "single_visit",
    senior_visit: half.people
      ? { senior_hr_id: half.people[0], role: "manager", title: null, people: half.people.map((hrId) => ({ hr_id: hrId, role: "manager", title: null })), areas: [{ seat_id: "T-1", area_name: "Qena 1", seat_ids: ["T-1"] }] }
      : null,
  }));
  world.tables.phoenix_crm_manager_plan_customers = halves.flatMap((half) => half.customers.map((id) => ({ id: `${half.id}-${id}`, slot_id: half.id, customer_id: id })));
  const live = new Set(halves.map((half) => half.id));
  for (const visit of world.tables[VISITS_TABLE] ?? []) if (!live.has(String(visit.plan_slot_id))) visit.plan_slot_id = null;
}

/** One visit as the database holds it: `planned_*` stamped by the trigger when it was logged on a half-day. */
function visitRow(patch: Row): Row {
  return {
    manager_hr_id: MANAGER, visit_date: DAY, is_test: false, manager_customer_id: null, half: "AM", plan_slot_id: null,
    is_unplanned: false, planned_kind: "single_visit", planned_with_hr_ids: null, ...patch,
  };
}

/** Saving a half-day again, against the database's own shape: which half each logged visit ends on. */
async function reSavedHalvesKeepTheirVisits(): Promise<void> {
  const settle = () => settlePlannedVisitsOfDay({ managerHrId: MANAGER, planId: "plan-1", date: DAY, isTest: false });
  const stateOf = (world: StandIn, id: string) => {
    const row = world.tables[VISITS_TABLE]!.find((visit) => visit.id === id)!;
    return [row.plan_slot_id, row.half, row.is_unplanned];
  };

  const world: StandIn = {
    tables: {
      [VISITS_TABLE]: [
        visitRow({ id: "v-a", customer_id: "A", plan_slot_id: "am-1" }),
        visitRow({ id: "v-off-plan", customer_id: "B", half: null, is_unplanned: true, planned_kind: null }),
        visitRow({ id: "v-other-day", customer_id: "A", visit_date: "2026-12-22" }),
        visitRow({ id: "v-other-manager", customer_id: "A", manager_hr_id: "B-76" }),
      ],
    },
  };
  await withPostgrestStandIn(world, async (seen) => {
    // Unticked, and the board saves that untick on its own; then ticked again.
    saveHalves(world, [{ id: "am-2", half: "AM", customers: ["B"] }]);
    await settle();
    assert.deepEqual(stateOf(world, "v-a"), [null, "AM", true], "a doctor taken off the half leaves its visit unplanned");
    saveHalves(world, [{ id: "am-3", half: "AM", customers: ["A", "B"] }]);
    await settle();
    assert.deepEqual(stateOf(world, "v-a"), ["am-3", "AM", false], "🔴 and ticking him again brings the visit back");
    assert.deepEqual(stateOf(world, "v-off-plan"), [null, null, true], "a visit he logged unplanned is never pulled onto the plan");

    // The doctor moved from the morning to the afternoon.
    saveHalves(world, [{ id: "am-4", half: "AM", customers: ["B"] }, { id: "pm-4", half: "PM", customers: ["A"] }]);
    await settle();
    assert.deepEqual(stateOf(world, "v-a"), ["pm-4", "PM", false], "a doctor moved to the other half takes the visit with him");

    // Office, then back.
    saveHalves(world, [{ id: "pm-5", half: "PM", kind: "admin", customers: [] }]);
    await settle();
    assert.deepEqual(stateOf(world, "v-a"), [null, "PM", true], "an Office half holds no visit");
    saveHalves(world, [{ id: "pm-6", half: "PM", kind: "with_senior", people: ["B-900"], customers: ["A"] }]);
    await settle();
    assert.deepEqual(stateOf(world, "v-a"), [null, "PM", true], "a visit made alone never becomes one made with a manager");
    saveHalves(world, [{ id: "pm-7", half: "PM", customers: ["A"] }]);
    await settle();
    assert.deepEqual(stateOf(world, "v-a"), ["pm-7", "PM", false]);

    const before = writesTo(seen, VISITS_TABLE).length;
    await settle();
    assert.equal(writesTo(seen, VISITS_TABLE).length, before, "a visit still on its half is not written again");
    assert.deepEqual([stateOf(world, "v-other-day"), stateOf(world, "v-other-manager")], [[null, "AM", false], [null, "AM", false]], "no other day and no other manager is touched");
  });

  // Who the half was planned with.
  const withManager: StandIn = { tables: { [VISITS_TABLE]: [visitRow({ id: "v-with", customer_id: "A", plan_slot_id: "am-1", planned_kind: "with_senior", planned_with_hr_ids: ["B-900"] })] } };
  await withPostgrestStandIn(withManager, async () => {
    saveHalves(withManager, [{ id: "am-2", half: "AM", kind: "with_senior", people: ["B-2"], customers: ["A"] }]);
    await settle();
    assert.deepEqual(stateOf(withManager, "v-with"), [null, "AM", true], "🔴 a visit made with one manager never reads as made with another");
    saveHalves(withManager, [{ id: "am-3", half: "AM", kind: "with_senior", people: ["B-900"], customers: ["A"] }]);
    await settle();
    assert.deepEqual(stateOf(withManager, "v-with"), ["am-3", "AM", false], "the same manager again, and the visit is his again");
  });

  // Logged while the half was being saved: no read before the save knew it, and it is settled all the same.
  const during: StandIn = { tables: { [VISITS_TABLE]: [] } };
  await withPostgrestStandIn(during, async () => {
    during.tables[VISITS_TABLE]!.push(visitRow({ id: "v-during", customer_id: "A", plan_slot_id: "am-1" }));
    saveHalves(during, [{ id: "am-2", half: "AM", customers: ["A"] }]);
    await settle();
    assert.deepEqual(stateOf(during, "v-during"), ["am-2", "AM", false], "🔴 a visit logged during the save keeps its half-day");
  });

  // A failed read or write is logged, never thrown: the half-day is already saved.
  const failing: StandIn = { tables: { [VISITS_TABLE]: [visitRow({ id: "v-a", customer_id: "A" })] }, failWrites: { [VISITS_TABLE]: { status: 400, body: { code: "23514", message: "refused" } } } };
  await withPostgrestStandIn(failing, async () => {
    saveHalves(failing, [{ id: "am-2", half: "AM", customers: ["A"] }]);
    await settle();
    assert.deepEqual(stateOf(failing, "v-a"), [null, "AM", false], "left as it was, for the next save to settle");
  });
}

function orgSeat(seatId: string, tier: OrgSeat["tier"], path: string[], occupantHrId: string | null, areaName: string | null = null): OrgSeat {
  return { seatId, tier, path, parentSeatId: path.at(-2) ?? null, occupantHrId, lineCode: "pedia", lineName: "Pedia", areaName, regionName: null, seatLabel: null } as OrgSeat;
}

const ORG = buildOrgIndex([
  orgSeat("S-CEO", "CEO", ["S-CEO"], "B-2"),
  orgSeat("S-NSM", "NSM", ["S-CEO", "S-NSM"], "A-12"),
  orgSeat("S-RSM", "RSM", ["S-CEO", "S-NSM", "S-RSM"], "PD-0001"),
  orgSeat("S-DM", "DM", ["S-CEO", "S-NSM", "S-RSM", "S-DM"], MANAGER),
  orgSeat("T-1", "REP", ["S-CEO", "S-NSM", "S-RSM", "S-DM", "T-1"], null, "Qena 1"),
  orgSeat("T-2", "REP", ["S-CEO", "S-NSM", "S-RSM", "S-DM", "T-2"], "PD-0041", "Qena 1"),
  orgSeat("T-3", "REP", ["S-CEO", "S-NSM", "S-RSM", "S-DM", "T-3"], "PD-0042", "Qena 2"),
]);

function viewerOf(hrId: string, role: string): PhoenixCrmViewer {
  return {
    hrId, role, org: ORG, isSuperAdmin: false, isSfeManager: false, isTestPersona: false, basis: "tree", canCreate: true, canApprove: true, canUpdate: false,
    config: { lineRollout: [], settings: {} }, cairoToday: DAY, visitDay: DAY, openLines: new Set(["pedia"]), ownTerritories: [], waitingTerritories: [],
    scopeTerritories: ORG.territories, waitingScopeTerritories: [], managerSeats: heldManagerSeats(ORG, hrId), productManagers: [], trainingManagers: [],
  } as unknown as PhoenixCrmViewer;
}

/** A visit to a customer of Manager's own list, in an area one of whose two territories is empty. */
async function ownListVisitsAskTheWholeArea(): Promise<void> {
  const OWN = "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
  const own = { id: OWN, manager_hr_id: MANAGER, name: "Dr Own", status: "active", is_test: false, area_seat_id: "T-1", area_name: "Qena 1", grade: "A", potential_grade: "AA" };
  const world: StandIn = { tables: { phoenix_crm_manager_customers: [own], [VISITS_TABLE]: [] } };
  const post = (clientRef: string) => logManagerVisit(viewerOf(MANAGER, "District Manager"), { clientRef, managerCustomerId: OWN });
  await withPostgrestStandIn(world, async (seen) => {
    const view = await post("own-visit-1");
    const inserted = writtenRow(writesTo(seen, VISITS_TABLE)[0]!);
    assert.deepEqual([inserted.manager_customer_id, inserted.in_vacant_territory, inserted.address], [OWN, false, null], "🔴 the form called the address optional, so the save takes the visit without one");
    assert.equal(view.ownList[0]?.vacant, false, "the list on the screen says the same");
    assert.equal(view.areas.find((area) => area.areaName === "Qena 1")?.vacant, false, "and so does the area");
  });

  // Another person's visit already carries this client ref: his was not saved, and he is never told it was.
  const taken: StandIn = {
    tables: { phoenix_crm_manager_customers: [own], [VISITS_TABLE]: [visitRow({ id: "v-theirs", client_ref: "shared-ref-1", manager_hr_id: "B-76" })] },
    failWrites: { [VISITS_TABLE]: { status: 409, body: { code: "23505", message: 'duplicate key value violates unique constraint "phoenix_crm_manager_visits_client_ref_uniq"' } } },
  };
  await withPostgrestStandIn(taken, async () => {
    await assert.rejects(post("shared-ref-1"), /This visit could not be saved/, "somebody else's client ref is not his save");
  });
  taken.tables[VISITS_TABLE] = [visitRow({ id: "v-his", client_ref: "shared-ref-1", customer_id: null, manager_customer_id: OWN })];
  await withPostgrestStandIn(taken, async () => {
    assert.equal((await post("shared-ref-1")).isTest, false, "his own save sent twice answers as saved");
  });
}

/** Owner, 28 Dec 2026, for one district manager alone: "capture location make it required and address optional". */
async function oneManagersVisitsNeedTheLocation(): Promise<void> {
  const NAMED = "AI-0007";
  const OWN = "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4e";
  const address = "12 El Bahr St, Qena";
  const orgWith = (dm: string) =>
    buildOrgIndex([
      orgSeat("S-DM", "DM", ["S-DM"], dm),
      orgSeat("T-1", "REP", ["S-DM", "T-1"], "PD-0099", "Qena 1"),
      orgSeat("T-2", "REP", ["S-DM", "T-2"], null, "Qena 2"),
    ]);
  const as = (dm: string): PhoenixCrmViewer => {
    const org = orgWith(dm);
    return { ...viewerOf(dm, "District Manager"), org, scopeTerritories: org.territories, managerSeats: heldManagerSeats(org, dm) } as PhoenixCrmViewer;
  };
  const worldFor = (dm: string, areaSeatId: string): StandIn => ({
    tables: {
      phoenix_crm_manager_customers: [{ id: OWN, manager_hr_id: dm, name: "Dr Own", status: "active", is_test: false, area_seat_id: areaSeatId, area_name: "Qena", grade: "A", potential_grade: "AA" }],
      [VISITS_TABLE]: [],
    },
  });
  const pin = { lat: 26.1642, lon: 32.7267, accuracyMeters: 12 };
  const post = (dm: string, extra: Record<string, unknown>) => logManagerVisit(as(dm), { clientRef: "located-visit-1", managerCustomerId: OWN, ...extra });

  // An area with a rep and a vacant one: the same answer in both.
  for (const areaSeatId of ["T-1", "T-2"]) {
    await withPostgrestStandIn(worldFor(NAMED, areaSeatId), async (seen) => {
      await assert.rejects(post(NAMED, {}), /Press Capture location to log this visit/, "🔴 no location, no visit");
      await assert.rejects(post(NAMED, { address }), /Press Capture location to log this visit/, "🔴 a typed address never stands in for the location");
      assert.equal(writesTo(seen, VISITS_TABLE).length, 0, "and nothing was written");
      const view = await post(NAMED, { pin });
      const inserted = writtenRow(writesTo(seen, VISITS_TABLE)[0]!);
      assert.deepEqual([inserted.lat, inserted.lon], [pin.lat, pin.lon], "the location alone is enough: the address is optional");
      assert.equal(view.locationRequired, true, "his form is told to ask for it");
    });
  }
  // Every other manager keeps the rule he had.
  await withPostgrestStandIn(worldFor(MANAGER, "T-2"), async () => {
    assert.equal((await post(MANAGER, { address })).locationRequired, false, "another manager's typed address is still enough in a vacant area");
  });
  assert.deepEqual([NAMED, "ai-0007", MANAGER, null].map(singleVisitLocationRequired), [true, true, false, false]);
}

/** The Conflict Request's own rows: sent, sent again, sent once the half is about somebody else, and withdrawn. */
async function conflictRequestsFollowTheHalfDay(): Promise<void> {
  const SLOT = "6f1c9a7e-3b2d-4c1e-9a8f-0b1c2d3e4f50";
  const world: StandIn = {
    tables: {
      employees: [{ hr_id: "PD-0041", full_name: "Karim Adel" }, { hr_id: "PD-0042", full_name: "Sara Kamal" }],
      phoenix_crm_manager_plans: [{ id: "plan-9", manager_hr_id: "PD-0001", manager_seat_id: "S-RSM", planner_kind: "rsm", week_start: "2026-12-19", status: "approved", version: 3, is_test: false }],
      phoenix_crm_manager_plan_slots: [{ id: SLOT, plan_id: "plan-9", plan_date: DAY, half: "AM", kind: "with_rep", rep_seat_id: "T-2", rep_hr_id: "PD-0041" }],
      [CONFLICTS_TABLE]: [],
    },
  };
  const sender = viewerOf("A-12", "National Sales Manager");
  const rows = () => world.tables[CONFLICTS_TABLE]!;
  await withPostgrestStandIn(world, async (seen) => {
    const raise = async () => {
      const { id } = await raiseManagerPlanConflict(sender, { slot: SLOT });
      // The column's own default, which the stand-in does not hold.
      for (const row of rows()) row.status ??= "open";
      return id;
    };
    const first = await raise();
    assert.match(String(rows()[0]!.subject), /Karim Adel/);
    await assert.rejects(raise(), /You already sent a request/, "the same half-day about the same person is asked about once");
    assert.equal(rows().length, 1);

    Object.assign(world.tables.phoenix_crm_manager_plan_slots![0]!, { rep_seat_id: "T-3", rep_hr_id: "PD-0042" });
    const second = await raise();
    assert.deepEqual(rows().map((row) => [row.id, row.status]), [[first, "withdrawn"], [second, "open"]], "🔴 once the half is about somebody else, the new request takes the old one's place");
    assert.match(String(rows()[1]!.subject), /Sara Kamal/);

    // Answered in the same moment as he withdraws: the row he read as open is not open any more.
    Object.assign(rows()[1]!, { id: "7f1c9a7e-3b2d-4c1e-9a8f-0b1c2d3e4f51" });
    const withdraw = () => answerManagerPlanConflict(sender, { id: "7f1c9a7e-3b2d-4c1e-9a8f-0b1c2d3e4f51", withdraw: true });
    const patches = () => writesTo(seen, CONFLICTS_TABLE).filter((entry) => entry.method === "PATCH").length;
    const before = patches();
    world.failWrites = { [CONFLICTS_TABLE]: () => (Object.assign(rows()[1]!, { status: "answered" }), null) };
    await assert.rejects(withdraw(), /already been answered or withdrawn/, "a withdraw that changed no row is never reported as withdrawn");
    assert.equal(patches(), before + 1, "the write was sent, and matched nothing");
    assert.equal(rows()[1]!.status, "answered", "the answer stands");
    world.failWrites = {};
    rows()[1]!.status = "open";
    assert.deepEqual(await withdraw(), { id: "7f1c9a7e-3b2d-4c1e-9a8f-0b1c2d3e4f51", status: "withdrawn" });
  });

  // Two posts at once: both read "none open", and the one-open-request index refuses the second.
  const race: StandIn = { tables: { ...world.tables, [CONFLICTS_TABLE]: [] }, failWrites: { [CONFLICTS_TABLE]: { status: 409, body: { code: "23505", message: "duplicate key value" } } } };
  await withPostgrestStandIn(race, async () => {
    await assert.rejects(raiseManagerPlanConflict(sender, { slot: SLOT }), /You already sent a request/, "the second is told it is already asked");
  });
}

/** A week returned to him: his visits are listed apart, each by the doctor's own name. */
async function anUnsentWeekNamesItsVisits(): Promise<void> {
  const world: StandIn = {
    tables: {
      phoenix_crm_manager_plans: [{ id: "plan-1", manager_hr_id: MANAGER, manager_seat_id: "S-DM", planner_kind: "dm", week_start: "2026-12-19", status: "returned", version: 2, is_test: false }],
      phoenix_crm_customers: [{ id: "A", name: "Dr Amal" }],
      [VISITS_TABLE]: [visitRow({ id: "v-a", customer_id: "A", plan_slot_id: "am-1" })],
    },
  };
  await withPostgrestStandIn(world, async () => {
    const report = (await computeManagerReports({ cairoToday: DAY, visitDay: DAY }, [MANAGER], "2026-12-19", false, new Map())).get(MANAGER);
    assert.deepEqual(report?.unplanned.map((visit) => visit.name), ["Dr Amal"], "never just \"Customer\"");
  });
}

export async function runPhoenixCrmManagerPlanReviewFixTests(): Promise<void> {
  await reSavedHalvesKeepTheirVisits();
  await ownListVisitsAskTheWholeArea();
  await oneManagersVisitsNeedTheLocation();
  await conflictRequestsFollowTheHalfDay();
  await anUnsentWeekNamesItsVisits();

  const plans = code("src/lib/phoenix-crm/server/manager-plans.ts");
  const sqlLines = read(MIGRATION).split("\n");

  // ── 1. An ended week refuses approve, in the server and in the database ─────────────────────────
  const transition = bodyOf(plans, "export async function transitionManagerPlan(");
  assert.match(
    transition,
    /if \(action === "approve" && isManagerWeekEndedUndecided\(plan\.status, plan\.weekStart, viewer\.cairoToday\)\) \{\s*throw conflictError\(/,
    "a week whose Thursday passed undecided is refused before the database is asked",
  );
  assert.ok(sqlLines.includes("  if v_plan.week_start + 5 < v_today then"), "the database refuses every step on a passed week");
  assert.equal(sqlLines.includes("  if v_action <> 'approve' and v_plan.week_start + 5 < v_today then"), false, "approve is no longer left out of that refusal");

  // ── 2. A rep's week is asked day by day ─────────────────────────────────────────────────────────
  const returnedForMonday = { state: "sent" as const, notSentDays: ["2026-12-21"] };
  assert.equal(repDayState(returnedForMonday, "2026-12-21"), "not_sent", "the day returned to the rep is not sent");
  assert.equal(repDayState(returnedForMonday, "2026-12-22"), "sent", "every other day of that week is still sent");
  assert.equal(repDayState({ state: "sent" as const }, "2026-12-21"), "sent", "a week sent whole is sent on every day");
  assert.equal(repDayState({ state: "not_sent" as const }, "2026-12-21"), "not_sent");
  assert.equal(repDayState({ state: "old_crm" as const }, "2026-12-21"), "old_crm");
  assert.equal(repDayState(undefined, "2026-12-21"), "no_plan");
  const repWeeks = bodyOf(plans, "export async function loadRepWeeks(");
  assert.match(repWeeks, /await loadPlanDayFacts\(planRows, isTest\)/, "the plan's day facts are read");
  assert.match(repWeeks, /!isPlanDaySent\(\{ \.\.\.facts, date \}\)/, "each day is asked the module's one question");
  assert.equal(/row\.status === "submitted"/.test(repWeeks), false, "never the status column");
  assert.match(plans, /weekState: repDayState\(week, date\)/, "the board's rep half reads the day");
  assert.match(code("src/lib/phoenix-crm/server/manager-plan-bookings.ts"), /repWeekState = repDayState\(repWeeks\.get\(slot\.repSeatId\), date\)/, "so does the hub's booking line");

  assert.equal(districtRepWeekLine({ weekState: "sent", notSentDays: ["2026-12-21"] }), "Sent · Mon 21 back with the rep", "the week-level lists name the day that went back");
  assert.equal(districtRepWeekLine({ weekState: "sent" }), "Sent");
  assert.equal(districtRepWeekLine({ weekState: "not_sent", notSentDays: ["2026-12-21"] }), "Not sent", "a week not sent at all says only that");
  assert.equal(
    code("src/components/phoenix-crm/manager-plan-board.tsx").split("repHalf?.weekState ?? repDayState({ state: rep.weekState, notSentDays: rep.notSentDays }, day.date)").length - 1,
    2,
    "and both rep pickers ask the day when the rep's half is empty",
  );

  // ── 3 and 4. A half-day saved again settles the visits already logged on it ─────────────────────
  // The writes are run in `reSavedHalvesKeepTheirVisits`; here, the order of choice when both halves would take him.
  assert.deepEqual(
    plannedVisitsAfterResave({
      visits: [{ id: "v", customerKey: "c:1", half: "PM", slotId: null, isUnplanned: false, plannedKind: "single_visit", plannedWithHrIds: [] }],
      halves: [
        { slotId: "am", half: "AM", kind: "single_visit", withHrIds: [], customerKeys: ["c:1"] },
        { slotId: "pm", half: "PM", kind: "single_visit", withHrIds: [], customerKeys: ["c:1"] },
      ],
    }),
    { link: [{ slotId: "pm", half: "PM", visitIds: ["v"] }], unplanned: [] },
    "a doctor ticked in both halves keeps his visit on the half it was made in",
  );
  assert.match(plans, /await settlePlannedVisitsOfDay\(\{ managerHrId: viewer\.hrId, planId: textOrNull\(saved\.plan_id\), date: draft\.date, isTest \}\);/, "every save settles the day");
  assert.match(
    code("src/lib/phoenix-crm/server/manager-plan-report.ts"),
    /visit\.isUnplanned \|\| !visit\.planSlotId \|\| !isManagerPlanSent\(planOf\.get\(visit\.managerHrId\)\?\.status \?\? null\)/,
    "the report lists a visit with no half-day as unplanned instead of dropping it",
  );

  // ── 5. Two With-my-manager halves with different people are two visits to make ─────────────────
  const srKey = (seniorHrIds: string[]) =>
    managerEvidenceKey({ kind: "with_senior", repSeatId: null, date: "2026-12-23", customerId: null, managerCustomerId: null, areaSeatId: "T-1", seniorHrIds });
  assert.notEqual(srKey(["A-1"]), srKey(["A-2"]), "a morning with one manager and an afternoon with another do not share evidence");
  assert.equal(srKey(["A-1", "A-2"]), srKey(["A-2", "A-1"]), "the same people on both halves are still one visit to make");
  assert.equal(srKey([]), "sr|2026-12-23|T-1", "a half that names nobody keeps the key it always had");
  assert.deepEqual(
    countManagerOutcomes([
      { outcome: "done", gone: false, evidenceKey: srKey(["A-1"]) },
      { outcome: "not_done", gone: false, evidenceKey: srKey(["A-2"]) },
    ]),
    { planned: 2, done: 1, notDone: 1 },
    "so the report counts both, one done and one missed",
  );

  // ── 6. Done with several managers needs ONE visit naming them all ───────────────────────────────
  const apart = new Set(["srv|T-1|2026-12-23|visit-1|A-1", "srv|T-1|2026-12-23|visit-2|A-2"]);
  assert.equal(oneVisitNamesEveryone(apart, "T-1", "2026-12-23", ["A-1", "A-2"]), false, "two visits naming one manager each are not a visit with both");
  assert.equal(oneVisitNamesEveryone(new Set([...apart, "srv|T-1|2026-12-23|visit-2|A-1"]), "T-1", "2026-12-23", ["A-1", "A-2"]), true, "one visit naming both is");
  assert.equal(oneVisitNamesEveryone(apart, "T-1", "2026-12-23", ["A-2"]), true, "one planned person is answered by one visit naming him");
  assert.equal(oneVisitNamesEveryone(apart, "T-2", "2026-12-23", ["A-1"]), false, "never by a visit in another territory");
  assert.equal(oneVisitNamesEveryone(apart, "T-1", "2026-12-23", []), false);
  assert.equal(oneVisitNamesEveryone(undefined, "T-1", "2026-12-23", ["A-1"]), false);

  // ── 7. An area is vacant only when every territory of it is ─────────────────────────────────────
  const names = new Map([["B-7", "Karim Adel"]]);
  assert.deepEqual(
    managerAreaChoices([seat("T-1", "Qena 1", null), seat("T-2", "Qena 1", "B-7"), seat("T-3", "Qena 2", null)], names).map((area) => [area.seatId, area.areaName, area.vacant, area.repName]),
    [
      ["T-1", "Qena 1", false, "Karim Adel"],
      ["T-3", "Qena 2", true, null],
    ],
    "an empty territory beside a held one never makes the area read vacant, and the held one names the rep",
  );
  assert.equal(
    managerAreaChoices([seat("T-1", "Qena 1", "B-7"), seat("T-2", "Qena 1", "B-8"), seat("T-4", "Qena 1", "B-7")], new Map([...names, ["B-8", "Sara Kamal"]]))[0]?.repName,
    "Karim Adel and Sara Kamal",
    "an area two reps hold names them both, each once",
  );
  const empty = seat("T-1", "Qena 1", null);
  assert.equal(isVacantOwnListArea([empty, seat("T-2", "Qena 1", "B-7")], empty), false, "an own-list customer is judged by the whole area");
  assert.equal(isVacantOwnListArea([empty, seat("T-3", "Qena 2", "B-7")], empty), true, "and another area's rep does not hold it");
  assert.equal(isVacantOwnListArea([], empty), true, "a seat outside his reach answers for itself");
  assert.equal(isVacantOwnListArea([empty], undefined), false);
  assert.match(code("src/lib/phoenix-crm/server/manager-customers.ts"), /vacant: seats\.every\(\(seat\) => isVacantTerritory\(seat\)\)/, "the area's own customer list asks every territory too");
  assert.match(plans, /vacant: held === null,/, "and so does the plan board's area list");

  // ── 8. A manager whose team has not started is never sent to the closed form ────────────────────
  assert.equal(plans.includes("still planned on the Weekly Plan form"), false, "the legacy form refuses every write since 14 Nov 2026");

  // ── 9, 12, 13. A Conflict Request is keyed by its half-day's own plan, date and half ────────────
  const sharing = code("src/lib/phoenix-crm/server/manager-plan-sharing.ts");
  assert.match(sharing, /requested: openAsked\.has\(`\$\{conflictHalfKey\(slot\.planId, slot\.date, slot\.half\)\}\|\$\{conflictSubject\(/, "the board's Requested mark asks the half-day and who it is about");
  const indexAt = sqlLines.indexOf("create unique index if not exists phoenix_crm_manager_plan_conflicts_one_open_uniq");
  assert.notEqual(indexAt, -1, "the migration adds the one-open-request index");
  assert.equal(sqlLines[indexAt + 1], "  on public.phoenix_crm_manager_plan_conflicts (plan_id, plan_date, half, from_hr_id)");
  assert.equal(sqlLines[indexAt + 2], "  where status = 'open';");

  // ── 10. "Already saved" only when the visit with that client ref is HIS ─────────────────────────
  assert.equal(isClientRefCollision({ code: "23505", message: 'duplicate key value violates unique constraint "phoenix_crm_manager_visits_client_ref_uniq"' }), true);
  assert.equal(isClientRefCollision({ code: "23505", message: 'duplicate key value violates unique constraint "phoenix_crm_manager_visits_customer_day_uniq"' }), false, "a second visit to the customer that day is a different refusal");
  assert.equal(isClientRefCollision(null), false);
  assert.match(code("src/lib/phoenix-crm/server/manager-missed-records.ts"), /\.eq\("client_ref", entry\.clientRef\)\.eq\("manager_hr_id", subject\.hrId\)/, "and the missed record's own manager only");

  // ── 14. An ask whose day passed undecided holds no date ─────────────────────────────────────────
  assert.equal(askHoldsItsDate("pending", "2026-12-20", "2026-12-21"), false, "a Sunday nobody answered no longer takes a place on Monday");
  assert.equal(askHoldsItsDate("first_approved", "2026-12-20", "2026-12-21"), false);
  assert.equal(askHoldsItsDate("pending", "2026-12-21", "2026-12-21"), true, "an ask for today is still live");
  assert.equal(askHoldsItsDate("approved", "2026-12-20", "2026-12-21"), true, "an approved day was used: it still counts");
  assert.equal(askHoldsItsDate("refused", "2026-12-22", "2026-12-21"), false);
  assert.equal(askHoldsItsDate("expired", "2026-12-22", "2026-12-21"), false);
  assert.match(code("src/lib/phoenix-crm/server/manager-single-visit-days.ts"), /asks\s*\.filter\(\(ask\) => askHoldsItsDate\(ask\.status, ask\.visitDate, cairoToday\)\)/, "the screen and the save read that rule");
  assert.ok(
    sqlLines.includes("      and (d.status = 'approved' or (d.status in ('pending', 'first_approved') and d.visit_date >= v_today))"),
    "and the database counts the week's asked days the same way",
  );

  // ── 15. The phone-arrival read is paged, never cut at 500 ───────────────────────────────────────
  const arrivals = bodyOf(code("src/lib/phoenix-crm/server/manager-plan-readers.ts"), "export async function loadManagerPhoneArrivals(");
  assert.match(arrivals, /await fetchAllRowsKeyset<Row>\(/, "every matching visit is read");
  assert.equal(/\.limit\(/.test(arrivals), false, "no hard limit can drop an arrival");
}
