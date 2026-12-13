/**
 * Phoenix CRM — a PM customer's potential per product and the pharmacies linked to him, on his page
 * (owner, 13 Dec 2026). The rules are `customer-potential-rules.ts`; this file reads and writes them.
 *
 * WHO DOES WHAT
 *   - The territory's rep fills an EMPTY potential box and links pharmacies (`territoryForRepWrite`). A box
 *     he saved, and a pharmacy he linked, are his no longer: he can neither change nor remove them.
 *   - The people the owner named read the same section, read only (`readsPotentialOnCustomerPage`): the
 *     District Manager and the managers above him, SFE and the Super Admin, each through the list's own seat
 *     gate. The CEO opens the customer but was not named, so the section is not drawn for him.
 *   - The territory's reviewer (the rep's manager) writes the Sato code of a direct-order pharmacy the
 *     system could not match (`canReviewTerritory`).
 *   - The System Administrator alone changes or removes a saved box or a linked pharmacy, and corrects a
 *     Sato code (`canOverrideDecision`, real entries only).
 *
 * 🔴 THE SCREEN NEVER SENDS A PHARMACY'S PLACE. A recommended pharmacy comes back as the key the server
 * gave it, and the server finds it again from its own sources before measuring it, so no number typed or
 * edited in a browser can put a pharmacy inside 1,500 m. A pharmacy added by hand carries the phone's own
 * captured reading, read by the same parser as Add a pharmacy (`parsePharmacyPin`).
 *
 * 🔴 PHOENIX NEVER MAKES A SATO CODE HERE. A direct-order pharmacy already holds its DOP-###### from the
 * direct-order desk; this file finds it or takes it from the manager, and refuses a code no direct-order
 * pharmacy holds.
 */

import { conflictError, forbiddenError, notFoundError, validationError } from "@/lib/http/api-errors";
import { parsePharmacyPin } from "@/lib/phoenix-crm/entry-rules";
import { isUsableFix } from "@/lib/phoenix-crm/geo";
import { customerNameKey } from "@/lib/phoenix-crm/name-fold";
import { parsePharmacyCodes } from "@/lib/phoenix-crm/pharmacy-details-rules";
import { isUuid } from "@/lib/phoenix-crm/plan-rules";
import {
  CANNOT_CHANGE_LATER,
  MANUAL_PHARMACY_NEEDS,
  NO_CLINIC_FOR_PHARMACIES,
  ONLY_PM_VALIDATED,
  PHARMACIES_FULL,
  PHARMACY_LINK_RADIUS_METERS,
  POTENTIAL_RX_MAX,
  firstAlreadySaved,
  linkKeyOf,
  matchDirectOrderPharmacy,
  nearestClinicMeters,
  normalizeSatoCode,
  parsePotentialEntries,
  pharmacyTooFarText,
  potentialAlreadySavedText,
  recommendPharmacies,
  searchBox,
  slotsLeft,
  type GeoPointLike,
  type PharmacyCandidate,
  type PharmacySighting,
  type PharmacySourceKind,
} from "@/lib/phoenix-crm/customer-potential-rules";
import type { OrgSeat } from "@/lib/phoenix-crm/scope";
import {
  canOverrideDecision,
  canReviewTerritory,
  canWriteAsRep,
  readTestFlag,
  territoryForRepWrite,
  territoryForView,
  type PhoenixCrmViewer,
} from "@/lib/phoenix-crm/server/access";
import { numberOrNull, textOrNull, throwIfError } from "@/lib/phoenix-crm/server/db";
import { readsPotentialOnCustomerPage } from "@/lib/phoenix-crm/server/customer-potential-board";
import { loadPeopleNames, nameOf } from "@/lib/phoenix-crm/server/people";
import { lineProductsByFamily, type LineProductFamily } from "@/lib/phoenix-crm/server/products";
import { getSupabaseAdmin } from "@/lib/supabase/server";

type Row = Record<string, unknown>;

const POTENTIALS = "phoenix_crm_customer_potentials";
const LINKS = "phoenix_crm_customer_pharmacy_links";
const LINK_COLUMNS =
  "id, customer_id, seat_id, origin, source_kind, source_id, pharmacy_key, pharmacy_name, pharma_overseas_code, ibn_sina_code, direct_order, direct_order_pharmacy_id, sato_code, sato_code_by_hr_id, sato_code_at, distance_meters, linked_by_hr_id, linked_at";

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
  linkedAt: string;
  linkedByName: string;
};

export type RecommendedPharmacy = { key: string; name: string; distanceMeters: number; satoCode: string | null; sourceText: string };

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
  hasClinic: boolean;
  recommended: RecommendedPharmacy[];
  can: { fill: boolean; link: boolean; setSatoCode: boolean; administer: boolean };
  cannotChangeText: string;
};

const SOURCE_TEXT: Record<PharmacySourceKind | "manual", string> = {
  linked: "Linked to another customer",
  crm_pharmacy: "On a Phoenix CRM list",
  marketing_pharmacy: "A marketing pharmacy",
  direct_order: "A direct-order pharmacy",
  manual: "Added by hand",
};

function sourceTextOf(kind: string): string {
  return SOURCE_TEXT[kind as keyof typeof SOURCE_TEXT] ?? SOURCE_TEXT.manual;
}

function customerIdOf(raw: unknown): string {
  const customerId = typeof raw === "string" ? raw.trim() : "";
  if (!isUuid(customerId)) throw validationError("Choose a customer.");
  return customerId;
}

type CustomerRow = { id: string; name: string; listType: string; status: string };

async function readCustomer(seat: OrgSeat, isTest: boolean, customerId: string): Promise<CustomerRow> {
  const { data, error } = await getSupabaseAdmin()
    .from("phoenix_crm_customers")
    .select("id, name, list_type, status")
    .eq("id", customerId)
    .eq("seat_id", seat.seatId)
    .eq("is_test", isTest)
    .maybeSingle();
  throwIfError(error);
  if (!data) throw notFoundError("This customer is not on this territory's list. Reload the page.");
  const row = data as Row;
  return { id: String(row.id), name: String(row.name ?? ""), listType: String(row.list_type ?? ""), status: String(row.status ?? "") };
}

function applies(customer: CustomerRow): boolean {
  return customer.listType === "PM" && customer.status === "active";
}

/** The customer's active clinics that carry a usable location. */
async function readClinics(seat: OrgSeat, isTest: boolean, customerId: string): Promise<GeoPointLike[]> {
  const { data, error } = await getSupabaseAdmin()
    .from("phoenix_crm_places")
    .select("lat, lon, pin_lat, pin_lon")
    .eq("customer_id", customerId)
    .eq("seat_id", seat.seatId)
    .eq("is_test", isTest)
    .eq("status", "active");
  throwIfError(error);
  const clinics: GeoPointLike[] = [];
  for (const row of (data ?? []) as Row[]) {
    if (isUsableFix(row.lat, row.lon)) clinics.push({ lat: Number(row.lat), lon: Number(row.lon) });
    else if (isUsableFix(row.pin_lat, row.pin_lon)) clinics.push({ lat: Number(row.pin_lat), lon: Number(row.pin_lon) });
  }
  return clinics;
}

async function readActiveLinks(customerId: string): Promise<Row[]> {
  const { data, error } = await getSupabaseAdmin().from(LINKS).select(LINK_COLUMNS).eq("customer_id", customerId).is("removed_at", null).order("linked_at");
  throwIfError(error);
  return (data ?? []) as Row[];
}

async function readPotentials(customerId: string): Promise<Row[]> {
  const { data, error } = await getSupabaseAdmin()
    .from(POTENTIALS)
    .select("id, product_family, rx_per_month, entered_by_hr_id, entered_at, changed_at")
    .eq("customer_id", customerId);
  throwIfError(error);
  return (data ?? []) as Row[];
}

// ── Where pharmacies stand ─────────────────────────────────────────────────────────────────────

const DIRECT_ORDER_VALIDATED = ["matched_existing", "approved_new"];

/**
 * Every pharmacy with a known location inside the box: a Phoenix CRM pharmacy's pin, a marketing
 * pharmacy's captured location, and a direct-order pharmacy's validation photo (its captured reading when
 * the photo carries none). A marketing pharmacy linked to a direct-order pharmacy carries that pharmacy's
 * Sato code. A box about 3 km across holds tens of pharmacies, so the reads are not paged.
 */
export async function loadPharmacySightings(clinics: ReadonlyArray<GeoPointLike>, radiusMeters = PHARMACY_LINK_RADIUS_METERS + 100): Promise<PharmacySighting[]> {
  const box = searchBox(clinics, radiusMeters);
  if (!box) return [];
  const supabase = getSupabaseAdmin();
  const [crm, marketing, byCapture, byPhoto, linked] = await Promise.all([
    supabase
      .from("phoenix_crm_customers")
      .select("id, name, pharmacy_pin_lat, pharmacy_pin_lon")
      .eq("list_type", "Pharmacy")
      .eq("is_test", false)
      .gte("pharmacy_pin_lat", box.minLat)
      .lte("pharmacy_pin_lat", box.maxLat)
      .gte("pharmacy_pin_lon", box.minLon)
      .lte("pharmacy_pin_lon", box.maxLon),
    supabase
      .from("marketing_pharmacies")
      .select("id, display_name, captured_latitude, captured_longitude")
      .eq("active", true)
      .is("merged_into_pharmacy_id", null)
      .gte("captured_latitude", box.minLat)
      .lte("captured_latitude", box.maxLat)
      .gte("captured_longitude", box.minLon)
      .lte("captured_longitude", box.maxLon),
    supabase
      .from("direct_order_pharmacy_validations")
      .select("pharmacy_id, claimed_pharmacy_name, captured_latitude, captured_longitude, photo_latitude, photo_longitude")
      .in("status", DIRECT_ORDER_VALIDATED)
      .gte("captured_latitude", box.minLat)
      .lte("captured_latitude", box.maxLat)
      .gte("captured_longitude", box.minLon)
      .lte("captured_longitude", box.maxLon),
    supabase
      .from("direct_order_pharmacy_validations")
      .select("pharmacy_id, claimed_pharmacy_name, captured_latitude, captured_longitude, photo_latitude, photo_longitude")
      .in("status", DIRECT_ORDER_VALIDATED)
      .gte("photo_latitude", box.minLat)
      .lte("photo_latitude", box.maxLat)
      .gte("photo_longitude", box.minLon)
      .lte("photo_longitude", box.maxLon),
    // Pharmacies already linked to another customer — a pharmacy added by hand stands only here.
    supabase
      .from(LINKS)
      .select(`${LINK_COLUMNS}, lat, lon, accuracy_meters, captured_at`)
      .is("removed_at", null)
      .eq("is_test", false)
      .gte("lat", box.minLat)
      .lte("lat", box.maxLat)
      .gte("lon", box.minLon)
      .lte("lon", box.maxLon),
  ]);
  throwIfError(crm.error);
  throwIfError(marketing.error);
  throwIfError(byCapture.error);
  throwIfError(byPhoto.error);
  throwIfError(linked.error);

  const marketingRows = (marketing.data ?? []) as Row[];
  const validationRows = [...((byCapture.data ?? []) as Row[]), ...((byPhoto.data ?? []) as Row[])];

  // The marketing pharmacies that ARE a direct-order pharmacy, through the venue link the transfer saved.
  const venueByMarketing = new Map<string, string>();
  if (marketingRows.length > 0) {
    const venues = await supabase
      .from("marketing_pharmacy_direct_order_venues")
      .select("marketing_pharmacy_id, direct_order_pharmacy_id")
      .in(
        "marketing_pharmacy_id",
        marketingRows.map((row) => String(row.id)),
      );
    throwIfError(venues.error);
    for (const row of (venues.data ?? []) as Row[]) venueByMarketing.set(String(row.marketing_pharmacy_id), String(row.direct_order_pharmacy_id));
  }

  const directOrderIds = new Set<string>([...venueByMarketing.values(), ...validationRows.map((row) => String(row.pharmacy_id ?? "")).filter(Boolean)]);
  const directOrders = await loadDirectOrderPharmacies([...directOrderIds]);

  const sightings: PharmacySighting[] = [];
  for (const row of (crm.data ?? []) as Row[]) {
    sightings.push({
      kind: "crm_pharmacy",
      id: String(row.id),
      name: String(row.name ?? ""),
      lat: Number(row.pharmacy_pin_lat),
      lon: Number(row.pharmacy_pin_lon),
      directOrderPharmacyId: null,
      satoCode: null,
    });
  }
  for (const row of marketingRows) {
    const linked = directOrders.get(venueByMarketing.get(String(row.id)) ?? "") ?? null;
    sightings.push({
      kind: "marketing_pharmacy",
      id: String(row.id),
      name: String(row.display_name ?? ""),
      lat: Number(row.captured_latitude),
      lon: Number(row.captured_longitude),
      directOrderPharmacyId: linked?.id ?? null,
      satoCode: linked?.code ?? null,
    });
  }
  const seenLinks = new Set<string>();
  for (const row of (linked.data ?? []) as Row[]) {
    const key = String(row.pharmacy_key ?? "");
    if (!key || seenLinks.has(key) || !isUsableFix(row.lat, row.lon)) continue;
    seenLinks.add(key);
    sightings.push({
      kind: "linked",
      id: String(row.id),
      name: String(row.pharmacy_name ?? ""),
      lat: Number(row.lat),
      lon: Number(row.lon),
      directOrderPharmacyId: textOrNull(row.direct_order_pharmacy_id),
      satoCode: textOrNull(row.sato_code),
      linkKey: key,
    });
  }
  const seenDirect = new Set<string>();
  for (const row of validationRows) {
    const pharmacy = directOrders.get(String(row.pharmacy_id ?? ""));
    if (!pharmacy || seenDirect.has(pharmacy.id)) continue;
    const photo = isUsableFix(row.photo_latitude, row.photo_longitude);
    const lat = photo ? Number(row.photo_latitude) : Number(row.captured_latitude);
    const lon = photo ? Number(row.photo_longitude) : Number(row.captured_longitude);
    if (!isUsableFix(lat, lon)) continue;
    seenDirect.add(pharmacy.id);
    sightings.push({ kind: "direct_order", id: pharmacy.id, name: pharmacy.name || String(row.claimed_pharmacy_name ?? ""), lat, lon, directOrderPharmacyId: pharmacy.id, satoCode: pharmacy.code });
  }
  return sightings;
}

type DirectOrderPharmacy = { id: string; name: string; code: string };

/** The direct-order pharmacies by id — a pharmacy merged into another stands as the one it was merged into. */
async function loadDirectOrderPharmacies(ids: ReadonlyArray<string>): Promise<Map<string, DirectOrderPharmacy>> {
  const result = new Map<string, DirectOrderPharmacy>();
  const wanted = ids.filter((id) => isUuid(id));
  if (wanted.length === 0) return result;
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase
    .from("direct_order_pharmacies")
    .select("id, pharmacy_name, phoenix_pharmacy_code, active, merged_into_pharmacy_id")
    .in("id", wanted);
  throwIfError(error);
  const rows = (data ?? []) as Row[];
  const mergedTargets = rows.map((row) => textOrNull(row.merged_into_pharmacy_id)).filter((id): id is string => Boolean(id));
  const targets = new Map<string, Row>();
  if (mergedTargets.length > 0) {
    const merged = await supabase.from("direct_order_pharmacies").select("id, pharmacy_name, phoenix_pharmacy_code, active").in("id", mergedTargets);
    throwIfError(merged.error);
    for (const row of (merged.data ?? []) as Row[]) targets.set(String(row.id), row);
  }
  for (const row of rows) {
    const target = textOrNull(row.merged_into_pharmacy_id) ? targets.get(String(row.merged_into_pharmacy_id)) : row;
    if (!target || target.active === false) continue;
    const code = textOrNull(target.phoenix_pharmacy_code);
    if (!code) continue;
    result.set(String(row.id), { id: String(target.id), name: String(target.pharmacy_name ?? ""), code });
  }
  return result;
}

// ── Reading the section ────────────────────────────────────────────────────────────────────────

export async function loadCustomerPotential(
  viewer: PhoenixCrmViewer,
  raw: { seatId: unknown; test: unknown; customerId: unknown },
): Promise<CustomerPotentialView> {
  const { seat, isTest } = territoryForView(viewer, raw.seatId, readTestFlag(raw.test));
  const customerId = customerIdOf(raw.customerId);
  const customer = await readCustomer(seat, isTest, customerId);
  const administer = canOverrideDecision(viewer, isTest);
  const base: CustomerPotentialView = {
    shown: readsPotentialOnCustomerPage(viewer, seat),
    applies: false,
    notApplyingText: ONLY_PM_VALIDATED,
    lineName: seat.lineName,
    boxes: [],
    pharmacies: [],
    slotsLeft: 0,
    hasClinic: false,
    recommended: [],
    can: { fill: false, link: false, setSatoCode: false, administer },
    cannotChangeText: CANNOT_CHANGE_LATER,
  };
  if (!base.shown || !applies(customer)) return base;

  const [families, potentials, links, clinics] = await Promise.all([
    lineProductsByFamily(seat.lineName),
    readPotentials(customerId),
    readActiveLinks(customerId),
    readClinics(seat, isTest, customerId),
  ]);
  const fill = canWriteAsRep(viewer, seat, isTest);
  const left = slotsLeft(links.length);
  const link = fill && left > 0 && clinics.length > 0;
  const sightings = link ? await loadPharmacySightings(clinics) : [];
  const linkedKeys = new Set(links.map((row) => String(row.pharmacy_key)));
  const recommended: PharmacyCandidate[] = link ? recommendPharmacies(sightings, clinics, linkedKeys) : [];
  const names = await loadPeopleNames([...potentials.map((row) => textOrNull(row.entered_by_hr_id)), ...links.map((row) => textOrNull(row.linked_by_hr_id))]);

  return {
    ...base,
    applies: true,
    notApplyingText: null,
    boxes: buildBoxes(families, potentials, names),
    pharmacies: links.map((row) => linkedPharmacyOf(row, names)),
    slotsLeft: left,
    hasClinic: clinics.length > 0,
    recommended: recommended.map((candidate) => ({
      key: candidate.key,
      name: candidate.name,
      distanceMeters: candidate.distanceMeters,
      satoCode: candidate.satoCode,
      sourceText: sourceTextOf(candidate.satoCode ? "direct_order" : candidate.kind),
    })),
    can: { fill, link, setSatoCode: administer || canReviewTerritory(viewer, seat, isTest), administer },
  };
}

/**
 * One box per family of the line, in the line's own order. A family saved earlier and since dropped from
 * the line is still shown at the end: a figure the rep saved is never hidden by a product list change.
 */
export function buildBoxes(families: ReadonlyArray<LineProductFamily>, potentials: ReadonlyArray<Row>, names: ReadonlyMap<string, string> | Parameters<typeof nameOf>[0]): PotentialBox[] {
  const byFamily = new Map(potentials.map((row) => [String(row.product_family), row]));
  const boxes: PotentialBox[] = families.map((entry) => boxOf(entry.family, entry.products, byFamily.get(entry.family) ?? null, names));
  const listed = new Set(families.map((entry) => entry.family));
  for (const [family, row] of byFamily) if (!listed.has(family)) boxes.push(boxOf(family, [], row, names));
  return boxes;
}

function boxOf(family: string, products: string[], row: Row | null, names: Parameters<typeof nameOf>[0]): PotentialBox {
  return {
    family,
    products,
    rxPerMonth: row ? numberOrNull(row.rx_per_month) : null,
    savedAt: row ? textOrNull(row.entered_at) : null,
    savedByName: row ? nameOf(names, textOrNull(row.entered_by_hr_id)) : null,
    changedAt: row ? textOrNull(row.changed_at) : null,
  };
}

function linkedPharmacyOf(row: Row, names: Parameters<typeof nameOf>[0]): LinkedPharmacy {
  const directOrder = row.direct_order === true;
  const satoCode = textOrNull(row.sato_code);
  return {
    linkId: String(row.id),
    name: String(row.pharmacy_name ?? ""),
    origin: row.origin === "manual" ? "manual" : "recommended",
    sourceText: sourceTextOf(String(row.source_kind ?? "manual")),
    directOrder,
    satoCode,
    waitingForSatoCode: directOrder && !satoCode,
    pharmaOverseasCode: textOrNull(row.pharma_overseas_code),
    ibnSinaCode: textOrNull(row.ibn_sina_code),
    distanceMeters: numberOrNull(row.distance_meters) ?? 0,
    linkedAt: String(row.linked_at ?? ""),
    linkedByName: nameOf(names, textOrNull(row.linked_by_hr_id)),
  };
}

// ── The rep fills empty boxes ──────────────────────────────────────────────────────────────────

export async function saveCustomerPotential(
  viewer: PhoenixCrmViewer,
  raw: { seatId: unknown; test: unknown; customerId: unknown; entries: unknown },
): Promise<{ saved: number }> {
  const { seat, isTest } = territoryForRepWrite(viewer, raw.seatId, readTestFlag(raw.test));
  const customerId = customerIdOf(raw.customerId);
  const customer = await readCustomer(seat, isTest, customerId);
  if (!applies(customer)) throw validationError(ONLY_PM_VALIDATED);
  const [families, potentials] = await Promise.all([lineProductsByFamily(seat.lineName), readPotentials(customerId)]);
  const parsed = parsePotentialEntries(raw.entries, families.map((entry) => entry.family));
  if (!parsed.ok) throw validationError(parsed.error);
  const already = firstAlreadySaved(parsed.value, new Set(potentials.map((row) => String(row.product_family))));
  if (already) throw conflictError(potentialAlreadySavedText(already), "phoenix_crm_potential_saved");

  const { error } = await getSupabaseAdmin()
    .from(POTENTIALS)
    .insert(
      parsed.value.map((entry) => ({
        customer_id: customerId,
        seat_id: seat.seatId,
        line_code: seat.lineCode,
        product_family: entry.family,
        rx_per_month: entry.rxPerMonth,
        is_test: isTest,
        entered_by_hr_id: viewer.hrId,
      })),
    );
  if ((error as { code?: unknown } | null)?.code === "23505") {
    throw conflictError("One of these products was saved on another screen a moment ago. Reload the page.", "phoenix_crm_potential_saved");
  }
  throwIfError(error);
  return { saved: parsed.value.length };
}

// ── The rep links pharmacies ───────────────────────────────────────────────────────────────────

type ManualInput = { name?: unknown; codes?: unknown; directOrder?: unknown; pin?: unknown };

export async function linkCustomerPharmacies(
  viewer: PhoenixCrmViewer,
  raw: { seatId: unknown; test: unknown; customerId: unknown; picks?: unknown; manual?: unknown },
): Promise<{ linked: number; waitingForSatoCode: number }> {
  const { seat, isTest } = territoryForRepWrite(viewer, raw.seatId, readTestFlag(raw.test));
  const customerId = customerIdOf(raw.customerId);
  const customer = await readCustomer(seat, isTest, customerId);
  if (!applies(customer)) throw validationError(ONLY_PM_VALIDATED);

  const picks = Array.isArray(raw.picks) ? [...new Set(raw.picks.map((pick) => String(pick ?? "").trim()).filter(Boolean))] : [];
  const manual = raw.manual && typeof raw.manual === "object" ? (raw.manual as ManualInput) : null;
  if (picks.length === 0 && !manual) throw validationError("Choose a pharmacy, or add one by hand.");

  const [clinics, links] = await Promise.all([readClinics(seat, isTest, customerId), readActiveLinks(customerId)]);
  if (clinics.length === 0) throw validationError(NO_CLINIC_FOR_PHARMACIES);
  const left = slotsLeft(links.length);
  const asked = picks.length + (manual ? 1 : 0);
  if (left === 0) throw conflictError(PHARMACIES_FULL, "phoenix_crm_pharmacies_full");
  if (asked > left) throw validationError(`This customer has room for ${left} more ${left === 1 ? "pharmacy" : "pharmacies"}. Choose fewer.`);

  const sightings = await loadPharmacySightings(clinics);
  const linkedKeys = new Set(links.map((row) => String(row.pharmacy_key)));
  const rows: Row[] = [];
  const keys = new Set<string>();

  if (picks.length > 0) {
    // Every pharmacy within reach, not only the first page the screen showed.
    const near = new Map(recommendPharmacies(sightings, clinics, new Set(), 1000).map((candidate) => [candidate.key, candidate]));
    for (const pick of picks) {
      const candidate = near.get(pick);
      if (!candidate) throw validationError("One of the pharmacies you chose is no longer near this customer. Reload the page.");
      const key = linkKeyOf(candidate);
      if (linkedKeys.has(key) || keys.has(key)) throw conflictError(`${candidate.name} is already linked to this customer.`, "phoenix_crm_pharmacy_linked");
      keys.add(key);
      if (candidate.kind === "linked") {
        rows.push({ ...linkBase(seat, isTest, customerId, viewer), ...(await sharedLinkRow(candidate, clinics)) });
        continue;
      }
      rows.push({
        ...linkBase(seat, isTest, customerId, viewer),
        origin: "recommended",
        source_kind: candidate.kind,
        source_id: candidate.id,
        pharmacy_key: key,
        pharmacy_name: candidate.name.slice(0, 200) || "Pharmacy",
        direct_order: candidate.satoCode !== null,
        direct_order_pharmacy_id: candidate.directOrderPharmacyId,
        sato_code: candidate.satoCode,
        sato_code_at: candidate.satoCode ? new Date().toISOString() : null,
        lat: candidate.lat,
        lon: candidate.lon,
        distance_meters: candidate.distanceMeters,
      });
    }
  }

  if (manual) {
    const row = manualLinkRow(manual, clinics, sightings);
    if (linkedKeys.has(row.pharmacy_key as string) || keys.has(row.pharmacy_key as string)) {
      throw conflictError(`${String(row.pharmacy_name)} is already linked to this customer.`, "phoenix_crm_pharmacy_linked");
    }
    keys.add(row.pharmacy_key as string);
    rows.push({ ...linkBase(seat, isTest, customerId, viewer), ...row });
  }

  const { error } = await getSupabaseAdmin().from(LINKS).insert(rows);
  if (error) {
    const text = `${(error as { message?: unknown }).message ?? ""}`;
    if (text.includes("phoenix_crm_pharmacy_links_full")) throw conflictError(PHARMACIES_FULL, "phoenix_crm_pharmacies_full");
    if ((error as { code?: unknown }).code === "23505") throw conflictError("One of these pharmacies is already linked to this customer. Reload the page.", "phoenix_crm_pharmacy_linked");
  }
  throwIfError(error);
  return { linked: rows.length, waitingForSatoCode: rows.filter((row) => row.direct_order === true && !row.sato_code).length };
}

/**
 * A pharmacy already linked to another customer, linked here too: the same key, name, codes and Sato code as
 * there — it IS that pharmacy — measured again from THIS customer's clinics. A direct-order pharmacy still
 * waiting for its Sato code waits here too, and takes it when the manager writes it on either customer.
 */
async function sharedLinkRow(candidate: PharmacyCandidate, clinics: ReadonlyArray<GeoPointLike>): Promise<Row> {
  const { data, error } = await getSupabaseAdmin().from(LINKS).select(`${LINK_COLUMNS}, lat, lon, accuracy_meters, captured_at`).eq("id", candidate.id).maybeSingle();
  throwIfError(error);
  const original = data as Row | null;
  if (!original) throw validationError("One of the pharmacies you chose is no longer linked. Reload the page.");
  const meters = nearestClinicMeters({ lat: Number(original.lat), lon: Number(original.lon) }, clinics);
  if (meters === null || meters > PHARMACY_LINK_RADIUS_METERS) throw validationError(pharmacyTooFarText(meters ?? 0));
  return {
    origin: "recommended",
    source_kind: original.source_kind,
    source_id: original.source_id ?? null,
    pharmacy_key: original.pharmacy_key,
    pharmacy_name: original.pharmacy_name,
    pharma_overseas_code: original.pharma_overseas_code ?? null,
    ibn_sina_code: original.ibn_sina_code ?? null,
    direct_order: original.direct_order === true,
    direct_order_pharmacy_id: original.direct_order_pharmacy_id ?? null,
    sato_code: original.sato_code ?? null,
    sato_code_by_hr_id: original.sato_code_by_hr_id ?? null,
    sato_code_at: original.sato_code_at ?? null,
    lat: Number(original.lat),
    lon: Number(original.lon),
    accuracy_meters: original.accuracy_meters ?? null,
    captured_at: original.captured_at ?? null,
    distance_meters: meters,
  };
}

function linkBase(seat: OrgSeat, isTest: boolean, customerId: string, viewer: PhoenixCrmViewer): Row {
  return { customer_id: customerId, seat_id: seat.seatId, is_test: isTest, linked_by_hr_id: viewer.hrId };
}

/**
 * A pharmacy the rep adds by hand: its name, the phone's own reading at the pharmacy, and at least one of a
 * Pharma Overseas code, an Ibn Sina code or the direct-order mark. Refused past 1,500 m of every clinic. A
 * direct-order pharmacy the system can match keeps its Sato code at once; otherwise it waits for the manager.
 */
export function manualLinkRow(manual: ManualInput, clinics: ReadonlyArray<GeoPointLike>, sightings: ReadonlyArray<PharmacySighting>): Row {
  const name = String(manual.name ?? "").replace(/\s+/g, " ").trim();
  if (name.length < 2) throw validationError(MANUAL_PHARMACY_NEEDS);
  if (name.length > 200) throw validationError("The pharmacy's name is too long. Write it as on its sign.");
  const codes = parsePharmacyCodes(manual.codes as never);
  if (!codes.ok) throw validationError(codes.error);
  const directOrder = manual.directOrder === true;
  if (codes.value.length === 0 && !directOrder) throw validationError(MANUAL_PHARMACY_NEEDS);
  const pin = parsePharmacyPin(manual.pin, { required: true });
  if (!pin.ok) throw validationError(pin.error);
  if (!pin.value) throw validationError(MANUAL_PHARMACY_NEEDS);
  const point = { lat: pin.value.lat, lon: pin.value.lon };
  const meters = nearestClinicMeters(point, clinics);
  if (meters === null) throw validationError(NO_CLINIC_FOR_PHARMACIES);
  if (meters > PHARMACY_LINK_RADIUS_METERS) throw validationError(pharmacyTooFarText(meters));

  const match = directOrder ? matchDirectOrderPharmacy({ ...point, name }, sightings) : null;
  const overseas = codes.value.find((entry) => entry.distributor === "pharma_overseas") ?? null;
  const ibnSina = codes.value.find((entry) => entry.distributor === "ibn_sina") ?? null;
  const firstCode = overseas ?? ibnSina;
  const key = match?.directOrderPharmacyId
    ? `direct_order:${match.directOrderPharmacyId}`
    : firstCode
      ? `manual:${firstCode.distributor}:${firstCode.codeKey}`
      : `manual:name:${customerNameKey(name).slice(0, 160) || name.slice(0, 160)}`;
  return {
    origin: "manual",
    source_kind: "manual",
    source_id: null,
    pharmacy_key: key,
    pharmacy_name: name,
    pharma_overseas_code: overseas?.code ?? null,
    ibn_sina_code: ibnSina?.code ?? null,
    direct_order: directOrder,
    direct_order_pharmacy_id: match?.directOrderPharmacyId ?? null,
    sato_code: match?.satoCode ?? null,
    sato_code_at: match?.satoCode ? new Date().toISOString() : null,
    lat: point.lat,
    lon: point.lon,
    accuracy_meters: pin.value.accuracyMeters,
    captured_at: pin.value.capturedAt,
    distance_meters: meters,
  };
}

// ── The manager writes a Sato code ─────────────────────────────────────────────────────────────

export async function setPharmacySatoCode(
  viewer: PhoenixCrmViewer,
  raw: { seatId: unknown; test: unknown; linkId: unknown; code: unknown },
): Promise<{ satoCode: string }> {
  const { seat, isTest } = territoryForView(viewer, raw.seatId, readTestFlag(raw.test));
  const administer = canOverrideDecision(viewer, isTest);
  if (!administer && !canReviewTerritory(viewer, seat, isTest)) throw forbiddenError("The rep's manager writes a pharmacy's Sato code.");
  const linkId = typeof raw.linkId === "string" ? raw.linkId.trim() : "";
  if (!isUuid(linkId)) throw validationError("Choose a pharmacy.");
  const code = normalizeSatoCode(raw.code);
  if (!code) throw validationError("Write the Sato code as it stands on the direct-order desk, for example DOP-000123.");

  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase.from(LINKS).select("id, direct_order, sato_code, pharmacy_key").eq("id", linkId).eq("seat_id", seat.seatId).eq("is_test", isTest).is("removed_at", null).maybeSingle();
  throwIfError(error);
  const link = data as Row | null;
  if (!link) throw notFoundError("This pharmacy is no longer linked here. Reload the page.");
  if (link.direct_order !== true) throw validationError("Only a direct-order pharmacy carries a Sato code.");
  if (textOrNull(link.sato_code) && !administer) throw conflictError("This pharmacy already has its Sato code. Only the System Administrator can change it.", "phoenix_crm_sato_code_set");

  const pharmacy = await supabase.from("direct_order_pharmacies").select("id, active, merged_into_pharmacy_id").eq("phoenix_pharmacy_code", code).maybeSingle();
  throwIfError(pharmacy.error);
  const found = pharmacy.data as Row | null;
  if (!found) throw validationError(`No direct-order pharmacy has the Sato code ${code}. Check it on the direct-order desk.`);
  if (textOrNull(found.merged_into_pharmacy_id)) {
    const target = await supabase.from("direct_order_pharmacies").select("phoenix_pharmacy_code").eq("id", String(found.merged_into_pharmacy_id)).maybeSingle();
    throwIfError(target.error);
    const targetCode = textOrNull((target.data as Row | null)?.phoenix_pharmacy_code);
    throw validationError(targetCode ? `${code} was merged into ${targetCode}. Write ${targetCode}.` : `${code} was merged into another pharmacy.`);
  }
  if (found.active === false) throw validationError(`${code} is no longer active on the direct-order desk.`);

  // The same pharmacy linked to other customers waits for the same code, so it reaches every one of them that
  // is still waiting — never one that already holds a code.
  const stamp = { sato_code: code, direct_order_pharmacy_id: String(found.id), sato_code_by_hr_id: viewer.hrId, sato_code_at: new Date().toISOString() };
  const update = await supabase.from(LINKS).update(stamp).eq("id", linkId);
  throwIfError(update.error);
  const shared = await supabase.from(LINKS).update(stamp).eq("pharmacy_key", String(link.pharmacy_key)).eq("direct_order", true).is("sato_code", null).is("removed_at", null);
  throwIfError(shared.error);
  return { satoCode: code };
}

// ── The System Administrator changes or removes ───────────────────────────────────────────────

export async function administerCustomerPotential(
  viewer: PhoenixCrmViewer,
  raw: { seatId: unknown; test: unknown; customerId: unknown; action: unknown; family?: unknown; rxPerMonth?: unknown; linkId?: unknown },
): Promise<{ done: string }> {
  const { seat, isTest } = territoryForView(viewer, raw.seatId, readTestFlag(raw.test));
  if (!canOverrideDecision(viewer, isTest)) throw forbiddenError("Only the System Administrator changes or removes what a rep saved here.");
  const customerId = customerIdOf(raw.customerId);
  await readCustomer(seat, isTest, customerId);
  const supabase = getSupabaseAdmin();
  const now = new Date().toISOString();

  if (raw.action === "remove_pharmacy") {
    const linkId = typeof raw.linkId === "string" ? raw.linkId.trim() : "";
    if (!isUuid(linkId)) throw validationError("Choose a pharmacy.");
    const { data, error } = await supabase
      .from(LINKS)
      .update({ removed_at: now, removed_by_hr_id: viewer.hrId })
      .eq("id", linkId)
      .eq("customer_id", customerId)
      .is("removed_at", null)
      .select("id");
    throwIfError(error);
    if (!data || data.length === 0) throw notFoundError("This pharmacy is no longer linked here. Reload the page.");
    return { done: "removed" };
  }

  const family = String(raw.family ?? "").trim();
  if (!family) throw validationError("Choose a product.");
  if (raw.action === "clear_potential") {
    const { error } = await supabase.from(POTENTIALS).delete().eq("customer_id", customerId).eq("product_family", family);
    throwIfError(error);
    return { done: "cleared" };
  }
  if (raw.action === "set_potential") {
    const text = String(raw.rxPerMonth ?? "").trim();
    if (!/^\d{1,4}$/.test(text) || Number(text) > POTENTIAL_RX_MAX) throw validationError(`Write a whole number of prescriptions from 0 to ${POTENTIAL_RX_MAX.toLocaleString("en-US")}.`);
    const families = await lineProductsByFamily(seat.lineName);
    const existing = await supabase.from(POTENTIALS).select("id").eq("customer_id", customerId).eq("product_family", family).maybeSingle();
    throwIfError(existing.error);
    if (existing.data) {
      const { error } = await supabase
        .from(POTENTIALS)
        .update({ rx_per_month: Number(text), changed_by_hr_id: viewer.hrId, changed_at: now })
        .eq("id", String((existing.data as Row).id));
      throwIfError(error);
      return { done: "changed" };
    }
    if (!families.some((entry) => entry.family === family)) throw validationError("This product is not on the line. Reload the page.");
    const { error } = await supabase.from(POTENTIALS).insert({
      customer_id: customerId,
      seat_id: seat.seatId,
      line_code: seat.lineCode,
      product_family: family,
      rx_per_month: Number(text),
      is_test: isTest,
      entered_by_hr_id: viewer.hrId,
    });
    throwIfError(error);
    return { done: "saved" };
  }
  throw validationError("Choose what to change.");
}
