/**
 * Phoenix CRM — the waiting customers their own building's timetable names: the list, the hours and the Super
 * Admin's answer (owner, 27 Dec 2026, "Build it"). The rule is `../timetable-suggestions.ts`.
 *
 *   - `loadTimetableSuggestions` — everyone the rule finds, from readings already stored. No photo is read.
 *   - `readSuggestionHours` — the days and hours beside one name, read off its photo once and kept.
 *   - `answerTimetableSuggestion` — "Validate" gives him those hours, seats him in the building and approves the
 *     seat, through the three doors that already do each of them; "Not him" keeps the pair off the list.
 *
 * 🔴 THE SUPER ADMIN'S ALONE — the list, the hours and the answer. A test account never reaches it.
 * 🔴 NOTHING IS VALIDATED BY THE LIST ITSELF — only his press validates, one customer at a time.
 * 🔴 EVERY GUARD IS ASKED AGAIN WHEN HE PRESSES, on a fresh read of that territory: the customer may have been
 *    seated by his rep, or the timetable replaced, since the page was drawn.
 */

import { conflictError, forbiddenError, notFoundError, validationError } from "@/lib/http/api-errors";
import { formatPhoenixLongDate } from "@/lib/i18n/format";
import { logError } from "@/lib/observability/log";
import { customerKindText } from "@/lib/phoenix-crm/speciality-list";
import { VISIT_FAR_FROM_PLACE_DEFAULT_METERS } from "@/lib/phoenix-crm/entry-rules";
import { distanceMeters } from "@/lib/phoenix-crm/geo";
import { isUuid } from "@/lib/phoenix-crm/plan-rules";
import { territoryName } from "@/lib/phoenix-crm/scope";
import { territoryForRead, type PhoenixCrmViewer } from "@/lib/phoenix-crm/server/access";
import { confirmSeatedCustomers } from "@/lib/phoenix-crm/server/camera-boards";
import { callPhoenixCrm, numberOrNull, selectByIds, textOrNull, throwIfError } from "@/lib/phoenix-crm/server/db";
import { readEveryPage } from "@/lib/phoenix-crm/server/paged-read";
import { loadPeopleNames, nameOf } from "@/lib/phoenix-crm/server/people";
import { downloadVenueTimetablePhoto } from "@/lib/phoenix-crm/server/photos";
import { seatWaitingCustomersInVenue } from "@/lib/phoenix-crm/server/place-move";
import { canDecideSharedPlaces } from "@/lib/phoenix-crm/server/shared-places";
import { readTimetableHours } from "@/lib/phoenix-crm/server/timetable-hours";
import { isOnePhotoReading } from "@/lib/phoenix-crm/timetable-other-photos";
import {
  HOURS_NOT_READ,
  likeliestFirst,
  planTimetableSuggestions,
  storedSuggestionHours,
  suggestionKey,
  type SuggestionHours,
  type SuggestionReading,
  type TimetableSuggestion,
  type TimetableSuggestionBoard,
  type TimetableSuggestionRow,
  type TimetableSuggestionSaved,
} from "@/lib/phoenix-crm/timetable-suggestions";
import { parseTimings } from "@/lib/phoenix-crm/timings";
import { getSupabaseAdmin } from "@/lib/supabase/server";

type Row = Record<string, unknown>;

const TABLE = "phoenix_crm_timetable_suggestions";
const GONE = "This customer is no longer waiting on this timetable. Reload the list.";

function assertDecider(viewer: PhoenixCrmViewer): void {
  if (!canDecideSharedPlaces(viewer)) throw forbiddenError("Only the Super Admin decides this list.");
}

async function everyRow(what: string, uniqueBy: (row: Row) => string, query: () => unknown): Promise<Row[]> {
  // A list that judges is read whole or not at all.
  const read = await readEveryPage<Row>(query as Parameters<typeof readEveryPage<Row>>[0], { maxRows: 50_000, uniqueBy, what, whenFull: "refuse" });
  throwIfError(read.error);
  return read.rows;
}

type Found = {
  suggestions: TimetableSuggestion[];
  customers: Map<string, Row>;
  buildings: Map<string, Row>;
  /** When each photo was taken, by its path. */
  takenAt: Map<string, string | null>;
  /** The photos added after the first, by building. */
  addedPhotos: Map<string, string[]>;
  kept: Map<string, Row>;
  dismissed: number;
};

const namesOf = (row: Row): { names: string[]; problem: string | null } => ({
  names: Array.isArray(row.names) ? row.names.filter((name): name is string => typeof name === "string" && name.trim().length > 0) : [],
  problem: textOrNull(row.problem),
});

/** Everyone the rule finds, in the whole company or on one territory. */
async function findSuggestions(seatId: string | null): Promise<Found> {
  const db = getSupabaseAdmin();
  const [buildings, waiting, kept] = await Promise.all([
    everyRow("The buildings with a timetable", (row) => String(row.id), () => {
      const query = db
        .from("phoenix_crm_shared_places")
        .select("id, seat_id, name, lat, lon, address, brick_name, area_name, region_name, schedule_photo_path, schedule_photo_captured_at")
        .eq("status", "active")
        .eq("is_test", false)
        .not("schedule_photo_path", "is", null);
      return (seatId ? query.eq("seat_id", seatId) : query).order("id", { ascending: true });
    }),
    everyRow("The customers waiting to be validated", (row) => String(row.id), () => {
      const query = db
        .from("phoenix_crm_customers")
        .select("id, seat_id, name, speciality, customer_type, grade, full_name_held")
        .eq("status", "pending")
        .eq("list_type", "PM")
        .eq("is_test", false);
      return (seatId ? query.eq("seat_id", seatId) : query).order("id", { ascending: true });
    }),
    everyRow("The answers about timetable names", (row) => suggestionKey(String(row.customer_id), String(row.shared_place_id)), () =>
      db
        .from(TABLE)
        .select("customer_id, shared_place_id, hours, hours_photo_path, dismissed_at")
        .order("customer_id", { ascending: true })
        .order("shared_place_id", { ascending: true }),
    ),
  ]);
  const buildingIds = buildings.map((row) => String(row.id));
  const boardOf = new Map(buildings.map((row) => [String(row.id), String(row.schedule_photo_path)]));
  const [places, pages] = await Promise.all([
    selectByIds<Row>("phoenix_crm_places", "id, customer_id, shared_place_id, status, photo_path, names:schedule_check->personNames, problem:schedule_check->>problem, pages:schedule_check->pages", "shared_place_id", buildingIds, (query) => query.eq("is_test", false)),
    selectByIds<Row>("phoenix_crm_timetable_pages", "photo_path, first_photo_path, shared_place_id, added_at, names:reading->personNames, problem:reading->>problem", "shared_place_id", buildingIds, undefined, "photo_path"),
  ]);

  const takenAt = new Map<string, string | null>(buildings.map((row) => [String(row.schedule_photo_path), textOrNull(row.schedule_photo_captured_at)]));
  const readings: SuggestionReading[] = [];
  const addedPhotos = new Map<string, string[]>();
  /** Buildings with an added photo that has no reading of its own. */
  const unreadPage = new Set<string>();
  // 🔴 THE CURRENT TIMETABLE ONLY: an older board may have changed. The pages come first, because a place's own
  // record merges every page's names and cannot say which photo carries one.
  for (const page of pages) {
    const building = String(page.shared_place_id);
    if (textOrNull(page.first_photo_path) !== boardOf.get(building)) continue;
    takenAt.set(String(page.photo_path), textOrNull(page.added_at));
    addedPhotos.set(building, [...(addedPhotos.get(building) ?? []), String(page.photo_path)]);
    if (!Array.isArray(page.names)) unreadPage.add(building);
    readings.push({ path: String(page.photo_path), sharedPlaceId: building, ...namesOf(page) });
  }
  for (const place of places) {
    const building = String(place.shared_place_id);
    if (textOrNull(place.photo_path) !== boardOf.get(building)) continue;
    // A name merged from several photos is the first photo's only when every other photo has answered for itself.
    const merged = unreadPage.has(building) && !isOnePhotoReading({ pages: place.pages });
    readings.push({ merged, path: String(place.photo_path), sharedPlaceId: building, ...namesOf(place) });
  }
  const seatedNow = places.filter((place) => place.status === "active");
  const seatedNames = new Map(
    (await selectByIds<Row>("phoenix_crm_customers", "id, name", "id", [...new Set(seatedNow.map((place) => String(place.customer_id)))])).map((row) => [String(row.id), String(row.name ?? "")]),
  );
  const seated = new Map<string, string[]>();
  for (const place of seatedNow) {
    const name = seatedNames.get(String(place.customer_id));
    const building = String(place.shared_place_id);
    if (name) seated.set(building, [...(seated.get(building) ?? []), name]);
  }

  const keptByKey = new Map(kept.map((row) => [suggestionKey(String(row.customer_id), String(row.shared_place_id)), row]));
  const dismissed = new Set([...keptByKey].filter(([, row]) => row.dismissed_at !== null).map(([key]) => key));
  const planned = planTimetableSuggestions({
    buildings: buildings.map((row) => ({ boardPath: String(row.schedule_photo_path), id: String(row.id), seatId: String(row.seat_id) })),
    dismissed,
    readings,
    seated,
    // A held full name waits on its own tab, and the approval would be refused.
    waiting: waiting.filter((row) => textOrNull(row.full_name_held) === null).map((row) => ({ id: String(row.id), name: String(row.name ?? ""), seatId: String(row.seat_id) })),
  });

  // He waits with no place of his own, and nobody has asked to take him off the list.
  const ids = [...new Set(planned.map((row) => row.customerId))];
  const [own, drops] = await Promise.all([
    selectByIds<Row>("phoenix_crm_places", "id, customer_id", "customer_id", ids, (query) => query.eq("status", "active")),
    selectByIds<Row>("phoenix_crm_list_requests", "id, customer_id", "customer_id", ids, (query) => query.eq("kind", "drop").eq("status", "pending")),
  ]);
  // 🔴 A CUSTOMER REJECTED IN THIS BUILDING STAYS REJECTED: only a photo taken since may name him again.
  const plannedKeys = new Set(planned.map((row) => row.key));
  const tried = new Map(
    places.map((place) => [String(place.id), suggestionKey(String(place.customer_id), String(place.shared_place_id))] as const).filter(([, key]) => plannedKeys.has(key)),
  );
  const rejectedAt = new Map<string, string>();
  for (const review of await selectByIds<Row>("phoenix_crm_validation_reviews", "id, place_id, decided_at", "place_id", [...tried.keys()], (query) => query.eq("status", "rejected"))) {
    const key = tried.get(String(review.place_id));
    const at = textOrNull(review.decided_at);
    if (key && at && Date.parse(at) > Date.parse(rejectedAt.get(key) ?? "1970-01-01")) rejectedAt.set(key, at);
  }
  const alreadyRejected = (row: TimetableSuggestion): boolean => {
    const at = rejectedAt.get(row.key);
    const taken = takenAt.get(row.photoPath);
    return at !== undefined && !(taken && Date.parse(taken) > Date.parse(at));
  };
  const elsewhere = new Set([...own, ...drops].map((row) => String(row.customer_id)));
  return {
    addedPhotos,
    buildings: new Map(buildings.map((row) => [String(row.id), row])),
    customers: new Map(waiting.map((row) => [String(row.id), row])),
    dismissed: dismissed.size,
    kept: keptByKey,
    suggestions: planned.filter((row) => !elsewhere.has(row.customerId) && !alreadyRejected(row)),
    takenAt,
  };
}

function hoursKept(found: Found, row: TimetableSuggestion): SuggestionHours | null {
  const kept = found.kept.get(row.key);
  return kept && kept.hours_photo_path === row.photoPath ? storedSuggestionHours(kept.hours) : null;
}

export async function loadTimetableSuggestions(viewer: PhoenixCrmViewer): Promise<TimetableSuggestionBoard> {
  assertDecider(viewer);
  const found = await findSuggestions(null);
  const customerIds = [...new Set(found.suggestions.map((row) => row.customerId))];
  const seatOf = (row: TimetableSuggestion) => viewer.org.seats.get(String(found.customers.get(row.customerId)?.seat_id));
  const [visits, people] = await Promise.all([
    selectByIds<Row>("phoenix_crm_visits", "id, customer_id, lat, lon", "customer_id", customerIds, (query) => query.eq("is_test", false).is("archived_at", null)),
    loadPeopleNames(found.suggestions.map((row) => seatOf(row)?.occupantHrId)),
  ]);
  const rows = found.suggestions.map((row): TimetableSuggestionRow => {
    const customer = found.customers.get(row.customerId) as Row;
    const building = found.buildings.get(row.sharedPlaceId) as Row;
    const seat = seatOf(row);
    const own = visits.filter((visit) => String(visit.customer_id) === row.customerId);
    const point = { lat: numberOrNull(building.lat), lon: numberOrNull(building.lon) };
    const here = own.filter((visit) => {
      const lat = numberOrNull(visit.lat);
      const lon = numberOrNull(visit.lon);
      return (
        lat !== null && lon !== null && point.lat !== null && point.lon !== null && distanceMeters({ lat, lon }, { lat: point.lat, lon: point.lon }) <= VISIT_FAR_FROM_PLACE_DEFAULT_METERS
      );
    });
    const taken = found.takenAt.get(row.photoPath) ?? null;
    return {
      address: textOrNull(building.address),
      areaName: seat?.areaName ?? textOrNull(building.area_name),
      brickName: textOrNull(building.brick_name),
      buildingName: String(building.name ?? "A building"),
      customerId: row.customerId,
      grade: textOrNull(customer.grade),
      hours: hoursKept(found, row),
      key: row.key,
      line: seat?.lineName ?? null,
      name: String(customer.name ?? ""),
      nameOnBoard: row.nameOnBoard,
      otherPhotos: row.photoUnsure ? (found.addedPhotos.get(row.sharedPlaceId) ?? []) : [],
      photoPath: row.photoPath,
      photoTakenText: taken ? formatPhoenixLongDate(taken) : null,
      region: seat?.regionName ?? textOrNull(building.region_name),
      repName: seat?.occupantHrId ? nameOf(people, seat.occupantHrId, "A rep") : "Vacant territory",
      sharedPlaceId: row.sharedPlaceId,
      sharedWith: row.sharedWith,
      speciality: customerKindText(textOrNull(customer.customer_type), textOrNull(customer.speciality)),
      territory: seat ? territoryName(seat) : "Territory no longer in the organogram",
      visits: own.length,
      visitsHere: here.length,
      whole: row.whole,
    };
  });
  return { dismissed: found.dismissed, rows: rows.sort(likeliestFirst) };
}

/** The number on the tab. Null is "could not be counted", never a zero, and never fails the read it rides with. */
export async function countTimetableSuggestions(viewer: PhoenixCrmViewer): Promise<number | null> {
  if (!canDecideSharedPlaces(viewer)) return null;
  try {
    return (await findSuggestions(null)).suggestions.length;
  } catch (error) {
    logError("Phoenix CRM timetable suggestions could not be counted", { error, labels: { event: "phoenix_crm_timetable_suggestions_uncounted" } });
    return null;
  }
}

/** The pair he pressed, found again on a fresh read of the customer's own territory. */
async function suggestionPressed(raw: unknown): Promise<{ found: Found; row: TimetableSuggestion; seatId: string; body: Row }> {
  const body = (raw && typeof raw === "object" ? raw : {}) as Row;
  if (!isUuid(body.customerId) || !isUuid(body.sharedPlaceId)) throw validationError("Reload the list and choose the customer again.");
  const key = suggestionKey(String(body.customerId).toLowerCase(), String(body.sharedPlaceId).toLowerCase());
  const { data, error } = await getSupabaseAdmin().from("phoenix_crm_customers").select("id, seat_id").eq("id", key.split("|")[0]).eq("is_test", false).maybeSingle();
  throwIfError(error);
  if (!data) throw notFoundError(GONE);
  const seatId = String((data as Row).seat_id);
  const found = await findSuggestions(seatId);
  const row = found.suggestions.find((each) => each.key === key);
  if (!row) throw conflictError(GONE);
  return { body, found, row, seatId };
}

async function keep(row: { customerId: string; sharedPlaceId: string }, values: Row): Promise<void> {
  const { error } = await getSupabaseAdmin()
    .from(TABLE)
    .upsert({ customer_id: row.customerId, shared_place_id: row.sharedPlaceId, ...values, updated_at: new Date().toISOString() }, { onConflict: "customer_id,shared_place_id" });
  throwIfError(error);
}

/** One name's days and hours, off its photo. Kept, so the same photo is never paid for twice. */
export async function readSuggestionHours(viewer: PhoenixCrmViewer, raw: unknown): Promise<SuggestionHours> {
  assertDecider(viewer);
  const { found, row, seatId } = await suggestionPressed(raw);
  const already = hoursKept(found, row);
  if (already) return already;
  const bytes = await downloadVenueTimetablePhoto({ isTest: false, path: row.photoPath, seatId }).catch(() => null);
  const hours = bytes ? await readTimetableHours(bytes, row.nameOnBoard) : null;
  // No answer is not an answer: nothing is kept, so the next opening asks again.
  if (!hours) return { daysWithoutHour: [], note: HOURS_NOT_READ, timings: [] };
  await keep(row, { hours, hours_photo_path: row.photoPath, hours_read_at: new Date().toISOString() });
  return hours;
}

export async function answerTimetableSuggestion(viewer: PhoenixCrmViewer, raw: unknown): Promise<TimetableSuggestionSaved> {
  assertDecider(viewer);
  const asked = (raw && typeof raw === "object" ? raw : {}) as Row;
  if (asked.answer === "undo") {
    if (!isUuid(asked.customerId) || !isUuid(asked.sharedPlaceId)) throw validationError("Reload the list and choose the customer again.");
    await keep({ customerId: String(asked.customerId).toLowerCase(), sharedPlaceId: String(asked.sharedPlaceId).toLowerCase() }, { dismissed_at: null, dismissed_by_hr_id: null });
    return { answer: "undo", validated: false };
  }
  if (asked.answer !== "validate" && asked.answer !== "not_him") throw validationError("Choose Validate or Not this customer.");
  // Read before anything is looked up, so a slip in the hours is answered at once.
  const hours = asked.answer === "validate" ? parseTimings(asked.timings) : null;
  if (hours && !hours.ok) throw validationError(hours.error);

  const { found, row, seatId } = await suggestionPressed(raw);
  if (asked.answer === "not_him") {
    await keep(row, { dismissed_at: new Date().toISOString(), dismissed_by_hr_id: viewer.hrId });
    return { answer: "not_him", validated: false };
  }

  const { seat, isTest } = territoryForRead(viewer, seatId, false);
  const customer = found.customers.get(row.customerId) as Row;
  const buildingName = String(found.buildings.get(row.sharedPlaceId)?.name ?? "the building");
  // The hours, by his id: the list sheet's own door, which writes them only while he waits with no place.
  const loaded = await callPhoenixCrm<Row>("phoenix_crm_load_list_customers", {
    p: {
      actor_hr_id: viewer.hrId,
      customers: [],
      hours: [{ customer_id: row.customerId, list_type: "PM", name: customer.name, row: 1, timings: hours!.ok ? hours!.timings : [] }],
      is_test: isTest,
      line_code: seat.lineCode,
      seat_id: seat.seatId,
      source: "timetable",
    },
  });
  // Hours he already holds are passed over in silence; a refusal is named, and nothing else has been written.
  if (Array.isArray(loaded.hours_skipped) && loaded.hours_skipped.length > 0) throw conflictError(GONE);

  const seated = await seatWaitingCustomersInVenue(viewer, {
    customerIds: [row.customerId],
    reason: `Named on the timetable of ${buildingName}. The Super Admin validated from Place checks.`,
    seatId: seat.seatId,
    sharedPlaceId: row.sharedPlaceId,
    test: isTest,
  });
  if (seated.validated === 0) {
    try {
      await confirmSeatedCustomers(viewer, { customerIds: [row.customerId], sharedPlaceId: row.sharedPlaceId });
    } catch (error) {
      logError("Phoenix CRM timetable suggestion seated and not approved", { error, labels: { event: "phoenix_crm_timetable_suggestion_unconfirmed" } });
      throw conflictError(`Seated in ${buildingName} with these hours, but the approval did not save. Approve the customer under Polyclinics and hospitals.`);
    }
  }
  return { answer: "validate", validated: true };
}
