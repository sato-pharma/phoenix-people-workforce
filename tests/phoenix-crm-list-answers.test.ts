import assert from "node:assert/strict";

import type { PhoenixCrmViewer } from "../src/lib/phoenix-crm/server/access.ts";
import { loadFocusList, pushFocusCustomer } from "../src/lib/phoenix-crm/server/focus-list.ts";
import { decideListRequest, sfeBringBack, sfeDropFromList } from "../src/lib/phoenix-crm/server/list.ts";
import { loadPhoenixCrmOrg } from "../src/lib/phoenix-crm/server/org.ts";
import { forgetPhoenixCrmConfig } from "../src/lib/phoenix-crm/server/settings.ts";
import { rpcCalls, withPostgrestStandIn, writesTo, type Row, type Seen, type StandIn } from "./support/postgrest-stand-in.ts";

/**
 * Phoenix CRM — what a list decision and the Focus list ANSWER (review of 23 Dec 2026). Each case calls the real
 * door against the shared in-memory PostgREST.
 *
 *   1. The manager who took a request's first step and presses again is told it is with SFE; nobody else is.
 *   2. The SFE's own drop or bring-back leaves no request waiting when its decision fails.
 *   3. The Focus list's picker holds the viewer's own territories: a rep with two, a manager who holds one.
 *   4. A "Campaign visit" holder is not pushed onto the Focus list by its id.
 *
 * Break direction: take the first-step answer out of `decideListRequest` and case 1 is refused; decide outside
 * `decideOwnFiling` and case 2 withdraws nothing; build `territories` from the seats read or the managed ones
 * alone and case 3 fails; drop the holder check from `pushFocusCustomer` and case 4 inserts a row.
 */

const NASR = "SEAT-LA-NASR";
const HELIO = "SEAT-LA-HELIO";
const DISTRICT = "SEAT-LA-DM";
const REP = "LA-REP-1";
const REP_TWO = "LA-REP-2";
const MANAGER = "LA-DM-1";
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const seatRow = (seatId: string, over: Row): Row => ({
  seat_id: seatId, parent_seat_id: null, seat_tier: "REP", path: [seatId], occupant_hr_id: null, line_code: "PED", line_name: "Pedia", area_code: "CA1", area_name: "Cairo 1",
  region_code: "CA", region_name: "Cairo", seat_label: seatId, is_other_pseudo_dm: false, ...over,
});
/** One district manager over two territories; who sits on each is the case's own. */
const organogram = (nasr: string, helio: string): Row[] => [
  seatRow(DISTRICT, { seat_tier: "DM", occupant_hr_id: MANAGER, area_name: null }),
  seatRow(NASR, { parent_seat_id: DISTRICT, path: [DISTRICT, NASR], occupant_hr_id: nasr, area_name: "Nasr City" }),
  seatRow(HELIO, { parent_seat_id: DISTRICT, path: [DISTRICT, HELIO], occupant_hr_id: helio, area_name: "Heliopolis" }),
];
const customer = (n: number, over: Row = {}): Row => ({
  id: id(n), seat_id: NASR, line_code: "PED", list_type: "PM", name: "سلمى نبيل فؤاد", speciality: null, grade: "A", status: "active", is_test: false, campaign_visit_holder: false,
  reference_contact_crm_id: null, validated_at: "2026-11-15T09:00:00+00:00", ...over,
});

const world = (tables: Record<string, Row[]>, rpc: StandIn["rpc"] = {}): StandIn => ({
  rpc: { phoenix_crm_customer_merged_away: () => false, ...rpc },
  tables: {
    au_v_org_tree: organogram(REP, REP_TWO),
    phoenix_crm_customers: [], phoenix_crm_places: [], phoenix_crm_validation_reviews: [], phoenix_crm_list_requests: [], phoenix_crm_list_events: [], phoenix_crm_shared_places: [],
    phoenix_crm_focus_customers: [], phoenix_crm_settings: [], phoenix_crm_line_rollout: [], phoenix_crm_ramadan_overrides: [], phoenix_crm_visits: [], in_app_notifications: [], employees: [],
    ...structuredClone(tables),
  },
});
const run = (standIn: StandIn, body: (seen: Seen[]) => Promise<void>) => withPostgrestStandIn(standIn, body, { resets: [forgetPhoenixCrmConfig] });

/** A signed-in person over this organogram: the territories he holds, and the ones he manages. */
async function viewerOf(hrId: string, holds: string[], manages: string[], over: Partial<PhoenixCrmViewer> = {}): Promise<PhoenixCrmViewer> {
  const org = await loadPhoenixCrmOrg();
  const seatsOf = (seatIds: string[]) => seatIds.map((seatId) => org.seats.get(seatId)!);
  return {
    hrId, role: "Medical Rep", access: {}, isSuperAdmin: false, isSfeManager: false, isTestPersona: false, canCreate: true, canApprove: true, canUpdate: true, org,
    config: { settings: {} }, cairoToday: "2026-12-23", visitDay: "2026-12-23", openLines: new Set(["PED"]), ownTerritories: seatsOf(holds), waitingTerritories: [],
    scopeTerritories: seatsOf([...new Set([...holds, ...manages])]), waitingScopeTerritories: [], managerSeats: [], ...over,
  } as unknown as PhoenixCrmViewer;
}
const manager = (hrId = MANAGER) => viewerOf(hrId, [], [NASR, HELIO], { role: "District Manager" });
const sfe = () => viewerOf("LA-SFE-1", [], [NASR, HELIO], { role: "SFE Manager", isSfeManager: true });

/** 1. The first step, answered again by the manager who took it. */
async function aSecondPressOfTheFirstStep(): Promise<void> {
  const waitingForSfe: Row = {
    id: id(90), seat_id: NASR, is_test: false, kind: "drop", status: "pending", stage: "sfe", manager_decided_at: "2026-12-23T10:00:00+00:00", manager_decided_by_hr_id: MANAGER,
    customer_id: id(1), returned_from_stage: null, decided_by_hr_id: null, admin_decided_by_hr_id: null,
  };
  const decide = () => ({ request_id: id(90), final: true, status: "approved", kind: "drop", customer_id: id(1), customer_name: "x", requested_by_hr_id: null });
  const standIn = () => world({ phoenix_crm_customers: [customer(1)], phoenix_crm_list_requests: [waitingForSfe] }, { phoenix_crm_decide_request: decide });
  const press = { requestId: id(90), decision: "approve", stage: "manager" };

  await run(standIn(), async (seen) => {
    assert.deepEqual(
      await decideListRequest(await manager(), press),
      { requestId: id(90), status: "pending", stage: "sfe", final: false },
      "his own second press reads the answer he already has: approved by him, waiting for SFE",
    );
    assert.equal(rpcCalls(seen, "phoenix_crm_decide_request").length, 0, "and decides nothing a second time");
  });
  const refused = async (who: () => Promise<PhoenixCrmViewer>, over: Row, why: string) =>
    run(standIn(), async (seen) => {
      const viewer = await who();
      await assert.rejects(decideListRequest(viewer, { ...press, ...over }), /only the SFE Manager decides that step/, why);
      assert.equal(rpcCalls(seen, "phoenix_crm_decide_request").length, 0, why);
    });
  await refused(() => manager("LA-DM-2"), {}, "another manager did not take that step, so he is told whose it is");
  await refused(manager, { decision: "refuse", note: "Not ours" }, "a refusal is a different decision, never answered as his approval");
  await refused(manager, { stage: "sfe" }, "a press that names the SFE step is not his first step again");
  await run(standIn(), async (seen) => {
    assert.equal((await decideListRequest(await sfe(), { ...press, stage: "sfe" })).final, true);
    assert.equal(rpcCalls(seen, "phoenix_crm_decide_request").length, 1, "the SFE Manager's own press still decides");
  });
  // The Administrator took the manager's step himself: his press at the SFE step is a new decision (owner, 21 Dec 2026).
  const administrator = () => viewerOf("B-10", [], [NASR, HELIO], { role: "Super Admin", isSuperAdmin: true });
  const takenByHim = world({ phoenix_crm_customers: [customer(1)], phoenix_crm_list_requests: [{ ...waitingForSfe, manager_decided_by_hr_id: "B-10" }] }, { phoenix_crm_decide_request: decide });
  await run(takenByHim, async (seen) => {
    assert.equal((await decideListRequest(await administrator(), { ...press, stage: "sfe" })).final, true);
    assert.equal(rpcCalls(seen, "phoenix_crm_decide_request").length, 1, "the Administrator's press at the SFE step decides it");
  });
}

/** 2. A request the SFE files for himself never outlives a decision that failed. */
async function aFailedDecisionLeavesNothingWaiting(): Promise<void> {
  const failed = { status: 500, body: { code: "57014", message: "canceling statement due to statement timeout" } };
  const doors = [
    { name: "a drop", press: async () => sfeDropFromList(await sfe(), { seatId: NASR, customerId: id(1), reason: "moved" }) },
    { name: "a bring-back", press: async () => sfeBringBack(await sfe(), { seatId: NASR, customerId: id(1) }) },
  ];
  for (const door of doors) {
    const filed = { phoenix_crm_create_request: () => ({ request_id: id(91), stage: "sfe", customer_name: "x" }) };
    await run(world({ phoenix_crm_customers: [customer(1)] }, { ...filed, phoenix_crm_decide_request: () => failed, phoenix_crm_withdraw_request: () => ({ request_id: id(91) }) }), async (seen) => {
      await assert.rejects(door.press(), (error: { message?: string }) => /statement timeout/.test(String(error.message)), `${door.name}: he reads the failure itself`);
      assert.deepEqual(
        rpcCalls(seen, "phoenix_crm_withdraw_request").map((call) => (call.body as Row).p),
        [{ seat_id: NASR, actor_hr_id: "LA-SFE-1", is_test: false, request_id: id(91) }],
        `${door.name}: the request just filed is withdrawn`,
      );
    });
    await run(world({ phoenix_crm_customers: [customer(1)] }, { ...filed, phoenix_crm_decide_request: () => failed, phoenix_crm_withdraw_request: () => ({ status: 500, body: { message: "gone too" } }) }), async () => {
      await assert.rejects(door.press(), (error: { message?: string }) => /statement timeout/.test(String(error.message)), `${door.name}: a withdrawal that fails too never hides the first failure`);
    });
    await run(world({ phoenix_crm_customers: [customer(1)] }, { ...filed, phoenix_crm_decide_request: () => ({ request_id: id(91), final: true }) }), async (seen) => {
      assert.equal((await door.press()).requestId, id(91));
      assert.equal(rpcCalls(seen, "phoenix_crm_withdraw_request").length, 0, `${door.name}: a decision that landed withdraws nothing`);
    });
  }
}

/** 3. Every territory he holds is on the picker. */
async function thePickerHoldsHisOwnTerritories(): Promise<void> {
  const ask = (seatId: string) => ({ seatId, test: false, from: null, to: null });
  const read = async (tables: Record<string, Row[]>, who: () => Promise<PhoenixCrmViewer>, seatId: string) => {
    let view: Awaited<ReturnType<typeof loadFocusList>> | null = null;
    await run(world(tables), async () => { view = await loadFocusList(await who(), ask(seatId)); });
    const { mode, selected, territories, canPickAll, period } = view!;
    return { mode, selected, seats: territories.map((entry) => entry.seatId), canPickAll, tracked: period !== null };
  };
  const both = { au_v_org_tree: organogram(REP, REP) };
  const repOfTwo = () => viewerOf(REP, [NASR, HELIO], []);
  assert.deepEqual(await read(both, repOfTwo, ""), { mode: "rep", selected: NASR, seats: [NASR, HELIO], canPickAll: false, tracked: false }, "a rep with two territories can reach the second");
  assert.deepEqual(await read(both, repOfTwo, HELIO), { mode: "rep", selected: HELIO, seats: [NASR, HELIO], canPickAll: false, tracked: false }, "and the first again from there");
  assert.deepEqual((await read({}, () => viewerOf(REP, [NASR], []), "")).seats, [NASR], "a rep with one sees one");

  const acting = { au_v_org_tree: organogram(MANAGER, REP_TWO) };
  const managerWithOwn = () => viewerOf(MANAGER, [NASR], [HELIO], { role: "District Manager" });
  assert.deepEqual(await read(acting, managerWithOwn, ""), { mode: "manager", selected: "all", seats: [NASR, HELIO], canPickAll: true, tracked: true }, "a manager who holds a territory finds it on the picker");
  assert.deepEqual(await read(acting, managerWithOwn, NASR), { mode: "rep", selected: NASR, seats: [NASR, HELIO], canPickAll: true, tracked: false }, "opens it with no tracking of himself, and can go back to his reps");
}

/** 4. A "Campaign visit" holder is on no screen, so it is not put on the Focus list by its id either. */
async function aCampaignHolderIsNotPushed(): Promise<void> {
  const rep = () => viewerOf(REP, [NASR], []);
  const tables = { phoenix_crm_customers: [customer(1), customer(2, { campaign_visit_holder: true })] };
  const push = (n: number) => ({ seatId: NASR, customerId: id(n), reason: "High prescriber" });
  await run(world(tables), async (seen) => {
    await assert.rejects(pushFocusCustomer(await rep(), push(2)), /not on this territory's list/);
    assert.equal(writesTo(seen, "phoenix_crm_focus_customers").length, 0, "nothing is saved");
  });
  await run(world(tables), async (seen) => {
    await pushFocusCustomer(await rep(), push(1));
    assert.equal(writesTo(seen, "phoenix_crm_focus_customers").length, 1, "a real PM customer still goes on");
  });
}

export async function runPhoenixCrmListAnswersTests(): Promise<void> {
  await aSecondPressOfTheFirstStep();
  await aFailedDecisionLeavesNothingWaiting();
  await thePickerHoldsHisOwnTerritories();
  await aCampaignHolderIsNotPushed();
}
