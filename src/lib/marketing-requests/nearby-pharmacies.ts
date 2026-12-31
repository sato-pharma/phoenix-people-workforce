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
 * The pharmacies come from three lists, and one shop on several shows once:
 *  1. `on_file`             already in Marketing, attached in one tap;
 *  2. `phoenix_crm`         on a pharmacy list of any line in his areas, filled in as a new venue. Its place is its
 *                           saved pin; with none, it is ESTIMATED from where it was called on (`estimatePharmacyPoint`);
 *  3. `customer_potential`  what Customer potential holds for this doctor (owner, 24 Dec 2026: "the system should do
 *                           all the pharmacies that the system recommended in the customer potential and the dm choose
 *                           what he wants to link", then "not only what the reps linked but show all phs within
 *                           1500 m of the dr"): the ones already linked to him, always shown and first, then every
 *                           one within 1,500 m of him, the distributors' own shops included.
 * And he may look for any other by its name or its code (same message): `pharmacy-search-service.ts`, through the ones
 * on file, the reps' lists and the distributors' sheets.
 *
 * 🔴 ONE WITH ITS LOCATION AND ITS CODE ON FILE IS VALIDATED AS IT STANDS (same message: "if the location of the ph is
 * here and the code then its validated no need to validate it again"). That word is said only where the save would
 * say it: `settleStanding` is given the save's own answer, never the look of a row. And a pharmacy whose code a
 * Marketing record holds IS that record, wherever the shop was found: Add attaches the record, so the row tells the
 * record's own standing (`onFileRecords`).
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
import { pharmacyRecordDistributor } from "@/lib/marketing-requests/pharmacy-on-record";
import { pharmacyNameKey } from "@/lib/phoenix-crm/pharmacy-call-rules";
import { foldArabic } from "@/lib/text/arabic-fold";
import { VENUE_LINK_MAX_METRES } from "@/lib/venues/customer-pharmacy-distance";

/** The owner's number, 2026-12-15. How far a suggestion reaches; never a limit on what he may link. */
export const NEARBY_PHARMACY_METRES = 2_000;

/** Two rows with one name this close together are one shop on two lists. */
const ONE_SHOP_METRES = 200;

/** The same, when one of the two stands on an estimate: 96 of 100 estimates fall this near the saved pin. */
const ONE_SHOP_ESTIMATED_METRES = 500;

/** Calls on one pharmacy this close together were made at one door. */
const ONE_DOOR_METRES = 300;

export type NearbyPoint = { latitude: number; longitude: number };

/** `distributor_sheet`: found by the search alone, on a distributor's own list of customers. */
export type NearbyPharmacySource = "on_file" | "phoenix_crm" | "customer_potential" | "distributor_sheet";

export type NearbyPharmacyCode = { code: string; distributorId: number };

export type NearbyPharmacy = {
  address: string | null;
  codes: NearbyPharmacyCode[];
  /** Its id in the list it comes from. Only an `on_file` id may be attached. */
  id: string;
  /** Already linked to this doctor in Customer potential: shown first. */
  isLinked?: boolean;
  /**
   * Null when no location is saved for it: it is within reach by an estimate, and 🔴 the estimate is never told,
   * because the box is on a rep's screen and a distance to a shop nobody located says his visits are (Golden Rule #1).
   */
  metres: number | null;
  name: string;
  /** Where it stands, copied into the form at the desk. Null for one on file, which carries its own. */
  place: CrmCopiedPlace | null;
  /** What it stands on, or what it still needs, in a few words. */
  standing: string;
  source: NearbyPharmacySource;
  /** Past the 4 km rule (`customer-pharmacy-distance.ts`): the save would hold the link, so it is not offered to add. */
  isTooFar?: boolean;
  /** Validated already: a location and a recognised code, or its own live photo. */
  validated: boolean;
};

/** `approximate`: no location is saved for it and `point` is an estimate. Neither one leaves the server. */
export type NearbyPharmacyCandidate = Omit<NearbyPharmacy, "metres"> & { approximate: boolean; point: NearbyPoint };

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
      ? "No pharmacy on file within 2 km of this doctor. Search for one by name or code, or add it below."
      : "This doctor is not validated in Phoenix CRM yet, so there is no location to look around. Search for the pharmacy by name or code, or add it below.",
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
    if (group.length === 0) continue;
    let best: NearbyPoint | null = null;
    let agreed = 0;
    for (const call of group) {
      const near = group.filter((other) => (distanceBetweenFixesMeters(call, other) ?? Infinity) <= ONE_DOOR_METRES).length;
      if (near > agreed) [best, agreed] = [call, near];
    }
    return best && agreed * 2 > group.length ? { latitude: best.latitude, longitude: best.longitude } : null;
  }
  return null;
}

/** The one on file can do most: it is attached as it stands. The others are filled in alike, so what they carry decides. */
const SOURCE_ORDER: Readonly<Record<NearbyPharmacySource, number>> = { on_file: 0, phoenix_crm: 1, customer_potential: 1, distributor_sheet: 1 };

/**
 * The order they are read in: linked to the doctor already, then validated, then the nearest; one too far to add last.
 * Two alike keep the order they came in: a search answers with the area's own shops first.
 */
export function orderNearbyPharmacies(pharmacies: readonly NearbyPharmacy[]): NearbyPharmacy[] {
  return [...pharmacies].sort((left, right) =>
    Number(left.isTooFar === true) - Number(right.isTooFar === true)
    || Number(right.isLinked === true) - Number(left.isLinked === true)
    || Number(right.validated) - Number(left.validated)
    || (left.metres === right.metres ? 0 : (left.metres ?? Infinity) - (right.metres ?? Infinity)));
}

/**
 * The pharmacies within reach of any of the doctor's places: the ones linked to him in Customer potential first,
 * wherever they stand, then validated ones, the nearest first. One shop on two lists shows once, as the list that can
 * do most with it, and it stays linked whichever row shows it. Two copies ON FILE show once only when they hold one
 * code AND stand together; one code on two places far apart is a question for a person, so both are shown.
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
      return metres !== null && (candidate.isLinked || metres <= NEARBY_PHARMACY_METRES) ? [{ candidate, metres }] : [];
    })
    .sort((left, right) =>
      SOURCE_ORDER[left.candidate.source] - SOURCE_ORDER[right.candidate.source]
      || Number(right.candidate.validated) - Number(left.candidate.validated)
      || Number(left.candidate.approximate) - Number(right.candidate.approximate)
      || Number(right.candidate.codes.length > 0) - Number(left.candidate.codes.length > 0)
      || left.metres - right.metres);

  const kept: typeof inReach = [];
  for (const entry of inReach) {
    const at = kept.findIndex((other) => isOneShop(other.candidate, entry.candidate));
    if (at < 0) kept.push(entry);
    else if (entry.candidate.isLinked) kept[at] = { ...kept[at], candidate: { ...kept[at].candidate, isLinked: true } };
  }
  return orderNearbyPharmacies(kept
    .sort((left, right) => left.candidate.name.localeCompare(right.candidate.name))
    .map(({ candidate: { approximate, point: _point, ...pharmacy }, metres }) => ({
      ...pharmacy,
      metres: approximate ? null : Math.round(metres),
    })));
}

/** What the save would find: whether Phoenix knows one of its codes, and where it stands (its own place, or the one Phoenix holds). */
export type StandingFacts = {
  /** On file with its own live photo: somebody stood in front of it, so the save does not ask the 4 km of it. */
  hasOwnPhoto?: boolean;
  /** A code of it is registered in another governorate than its location: the save holds that link for a person. */
  isElsewhere?: boolean;
  isRecognised: boolean;
  location: NearbyPoint | null;
};

/**
 * A pharmacy in the words of the save. One not on file is "Validated" only when its code is one Phoenix knows AND its
 * location is on file, which is exactly what validates it without a photo (`pharmacy-on-record.ts`); one on file
 * brings its own record's word. Its distance is that location's. 🔴 And neither is called validated where the save
 * would hold the link all the same: past the 4 km rule, or with a code registered in another governorate.
 */
export function settleStanding(pharmacy: NearbyPharmacy, facts: StandingFacts, doctorPlaces: readonly NearbyPoint[]): NearbyPharmacy {
  if (pharmacy.source === "on_file") {
    if (!facts.location) return pharmacy;
    // A record that waits for its location alone gets it from Phoenix at the save, and is validated by it.
    const isCompletedBySave = !pharmacy.validated && facts.isRecognised;
    return settlePlaced(isCompletedBySave ? { ...pharmacy, standing: "Validated", validated: true } : pharmacy, facts.location, facts, doctorPlaces);
  }
  if (pharmacy.codes.length === 0) {
    // A distance is told only from a location on file, so one with neither place nor distance has none.
    const isPlaced = pharmacy.place !== null || pharmacy.metres !== null;
    return { ...pharmacy, standing: isPlaced ? "Needs its distributor code" : "Needs its location and code", validated: false };
  }
  // Only an Ibn Sina or POS code stands in for the photo (owner, 2026-12-15); a shop of another book is photographed.
  if (!pharmacy.codes.some((line) => pharmacyRecordDistributor(line.distributorId) !== null)) {
    return { ...pharmacy, standing: "Needs its live photo", validated: false };
  }
  if (!facts.isRecognised) return { ...pharmacy, standing: "Pharmacy code not recognised", validated: false };
  if (!facts.location) return { ...pharmacy, standing: "Needs its location", validated: false };
  return settlePlaced({ ...pharmacy, standing: "Validated", validated: true }, facts.location, facts, doctorPlaces);
}

function settlePlaced(pharmacy: NearbyPharmacy, location: NearbyPoint, facts: StandingFacts, doctorPlaces: readonly NearbyPoint[]): NearbyPharmacy {
  const distances = doctorPlaces
    .map((place) => distanceBetweenFixesMeters(place, location))
    .filter((metres): metres is number => metres !== null);
  const metres = distances.length > 0 ? Math.round(Math.min(...distances)) : null;
  if (metres !== null && metres > VENUE_LINK_MAX_METRES && !facts.hasOwnPhoto) {
    return { ...pharmacy, isTooFar: true, metres, standing: "More than 4 km from this doctor", validated: false };
  }
  return pharmacy.validated && facts.isElsewhere
    ? { ...pharmacy, metres, standing: "Code registered in another governorate", validated: false }
    : { ...pharmacy, metres };
}

/**
 * Each pharmacy as the Marketing record it already is: the one record that holds its code, wherever the shop was found.
 * Add attaches that record, so its own place and standing are told, not the ones another list has for the shop. A code
 * two records hold names neither (`findVenueOnFileByCode`), and one record is one row.
 */
export function onFileRecords(onFile: readonly NearbyPharmacy[]): (pharmacies: readonly NearbyPharmacy[]) => NearbyPharmacy[] {
  const holders = new Map<string, Map<string, NearbyPharmacy>>();
  for (const record of onFile) {
    for (const line of record.codes) {
      const key = distributorCodeMatchKey(line.distributorId, line.code);
      holders.set(key, (holders.get(key) ?? new Map<string, NearbyPharmacy>()).set(record.id, record));
    }
  }
  const recordOf = (pharmacy: NearbyPharmacy): NearbyPharmacy | undefined =>
    pharmacy.source === "on_file"
      ? undefined
      : pharmacy.codes
        .map((line) => holders.get(distributorCodeMatchKey(line.distributorId, line.code)))
        .flatMap((held) => (held?.size === 1 ? [...held.values()] : []))[0];
  return (pharmacies) => {
    const rows = new Map<string, NearbyPharmacy>();
    for (const pharmacy of pharmacies) {
      const row = recordOf(pharmacy) ?? pharmacy;
      const key = `${row.source}:${row.id}`;
      const isLinked = pharmacy.isLinked || rows.get(key)?.isLinked;
      rows.set(key, { ...(rows.get(key) ?? row), ...(isLinked ? { isLinked: true } : {}) });
    }
    return [...rows.values()];
  };
}

/**
 * How many pharmacies the box will list for each doctor, beside his name in the list (owner, 2026-12-15: "the
 * doctor, and beside him for example the number 2"). Counted by the box's own rule, so the two never disagree.
 */
export function countNearbyPharmacies(
  doctorPlaces: ReadonlyMap<string, readonly NearbyPoint[]>,
  candidates: readonly NearbyPharmacyCandidate[],
  /** What Customer potential holds for each doctor himself. */
  own: ReadonlyMap<string, readonly NearbyPharmacyCandidate[]> = new Map(),
  /** `onFileRecords`: two shops of the list that are one record in Marketing are one row, and count once. */
  asRecords: (pharmacies: readonly NearbyPharmacy[]) => readonly NearbyPharmacy[] = (pharmacies) => pharmacies,
): Record<string, number> {
  return Object.fromEntries([...doctorPlaces].map(([id, places]) =>
    [id, asRecords(rankNearbyPharmacies(places, [...candidates, ...(own.get(id) ?? [])])).length]));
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
  // Customer potential already joined its own rows, by a closer rule: two of them are two shops.
  const bothFromPotential = left.source === "customer_potential" && right.source === "customer_potential";
  return together && !bothOnFile && !bothFromPotential && readsAsOneName(left.name, right.name);
}

/**
 * Two lists rarely spell one shop the same way: "لمياء شاكر" and "صيدليات د/لمياء شاكر" stand at one door.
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

/** The fewest letters or digits a search is asked for: one letter names half the country. */
export const PHARMACY_SEARCH_MIN = 2;

/** Words that say what a shop is, never which one: left out of a typed name, as the sheet search leaves them out. */
const SHOP_WORDS: ReadonlySet<string> = new Set(["صيدليه", "الصيدليه", "صيدليات", "ص", "د", "دكتور", "دكتوره", "pharmacy", "dr"]);

function searchWords(text: string): string[] {
  return foldArabic(text)
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter((word) => word && !SHOP_WORDS.has(word))
    .map((word) => (word.length >= 4 && word.startsWith("ال") ? word.slice(2) : word));
}

/**
 * Whether a typed name or code finds this pharmacy: every typed word somewhere in its name, in any order, or the code
 * inside one of its codes, leading zeros left out. The same reading as the sheet search (`phx_search_area_pharmacies`).
 */
export function pharmacyAnswersSearch(pharmacy: { codes: readonly string[]; name: string }, query: string): boolean {
  const typed = query.trim().toLowerCase();
  if (typed.length < PHARMACY_SEARCH_MIN) return false;
  const code = typed.replace(/^0+(?=.)/, "");
  if (/^[0-9a-z-]{3,30}$/.test(code) && /[0-9]/.test(code) && pharmacy.codes.some((held) => held.toLowerCase().includes(code))) return true;
  const words = searchWords(query);
  const name = foldArabic(pharmacy.name);
  return words.length > 0 && words.every((word) => name.includes(word));
}

/** Rows that hold one code are one shop: the first keeps its row and takes the codes of the others. */
export function oneRowACode<T extends Pick<NearbyPharmacy, "codes">>(rows: readonly T[]): T[] {
  const keyOf = (line: NearbyPharmacyCode) => distributorCodeMatchKey(line.distributorId, line.code);
  const kept: T[] = [];
  for (const row of rows) {
    const keys = new Set(row.codes.map(keyOf));
    const at = kept.findIndex((other) => other.codes.some((line) => keys.has(keyOf(line))));
    if (at < 0) {
      kept.push(row);
      continue;
    }
    const held = new Set(kept[at].codes.map(keyOf));
    kept[at] = { ...kept[at], codes: [...kept[at].codes, ...row.codes.filter((line) => !held.has(keyOf(line)))] };
  }
  return kept;
}

export type PharmacySearchPayload = {
  /** More shops answer than are shown: he writes more of the name. */
  hasMore: boolean;
  pharmacies: NearbyPharmacy[];
};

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
