/**
 * Phoenix CRM — the report named "Suspicious": every visit, place or start of work blocked for a fake location, with all its
 * details.
 *
 * Owner, 26 Dec 2026: a report for HR, the district manager and the National Sales Manager, and the visit is on it with
 * every detail.
 *
 * 🔴 A MANAGER READS ONLY THE TRIES THAT WERE SENT TO THEM (`fake_told_hr_ids`), which is what the rep was told: the first
 * goes to HR alone, the second to the direct manager too, the third to the National Sales Manager too. HR reads them all.
 * It is asked of the database, never filtered out of a page. The SFE Manager is not one of the three he named.
 *
 * 🔴 AND A MANAGER'S COPY BEGINS ON 26 DEC 2026 (`MANAGERS_READ_FROM`; owner, that day: "don't show any historical for district
 * managers … starting from today any usage will appear to them, but before today only appear to me"). What stood before it
 * is on his page alone (suspicious-history.ts).
 *
 * 🔴 The picture of his screen is HR's alone (his word: "saved in the admin account"), and so is who he said was with him
 * (`HR_ONLY_DETAILS`). A manager's copy never reads either.
 *
 * Nothing here acts: no button, no decision, no write.
 */

import type { CaseMap } from "@/lib/crm-integrity/integrity-case-map";
import { cairoDateTime12h } from "@/lib/format/cairo-datetime";
import { notFoundError } from "@/lib/http/api-errors";
import { HR_ONLY_DETAILS, STARTED_WORKING } from "@/lib/phoenix-crm/fake-location-notice";
import { parseFakeLocationSigns } from "@/lib/phoenix-crm/fake-location-rules";
import { parseRefusedSubject, savedPlaceForTry, tryPointOf, type RefusedSubject, type TryPoint } from "@/lib/phoenix-crm/refused-readings-rules";
import { heldManagerSeats, personKey, territoryName } from "@/lib/phoenix-crm/scope";
import { type PhoenixCrmViewer } from "@/lib/phoenix-crm/server/access";
import { attemptInWords, FAKE_LOCATION_SIGN_TEXT, fakeAppName } from "@/lib/phoenix-crm/server/fake-location-words";
import { loadPeopleNames, nameOf } from "@/lib/phoenix-crm/server/people";
import { loadSavedPlaces, storedPhotoPath, tryMapOf } from "@/lib/phoenix-crm/server/refused-readings-board";
import { fetchAllRows } from "@/lib/supabase/paginated";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { loadScreensOfRefusals } from "@/lib/system-audit/user-screens";

type Row = Record<string, unknown>;

export type SuspiciousVisit = {
  id: string;
  subject: "Visit" | "Validation" | "Start of work";
  person: string;
  territory: string;
  /** "Third attempt", or null on a try that could not be counted. */
  attempt: string | null;
  attemptNumber: number | null;
  customer: string;
  /** Cairo time, in words. */
  at: string;
  /** The app's own name, or "Not known". */
  app: string;
  why: string;
  /** HR first, then the managers told. */
  told: string[];
  /** Every other detail the notice said, in its own order. */
  details: Array<{ label: string; value: string }>;
  photoPath: string | null;
  /** The pictures of his screen, HR's alone. Null on a manager's copy, so the page says nothing about them there. */
  screens: Array<{ id: string; at: string }> | null;
  tryPoint: TryPoint | null;
  savedPlace: { lat: number; lon: number; address: string | null } | null;
  map: CaseMap | null;
};

/** The first moment, in Cairo, whose attempts a manager may read. Whatever is older is the Super Admin's alone. */
export const MANAGERS_READ_FROM = "2026-12-26T00:00:00+02:00";

const SUBJECTS: Record<RefusedSubject, SuspiciousVisit["subject"]> = { visit: "Visit", place: "Validation", day_start: "Start of work" };

/** The parts of the notice the report already says in a column of its own. */
const SAID_ELSEWHERE = new Set(["Who", "Attempt", "App", "Customer", "Button pressed", "When", "Why it was refused", "Told"]);

/** HR (the Super Admin), and whoever holds a manager seat above a territory. One predicate for the page, the menu and the loader. */
export function canReadSuspiciousVisits(viewer: PhoenixCrmViewer): boolean {
  return viewer.isSuperAdmin || heldManagerSeats(viewer.org, viewer.hrId).length > 0;
}

function detailsOf(value: unknown, forHr: boolean): SuspiciousVisit["details"] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((entry): entry is { label: string; value: string } => typeof entry?.label === "string" && typeof entry?.value === "string")
    .filter((entry) => !SAID_ELSEWHERE.has(entry.label) && (forHr || !HR_ONLY_DETAILS.has(entry.label)))
    .map((entry) => ({ label: entry.label, value: entry.value }));
}

function saidIn(value: unknown, label: string): string | null {
  const found = Array.isArray(value) ? value.find((entry) => entry?.label === label) : null;
  return typeof found?.value === "string" ? found.value : null;
}

/** The report, newest first. Checked here as well as on the page: reading it IS the sensitive act. */
export async function loadSuspiciousVisits(viewer: PhoenixCrmViewer): Promise<SuspiciousVisit[]> {
  if (!canReadSuspiciousVisits(viewer)) throw notFoundError("Not found.");
  const supabase = getSupabaseAdmin();
  const me = personKey(viewer.hrId);
  const rows = await fetchAllRows<Row>(() => {
    const query = supabase
      .from("phoenix_crm_refused_readings")
      .select("id, subject_kind, rep_hr_id, seat_id, customer_id, refused_at, lat, lon, accuracy_meters, photo_path, fake_signs, fake_attempt, fake_told_hr_ids, fake_details")
      .eq("reason", "fake_location")
      .eq("is_test", false);
    return (viewer.isSuperAdmin ? query : query.contains("fake_told_hr_ids", [me ?? ""]).gte("refused_at", MANAGERS_READ_FROM)).order("refused_at", { ascending: false });
  }, "id");
  if (rows.length === 0) return [];

  const customerIds = [...new Set(rows.map((row) => row.customer_id).filter((id): id is string => typeof id === "string"))];
  const toldOf = (row: Row) => (Array.isArray(row.fake_told_hr_ids) ? row.fake_told_hr_ids.map(String) : []);
  const [names, places, screens] = await Promise.all([
    loadPeopleNames(rows.flatMap((row) => [String(row.rep_hr_id ?? ""), ...toldOf(row)])),
    loadSavedPlaces(customerIds),
    viewer.isSuperAdmin ? loadScreensOfRefusals(rows.map((row) => String(row.id))) : null,
  ]);

  return rows.map((row) => {
    const signs = parseFakeLocationSigns(row.fake_signs);
    const attempt = typeof row.fake_attempt === "number" ? row.fake_attempt : null;
    const seat = viewer.org.seats.get(String(row.seat_id ?? ""));
    const tryPoint = tryPointOf(row.lat, row.lon, row.accuracy_meters);
    const customerId = row.customer_id ? String(row.customer_id) : null;
    const place = savedPlaceForTry({ customerId, placeId: null, tryPoint }, places);
    const savedPlace = place ? { lat: place.lat, lon: place.lon, address: place.address } : null;
    return {
      id: String(row.id),
      subject: SUBJECTS[parseRefusedSubject(row.subject_kind)],
      person: nameOf(names, String(row.rep_hr_id ?? "")) || "Name not found",
      territory: seat ? territoryName(seat) : "",
      attempt: attempt === null ? null : attemptInWords(attempt),
      attemptNumber: attempt,
      // The name as it stood when it was blocked: a customer dropped since then is still the one he tried to log.
      customer: row.subject_kind === "day_start" ? STARTED_WORKING : saidIn(row.fake_details, "Customer") ?? (customerId ? "Name not read" : "A new customer"),
      at: cairoDateTime12h(String(row.refused_at)),
      app: fakeAppName(signs) ?? "Not known",
      why: signs.map((sign) => FAKE_LOCATION_SIGN_TEXT[sign]).join(" "),
      told: ["HR", ...toldOf(row).map((hrId) => nameOf(names, hrId)).filter((name) => name !== "")],
      details: detailsOf(row.fake_details, viewer.isSuperAdmin),
      photoPath: storedPhotoPath(row.photo_path),
      screens: screens ? (screens.get(String(row.id)) ?? []).map((screen) => ({ id: screen.id, at: cairoDateTime12h(screen.at) })) : null,
      tryPoint,
      savedPlace,
      map: tryMapOf(tryPoint, savedPlace),
    };
  });
}
