/**
 * Phoenix CRM — a PM customer's potential per product and the pharmacies linked to him (owner, 13 Dec 2026).
 *
 * His words: "when i open the dr all the data related to this dr for this rep appears … every dr in the list
 * optional to be connected to up to 4 pharmacies … the pharmacies must be by maximum 1500 m away from dr … i
 * want every rep to a field in the dr details called customer potential and the products of this rep is
 * listed and every product have an empty box … once the pharmacies or dr potential is added they are never
 * editable or removable except by system admin only".
 *
 * What he settled when asked:
 *   - only PM customers, and only once validated (a validated customer holds the clinics a pharmacy is
 *     measured from);
 *   - every product family of the rep's line, a whole number of prescriptions a month each;
 *   - each box locks the moment it is saved — an empty box can still be filled later;
 *   - recommended pharmacies are the VALIDATED ones with a known location, nearest first (owner, 15 Dec 2026:
 *     "do not show all pharmacies, show only validated recommendations"); before that day it was every located one;
 *   - and since 17 Dec 2026 the Ibn Sina and Pharma Overseas pharmacies placed from their own sheet address
 *     (`distributor-shop-location.ts`), where nobody has recorded the shop itself;
 *   - a pharmacy added by hand needs its name, its location, and a Pharma Overseas code, an Ibn Sina code or
 *     the direct-order mark — and is refused past 1,500 m too;
 *   - a direct-order pharmacy already holds a Sato code (`SATO_CODE_SHAPE`): the system finds it, or the rep's
 *     manager writes it; Phoenix never makes a new one here;
 *   - a direct-order pharmacy the rep adds by hand needs only its name and its captured location — never a
 *     Pharma Overseas or an Ibn Sina code from him. It is NOT linked until its Sato code is on it: then the
 *     system reads that pharmacy's distributor codes from the direct-order desk and puts them on the link
 *     (owner, 13 Dec 2026: "once the manager get the pharmacy SATU code, then the system identify this
 *     pharmacy distributor code and put it, and then the pharmacy is linked. Without those steps, the
 *     pharmacy is not linked");
 *   - one pharmacy may be linked to several customers of the same rep;
 *   - a confirm step before every save, because the rep cannot change it afterwards;
 *   - read only for the District Manager, SFE, the Training Manager, the Marketing Manager and every
 *     Product Manager and Group Product Manager (their own line only); the System Administrator alone
 *     changes or removes.
 *
 * Pure — no read — so every rule here is tested without a database. Phoenix CRM never says "doctor" on a
 * screen: every sentence below says "customer".
 */

import { distanceMeters, isUsableFix } from "@/lib/phoenix-crm/geo";
import { customerNameKey } from "@/lib/phoenix-crm/name-fold";
import { PHARMACY_CODE_LINK_FAMILY } from "@/lib/phoenix-crm/pharmacy-details-rules";

/**
 * At most five pharmacies on one customer; the table's trigger (`phoenix_crm_pharmacy_links_cap`) holds the same number.
 * Four until 24 Dec 2026, when the owner chose "Allow a fifth": 19 customers held four, every one farther than 500 m,
 * while a pharmacy stood within 500 m of the clinic.
 */
export const PHARMACY_LINKS_MAX = 5;

/**
 * At least two pharmacies on a PM customer before the rep may fill its potential (owner, 13 Dec 2026, from the
 * manager's briefing: "minimum 2, maximum 4"). Only a LINKED pharmacy counts (`isPharmacyLinked`): a direct-order
 * one still waiting for its Sato code "is not linked" (owner, 13 Dec 2026) and is in no count, this one included.
 */
export const PHARMACY_LINKS_MIN = 2;

/**
 * The customers the owner named as needing ONE linked pharmacy, not two: no second pharmacy with a code and a known
 * location stands within 1,500 m of the clinic. Dr بهاء محمد الشيخ (B-137, CNS October-Zayed), who holds Bloom,
 * Mall of Arabia — owner, 22 Dec 2026: "make exception for him for this dr to be 1 ph only". 🔴 One customer at a
 * time, only on his word about that customer; never a rep, a seat, an area or a line.
 */
export const ONE_PHARMACY_CUSTOMERS: ReadonlySet<string> = new Set([
  "e4f751f9-442e-467d-a581-754669a48efe", // Dr بهاء محمد الشيخ — B-137, CNS October-Zayed
]);

/** The fewest linked pharmacies this customer needs before its potential can be filled. */
export function pharmacyLinksMinFor(customerId: string | null | undefined): number {
  return customerId && ONE_PHARMACY_CUSTOMERS.has(customerId) ? 1 : PHARMACY_LINKS_MIN;
}

/** The farthest a linked pharmacy may stand from one of the customer's active clinics. */
export const PHARMACY_LINK_RADIUS_METERS = 1500;

/** The largest number a potential box takes. */
export const POTENTIAL_RX_MAX = 9999;

/** How many recommended pharmacies are offered at once. */
export const RECOMMENDED_PHARMACIES_MAX = 30;

/** Two readings of one pharmacy from two sources are the same shop inside this distance, when the names agree. */
const SAME_SHOP_METERS = 80;

/** A shop placed from its sheet address is one a person already recorded inside this distance, when the names agree. */
const SHEET_POINT_DOUBT_METERS = 300;

// ── Screen words ────────────────────────────────────────────────────────────────────────────────

export const POTENTIAL_TITLE = "Customer potential";
export const POTENTIAL_HINT =
  "Prescriptions a month for each product of your line. Fill what you know; an empty box can be filled later. A saved box cannot be changed.";
export const PHARMACIES_TITLE = "Pharmacies near this customer";
export const PHARMACIES_HINT = `At least ${PHARMACY_LINKS_MIN} and up to ${PHARMACY_LINKS_MAX} pharmacies, each within ${PHARMACY_LINK_RADIUS_METERS.toLocaleString("en-US")} m of one of this customer's clinics. A linked pharmacy cannot be removed.`;
export const CANNOT_CHANGE_LATER = "Once saved, you cannot change or remove it. Only the System Administrator can.";
export const SATO_CODE_WAITING = "Not linked yet: waiting for its Sato code from your manager";
export const SATO_CODE_WAITING_MANAGER = "Not linked yet: write its Sato code";
/** Under the direct-order mark on Add by hand: what he gives, and what happens next. */
export const DIRECT_ORDER_MANUAL_HINT =
  "A direct-order pharmacy needs only its name and its location. It is linked once your manager writes its Sato code; its distributor codes are then filled in for you.";
export const NO_CLINIC_FOR_PHARMACIES = "This customer has no active clinic with a location yet, so no pharmacy can be linked.";
export const POTENTIAL_LOCKED = `Link at least ${PHARMACY_LINKS_MIN} pharmacies to this customer below first. The potential opens once ${PHARMACY_LINKS_MIN} are linked.`;
export const PHARMACIES_FULL = `This customer already has ${PHARMACY_LINKS_MAX} pharmacies.`;
export const MANUAL_PHARMACY_NEEDS =
  "Write the pharmacy's name and capture its location. Then give its Pharma Overseas code or its Ibn Sina code, or mark it as a direct-order pharmacy.";
export const ONLY_PM_VALIDATED = "Potential and pharmacies are kept for validated PM customers only.";

export function pharmacyTooFarText(distance: number): string {
  return `This pharmacy is ${distance.toLocaleString("en-US")} m from the nearest clinic of this customer. A linked pharmacy must be within ${PHARMACY_LINK_RADIUS_METERS.toLocaleString("en-US")} m.`;
}

export function potentialAlreadySavedText(family: string): string {
  return `${family} was already saved for this customer and cannot be changed.`;
}

// ── The potential ──────────────────────────────────────────────────────────────────────────────

export type PotentialEntry = { family: string; rxPerMonth: number };

/**
 * The boxes a screen sent, read against the families of the rep's line. A box left empty is skipped; a
 * family not on the line, a number that is not a whole number from 0 to 9,999, and the same family twice
 * are refused. Nothing to save is refused too, so a press never "saves" nothing.
 */
export function parsePotentialEntries(
  raw: unknown,
  lineFamilies: ReadonlyArray<string>,
): { ok: true; value: PotentialEntry[] } | { ok: false; error: string } {
  if (!Array.isArray(raw)) return { ok: false, error: "Fill at least one product's prescriptions." };
  const allowed = new Map(lineFamilies.map((family) => [family.trim().toLowerCase(), family]));
  const seen = new Set<string>();
  const value: PotentialEntry[] = [];
  for (const item of raw) {
    const body = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
    const family = allowed.get(String(body.family ?? "").trim().toLowerCase());
    if (!family) return { ok: false, error: "One of the products is not on your line. Reload the page." };
    const typed = body.rxPerMonth;
    if (typed === null || typed === undefined || (typeof typed === "string" && typed.trim() === "")) continue;
    const text = typeof typed === "number" ? String(typed) : String(typed).trim();
    if (!/^\d{1,4}$/.test(text)) return { ok: false, error: `${family}: write a whole number of prescriptions from 0 to ${POTENTIAL_RX_MAX.toLocaleString("en-US")}.` };
    const rxPerMonth = Number(text);
    if (rxPerMonth > POTENTIAL_RX_MAX) return { ok: false, error: `${family}: write a whole number of prescriptions from 0 to ${POTENTIAL_RX_MAX.toLocaleString("en-US")}.` };
    if (seen.has(family)) return { ok: false, error: `${family} is written twice.` };
    seen.add(family);
    value.push({ family, rxPerMonth });
  }
  if (value.length === 0) return { ok: false, error: "Fill at least one product's prescriptions." };
  return { ok: true, value };
}

/** The rep may fill only an empty box: a family already saved is refused, by name. */
export function firstAlreadySaved(entries: ReadonlyArray<PotentialEntry>, saved: ReadonlySet<string>): string | null {
  return entries.find((entry) => saved.has(entry.family))?.family ?? null;
}

// ── The Sato code ──────────────────────────────────────────────────────────────────────────────

/**
 * The shape of a Sato code: a direct-order pharmacy's own code on the direct-order desk. Three kinds are live:
 *   - DOP-000123 — registered on the desk itself;
 *   - PHX-MP-021AD25EE2 — validated in marketing and crossed over by itself (`buildMarketingVenuePhoenixCode`:
 *     up to ten letters or digits, then -2, -3 … when that code is already taken);
 *   - PHX-MT-133F06A467 — moved over from marketing by hand.
 * 🔴 The check on `phoenix_crm_customer_pharmacy_links.sato_code` holds this same text. While it knew only the
 * first kind, linking any of the other two was refused ("Could not link the pharmacies", 15 Dec 2026). A new kind
 * of code goes here and in a migration together.
 */
export const SATO_CODE_SHAPE = /^(DOP-[0-9]{6}|PHX-M[PT]-[A-Z0-9]{1,10}(-[2-9])?)$/;

/** How a Sato code looks, for the manager who types one. */
export const SATO_CODE_EXAMPLES = "DOP-000123 or PHX-MP-021AD25EE2";

/**
 * A direct-order pharmacy's Sato code as the manager typed it: "DOP-000123", "dop 123", "123" all read as
 * "DOP-000123", and "phx mp 021ad25ee2" as "PHX-MP-021AD25EE2". Anything else is not a code. Phoenix never makes
 * a code here — the code must already exist.
 */
export function normalizeSatoCode(raw: unknown): string | null {
  const text = String(raw ?? "")
    .trim()
    .toUpperCase()
    .replace(/[٠-٩]/g, (digit) => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)));
  const marketing = /^PHX[\s\-_]*(M[PT])[\s\-_]*([A-Z0-9]+)(?:[\s\-_]+([0-9]))?$/.exec(text);
  if (marketing) {
    const code = `PHX-${marketing[1]}-${marketing[2]}${marketing[3] ? `-${marketing[3]}` : ""}`;
    return SATO_CODE_SHAPE.test(code) ? code : null;
  }
  const match = /^(?:DOP)?[\s\-_]*0*(\d{1,6})$/.exec(text);
  if (!match) return null;
  const digits = match[1];
  if (Number(digits) === 0) return null;
  return `DOP-${digits.padStart(6, "0")}`;
}

// ── Linked, or waiting for its Sato code ───────────────────────────────────────────────────────

/**
 * Whether a pharmacy on a customer IS linked. A direct-order pharmacy is linked only once its Sato code is on
 * it; until then it holds its place on the customer (one of the four) and waits, and no board, sum or count
 * of linked pharmacies reads it. Every other pharmacy is linked the moment it is saved.
 */
export function isPharmacyLinked(link: { directOrder: boolean; satoCode: string | null | undefined }): boolean {
  return !link.directOrder || Boolean(link.satoCode && link.satoCode.trim());
}

/** A direct-order pharmacy's distributor code as the direct-order desk holds it. */
export type DirectOrderDistributorCode = { distributorCode: string; customerCode: string };

function deskCode(codes: ReadonlyArray<DirectOrderDistributorCode>, family: ReadonlyArray<string>): string | null {
  for (const distributor of family) {
    const found = codes.find((entry) => entry.distributorCode.trim().toUpperCase() === distributor);
    const code = found ? found.customerCode.replace(/\s+/g, "") : "";
    if (code.length >= 3 && code.length <= 30) return code;
  }
  return null;
}

/**
 * The Pharma Overseas and Ibn Sina codes a direct-order pharmacy holds on the desk, as the link stores them.
 * Pharma Overseas is PS, else its tender book PS-T; Ibn Sina is IS, else IS-S, else IS-L (the family order
 * `PHARMACY_CODE_LINK_FAMILY` already holds, so the two can never disagree). A distributor that
 * is neither is not a column of the link and is left on the desk. A code the link's own check would refuse
 * (under 3 or over 30 characters) is left out rather than failing the whole save.
 */
export function linkCodesFromDesk(codes: ReadonlyArray<DirectOrderDistributorCode>): { pharma_overseas_code: string | null; ibn_sina_code: string | null } {
  return {
    pharma_overseas_code: deskCode(codes, PHARMACY_CODE_LINK_FAMILY.pharma_overseas),
    ibn_sina_code: deskCode(codes, PHARMACY_CODE_LINK_FAMILY.ibn_sina),
  };
}

// ── Distance from the customer's clinics ───────────────────────────────────────────────────────

export type GeoPointLike = { lat: number; lon: number };

/** Metres from a point to the nearest of the customer's clinics, or null when no clinic has a usable location. */
export function nearestClinicMeters(point: GeoPointLike, clinics: ReadonlyArray<GeoPointLike>): number | null {
  let best: number | null = null;
  for (const clinic of clinics) {
    if (!isUsableFix(clinic.lat, clinic.lon)) continue;
    const meters = distanceMeters(point, clinic);
    if (best === null || meters < best) best = meters;
  }
  return best;
}

/** The box a nearby search reads, wide enough for the radius around every clinic. */
export function searchBox(clinics: ReadonlyArray<GeoPointLike>, radiusMeters = PHARMACY_LINK_RADIUS_METERS): { minLat: number; maxLat: number; minLon: number; maxLon: number } | null {
  const usable = clinics.filter((clinic) => isUsableFix(clinic.lat, clinic.lon));
  if (usable.length === 0) return null;
  const latPad = radiusMeters / 111_320;
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLon = Infinity;
  let maxLon = -Infinity;
  for (const clinic of usable) {
    const lonPad = radiusMeters / (111_320 * Math.max(0.2, Math.cos((clinic.lat * Math.PI) / 180)));
    minLat = Math.min(minLat, clinic.lat - latPad);
    maxLat = Math.max(maxLat, clinic.lat + latPad);
    minLon = Math.min(minLon, clinic.lon - lonPad);
    maxLon = Math.max(maxLon, clinic.lon + lonPad);
  }
  return { minLat, maxLat, minLon, maxLon };
}

// ── Recommended pharmacies ─────────────────────────────────────────────────────────────────────

export type PharmacySourceKind = "crm_pharmacy" | "marketing_pharmacy" | "direct_order" | "linked" | "distributor_address";

/**
 * A sheet shop's codes as its link keeps them: Ibn Sina's and Pharma Overseas', and for the CNS line alone every other
 * distributor's, one "<book>:<code>[/<code>]" per book (owner, 18 Dec 2026: "any distributor. CNS only.").
 */
export type SheetShopCodes = { pharmaOverseas: string | null; ibnSina: string | null; others?: readonly string[] };

/** One pharmacy with a known location, from any of the three places Phoenix keeps them. */
export type PharmacySighting = {
  kind: PharmacySourceKind;
  id: string;
  name: string;
  lat: number;
  lon: number;
  /** The direct-order pharmacy it is, when it is one (by its own record or a saved venue link). */
  directOrderPharmacyId: string | null;
  satoCode: string | null;
  /**
   * A pharmacy already linked to ANOTHER customer: the key it is held under there, so linking it here makes
   * it the same pharmacy. That is what lets the customers of one polyclinic share one pharmacy, and the
   * pharmacy carry the sum of their potentials.
   */
  linkKey?: string;
  /**
   * Validated by its own source: the direct-order desk verified it, Marketing validated it, or it stands on a
   * list or a link with its location AND a Pharma Overseas, Ibn Sina or Sato code (owner, 15 Dec 2026: "if a
   * pharmacy have a location and have a distributor code in pharma overseas or Ibn Sina, then this pharmacy
   * is validated").
   */
  validated: boolean;
  /** The other keys the same shop may be linked under: a customer of both distributors has a code in each. */
  otherKeys?: readonly string[];
  /** A shop of a distributor's sheet that another customer is already linked to under its `linkKey`. */
  linkedElsewhere?: boolean;
  /** Its codes, when it comes from a distributor's sheet: they go on the link with it, and are never said before. */
  codes?: SheetShopCodes;
  /** Its address as the sheet writes it, so the rep can tell which shop is meant. */
  address?: string;
  /** A nursery, which Direct Orders and Marketing keep beside the pharmacies: never recommended (owner, 15 Dec 2026: "Pharmacies only"). */
  nursery: boolean;
};

/** A pharmacy offered to the rep: one shop, however many sources saw it. */
export type PharmacyCandidate = PharmacySighting & {
  /** The key the screen sends back. The server finds the pharmacy again from it, never from the screen's numbers. */
  key: string;
  distanceMeters: number;
};

export function candidateKey(kind: PharmacySourceKind, id: string): string {
  return `${kind}:${id}`;
}

/** The key one pharmacy is held under on one customer, so it is never linked twice. A direct-order pharmacy is one key whatever source named it. */
export function linkKeyOf(candidate: Pick<PharmacySighting, "kind" | "id" | "directOrderPharmacyId" | "linkKey">): string {
  if (candidate.linkKey) return candidate.linkKey;
  if (candidate.directOrderPharmacyId) return `direct_order:${candidate.directOrderPharmacyId}`;
  return candidateKey(candidate.kind, candidate.id);
}

/** The order sources are preferred in when two of them saw one shop: the one that carries a Sato code first. */
const SOURCE_RANK: Record<PharmacySourceKind, number> = { linked: 0, direct_order: 1, marketing_pharmacy: 2, crm_pharmacy: 3, distributor_address: 4 };

/** Which sighting a shop is shown by: one already linked (it carries the key), then a validated one, then the rest. */
function offerRank(sighting: PharmacySighting): number {
  if (sighting.kind === "linked") return 0;
  return sighting.validated ? 1 : 2;
}

/** The words every pharmacy's name carries, which say nothing about WHICH pharmacy it is. */
const PHARMACY_WORDS = new Set(["صيدليه", "صيدليات", "اجزخانه", "pharmacy", "pharmacies", "pharma", "ph", "phcy"]);

/**
 * The words of a pharmacy's name that say WHICH pharmacy it is. 🔴 ONE SHOP IS SPELLED TWO WAYS (owner, 21 Dec 2026,
 * "Fix the double pharmacy"): a rep's returned sheet had "السلام خيري" and "السلام الخيري", two records 2 m apart, so
 * both were offered and one doctor could hold the same shop twice. The article "ال" is dropped from every word, and "عبد"
 * is joined to the name after it, so "عبد الغني", "عبدالغني" and "عبد غني" are one word, as in `foldedWordsMatch`.
 */
function pharmacyNameWords(name: string): string[] {
  return customerNameKey(name)
    .replace(/(^| )عبد (?=\S)/g, "$1عبد")
    .split(" ")
    .map((word) => (word.startsWith("عبدال") && word.length > 6 ? `عبد${word.slice(5)}` : word))
    .map((word) => (word.startsWith("ال") && word.length > 3 ? word.slice(2) : word))
    .filter((word) => word.length > 1 && !PHARMACY_WORDS.has(word));
}

/**
 * Two names of one pharmacy: the same words once "pharmacy" and the article are dropped, or one name's words all
 * inside the other's.
 */
export function pharmacyNamesAgree(left: string, right: string): boolean {
  const a = pharmacyNameWords(left);
  const b = pharmacyNameWords(right);
  if (a.length === 0 || b.length === 0) return false;
  const setA = new Set(a);
  const setB = new Set(b);
  const shared = [...setB].filter((word) => setA.has(word)).length;
  return shared === Math.min(setA.size, setB.size);
}

const namesAgree = pharmacyNamesAgree;

/** Every key this shop may already be linked under. */
export function linkKeysOf(candidate: Pick<PharmacySighting, "kind" | "id" | "directOrderPharmacyId" | "linkKey" | "otherKeys">): string[] {
  return [
    linkKeyOf(candidate),
    candidateKey(candidate.kind, candidate.id),
    ...(candidate.directOrderPharmacyId ? [`direct_order:${candidate.directOrderPharmacyId}`] : []),
    ...(candidate.otherKeys ?? []),
  ];
}

/**
 * A name that says it is a nursery ("حضان" is the root of every spelling), and not a pharmacy as well. The record's
 * type is not enough: "حضانه دكتور كريم" (PHX-MP-156C6FA187) is filed as a pharmacy on production (15 Dec 2026).
 */
function namesANursery(name: string): boolean {
  return name.includes("حضان") && !name.includes("صيدل");
}

/**
 * The pharmacies within the radius of any clinic, one row per shop, nearest first.
 *
 * Two sightings are one shop when they name the same direct-order pharmacy, or stand within 80 m with
 * names that agree. The shop keeps the sighting that carries a Sato code, so a direct-order pharmacy is
 * always offered with its code. A pharmacy already linked to this customer is left out.
 *
 * 🔴 ONLY A VALIDATED SHOP IS OFFERED (owner, 15 Dec 2026). The SHOP is judged, not the sighting: one validated
 * sighting validates it, so a pharmacy linked to another customer keeps the key it is held under there. The same
 * list answers the save, so one left out here cannot be linked from an older screen either.
 *
 * A shop placed from its sheet address comes last of the sources. Where a person recorded a validated shop of an
 * agreeing name within 300 m, that is the shop and the sheet's point is dropped: it is that much less exact.
 */
export function recommendPharmacies(
  sightings: ReadonlyArray<PharmacySighting>,
  clinics: ReadonlyArray<GeoPointLike>,
  linkedKeys: ReadonlySet<string> = new Set(),
  limit = RECOMMENDED_PHARMACIES_MAX,
): PharmacyCandidate[] {
  const near: PharmacyCandidate[] = [];
  for (const sighting of sightings) {
    if (sighting.nursery || namesANursery(sighting.name) || !isUsableFix(sighting.lat, sighting.lon)) continue;
    const meters = nearestClinicMeters(sighting, clinics);
    if (meters === null || meters > PHARMACY_LINK_RADIUS_METERS) continue;
    near.push({ ...sighting, key: candidateKey(sighting.kind, sighting.id), distanceMeters: meters });
  }
  near.sort((left, right) => offerRank(left) - offerRank(right) || SOURCE_RANK[left.kind] - SOURCE_RANK[right.kind] || left.distanceMeters - right.distanceMeters);
  const shops: PharmacyCandidate[] = [];
  for (const candidate of near) {
    const recorded =
      candidate.kind === "distributor_address"
        ? shops.find((shop) => shop.kind !== "distributor_address" && shop.validated && distanceMeters(shop, candidate) <= SHEET_POINT_DOUBT_METERS && namesAgree(shop.name, candidate.name))
        : undefined;
    if (recorded) {
      recorded.otherKeys = [...(recorded.otherKeys ?? []), ...linkKeysOf(candidate)];
      // Chosen from the sheet for another customer before anybody recorded it: it stays one pharmacy, under that key.
      if (candidate.linkedElsewhere && !recorded.linkKey) recorded.linkKey = candidate.linkKey;
      continue;
    }
    const same = shops.find(
      (shop) =>
        (candidate.directOrderPharmacyId !== null && shop.directOrderPharmacyId === candidate.directOrderPharmacyId) ||
        (distanceMeters(shop, candidate) <= SAME_SHOP_METERS && namesAgree(shop.name, candidate.name)),
    );
    if (same) {
      if (!same.linkKey && candidate.linkKey && (!same.directOrderPharmacyId || same.directOrderPharmacyId === candidate.directOrderPharmacyId)) same.linkKey = candidate.linkKey;
      if (!same.satoCode && candidate.satoCode) {
        same.satoCode = candidate.satoCode;
        same.directOrderPharmacyId = candidate.directOrderPharmacyId;
      }
      same.validated ||= candidate.validated;
      same.otherKeys = [...(same.otherKeys ?? []), ...linkKeysOf(candidate)];
      continue;
    }
    shops.push({ ...candidate });
  }
  return shops
    .filter((shop) => shop.validated)
    .filter((shop) => !linkKeysOf(shop).some((key) => linkedKeys.has(key)))
    .sort((left, right) => left.distanceMeters - right.distanceMeters || left.name.localeCompare(right.name))
    .slice(0, limit);
}

/**
 * The direct-order pharmacy a pharmacy added by hand is, when the system can tell: the nearest direct-order
 * sighting within 80 m whose name agrees. Otherwise null, and the rep's manager writes its Sato code.
 */
export function matchDirectOrderPharmacy(
  point: GeoPointLike & { name: string },
  sightings: ReadonlyArray<PharmacySighting>,
): PharmacySighting | null {
  let best: { sighting: PharmacySighting; meters: number } | null = null;
  for (const sighting of sightings) {
    if (!sighting.directOrderPharmacyId || !sighting.satoCode) continue;
    if (!isUsableFix(sighting.lat, sighting.lon)) continue;
    const meters = distanceMeters(point, sighting);
    if (meters > SAME_SHOP_METERS || !namesAgree(point.name, sighting.name)) continue;
    if (!best || meters < best.meters) best = { sighting, meters };
  }
  return best?.sighting ?? null;
}

/**
 * The pharmacy this customer already holds that a pharmacy added by hand IS: the nearest sighting within 80 m
 * whose name agrees and whose key the customer is linked under. 🔴 ONE SHOP IS LINKED ONCE (owner, 21 Dec 2026,
 * "Fix the double pharmacy"): matching the key alone let a rep add الشفاء under its Ibn Sina code, then again
 * under its Pharma Overseas code 7 m away, and one shop took two of the doctor's four places.
 */
export function heldTwinOf(
  point: GeoPointLike & { name: string },
  sightings: ReadonlyArray<PharmacySighting>,
  heldKeys: ReadonlySet<string>,
): PharmacySighting | null {
  let best: { sighting: PharmacySighting; meters: number } | null = null;
  for (const sighting of sightings) {
    if (!isUsableFix(sighting.lat, sighting.lon)) continue;
    if (!linkKeysOf(sighting).some((key) => heldKeys.has(key))) continue;
    const meters = distanceMeters(point, sighting);
    if (meters > SAME_SHOP_METERS || !namesAgree(point.name, sighting.name)) continue;
    if (!best || meters < best.meters) best = { sighting, meters };
  }
  return best?.sighting ?? null;
}

/** The customer's pharmacies that are linked — a direct-order one waiting for its Sato code is not. */
export function linkedPharmacyCount(links: ReadonlyArray<{ directOrder: boolean; satoCode: string | null | undefined }>): number {
  return links.filter(isPharmacyLinked).length;
}

/** How many more linked pharmacies the customer needs before its potential can be filled; 0 once it has enough. */
export function pharmaciesStillNeeded(linked: number, customerId?: string | null): number {
  return Math.max(0, pharmacyLinksMinFor(customerId) - linked);
}

/** At the foot of the pharmacies, while the customer has fewer linked than the minimum. */
export function pharmaciesStillNeededText(linked: number): string {
  const has = linked === 0 ? "no linked pharmacy yet" : linked === 1 ? "only 1 linked pharmacy" : `only ${linked} linked pharmacies`;
  return `This customer has ${has}. Link at least ${PHARMACY_LINKS_MIN} before you can fill the customer potential.`;
}

/** Room left on the customer. */
export function slotsLeft(activeLinks: number): number {
  return Math.max(0, PHARMACY_LINKS_MAX - activeLinks);
}

// ── One pharmacy, several customers ────────────────────────────────────────────────────────────

/**
 * How a pharmacy came to a customer (owner, 17 Dec 2026: "must be able to know the pharmacies chosen from the system
 * reccomeend and the pharmacies aadded by hand"): chosen from the list the system offered, or added by hand. It is said of
 * the pharmacy ON THAT CUSTOMER, so a shop one rep added by hand and others then chose from the list is both.
 */
export type PharmacySource = "system" | "hand";

export const PHARMACY_SOURCES: ReadonlyArray<{ value: PharmacySource; label: string }> = [
  { value: "system", label: "From the system" },
  { value: "hand", label: "Added by hand" },
];

/** The link's own `origin`, written once when the rep adds it. */
export function isAddedByHand(origin: unknown): boolean {
  return origin === "manual";
}

export type PharmacyPotentialLink = { pharmacyKey: string; pharmacyName: string; satoCode: string | null; customerId: string; customerName: string; repName: string | null; byHand: boolean };
export type PharmacyPotentialRow = {
  pharmacyKey: string;
  pharmacyName: string;
  satoCode: string | null;
  customers: Array<{ customerId: string; customerName: string; repName: string | null; byHand: boolean }>;
  /** Prescriptions a month per product family, summed over every customer linked to the pharmacy. */
  potential: Record<string, number>;
};

/**
 * Every pharmacy with the customers linked to it and their potentials added up per product: four customers
 * of one polyclinic, five prescriptions each, make the pharmacy downstairs twenty. A customer linked to a
 * pharmacy is counted once in it, and a product nobody filled is left out rather than shown as zero.
 */
export function potentialByPharmacy(
  links: ReadonlyArray<PharmacyPotentialLink>,
  potentials: ReadonlyMap<string, ReadonlyArray<PotentialEntry>>,
): PharmacyPotentialRow[] {
  const rows = new Map<string, PharmacyPotentialRow>();
  for (const link of links) {
    const row = rows.get(link.pharmacyKey) ?? { pharmacyKey: link.pharmacyKey, pharmacyName: link.pharmacyName, satoCode: link.satoCode, customers: [], potential: {} };
    if (!row.satoCode && link.satoCode) row.satoCode = link.satoCode;
    if (!row.customers.some((customer) => customer.customerId === link.customerId)) {
      row.customers.push({ customerId: link.customerId, customerName: link.customerName, repName: link.repName, byHand: link.byHand });
      for (const entry of potentials.get(link.customerId) ?? []) row.potential[entry.family] = (row.potential[entry.family] ?? 0) + entry.rxPerMonth;
    }
    rows.set(link.pharmacyKey, row);
  }
  return [...rows.values()].sort(
    (left, right) => right.customers.length - left.customers.length || left.pharmacyName.localeCompare(right.pharmacyName),
  );
}

/** "Saginkgo 5 · Royafloxacin 7", for a cell or a card. */
export function potentialText(potential: ReadonlyArray<PotentialEntry> | Record<string, number>): string {
  const entries = Array.isArray(potential)
    ? (potential as ReadonlyArray<PotentialEntry>).map((entry) => [entry.family, entry.rxPerMonth] as const)
    : Object.entries(potential as Record<string, number>).sort(([left], [right]) => left.localeCompare(right));
  return entries.map(([family, rx]) => `${family} ${rx.toLocaleString("en-US")}`).join(" · ");
}

// ── The board's shapes ──────────────────────────────────────────────────────────────────────────
// Here rather than in the server loader: the board's page component reads them, and a page component
// may never import server code (it would be bundled for a phone).

export type PotentialBoardAudience = "company" | "line" | "team";

export type PotentialBoardPharmacy = { name: string; satoCode: string | null; waitingForSatoCode: boolean; byHand: boolean };

export type PotentialBoardCustomer = {
  customerId: string;
  customerName: string;
  seatId: string;
  territoryName: string;
  lineName: string;
  regionName: string | null;
  repName: string | null;
  /** In the line's own family order as saved; empty when nothing was filled. */
  potential: PotentialEntry[];
  totalRx: number;
  pharmacies: PotentialBoardPharmacy[];
};

export type PotentialBoardPharmacyRow = PharmacyPotentialRow & { totalRx: number; lineNames: string[] };

export type PotentialBoardView = {
  audience: PotentialBoardAudience;
  /** One sentence about whose customers these are. */
  scopeText: string;
  lines: string[];
  /** Every product family any customer was given a figure for, per line, in name order. */
  familiesByLine: Record<string, string[]>;
  /** Customers with a potential or a pharmacy, by line, territory and name. */
  customers: PotentialBoardCustomer[];
  /** Validated PM customers in reach with nothing filled yet, per line. */
  emptyByLine: Record<string, number>;
  validatedByLine: Record<string, number>;
  pharmacies: PotentialBoardPharmacyRow[];
};

// ── The customer page's shapes ─────────────────────────────────────────────────────────────────
// Here for the same reason as the board's: the section component reads them, and may never import server code.

/** A box of the screen: one product family of the rep's line. */
export type PotentialBox = {
  family: string;
  products: string[];
  rxPerMonth: number | null;
  savedAt: string | null;
  savedByName: string | null;
  /** The System Administrator changed the figure after the rep saved it. */
  changedAt: string | null;
};

export type LinkedPharmacy = {
  linkId: string;
  name: string;
  origin: "recommended" | "manual";
  sourceText: string;
  directOrder: boolean;
  satoCode: string | null;
  waitingForSatoCode: boolean;
  pharmaOverseasCode: string | null;
  ibnSinaCode: string | null;
  distanceMeters: number;
  aboutDistance: boolean;
  linkedAt: string;
  linkedByName: string;
};

export type RecommendedPharmacy = {
  key: string;
  name: string;
  distanceMeters: number;
  /** The distance is worked out from the shop's address, not from somebody standing at it. */
  aboutDistance: boolean;
  satoCode: string | null;
  sourceText: string;
  address: string | null;
};

export type CustomerPotentialView = {
  /** False when this viewer is not one the owner named: the section is not drawn at all. */
  shown: boolean;
  /** False on a customer this section is not for: an AM customer, a pharmacy, or a PM customer not validated yet. */
  applies: boolean;
  notApplyingText: string | null;
  lineName: string | null;
  boxes: PotentialBox[];
  pharmacies: LinkedPharmacy[];
  slotsLeft: number;
  /** Pharmacies still to link before the rep may fill the potential (`PHARMACY_LINKS_MIN`); 0 once enough. */
  pharmaciesNeeded: number;
  hasClinic: boolean;
  recommended: RecommendedPharmacy[];
  can: { fill: boolean; link: boolean; setSatoCode: boolean; administer: boolean };
  cannotChangeText: string;
};
