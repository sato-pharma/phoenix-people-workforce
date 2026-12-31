import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import type { PhoenixCrmViewer } from "../src/lib/phoenix-crm/server/access.ts";
import { followLineTwinCopiesQuietly, shareAcrossLinesQuietly } from "../src/lib/phoenix-crm/server/line-twins.ts";
import { decideListRequest, withdrawListRequest } from "../src/lib/phoenix-crm/server/list.ts";
import { buildPhoenixCrmListTemplate } from "../src/lib/phoenix-crm/server/list-template-workbook.ts";
import { importListTemplate } from "../src/lib/phoenix-crm/server/list-template.ts";
import { loadPhoenixCrmOrg } from "../src/lib/phoenix-crm/server/org.ts";
import { forgetPhoenixCrmConfig } from "../src/lib/phoenix-crm/server/settings.ts";
import { stripComments } from "./support/comment-strip.ts";
import { rpcCalls, withPostgrestStandIn, type Row, type Seen, type StandIn } from "./support/postgrest-stand-in.ts";

/**
 * Phoenix CRM — validated on one line is validated on all three, WHICHEVER SIDE COMES SECOND (owner,
 * 17 Dec 2026: "FIX THE FAULT").
 *
 * The rule ran only after a validation, and a customer still waiting returned at once. On production that
 * left 21 doctors waiting for a photo another line had already given: 14 loaded from a sheet after their
 * twins were validated, and 7 whose twin was validated by the add approval, the one validating door that
 * never asked. Each case below CALLS the real door against the shared in-memory PostgREST and reads the
 * `phoenix_crm_share_line_validation` calls it made.
 *
 * Break direction: make `shareAcrossLinesQuietly` skip `pending` rows again and cases 1, 2, 5 and 6 fail; take the
 * call out of `importListTemplate` and case 2 fails, out of `decideListRequest` and case 3 fails, out of
 * `withdrawListRequest` and case 6 fails; let a waiting arrival open his whole family and case 1's
 * neighbour is shared; drop `loadBuildingRejections` and case 4 fails.
 */

const SEATS = { aif: "SEAT-AIF-1", cns: "SEAT-CNS-1", pedia: "SEAT-PED-1" } as const;
const LINE_OF: Record<string, string> = { [SEATS.aif]: "AIF", [SEATS.cns]: "CNS", [SEATS.pedia]: "PED" };
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const seatRow = (seatId: string): Row => ({
  seat_id: seatId, parent_seat_id: null, seat_tier: "REP", path: [seatId], occupant_hr_id: `R-${LINE_OF[seatId]}`, line_code: LINE_OF[seatId], line_name: LINE_OF[seatId],
  area_code: "CA1", area_name: "Cairo 1", region_code: "CA", region_name: "Cairo", seat_label: seatId, is_other_pseudo_dm: false,
});
const customer = (n: number, seat: string, over: Row = {}): Row => ({
  id: id(n), seat_id: seat, line_code: LINE_OF[seat], list_type: "PM", name: "سعد ناجي محروس", speciality: null, customer_type: null, phone: null, status: "pending", validated_at: null,
  validated_by_hr_id: null, full_name_held: null, reference_contact_crm_id: null, is_test: false, ...over,
});
const validated = (n: number, seat: string, over: Row = {}): Row => customer(n, seat, { status: "active", validated_at: "2026-11-15T09:00:00+00:00", validated_by_hr_id: `R-${LINE_OF[seat]}`, ...over });
const place = (n: number, customerNo: number, seat: string, over: Row = {}): Row => ({
  id: id(n), customer_id: id(customerNo), seat_id: seat, point_source: "photo", lat: 30.05, lon: 31.23, accuracy_meters: 8, captured_at: "2026-11-15T09:00:00+00:00", status: "active", is_test: false,
  shared_place_id: null, retired_at: null, trusted_basis: null, ...over,
});

const world = (tables: Record<string, Row[]>, rpc: StandIn["rpc"] = {}): StandIn => ({
  rpc: {
    phoenix_crm_share_line_validation: (args) => ({ customer_id: (args.p as Row).customer_id }),
    phoenix_crm_copy_line_clinics: (args) => ({ customer_id: (args.p as Row).customer_id, place_ids: (args.p as Row).source_place_ids, skipped_places: {} }),
    phoenix_crm_restamp_visit_locations: () => ({ visits: 0 }),
    ...rpc,
  },
  tables: {
    au_v_org_tree: Object.values(SEATS).map(seatRow),
    phoenix_crm_customers: [], phoenix_crm_places: [], phoenix_crm_validation_reviews: [], phoenix_crm_list_requests: [], phoenix_crm_shared_places: [],
    phoenix_crm_settings: [], phoenix_crm_line_rollout: [], phoenix_crm_ramadan_overrides: [], phoenix_crm_visits: [], in_app_notifications: [], employees: [],
    ...structuredClone(tables),
  },
});

const shared = (seen: Seen[]): string[] => rpcCalls(seen, "phoenix_crm_share_line_validation").map((call) => String(((call.body as Row).p as Row).customer_id)).sort();
const moved = (seen: Seen[]): number => rpcCalls(seen, "phoenix_crm_move_place").length;
const run = (standIn: StandIn, body: (seen: Seen[]) => Promise<void>) => withPostgrestStandIn(standIn, body, { resets: [forgetPhoenixCrmConfig] });

/** The Super Admin, over the three seats of the stand-in. */
async function superAdmin(): Promise<PhoenixCrmViewer> {
  const org = await loadPhoenixCrmOrg();
  const seats = [...org.seats.values()];
  return {
    hrId: "B-10", role: "Super Admin", access: {}, isSuperAdmin: true, isSfeManager: false, isTestPersona: false, canCreate: true, canApprove: true, canUpdate: true, org,
    config: { settings: {} }, cairoToday: "2026-12-17", visitDay: "2026-12-17", openLines: new Set(Object.values(LINE_OF)), ownTerritories: seats, waitingTerritories: [], scopeTerritories: seats,
    waitingScopeTerritories: [], managerSeats: [],
  } as unknown as PhoenixCrmViewer;
}

/** The Pedia rep, on their own seat: only a rep withdraws a rep's request. */
async function pediaRep(): Promise<PhoenixCrmViewer> {
  const admin = await superAdmin();
  const own = admin.ownTerritories.filter((seat) => seat.seatId === SEATS.pedia);
  return { ...admin, hrId: "R-PED", role: "Medical Rep", isSuperAdmin: false, canApprove: false, ownTerritories: own, scopeTerritories: own };
}

/** 1. A waiting customer takes the validation his twin already had — he alone, and no place is moved for him. */
async function aWaitingArrivalIsOffered(): Promise<void> {
  const tables = {
    phoenix_crm_customers: [
      customer(1, SEATS.pedia),
      validated(2, SEATS.cns),
      validated(3, SEATS.aif),
      // The same first two names, waiting and validated: somebody else's family business.
      customer(4, SEATS.pedia, { name: "سعد ناجي عبدالله" }),
      validated(5, SEATS.cns, { name: "سعد ناجي عبدالله" }),
    ],
    // 40 m apart: a VALIDATION merges them, an arrival must not.
    phoenix_crm_places: [place(12, 2, SEATS.cns), place(13, 3, SEATS.aif, { lat: 30.05036 }), place(15, 5, SEATS.cns, { lat: 30.06 })],
  };
  await run(world(tables), async (seen) => {
    await shareAcrossLinesQuietly(id(1));
    assert.deepEqual(shared(seen), [id(1)], "the arrival is validated from his twin, and nobody else is touched");
    assert.equal(moved(seen), 0, "a waiting arrival never moves a validated place");
  });
  await run(world(tables), async (seen) => {
    await shareAcrossLinesQuietly(id(2));
    assert.deepEqual(shared(seen), [id(1), id(4)], "a validation still opens its name's whole family");
    assert.equal(moved(seen), 1, "and still joins twins on one point");
  });
  await run(world({ phoenix_crm_customers: [customer(1, SEATS.pedia)] }), async (seen) => {
    await shareAcrossLinesQuietly(id(1));
    assert.deepEqual(shared(seen), [], "with no validated twin he waits for his own photo");
  });
}

/** 2. A loaded sheet: every row with a validated twin, in one read of the area. */
async function aLoadedSheetIsOffered(): Promise<void> {
  const names = ["سعد ناجي محروس", "مريم رؤوف مطر", "سامي كمال دربيل"];
  const standIn = world(
    { phoenix_crm_customers: [validated(21, SEATS.cns), validated(22, SEATS.cns, { name: names[1] })], phoenix_crm_places: [place(31, 21, SEATS.cns), place(32, 22, SEATS.cns, { lat: 30.07 })] },
    {
      phoenix_crm_load_list_customers: (args, db) => {
        const rows = (args.p as { customers: Row[] }).customers.map((row, at) => customer(41 + at, SEATS.pedia, { name: row.name }));
        db.tables.phoenix_crm_customers.push(...rows);
        return { loaded: rows.map((row, at) => ({ customer_id: row.id, name: row.name, row: at + 2 })), skipped: [], hours_set: [] };
      },
    },
  );
  await run(standIn, async (seen) => {
    const { default: ExcelJS } = await import("exceljs");
    const blank = await buildPhoenixCrmListTemplate({ existing: [], generatedAtIso: "2026-12-17T08:00:00Z", lineName: "Pedia", preparedFor: "SFE", repName: null, seatId: SEATS.pedia, territoryName: "Cairo 1" });
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(blank as never);
    const sheet = workbook.getWorksheet("Customers");
    assert.ok(sheet);
    let header = 0;
    sheet.eachRow((row, at) => { if (!header && String(row.getCell(1).value ?? "") === "List") header = at; });
    assert.ok(header > 0, "the template's own header row");
    // The row under the header carries the template's own hints; the customers start below it.
    names.forEach((name, at) => {
      sheet.getRow(header + 2 + at).getCell(1).value = "PM";
      sheet.getRow(header + 2 + at).getCell(2).value = name;
    });
    const form = new FormData();
    form.set("seatId", SEATS.pedia);
    form.set("file", new File([new Uint8Array(await workbook.xlsx.writeBuffer())], "list.xlsx", { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
    const viewer = await superAdmin();
    const before = seen.length;
    const result = await importListTemplate(viewer, form);
    assert.equal(result.loaded, 3, `every row loads: ${JSON.stringify(result.refused)}`);
    assert.deepEqual(shared(seen), [id(41), id(42)], "the two with a validated twin are validated, the third waits");
    const areaReads = seen.slice(before).filter((entry) => entry.kind === "read" && entry.table === "phoenix_crm_validation_reviews" && entry.params.get("status") === "eq.pending");
    const pages = new Set(areaReads.map((entry) => entry.params.get("offset") ?? "0"));
    assert.equal(areaReads.length, pages.size, "the area is read once for the sheet, never once per row");
  });
}

const request = (n: number, customerNo: number, seat: string, over: Row = {}): Row => ({
  id: id(n), seat_id: seat, is_test: false, kind: "add", status: "pending", stage: "sfe", manager_decided_at: "2026-12-05T10:00:00+00:00", customer_id: id(customerNo), returned_from_stage: null,
  decided_by_hr_id: null, manager_decided_by_hr_id: null, admin_decided_by_hr_id: null, ...over,
});
const decided = (over: Row): Row => ({ request_id: id(90), final: true, status: "approved", requested_by_hr_id: null, customer_name: "x", ...over });

/** 3. The add approval validates the customer itself, so it shares him; a grade change does not. */
async function anApprovedAddIsShared(): Promise<void> {
  const tables = {
    phoenix_crm_customers: [customer(51, SEATS.cns, { status: "outside" }), customer(52, SEATS.aif)],
    phoenix_crm_places: [place(61, 51, SEATS.cns)],
  };
  const admit = (kind: string): StandIn["rpc"] => ({
    phoenix_crm_decide_request: (_args, db) => {
      Object.assign(db.tables.phoenix_crm_customers[0], { status: "active", validated_at: "2026-12-05T16:00:00+00:00", validated_by_hr_id: "R-CNS" });
      return decided({ kind, customer_id: id(51) });
    },
  });
  await run(world({ ...tables, phoenix_crm_list_requests: [request(90, 51, SEATS.cns)] }, admit("add")), async (seen) => {
    await decideListRequest(await superAdmin(), { requestId: id(90), decision: "approve" });
    assert.deepEqual(shared(seen), [id(52)], "the customer the approval validated validates his twin");
  });
  await run(world({ ...tables, phoenix_crm_list_requests: [request(90, 51, SEATS.cns, { kind: "grade", stage: null })] }, admit("grade")), async (seen) => {
    await decideListRequest(await superAdmin(), { requestId: id(90), decision: "approve" });
    assert.deepEqual(shared(seen), [], "a grade change validates nobody, so it asks nothing");
  });
}

/** 4. 🔴 The Super Admin's rejection of a BUILDING is never undone in silence, whoever arrives. */
async function aRejectedBuildingHolds(): Promise<void> {
  const at = "2026-12-15T21:55:08.123456+00:00";
  const tables = (over: { building?: Row; reviews?: Row[]; own?: Row } = {}) => ({
    phoenix_crm_customers: [customer(71, SEATS.aif), validated(72, SEATS.pedia)],
    phoenix_crm_places: [place(81, 71, SEATS.aif, { point_source: "shared_place", status: "retired", retired_at: at, shared_place_id: id(99), ...over.own }), place(82, 72, SEATS.pedia)],
    phoenix_crm_shared_places: [{ id: id(99), status: "retired", decided_at: at, refusal_reason: "schedule_missing", ...over.building }],
    phoenix_crm_validation_reviews: over.reviews ?? [],
  });
  const review = (decidedAt: string): Row => ({ id: id(95), customer_id: id(71), place_id: id(81), kind: "validation", status: "approved", decided_at: decidedAt, refusal_reason: null, is_test: false, seat_id: SEATS.aif });
  const sharedBy = async (over: Parameters<typeof tables>[0], subject: number): Promise<string[]> => {
    let found: string[] = [];
    await run(world(tables(over)), async (seen) => {
      await shareAcrossLinesQuietly(id(subject));
      found = shared(seen);
    });
    return found;
  };
  assert.deepEqual(await sharedBy({}, 71), [], "he arrives again: he waits for the Super Admin");
  assert.deepEqual(await sharedBy({}, 72), [], "his twin is validated: he still waits");
  assert.deepEqual(await sharedBy({ reviews: [review("2026-12-05T11:00:00+00:00")] }, 71), [], "an approval OLDER than the rejection does not answer it");
  assert.deepEqual(await sharedBy({ reviews: [review("2026-12-16T11:00:00+00:00")] }, 71), [id(71)], "a later approval does");
  assert.deepEqual(await sharedBy({ building: { decided_at: "2026-10-01T08:00:00+00:00", status: "active" } }, 71), [id(71)], "a place taken out of a building still in use is not a rejected building");
  // The hospital the building IS (23 Dec 2026): a place of its own that names the building in its basis, and an approved review.
  const own: Row = { point_source: "photo", shared_place_id: null, trusted_basis: { kind: "approved_building", shared_place_id: id(99) } };
  assert.deepEqual(await sharedBy({ own, reviews: [review("2026-12-05T11:00:00+00:00")] }, 71), [], "🔴 the building's own hospital waits too, though its review still says approved");
  assert.deepEqual(await sharedBy({ own, reviews: [review("2026-12-05T11:00:00+00:00")] }, 72), [], "whichever line is validated");
  assert.deepEqual(await sharedBy({ own: { ...own, trusted_basis: { kind: "trusted_point" } } }, 71), [id(71)], "a retired place of any other kind is no building's rejection");
}

/** 5. A copy whose source was removed is offered to the third line — the step that returned at once before. */
async function aRemovedSourceOffersItsCopies(): Promise<void> {
  const tables = {
    phoenix_crm_customers: [customer(101, SEATS.cns), customer(102, SEATS.pedia), validated(103, SEATS.aif)],
    phoenix_crm_places: [
      place(111, 101, SEATS.cns, { status: "retired" }),
      place(112, 102, SEATS.pedia, { point_source: "line_twin", status: "retired", trusted_basis: { source_place_id: id(111) } }),
      place(113, 103, SEATS.aif),
    ],
  };
  await run(world(tables), async (seen) => {
    await followLineTwinCopiesQuietly([id(111)], { visitFarMeters: 500, weakGpsMeters: 100 }, { retired: true, keepDistances: true });
    assert.deepEqual(shared(seen), [id(102)], "the copy's doctor takes the third line's validation, and the removed source's own row is left as it was");
  });
}

/** 6. A drop request kept him out; withdrawn, he is offered again. The database answers with no customer. */
async function aWithdrawnDropIsOffered(): Promise<void> {
  const standIn = world(
    { phoenix_crm_customers: [customer(121, SEATS.pedia), validated(122, SEATS.cns)], phoenix_crm_places: [place(131, 122, SEATS.cns)], phoenix_crm_list_requests: [request(91, 121, SEATS.pedia, { kind: "drop" })] },
    {
      phoenix_crm_withdraw_request: (_args, db) => {
        db.tables.phoenix_crm_list_requests[0].status = "withdrawn";
        return { request_id: id(91), kind: "drop", customer_name: "x" };
      },
    },
  );
  await run(standIn, async (seen) => {
    await withdrawListRequest(await pediaRep(), { seatId: SEATS.pedia, requestId: id(91) });
    assert.deepEqual(shared(seen), [id(121)]);
  });
}

/** 6b. A clinic one line added after both were validated is copied to the other, and no visit is measured again (owner, 24 Dec 2026: "Fix it"). */
async function aSecondClinicFollows(): Promise<void> {
  const tables = (over: { review?: boolean } = {}) => ({
    phoenix_crm_customers: [validated(141, SEATS.cns), validated(142, SEATS.pedia), customer(143, SEATS.aif, { name: "سامي كمال دربيل" })],
    phoenix_crm_places: [place(151, 141, SEATS.cns), place(152, 142, SEATS.pedia), place(153, 141, SEATS.cns, { lat: 30.07 })],
    phoenix_crm_validation_reviews: over.review ? [{ id: id(96), customer_id: id(141), place_id: id(153), kind: "validation", status: "pending", decided_at: null, refusal_reason: null, is_test: false, seat_id: SEATS.cns }] : [],
  });
  const copies = (seen: Seen[]) => rpcCalls(seen, "phoenix_crm_copy_line_clinics").map((call) => (call.body as Row).p as Row);
  await run(world(tables()), async (seen) => {
    await shareAcrossLinesQuietly(id(141));
    assert.deepEqual(
      copies(seen),
      [{ seat_id: SEATS.pedia, customer_id: id(142), is_test: false, actor_hr_id: "SYSTEM", source_place_ids: [id(153)] }],
      "the second clinic goes to the Pedia list, by the system",
    );
    assert.equal(rpcCalls(seen, "phoenix_crm_restamp_visit_locations").length, 0, "🔴 and no visit already logged is measured again");
  });
  await run(world(tables({ review: true })), async (seen) => {
    await shareAcrossLinesQuietly(id(141));
    assert.deepEqual(copies(seen), [], "a clinic still waiting for the Super Admin is copied to nobody");
  });
}

/** 7. Every other door that puts a customer on a list, or completes his name, asks too (comments stripped). */
function everyDoorAsks(): void {
  const code = (path: string) => stripComments(readFileSync(new URL(`../src/lib/phoenix-crm/server/${path}`, import.meta.url), "utf8").replace(/\r\n/g, "\n"));
  const bodyOf = (path: string, name: string) => {
    const source = code(path);
    const start = source.indexOf(`function ${name}(`);
    assert.ok(start >= 0, `${path} has ${name}`);
    const next = source.indexOf("\nexport ", start);
    return source.slice(start, next < 0 ? undefined : next);
  };
  for (const [path, name] of [
    ["list.ts", "addPlace"],
    ["list.ts", "sfeBringBack"],
    ["list.ts", "moveCustomerToSeat"],
    ["list.ts", "renameCustomer"],
    ["customer-name-edit.ts", "editCustomerName"],
    ["customer-list-type.ts", "changeCustomerListType"],
    ["full-name-reviews.ts", "decideHeldFullName"],
    ["administrator-reversals.ts", "reverseRequest"],
  ] as const) {
    assert.match(bodyOf(path, name), /await afterResponse\([^]*?shareAcrossLinesQuietly\(/, `${name} offers the customer to his twins, after the reply`);
  }
}

export async function runPhoenixCrmLineTwinArrivalTests(): Promise<void> {
  await aWaitingArrivalIsOffered();
  await aLoadedSheetIsOffered();
  await anApprovedAddIsShared();
  await aRejectedBuildingHolds();
  await aRemovedSourceOffersItsCopies();
  await aWithdrawnDropIsOffered();
  await aSecondClinicFollows();
  everyDoorAsks();
}
