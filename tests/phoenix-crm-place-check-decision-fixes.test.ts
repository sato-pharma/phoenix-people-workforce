import assert from "node:assert/strict";

import type { PhoenixCrmViewer } from "../src/lib/phoenix-crm/server/access.ts";
import { loadPhoenixCrmOrg } from "../src/lib/phoenix-crm/server/org.ts";
import { forgetPhoenixCrmConfig } from "../src/lib/phoenix-crm/server/settings.ts";
import { loadSharedPlaceRefusalsForCustomers } from "../src/lib/phoenix-crm/server/shared-places.ts";
import { blockedReasonFor } from "../src/lib/phoenix-crm/server/trusted-point.ts";
import { restoreValidation } from "../src/lib/phoenix-crm/server/validation-reviews.ts";
import { rpcCalls, withPostgrestStandIn, type Row, type Seen, type StandIn } from "./support/postgrest-stand-in.ts";

/**
 * Phoenix CRM — Place checks: three decision paths the code review of 23 Dec 2026 found wrong, each CALLED
 * against the shared in-memory PostgREST.
 *
 *  1. "Approve it after all" on a customer seated in a rejected building. The service brought the building
 *     back first, through its own door; that return put back to waiting the review he had pressed (every
 *     review the building's rejection closed), and the take-back's database function then refused it as
 *     `review_not_rejected`: building back, customer still waiting, "Already decided" on screen. The
 *     function brings the building back itself, in the transaction that approves the place (run on
 *     production inside a transaction raised to roll back: review approved, building active, customer
 *     validated), so the service calls it alone and follows the building's other customers after it.
 *  2. The trusted-point gate. A pending review holds only while its place is active (14 Nov 2026); the gate
 *     answered the active place first, so its waiting sentence was reached only by a review nobody can
 *     decide, and a place really held read "already has a validated place".
 *  3. Why a customer waits to be captured again. A seat rejected on its own row before its building was
 *     rejected read the building's reason and decider.
 *
 * Break direction: call `restoreSharedPlace` before the function again and case 1 sees the building's own
 * RPC; take the follow-up out and its seat read is gone; answer the active place first again in
 * `blockedReasonFor` and case 2's held place reads the wrong sentence and its orphan review blocks; drop
 * `retiredTogether` and case 3's second customer is in the map.
 */

const SEAT = "SEAT-PED-1";
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const seatRow: Row = {
  seat_id: SEAT, parent_seat_id: null, seat_tier: "REP", path: [SEAT], occupant_hr_id: "R-PED", line_code: "PED", line_name: "PED",
  area_code: "CA1", area_name: "Cairo 1", region_code: "CA", region_name: "Cairo", seat_label: SEAT, is_other_pseudo_dm: false,
};

const world = (tables: Record<string, Row[]>, rpc: StandIn["rpc"] = {}): StandIn => ({
  rpc: { phoenix_crm_restamp_visit_locations: () => ({ visits: 0 }), ...rpc },
  tables: {
    au_v_org_tree: [seatRow],
    phoenix_crm_customers: [], phoenix_crm_places: [], phoenix_crm_validation_reviews: [], phoenix_crm_shared_places: [], phoenix_crm_list_requests: [],
    phoenix_crm_settings: [], phoenix_crm_line_rollout: [], phoenix_crm_ramadan_overrides: [], phoenix_crm_visits: [], in_app_notifications: [], employees: [],
    ...structuredClone(tables),
  },
});

const run = (standIn: StandIn, body: (seen: Seen[]) => Promise<void>) => withPostgrestStandIn(standIn, body, { resets: [forgetPhoenixCrmConfig] });

/** The Super Admin, over the one seat of the stand-in. */
async function superAdmin(): Promise<PhoenixCrmViewer> {
  const org = await loadPhoenixCrmOrg();
  const seats = [...org.seats.values()];
  return {
    hrId: "B-10", role: "Super Admin", access: {}, isSuperAdmin: true, isSfeManager: false, isTestPersona: false, canCreate: true, canApprove: true, canUpdate: true, org,
    config: { settings: {} }, cairoToday: "2026-12-23", visitDay: "2026-12-23", openLines: new Set(["PED"]), ownTerritories: seats, waitingTerritories: [], scopeTerritories: seats,
    waitingScopeTerritories: [], managerSeats: [],
  } as unknown as PhoenixCrmViewer;
}

/** 1. The take-back of a customer in a rejected building is ONE database call, and the building is followed after it. */
async function aRejectedBuildingComesBackInsideTheTakeBack(): Promise<void> {
  const rejectedAt = "2026-12-20T10:00:00.123456+00:00";
  const building = id(900);
  const tables = {
    phoenix_crm_shared_places: [{ id: building, seat_id: SEAT, name: "مركز الشفاء", status: "retired", retired_at: rejectedAt, decided_at: rejectedAt, is_test: false }],
    phoenix_crm_customers: [
      { id: id(1), seat_id: SEAT, line_code: "PED", list_type: "PM", name: "سامي فؤاد جرجس", status: "pending", is_test: false },
      { id: id(2), seat_id: SEAT, line_code: "PED", list_type: "PM", name: "هاني رمزي عزيز", status: "pending", is_test: false },
    ],
    phoenix_crm_places: [
      { id: id(11), customer_id: id(1), seat_id: SEAT, shared_place_id: building, status: "retired", retired_at: rejectedAt, is_test: false },
      { id: id(12), customer_id: id(2), seat_id: SEAT, shared_place_id: building, status: "retired", retired_at: rejectedAt, is_test: false },
    ],
    phoenix_crm_validation_reviews: [{ id: id(21), place_id: id(11), customer_id: id(1), seat_id: SEAT, status: "rejected", decided_at: rejectedAt, decided_by_hr_id: "B-10", is_test: false }],
  };
  const standIn = world(tables, {
    // The database function as it answers for the Super Admin: it brings the building back itself, with
    // every seat its rejection retired, then approves the place he pressed.
    phoenix_crm_restore_validation: (_args, db) => {
      db.tables.phoenix_crm_shared_places[0].status = "active";
      for (const place of db.tables.phoenix_crm_places) place.status = "active";
      for (const customer of db.tables.phoenix_crm_customers) customer.status = "active";
      db.tables.phoenix_crm_validation_reviews[0].status = "approved";
      return { review_id: id(21), status: "approved", seat_id: SEAT, customer_id: id(1), place_id: id(11), is_test: false, validated: true, waiting_for_building: false, renamed: false, building_restored: true };
    },
    phoenix_crm_restore_shared_place: () => ({ shared_place_id: building, name: "مركز الشفاء", places_restored: 2, validated: [], still_waiting: [] }),
  });
  await run(standIn, async (seen) => {
    const answer = await restoreValidation(await superAdmin(), { reviewId: id(21) });
    assert.deepEqual(answer, { reviewId: id(21), validated: true, renamed: false, waitingForBuilding: false }, "the take-back answers approved and validated");
    assert.equal(rpcCalls(seen, "phoenix_crm_restore_shared_place").length, 0, "🔴 the building is never brought back before the function: that return reopened the review he pressed");
    assert.equal(rpcCalls(seen, "phoenix_crm_restore_validation").length, 1, "one call, which brings the building back in its own transaction");
    const tookBack = seen.findIndex((entry) => entry.kind === "rpc" && entry.rpc === "phoenix_crm_restore_validation");
    const seatsRead = seen.findIndex(
      (entry, index) => index > tookBack && entry.kind === "read" && entry.table === "phoenix_crm_places" && (entry.params.get("shared_place_id") ?? "").includes(building),
    );
    assert.ok(seatsRead > tookBack, "🔴 and the building's other customers are followed up once it is back: its seats are read after the take-back");
  });

  // A building that was never retired is not followed: there is nothing of it to follow.
  const single = world(
    {
      phoenix_crm_customers: [tables.phoenix_crm_customers[0]],
      phoenix_crm_places: [{ id: id(11), customer_id: id(1), seat_id: SEAT, shared_place_id: null, status: "retired", retired_at: rejectedAt, is_test: false }],
      phoenix_crm_validation_reviews: tables.phoenix_crm_validation_reviews,
    },
    { phoenix_crm_restore_validation: () => ({ review_id: id(21), status: "approved", seat_id: SEAT, customer_id: id(1), place_id: id(11), is_test: false, validated: true, waiting_for_building: false, renamed: false, building_restored: false }) },
  );
  await run(single, async (seen) => {
    await restoreValidation(await superAdmin(), { reviewId: id(21) });
    assert.equal(
      seen.filter((entry) => entry.kind === "read" && entry.table === "phoenix_crm_places" && (entry.params.get("shared_place_id") ?? "").startsWith("in.")).length,
      0,
      "a single clinic's take-back reads no building's seats",
    );
  });
}

/** 2. The trusted-point gate asks the held place first, and counts a pending review only while its place is active. */
async function theTrustedPointGateReadsAHoldAsAHold(): Promise<void> {
  const customer = { id: id(1), status: "pending", listType: "PM" } as const;
  const review = (placeNo: number): Row => ({ id: id(20 + placeNo), customer_id: id(1), place_id: id(placeNo), status: "pending" });
  const place = (placeNo: number, status: string): Row => ({ id: id(placeNo), customer_id: id(1), status });
  const answerFor = async (tables: Record<string, Row[]>): Promise<string | null> => {
    let answer: string | null = "not asked";
    await run(world(tables), async () => {
      answer = await blockedReasonFor(customer);
    });
    return answer;
  };
  const waiting = "This customer's place is waiting on Place checks. Decide it there first.";
  const inUse = "This customer already has a validated place. Move that place instead.";
  assert.equal(await answerFor({ phoenix_crm_places: [place(11, "active")], phoenix_crm_validation_reviews: [review(11)] }), waiting, "🔴 a place the door is holding reads as waiting on Place checks");
  assert.equal(await answerFor({ phoenix_crm_places: [place(11, "active")] }), inUse, "a place in use that nothing holds reads as validated");
  assert.equal(
    await answerFor({ phoenix_crm_places: [place(11, "retired")], phoenix_crm_validation_reviews: [review(11)] }),
    null,
    "🔴 a review left on a place no longer in use holds nobody: Place checks does not list it, so he is not sent there",
  );
  assert.equal(
    await answerFor({ phoenix_crm_places: [place(11, "retired"), place(12, "active")], phoenix_crm_validation_reviews: [review(11)] }),
    inUse,
    "and beside another place in use it is still the place in use that answers",
  );
  assert.equal(await answerFor({}), null, "a customer with no place and no review can be validated");
}

/** 3. A building's reason is shown only for a seat the building's own rejection retired. */
async function aSeatRejectedOnItsOwnKeepsItsOwnReason(): Promise<void> {
  const buildingRejectedAt = "2026-12-10T09:30:00.654321+00:00";
  const building = id(900);
  const tables = {
    phoenix_crm_shared_places: [{ id: building, name: "مركز الشفاء", status: "retired", refusal_reason: "no_sign", decided_by_hr_id: "B-10", decided_at: buildingRejectedAt, retired_at: buildingRejectedAt }],
    phoenix_crm_places: [
      // Sent back by the building's rejection: the one instant, on the building and on the seat.
      { id: id(11), customer_id: id(1), shared_place_id: building, created_by_hr_id: "R-PED", status: "retired", retired_at: buildingRejectedAt },
      // Rejected on its own row nine days before the building was.
      { id: id(12), customer_id: id(2), shared_place_id: building, created_by_hr_id: "R-PED", status: "retired", retired_at: "2026-12-01T08:00:00+00:00" },
    ],
  };
  await run(world(tables), async () => {
    const refusals = await loadSharedPlaceRefusalsForCustomers([id(1), id(2)]);
    assert.deepEqual([...refusals.keys()], [id(1)], "🔴 only the customer the building's rejection sent back reads the building's reason");
    assert.deepEqual(refusals.get(id(1)), {
      repHrId: "R-PED",
      sharedPlaceId: building,
      sharedPlaceName: "مركز الشفاء",
      refusalReason: "no_sign",
      decidedByHrId: "B-10",
      decidedAt: buildingRejectedAt,
    });
  });
}

export async function runPhoenixCrmPlaceCheckDecisionFixesTests(): Promise<void> {
  await aRejectedBuildingComesBackInsideTheTakeBack();
  await theTrustedPointGateReadsAHoldAsAHold();
  await aSeatRejectedOnItsOwnKeepsItsOwnReason();
}
