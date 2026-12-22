/**
 * Phoenix CRM — timetable boards a rep sent from the Phoenix Camera, and the doctors on them.
 *
 * Owner, 22 Dec 2026, on three photos of one hospital's boards sent with no location: "validate those for
 * Hagar Abdelmejid CNS line and remove them then from camera reviews". Camera reviews cannot approve such a
 * photo, rightly: with no location it is nobody's place. But the hospital was already an approved building,
 * and a building's timetable takes more photos. So the board goes on the building's timetable, the doctor is
 * seated there by `seatWaitingCustomersInVenue`, and the owner's own word confirms the ones the reader could
 * not (every AI account was out of credit that day).
 *
 * 🔴 SUPER ADMIN ONLY, both of them, through `canDecideSharedPlaces`, as the seating itself. The photo's
 * building is his to name: nothing here infers it.
 */

import { conflictError, forbiddenError, notFoundError, validationError } from "@/lib/http/api-errors";
import { isUuid } from "@/lib/phoenix-crm/plan-rules";
import { territoryForRead, type PhoenixCrmViewer } from "@/lib/phoenix-crm/server/access";
import { loadItemBytes } from "@/lib/phoenix-crm/server/camera-items";
import { throwIfError } from "@/lib/phoenix-crm/server/db";
import { uploadPhotoBytesForSlot } from "@/lib/phoenix-crm/server/photos";
import { canDecideSharedPlaces } from "@/lib/phoenix-crm/server/shared-places";
import { approveValidatedPlace } from "@/lib/phoenix-crm/server/validation-reviews";
import { appendVenueTimetablePhotos, type AddedVenueTimetablePages } from "@/lib/phoenix-crm/server/venue-timetable";
import { getSupabaseAdmin } from "@/lib/supabase/server";

type Row = Record<string, unknown>;

/** A timetable holds five photos in all, and the first is already on file. */
const CAMERA_BOARDS_MAX = 4;

function uuidList(value: unknown, problem: string): string[] {
  const ids = Array.isArray(value) ? value : [];
  if (ids.length === 0 || !ids.every((id) => isUuid(id))) throw validationError(problem);
  return [...new Set(ids.map((id) => String(id).toLowerCase()))];
}

async function approvedBuilding(sharedPlaceId: unknown): Promise<{ id: string; name: string; seatId: string; isTest: boolean }> {
  if (!isUuid(sharedPlaceId)) throw validationError("Choose the building the timetable belongs to.");
  const { data, error } = await getSupabaseAdmin()
    .from("phoenix_crm_shared_places")
    .select("id, name, seat_id, is_test, status")
    .eq("id", String(sharedPlaceId).toLowerCase())
    .maybeSingle();
  throwIfError(error);
  const row = data as Row | null;
  if (!row) throw notFoundError("This building is no longer there.");
  if (row.status !== "active") throw conflictError("This building is not approved.");
  return { id: String(row.id), name: String(row.name ?? ""), seatId: String(row.seat_id), isTest: row.is_test === true };
}

/** The boards in these waiting camera items become the next photos of the building's own timetable. */
export async function addCameraBoardsToVenue(viewer: PhoenixCrmViewer, raw: unknown): Promise<AddedVenueTimetablePages> {
  if (!canDecideSharedPlaces(viewer)) throw forbiddenError("Only the Super Admin adds a camera photo to a building's timetable.");
  const body = (raw && typeof raw === "object" ? raw : {}) as Row;
  const itemIds = uuidList(body.itemIds, "Choose the camera photos of the timetable.");
  if (itemIds.length > CAMERA_BOARDS_MAX) throw validationError("A timetable holds five photos in all.");
  const building = await approvedBuilding(body.sharedPlaceId);
  const { seat, isTest } = territoryForRead(viewer, building.seatId, building.isTest);
  if (isTest !== building.isTest) throw conflictError("This building belongs to a test account.");

  const { data, error } = await getSupabaseAdmin()
    .from("phoenix_crm_camera_items")
    .select("id, seat_id, is_test, outcome, photo_path")
    .in("id", itemIds);
  throwIfError(error);
  const items = new Map(((data ?? []) as Row[]).map((row) => [String(row.id), row]));
  // Every photo is checked and read before the first slot is issued, so a refusal leaves nothing behind.
  const photos: Uint8Array[] = [];
  for (const id of itemIds) {
    const item = items.get(id);
    if (!item) throw notFoundError("One of the camera photos is no longer there.");
    if (String(item.seat_id) !== building.seatId || (item.is_test === true) !== building.isTest) {
      throw conflictError("One of the camera photos is from another territory than the building's.");
    }
    if (item.outcome !== "waiting") throw conflictError("One of the camera photos is already decided.");
    photos.push(await loadItemBytes(String(item.photo_path)));
  }
  const paths: string[] = [];
  for (const bytes of photos) {
    const uploaded = await uploadPhotoBytesForSlot(
      { hrId: viewer.hrId, seat, isTest, purpose: "place", cairoToday: viewer.cairoToday },
      Buffer.from(bytes),
    );
    paths.push(uploaded.path);
  }
  return appendVenueTimetablePhotos({ viewer, seatId: building.seatId, isTest, sharedPlaceId: building.id, paths });
}

export type ConfirmedSeat = { customerId: string; placeId: string; approved: boolean };

/**
 * Customers seated in this building whom its board did not validate, confirmed by the Super Admin's own word
 * through `approveValidatedPlace` — Place checks' "Approve" on their seat, one review each, never a second
 * decision path. Every seat is found before the first is approved.
 */
export async function confirmSeatedCustomers(viewer: PhoenixCrmViewer, raw: unknown): Promise<ConfirmedSeat[]> {
  if (!canDecideSharedPlaces(viewer)) throw forbiddenError("Only the Super Admin confirms these customers.");
  const body = (raw && typeof raw === "object" ? raw : {}) as Row;
  const customerIds = uuidList(body.customerIds, "Choose the seated customers to confirm.");
  const building = await approvedBuilding(body.sharedPlaceId);
  const { data, error } = await getSupabaseAdmin()
    .from("phoenix_crm_places")
    .select("id, customer_id")
    .eq("shared_place_id", building.id)
    .eq("status", "active")
    .in("customer_id", customerIds);
  throwIfError(error);
  const placeOf = new Map(((data ?? []) as Row[]).map((row) => [String(row.customer_id), String(row.id)]));
  if (customerIds.some((id) => !placeOf.has(id))) throw conflictError("One of these customers is not seated in this building.");
  const confirmed: ConfirmedSeat[] = [];
  for (const customerId of customerIds) {
    const placeId = placeOf.get(customerId)!;
    const { approved } = await approveValidatedPlace(viewer, { placeId });
    confirmed.push({ customerId, placeId, approved });
  }
  return confirmed;
}
