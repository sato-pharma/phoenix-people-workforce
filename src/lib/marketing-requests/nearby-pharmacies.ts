/**
 * Customer Validation: the pharmacies around the doctor he just picked, and which doctors are validated.
 *
 * Owner, 2026-12-15: "in customer validation from the drs droplist that appear show who is validated and
 * who is not ... also after i choose the validated dr the system recommends the pharmacies that are within
 * 2000 m".
 *
 * A doctor is VALIDATED when Phoenix CRM holds him `active`: a rep stood there with a location. That is
 * what the list says beside his name, and it is the place the 2,000 m are measured from. With several
 * clinics the nearest one counts.
 *
 * The pharmacies come from two lists, the first one winning when both hold one shop:
 *  1. `on_file`      already in Marketing, attached in one tap;
 *  2. `phoenix_crm`  on a pharmacy list of any line in his areas, filled in as a new venue. Its place is its
 *                    saved pin; with none, it is ESTIMATED from where it was called on (`estimatePharmacyPoint`).
 * Direct Orders is not a third: on 2026-12-15 all 116 of its located pharmacies with an Ibn Sina or POS
 * code already stood in Marketing at the same place, and reading it gave nobody a pharmacy more.
 *
 * 🔴 IT SUGGESTS AND NEVER DECIDES. Nothing is attached until he taps, nothing here says how far away is
 * too far (that is the 4 km link rule, `customer-pharmacy-distance.ts`, which 2,000 m never touches), and
 * a pharmacy not suggested is added exactly as before.
 *
 * Pure and client-safe: no database, no React. The server half is `nearby-pharmacies-service.ts`.
 */

import { foldCustomerName, removeCustomerStopWords } from "@/lib/customer-master/name-key";
import { distanceBetweenFixesMeters } from "@/lib/evidence/capture-trust";
import type { CrmCopiedPlace, CrmDoctorOption } from "@/lib/marketing-requests/crm-doctor-pick";
import { distributorCodeMatchKey } from "@/lib/marketing-requests/pharmacy-code-first";
import { pharmacyNameKey } from "@/lib/phoenix-crm/pharmacy-call-rules";

/** The owner's number, 2026-12-15. How far a suggestion reaches; never a limit on what he may link. */
export const NEARBY_PHARMACY_METRES = 2_000;

/** Two rows with one name this close together are one shop on two lists. */
const ONE_SHOP_METRES = 200;

/** The same, when one of the two stands on an estimate: 96 of 100 estimates fall this near the saved pin. */
const ONE_SHOP_ESTIMATED_METRES = 500;

/** Calls on one pharmacy this close together were made at one door. */
const ONE_DOOR_METRES = 300;

/** An estimated distance is told in hundreds of metres, so it never reads as a measured one. */
const ESTIMATE_STEP_METRES = 100;

/** How many show before "Show all": the nearest few, so the venue below stays in sight on a phone. */
export const NEARBY_PHARMACIES_SHOWN = 5;

export type NearbyPoint = { latitude: number; longitude: number };

export type NearbyPharmacySource = "on_file" | "phoenix_crm";

export type NearbyPharmacyCode = { code: string; distributorId: number };

export type NearbyPharmacy = {
  address: string | null;
  /**
   * True when no location is saved for it and the distance is an estimate. 🔴 It fills no location into the form
   * and never says where the estimate comes from: the box is on a rep's screen too (Golden Rule #1).
   */
  approximate: boolean;
  codes: NearbyPharmacyCode[];
  /** Its id in the list it comes from. Only an `on_file` id may be attached. */
  id: string;
  metres: number;
  name: string;
  /** Where it stands, copied into the form at the desk. Null for one on file, which carries its own. */
  place: CrmCopiedPlace | null;
  /** What it stands on, or what it still needs, in a few words. */
  standing: string;
  source: NearbyPharmacySource;
  /** Validated already: a location and a recognised code, or its own live photo. */
  validated: boolean;
};

export type NearbyPharmacyCandidate = Omit<NearbyPharmacy, "metres"> & { point: NearbyPoint };

export type NearbyPharmaciesPayload = {
  /** False when Phoenix CRM has not validated the doctor: there is no place to measure from. */
  doctorValidated: boolean;
  pharmacies: NearbyPharmacy[];
  /** True when the Phoenix CRM lists could not be read: what is shown may be short, and an empty box proves nothing. */
  phoenixCrmUnread: boolean;
};

/**
 * What the box says besides its list. A list that could not be read is said and can be asked again: "no
 * pharmacy within 2 km" is claimed only when every list answered.
 */
export function nearbyPharmaciesNotice(
  answer: Pick<NearbyPharmaciesPayload, "doctorValidated" | "phoenixCrmUnread">,
  shown: number,
): { mayRetry: boolean; text: string } | null {
  if (answer.phoenixCrmUnread) {
    return {
      mayRetry: true,
      text: shown > 0
        ? "Phoenix CRM could not be read, so some pharmacies may be missing here."
        : "Phoenix CRM could not be read, so the pharmacies near this doctor are not known. You can still add one below.",
    };
  }
  if (shown > 0) return null;
  return {
    mayRetry: false,
    text: answer.doctorValidated
      ? "No pharmacy on file within 2 km of this doctor. Add one below."
      : "This doctor is not validated in Phoenix CRM yet, so there is no location to look around. Add the pharmacy below.",
  };
}

export type NearbyBox = { maxLatitude: number; maxLongitude: number; minLatitude: number; minLongitude: number };

const METRES_PER_DEGREE = 111_320;

/** The square around a point that holds every pharmacy in reach, so a read asks for a few rows, not a table. */
export function nearbyBoxOf(point: NearbyPoint, metres: number = NEARBY_PHARMACY_METRES): NearbyBox {
  // A little wider than the circle: the distance decides, the square only fetches.
  const latitude = (metres * 1.05) / METRES_PER_DEGREE;
  const longitude = latitude / Math.max(Math.cos((point.latitude * Math.PI) / 180), 0.01);
  return {
    maxLatitude: point.latitude + latitude,
    maxLongitude: point.longitude + longitude,
    minLatitude: point.latitude - latitude,
    minLongitude: point.longitude - longitude,
  };
}

/** Doctors this near one another are read in one square; one far from the rest gets his own. */
const SQUARE_DEGREES = 0.2;

/** The squares that hold everything in reach of these points: few reads for a whole area, and no point left out. */
export function nearbyBoxesOf(points: readonly NearbyPoint[]): NearbyBox[] {
  const squares = new Map<string, NearbyBox>();
  for (const point of points) {
    const key = `${Math.floor(point.latitude / SQUARE_DEGREES)}:${Math.floor(point.longitude / SQUARE_DEGREES)}`;
    const box = nearbyBoxOf(point);
    const held = squares.get(key);
    squares.set(key, held ? {
      maxLatitude: Math.max(held.maxLatitude, box.maxLatitude),
      maxLongitude: Math.max(held.maxLongitude, box.maxLongitude),
      minLatitude: Math.min(held.minLatitude, box.minLatitude),
      minLongitude: Math.min(held.minLongitude, box.minLongitude),
    } : box);
  }
  return [...squares.values()];
}

export type PharmacyCall = NearbyPoint & { atDoctor: boolean };

/**
 * Where a pharmacy with no saved location stands, from the calls made on it: the point most of them agree on
 * within 300 m. A call on the pharmacy itself outranks one where it was only named at a doctor's, which stands
 * at the doctor's door. Calls that do not agree say nothing: null, never a guess between two places.
 * Measured 2026-12-15 against the 361 pharmacies that have both: half within 12 m of the saved pin, 96% within 500 m.
 */
export function estimatePharmacyPoint(calls: readonly PharmacyCall[]): NearbyPoint | null {
  for (const atDoctor of [false, true]) {
    const group = calls.filter((call) => call.atDoctor === atDoctor);
    let best: NearbyPoint | null = null;
    let agreed = 0;
    for (const call of group) {
      const near = group.filter((other) => (distanceBetweenFixesMeters(call, other) ?? Infinity) <= ONE_DOOR_METRES).length;
      if (near > agreed) [best, agreed] = [call, near];
    }
    if (best && agreed * 2 > group.length) return { latitude: best.latitude, longitude: best.longitude };
  }
  return null;
}

const SOURCE_ORDER: Readonly<Record<NearbyPharmacySource, number>> = { on_file: 0, phoenix_crm: 1 };

/**
 * The pharmacies within reach of any of the doctor's places: validated ones first, the nearest first in
 * each half. One shop on two lists shows once, as the list that can do most with it. Two copies ON FILE
 * show once only when they hold one code AND stand together; one code on two places far apart is a
 * question for a person, so both are shown.
 */
export function rankNearbyPharmacies(
  doctorPlaces: readonly NearbyPoint[],
  candidates: readonly NearbyPharmacyCandidate[],
): NearbyPharmacy[] {
  const inReach = candidates
    .flatMap((candidate) => {
      const distances = doctorPlaces
        .map((place) => distanceBetweenFixesMeters(place, candidate.point))
        .filter((metres): metres is number => metres !== null);
      const metres = distances.length > 0 ? Math.min(...distances) : null;
      return metres !== null && metres <= NEARBY_PHARMACY_METRES ? [{ candidate, metres }] : [];
    })
    .sort((left, right) =>
      SOURCE_ORDER[left.candidate.source] - SOURCE_ORDER[right.candidate.source]
      || Number(right.candidate.validated) - Number(left.candidate.validated)
      || Number(left.candidate.approximate) - Number(right.candidate.approximate)
      || Number(right.candidate.codes.length > 0) - Number(left.candidate.codes.length > 0)
      || left.metres - right.metres);

  const kept: typeof inReach = [];
  for (const entry of inReach) {
    if (kept.some((other) => isOneShop(other.candidate, entry.candidate))) continue;
    kept.push(entry);
  }
  return kept
    .sort((left, right) =>
      Number(right.candidate.validated) - Number(left.candidate.validated)
      || left.metres - right.metres
      || left.candidate.name.localeCompare(right.candidate.name))
    .map(({ candidate: { point: _point, ...pharmacy }, metres }) => ({
      ...pharmacy,
      metres: pharmacy.approximate
        ? Math.max(Math.ceil(metres / ESTIMATE_STEP_METRES), 1) * ESTIMATE_STEP_METRES
        : Math.round(metres),
    }));
}

/**
 * How many pharmacies the box will list for each doctor, beside his name in the list (owner, 2026-12-15: "the
 * doctor, and beside him for example the number 2"). Counted by the box's own rule, so the two never disagree.
 */
export function countNearbyPharmacies(
  doctorPlaces: ReadonlyMap<string, readonly NearbyPoint[]>,
  candidates: readonly NearbyPharmacyCandidate[],
): Record<string, number> {
  return Object.fromEntries([...doctorPlaces].map(([id, places]) => [id, rankNearbyPharmacies(places, candidates).length]));
}

/** The count in words, or null while it is not known: an unread count never shows as 0. */
export function nearbyPharmacyCountMark(count: number | undefined): string | null {
  if (count === undefined) return null;
  return count === 1 ? "1 pharmacy" : `${count} pharmacies`;
}

function isOneShop(left: NearbyPharmacyCandidate, right: NearbyPharmacyCandidate): boolean {
  const apart = distanceBetweenFixesMeters(left.point, right.point);
  const together = apart !== null
    && apart <= (left.approximate || right.approximate ? ONE_SHOP_ESTIMATED_METRES : ONE_SHOP_METRES);
  const bothOnFile = left.source === "on_file" && right.source === "on_file";
  const codes = new Set(left.codes.map((line) => distributorCodeMatchKey(line.distributorId, line.code)));
  if (right.codes.some((line) => codes.has(distributorCodeMatchKey(line.distributorId, line.code)))) return together || !bothOnFile;
  return together && !bothOnFile && readsAsOneName(left.name, right.name);
}

/**
 * Two lists rarely spell one shop the same way: "علياء شاكر" and "صيدليات د/علياء شاكر" stand at one door.
 * The shorter name's words must all be in the longer one, and there must be two of them: a single word is
 * a family name half a street shares, so that one must match whole.
 */
function readsAsOneName(left: string, right: string): boolean {
  const key = pharmacyNameKey(left);
  if (key !== "" && key === pharmacyNameKey(right)) return true;
  const [shorter, longer] = [left, right]
    .map((name) => new Set(removeCustomerStopWords(foldCustomerName(name)).split(" ").filter(Boolean)))
    .sort((one, other) => one.size - other.size);
  return shorter.size >= 2 && [...shorter].every((word) => longer.has(word));
}

/** The form's venue line, as far as a suggestion needs to read it. */
export type NearbyVenueLine = {
  capture: { latitude: number | null; photoDataUrl: string | null };
  existingPharmacyId: string;
  key: string;
  license?: unknown;
  name: string;
  source: "new" | "existing";
  vendorCodes: ReadonlyArray<{ distributorCode: string; distributorId: string }>;
};

/** A venue line he has put nothing in yet: the one a suggestion fills, instead of adding another. */
export function emptyVenueLine<T extends NearbyVenueLine>(lines: readonly T[]): T | null {
  return lines.find((line) =>
    (line.source === "existing"
      ? !line.existingPharmacyId
      : !line.name.trim() && line.vendorCodes.every((code) => !code.distributorCode.trim()))
    && line.capture.latitude === null
    && !line.capture.photoDataUrl
    && !line.license) ?? null;
}

/** Is this pharmacy on the form already: attached by its id, typed by its code, or named by hand. */
export function nearbyPharmacyIsOnForm(
  pharmacy: Pick<NearbyPharmacy, "codes" | "id" | "name" | "source">,
  lines: readonly NearbyVenueLine[],
  /** The Marketing record its Add attaches, when it has one: a code already on file attaches that record. */
  onFileId: string = pharmacy.source === "on_file" ? pharmacy.id : "",
): boolean {
  const codes = new Set(pharmacy.codes.map((line) => distributorCodeMatchKey(line.distributorId, line.code)));
  return lines.some((line) => {
    if (line.source === "existing") return onFileId !== "" && line.existingPharmacyId === onFileId;
    if (line.vendorCodes.some((code) => code.distributorCode.trim()
      && codes.has(distributorCodeMatchKey(code.distributorId, code.distributorCode)))) return true;
    return codes.size === 0 && Boolean(line.name.trim()) && line.name.trim() === pharmacy.name.trim();
  });
}

/** What the doctor list says beside every name. */
export function crmDoctorValidatedMark(doctor: Pick<CrmDoctorOption, "validated">): "Validated" | "Not validated" {
  return doctor.validated ? "Validated" : "Not validated";
}

/** The doctor list in its two halves, each still by name: the validated ones, then the others. */
export function splitCrmDoctorsByValidation<T extends Pick<CrmDoctorOption, "validated">>(
  doctors: readonly T[],
): { notValidated: T[]; validated: T[] } {
  return {
    notValidated: doctors.filter((doctor) => !doctor.validated),
    validated: doctors.filter((doctor) => doctor.validated),
  };
}
