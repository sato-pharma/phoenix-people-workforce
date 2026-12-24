import { formatPhoenixLongDate } from "@/lib/i18n/format";
import { logError } from "@/lib/observability/log";
import { selectByIds, textOrNull } from "@/lib/phoenix-crm/server/db";
import { isOnePhotoReading, otherTimetablePhotoNaming, type OtherTimetablePhoto, type StoredTimetableReading } from "@/lib/phoenix-crm/timetable-other-photos";

// ─────────────────────────────────────────────────────────────────────────────────────────────────
// The other photos of a building's timetable, for the customers waiting in it (owner, 24 Dec 2026:
// "Check all photos"). The rule is `timetable-other-photos.ts`; this file reads what is already stored:
// a first photo's reading sits on every place seated against it (`schedule_check`, retired places too),
// a page's reading sits on the page. No photo is read again and nothing is written.
//
// It is asked for the WAITING customers alone, so it reads a handful of buildings, never the company's.
// ─────────────────────────────────────────────────────────────────────────────────────────────────

type Row = Record<string, unknown>;

export type SeatedForOtherPhotos = { key: string; sharedPlaceId: string | null; customerName: string; photoPath: string | null };

const earlier = (left: string | null, right: string | null): string | null => (left === null ? right : right === null || left <= right ? left : right);

async function readingsOfBuildings(sharedPlaceIds: ReadonlyArray<string>): Promise<Map<string, StoredTimetableReading[]>> {
  const [places, pages] = await Promise.all([
    selectByIds<Row>("phoenix_crm_places", "id, shared_place_id, photo_path, captured_at, schedule_check", "shared_place_id", sharedPlaceIds, (query) =>
      query.not("schedule_check", "is", null),
    ),
    selectByIds<Row>(
      "phoenix_crm_timetable_pages",
      "photo_path, first_photo_path, shared_place_id, added_at, reading",
      "shared_place_id",
      sharedPlaceIds,
      (query) => query.not("reading", "is", null),
      "photo_path",
    ),
  ]);
  const out = new Map<string, StoredTimetableReading[]>();
  const add = (building: string, row: StoredTimetableReading) => out.set(building, [...(out.get(building) ?? []), row]);

  // Everybody seated on one board carries that board's capture; the first of them is when it was taken.
  const takenAt = new Map<string, string | null>();
  for (const place of places) {
    const path = textOrNull(place.photo_path);
    if (path) takenAt.set(path, earlier(takenAt.get(path) ?? null, textOrNull(place.captured_at)));
  }
  for (const place of places) {
    const path = textOrNull(place.photo_path);
    if (!path || !isOnePhotoReading(place.schedule_check)) continue;
    add(String(place.shared_place_id), { boardPath: path, path, reading: place.schedule_check, takenAt: takenAt.get(path) ?? null });
  }
  for (const page of pages) {
    add(String(page.shared_place_id), {
      boardPath: String(page.first_photo_path),
      path: String(page.photo_path),
      reading: page.reading,
      takenAt: textOrNull(page.added_at),
    });
  }
  return out;
}

/**
 * For each customer, the other photo of his building's timetable that names him; one nobody names is absent.
 *
 * 🔴 A FAILED READ CHANGES NOTHING: the answer is empty, and the advice says what it always said.
 */
export async function otherTimetablePhotosFor(customers: ReadonlyArray<SeatedForOtherPhotos>): Promise<Map<string, OtherTimetablePhoto>> {
  const out = new Map<string, OtherTimetablePhoto>();
  const seated = customers.filter((customer) => customer.sharedPlaceId !== null);
  if (seated.length === 0) return out;
  try {
    const readings = await readingsOfBuildings([...new Set(seated.map((customer) => String(customer.sharedPlaceId)))]);
    for (const customer of seated) {
      const found = otherTimetablePhotoNaming({ boardPath: customer.photoPath, name: customer.customerName }, readings.get(String(customer.sharedPlaceId)) ?? []);
      if (found) out.set(customer.key, { path: found.path, takenOn: found.takenAt ? formatPhoenixLongDate(found.takenAt) : null });
    }
  } catch (error) {
    logError("Phoenix CRM other timetable photos could not be read", { error, labels: { event: "phoenix_crm_other_timetable_photos_unread" } });
    out.clear();
  }
  return out;
}
