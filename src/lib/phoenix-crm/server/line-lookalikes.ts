/**
 * Phoenix CRM — the same customer on another line, written differently: the read and the Super Admin's
 * answer (owner, 2026-11-16: "same customer diff rep same area diff line", then "Fix rule + review list" —
 * "Nothing is validated without that confirmation").
 *
 * The rule is `line-lookalikes.ts`; this file feeds it, draws the list and carries out an answer:
 *
 *   - `loadLineLookalikeBoard` — every waiting row a Certain or Very likely look-alike on another line of its
 *     area has validated, that the three-lines rule did not pair.
 *   - `answerLineLookalike` — "Same customer" validates the waiting row from the validated line's places
 *     through `phoenix_crm_share_line_validation` (the three-lines rule's own door), with the Super Admin as
 *     the actor and the validated line's validator kept; "Not the same" is kept so the pair is never asked
 *     again. Both are written to `phoenix_crm_line_lookalike_answers`.
 *   - A JOIN (owner, 2026-11-17: "i want phx 2 recognize as 1"): two rows BOTH validated under names written
 *     differently are listed too (`planLineLookalikeJoins`), and "Same customer" moves the weaker row's photo
 *     and pin places onto the stronger one's point through the rule's own audited move
 *     (`applyLineTwinMerges`), with the Super Admin as the actor. The answer row is (joining, anchor).
 *
 * 🔴 THE SUPER ADMIN'S ALONE — the read and the answer. A test account never reaches it.
 * 🔴 NOTHING IS VALIDATED BY THE LIST ITSELF — only an answer validates, one pair at a time.
 * 🔴 EVERY READ IS PAGED — a bare read answers its first 1,000 rows and says nothing.
 *
 * Account: docs/phoenix-crm-line-lookalikes.md.
 */

import { afterResponse } from "@/lib/http/after-response";
import { conflictError, forbiddenError, validationError } from "@/lib/http/api-errors";
import { isUuid } from "@/lib/http/uuid";
import { formatPhoenixDateTime } from "@/lib/i18n/format";
import {
  LOOKALIKE_CONFIDENCE_TEXT,
  LOOKALIKE_NAME_TEXT,
  LOOKALIKE_REFUSAL_TEXT,
  pairKey,
  planLineLookalikeJoins,
  planLineLookalikes,
  planLookalikeConfirm,
  planLookalikeJoin,
  type LineLookalikeBoard,
  type LineLookalikePlace,
  type LineLookalikeRow,
  type LookalikeCustomer,
  type LookalikeInput,
} from "@/lib/phoenix-crm/line-lookalikes";
import { lookalikeVisitNotes, type LookalikeVisit } from "@/lib/phoenix-crm/line-lookalike-visits";
import { personKey, seatOccupants, territoryName, type OrgIndex } from "@/lib/phoenix-crm/scope";
import type { PhoenixCrmViewer } from "@/lib/phoenix-crm/server/access";
import { callPhoenixCrm, numberOrNull, selectByIds, throwIfError } from "@/lib/phoenix-crm/server/db";
import { applyLineTwinMerges, loadTwinWorld, withdrawValidateAgainNoticeQuietly, type WorldScope } from "@/lib/phoenix-crm/server/line-twins";
import { readEveryPage } from "@/lib/phoenix-crm/server/paged-read";
import { loadPeopleNames, nameOf, type PeopleNames } from "@/lib/phoenix-crm/server/people";
import { loadSharedPlaceNames } from "@/lib/phoenix-crm/server/shared-places";
import { scheduleOf, signboardOf } from "@/lib/phoenix-crm/server/validation-reviews";
import { validationRefusalLabel } from "@/lib/phoenix-crm/validation-feedback";
import { restampVisitLocationsQuietly } from "@/lib/phoenix-crm/server/visit-locations";
import { getSupabaseAdmin } from "@/lib/supabase/server";

type Row = Record<string, unknown>;

/** What `phoenix_crm_share_line_validation` answers when a guard no longer holds. */
const SHARE_SKIP_TEXT: Record<string, string> = {
  not_waiting: LOOKALIKE_REFUSAL_TEXT.not_waiting,
  has_place: LOOKALIKE_REFUSAL_TEXT.not_waiting,
  in_review: LOOKALIKE_REFUSAL_TEXT.in_review,
  drop_requested: LOOKALIKE_REFUSAL_TEXT.drop_requested,
  full_name_held: LOOKALIKE_REFUSAL_TEXT.full_name_held,
  source_gone: LOOKALIKE_REFUSAL_TEXT.source_not_validated,
};

/** What Place checks reads of a validated place, read here for the places a pair would copy. */
const PLACE_EVIDENCE_COLUMNS =
  "id, label, address, brick_name, area_name, lat, lon, pin_lat, pin_lon, pin_accuracy_meters, photo_lat, photo_lon, photo_accuracy_meters, photo_path, created_by_hr_id, created_at, signboard_check, shared_place_id, schedule_check, point_source";

/** A visit as the card's visit notes read it. */
const VISIT_COLUMNS = "id, customer_id, rep_hr_id, entered_by_hr_id, visit_date, lat, lon, imported_from_ireports360_at";

/**
 * The first rows' own visits, by customer. 🔴 BY THE WAITING OR JOINING CUSTOMER'S ID, never the other line's
 * and never the old CRM's contact, which mixes the lines. A visit no rep made carries whoever entered it.
 */
async function loadOwnVisits(customerIds: ReadonlyArray<string>): Promise<Map<string, LookalikeVisit[]>> {
  const rows = await selectByIds<Row>("phoenix_crm_visits", VISIT_COLUMNS, "customer_id", [...new Set(customerIds)], (query) =>
    query.eq("is_test", false).is("archived_at", null),
  );
  const byCustomer = new Map<string, LookalikeVisit[]>();
  for (const row of rows) {
    const customerId = String(row.customer_id);
    const held = byCustomer.get(customerId) ?? [];
    held.push({
      personHrId: personKey(textOf(row.rep_hr_id) ?? textOf(row.entered_by_hr_id)),
      visitDate: String(row.visit_date),
      lat: numberOrNull(row.lat),
      lon: numberOrNull(row.lon),
      fromOldCrm: row.imported_from_ireports360_at !== null,
    });
    byCustomer.set(customerId, held);
  }
  return byCustomer;
}

function textOf(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value : null;
}

function readingOf(lat: unknown, lon: unknown, accuracy: unknown): LineLookalikePlace["pin"] {
  const latitude = numberOrNull(lat);
  const longitude = numberOrNull(lon);
  return latitude === null || longitude === null ? null : { lat: latitude, lon: longitude, accuracyMeters: numberOrNull(accuracy) };
}

/**
 * One source place as the card draws it: its photograph and the evidence beside it, built the way
 * `loadValidatedPlaces` builds a Place checks row (owner, 2026-11-17: "must render the validation photo
 * and details").
 */
function placeEvidence(row: Row, names: PeopleNames, venueNames: ReadonlyMap<string, string>): LineLookalikePlace {
  const point = { lat: numberOrNull(row.lat) ?? 0, lon: numberOrNull(row.lon) ?? 0 };
  return {
    placeId: String(row.id),
    photoPath: textOf(row.photo_path),
    trustedPoint: row.point_source === "trusted",
    photoKind: textOf(row.shared_place_id) ? "schedule" : "signboard",
    photo: readingOf(row.photo_lat, row.photo_lon, row.photo_accuracy_meters),
    pin: readingOf(row.pin_lat, row.pin_lon, row.pin_accuracy_meters),
    placeLabel: textOf(row.label),
    sharedPlaceName: venueNames.get(String(row.shared_place_id ?? "")) ?? null,
    address: textOf(row.address),
    brickName: textOf(row.brick_name),
    areaName: textOf(row.area_name),
    mapsLink: `https://www.google.com/maps/search/?api=1&query=${point.lat},${point.lon}`,
    schedule: scheduleOf(row.schedule_check),
    signboard: signboardOf(row.signboard_check),
    repName: nameOf(names, textOf(row.created_by_hr_id), "A rep"),
    validatedAtText: formatPhoenixDateTime(String(row.created_at)),
  };
}

/** The Super Admin alone, and never as a test account. */
export function canReviewLineLookalikes(viewer: Pick<PhoenixCrmViewer, "isSuperAdmin" | "isTestPersona" | "canApprove">): boolean {
  return !viewer.isTestPersona && viewer.isSuperAdmin && viewer.canApprove;
}

type Answer = { waitingCustomerId: string; sourceCustomerId: string; answer: "same" | "not_same" };

async function loadAnswers(): Promise<Answer[]> {
  const read = await readEveryPage<Row>(
    () => getSupabaseAdmin().from("phoenix_crm_line_lookalike_answers").select("id, waiting_customer_id, source_customer_id, answer").order("id", { ascending: true }),
    { maxRows: 50_000, whenFull: "refuse", what: "The answers about customers on another line", uniqueBy: (row) => String(row.id) },
  );
  throwIfError(read.error);
  return read.rows.map((row) => ({
    waitingCustomerId: String(row.waiting_customer_id),
    sourceCustomerId: String(row.source_customer_id),
    answer: row.answer === "same" ? "same" : "not_same",
  }));
}

/** The real world's AM and PM rows of the scope, with what the list compares beside the name. */
async function loadInput(org: OrgIndex, scope: WorldScope, answers: ReadonlyArray<Answer>): Promise<LookalikeInput> {
  const world = await loadTwinWorld(org, scope);
  const customers: LookalikeCustomer[] = world.customers.map((customer) => {
    const contact = world.contacts.get(customer.id);
    return { ...customer, phone: contact?.phone ?? null, referenceContactId: contact?.referenceContactId ?? null };
  });
  const keysOf = (kind: Answer["answer"]) =>
    new Set(answers.filter((answer) => answer.answer === kind).map((answer) => pairKey(answer.waitingCustomerId, answer.sourceCustomerId)));
  return { customers, places: world.places, notSame: keysOf("not_same"), confirmed: keysOf("same") };
}

export async function loadLineLookalikeBoard(viewer: PhoenixCrmViewer): Promise<LineLookalikeBoard> {
  if (!canReviewLineLookalikes(viewer)) throw forbiddenError("Only the Super Admin confirms this list.");
  const answers = await loadAnswers();
  const input = await loadInput(viewer.org, { isTest: false, seatIds: null }, answers);
  const pairs = planLineLookalikes(input);
  const joins = planLineLookalikeJoins(input);

  const customerById = new Map(input.customers.map((customer) => [customer.id, customer]));
  // Every place a pair would copy or join, with its evidence — the photograph is what the Super Admin judges by.
  const firstRowIds = [...pairs.map((pair) => pair.waitingCustomerId), ...joins.map((join) => join.joiningCustomerId)];
  const holdersOf = (seatId: string | undefined) => {
    const seat = seatId ? viewer.org.seats.get(seatId) : undefined;
    return seat ? seatOccupants(seat).map((hrId) => personKey(hrId)).filter((hrId): hrId is string => hrId !== null) : [];
  };
  const [sourcePlaces, ownVisits] = await Promise.all([
    selectByIds<Row>("phoenix_crm_places", PLACE_EVIDENCE_COLUMNS, "id", [
      ...new Set([...pairs.flatMap((pair) => pair.sourcePlaceIds), ...joins.flatMap((join) => [...join.anchorPlaceIds, ...join.joiningPlaceIds])]),
    ]),
    loadOwnVisits(firstRowIds),
  ]);
  const placeById = new Map(sourcePlaces.map((row) => [String(row.id), row]));
  const [names, venues] = await Promise.all([
    loadPeopleNames([
      ...[...pairs.flatMap((pair) => [pair.waitingCustomerId, pair.sourceCustomerId]), ...joins.flatMap((join) => [join.joiningCustomerId, join.anchorCustomerId])]
        .map((customerId) => customerById.get(customerId)?.seatId)
        .map((seatId) => (seatId ? viewer.org.seats.get(seatId)?.occupantHrId : null)),
      ...pairs.map((pair) => customerById.get(pair.sourceCustomerId)?.validatedByHrId),
      ...joins.map((join) => customerById.get(join.anchorCustomerId)?.validatedByHrId),
      ...sourcePlaces.map((row) => textOf(row.created_by_hr_id)),
      ...firstRowIds.flatMap((customerId) => holdersOf(customerById.get(customerId)?.seatId)),
      ...[...ownVisits.values()].flatMap((visits) => visits.map((visit) => visit.personHrId)),
    ]),
    loadSharedPlaceNames(sourcePlaces.map((row) => textOf(row.shared_place_id))),
  ]);
  const venueNames = new Map([...venues].map(([id, venue]) => [id, venue.name]));

  const side = (customer: LookalikeCustomer) => {
    const seat = viewer.org.seats.get(customer.seatId);
    return {
      customerId: customer.id,
      name: customer.name,
      speciality: customer.speciality,
      line: seat?.lineName ?? null,
      repName: seat?.occupantHrId ? nameOf(names, seat.occupantHrId, "A rep") : "Vacant territory",
      territory: seat ? territoryName(seat) : "Territory no longer in the organogram",
    };
  };

  const visitNotesOf = (customer: LookalikeCustomer, placeIds: ReadonlyArray<string>) =>
    lookalikeVisitNotes({
      visits: ownVisits.get(customer.id) ?? [],
      holders: holdersOf(customer.seatId),
      places: placeIds.flatMap((placeId) => {
        const lat = numberOrNull(placeById.get(placeId)?.lat);
        const lon = numberOrNull(placeById.get(placeId)?.lon);
        return lat === null || lon === null ? [] : [{ lat, lon }];
      }),
      nameOf: (hrId) => nameOf(names, hrId, "Name not recorded"),
    });

  const evidenceOf = (placeIds: ReadonlyArray<string>) =>
    placeIds
      .map((placeId) => placeById.get(placeId))
      .filter((row): row is Row => row !== undefined)
      .map((row) => placeEvidence(row, names, venueNames));
  const reasonsOf = (pair: { samePhone: boolean; sameOldCrmContact: boolean; nameKind: keyof typeof LOOKALIKE_NAME_TEXT | null }) =>
    [
      pair.samePhone ? "The same phone number" : null,
      pair.sameOldCrmContact ? "The same contact in the old CRM" : null,
      pair.nameKind ? LOOKALIKE_NAME_TEXT[pair.nameKind] : null,
    ].filter((reason): reason is string => reason !== null);

  const rows: LineLookalikeRow[] = [];
  for (const join of joins) {
    const joining = customerById.get(join.joiningCustomerId);
    const anchor = customerById.get(join.anchorCustomerId);
    if (!joining || !anchor) continue;
    const seat = viewer.org.seats.get(joining.seatId);
    const place = placeById.get(join.anchorPlaceIds[0]);
    rows.push({
      key: join.key,
      mode: "join",
      joiningPlaces: evidenceOf(join.joiningPlaceIds),
      waitingCustomerId: join.joiningCustomerId,
      sourceCustomerId: join.anchorCustomerId,
      listType: join.listType,
      confidence: join.confidence,
      confidenceText: LOOKALIKE_CONFIDENCE_TEXT[join.confidence],
      reasons: [...reasonsOf(join), join.gapMeters <= 1 ? "Already on one point" : `${join.gapMeters} m apart`],
      warnings: join.specialityDiffers ? [`The specialities differ: ${joining.speciality} / ${anchor.speciality}`] : [],
      region: seat?.regionName ?? null,
      areaName: seat?.areaName ?? null,
      waiting: side(joining),
      visitNotes: visitNotesOf(joining, join.anchorPlaceIds),
      source: {
        ...side(anchor),
        validatedByName: anchor.validatedByHrId ? nameOf(names, anchor.validatedByHrId, "A rep") : null,
        validatedAtText: anchor.validatedAt ? formatPhoenixDateTime(anchor.validatedAt) : null,
        placeCount: join.anchorPlaceIds.length,
        brickName: typeof place?.brick_name === "string" ? place.brick_name : null,
        address: typeof place?.address === "string" ? place.address : null,
        places: evidenceOf(join.anchorPlaceIds),
      },
    });
  }
  for (const pair of pairs) {
    const waiting = customerById.get(pair.waitingCustomerId);
    const source = customerById.get(pair.sourceCustomerId);
    if (!waiting || !source) continue;
    const seat = viewer.org.seats.get(waiting.seatId);
    const place = placeById.get(pair.sourcePlaceIds[0]);
    const reasons = [
      pair.samePhone ? "The same phone number" : null,
      pair.sameOldCrmContact ? "The same contact in the old CRM" : null,
      pair.nameKind ? LOOKALIKE_NAME_TEXT[pair.nameKind] : null,
    ].filter((reason): reason is string => reason !== null);
    const rejectedLabel = waiting.lastRejectedAt ? validationRefusalLabel(waiting.lastRejectedReason ?? null) : null;
    const warnings = [
      // 🔴 Owner, 2026-11-23: "I must know that this is one customer, but it has those validations".
      waiting.lastRejectedAt
        ? `This row's own capture was rejected on ${formatPhoenixDateTime(waiting.lastRejectedAt)}${rejectedLabel ? ` (${rejectedLabel})` : ""}. Judge the other line's validation below before confirming.`
        : null,
      pair.specialityDiffers ? `The specialities differ: ${waiting.speciality} / ${source.speciality}` : null,
      pair.twiceOnWaitingList ? "This rep's list holds this customer twice — confirm only the right row" : null,
    ].filter((warning): warning is string => warning !== null);
    rows.push({
      key: pair.key,
      mode: "validate",
      joiningPlaces: [],
      waitingCustomerId: pair.waitingCustomerId,
      sourceCustomerId: pair.sourceCustomerId,
      listType: pair.listType,
      confidence: pair.confidence,
      confidenceText: LOOKALIKE_CONFIDENCE_TEXT[pair.confidence],
      reasons,
      warnings,
      region: seat?.regionName ?? null,
      areaName: seat?.areaName ?? null,
      waiting: side(waiting),
      visitNotes: visitNotesOf(waiting, pair.sourcePlaceIds),
      source: {
        ...side(source),
        validatedByName: source.validatedByHrId ? nameOf(names, source.validatedByHrId, "A rep") : null,
        validatedAtText: source.validatedAt ? formatPhoenixDateTime(source.validatedAt) : null,
        placeCount: pair.sourcePlaceIds.length,
        brickName: typeof place?.brick_name === "string" ? place.brick_name : null,
        address: typeof place?.address === "string" ? place.address : null,
        places: pair.sourcePlaceIds
          .map((placeId) => placeById.get(placeId))
          .filter((row): row is Row => row !== undefined)
          .map((row) => placeEvidence(row, names, venueNames)),
      },
    });
  }
  rows.sort(
    (left, right) =>
      (left.confidence === right.confidence ? 0 : left.confidence === "certain" ? -1 : 1) ||
      String(left.region ?? "").localeCompare(String(right.region ?? "")) ||
      String(left.areaName ?? "").localeCompare(String(right.areaName ?? "")) ||
      left.waiting.name.localeCompare(right.waiting.name),
  );

  return {
    rows,
    certain: rows.filter((row) => row.confidence === "certain").length,
    veryLikely: rows.filter((row) => row.confidence === "very_likely").length,
    confirmed: answers.filter((answer) => answer.answer === "same").length,
    notSame: answers.filter((answer) => answer.answer === "not_same").length,
  };
}

export type LineLookalikeAnswerResult = { answer: "same" | "not_same"; validated: boolean };

async function saveAnswer(viewer: PhoenixCrmViewer, waitingCustomerId: string, sourceCustomerId: string, answer: "same" | "not_same"): Promise<void> {
  const { error } = await getSupabaseAdmin()
    .from("phoenix_crm_line_lookalike_answers")
    .upsert(
      { waiting_customer_id: waitingCustomerId, source_customer_id: sourceCustomerId, answer, decided_by_hr_id: viewer.hrId, decided_at: new Date().toISOString() },
      { onConflict: "waiting_customer_id,source_customer_id" },
    );
  throwIfError(error);
}

/**
 * The Super Admin's answer about one pair. "same" validates the waiting row now, from the validated line's
 * places, after every guard is asked again on the area as it stands; "not_same" keeps the pair off the list.
 */
export async function answerLineLookalike(viewer: PhoenixCrmViewer, raw: unknown): Promise<LineLookalikeAnswerResult> {
  if (!canReviewLineLookalikes(viewer)) throw forbiddenError("Only the Super Admin confirms this list.");
  const body = (raw && typeof raw === "object" ? raw : {}) as Row;
  const answer = body.answer === "same" ? "same" : body.answer === "not_same" ? "not_same" : null;
  if (!answer) throw validationError("Choose Same customer or Not the same.");
  const waitingCustomerId = String(body.waitingCustomerId ?? "");
  const sourceCustomerId = String(body.sourceCustomerId ?? "");
  if (!isUuid(waitingCustomerId) || !isUuid(sourceCustomerId) || waitingCustomerId === sourceCustomerId) {
    throw validationError("That answer does not name two customers.");
  }

  if (answer === "not_same") {
    await saveAnswer(viewer, waitingCustomerId, sourceCustomerId, answer);
    return { answer, validated: false };
  }
  if (body.mode === "join") return joinLineLookalike(viewer, waitingCustomerId, sourceCustomerId);

  // The waiting row's area, read as it stands now: both rows must still sit in it.
  const { data, error } = await getSupabaseAdmin().from("phoenix_crm_customers").select("id, seat_id, is_test").eq("id", waitingCustomerId).maybeSingle();
  throwIfError(error);
  const waitingRow = (data ?? null) as Row | null;
  if (!waitingRow || waitingRow.is_test === true) throw conflictError(LOOKALIKE_REFUSAL_TEXT.not_found);
  const areaCode = viewer.org.seats.get(String(waitingRow.seat_id))?.areaCode ?? null;
  if (!areaCode) throw conflictError(LOOKALIKE_REFUSAL_TEXT.not_comparable);
  const seatIds = [...viewer.org.seats.values()].filter((seat) => seat.areaCode === areaCode).map((seat) => seat.seatId);
  // Either way round, as the join path reads them: the pair may have been answered from the other customer's card.
  const answers = (await loadAnswers()).filter(
    (held) =>
      (held.waitingCustomerId === waitingCustomerId && held.sourceCustomerId === sourceCustomerId) ||
      (held.waitingCustomerId === sourceCustomerId && held.sourceCustomerId === waitingCustomerId),
  );
  const plan = planLookalikeConfirm(await loadInput(viewer.org, { isTest: false, seatIds }, answers), waitingCustomerId, sourceCustomerId);
  if (!plan.ok) throw conflictError(LOOKALIKE_REFUSAL_TEXT[plan.refusal]);

  const result = await callPhoenixCrm<Row>("phoenix_crm_share_line_validation", {
    p: {
      seat_id: plan.waiting.seatId,
      customer_id: plan.waiting.id,
      is_test: false,
      actor_hr_id: viewer.hrId,
      source_place_ids: plan.sourcePlaceIds,
      validated_by_hr_id: plan.validatedByHrId,
    },
  });
  const skipped = typeof result?.skipped === "string" ? result.skipped : null;
  if (skipped) throw conflictError(SHARE_SKIP_TEXT[skipped] ?? LOOKALIKE_REFUSAL_TEXT.not_waiting);
  await saveAnswer(viewer, waitingCustomerId, sourceCustomerId, answer);

  // The records that follow any validation: his rep's "validate again" bell is answered, and his visits from
  // before he had a place are measured. The answer does not wait for them.
  const settings = viewer.config.settings;
  await afterResponse("phoenix-crm line look-alike: post-validation records", async () => {
    await withdrawValidateAgainNoticeQuietly(plan.waiting.id);
    await restampVisitLocationsQuietly({ seatId: plan.waiting.seatId, isTest: false, customerId: plan.waiting.id, actorHrId: viewer.hrId, settings, scope: "unplaced" });
  });
  return { answer, validated: true };
}

/**
 * "Same customer" on two rows both lines validated: every guard is asked again on the area as it stands, the
 * weaker row's photo and pin places move onto the stronger one's point through the rule's own audited move, and
 * the answer is kept (joining, anchor) — which is what makes Place checks show the two as one reading.
 */
async function joinLineLookalike(viewer: PhoenixCrmViewer, firstCustomerId: string, secondCustomerId: string): Promise<LineLookalikeAnswerResult> {
  const { data, error } = await getSupabaseAdmin().from("phoenix_crm_customers").select("id, seat_id, is_test").eq("id", firstCustomerId).maybeSingle();
  throwIfError(error);
  const firstRow = (data ?? null) as Row | null;
  if (!firstRow || firstRow.is_test === true) throw conflictError(LOOKALIKE_REFUSAL_TEXT.not_found);
  const areaCode = viewer.org.seats.get(String(firstRow.seat_id))?.areaCode ?? null;
  if (!areaCode) throw conflictError(LOOKALIKE_REFUSAL_TEXT.not_comparable);
  const seatIds = [...viewer.org.seats.values()].filter((seat) => seat.areaCode === areaCode).map((seat) => seat.seatId);
  const answers = (await loadAnswers()).filter(
    (held) =>
      (held.waitingCustomerId === firstCustomerId && held.sourceCustomerId === secondCustomerId) ||
      (held.waitingCustomerId === secondCustomerId && held.sourceCustomerId === firstCustomerId),
  );
  const plan = planLookalikeJoin(await loadInput(viewer.org, { isTest: false, seatIds }, answers), firstCustomerId, secondCustomerId);
  if (!plan.ok) throw conflictError(LOOKALIKE_REFUSAL_TEXT[plan.refusal]);
  const merged = await applyLineTwinMerges(plan.moves, viewer.config.settings, viewer.hrId);
  if (merged.failed > 0) throw conflictError("One of the places could not be moved, so the answer was not saved. Open the card again.");
  await saveAnswer(viewer, plan.joining.id, plan.anchor.id, "same");
  return { answer: "same", validated: false };
}
