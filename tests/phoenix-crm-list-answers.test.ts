import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import type { PhoenixCrmViewer } from "../src/lib/phoenix-crm/server/access.ts";
import { loadFocusList, pushFocusCustomer } from "../src/lib/phoenix-crm/server/focus-list.ts";
import { decideListRequest, sfeBringBack, sfeDropFromList } from "../src/lib/phoenix-crm/server/list.ts";
import { buildPhoenixCrmListTemplate, type ListTemplateCustomer } from "../src/lib/phoenix-crm/server/list-template-workbook.ts";
import { importListTemplate } from "../src/lib/phoenix-crm/server/list-template.ts";
import { loadPhoenixCrmOrg } from "../src/lib/phoenix-crm/server/org.ts";
import { forgetPhoenixCrmConfig } from "../src/lib/phoenix-crm/server/settings.ts";
import { stripSqlComments } from "./support/comment-strip.ts";
import { rpcCalls, withPostgrestStandIn, writesTo, type Row, type Seen, type StandIn } from "./support/postgrest-stand-in.ts";

/**
 * Phoenix CRM — what a list decision and the Focus list ANSWER (review of 23 Dec 2026). Each case calls the real
 * door against the shared in-memory PostgREST.
 *
 *   1. The manager who took a request's first step and presses again, on the page or in Telegram, is told it is with
 *      SFE, and an add he graded differently the second time is told which grades were saved. Nobody else is.
 *   2. The SFE's own drop or bring-back is filed and decided in one database call.
 *   3. The Focus list's picker holds the viewer's own territories: a rep with two, a manager who holds one.
 *   4. A "Campaign visit" holder is not pushed onto the Focus list by its id, and a push sent again is the row he has.
 *   5. The "Already on the list" sheet gives a waiting customer his own hours, never a namesake's, archived or waiting beside him,
 *      and a day to a line stays two days.
 *
 * Break direction: take the first-step answer out of `decideListRequest` and case 1 is refused, its grade check and
 * the changed grade is answered as saved, its note check and so is the changed note; go back to two calls in `sfeDropFromList` and case 2 fails; build
 * `territories` from the seats read or the managed ones alone and case 3 fails; drop the holder check or the 23505
 * read from `pushFocusCustomer` and case 4 fails; drop the standing check or the printed id from
 * `readTemplateHoursRows`, or the hidden column from the sheet, and case 5 fails.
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
  // The note he sent the first time is the one SFE reads: another one is not saved, and he is told so.
  await run(world({ phoenix_crm_customers: [customer(1)], phoenix_crm_list_requests: [{ ...waitingForSfe, manager_note: "Moved to Alexandria" }] }, { phoenix_crm_decide_request: decide }), async (seen) => {
    assert.equal((await decideListRequest(await manager(), { ...press, note: " Moved to  Alexandria" })).stage, "sfe", "the same note is the same answer");
    assert.equal((await decideListRequest(await manager(), press)).stage, "sfe", "and no note at all changes nothing");
    await assert.rejects(decideListRequest(await manager(), { ...press, note: "Retired" }), /saved with your first note/, "a new note is not saved");
    assert.equal(rpcCalls(seen, "phoenix_crm_decide_request").length, 0);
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

  // A tap in Telegram names no step at all.
  const tap = { requestId: id(90), decision: "approve", note: null };
  await run(standIn(), async (seen) => {
    assert.equal((await decideListRequest(await manager(), tap)).stage, "sfe", "his tap, delivered twice, reads the answer he already has");
    assert.equal(rpcCalls(seen, "phoenix_crm_decide_request").length, 0);
  });
  await run(world({ phoenix_crm_customers: [customer(1)], phoenix_crm_list_requests: [{ ...waitingForSfe, manager_decided_by_hr_id: "LA-SFE-1" }] }, { phoenix_crm_decide_request: decide }), async (seen) => {
    await decideListRequest(await sfe(), tap);
    assert.equal(rpcCalls(seen, "phoenix_crm_decide_request").length, 1, "a tap by the SFE Manager is the SFE step, whoever took the first");
  });

  // An add carries the grades he chose. Sent again it is the same answer; graded again it is not saved, and says so.
  const add = { ...waitingForSfe, kind: "add", approved_grade: "A", potential_grade: "AA" };
  const graded = (approvedGrade: string, potentialGrade: string) => ({ ...press, approvedGrade, potentialGrade });
  await run(world({ phoenix_crm_customers: [customer(1)], phoenix_crm_list_requests: [add] }, { phoenix_crm_decide_request: decide }), async (seen) => {
    assert.equal((await decideListRequest(await manager(), graded("A", "AA"))).status, "pending", "the same grades are the same answer");
    for (const changed of [graded("B", "AA"), graded("A", "BB")]) {
      await assert.rejects(decideListRequest(await manager(), changed), /already saved with grade A and potential AA/, "another grade is told which one was saved");
    }
    assert.equal(rpcCalls(seen, "phoenix_crm_decide_request").length, 0);
  });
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

/** 2. The SFE's own drop or bring-back: filed and decided together, or not at all. */
async function theSfeFilesAndDecidesInOneCall(): Promise<void> {
  const failed = { status: 500, body: { code: "57014", message: "canceling statement due to statement timeout" } };
  const doors = [
    { kind: "drop", press: async () => sfeDropFromList(await sfe(), { seatId: NASR, customerId: id(1), reason: "moved" }) },
    { kind: "restore", press: async () => sfeBringBack(await sfe(), { seatId: NASR, customerId: id(1) }) },
  ];
  const halves = ["phoenix_crm_create_request", "phoenix_crm_decide_request", "phoenix_crm_withdraw_request"];
  for (const { kind, press } of doors) {
    await run(world({ phoenix_crm_customers: [customer(1)] }, { phoenix_crm_file_and_decide_request: () => ({ request_id: id(91), customer_name: "x", final: true }) }), async (seen) => {
      assert.equal((await press()).requestId, id(91));
      const calls = rpcCalls(seen, "phoenix_crm_file_and_decide_request").map((call) => (call.body as Row).p as Row);
      assert.equal(calls.length, 1, `${kind}: one call`);
      assert.deepEqual(
        [calls[0]!.kind, calls[0]!.first_stage, calls[0]!.stage, calls[0]!.decision, calls[0]!.actor_hr_id, calls[0]!.customer_id],
        [kind, "sfe", "sfe", "approve", "LA-SFE-1", id(1)],
        `${kind}: filed at the SFE step and approved there`,
      );
      for (const half of halves) assert.equal(rpcCalls(seen, half).length, 0, `${kind}: never ${half} on its own`);
    });
    await run(world({ phoenix_crm_customers: [customer(1)] }, { phoenix_crm_file_and_decide_request: () => failed }), async () => {
      await assert.rejects(press(), (error: { message?: string }) => /statement timeout/.test(String(error.message)), `${kind}: he reads the failure itself`);
    });
  }
  // The two halves stay the module's own functions, called inside one: a failure in the second undoes the first.
  const sql = stripSqlComments(readFileSync("supabase/migrations/20261223220325_phoenix_crm_file_and_decide_request.sql", "utf8"));
  assert.match(sql, /v_filed := public\.phoenix_crm_create_request\(p\);\s+v_decided := public\.phoenix_crm_decide_request\(/);
  assert.doesNotMatch(sql, /exception\s+when/i, "and nothing inside it catches that failure");
  assert.match(sql, /revoke execute on function public\.phoenix_crm_file_and_decide_request\(jsonb\) from public, anon, authenticated;/);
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

/** 4b. A push whose answer was lost, sent again: the unique index refuses the second row, and he has the first. */
async function aRepeatedPushIsTheRowHeHas(): Promise<void> {
  const held: Row = { id: id(70), seat_id: NASR, customer_id: id(1), is_test: false, returned_at: null, reason: "High prescriber", reason_pick: null, pushed_by_hr_id: REP };
  const again = { seatId: NASR, customerId: id(1), reason: "High  prescriber " };
  const standIn = (row: Row): StandIn => ({
    ...world({ phoenix_crm_customers: [customer(1)], phoenix_crm_focus_customers: [row] }),
    failWrites: { phoenix_crm_focus_customers: { status: 409, body: { code: "23505", message: "duplicate key value violates unique constraint" } } },
  });
  const rep = () => viewerOf(REP, [NASR], []);
  await run(standIn(held), async () => assert.deepEqual(await pushFocusCustomer(await rep(), again), { focusId: id(70) }, "his own press again is the row he already has"));
  const refused = async (row: Row, body: Row, why: string) =>
    run(standIn(row), async () => assert.rejects(pushFocusCustomer(await rep(), body), /already on the Focus list/, why));
  await refused({ ...held, pushed_by_hr_id: MANAGER }, again, "somebody else's push is still already there");
  await refused(held, { ...again, reason: "Writes a competitor" }, "and a different reason was not saved, so he is not told it was");
}

/** 5. The upload reads back a waiting customer's own hours, through the real workbook and the real door. */
async function theSheetGivesTheWaitingCustomerHisOwnHours(): Promise<void> {
  const line = (name: string, status: string, daysAndHours: string | null, acceptsHours: boolean, customerId: string | null = null): ListTemplateCustomer => ({
    acceptsHours, customerId, daysAndHours, grade: "A", listType: "PM", name, speciality: null, status,
  });
  const existing = [
    line("Dr Ahmed Ali", "In the Archive", "Sat 10:00 AM – 12:00 PM", false),
    line("Ahmed Ali", "Waiting to be validated", null, true),
    line("Mona Samy", "Waiting to be validated", null, true),
    // Two people, one folded name, both waiting: only the id printed beside each tells the upload whose hours are whose.
    line("Hany Adel", "Waiting to be validated", null, true, id(31)),
    line("Dr Hany Adel", "Waiting to be validated", null, true, id(32)),
  ];
  const typed: Record<string, string> = { "Ahmed Ali": "Mon 5:00 PM - 8:00 PM", "Mona Samy": "Sat 10-12\nMon 5-8", "Hany Adel": "Sat 5-8", "Dr Hany Adel": "Mon 5-8" };
  await run(world({}, { phoenix_crm_load_list_customers: () => ({ loaded: [], skipped: [], hours_set: [] }) }), async (seen) => {
    const { default: ExcelJS } = await import("exceljs");
    const blank = await buildPhoenixCrmListTemplate({ existing, generatedAtIso: "2026-12-23T08:00:00Z", lineName: "Pedia", preparedFor: "SFE", repName: null, seatId: NASR, territoryName: "Nasr City" });
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(blank as never);
    const sheet = workbook.getWorksheet("Already on the list");
    assert.ok(sheet, "the sheet that prints who is already there");
    let hoursColumn = 0;
    sheet.eachRow((row) => {
      row.eachCell((cell, column) => { if (String(cell.value ?? "") === "Days and hours") hoursColumn = column; });
      const hours = typed[String(row.getCell(2).value ?? "")];
      if (hours && hoursColumn > 0) row.getCell(hoursColumn).value = hours;
    });
    const idColumn = sheet.getColumn(hoursColumn + 1);
    assert.equal(idColumn.hidden, true, "the id is on the sheet and out of sight");
    const form = new FormData();
    form.set("seatId", NASR);
    form.set("file", new File([new Uint8Array(await workbook.xlsx.writeBuffer())], "list.xlsx", { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
    await importListTemplate(await sfe(), form);
    const sent = ((rpcCalls(seen, "phoenix_crm_load_list_customers")[0]?.body as Row).p as { hours: Array<{ customer_id: string | null; name: string; timings: Array<Row> }> }).hours;
    assert.deepEqual(
      sent.map((row) => [row.customer_id, row.name, ...row.timings.map((timing) => `${timing.weekday}:${timing.startMinute}-${timing.endMinute}`)]),
      [
        [null, "Ahmed Ali", "1:1020-1200"],
        [null, "Mona Samy", "6:600-720", "1:1020-1200"],
        [id(31), "Hany Adel", "6:1020-1200"],
        [id(32), "Dr Hany Adel", "1:1020-1200"],
      ],
      "his own Monday evening, never the archived namesake's Saturday; a day to a line is two days; and each waiting namesake's hours go with his own id",
    );
  });
}

export async function runPhoenixCrmListAnswersTests(): Promise<void> {
  await aSecondPressOfTheFirstStep();
  await theSfeFilesAndDecidesInOneCall();
  await thePickerHoldsHisOwnTerritories();
  await aCampaignHolderIsNotPushed();
  await aRepeatedPushIsTheRowHeHas();
  await theSheetGivesTheWaitingCustomerHisOwnHours();
}
