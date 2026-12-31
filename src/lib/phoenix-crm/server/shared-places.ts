/**
 * Phoenix CRM — the shared place: a polyclinic, medical centre, medical tower or hospital outpatient
 * suite, captured ONCE at its door, with customers seated inside it.
 *
 * Owner, 2026-10-09 (Arabic, in chat): validate the polyclinic once, then register each customer's
 * times in it, at most three a day; he uploads a photo of the timetable naming them; the location is
 * taken once, so seating needs none; and the administrator reviews the schedule after.
 *
 * 🔴 ONE TIMETABLE FOR THE BUILDING (his one amendment, 2026-10-10: "ask him for only one timetable,
 * not for every doctor"). The venue carries it in `schedule_photo_path`; `effectiveSeatedPhoto` is
 * the one place that decides whether a seating is reusing it or replacing it, and it decides from the
 * VENUE's stored path rather than from anything the phone claims.
 *
 * WHAT IS HERE: capturing a venue (`createSharedPlace`), the rep's picker (`loadSharedPlacesFor`),
 * the venue a seating is being saved against (`sharedPlaceForSeating`) and the seated place's own
 * payload (`seatedPlacePayload`), the administrator's board (`loadSharedPlaceBoard`) and his decision
 * (`decideSharedPlace`).
 *
 * WHAT IS DELIBERATELY NOT HERE:
 *   · the SEATED place's own save — that is `validateCustomer` / `addPlace` in server/list.ts, because
 *     a seated customer is an ORDINARY place row (`shared_place_id` set, `point_source` =
 *     'shared_place') and every reader downstream already works off a place;
 *   · a GOOGLE LISTING CHECK, on the venue or on a seating. The check compares a listing against the
 *     name on the customer's LIST row at the point he was captured, and neither half holds here: a
 *     venue has no list name at all, and a seated customer's point is the building's — so a listing
 *     comparison would refuse him for being inside a polyclinic, which is the whole case this
 *     feature exists for. Owner, asked directly the same day: "even if no Google check, he must
 *     validate by a live photo and location." The live photo and both readings are the gate, and the
 *     administrator's review is the human one behind them.
 */

import { invalidateMyMapSnapshotCache } from "@/lib/dashboard/invalidation";
import { forbiddenError, notFoundError, validationError } from "@/lib/http/api-errors";
import { afterResponse } from "@/lib/http/after-response";
import { formatPhoenixDateTime } from "@/lib/i18n/format";
import { noTimetableControl, type NoTimetableControl } from "@/lib/phoenix-crm/failing-timetable-rules";
import { logError } from "@/lib/observability/log";
import { cleanText, deviceClockSkewMinutes, type ValidatedPlaceReading } from "@/lib/phoenix-crm/entry-rules";
import { adviseOnBuilding, type PlaceCheckAdvice } from "@/lib/phoenix-crm/place-check-advice";
import { isUuid } from "@/lib/phoenix-crm/plan-rules";
import { territoryName, type OrgSeat } from "@/lib/phoenix-crm/scope";
import { waitingIsLong, waitingText } from "@/lib/phoenix-crm/waiting-rules";
import {
  canDecideValidationReviews,
  readsCompanyPlaceChecks,
  canRestoreValidation,
  placeChecksSeatScope,
  readTestFlag,
  territoryForRead,
  territoryForValidation,
  territoryForView,
  type PhoenixCrmViewer,
} from "@/lib/phoenix-crm/server/access";
import { callPhoenixCrm, numberOrNull, seatScoped, selectByIds, throwIfError } from "@/lib/phoenix-crm/server/db";
import { resolvePlaceLocation, territoryOfSeat } from "@/lib/phoenix-crm/server/place-location";
import { photoReadingOf, refuseFakeLocation } from "@/lib/phoenix-crm/server/fake-location";
import { refuseReadingsApart } from "@/lib/phoenix-crm/server/far-visit-safeguards";
import { followLineTwinCopiesQuietly, shareAcrossLinesQuietly, withdrawValidateAgainNoticeQuietly } from "@/lib/phoenix-crm/server/line-twins";
import { readEveryPage } from "@/lib/phoenix-crm/server/paged-read";
import { keepBuildingAdviceQuietly } from "@/lib/phoenix-crm/server/stored-advice";
import { notifyPhoenixCrm } from "@/lib/phoenix-crm/server/notifications";
import { loadPeopleNames, nameOf } from "@/lib/phoenix-crm/server/people";
import { photoSlotIssuedAt } from "@/lib/phoenix-crm/server/photos";
import { timetableExtraPathsOf, timetablePagesOf } from "@/lib/phoenix-crm/server/timetable-pages";
import { addedPagesRefusal } from "@/lib/phoenix-crm/timetable-pages-rules";
import { tellDecisionComment } from "@/lib/phoenix-crm/server/place-notes";
import { countTimetableRefusalsByVenue, recordRefusedReading } from "@/lib/phoenix-crm/server/refused-readings";
import { readPlaceSignboard } from "@/lib/phoenix-crm/server/signboard-check";
import { buildingSignNamesCustomer } from "@/lib/phoenix-crm/own-building-rules";
import { restampVisitLocationsQuietly } from "@/lib/phoenix-crm/server/visit-locations";
import { buildingSignboardNow, jsonbSafe, signboardDoorHolds, signboardHoldRecord, type PhoenixCrmSignboardCheck } from "@/lib/phoenix-crm/signboard-rules";
import {
  parseSeatedPlaceDraft,
  parseSharedPlaceDraft,
  parseSharedPlaceKind,
  SEATED_PLACE_NO_PHOTO,
  SHARED_PLACE_NAME_MAX,
  sharedPlaceKindLabel,
  type SeatedPlaceDraft,
  type SharedPlaceKind,
  type SharedPlaceNamed,
  APPROVED_BUILDING_BASIS,
} from "@/lib/phoenix-crm/shared-place-rules";
import { placePoint } from "@/lib/phoenix-crm/entry-rules";
import { approvalLockFor } from "@/lib/phoenix-crm/server/super-admin-approval";
import { buildingRefusalReason, VALIDATION_REASON_REQUIRED } from "@/lib/phoenix-crm/validation-feedback";
import { entryChecksWaived } from "@/lib/phoenix-crm/test-persona-rules";
import type { PhoenixCrmListType } from "@/lib/phoenix-crm/types";
import { getSupabaseAdmin } from "@/lib/supabase/server";

type Row = Record<string, unknown>;

function record(raw: unknown): Row {
  return (raw && typeof raw === "object" ? raw : {}) as Row;
}

function text(value: unknown): string | null {
  const cleaned = typeof value === "string" ? value.trim() : "";
  return cleaned ? cleaned : null;
}

/**
 * The Super Admin, and nobody else — the gate on SEATING a standalone customer in a validated polyclinic
 * (owner, 2026-10-10: "never the SFE Manager"; `place-move.ts`, `list.ts`).
 *
 * 🔴 IT NO LONGER GATES DECIDING A VENUE. Approving, rejecting and restoring a polyclinic is the same
 * decider as every other place check — `canDecideValidationReviews`, the Super Admin and the SFE Manager
 * since 2026-10-19 — so widening one did not widen the other. Do not point this back at the shared
 * decider, and do not point the venue decision back here.
 */
export function canDecideSharedPlaces(viewer: PhoenixCrmViewer): boolean {
  return viewer.isSuperAdmin && viewer.canUpdate && !viewer.isTestPersona;
}

// ── What a screen reads ─────────────────────────────────────────────────────────────────────────

/** One venue, as the rep's picker and the administrator's board both read it. */
export type SharedPlaceRow = {
  sharedPlaceId: string;
  name: string;
  kind: SharedPlaceKind;
  kindLabel: string;
  status: "active" | "held" | "retired";
  address: string | null;
  brickName: string | null;
  areaName: string | null;
  point: { lat: number; lon: number };
  /** Customers currently seated in it. The cap is about the DAY, not about this number. */
  seated: number;
  capturedAt: string;
  capturedAtText: string;
  photoPath: string | null;
  /**
   * The BUILDING's timetable, photographed once (owner, 2026-10-10). Null means nobody has been
   * seated in this venue yet, which is the one case where the rep is still asked for the board.
   */
  schedulePhotoPath: string | null;
  /** When that board was photographed — the date the rep is shown in place of the camera. */
  schedulePhotoCapturedAtText: string | null;
  /** This viewer's refused photographs of this board today: two open the upload on the last try. */
  timetableRefusedToday: number;
  /**
   * How many photos that timetable holds, the first one included — 0 with no board on file. The rep's
   * "Add a photo to this timetable" offers only what is left of five (owner, 25 Nov 2026). Optional only so
   * a row built by hand (a test) reads as one photo; the loader always sets it.
   */
  timetablePhotos?: number;
};

export function kindOf(value: unknown): SharedPlaceKind {
  // A row whose kind no longer parses is still shown, as the commonest of the four rather than hidden:
  // a venue that disappears from the picker is a rep who cannot work, and the kind is only wording.
  return parseSharedPlaceKind(value) ?? "polyclinic";
}

function statusOf(value: unknown): SharedPlaceRow["status"] {
  return value === "held" || value === "retired" ? value : "active";
}

function mapSharedPlace(row: Row, seated: number, timetableRefusedToday = 0, timetableExtraPages = 0): SharedPlaceRow {
  const kind = kindOf(row.kind);
  return {
    sharedPlaceId: String(row.id),
    name: String(row.name),
    kind,
    kindLabel: sharedPlaceKindLabel(kind) ?? "Polyclinic",
    status: statusOf(row.status),
    address: text(row.address),
    brickName: text(row.brick_name),
    areaName: text(row.area_name),
    point: { lat: numberOrNull(row.lat) ?? 0, lon: numberOrNull(row.lon) ?? 0 },
    seated,
    capturedAt: String(row.captured_at),
    capturedAtText: formatPhoenixDateTime(String(row.captured_at)),
    photoPath: text(row.photo_path),
    schedulePhotoPath: text(row.schedule_photo_path),
    schedulePhotoCapturedAtText: text(row.schedule_photo_captured_at)
      ? formatPhoenixDateTime(String(row.schedule_photo_captured_at))
      : null,
    timetableRefusedToday,
    timetablePhotos: text(row.schedule_photo_path) ? 1 + timetableExtraPages : 0,
  };
}

/**
 * 🔴 ONE STRING, AND A COLUMN THAT IS NOT THERE YET FAILS THE WHOLE READ. A PostgREST select is sent
 * verbatim; a name the database does not hold answers 42703 and takes every other field down with it,
 * exactly as `PLACE_COLUMNS`' own comment records. So this list is exactly what the migration creates,
 * and the migration reaches staging and production before this file ships.
 *
 * `brick_distance_km` and `brick_lookup` are in it because `sharedPlaceForSeating` copies the venue's
 * WHOLE resolution onto the seated row: leaving them out would have seated every customer at
 * `could_not_look` while the venue beside him read `matched`.
 */
/**
 * How long a REJECTED venue keeps its row on the Place checks board, so its rejection can be taken
 * back. It is a window rather than for ever because the board is a working screen, not an archive —
 * and a window rather than nothing because a mis-rejected building costs every doctor behind it a
 * fresh capture at the door. 90 days covers "I rejected that last month by mistake"; what the
 * administrator said stays on the row either way, and the customers it sent back are still listed
 * under "Waiting to be captured again".
 */
const RESTORABLE_SHOWN_DAYS = 90;

function restorableSince(): string {
  return new Date(Date.now() - RESTORABLE_SHOWN_DAYS * 86_400_000).toISOString();
}

/**
 * Whether the Place checks board holds this building — the same test as `loadSharedPlaceBoard`'s read (in
 * use, held, or rejected inside the window) and the board's `isReal`, so a count made elsewhere files a
 * waiting customer under his building exactly when the board does (`needsYouDecisionCount`).
 */
export function sharedPlaceIsOnTheBoard(row: { status?: unknown; is_test?: unknown; retired_at?: unknown }): boolean {
  if (row.is_test === true) return false;
  if (row.status === "active" || row.status === "held") return true;
  if (row.status !== "retired" || typeof row.retired_at !== "string") return false;
  return Date.parse(row.retired_at) >= Date.parse(restorableSince());
}

const SHARED_PLACE_COLUMNS =
  "id, seat_id, line_code, name, kind, status, address, zone, brick_id, brick_name, brick_distance_km, brick_lookup, " +
  "area_code, area_name, region_code, region_name, lat, lon, accuracy_meters, photo_path, captured_at, " +
  "schedule_photo_path, schedule_photo_captured_at, schedule_photo_by_hr_id, " +
  "created_by_hr_id, is_test";

/** The building's two door readings and what its sign was read as, asked only when a rep is seating a customer in it. */
const SHARED_PLACE_READING_COLUMNS =
  "photo_lat, photo_lon, photo_accuracy_meters, pin_lat, pin_lon, pin_accuracy_meters, point_source, signboard_check";

/**
 * What the plan's refusal needs to NAME a venue: `sharedPlaceId → name and kind`.
 *
 * 🔴 IT IS ONLY FOR THE WORDING, NEVER FOR THE COUNTING. `sharedPlanCapRefusal` counts off the plan's
 * own items and names an unknown venue "Polyclinic or centre", so a read that came back short can
 * soften a sentence and can never let a fourth visit through. A retired venue is included
 * deliberately: items placed in one before it was rejected are still on the plan and still have to be
 * named.
 */
export async function loadSharedPlaceNames(
  sharedPlaceIds: ReadonlyArray<string | null | undefined>,
): Promise<Map<string, SharedPlaceNamed>> {
  const named = new Map<string, SharedPlaceNamed>();
  const rows = await selectByIds<Row>("phoenix_crm_shared_places", "id, name, kind", "id", sharedPlaceIds);
  for (const row of rows) {
    named.set(String(row.id), { sharedPlaceId: String(row.id), name: String(row.name), kind: kindOf(row.kind) });
  }
  return named;
}

/**
 * The venues of one seat the owner lifted outright (owner, 2026-10-31: named hospitals — any count on the
 * plan, planned or unplanned visits without a cap), from `phoenix_crm_venue_cap_lifted`, the same rule the
 * door's trigger asks. The plan's save and send leave these out of the venue count. A failed read answers
 * none: the plan then holds the ordinary daily number, which is never a wider door than the database's.
 */
export async function loadLiftedVenues(seatId: string): Promise<Set<string>> {
  try {
    const { data, error } = await getSupabaseAdmin().rpc("phoenix_crm_venue_cap_lifted", { p_seat: seatId });
    if (error) throw error;
    return new Set(((data ?? []) as Array<{ shared_place_id: string }>).map((row) => String(row.shared_place_id)));
  } catch (error) {
    logError("Phoenix CRM lifted venues could not be read", {
      error,
      labels: { event: "phoenix_crm_lifted_venues_read_failed" },
    });
    return new Set();
  }
}

/**
 * The venues of one seat with their own raised daily number (owner, 2026-11-02: "instead of making the cap 3,
 * make it 5, make it 7"), `sharedPlaceId → number`. The door reads the same column. A failed read answers none:
 * the plan then holds the company number, which is never a wider door than the database's.
 */
export async function loadVenueCaps(seatId: string): Promise<Map<string, number>> {
  try {
    const { data, error } = await getSupabaseAdmin()
      .from("phoenix_crm_shared_places")
      .select("id, daily_cap")
      .eq("seat_id", seatId)
      .not("daily_cap", "is", null);
    if (error) throw error;
    return new Map(((data ?? []) as Array<{ id: string; daily_cap: number }>).map((row) => [String(row.id), Number(row.daily_cap)]));
  } catch (error) {
    logError("Phoenix CRM venue caps could not be read", {
      error,
      labels: { event: "phoenix_crm_venue_caps_read_failed" },
    });
    return new Map();
  }
}

/**
 * Which venue each of these PLACES sits in, `placeId → sharedPlaceId`, for places seated in one.
 *
 * The plan's SEND needs exactly this and cannot get it any other way: it re-counts the whole stored
 * week (production, 2026-10-03 — the save sees only the days one payload touched), and a stored plan
 * item carries a `place_id` and nothing about the building behind it. A place in nobody's venue is
 * simply absent from the map.
 */
export async function loadSharedPlaceIdsByPlace(
  placeIds: ReadonlyArray<string | null | undefined>,
): Promise<Map<string, string>> {
  const byPlace = new Map<string, string>();
  const rows = await selectByIds<Row>("phoenix_crm_places", "id, shared_place_id", "id", placeIds);
  for (const row of rows) {
    const venue = text(row.shared_place_id);
    if (venue) byPlace.set(String(row.id), venue);
  }
  return byPlace;
}

/** How many active customers sit in each of these venues. */
async function seatedCounts(sharedPlaceIds: readonly string[]): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  if (sharedPlaceIds.length === 0) return counts;
  const rows = await selectByIds<Row>("phoenix_crm_places", "id, shared_place_id", "shared_place_id", [...sharedPlaceIds], (query) =>
    query.eq("status", "active"),
  );
  for (const row of rows) {
    const id = String(row.shared_place_id ?? "");
    if (id) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return counts;
}

/**
 * The venues a rep may seat somebody in, in one territory.
 *
 * HELD ones are returned too, marked: the rep who captured it must be able to see that it is being
 * checked rather than believe his capture was lost. A rep may seat customers in one (2026-10-14).
 *
 * 🔴 `territoryForRead`, NOT `territoryForValidation`. The write gate refuses the Super Admin outright
 * (`superAdminHasNoFieldWrite`) and anybody without `canCreate` — correct for CAPTURING a venue, and
 * wrong for a list: it would 403 the Super Admin's own look at the screen and every manager reading a
 * territory. Capturing one is gated where it is written, below.
 *
 * 🔒 ONE SEAT, AND NEVER A SHARED POOL — the owner's own ruling, 2026-10-09, asked and answered the
 * day the venues shipped: "every polyclinic appears only to the rep validated it. No sharing." So
 * the filter below is `.eq("seat_id", …)` and must stay a single-seat equality. Two reps covering
 * one building each capture it for themselves, and that is CORRECT, not duplication to tidy away:
 * a venue carries the capturing rep's own evidence — his live signboard photo, his two readings,
 * his `created_by_hr_id` — and seating somebody on another rep's capture would put a customer's
 * place behind a photo that rep never took. Widening this to `.in("seat_id", …)`, to a territory,
 * line, area or brick, is the defect this comment exists to stop.
 * Pinned by `tests/phoenix-crm-shared-place.test.ts`.
 */
export async function loadSharedPlacesFor(viewer: PhoenixCrmViewer, raw: unknown): Promise<SharedPlaceRow[]> {
  const body = record(raw);
  const { seat, isTest } = territoryForView(viewer, body.seatId, readTestFlag(body.test));
  const { data, error } = await getSupabaseAdmin()
    .from("phoenix_crm_shared_places")
    .select(SHARED_PLACE_COLUMNS)
    .eq("seat_id", seat.seatId)
    .eq("is_test", isTest)
    .in("status", ["active", "held"])
    .order("name", { ascending: true });
  throwIfError(error);
  // Through `unknown` deliberately: PostgREST types a select string it cannot parse as
  // `GenericStringError[]`, which does not overlap `Row[]`, and the compiler is right to refuse the
  // direct cast. The shape is proven by `SHARED_PLACE_COLUMNS` and the mapper below, not by this cast.
  const rows = (data ?? []) as unknown as Row[];
  const ids = rows.map((row) => String(row.id));
  const boards = rows.map((row) => text(row.schedule_photo_path)).filter((path): path is string => path !== null);
  const [counts, refused, pages] = await Promise.all([
    seatedCounts(ids),
    countTimetableRefusalsByVenue({ sharedPlaceIds: ids, repHrId: viewer.hrId, isTest }),
    // How many photos each board holds. A failed read offers the add as if the board were one photo: the
    // server refuses a sixth photo on Save, so a wrong count here can never let one through.
    timetablePagesOf(boards, isTest).catch(() => new Map<string, unknown[]>()),
  ]);
  return rows.map((row) =>
    mapSharedPlace(
      row,
      counts.get(String(row.id)) ?? 0,
      refused.get(String(row.id)) ?? 0,
      pages.get(text(row.schedule_photo_path) ?? "")?.length ?? 0,
    ),
  );
}

// ── Capturing one ───────────────────────────────────────────────────────────────────────────────

/**
 * Read the sign on the building, in the signboard checker's PLACE-NAME mode.
 *
 * 🔴 `judgeSignboard`'s AM BEHAVIOUR IS EXACTLY RIGHT HERE AND IS NOT A WORKAROUND. Its AM mode reads
 * the PLACE names on a sign and never a person's — which is the owner's own 2026-10-08 ruling that "a
 * hospital signs ITSELF, not the people who hold clinics inside it" — and a venue is precisely a
 * building that signs itself. So the venue's typed name is judged against the place names on its own
 * sign, and a sign that names no place at all is a match rather than a hold.
 */
async function venueSignboard(input: {
  name: string;
  photoPath: string;
  seatId: string;
  repHrId: string;
  isTest: boolean;
}): Promise<PhoenixCrmSignboardCheck> {
  return readPlaceSignboard({
    customerName: input.name,
    isTest: input.isTest,
    // Never "PM": that mode looks for a PERSON on the sign, which no venue carries.
    listType: "AM",
    photoPath: input.photoPath,
    repHrId: input.repHrId,
    seatId: input.seatId,
  });
}

export type CreatedSharedPlace = { sharedPlaceId: string; capturedAt: string; held: boolean };

/**
 * Capture a venue at its door: the live sign photo, both readings inside the place line, and the name
 * on the building. Fixed for good once saved, exactly as a place is.
 */
export async function createSharedPlace(viewer: PhoenixCrmViewer, raw: unknown): Promise<CreatedSharedPlace> {
  const body = record(raw);
  const { seat, isTest } = territoryForValidation(viewer, body.seatId, readTestFlag(body.test));
  if (!seat.lineCode) throw validationError("This territory has no line in the organogram, so its list cannot be changed.");
  // A test account is never refused a building capture (test-persona-rules.ts): any reading, and no readings-apart check.
  const checksWaived = entryChecksWaived(viewer);
  const draft = parseSharedPlaceDraft(body.sharedPlace, { anyAccuracy: checksWaived });
  if (!draft.ok) {
    // The reading survives the refusal (owner, 2026-10-03), filed exactly as a place's is. Silent,
    // void and never throwing: the rep reads exactly the refusal below, whether or not this lands.
    await recordRefusedReading({
      subjectKind: "place",
      raw: body.sharedPlace,
      seatId: seat.seatId,
      repHrId: viewer.hrId,
      // A venue belongs to no customer, which is legitimate and must not cost the row — the reading
      // is about the phone, not about the customer.
      customerId: null,
      isTest,
    });
    throw validationError(draft.error);
  }

  // 🔴 A FAKE LOCATION IS NEVER A BUILDING'S EITHER (owner, 25 Dec 2026, fake-location-rules.ts): every customer seated
  // in it is measured against this one point.
  if (!checksWaived) {
    await refuseFakeLocation({
      subjectKind: "place",
      raw: record(body.sharedPlace),
      fix: draft.value,
      photoReading: photoReadingOf(draft.value),
      isTest,
      org: viewer.org,
      seat,
      senderHrId: viewer.hrId,
      customerId: null,
      customerName: draft.value.name,
      photoPath: draft.value.photoPath,
      deviceCapturedAt: draft.value.deviceCapturedAt,
    });
  }
  // 🔴 A BUILDING IS FIXED FOR EVERY CUSTOMER SEATED IN IT, so its two readings are asked the same question
  // a place's are (owner, 2026-11-11, `refuseReadingsApart`): apart, and it is nobody's door.
  if (!checksWaived) await refuseReadingsApart({ place: draft.value, seatId: seat.seatId, repHrId: viewer.hrId, customerId: null, isTest });

  const point = placePoint(draft.value);
  const [issuedAt, located, signRead] = await Promise.all([
    photoSlotIssuedAt(draft.value.photoPath),
    // The one resolver a validation and a move already share, so `brick_lookup` keeps its pessimistic
    // default and a venue can never disagree with a place about which brick a point is in.
    resolvePlaceLocation(point, territoryOfSeat(seat)),
    venueSignboard({
      isTest,
      name: draft.value.name,
      photoPath: draft.value.photoPath,
      repHrId: viewer.hrId,
      seatId: seat.seatId,
    }),
  ]);
  // The building's own name rule on top of the reader's (owner, 14 Nov 2026, "Fix all three"): a board
  // writing "مستشفى كفر الدوار العام" names "مستشفى كفرالدوار العام", and the brick answers for the town.
  const signboard = buildingSignboardNow(signRead, draft.value.name, text(located.brick_name));

  const result = await callPhoenixCrm<Row>("phoenix_crm_create_shared_place", {
    p: {
      seat_id: seat.seatId,
      line_code: seat.lineCode,
      actor_hr_id: viewer.hrId,
      is_test: isTest,
      name: draft.value.name.slice(0, SHARED_PLACE_NAME_MAX),
      kind: draft.value.kind,
      signboard_check: signboard,
      // 🔴 EVERYTHING BUT A MATCH HOLDS A BUILDING, an unreadable sign included (`signboardDoorHolds`,
      // owner, 2026-10-17: "how come any unreadable should be not validated"). A building is never
      // approved by the system — it is the Super Admin's decision alone (server/signboard-holds.ts) —
      // and a held one can still be chosen and seated in, its customers pending until he approves it.
      ...(signboardDoorHolds(signboard) ? { hold_review: signboardHoldRecord(signboard, point) } : {}),
      place: {
        photo_path: draft.value.photoPath,
        lat: point.lat,
        lon: point.lon,
        accuracy_meters: point.accuracyMeters,
        point_source: point.source,
        pin_lat: draft.value.lat,
        pin_lon: draft.value.lon,
        pin_accuracy_meters: draft.value.accuracyMeters,
        photo_lat: draft.value.photoLat,
        photo_lon: draft.value.photoLon,
        photo_accuracy_meters: draft.value.photoAccuracyMeters,
        photo_captured_at: draft.value.photoCapturedAt,
        device_skew_minutes: issuedAt ? deviceClockSkewMinutes(draft.value.deviceCapturedAt, new Date(issuedAt)) : null,
        ...located,
      },
    },
  });

  return {
    sharedPlaceId: String(result.shared_place_id),
    capturedAt: String(result.captured_at),
    held: result.held === true,
  };
}

// ── Seating a customer in one ───────────────────────────────────────────────────────────────────

/** The venue a seating is being saved against, with everything the seated row copies from it. */
export type SeatingVenue = {
  sharedPlaceId: string;
  name: string;
  kind: SharedPlaceKind;
  lat: number;
  lon: number;
  accuracyMeters: number | null;
  location: Row;
  /** The building's own timetable, or null while nobody has been seated here yet. */
  schedulePhotoPath: string | null;
  /** Pages 2 to 5 of that timetable, in order; empty for a one-photo board or none on file. */
  scheduleExtraPhotoPaths: string[];
  /** Its readings at the door, to ask whether a rep seating here is in it. Never copied onto the seated row. */
  readings: ValidatedPlaceReading;
  /** The photo of its sign, and what was read on it: the customer who IS this building is validated from them. */
  doorPhotoPath: string;
  signboardCheck: unknown;
};

/**
 * The venue, checked against this territory before anything is written.
 *
 * Refused in two states, each with its own sentence: gone, or removed. The database repeats both under
 * its own lock, so a phone cannot get round them.
 *
 * 🔴 A HELD VENUE IS SEATABLE (owner, 2026-10-14: "make him able to choose him even if the system is
 * still checking"). Holding it used to refuse every seating until the Super Admin decided, and nothing
 * released it by itself, so a rep who captured a building could not add a single customer to it and
 * read "Choose the polyclinic or centre this customer receives in." on Save. If the Super Admin
 * REJECTS the venue, `phoenix_crm_decide_shared_place` still retires every place seated in it and sends
 * each customer back to To validate, so nothing seated meanwhile is stranded. The Super Admin's own
 * MOVE of a standalone customer (`phoenix_crm_seat_places_in_venue`) still waits for his approval.
 */
export async function sharedPlaceForSeating(input: {
  seatId: string;
  isTest: boolean;
  sharedPlaceId: string;
}): Promise<SeatingVenue> {
  if (!isUuid(input.sharedPlaceId)) throw validationError("Choose the polyclinic or centre this customer receives in.");
  const { data, error } = await getSupabaseAdmin()
    .from("phoenix_crm_shared_places")
    .select(`${SHARED_PLACE_COLUMNS}, ${SHARED_PLACE_READING_COLUMNS}`)
    .eq("id", input.sharedPlaceId)
    .eq("seat_id", input.seatId)
    .eq("is_test", input.isTest)
    .maybeSingle();
  throwIfError(error);
  const row = (data ?? null) as Row | null;
  if (!row) throw notFoundError("This polyclinic or centre is no longer there. Reload the page.");
  if (row.status === "retired") throw validationError("This polyclinic or centre was removed. Reload the page.");
  return {
    sharedPlaceId: String(row.id),
    name: String(row.name),
    kind: kindOf(row.kind),
    lat: numberOrNull(row.lat) ?? 0,
    lon: numberOrNull(row.lon) ?? 0,
    accuracyMeters: numberOrNull(row.accuracy_meters),
    schedulePhotoPath: text(row.schedule_photo_path),
    scheduleExtraPhotoPaths: await timetableExtraPathsOf(text(row.schedule_photo_path), input.isTest),
    doorPhotoPath: String(row.photo_path ?? ""),
    signboardCheck: row.signboard_check ?? null,
    readings: {
      id: String(row.id),
      lat: numberOrNull(row.lat) ?? 0,
      lon: numberOrNull(row.lon) ?? 0,
      photoLat: numberOrNull(row.photo_lat),
      photoLon: numberOrNull(row.photo_lon),
      photoAccuracyMeters: numberOrNull(row.photo_accuracy_meters),
      pinLat: numberOrNull(row.pin_lat),
      pinLon: numberOrNull(row.pin_lon),
      pinAccuracyMeters: numberOrNull(row.pin_accuracy_meters),
      pointSource: text(row.point_source),
    },
    // 🔴 COPIED, NEVER RE-RESOLVED. It is the SAME point, so re-resolving would pay for a second brick
    // and map lookup to answer a question already answered at the door — and could answer it
    // differently if the brick master changed in between, leaving two rows at one coordinate in two
    // bricks. The venue's own resolution is the record.
    location: {
      address: text(row.address),
      zone: text(row.zone),
      brick_id: text(row.brick_id),
      brick_name: text(row.brick_name),
      brick_distance_km: numberOrNull(row.brick_distance_km),
      brick_lookup: row.brick_lookup === "matched" || row.brick_lookup === "none_nearby" ? row.brick_lookup : "could_not_look",
      area_code: text(row.area_code),
      area_name: text(row.area_name),
      region_code: text(row.region_code),
      region_name: text(row.region_name),
    },
  };
}

/**
 * The seated place as `phoenix_crm_insert_place` reads it.
 *
 * 🔴 NO READING OF ITS OWN, and the nulls are the point: `pin_*` and `photo_*` are left empty because
 * nobody took a reading at this row — the point is the venue's, taken once at its door. Filling them
 * from the venue would be a record claiming a capture that never happened, and `assessCaptureTrust`
 * reads an absence as UNMEASURED, which is exactly what it is.
 */
/**
 * Which photograph this seating is actually saved against, and whether it is the building's own.
 *
 * 🔴 REUSE IS DECIDED HERE AND NOWHERE ELSE, FROM THE VENUE'S STORED PATH — never from a flag on the
 * body (owner, 2026-10-10). A phone that sends no photo gets the board the venue already holds; a
 * phone that sends one is REPLACING the board, which is the "the timetable changed" button. So the
 * only path a seating can ever reuse is one this venue itself recorded, and a client cannot reach
 * another rep's photograph by naming it.
 *
 * `phoenix_crm_insert_place` makes the same decision again, under the venue's row lock, by comparing
 * the path it is handed against the stored one: this function is the server's wording of the rule and
 * that comparison is its enforcement.
 */
/**
 * `extraPaths` are the timetable's pages 2 to 5: the ones sent with a fresh photo, or the board's own on a
 * reuse. `addedPaths` are photos the rep is ADDING to a reused board (owner, 25 Nov 2026: "replace the
 * current timetable or ... add to what exists"), read after its own pages and appended to it once the save
 * lands; always empty with a fresh photo.
 */
export type EffectiveSeatedPhoto = { path: string; reused: boolean; extraPaths: string[]; addedPaths: string[] };

export function effectiveSeatedPhoto(venue: SeatingVenue, seated: SeatedPlaceDraft): EffectiveSeatedPhoto {
  if (seated.photoPath) return { path: seated.photoPath, reused: false, extraPaths: seated.extraPhotoPaths, addedPaths: [] };
  // The first customer in a building: no board on file and the phone sent none, so this is the one
  // case where the refusal still belongs. Photos to ADD need a board to add to, so they do not answer it.
  if (!venue.schedulePhotoPath) throw validationError(SEATED_PLACE_NO_PHOTO);
  const addedPaths = seated.addedPhotoPaths.filter((path) => path !== venue.schedulePhotoPath && !venue.scheduleExtraPhotoPaths.includes(path));
  // Refused before anything is read or written: the board on file holds five photos at most.
  const full = addedPagesRefusal(venue.scheduleExtraPhotoPaths.length, addedPaths.length);
  if (full) throw validationError(full);
  return { path: venue.schedulePhotoPath, reused: true, extraPaths: venue.scheduleExtraPhotoPaths, addedPaths };
}

export async function seatedPlacePayload(venue: SeatingVenue, seated: SeatedPlaceDraft): Promise<Row> {
  const photo = effectiveSeatedPhoto(venue, seated);
  // 🔴 NO SKEW ON A REUSED BOARD, and null is the honest answer rather than the convenient one: the
  // slot behind it was issued on another day, possibly to another rep, so the gap between its clock
  // and this moment measures nothing about the phone saving now. `assessCaptureTrust` reads an
  // absence as UNMEASURED, which is exactly what it is.
  const issuedAt = photo.reused ? null : await photoSlotIssuedAt(photo.path).catch(() => null);
  return {
    photo_path: photo.path,
    lat: venue.lat,
    lon: venue.lon,
    accuracy_meters: venue.accuracyMeters,
    point_source: "shared_place",
    shared_place_id: venue.sharedPlaceId,
    // The phone sends no clock on a seating (there is no Capture-location step), so the skew is only
    // the photo's own, read exactly as it is for a place.
    device_skew_minutes: issuedAt ? deviceClockSkewMinutes(null, new Date(issuedAt)) : null,
    label: seated.label,
    session: seated.session,
    ...venue.location,
    timings: seated.timings,
  };
}

// ── The customer who IS the building ────────────────────────────────────────────────────────────

/**
 * 🔴 THE BUILDING'S SIGN NAMES THIS CUSTOMER, SO NO TIMETABLE IS ASKED (owner, 25 Dec 2026: a hospital needs only a
 * photo of its sign). Answers the check his own place keeps, or null when he is somebody else, a PM customer, or the
 * sign was never read — and then the timetable is asked exactly as before.
 *
 * One door photo is one customer's own place (`phoenix_crm_places_photo_uidx`), so a second customer the same sign
 * names is asked for the timetable instead of meeting a refusal about a photo he did not take. The customer already
 * standing here is let through: the database answers that he is already in this building.
 */
export async function ownBuildingCheck(
  venue: SeatingVenue,
  subject: { name: string; listType: PhoenixCrmListType; customerId: string | null } | null,
): Promise<PhoenixCrmSignboardCheck | null> {
  if (!subject || !venue.doorPhotoPath) return null;
  const check = buildingSignNamesCustomer({
    customerName: subject.name,
    listType: subject.listType,
    photoBrick: text(venue.location.brick_name),
    stored: venue.signboardCheck,
  });
  if (!check) return null;
  const { data, error } = await getSupabaseAdmin()
    .from("phoenix_crm_places")
    .select("customer_id, status")
    .eq("photo_path", venue.doorPhotoPath)
    .is("shared_place_id", null)
    .limit(1);
  throwIfError(error);
  const taken = ((data ?? []) as Row[])[0];
  if (taken && !(taken.status === "active" && text(taken.customer_id) === subject.customerId)) return null;
  return check;
}

/**
 * The place of the customer who is the building, as `phoenix_crm_insert_place` reads it: which building, the hours
 * and the room. Every reading, the photo and the brick are copied from the building's row by the database.
 */
export function ownBuildingPlacePayload(venue: SeatingVenue, seated: SeatedPlaceDraft, check: PhoenixCrmSignboardCheck): Row {
  return {
    own_building_id: venue.sharedPlaceId,
    label: seated.label,
    timings: seated.timings,
    signboard_check: jsonbSafe(check),
  };
}

/** Asked when a building is chosen, so the rep's screen never opens the timetable camera for a hospital. */
export async function customerIsTheBuilding(viewer: PhoenixCrmViewer, raw: unknown): Promise<boolean> {
  const body = record(raw);
  const { seat, isTest } = territoryForValidation(viewer, body.seatId, readTestFlag(body.test));
  const name = text(body.customerName);
  if (!name || body.listType !== "AM") return false;
  const venue = await sharedPlaceForSeating({ seatId: seat.seatId, isTest, sharedPlaceId: String(body.sharedPlaceId ?? "") });
  const customerId = isUuid(body.customerId) ? String(body.customerId).toLowerCase() : null;
  return (await ownBuildingCheck(venue, { name, listType: "AM", customerId })) !== null;
}

/** The draft, parsed, or null when this body is not a seating at all. */
export function seatedDraftOf(body: Row): SeatedPlaceDraft | null {
  if (body.seated === undefined || body.seated === null) return null;
  const parsed = parseSeatedPlaceDraft(body.seated);
  if (!parsed.ok) throw validationError(parsed.error);
  return parsed.value;
}

// ── The administrator's board, and his decision ─────────────────────────────────────────────────

/**
 * A reading, in the shape the review rows already use. It is declared here rather than imported from
 * `server/validation-reviews.ts` deliberately: that file imports `loadSharedPlaceNames` from this
 * one, so an import back would close a cycle.
 */
export type SharedPlaceReading = { lat: number; lon: number; accuracyMeters: number | null };

export type SharedPlaceBoardRow = SharedPlaceRow & {
  /**
   * What THIS viewer may do about the building's "no timetable" marker: declare it, take it back, or
   * nothing. The Super Admin alone, never on a rejected building (`noTimetableControl`).
   */
  noTimetableControl?: NoTimetableControl;
  /** A HELD building only: how long it has waited for a decision, in the board's words. */
  waitingText?: string | null;
  /** A HELD building only: it has waited `WAITING_LONG_HOURS` or more. */
  waitingLong?: boolean;
  repName: string;
  territory: string;
  line: string | null;
  region: string | null;
  isTest: boolean;
  mapsLink: string;
  /** Where the phone stood for the signboard photo, and the standalone Capture-location reading. */
  photo: SharedPlaceReading | null;
  pin: SharedPlaceReading | null;
  signboard: { verdict: string; reason: string | null; signText: string | null; note: string | null } | null;
  decidedAtText: string | null;
  /** The instant behind `decidedAtText`: what the Period filter reads a decided building by. */
  decidedAt?: string | null;
  /** 🔴 Null for a viewer who decides nothing, with `decisionNote`: a field a browser receives counts as shown. */
  decidedByName: string | null;
  decisionNote: string | null;
  /**
   * Set when the administrator declared that this building has NO timetable and validates its customers
   * himself, as an exception (owner, 2026-10-18, City clinic: "make the place validated, and make those
   * doctors validated by the admin as an exception for this polyclinic and show this"). A marker for the
   * screen ONLY — nothing validates a customer off it, so one seated there later is still held for him.
   * 🔴 `byName` is null for a viewer who decides nothing; the marker itself stays, because a manager's
   * board still says the building has no timetable.
   */
  timetableExempt: { atText: string; byName: string | null } | null;
  /**
   * The last time this building's "no timetable" declaration was TAKEN BACK (owner, 14 Nov 2026: "Record
   * who took back"): who took it back and when, and whose declaration that ended. Read from the
   * append-only trail, and only on a building that is NOT declared now.
   * 🔴 Null for a viewer who decides nothing, and so is each name in it, like `decidedByName`: a
   * manager's board never says who.
   */
  timetableTakenBack: { atText: string; byName: string | null; declaredAtText: string; declaredByName: string | null } | null;
  /**
   * Whether this venue's REJECTION can still be taken back (owner, 2026-10-15: "make me able to
   * approve validation after rejection") — the same pair of tests the database makes: still retired,
   * and with the `retired_at` the rejection stamped, which is how the restore finds the places it
   * retired. The mirror of a review row's `restorable`.
   */
  restorable: boolean;
  /**
   * 🔴 The Super Admin approved this building, so nobody else may reject it (owner, 2026-11-16). Always
   * false for a Super Admin viewer, and for a building still held or already rejected.
   */
  lockedBySuperAdmin?: boolean;
};

function readingOf(lat: unknown, lon: unknown, accuracy: unknown): SharedPlaceReading | null {
  const latitude = numberOrNull(lat);
  const longitude = numberOrNull(lon);
  return latitude === null || longitude === null ? null : { lat: latitude, lon: longitude, accuracyMeters: numberOrNull(accuracy) };
}

/**
 * The building's sign as the board shows it: the stored check, judged again by today's building rule
 * (`buildingSignboardNow`) so a building captured before a rule was fixed is not still recommended for
 * REJECT on a verdict the rules no longer give. Nothing is written.
 */
function signboardOf(value: unknown, buildingName: string, brickName: string | null): SharedPlaceBoardRow["signboard"] {
  const stored = value && typeof value === "object" ? (value as Row) : null;
  if (!stored || typeof stored.verdict !== "string") return null;
  const check = buildingSignboardNow(stored as unknown as PhoenixCrmSignboardCheck, buildingName, brickName) as unknown as Row;
  return {
    verdict: String(check.verdict),
    reason: text(check.reason),
    signText: text(check.signText ?? check.sign_text),
    note: text(check.note),
  };
}

/**
 * The latest take-back of each building's "no timetable" declaration, by building, from the trail the
 * declaration's own function writes (`phoenix_crm_shared_place_timetable_marks`). A take-back is rare, so
 * all of them are one read, newest first, and the first one met for a building is its latest.
 */
async function loadTimetableTakeBacks(): Promise<Map<string, Row>> {
  const read = await readEveryPage<Row>(
    () =>
      getSupabaseAdmin()
        .from("phoenix_crm_shared_place_timetable_marks")
        .select("id, shared_place_id, actor_hr_id, acted_at, declared_at, declared_by_hr_id")
        .eq("action", "taken_back")
        .order("acted_at", { ascending: false })
        .order("id", { ascending: false }),
    { maxRows: 5_000, whenFull: "stop", what: "The no-timetable declarations taken back", uniqueBy: (row) => String(row.id) },
  );
  throwIfError(read.error);
  const latest = new Map<string, Row>();
  for (const row of read.rows) {
    const building = String(row.shared_place_id);
    if (!latest.has(building)) latest.set(building, row);
  }
  return latest;
}

/**
 * Every venue in the company, newest first, for the Polyclinics section of the place-checks page.
 *
 * Paged with a `capped` flag like every board read in this module: a read that silently stopped at
 * 1,000 rows would under-report what is waiting, which `docs/needs-you.md` forbids.
 */
export async function loadSharedPlaceBoard(viewer: PhoenixCrmViewer): Promise<{ rows: SharedPlaceBoardRow[]; capped: boolean }> {
  // null is the whole company (the Super Admin), a seat list is one district manager's own team
  // (owner, 2026-10-13). It THROWS for anybody else — see `placeChecksSeatScope`.
  const seats = placeChecksSeatScope(viewer);
  const decides = readsCompanyPlaceChecks(viewer);
  const read = await readEveryPage<Row>(
    () => {
      const query = getSupabaseAdmin()
        .from("phoenix_crm_shared_places")
        .select(
          `${SHARED_PLACE_COLUMNS}, created_at, signboard_check, decided_at, decided_by_hr_id, decision_note, ` +
            "retired_at, refusal_reason, pin_lat, pin_lon, pin_accuracy_meters, photo_lat, photo_lon, photo_accuracy_meters, " +
            "timetable_exempt_at, timetable_exempt_by_hr_id",
        )
        // 🔴 A REJECTED VENUE IS ON THIS BOARD AGAIN, AND ONLY BECAUSE THERE IS NOW SOMETHING TO DO
        // ABOUT IT (owner, 2026-10-15: "make me able to approve validation after rejection"). Until
        // then it was deliberately absent — the rep had been told what is wrong with the photo and
        // captured it again — and that absence was the whole defect: a venue rejection retires the
        // building, retires every customer seated in it and sends each back to To validate, and
        // nothing on any screen could take it back. Measured the same day: 35 retired venues on
        // production, no way back from any of them. A retired row is drawn only while it is still
        // reversible and recent (`RESTORABLE_SHOWN_DAYS`), never for ever.
        .or(`status.in.(active,held),and(status.eq.retired,retired_at.gte.${restorableSince()})`);
      return seatScoped(query, seats)
        .order("created_at", { ascending: false })
        .order("id", { ascending: false });
    },
    { maxRows: 10_000, whenFull: "stop", what: "The polyclinics and centres in use", uniqueBy: (row) => String(row.id) },
  );
  throwIfError(read.error);
  const rows = read.rows;
  if (rows.length === 0) return { rows: [], capped: false };

  const [counts, { takeBacks, names }, lockedFor] = await Promise.all([
    seatedCounts(rows.map((row) => String(row.id))),
    (async () => {
      // 🔴 The deciders alone are read the trail: a manager's board never learns who took anything back.
      const takeBacks = decides ? await loadTimetableTakeBacks() : new Map<string, Row>();
      const names = await loadPeopleNames([
        ...rows.map((row) => text(row.created_by_hr_id)),
        ...rows.map((row) => text(row.decided_by_hr_id)),
        ...rows.map((row) => text(row.timetable_exempt_by_hr_id)),
        ...[...takeBacks.values()].flatMap((mark) => [text(mark.actor_hr_id), text(mark.declared_by_hr_id)]),
      ]);
      return { takeBacks, names };
    })(),
    // Only a decider is ever offered Reject, so only a decider needs the Super Admins read.
    decides ? approvalLockFor(viewer) : Promise.resolve(() => false),
  ]);

  const now = new Date();
  const canDeclare = canDecideSharedPlaces(viewer);
  return {
    capped: read.capped,
    rows: rows.map((row): SharedPlaceBoardRow => {
      const base = mapSharedPlace(row, counts.get(String(row.id)) ?? 0);
      const seat = viewer.org.seats.get(String(row.seat_id));
      const held = base.status === "held";
      // A building declared now shows its declaration; the take-back is of one that is not.
      const takenBack = text(row.timetable_exempt_at) ? null : (takeBacks.get(String(row.id)) ?? null);
      return {
        ...base,
        // A building is held at its capture, so that instant is when its wait began.
        waitingText: held ? waitingText(base.capturedAt, now) : null,
        waitingLong: held && waitingIsLong(base.capturedAt, now),
        repName: nameOf(names, text(row.created_by_hr_id), "A rep"),
        territory: seat ? territoryName(seat) : "Territory no longer in the organogram",
        line: seat?.lineName ?? null,
        region: seat?.regionName ?? null,
        isTest: row.is_test === true,
        mapsLink: `https://www.google.com/maps/search/?api=1&query=${base.point.lat},${base.point.lon}`,
        photo: readingOf(row.photo_lat, row.photo_lon, row.photo_accuracy_meters),
        pin: readingOf(row.pin_lat, row.pin_lon, row.pin_accuracy_meters),
        signboard: signboardOf(row.signboard_check, String(row.name ?? ""), text(row.brick_name)),
        decidedAtText: text(row.decided_at) ? formatPhoenixDateTime(String(row.decided_at)) : null,
        decidedAt: text(row.decided_at),
        decidedByName: decides && text(row.decided_by_hr_id) ? nameOf(names, text(row.decided_by_hr_id), "The administrator") : null,
        decisionNote: decides ? text(row.decision_note) : null,
        timetableExempt: text(row.timetable_exempt_at)
          ? {
              atText: formatPhoenixDateTime(String(row.timetable_exempt_at)),
              byName: decides ? nameOf(names, text(row.timetable_exempt_by_hr_id), "The administrator") : null,
            }
          : null,
        timetableTakenBack: takenBack
          ? {
              atText: formatPhoenixDateTime(String(takenBack.acted_at)),
              byName: decides ? nameOf(names, text(takenBack.actor_hr_id), "The administrator") : null,
              declaredAtText: formatPhoenixDateTime(String(takenBack.declared_at)),
              declaredByName: decides ? nameOf(names, text(takenBack.declared_by_hr_id), "The administrator") : null,
            }
          : null,
        noTimetableControl: noTimetableControl({ canDeclare, status: base.status, exempt: text(row.timetable_exempt_at) !== null }),
        // The same pair of tests the database makes, so the control appears exactly where it works.
        restorable: row.status === "retired" && text(row.retired_at) !== null,
        lockedBySuperAdmin: row.status === "active" && lockedFor(row.decided_by_hr_id),
      };
    }),
  };
}

export type SharedPlaceDecision = {
  sharedPlaceId: string;
  name: string;
  status: "active" | "retired";
  placesRetired: number;
  reopened: Array<{ customerId: string; customerName: string; repHrId: string | null }>;
};

/**
 * The system's advice on a building still HELD, read just before it is decided, so the decision can keep
 * it (the rebuild, 23 Nov 2026; `place-check-stored-advice.ts`). The board row's own reading of the sign
 * (`signboardOf`), so it is the advice the page showed. Null for a building already decided and for
 * anything that could not be read. Never throws.
 */
async function adviceOnHeldBuilding(sharedPlaceId: string): Promise<PlaceCheckAdvice | null> {
  try {
    const [venue] = await selectByIds<Row>("phoenix_crm_shared_places", "id, status, name, brick_name, signboard_check", "id", [sharedPlaceId]);
    if (!venue || venue.status !== "held") return null;
    return adviseOnBuilding({ signboard: signboardOf(venue.signboard_check, String(venue.name ?? ""), text(venue.brick_name)) });
  } catch (error) {
    logError("Phoenix CRM building advice could not be read before a decision", { error, labels: { event: "phoenix_crm_place_check_advice_unread" } });
    return null;
  }
}

/**
 * Approve a venue, or reject it.
 *
 * A rejection retires the venue, retires every place seated in it, and sends each of those customers
 * back to To validate with `reopened_at` stamped — so each one is first in his rep's own list again.
 * The notice they get is the EXISTING `phoenix_crm.validation_not_confirmed`, already on the email
 * allow-list and already worded as the system's rather than a person's (golden rule #1).
 */
export async function decideSharedPlace(viewer: PhoenixCrmViewer, raw: unknown): Promise<SharedPlaceDecision> {
  if (!canDecideValidationReviews(viewer)) throw forbiddenError("Only the Super Admin decides these.");
  const body = record(raw);
  if (!isUuid(body.sharedPlaceId)) throw validationError("Choose the polyclinic or centre to decide.");
  const decision = body.decision === "approve" ? "approve" : body.decision === "reject" ? "reject" : null;
  if (!decision) throw validationError("Choose approve or reject.");
  // A refusal always says what is wrong with the photo, in the owner's own closed list (2026-10-08):
  // the rep is told that reason and nothing else, so a rejection without one is refused here. A building is
  // offered only the reasons true of a building (`reasonsFor("building")`) — never `short_name`, which its
  // own CHECK does not hold.
  const refusalReason = decision === "reject" ? buildingRefusalReason(body.refusalReason) : null;
  if (decision === "reject" && !refusalReason) throw validationError(VALIDATION_REASON_REQUIRED);
  // The comment as every other decision on this page takes it: trimmed, 500 characters at most, and a
  // blank one is no comment (`cleanText`, as `decideValidationReview`).
  const note = cleanText(body.note, 500);

  // 🔴 THE SUPER ADMIN IS NEVER BLOCKED (owner, 24 Nov 2026: "never block admin from appproving rejecting re
  // approving or rejecdting never ever ever never"). His Approve on a RETIRED building is its take-back.
  if (decision === "approve" && canRestoreValidation(viewer)) {
    const sharedPlaceId = String(body.sharedPlaceId).toLowerCase();
    const { data: building, error: buildingError } = await getSupabaseAdmin().from("phoenix_crm_shared_places").select("status").eq("id", sharedPlaceId).maybeSingle();
    throwIfError(buildingError);
    if (text((building as Row | null)?.status) === "retired") {
      const restored = await restoreSharedPlace(viewer, { sharedPlaceId, note });
      return { sharedPlaceId: restored.sharedPlaceId, name: restored.name, status: "active", placesRetired: 0, reopened: [] };
    }
  }

  // What the system advised, read while the building is still held, and kept once the decision has landed.
  const adviceThen = await adviceOnHeldBuilding(String(body.sharedPlaceId).toLowerCase());
  const result = await callPhoenixCrm<Row>("phoenix_crm_decide_shared_place", {
    p: {
      shared_place_id: String(body.sharedPlaceId).toLowerCase(),
      actor_hr_id: viewer.hrId,
      decision,
      note,
      refusal_reason: refusalReason,
    },
  });
  await keepBuildingAdviceQuietly(String(result.shared_place_id), adviceThen);

  const reopened = Array.isArray(result.reopened) ? (result.reopened as Row[]) : [];
  // 🔴 THE REJECTION MUST SPEAK. Until 2026-10-09 this returned here, so a refused venue reopened
  // every customer seated in it in SILENCE — against this module's own promise that a rep is told
  // what is wrong with his photo and nothing else, and against the paragraph above this function.
  // One notice per customer actually back under To validate, which is what the RPC returns.
  await tellSeatedRepsValidateAgain(viewer, result, reopened);
  // The comment written with it, on either answer (owner, 2026-11-01).
  await tellDecisionComment(viewer, "shared_place", String(result.shared_place_id), note);
  // Each customer an approval validated is validated on the other two lines of his area too (owner,
  // 2026-11-12; line-twins.ts), after the reply.
  const validatedNow = Array.isArray(result.validated) ? (result.validated as Row[]).map((row) => text(row.customer_id)) : [];
  // Phoenix CRM validation audit, 14 Nov 2026: a customer an approval validates no longer needs a new
  // photo, so the "validate again" notice an earlier refusal left in his rep's bell is answered.
  for (const customerId of validatedNow) await withdrawValidateAgainNoticeQuietly(customerId);
  if (validatedNow.length > 0) {
    await afterResponse("phoenix-crm: share venue validations across the lines", async () => {
      if (decision === "approve") await measureBuildingsOwnHospitalQuietly(viewer, result);
      for (const customerId of validatedNow) await shareAcrossLinesQuietly(customerId);
    });
  }
  // 🔴 A REJECTED BUILDING MEASURES NO VISIT AGAIN — a send-back keeps every visit's earlier distance
  // (owner, 19 Nov 2026: "Keep earlier distances"). From 14 Nov to 19 Nov a rejected building measured
  // again every visit to the customers seated in it, as a refused single place then did, and a customer
  // with a clinic of his own had every visit in the building turned "far" from that clinic. Taking the
  // rejection back (`restoreSharedPlace`) is what measures them again.
  // 🔴 A REJECTED BUILDING'S SEATS TAKE THEIR COPIES ON THE OTHER LINES WITH THEM (23 Dec 2026, the code
  // review). The database trigger removes each copy, exactly as for a rejected single place, but nothing
  // here followed them, so a doctor on another line whose copy came from a seat in this building was left
  // without a place while a twin of his was still validated. The same follow-up the two other rejections
  // run, after the reply, and their visits keep their distances too.
  if (decision === "reject") {
    const rejectedBuilding = String(result.shared_place_id);
    await afterResponse("phoenix-crm: follow a rejected building's line copies", async () => {
      const seats = await placesOfBuilding(rejectedBuilding, "retired");
      await followLineTwinCopiesQuietly(seats.map((seat) => String(seat.id)), viewer.config.settings, { retired: true, keepDistances: true });
    });
  }
  // A rejected building takes every seat's pin off My map and an approved one puts its customers on; the
  // landing cards read again rather than waiting out their minute, as after a single place's decision.
  invalidateMyMapSnapshotCache("phoenix-crm-decide-shared-place");
  return {
    sharedPlaceId: String(result.shared_place_id),
    name: String(result.name),
    status: result.status === "retired" ? "retired" : "active",
    placesRetired: numberOrNull(result.places_retired) ?? 0,
    reopened: reopened.map((row) => ({
      customerId: String(row.customer_id),
      customerName: String(row.customer_name ?? "This customer"),
      repHrId: text(row.rep_hr_id),
    })),
  };
}

/** A building's seats, and the hospital the building is: that place is its own, so it is found by its basis. */
async function placesOfBuilding(sharedPlaceId: string, status: "active" | "retired"): Promise<Row[]> {
  const columns = "id, customer_id, seat_id, is_test";
  const [seats, own] = await Promise.all([
    selectByIds<Row>("phoenix_crm_places", columns, "shared_place_id", [sharedPlaceId], (query) => query.eq("status", status)),
    selectByIds<Row>("phoenix_crm_places", columns, "trusted_basis->>shared_place_id", [sharedPlaceId], (query) =>
      query.eq("status", status).eq("trusted_basis->>kind", APPROVED_BUILDING_BASIS),
    ),
  ]);
  return [...seats, ...own];
}

/**
 * The hospital the building IS (owner, 23 Dec 2026: "Make it automatic") was validated with it and had no place
 * until now, so its visits never measured are measured, as after any validation. 🔴 On an APPROVAL only: a rejected
 * building measures no visit again (owner, 19 Nov 2026). A seated customer is not here: his were at his seating.
 */
async function measureBuildingsOwnHospitalQuietly(viewer: PhoenixCrmViewer, approved: Row): Promise<void> {
  const validated = Array.isArray(approved.validated) ? (approved.validated as Row[]) : [];
  for (const row of validated) {
    if (row.own_building !== true) continue;
    await restampVisitLocationsQuietly({
      seatId: String(approved.seat_id),
      isTest: approved.is_test === true,
      customerId: String(row.customer_id),
      actorHrId: viewer.hrId,
      settings: viewer.config.settings,
      scope: "unplaced",
    });
  }
}

/**
 * Measure again every visit to the customers seated in one venue, after the venue's places were brought
 * back (`active`, a rejection taken back). A rejection calls it no more (owner, 19 Nov 2026: a send-back
 * keeps the visits' earlier distances).
 *
 * Phoenix CRM validation audit, 14 Nov 2026. The function that brings a venue back returns only the
 * customers whose STATUS changed; a customer who kept another place of his own regained a measuring
 * point all the same, so the seated places are read here and each customer is measured once. Never
 * throws: the decision it follows is already committed.
 */
async function restampSeatedCustomersQuietly(viewer: PhoenixCrmViewer, sharedPlaceId: string, seated: "active" | "retired"): Promise<void> {
  try {
    const places = await placesOfBuilding(sharedPlaceId, seated);
    const measured = new Set<string>();
    for (const place of places) {
      const customerId = text(place.customer_id);
      if (!customerId || measured.has(customerId)) continue;
      measured.add(customerId);
      await restampVisitLocationsQuietly({
        seatId: String(place.seat_id),
        isTest: place.is_test === true,
        customerId,
        actorHrId: viewer.hrId,
        settings: viewer.config.settings,
        scope: "all",
      });
    }
  } catch (error) {
    logError("Phoenix CRM venue visits not measured again", { error, labels: { event: "phoenix_crm_shared_place_restamp_failed" } });
  }
}

/**
 * Tell every rep whose customer a refused venue just sent back to To validate, and what is wrong with
 * the venue's photo — the EXISTING `phoenix_crm.validation_not_confirmed` notice, with `via`
 * `shared_place` so it carries the venue's wording rather than the six sentences about a customer's
 * own door (`sharedPlaceRefusalRepText`).
 *
 * 🔴 ONLY FOR A CUSTOMER REALLY BACK UNDER TO VALIDATE, and the RPC has already decided that: it puts
 * a row in `reopened` only where the customer ended `pending`, so a seated place whose customer keeps
 * another active place of his own is absent, and no bell is raised about something he cannot act on.
 *
 * The venue's own id stands in for the review id — a venue carries its decision on its own row and has
 * no review row. 🔴 IT IS NO LONGER ONE KEY PER REFUSAL FOR EVER: since 2026-10-15 a rejected venue
 * can be brought back (`restoreSharedPlace`) and rejected again, so the DECISION'S OWN INSTANT rides
 * on the key as `attempt` — without it the second refusal would land on the first one's key and reach
 * nobody, which is the silence this function exists to end.
 * Never throws: the decision is already committed, and a notice that cannot be raised must not undo it.
 */
async function tellSeatedRepsValidateAgain(viewer: PhoenixCrmViewer, result: Row, reopened: Row[]): Promise<void> {
  if (reopened.length === 0) return;
  // 🔴 ONE STAMP FOR THIS REFUSAL, READ FROM THE CLOCK AND NOT FROM THE ROW — and read ONCE, outside
  // the loop, so every customer of one refusal shares it. `phoenix_crm_decide_shared_place` does not
  // return `decided_at`, and `text(result.decided_at)` would therefore be a silently dead branch:
  // undefined, no suffix, and the second refusal of a restored venue reaching nobody — which is the
  // whole thing this is for. Restating a 150-line RPC to return a string the caller already knows
  // would be the worse trade; the only requirement is that two refusals of one venue differ, and a
  // restore has to happen between them. A retried POST cannot double-send either: the RPC raises
  // `shared_place_retired` on an already-retired venue and never reaches this function again.
  const attempt = new Date().toISOString();
  const sharedPlaceId = text(result.shared_place_id);
  const seat = viewer.org.seats.get(String(result.seat_id));
  const reason = text(result.refusal_reason);
  if (!sharedPlaceId || !seat) return;
  for (const row of reopened) {
    try {
      const customerId = text(row.customer_id);
      const repHrId = text(row.rep_hr_id);
      if (!customerId || !repHrId) continue;
      await notifyPhoenixCrm(
        {
          kind: "validation_not_confirmed",
          seat,
          repHrId,
          customerId,
          customerName: text(row.customer_name) ?? "A customer",
          reviewId: sharedPlaceId,
          reason,
          via: "shared_place",
          attempt,
        },
        row.is_test === true || result.is_test === true,
      );
    } catch (error) {
      logError("Phoenix CRM shared-place validate-again notice failed", {
        error,
        labels: { event: "phoenix_crm_shared_place_validate_again_notify_failed" },
      });
    }
  }
}

/** Why one customer is waiting to be captured again, when a VENUE's refusal is what reopened him. */
export type SharedPlaceRefusalForCustomer = {
  /** The rep who photographed the TIMETABLE — his capture is the one that was retired. */
  repHrId: string | null;
  sharedPlaceId: string;
  sharedPlaceName: string;
  /** A key from `VALIDATION_REFUSAL_REASON_KEYS`, as chosen on the venue. */
  refusalReason: string | null;
  /** Who rejected the venue and when (owner, 2026-10-20) — raw, so the caller names the person. */
  decidedByHrId: string | null;
  decidedAt: string | null;
};

/** Whether a seat was retired by its building's own rejection: both carry the one instant that rejection stamped. */
function retiredTogether(seatRetiredAt: unknown, buildingRetiredAt: unknown): boolean {
  const seat = Date.parse(String(seatRetiredAt ?? ""));
  return Number.isFinite(seat) && seat === Date.parse(String(buildingRetiredAt ?? ""));
}

/**
 * For each of these customers, the refused VENUE behind his reopen — `customerId → the refusal`.
 *
 * 🔴 THE BOARD CANNOT GET THIS FROM A REVIEW ROW, AND READ 'A rep' / 'No reason was chosen' BECAUSE IT
 * TRIED (measured on staging, 2026-10-09, both reopened customers of one rejected venue). A venue
 * refusal writes NO `phoenix_crm_validation_reviews` row for the customer: the reason is stamped on
 * `phoenix_crm_shared_places.refusal_reason`, and the rep is the one on the retired seated place. So
 * the join is place → venue, and a customer whose own place was refused is simply absent from the map.
 */
export async function loadSharedPlaceRefusalsForCustomers(
  customerIds: ReadonlyArray<string | null | undefined>,
): Promise<Map<string, SharedPlaceRefusalForCustomer>> {
  const byCustomer = new Map<string, SharedPlaceRefusalForCustomer>();
  const places = (
    await selectByIds<Row>(
      "phoenix_crm_places",
      "id, customer_id, shared_place_id, trusted_basis, created_by_hr_id, retired_at",
      "customer_id",
      customerIds,
      (query) => query.eq("status", "retired").or("shared_place_id.not.is.null,trusted_basis->>kind.eq.approved_building"),
    )
  ).map((place): Row => ({ ...place, shared_place_id: text(place.shared_place_id) ?? text(record(place.trusted_basis).shared_place_id) }));
  if (places.length === 0) return byCustomer;
  // The LATEST retired seating is the one he is waiting on, exactly as the latest refusal is.
  const latest = new Map<string, Row>();
  for (const place of places) {
    const customerId = text(place.customer_id);
    if (!customerId) continue;
    const current = latest.get(customerId);
    if (!current || String(place.retired_at ?? "") > String(current.retired_at ?? "")) latest.set(customerId, place);
  }
  const venues = await selectByIds<Row>(
    "phoenix_crm_shared_places",
    "id, name, status, refusal_reason, decided_by_hr_id, decided_at, retired_at",
    "id",
    [...latest.values()].map((place) => text(place.shared_place_id)),
  );
  const byVenue = new Map(venues.map((venue) => [String(venue.id), venue] as const));
  for (const [customerId, place] of latest) {
    const venue = byVenue.get(String(place.shared_place_id));
    // A venue still active did not reopen anybody — its places are retired one by one, by a move or a
    // refusal of that seating, and those carry a review row of their own.
    if (!venue || venue.status !== "retired") continue;
    // 🔴 ONLY A SEAT THE BUILDING'S OWN REJECTION RETIRED (23 Dec 2026, the code review). A seat rejected on
    // its own row days before its building was rejected read the building's reason, decider and time here,
    // and the later of the two decisions is the one the row shows. The rejection stamps one instant on the
    // building and on every seat it retires, which is the test `phoenix_crm_restore_shared_place` makes
    // (`retired_at`); a seat retired at any other moment has a refusal of its own.
    if (!retiredTogether(place.retired_at, venue.retired_at)) continue;
    byCustomer.set(customerId, {
      repHrId: text(place.created_by_hr_id),
      sharedPlaceId: String(venue.id),
      sharedPlaceName: String(venue.name ?? "A polyclinic or centre"),
      refusalReason: text(venue.refusal_reason),
      decidedByHrId: text(venue.decided_by_hr_id),
      decidedAt: text(venue.decided_at),
    });
  }
  return byCustomer;
}

// ── Taking a venue rejection back ───────────────────────────────────────────────────────────────

export type SharedPlaceRestore = {
  sharedPlaceId: string;
  name: string;
  placesRestored: number;
  /** Who is in use again, by name, so the screen can say what the undo actually did. */
  validated: Array<{ customerId: string; customerName: string }>;
  /** Who is STILL under To validate, and therefore still in no KPI — a fact, never a failure. */
  stillWaiting: Array<{ customerId: string; customerName: string }>;
};

/**
 * Approve a venue after rejecting it (owner, 2026-10-15: "make me able to approve validation after
 * rejection").
 *
 * The mirror of `restoreValidation` for a BUILDING, and the one thing on this page that had no undo
 * at all: a venue rejection retires the venue, retires every place seated in it and sends each of
 * those customers back to To validate, and `loadSharedPlaceBoard` then hid the row completely.
 *
 * 🔴 EVERY RULE ABOUT WHAT COMES BACK IS THE DATABASE'S, NOT THIS FUNCTION'S. The RPC decides which
 * places that rejection retired (by the `retired_at` it stamped on all of them in one transaction),
 * and it confirms a seated customer only under the three holds approving a HELD venue already keeps —
 * no timetable on file, a timetable read as another name or as no schedule, or his own location still
 * waiting on a validation review. So a restore can never validate somebody an approval would not.
 *
 * 🔴 AND THE REP IS TOLD NOTHING BY IT, deliberately — the same silence `restoreValidation` keeps. He
 * was told what was wrong with the photo and that the place was back under To validate; when it comes
 * back he simply has it again, and his own screens never say that a person decided either way (golden
 * rule #1). The notice he already has is withdrawn by the customer's own validation, by prefix. A
 * comment written with the restore is the one exception: he and his manager read it (owner, 2026-11-01).
 */
export async function restoreSharedPlace(viewer: PhoenixCrmViewer, raw: unknown): Promise<SharedPlaceRestore> {
  // The Super Admin alone, like every rejection taken back (owner, 2026-11-10: "the SFE cannot").
  if (!canRestoreValidation(viewer)) throw forbiddenError("Only the Super Admin approves a validation after it was rejected.");
  const body = record(raw);
  if (!isUuid(body.sharedPlaceId)) throw validationError("Choose the polyclinic or centre to bring back.");
  // Optional everywhere on this page since 2026-10-15 ("admin comment is optional"); trimmed and held to
  // 500 characters like every other decision's comment (`cleanText`).
  const note = cleanText(body.note, 500);

  const result = await callPhoenixCrm<Row>("phoenix_crm_restore_shared_place", {
    p: {
      shared_place_id: String(body.sharedPlaceId).toLowerCase(),
      actor_hr_id: viewer.hrId,
      note,
    },
  });

  const people = (value: unknown): Array<{ customerId: string; customerName: string }> =>
    (Array.isArray(value) ? (value as Row[]) : []).map((row) => ({
      customerId: String(row.customer_id),
      customerName: String(row.customer_name ?? "This customer"),
    }));

  await tellDecisionComment(viewer, "shared_place", String(result.shared_place_id), note);

  // Phoenix CRM validation audit, 14 Nov 2026: bringing a building back did none of the three things
  // taking back ONE rejected place does (`restoreValidation`), so a restored building left its
  // customers' bells asking for a new photo, their visits unmeasured against the places that came back,
  // and their rows on the other two lines waiting. The paragraph above says the notice "is withdrawn by
  // the customer's own validation": that validation is this one, and nothing withdrew it.
  const validated = people(result.validated);
  // 1. The bell that asked for the photo again goes, for each customer this restore validated.
  for (const person of validated) await withdrawValidateAgainNoticeQuietly(person.customerId);
  // 2 and 3, after the reply (a building can seat many customers): every visit to a customer whose place
  // came back is measured again, and each customer validated now is validated on the other lines of his
  // area too (line-twins.ts).
  await afterResponse("phoenix-crm: follow a restored venue's customers", async () => {
    await restampSeatedCustomersQuietly(viewer, String(result.shared_place_id), "active");
    for (const person of validated) await shareAcrossLinesQuietly(person.customerId);
  });
  // The seats that came back are on My map again; its landing cards read again.
  invalidateMyMapSnapshotCache("phoenix-crm-restore-shared-place");

  return {
    sharedPlaceId: String(result.shared_place_id),
    name: String(result.name),
    placesRestored: numberOrNull(result.places_restored) ?? 0,
    validated,
    stillWaiting: people(result.still_waiting),
  };
}

/**
 * The follow-ups of a building's return when ANOTHER function brought it back: "Approve it after all" on
 * one seated customer, whose database function returns the building in the transaction that approves his
 * place (`restoreValidation`, 23 Dec 2026). The same three `restoreSharedPlace` runs above: the bell that
 * asked for a new photo goes for each customer back in use, every visit to a customer whose seat came back
 * is measured again, and each customer in use is validated on the other lines of his area.
 *
 * Who is back in use is read from the building's own seats, because that function's answer names only the
 * customer he pressed. A customer seated there who was in use all along is asked again too: withdrawing a
 * bell he does not have and sharing a validation already shared change nothing. Never throws: the
 * decision it follows is already committed.
 */
export async function followRestoredSharedPlaceQuietly(viewer: PhoenixCrmViewer, sharedPlaceId: string): Promise<void> {
  try {
    const seats = await placesOfBuilding(sharedPlaceId, "active");
    const seated = await selectByIds<Row>("phoenix_crm_customers", "id, status", "id", [...new Set(seats.map((seat) => text(seat.customer_id)))]);
    const inUse = seated.filter((customer) => customer.status === "active").map((customer) => String(customer.id));
    for (const customerId of inUse) await withdrawValidateAgainNoticeQuietly(customerId);
    await afterResponse("phoenix-crm: follow a restored venue's customers", async () => {
      await restampSeatedCustomersQuietly(viewer, sharedPlaceId, "active");
      for (const customerId of inUse) await shareAcrossLinesQuietly(customerId);
    });
  } catch (error) {
    logError("Phoenix CRM restored venue not followed", { error, labels: { event: "phoenix_crm_shared_place_restore_follow_failed" } });
  }
}
