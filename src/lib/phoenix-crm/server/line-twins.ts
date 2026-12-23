/**
 * Phoenix CRM — one doctor on the three lines' lists: the read and the write (owner, 2026-11-12: "if it is
 * one place in the three or one customer, then and it is validated, make in the three lines validation";
 * "You will compare only in the Phoenix validated customers"; "Both").
 *
 * The rule is `line-twins.ts`; this file feeds it and carries out what it plans:
 *
 *   - `shareAcrossLinesQuietly(customerIds)` — after any validation, the doctor's rows on the other two lines
 *     of his area: validated twins whose points agree move onto one point, then waiting twins take the
 *     validation as copies, and a clinic a validated twin still lacks is copied to him (owner, 2026-12-24).
 *     After a customer ARRIVES on a list still waiting, he takes the validation his
 *     twin already had. Best effort and silent: what it follows has already happened.
 *   - `runLineTwinPass` — the same over the whole country, for scripts/phoenix-crm-line-twins.ts (dry by
 *     default).
 *   - `followLineTwinCopiesQuietly(placeIds)` — the database moves a copy with its source
 *     (phoenix_crm_places_line_twin_follow); this re-measures the copies' visits after a move made here or
 *     on the Move place screen.
 *
 * 🔴 THE SYSTEM IS THE ACTOR (`SIGNBOARD_SYSTEM_ACTOR`, shown as "The system"), never a person: nobody
 * decided these rows by hand. A share's `validated_by_hr_id` is the source line's validator.
 *
 * 🔴 EVERY READ IS PAGED — a bare read answers its first 1,000 rows and says nothing.
 *
 * Account: docs/phoenix-crm-line-twins.md.
 */

import { withdrawInAppNotificationsByEventKeyPrefix } from "@/lib/notifications/in-app";
import { logError } from "@/lib/observability/log";
import {
  LINE_TWIN_MOVE_REASON,
  planLineTwinClinics,
  planLineTwinMerges,
  planLineTwinShares,
  planSharesAfter,
  sameNameFamilies,
  twinNameWords,
  type LineTwinClinicCopy,
  type LineTwinInput,
  type LineTwinMove,
  type LineTwinShare,
  type LineTwinSharePlan,
  type TwinCustomer,
  type TwinPlace,
  type TwinSubject,
} from "@/lib/phoenix-crm/line-twins";
import type { OrgIndex } from "@/lib/phoenix-crm/scope";
import { callPhoenixCrm, chunk, numberOrNull, selectByIds, throwIfError } from "@/lib/phoenix-crm/server/db";
import { loadPhoenixCrmOrg } from "@/lib/phoenix-crm/server/org";
import { readEveryPage } from "@/lib/phoenix-crm/server/paged-read";
import { loadPhoenixCrmConfig } from "@/lib/phoenix-crm/server/settings";
import { SIGNBOARD_SYSTEM_ACTOR } from "@/lib/phoenix-crm/server/signboard-holds";
import { customerKindText } from "@/lib/phoenix-crm/speciality-list";
import { restampVisitLocationsQuietly } from "@/lib/phoenix-crm/server/visit-locations";
import type { PhoenixCrmSettings } from "@/lib/phoenix-crm/types";
import { getSupabaseAdmin } from "@/lib/supabase/server";

type Row = Record<string, unknown>;
type Settings = Pick<PhoenixCrmSettings, "visitFarMeters" | "weakGpsMeters">;

function text(value: unknown): string | null {
  const cleaned = typeof value === "string" ? value.trim() : "";
  return cleaned ? cleaned : null;
}

const CUSTOMER_COLUMNS =
  "id, seat_id, line_code, list_type, name, speciality, customer_type, phone, status, validated_at, validated_by_hr_id, full_name_held, reference_contact_crm_id";
const PLACE_COLUMNS = "id, customer_id, seat_id, point_source, lat, lon, accuracy_meters, captured_at";
const LOCATION_COLUMNS =
  "id, status, lat, lon, accuracy_meters, address, zone, brick_id, brick_name, brick_distance_km, brick_lookup, area_code, area_name, region_code, region_name";

/**
 * Every "validate this one again" notice ever raised about one customer, by key prefix.
 *
 * Phoenix CRM validation audit, 14 Nov 2026. The word belongs to `validationNotConfirmedKeyPrefix` in
 * server/validation-reviews.ts, which imports this file — so it is restated here rather than imported
 * back, and `tests/phoenix-crm-validation-audit-reviews.test.ts` holds the two equal.
 */
function validateAgainNoticeKeyPrefix(customerId: string): string {
  return `phoenix_crm:validation_not_confirmed:${customerId}:`;
}

/**
 * Answer the rep's "validate again" notice about a customer the system has just validated without him.
 *
 * Phoenix CRM validation audit, 14 Nov 2026: a customer validated from another line (a share), or
 * brought back with his building (server/shared-places.ts, which imports this file and so asks here),
 * kept a bell asking for a photo nobody needs any more. In-app only, like the notice itself; nothing is
 * sent and nobody is told. Never throws: the validation it follows has already happened.
 */
export async function withdrawValidateAgainNoticeQuietly(customerId: string | null | undefined): Promise<void> {
  const id = text(customerId);
  if (!id) return;
  try {
    await withdrawInAppNotificationsByEventKeyPrefix(validateAgainNoticeKeyPrefix(id));
  } catch (error) {
    logError("Phoenix CRM validate-again notice not withdrawn", { labels: { event: "phoenix_crm_validate_again_withdraw_failed" }, error });
  }
}

/** Where to look: one world (real or test), the whole country or the seats of one area. */
export type WorldScope = { isTest: boolean; seatIds: string[] | null };

/** What the look-alike list compares beside the name (server/line-lookalikes.ts); the rule never reads it. */
type TwinContact = { phone: string | null; referenceContactId: string | null };

export type TwinWorld = LineTwinInput & { contacts: Map<string, TwinContact> };

async function readAll(table: string, columns: string, scope: WorldScope, tune: (query: any) => any, what: string): Promise<Row[]> { // eslint-disable-line @typescript-eslint/no-explicit-any
  const read = await readEveryPage<Row>(
    () => {
      let query = tune(getSupabaseAdmin().from(table).select(columns).eq("is_test", scope.isTest));
      if (scope.seatIds) query = query.in("seat_id", scope.seatIds);
      return query.order("id", { ascending: true });
    },
    { maxRows: 100_000, whenFull: "refuse", what, uniqueBy: (row) => String(row.id), concurrentPages: scope.seatIds ? 1 : 4 },
  );
  throwIfError(read.error);
  return read.rows;
}

/**
 * The seats a REJECTED building took with it, each written as a decided review: rejecting a building retires
 * it and every place seated in it at the one instant it was decided, so `retired_at` = the building's
 * `decided_at` names exactly those (a seat rejected on its own carries its own time, and its own review).
 *
 * The hospital the building IS goes with it (23 Dec 2026): its place is its own, so the building is read from its
 * basis. Without it his approved review would still be the last word, and another line would validate it again.
 */
async function loadBuildingRejections(scope: WorldScope): Promise<Row[]> {
  const taken = await readAll(
    "phoenix_crm_places",
    "id, customer_id, shared_place_id, retired_at, trusted_basis",
    scope,
    (query) => query.eq("status", "retired").or("shared_place_id.not.is.null,trusted_basis->>kind.eq.approved_building"),
    "The places taken out of a building",
  );
  const seats = taken.map((row): Row => ({ ...row, shared_place_id: text(row.shared_place_id) ?? text((row.trusted_basis as Row | null)?.shared_place_id) }));
  const buildings = new Map(
    (await selectByIds<Row>("phoenix_crm_shared_places", "id, status, decided_at, refusal_reason", "id", [...new Set(seats.map((row) => String(row.shared_place_id)))])).map((row) => [
      String(row.id),
      row,
    ]),
  );
  return seats.flatMap((seat) => {
    const building = buildings.get(String(seat.shared_place_id));
    if (!building || building.status !== "retired" || !building.decided_at) return [];
    if (Date.parse(String(seat.retired_at)) !== Date.parse(String(building.decided_at))) return [];
    return [{ customer_id: seat.customer_id, status: "rejected", decided_at: building.decided_at, refusal_reason: building.refusal_reason }];
  });
}

/** Every AM and PM row of the scope, with its active places and what each row is waiting on. */
export async function loadTwinWorld(org: OrgIndex, scope: WorldScope): Promise<TwinWorld> {
  const [customerRows, placeRows, reviewRows, dropRows, decidedRows, buildingRejections] = await Promise.all([
    readAll("phoenix_crm_customers", CUSTOMER_COLUMNS, scope, (query) => query.in("list_type", ["AM", "PM"]).in("status", ["active", "pending"]), "The AM and PM customers"),
    readAll("phoenix_crm_places", PLACE_COLUMNS, scope, (query) => query.eq("status", "active"), "The active places"),
    readAll("phoenix_crm_validation_reviews", "id, customer_id, place_id", scope, (query) => query.eq("status", "pending"), "The validations waiting for the Super Admin"),
    readAll("phoenix_crm_list_requests", "id, seat_id, customer_id, reference_contact_crm_id", scope, (query) => query.eq("kind", "drop").eq("status", "pending"), "The drop requests waiting"),
    readAll(
      "phoenix_crm_validation_reviews",
      "id, customer_id, status, decided_at, refusal_reason",
      scope,
      (query) => query.eq("kind", "validation").in("status", ["approved", "rejected"]),
      "The validations already decided",
    ),
    loadBuildingRejections(scope),
  ]);
  // 🔴 A REJECTED CAPTURE IS NEVER UNDONE IN SILENCE (owner, 2026-11-23). His latest decided validation
  // review, per customer: when it is a rejection, the rule leaves the row to the Super Admin's list.
  const lastDecided = new Map<string, Row>();
  for (const row of decidedRows) {
    const id = text(row.customer_id);
    const at = Date.parse(String(row.decided_at ?? ""));
    if (!id || !Number.isFinite(at)) continue;
    const held = lastDecided.get(id);
    if (!held || Date.parse(String(held.decided_at)) < at) lastDecided.set(id, row);
  }
  // 🔴 AND SO IS THE REJECTION OF THE BUILDING HE WAS SEATED IN (17 Dec 2026). It writes no review of its own,
  // so his latest review could still read "approved" — or not exist — while the Super Admin had just sent him
  // back, and the rule would have validated him from another line in silence.
  for (const row of buildingRejections) {
    const id = String(row.customer_id);
    const held = lastDecided.get(id);
    if (!held || Date.parse(String(held.decided_at)) < Date.parse(String(row.decided_at))) lastDecided.set(id, row);
  }
  // 🔴 A REVIEW WAITS ONLY WHILE ITS PLACE IS IN USE (owner, 14 Nov 2026, the items the audit left). A
  // rejected building and a place removed from the list leave their pending review pending, and it is
  // nobody's to decide; counted here it kept the row "in review" and out of the line sharing for good.
  // The places are asked by id, never taken from this scope's own places: a review and its place can sit
  // on two territories. A place that could not be read holds the row, as before.
  const reviewedPlaces = await selectByIds<Row>("phoenix_crm_places", "id, status", "id", [...new Set(reviewRows.map((row) => String(row.place_id)))]);
  const reviewedPlaceStatus = new Map(reviewedPlaces.map((row) => [String(row.id), String(row.status)]));
  const inReview = new Set(
    reviewRows.filter((row) => (reviewedPlaceStatus.get(String(row.place_id)) ?? "active") === "active").map((row) => String(row.customer_id)),
  );
  const dropById = new Set(dropRows.map((row) => text(row.customer_id)).filter((id): id is string => id !== null));
  const dropByReference = new Set(dropRows.filter((row) => !text(row.customer_id) && row.reference_contact_crm_id !== null).map((row) => `${row.seat_id}|${row.reference_contact_crm_id}`));

  const customers: TwinCustomer[] = customerRows.map((row) => {
    const seat = org.seats.get(String(row.seat_id));
    const reference = row.reference_contact_crm_id === null || row.reference_contact_crm_id === undefined ? null : String(row.reference_contact_crm_id);
    return {
      id: String(row.id),
      seatId: String(row.seat_id),
      lineCode: seat?.lineCode ?? text(row.line_code),
      areaCode: seat?.areaCode ?? null,
      isTest: scope.isTest,
      listType: String(row.list_type),
      name: String(row.name ?? ""),
      speciality: customerKindText(text(row.customer_type), text(row.speciality)),
      status: String(row.status),
      validatedAt: text(row.validated_at),
      validatedByHrId: text(row.validated_by_hr_id),
      pendingReview: inReview.has(String(row.id)),
      pendingDrop: dropById.has(String(row.id)) || (reference !== null && dropByReference.has(`${row.seat_id}|${reference}`)),
      fullNameHeld: text(row.full_name_held) !== null,
      lastRejectedAt: lastDecided.get(String(row.id))?.status === "rejected" ? text(lastDecided.get(String(row.id))?.decided_at) : null,
      lastRejectedReason: lastDecided.get(String(row.id))?.status === "rejected" ? text(lastDecided.get(String(row.id))?.refusal_reason) : null,
    };
  });
  const contacts = new Map<string, TwinContact>(
    customerRows.map((row) => [
      String(row.id),
      {
        phone: text(row.phone),
        referenceContactId: row.reference_contact_crm_id === null || row.reference_contact_crm_id === undefined ? null : String(row.reference_contact_crm_id),
      },
    ]),
  );
  const placesInReview = new Set(reviewRows.map((row) => String(row.place_id)));
  const places: TwinPlace[] = placeRows.flatMap((row) => {
    const lat = numberOrNull(row.lat);
    const lon = numberOrNull(row.lon);
    if (lat === null || lon === null) return [];
    return [
      {
        id: String(row.id),
        customerId: String(row.customer_id),
        seatId: String(row.seat_id),
        pointSource: String(row.point_source ?? "pin"),
        lat,
        lon,
        accuracyMeters: numberOrNull(row.accuracy_meters),
        capturedAt: String(row.captured_at ?? ""),
        inReview: placesInReview.has(String(row.id)),
      },
    ];
  });
  return { customers, places, contacts };
}

// ── Carrying out the plan ────────────────────────────────────────────────────────────────────────

export type MergeOutcome = { moved: number; failed: number };

/** Each move goes through the audited `phoenix_crm_move_place`, onto the anchor's stored point and location. The actor is the system, or the Super Admin when his "Same customer" on the look-alike list asked for the join. */
export async function applyLineTwinMerges(moves: ReadonlyArray<LineTwinMove>, settings: Settings, actorHrId: string = SIGNBOARD_SYSTEM_ACTOR): Promise<MergeOutcome> {
  if (moves.length === 0) return { moved: 0, failed: 0 };
  const anchors = new Map(
    (await selectByIds<Row>("phoenix_crm_places", LOCATION_COLUMNS, "id", [...new Set(moves.map((move) => move.anchorPlaceId))])).map((row) => [String(row.id), row]),
  );
  const outcome: MergeOutcome = { moved: 0, failed: 0 };
  const movedPlaces: string[] = [];
  for (const move of moves) {
    const anchor = anchors.get(move.anchorPlaceId);
    if (!anchor || anchor.status !== "active") {
      outcome.failed += 1;
      continue;
    }
    try {
      await callPhoenixCrm<Row>("phoenix_crm_move_place", {
        p: {
          seat_id: move.seatId,
          actor_hr_id: actorHrId,
          is_test: move.isTest,
          place_id: move.placeId,
          reason: LINE_TWIN_MOVE_REASON,
          location: {
            lat: anchor.lat,
            lon: anchor.lon,
            accuracy_meters: anchor.accuracy_meters,
            address: anchor.address,
            zone: anchor.zone,
            brick_id: anchor.brick_id,
            brick_name: anchor.brick_name,
            brick_distance_km: anchor.brick_distance_km,
            brick_lookup: anchor.brick_lookup,
            area_code: anchor.area_code,
            area_name: anchor.area_name,
            region_code: anchor.region_code,
            region_name: anchor.region_name,
          },
        },
      });
      outcome.moved += 1;
      movedPlaces.push(move.placeId);
      await restampVisitLocationsQuietly({ seatId: move.seatId, isTest: move.isTest, customerId: move.customerId, actorHrId, settings, scope: "all" });
    } catch (error) {
      outcome.failed += 1;
      logError("Phoenix CRM line twin place not moved", { labels: { event: "phoenix_crm_line_twin_move_failed" }, error });
    }
  }
  await followLineTwinCopiesQuietly(movedPlaces, settings);
  return outcome;
}

type ShareOutcome = { validated: number; skipped: Record<string, number>; failed: number; validatedShares: LineTwinShare[] };

export async function applyLineTwinShares(plan: Pick<LineTwinSharePlan, "shares">, settings: Settings): Promise<ShareOutcome> {
  const outcome: ShareOutcome = { validated: 0, skipped: {}, failed: 0, validatedShares: [] };
  for (const share of plan.shares) {
    try {
      const result = await callPhoenixCrm<Row>("phoenix_crm_share_line_validation", {
        p: {
          seat_id: share.seatId,
          customer_id: share.customerId,
          is_test: share.isTest,
          actor_hr_id: SIGNBOARD_SYSTEM_ACTOR,
          source_place_ids: share.sourcePlaceIds,
          validated_by_hr_id: share.validatedByHrId,
        },
      });
      const skipped = text(result?.skipped);
      if (skipped) {
        outcome.skipped[skipped] = (outcome.skipped[skipped] ?? 0) + 1;
        continue;
      }
      outcome.validated += 1;
      outcome.validatedShares.push(share);
      // Phoenix CRM validation audit, 14 Nov 2026: validated from another line, so the bell that asked
      // his own rep for a new photo is answered. A share was the one validation that left it standing.
      await withdrawValidateAgainNoticeQuietly(share.customerId);
      // His visits from before he had a place are measured now, as after any validation.
      await restampVisitLocationsQuietly({ seatId: share.seatId, isTest: share.isTest, customerId: share.customerId, actorHrId: SIGNBOARD_SYSTEM_ACTOR, settings, scope: "unplaced" });
    } catch (error) {
      outcome.failed += 1;
      logError("Phoenix CRM line twin validation not shared", { labels: { event: "phoenix_crm_line_twin_share_failed" }, error });
    }
  }
  return outcome;
}

type ClinicOutcome = { copied: number; skipped: Record<string, number>; failed: number };

/**
 * A validated row takes the clinics its twin has and it lacks (`planLineTwinClinics`). The database asks every guard
 * again under the seat's lock, and refuses a clinic a person took off this list.
 *
 * 🔴 NO VISIT IS MEASURED AGAIN: "Add another clinic" measures none either, and a customer sent back keeps the
 * distances his visits were measured with (owner, 19 Nov 2026).
 */
export async function applyLineTwinClinics(copies: ReadonlyArray<LineTwinClinicCopy>): Promise<ClinicOutcome> {
  const outcome: ClinicOutcome = { copied: 0, skipped: {}, failed: 0 };
  for (const copy of copies) {
    try {
      const result = await callPhoenixCrm<Row>("phoenix_crm_copy_line_clinics", {
        p: { seat_id: copy.seatId, customer_id: copy.customerId, is_test: copy.isTest, actor_hr_id: SIGNBOARD_SYSTEM_ACTOR, source_place_ids: copy.sourcePlaceIds },
      });
      outcome.copied += Array.isArray(result?.place_ids) ? result.place_ids.length : 0;
      const whole = text(result?.skipped);
      const reasons = whole ? [whole] : Object.values((result?.skipped_places ?? {}) as Record<string, unknown>).map(String);
      for (const reason of reasons) outcome.skipped[reason] = (outcome.skipped[reason] ?? 0) + 1;
    } catch (error) {
      outcome.failed += 1;
      logError("Phoenix CRM second clinic not copied across the lines", { labels: { event: "phoenix_crm_line_twin_clinic_failed" }, error });
    }
  }
  return outcome;
}

/**
 * The copies of these places moved (or, with `retired`, were removed) with them in the database
 * (`phoenix_crm_places_line_twin_follow`); their customers' visits are measured again here. A removed
 * source sends its copies' doctors back to To validate, so each is then offered to the twins that are
 * still validated — validated on one line is validated on all three. Never throws.
 *
 * 🔴 `keepDistances` IS A SEND-BACK'S (owner, 19 Nov 2026: "Keep earlier distances"). A rejected place
 * measures none of its customer's visits again, and neither does it measure its copies' doctors' visits:
 * they keep the distances they were measured with. A MOVE and a mover's REMOVAL still measure them again.
 */
export async function followLineTwinCopiesQuietly(
  placeIds: ReadonlyArray<string>,
  settings: Settings,
  options: { retired?: boolean; keepDistances?: boolean } = {},
): Promise<void> {
  try {
    const reshare = new Set<string>();
    for (const part of chunk([...new Set(placeIds)], 100)) {
      const { data, error } = await getSupabaseAdmin()
        .from("phoenix_crm_places")
        .select("id, customer_id, seat_id, is_test")
        .eq("point_source", "line_twin")
        .eq("status", options.retired ? "retired" : "active")
        .in("trusted_basis->>source_place_id", part);
      throwIfError(error);
      for (const row of (data ?? []) as Row[]) {
        if (!options.keepDistances) {
          await restampVisitLocationsQuietly({
            seatId: String(row.seat_id),
            isTest: row.is_test === true,
            customerId: String(row.customer_id),
            actorHrId: SIGNBOARD_SYSTEM_ACTOR,
            settings,
            scope: "all",
          });
        }
        if (options.retired) reshare.add(String(row.customer_id));
      }
    }
    await shareAcrossLinesQuietly([...reshare]);
  } catch (error) {
    logError("Phoenix CRM line twin copies not re-measured", { labels: { event: "phoenix_crm_line_twin_follow_failed" }, error });
  }
}

// ── After one validation ─────────────────────────────────────────────────────────────────────────

/**
 * A customer was just validated on one line — his rows on the other lines of his area follow — or just
 * arrived on a list still WAITING, and takes the validation a twin already had. Never throws: what it
 * follows has already happened and the person has already been answered.
 *
 * 🔴 BOTH SIDES OF A PAIR ASK (owner, 17 Dec 2026: "FIX THE FAULT"). Until then only a validation asked, and
 * a waiting customer returned at once: 14 doctors loaded from a sheet after their twins were validated
 * waited for a capture nobody needed, and a copy whose source was removed was never offered to the third
 * line. So every door that puts a customer on a list, or completes his name, calls this — and so does the
 * add approval, which validates (7 more had been missed there).
 *
 * A list of customers is one read per area, never one each: a sheet holds hundreds. Only a validated
 * customer may move twins onto one point; a waiting one changes nobody but himself (`planSharesAfter`).
 */
export async function shareAcrossLinesQuietly(customerIds: string | null | undefined | ReadonlyArray<string | null | undefined>): Promise<void> {
  const ids = [...new Set((typeof customerIds === "string" || !customerIds ? [customerIds] : customerIds).map(text).filter((id): id is string => id !== null))];
  if (ids.length === 0) return;
  try {
    const rows = (await selectByIds<Row>("phoenix_crm_customers", "id, seat_id, list_type, name, is_test, status", "id", ids)).filter(
      (row) =>
        (row.status === "active" || row.status === "pending") &&
        (row.list_type === "AM" || row.list_type === "PM") &&
        twinNameWords(String(row.name ?? "")).length >= 3,
    );
    if (rows.length === 0) return;
    const org = await loadPhoenixCrmOrg();
    const groups = new Map<string, { scope: WorldScope; subjects: TwinSubject[] }>();
    for (const row of rows) {
      const areaCode = org.seats.get(String(row.seat_id))?.areaCode ?? null;
      if (!areaCode) continue;
      const isTest = row.is_test === true;
      const key = `${isTest ? "t" : "r"}|${areaCode}`;
      const group = groups.get(key) ?? {
        scope: { isTest, seatIds: [...org.seats.values()].filter((seat) => seat.areaCode === areaCode).map((seat) => seat.seatId) },
        subjects: [],
      };
      group.subjects.push({ id: String(row.id), listType: String(row.list_type), name: String(row.name ?? ""), status: String(row.status) });
      groups.set(key, group);
    }
    if (groups.size === 0) return;
    const settings = (await loadPhoenixCrmConfig()).settings;
    for (const { scope, subjects } of groups.values()) {
      let world: LineTwinInput = await loadTwinWorld(org, scope);
      const validated = subjects.filter((subject) => subject.status === "active");
      if (validated.length > 0) {
        const merged = await applyLineTwinMerges(planLineTwinMerges(sameNameFamilies(world, validated)), settings);
        if (merged.moved > 0) world = await loadTwinWorld(org, scope);
      }
      await applyLineTwinShares({ shares: planSharesAfter(world, subjects) }, settings);
      // And the clinics a validated twin still lacks, his or theirs (owner, 2026-12-24).
      if (validated.length > 0) await applyLineTwinClinics(planLineTwinClinics(sameNameFamilies(world, validated), validated));
    }
  } catch (error) {
    logError("Phoenix CRM validation not shared across the lines", { labels: { event: "phoenix_crm_line_twin_hook_failed" }, error });
  }
}

// ── The whole country, for the ops script ────────────────────────────────────────────────────────

export type LineTwinPass = {
  moves: LineTwinMove[];
  plan: LineTwinSharePlan;
  clinics: LineTwinClinicCopy[];
  merged: MergeOutcome | null;
  shared: ShareOutcome | null;
  copied: ClinicOutcome | null;
};

/**
 * Dry by default: plans the merges and the shares on the world as it stands. With `apply`, the merges are
 * carried out first, the world is read again, and the shares are planned on it and carried out.
 */
export async function runLineTwinPass(options: { isTest: boolean; apply: boolean }): Promise<LineTwinPass> {
  const org = await loadPhoenixCrmOrg();
  const scope: WorldScope = { isTest: options.isTest, seatIds: null };
  const world = await loadTwinWorld(org, scope);
  const moves = planLineTwinMerges(world);
  if (!options.apply) return { moves, plan: planLineTwinShares(world), clinics: planLineTwinClinics(world), merged: null, shared: null, copied: null };
  const settings = (await loadPhoenixCrmConfig()).settings;
  const merged = await applyLineTwinMerges(moves, settings);
  const settled = merged.moved > 0 ? await loadTwinWorld(org, scope) : world;
  const plan = planLineTwinShares(settled);
  const shared = await applyLineTwinShares(plan, settings);
  const clinics = planLineTwinClinics(settled);
  const copied = await applyLineTwinClinics(clinics);
  return { moves, plan, clinics, merged, shared, copied };
}
