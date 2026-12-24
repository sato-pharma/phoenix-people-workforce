import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";

import { DIRECT_ORDER_FIELD_EVIDENCE_GAP_LABELS, directOrderFieldEvidenceGap } from "../src/lib/direct-orders/field-evidence-gap.ts";
import { resolveDirectOrderPharmacyValidationBadge } from "../src/lib/direct-orders/pharmacy-validation-badge.ts";
import { loadDirectOrderVenueFieldEvidence, loadDirectOrderVenueFieldEvidenceBatch } from "../src/lib/direct-orders/pharmacy-validation.ts";
import { confirmDirectOrderPharmacyOnRecord } from "../src/lib/direct-orders/service.ts";
import {
  automaticVenueDecisionLabel,
  crmListAnswersVenue,
  provenRecordCode,
  provenRecordCodes,
  VENUE_VALIDATED_IN_CRM_NOTE,
  VENUE_VALIDATED_IN_MARKETING_NOTE,
  VENUE_VALIDATED_ON_CODE_NOTE,
  venueWaitsForItsRecord,
} from "../src/lib/direct-orders/venue-record-validation.ts";
import { validateDirectOrderVenuesOnRecord } from "../src/lib/direct-orders/venue-record-validation-service.ts";
import { loadDirectOrderVenueValidationPhotos } from "../src/lib/direct-orders/venue-validation-photos.ts";
import { syncMarketingCustomersToDirectOrders } from "../src/lib/marketing-requests/direct-order-venue-sync.ts";
import { decideAddressPin, sheetRowCanBePinned, type SheetPharmacy } from "../src/lib/venues/distributor-address-pin.ts";
import { loadDistributorAddressPins, refreshDistributorAddressPins, type PinLookups } from "../src/lib/venues/distributor-address-pin-service.ts";
import { withPostgrestStandIn, writesTo, writtenRow, type Row, type Seen, type StandIn } from "./support/postgrest-stand-in.ts";

/**
 * A customer validated anywhere in Phoenix is validated in Direct Orders too, and a pharmacy with a
 * recognised Ibn Sina or POS code and a location needs no photo (owner, 2026-12-15: "to be placed once is
 * enough" and "if a pharmacy have a location and have a distributor code in pharma overseas or Ibn Sina,
 * then this pharmacy is validated. but have a location").
 */

const SHOP = { lat: 31.2158, lon: 29.9555 };
const CONTACT = 97003;
const IBN_SINA = 17;
const PHARMA_OVERSEAS = 19;
const ADDRESS = "12 شارع بورسعيد سبورتنج";

const venue = (over: Row = {}): Row => ({
  id: "venue-1", phoenix_pharmacy_code: "DOP-000900", pharmacy_name: "صيدلية شوكت", venue_type: "pharmacy", brick_id: "BR-1", area_code: "AL1", region_code: "AL",
  doctor_name: null, crm_contact_id: null, created_by_hr_id: "REP-9", active: true, merged_into_pharmacy_id: null, verification_status: "pending_review",
  verified_by_hr_id: null, verified_at: null, hold_release_ground: null, entry_source: "manual", trust_state: "provisional", contested_code_claims: [],
  record_latitude: null, record_longitude: null, record_address: null, record_location_source: null, record_located_at: null, created_at: "2026-12-01T10:00:00+00:00", ...over,
});
const nursery = (over: Row = {}): Row => venue({ pharmacy_name: "حضانة الخطلي", venue_type: "nursery", crm_contact_id: CONTACT, doctor_name: "امير الخطلي", ...over });
const venueCode = (over: Row = {}): Row => ({ pharmacy_id: "venue-1", distributor_code: "IS", customer_code: "4471", mapped_brick_id: "BR-1", ...over });
const claim = (over: Row = {}): Row => ({
  id: "claim-1", pharmacy_id: "venue-1", status: "pending", validation_route: "field", decided_by_hr_id: null, decision_notes: null, storage_path: "venue-1/claim-1.jpg",
  captured_at: "2026-12-10T10:00:00+00:00", captured_latitude: SHOP.lat, captured_longitude: SHOP.lon, ...over,
});
const crmCustomer = (over: Row = {}): Row => ({ id: "crm-1", status: "active", list_type: "PM", is_test: false, own_contact_crm_id: null, reference_contact_crm_id: CONTACT, ...over });
const crmPlace = (over: Row = {}): Row => ({
  id: "place-1", customer_id: "crm-1", status: "active", is_test: false, retired_at: null, lat: SHOP.lat, lon: SHOP.lon, accuracy_meters: 9, address: "سبورتنج", area_name: null,
  captured_at: "2026-11-20T18:00:00+00:00", created_by_hr_id: "REP-2", photo_path: "seat/place-1.jpg", photo_lat: SHOP.lat, photo_lon: SHOP.lon, photo_accuracy_meters: 12,
  photo_captured_at: "2026-11-20T18:00:05+00:00", ...over,
});
const marketingPharmacy = (over: Row = {}): Row => ({
  id: "mp-1", pharmacy_code: "MKT-PH-1", display_name: "صيدلية شوكت", active: true, merged_into_pharmacy_id: null, validation_status: "system_validated", evidence_status: "pending",
  venue_type: "pharmacy", area_id: 5, captured_latitude: SHOP.lat, captured_longitude: SHOP.lon, captured_address: "سبورتنج، الإسكندرية", captured_at: "2026-12-02T10:00:00+00:00", ...over,
});
const marketingCode = (over: Row = {}): Row => ({
  id: "mc-1", pharmacy_id: "mp-1", distributor_id: IBN_SINA, normalized_pharmacy_code: "4471", reference_status: "matched", master_match_kind: "exact", active: true,
  mapped_distributor_code: "IS", mapped_customer_code: "4471", mapped_brick_id: "BR-1", mapped_area_code: "AL1", mapped_region_code: "AL", ...over,
});

type Tables = Record<string, Row[]>;
/** Its own copy of every row: a pass writes into them, and the next case starts from what it was given. */
const world = (over: Tables = {}): StandIn => ({
  storage: (seen: Seen) => (seen.target.includes("/object/sign/") ? { body: { signedURL: "/object/sign/photo?token=t" }, status: 200 } : { body: { Id: "object-1", Key: seen.target }, status: 200 }),
  tables: {
    direct_order_pharmacies: [venue()],
    direct_order_pharmacy_distributor_codes: [],
    direct_order_pharmacy_validations: [],
    distributor_address_pins: [],
    geo_locations: [{ id: "geo-1", source_key: "BR-1", source_type: "brick_centroid", geocode_status: "success", latitude: 31.216, longitude: 29.957 }],
    source_of_sales_bricks: [{ brick_id: "BR-1", brick_name: "سبورتنج" }],
    source_of_sales_customer_map: [{ id: 1, active: true, distributor_code: "IS", customer_code: "4471", customer_name: "شوكت", address: ADDRESS, brick_id: "BR-1", area_code: "AL1", region_code: "AL" }],
    ...structuredClone(over),
  },
});

/** The evidence somebody captured or decided: everything but the audit trail. */
const dataWrites = (seen: Seen[]) => seen.filter((entry) => entry.kind === "write" && entry.table !== "audit_logs" && entry.table !== "app_error_events");
const never: PinLookups = {
  address: () => { throw new Error("Google was asked"); },
  listings: () => { throw new Error("Google was asked"); },
  place: () => { throw new Error("Google was asked"); },
};
const LISTING = { lat: SHOP.lat, lng: SHOP.lon, name: "صيدلية شوكت", placeId: "place-google-1" };
const google = (over: Partial<PinLookups> = {}): PinLookups => ({
  address: async () => ({ lat: 31.2163, lng: 29.9557, status: "found" }),
  listings: async () => [LISTING],
  place: async () => ({ lat: 31.2171, lng: 29.9561, status: "found" }),
  ...over,
});

type Found = { outcomes: Awaited<ReturnType<typeof validateDirectOrderVenuesOnRecord>>; seen: Seen[]; tables: Tables };
async function pass(over: Tables, check: (found: Found) => void | Promise<void>, options: Parameters<typeof validateDirectOrderVenuesOnRecord>[0] = { lookups: never }) {
  const standIn = world(over);
  await withPostgrestStandIn(standIn, async (seen) => {
    const outcomes = await validateDirectOrderVenuesOnRecord(options);
    await check({ outcomes, seen, tables: standIn.tables });
  });
}

function theRule() {
  const waiting = { active: true, distributorCodes: [], holdReleaseGround: null, mergedIntoPharmacyId: null, pharmacyName: "صيدلية شوكت", verificationStatus: "pending_review" };
  assert.equal(venueWaitsForItsRecord(waiting, []), true);
  assert.equal(venueWaitsForItsRecord({ ...waiting, verificationStatus: "rejected" }, []), false, "a venue a person refused is never brought back");
  assert.equal(venueWaitsForItsRecord({ ...waiting, holdReleaseGround: "kept_held" }, []), false, "nor one a person ruled held");
  assert.equal(venueWaitsForItsRecord({ ...waiting, active: false }, []), false);
  assert.equal(venueWaitsForItsRecord({ ...waiting, mergedIntoPharmacyId: "other" }, []), false);
  assert.equal(venueWaitsForItsRecord({ ...waiting, pharmacyName: "مخزن ادوية النور" }, []), false, "a wholesaler is never a venue");
  assert.equal(venueWaitsForItsRecord(waiting, [claim({ decision_notes: "The photo is of another shop.", status: "rejected" }) as never]), false, "evidence a person refused keeps it waiting");
  assert.equal(venueWaitsForItsRecord(waiting, [claim({ decision_notes: "Duplicate of an older claim.", status: "rejected" }) as never]), true, "a claim refused only as a duplicate does not");

  assert.equal(crmListAnswersVenue("nursery", "PM"), true);
  assert.equal(crmListAnswersVenue("pharmacy", "PM"), false, "a doctor's clinic is never taken for a pharmacy");
  assert.equal(crmListAnswersVenue("pharmacy", "Pharmacy"), true);
  assert.equal(crmListAnswersVenue("nursery", "Pharmacy"), false);

  const held = (over: Record<string, unknown> = {}) => [{ customerCode: "4471", distributorCode: "IS", mappedBrickId: "BR-1", ownedByOtherPharmacyId: null, ...over }];
  assert.deepEqual(provenRecordCode("BR-1", held()), { customerCode: "4471", distributorCode: "IS" });
  assert.deepEqual(provenRecordCode("BR-1", held({ distributorCode: "PS" })), { customerCode: "4471", distributorCode: "PS" }, "Pharma Overseas counts the same");
  assert.equal(provenRecordCode("BR-2", held()), null, "a code of another brick proves nothing");
  assert.equal(provenRecordCode("BR-1", held({ mappedBrickId: null })), null, "nor one the sales master does not hold");
  assert.equal(provenRecordCode("BR-1", held({ ownedByOtherPharmacyId: "venue-2" })), null, "nor one another venue has");
  assert.equal(provenRecordCode("BR-1", held({ distributorCode: "EG" })), null, "nor another distributor's: he named these two");

  const [ibnSina] = held();
  const [overseas] = held({ customerCode: "0001582952", distributorCode: "PS" });
  assert.deepEqual(provenRecordCodes("BR-1", [overseas, ibnSina]).map((code) => code.distributorCode), ["PS", "IS"], "each code it carries is recognised by itself");
  assert.deepEqual(provenRecordCodes("BR-1", [{ ...overseas, mappedBrickId: "BR-2" }, ibnSina]).map((code) => code.distributorCode), ["IS"], "and one of another brick is left out");
}

/** The approval window names no reviewer nobody had, and says when a location was not captured. */
async function theWords() {
  const decided = (over: Record<string, unknown>) =>
    resolveDirectOrderPharmacyValidationBadge(
      { entrySource: "manual", verificationStatus: "verified", verifiedAt: null, verifiedByHrId: null },
      { decidedAt: "2026-12-15T18:00:00Z", decidedByHrId: null, decisionNotes: null, status: "approved_new", validationRoute: "field", ...over } as never,
      () => "Mona Adel",
    );
  const inCrm = decided({ decisionNotes: VENUE_VALIDATED_IN_CRM_NOTE });
  assert.equal(inCrm?.isHuman, false, "nobody decided it, so no reviewer is claimed");
  assert.equal(inCrm?.method, "validated in Phoenix CRM");
  assert.equal(decided({ decisionNotes: "Validated automatically from the Marketing customer validation (owner rule, 2026-10-21)." })?.method, "validated in Marketing");
  assert.equal(decided({ decisionNotes: VENUE_VALIDATED_ON_CODE_NOTE, status: "matched_existing" })?.method, "its code and location are on file");
  assert.deepEqual([decided({ decidedByHrId: "B-9" })?.isHuman, decided({ decidedByHrId: "B-9" })?.method], [true, "field capture"], "a person's decision still names the person and the route");
  assert.equal(automaticVenueDecisionLabel(VENUE_VALIDATED_IN_MARKETING_NOTE), "Automatic — validated in Marketing");

  const gap = (recordLocationSource: string | null, over: Record<string, unknown> = {}) =>
    directOrderFieldEvidenceGap({ entrySource: "catalogue", hasFieldCapture: false, recordLocationSource, validatedByInvoice: false, ...over });
  assert.equal(gap("distributor_address"), "sheet_address");
  assert.equal(gap("marketing"), "location_on_file");
  assert.equal(gap("phoenix_crm"), "location_on_file");
  assert.equal(gap(null), "catalogue");
  assert.equal(gap("marketing", { validatedByInvoice: true }), "invoice", "the invoice is still said first");
  assert.equal(gap("marketing", { hasFieldCapture: true }), null, "somebody stood there: no line");
  assert.doesNotMatch(Object.values(DIRECT_ORDER_FIELD_EVIDENCE_GAP_LABELS).join(" "), /visit|CRM/i, "no line says a location came from a visit");

  const located = venue({ record_address: ADDRESS, record_latitude: SHOP.lat, record_located_at: "2026-12-15T10:00:00+00:00", record_location_source: "distributor_address", record_longitude: SHOP.lon, verification_status: "verified" });
  await withPostgrestStandIn(world({ direct_order_pharmacies: [located] }), async (seen) => {
    assert.equal((await loadDirectOrderVenueFieldEvidence("venue-1")).recordLocationSource, "distributor_address");
    assert.equal((await loadDirectOrderVenueFieldEvidenceBatch(["venue-1"])).get("venue-1")?.recordLocationSource, "distributor_address", "the desk reads the same");
    for (const entry of seen.filter((read) => read.table === "direct_order_pharmacies")) {
      assert.match(String(entry.params.get("select")), /record_location_source/, "both loaders ask for the column: the stand-in answers whole rows, the database does not");
    }
    const cards = await loadDirectOrderVenueValidationPhotos("venue-1");
    assert.deepEqual(cards.map((card) => [card.source, card.photoUrl, card.photoLatitude]), [["venue_location", null, SHOP.lat]], "an approver can open the location on the map");
    assert.ok(cards[0].details.some((row) => /address in the distributor's sheet/.test(row.value)), "and is told where it came from");
  });
  await theLocationCardBesideAPhoto();
  await withPostgrestStandIn(world({
    direct_order_pharmacies: [venue({ verification_status: "verified" })],
    direct_order_pharmacy_validations: [claim({ decided_at: "2026-12-15T18:00:00Z", decision_notes: VENUE_VALIDATED_IN_CRM_NOTE, status: "approved_new" })],
  }), async () => {
    const [card] = await loadDirectOrderVenueValidationPhotos("venue-1");
    assert.equal(card.details.find((row) => row.label === "Decided by")?.value, "Automatic — validated in Phoenix CRM");
  });
}

/**
 * The location card says only what it knows. On 2026-12-15 it told the approver of a Marketing pharmacy that
 * "No photo was taken with this location", right under the photo taken there.
 */
async function theLocationCardBesideAPhoto() {
  const sources = async (over: Tables, check?: (cards: Awaited<ReturnType<typeof loadDirectOrderVenueValidationPhotos>>) => void) => {
    let found: string[] = [];
    await withPostgrestStandIn(world({
      direct_order_pharmacies: [venue({ record_latitude: SHOP.lat, record_location_source: "marketing", record_longitude: SHOP.lon, verification_status: "verified" })],
      direct_order_pharmacy_distributor_codes: [venueCode()],
      marketing_pharmacies: [marketingPharmacy()],
      marketing_pharmacy_distributor_codes: [marketingCode()],
      ...over,
    }), async () => {
      const cards = await loadDirectOrderVenueValidationPhotos("venue-1");
      check?.(cards);
      found = cards.map((card) => `${card.source}${card.photoUrl ? " with its photo" : ""}`);
    });
    return found;
  };
  const photo = (over: Row = {}): Row => ({
    captured_at: "2026-12-02T10:00:05+00:00", captured_latitude: SHOP.lat + 0.0002, captured_longitude: SHOP.lon, created_at: "2026-12-02T10:00:05+00:00", entity_id: "mp-1",
    entity_type: "pharmacy", evidence_type: "location_photo", id: "file-1", storage_bucket: "marketing-evidence", storage_path: "pharmacy/photo.jpg", ...over,
  });
  assert.deepEqual(await sources({ marketing_evidence_files: [photo()] }), ["marketing_pharmacy with its photo"], "the photo taken there is the card; the same place is not shown twice");
  assert.deepEqual(
    await sources({ marketing_evidence_files: [photo()], marketing_pharmacy_distributor_codes: [marketingCode({ mapped_brick_id: null, mapped_customer_code: null, mapped_distributor_code: null, master_match_kind: "ambiguous" })] }),
    ["marketing_pharmacy with its photo"],
    "also when the sales master holds its code in two books and Marketing mapped neither",
  );
  assert.deepEqual(
    await sources({ marketing_evidence_files: [photo()], marketing_pharmacies: [marketingPharmacy({ captured_latitude: SHOP.lat + 0.01 })], marketing_pharmacy_distributor_codes: [marketingCode({ mapped_customer_code: null, mapped_distributor_code: null })] }),
    ["venue_location"],
    "a pharmacy that only shares the code, at another point, is not taken for this one",
  );
  assert.deepEqual(await sources({ marketing_evidence_files: [photo({ captured_latitude: SHOP.lat + 0.01 })] }), ["marketing_pharmacy with its photo", "venue_location"], "a photo taken a kilometre away does not hide where the venue stands");
  assert.deepEqual(await sources({ marketing_evidence_files: [] }, (cards) => {
    const location = cards.find((card) => card.source === "venue_location");
    assert.ok(location && !location.details.some((row) => /photo/i.test(`${row.label} ${row.value}`)), "the location card makes no claim about photos");
  }), ["marketing_pharmacy", "venue_location"], "with no photo, the approver can still open the place on the map");
  assert.doesNotMatch(readFileSync(new URL("../src/components/approvals-hub/direct-order-venue-validation-photos.tsx", import.meta.url), "utf8"), /No photo was taken/, "nor does the box beside it");
}

/** Ground 1: the customer is already validated, with a photo and a location. */
async function validatedByItsCustomer() {
  const inCrm: Tables = { direct_order_pharmacies: [nursery()], phoenix_crm_customers: [crmCustomer()], phoenix_crm_places: [crmPlace()] };
  await pass(inCrm, async ({ outcomes, seen, tables }) => {
    assert.deepEqual(outcomes.map((row) => [row.venueId, row.ground, row.locationFrom]), [["venue-1", "customer", "phoenix_crm"]]);
    assert.equal(tables.direct_order_pharmacies[0].verification_status, "verified", "placed once is enough");
    assert.equal(tables.direct_order_pharmacies[0].verified_by_hr_id ?? null, null, "and nobody's name is put on it");
    const [proof] = tables.direct_order_pharmacy_validations;
    assert.deepEqual([proof.status, proof.decision_notes, proof.decided_by_hr_id ?? null], ["approved_new", VENUE_VALIDATED_IN_CRM_NOTE, null]);
    assert.deepEqual([proof.captured_latitude, proof.requested_by_hr_id, proof.captured_at], [SHOP.lat, "REP-2", "2026-11-20T18:00:00+00:00"], "his location, when it was taken and by whom");
    assert.equal(proof.storage_path, `venue-1/${String(proof.id)}.jpg`);
    assert.ok(seen.some((entry) => entry.kind === "storage" && entry.method === "POST" && entry.target.endsWith(String(proof.storage_path))), "his photo is copied where the approver's window reads it");
    const proofAt = seen.findIndex((entry) => entry.kind === "write" && entry.table === "direct_order_pharmacy_validations");
    const confirmAt = seen.findIndex((entry) => entry.kind === "write" && entry.table === "direct_order_pharmacies" && writtenRow(entry).verification_status === "verified");
    assert.ok(proofAt >= 0 && proofAt < confirmAt, "the proof is on file before the venue is confirmed");
    assert.ok(seen.some((entry) => entry.table === "direct_order_requests" && entry.params.get("status") === "eq.held"), "through the one door that also lets its held orders in");
    const before = dataWrites(seen).length;
    assert.deepEqual(await validateDirectOrderVenuesOnRecord({ lookups: never }), [], "a second pass finds nothing to do");
    assert.equal(dataWrites(seen).length, before);
  });
  await pass(inCrm, ({ outcomes, seen }) => {
    assert.equal(outcomes.length, 1);
    assert.equal(seen.filter((entry) => entry.kind === "write" || (entry.kind === "storage" && entry.method !== "GET")).length, 0, "a dry run writes nothing at all");
  }, { dryRun: true, lookups: never });
  await pass({ ...inCrm, direct_order_pharmacy_validations: [claim(), claim({ id: "claim-2", validation_route: "invoice" })] }, ({ tables }) => {
    const status = (id: string) => tables.direct_order_pharmacy_validations.find((row) => row.id === id)?.status;
    assert.equal(status("claim-1"), "approved_new", "the photo a rep sent meanwhile leaves the desk with its venue");
    assert.equal(status("claim-2"), "pending", "an invoice stays the desk's to read");
  });

  const photo = { captured_at: "2026-12-02T10:00:05+00:00", created_at: "2026-12-02T10:00:05+00:00", entity_id: "cust-1", entity_type: "customer", evidence_type: "location_photo", storage_bucket: "marketing-evidence", storage_path: "customer/photo.jpg" };
  const inMarketing = (customer: Row = {}): Tables => ({
    direct_order_pharmacies: [nursery()],
    marketing_customers: [{ id: "cust-1", active: true, captured_at: "2026-12-02T10:00:00+00:00", captured_latitude: SHOP.lat, captured_longitude: SHOP.lon, created_by_hr_id: "REP-3", evidence_status: "complete", merged_into_customer_id: null, phoenix_crm_customer_id: "crm-1", validation_status: "system_validated", ...customer }],
    marketing_evidence_files: [photo],
    phoenix_crm_customers: [crmCustomer()],
  });
  await pass(inMarketing(), ({ outcomes, seen, tables }) => {
    assert.deepEqual(outcomes.map((row) => [row.ground, row.locationFrom]), [["customer", "marketing"]]);
    const [proof] = tables.direct_order_pharmacy_validations;
    assert.deepEqual([proof.storage_bucket, proof.storage_path, proof.decision_notes], ["marketing-evidence", "customer/photo.jpg", VENUE_VALIDATED_IN_MARKETING_NOTE], "the very photo, pointed at");
    assert.equal(seen.filter((entry) => entry.kind === "storage").length, 0, "and not copied");
  });

  const waits = (label: string, over: Tables) => pass(over, ({ outcomes, seen, tables }) => {
    assert.deepEqual(outcomes, [], label);
    assert.equal(tables.direct_order_pharmacies[0].verification_status, over.direct_order_pharmacies?.[0].verification_status ?? "pending_review", label);
    assert.equal(dataWrites(seen).length, 0, `${label}: nothing is written`);
  });
  await waits("a doctor with a location and no photo", { ...inCrm, phoenix_crm_places: [crmPlace({ photo_path: null })] });
  await waits("a doctor not validated yet", { ...inCrm, phoenix_crm_customers: [crmCustomer({ status: "pending" })] });
  await waits("a place taken away", { ...inCrm, phoenix_crm_places: [crmPlace({ retired_at: "2026-12-01T10:00:00+00:00" })] });
  await waits("a test customer", { ...inCrm, phoenix_crm_customers: [crmCustomer({ is_test: true })] });
  await waits("a doctor's clinic named on a pharmacy", { ...inCrm, direct_order_pharmacies: [venue({ crm_contact_id: CONTACT })] });
  await waits("another doctor", { ...inCrm, direct_order_pharmacies: [nursery({ crm_contact_id: 11 })] });
  await waits("a clinic in another city", { ...inCrm, phoenix_crm_places: [crmPlace({ lat: 30.05, lon: 31.23 })] });
  await waits("a venue a person ruled held", { ...inCrm, direct_order_pharmacies: [nursery({ hold_release_ground: "kept_held" })] });
  await waits("a venue a person refused", { ...inCrm, direct_order_pharmacies: [nursery({ verification_status: "rejected" })] });
  await waits("a Marketing customer not validated", inMarketing({ validation_status: "pending" }));
  await waits("a Marketing customer merged away", inMarketing({ merged_into_customer_id: "cust-2" }));
}

/** Ground 2: an Ibn Sina or POS code the sales master holds, and a location from anywhere. */
async function validatedByItsCode() {
  const coded: Tables = { direct_order_pharmacy_distributor_codes: [venueCode()] };
  await pass({ ...coded, marketing_pharmacies: [marketingPharmacy()], marketing_pharmacy_distributor_codes: [marketingCode()] }, ({ outcomes, tables }) => {
    assert.deepEqual(outcomes.map((row) => [row.ground, row.locationFrom]), [["code", "marketing"]]);
    const [row] = tables.direct_order_pharmacies;
    assert.deepEqual([row.verification_status, row.trust_state, row.record_location_source, row.record_latitude], ["verified", "trusted", "marketing", SHOP.lat]);
    assert.equal(tables.direct_order_pharmacy_validations.length, 0, "nobody photographed it, so no claim says somebody did");
    assert.deepEqual([row.brick_id, row.area_code], ["BR-1", "AL1"], "and it is never moved to another area");
  });
  await pass({ ...coded, direct_order_pharmacy_validations: [claim()] }, ({ outcomes, tables }) => {
    assert.deepEqual(outcomes.map((row) => [row.ground, row.locationFrom]), [["code", "direct_orders"]], "the rep's own location is enough with the code");
    assert.deepEqual(
      [tables.direct_order_pharmacy_validations[0].status, tables.direct_order_pharmacy_validations[0].matched_customer_code],
      ["matched_existing", "4471"],
    );
    assert.equal(tables.direct_order_pharmacies[0].record_location_source, null, "his own capture is the location; nothing is copied beside it");
  });

  const unplaced = (label: string, over: Tables, options: Parameters<typeof validateDirectOrderVenuesOnRecord>[0] = { lookups: never }) =>
    pass({ ...coded, ...over }, ({ outcomes, seen, tables }) => {
      assert.deepEqual(outcomes, [], label);
      assert.equal(tables.direct_order_pharmacies[0].verification_status, "pending_review", label);
      assert.equal(writesTo(seen, "direct_order_pharmacies").length, 0, `${label}: the venue is not touched`);
    }, options);
  await unplaced("a code with no location anywhere: he said it must have one", {});
  const placed: Tables = { marketing_pharmacies: [marketingPharmacy()], marketing_pharmacy_distributor_codes: [marketingCode()] };
  await unplaced("a location with no code", { ...placed, direct_order_pharmacy_distributor_codes: [] });
  await unplaced("a code of another brick", { ...placed, direct_order_pharmacy_distributor_codes: [venueCode({ mapped_brick_id: "BR-2" })] });
  await unplaced("a code the sales master does not hold", { ...placed, direct_order_pharmacy_distributor_codes: [venueCode({ mapped_brick_id: null })] });
  await unplaced("a code another venue holds, with its zeros", { ...placed, direct_order_pharmacy_distributor_codes: [venueCode(), venueCode({ customer_code: "0000004471", pharmacy_id: "venue-2" })] });
  await unplaced("a location in another city", { ...placed, marketing_pharmacies: [marketingPharmacy({ captured_latitude: 30.05, captured_longitude: 31.23 })] });
  await unplaced("the only location is the sheet's, and this run may not ask for one", {}, { lookups: never, maxPinLookups: 0 });
  // 🔴 What Marketing alone reads (24 Dec 2026) never reaches Direct Orders second hand, whichever code the venue holds:
  // the Marketing pharmacy was placed under its Ibn Sina code, and the venue asks by its POS code.
  const byPos: Tables = {
    direct_order_pharmacy_distributor_codes: [venueCode({ customer_code: "0001582952", distributor_code: "PS" })],
    marketing_pharmacy_distributor_codes: [marketingCode(), marketingCode({ distributor_id: PHARMA_OVERSEAS, id: "mc-2", normalized_pharmacy_code: "0001582952" })],
  };
  await pass({ ...byPos, marketing_pharmacies: [marketingPharmacy({ location_source: "direct_orders" })] }, ({ outcomes }) => assert.equal(outcomes.length, 1, "a place somebody stood at does"));
  for (const source of ["shop_point", "customer_potential", "distributor_address"]) {
    await unplaced(`a Marketing pharmacy placed from ${source}`, { ...byPos, marketing_pharmacies: [marketingPharmacy({ location_source: source })] });
  }

  // Ground 2 with nobody's location: the sheet's own address, when two answers agree.
  await pass(coded, ({ outcomes, tables }) => {
    assert.deepEqual(outcomes.map((row) => [row.ground, row.locationFrom]), [["code", "distributor_address"]]);
    const [row] = tables.direct_order_pharmacies;
    assert.deepEqual([row.verification_status, row.record_location_source, row.record_latitude, row.record_address], ["verified", "distributor_address", SHOP.lat, ADDRESS]);
    assert.equal(tables.distributor_address_pins[0].verdict, "pinned");
  }, { lookups: google(), maxPinLookups: 1 });
  await unplaced("an address that leads somewhere else is no accurate location", {}, { lookups: google({ address: async () => ({ lat: 31.23, lng: 29.97, status: "found" }) }), maxPinLookups: 1 });

  // A pharmacy already validated only gains its location; its validation is not written again.
  await pass({ ...coded, ...placed, direct_order_pharmacies: [venue({ verification_status: "verified", verified_by_hr_id: "B-10" })] }, ({ outcomes, seen, tables }) => {
    assert.deepEqual(outcomes.map((row) => [row.ground, row.locationFrom]), [["location", "marketing"]]);
    assert.equal(tables.direct_order_pharmacies[0].verified_by_hr_id, "B-10");
    assert.equal(writesTo(seen, "direct_order_pharmacies").length, 1);
    assert.equal("verification_status" in writtenRow(writesTo(seen, "direct_order_pharmacies")[0]), false);
  });

  // Two recognised codes, and its place is on file under the second alone (DOP-000114, 2026-12-15).
  const twoCodes: Tables = { ...placed, direct_order_pharmacy_distributor_codes: [venueCode({ customer_code: "0001582952", distributor_code: "PS" }), venueCode()] };
  await pass(twoCodes, ({ outcomes, tables }) => {
    assert.deepEqual(outcomes.map((row) => [row.ground, row.locationFrom]), [["code", "marketing"]], "every code it carries is searched, not only the first");
    assert.deepEqual([tables.direct_order_pharmacies[0].record_latitude, tables.direct_order_pharmacies[0].trusted_reason], [SHOP.lat, "Recognised code PS/0001582952"]);
  });
  await unplaced("a second code of another brick lends it no location", { ...twoCodes, direct_order_pharmacy_distributor_codes: [venueCode({ customer_code: "0001582952", distributor_code: "PS" }), venueCode({ mapped_brick_id: "BR-2" })] });
  await unplaced("two codes whose records stand two kilometres apart: nobody knows which is the shop", {
    ...twoCodes,
    marketing_pharmacies: [marketingPharmacy(), marketingPharmacy({ captured_latitude: SHOP.lat + 0.02, id: "mp-2" })],
    marketing_pharmacy_distributor_codes: [marketingCode(), marketingCode({ distributor_id: PHARMA_OVERSEAS, id: "mc-2", normalized_pharmacy_code: "0001582952", pharmacy_id: "mp-2" })],
  });
}

/** The door reads the proof again itself, so no caller can open it with nothing on file. */
async function theDoor() {
  const refused = async (label: string, over: Tables, pattern: RegExp) => {
    const standIn = world(over);
    await withPostgrestStandIn(standIn, async (seen) => {
      await assert.rejects(confirmDirectOrderPharmacyOnRecord("venue-1"), pattern, label);
      assert.equal(dataWrites(seen).length, 0, label);
    });
  };
  await refused("nothing on file", {}, /Nothing on file/);
  await refused("a code and no location", { direct_order_pharmacy_distributor_codes: [venueCode()] }, /Nothing on file/);
  await refused("a photo a person still has to read", { direct_order_pharmacy_validations: [claim()] }, /Nothing on file/);
  await refused("a claim that only says the words", { direct_order_pharmacy_validations: [claim({ decision_notes: VENUE_VALIDATED_IN_CRM_NOTE, status: "approved_new", storage_path: null })] }, /Nothing on file/);
  await refused("a venue refused meanwhile", { direct_order_pharmacies: [venue({ verification_status: "rejected" })] }, /not waiting/);
}

/** The sheet's address: accurate or nothing. */
async function theAddressPin() {
  const sheet: SheetPharmacy = { address: ADDRESS, brickCentre: { latitude: 31.216, longitude: 29.957 }, brickId: "BR-1", brickName: "سبورتنج", customerCode: "4471", distributorCode: "IS", name: "شوكت" };
  const near = { lat: 31.2163, lng: 29.9557 };
  assert.equal(decideAddressPin({ addressPoint: near, listings: [LISTING], sheet })?.verdict, "pinned");
  assert.equal(decideAddressPin({ addressPoint: { lat: 31.2203, lng: 29.9555 }, listings: [LISTING], sheet })?.verdict, "address_elsewhere", "500 m apart is not one accurate answer");
  assert.equal(decideAddressPin({ addressPoint: null, listings: [LISTING], sheet })?.verdict, "address_not_found");
  assert.equal(decideAddressPin({ addressPoint: near, listings: [], sheet })?.verdict, "no_listing");
  assert.equal(decideAddressPin({ addressPoint: near, listings: [LISTING, { ...LISTING, lat: 31.217, placeId: "place-google-2" }], sheet })?.verdict, "several_listings", "two shops of one name: nobody guesses");
  assert.equal(decideAddressPin({ addressPoint: near, listings: null, sheet }), null, "Google not answering is no verdict");
  const row = { address: ADDRESS, customerCode: "4471", distributorCode: "IS", name: "شوكت" };
  assert.equal(sheetRowCanBePinned(row), true);
  assert.equal(sheetRowCanBePinned({ ...row, address: "القاهرة" }), false, "a city is no address");
  assert.equal(sheetRowCanBePinned({ ...row, distributorCode: "EG" }), false);
  assert.equal(sheetRowCanBePinned({ ...row, name: "مخزن النور" }), false);

  const customers = [{ customerCode: "0000004471", distributorCode: "IS" }];
  let asked = 0;
  const counting = (over: Partial<PinLookups> = {}) => google({ listings: async () => { asked += 1; return []; }, ...over });
  const kept = world();
  await withPostgrestStandIn(kept, async () => {
    assert.equal((await loadDistributorAddressPins(customers, { lookups: counting(), maxLookups: 1 })).pins.size, 0);
    assert.equal(kept.tables.distributor_address_pins[0].verdict, "no_listing", "a no is kept");
    await loadDistributorAddressPins(customers, { lookups: counting(), maxLookups: 1 });
    assert.equal(asked, 1, "so one pharmacy is asked of Google once");
    kept.tables.source_of_sales_customer_map[0].address = "40 شارع أبو قير سبورتنج";
    const after = await loadDistributorAddressPins(customers, { lookups: google(), maxLookups: 1 });
    assert.equal(after.pins.size, 1, "and again when the sheet corrects its address");
  });
  // هبة يوسف الصديق was looked for in Minya city, found nowhere, and then moved to Mallawi (15 Dec 2026).
  const moved = world();
  asked = 0;
  await withPostgrestStandIn(moved, async () => {
    await loadDistributorAddressPins(customers, { lookups: counting(), maxLookups: 1 });
    moved.tables.source_of_sales_bricks.push({ brick_id: "BR-2", brick_name: "ملاوى" });
    moved.tables.geo_locations.push({ ...moved.tables.geo_locations[0], id: "geo-2", source_key: "BR-2" });
    moved.tables.source_of_sales_customer_map[0].brick_id = "BR-2";
    const after = await loadDistributorAddressPins(customers, { lookups: counting({ listings: async (sheet) => { asked += 1; return sheet.brickId === "BR-2" ? [LISTING] : []; } }), maxLookups: 1 });
    assert.deepEqual([asked, after.pins.size], [2, 1], "a customer moved to another town is looked for again, in that town");
    assert.equal(moved.tables.distributor_address_pins[0].brick_id, "BR-2");
    await loadDistributorAddressPins(customers, { lookups: never, maxLookups: 1 });
  });
  const failed = world();
  await withPostgrestStandIn(failed, async () => {
    await loadDistributorAddressPins(customers, { lookups: google({ address: async () => ({ status: "failed" }) }), maxLookups: 1 });
    assert.equal(failed.tables.distributor_address_pins.length, 0, "a lookup that failed is never kept as an answer");
  });

  // Google's point may be kept 30 days: it is read again, and the venue's copy moves with it.
  const old = { brick_id: "BR-1", customer_code: "4471", distributor_code: "IS", google_place_id: "place-google-1", latitude: SHOP.lat, located_at: "2026-10-01T10:00:00+00:00", longitude: SHOP.lon, sheet_address: ADDRESS, sheet_name: "شوكت", verdict: "pinned" };
  const copy = { record_latitude: SHOP.lat, record_location_source: "distributor_address", record_longitude: SHOP.lon, verification_status: "verified" };
  const aged = world({ direct_order_pharmacies: [venue(copy), venue({ ...copy, id: "venue-2", record_location_source: "marketing" })], distributor_address_pins: [{ ...old }] });
  await withPostgrestStandIn(aged, async () => {
    assert.deepEqual(await refreshDistributorAddressPins({ limit: 5, lookups: google() }), { gone: 0, refreshed: 1 });
    assert.deepEqual([aged.tables.distributor_address_pins[0].latitude, aged.tables.direct_order_pharmacies[0].record_latitude], [31.2171, 31.2171]);
    assert.equal(aged.tables.direct_order_pharmacies[1].record_latitude, SHOP.lat, "a location somebody took is never moved by Google");
    assert.deepEqual(await refreshDistributorAddressPins({ limit: 5, lookups: never }), { gone: 0, refreshed: 0 }, "a fresh one is left alone");
  });
  // 🔴 Only its copies: a pharmacy the desk pinned on Google's own spot keeps its place when the listing goes.
  const onTheSpot = (id: string, over: Row): Row => marketingPharmacy({ id, ...over });
  const spots = world({ distributor_address_pins: [{ ...old }], marketing_pharmacies: [onTheSpot("copy", { captured_at: null, location_source: "distributor_address" }), onTheSpot("old-copy", { captured_at: null }), onTheSpot("desk", { validation_status: "sfe_validated" })] });
  await withPostgrestStandIn(spots, async () => {
    await refreshDistributorAddressPins({ limit: 5, lookups: google({ listings: async () => [], place: async () => ({ status: "none" }) }) });
  });
  assert.deepEqual(spots.tables.marketing_pharmacies.map((row) => [row.id, row.captured_latitude]), [["copy", null], ["old-copy", null], ["desk", SHOP.lat]]);
  const closed = world({ direct_order_pharmacies: [venue(copy)], distributor_address_pins: [{ ...old }] });
  await withPostgrestStandIn(closed, async () => {
    assert.deepEqual(await refreshDistributorAddressPins({ limit: 5, lookups: google({ listings: async () => [], place: async () => ({ status: "none" }) }) }), { gone: 1, refreshed: 0 });
    assert.deepEqual([closed.tables.direct_order_pharmacies[0].record_location_source, closed.tables.direct_order_pharmacies[0].verification_status], [null, "verified"], "the point goes, and nobody's validation with it");
  });
}

/** A pharmacy Marketing validated on its code and location crosses to Direct Orders without a photo. */
async function acrossFromMarketing() {
  const base = (over: Tables = {}): Tables => ({
    areas: [{ id: 5, code: "AL1" }],
    direct_order_pharmacies: [],
    marketing_customer_pharmacies: [{ id: "link-1", active: true, customer_id: "cust-1", distributor_code_id: "mc-1", pharmacy_id: "mp-1", validation_status: "system_validated" }],
    marketing_customers: [{ id: "cust-1", active: true, area_id: 5, display_name: "عمرو دربيل محمد", owner_hr_id: "REP-3", validation_status: "system_validated" }],
    marketing_pharmacies: [marketingPharmacy()],
    marketing_pharmacy_distributor_codes: [marketingCode()],
    ...over,
  });
  const cross = async (over: Tables) => {
    const standIn = world(base(over));
    let result!: Awaited<ReturnType<typeof syncMarketingCustomersToDirectOrders>>;
    await withPostgrestStandIn(standIn, async () => {
      result = await syncMarketingCustomersToDirectOrders({ customerIds: ["cust-1"], trigger: "backfill" });
    });
    return { result, tables: standIn.tables };
  };
  const { result, tables } = await cross({});
  assert.deepEqual([result.created.length, result.skipped], [1, []]);
  const [made] = tables.direct_order_pharmacies;
  assert.deepEqual([made.verification_status, made.brick_id, made.area_code], ["verified", "BR-1", "AL1"], "filed where the sales master puts its code");
  assert.deepEqual([made.record_location_source, made.record_latitude], ["marketing", SHOP.lat]);
  assert.equal(tables.direct_order_pharmacy_validations.length, 0, "and no claim says it was photographed");
  assert.deepEqual((await cross({ source_of_sales_customer_map: [] })).result.skipped.map((row) => row.reason), ["no_venue_photo"], "without the master's own row nothing crosses");
  assert.deepEqual((await cross({ marketing_pharmacies: [marketingPharmacy({ validation_status: "pending" })] })).result.created, [], "nor a pharmacy Marketing has not validated");
  // 🔴 A location Marketing alone reads makes no venue: a direct order counts at its pharmacy's own brick, and nobody stood there.
  for (const source of ["shop_point", "customer_potential"]) {
    const held = await cross({ marketing_pharmacies: [marketingPharmacy({ captured_at: null, location_source: source })] });
    assert.deepEqual([held.tables.direct_order_pharmacies.length, held.result.skipped.map((row) => row.reason)], [0, ["no_venue_gps"]], source);
  }
  const pinned = await cross({ marketing_pharmacies: [marketingPharmacy({ captured_at: null, location_source: "distributor_address" })] });
  assert.equal(pinned.tables.direct_order_pharmacies[0].record_location_source, "distributor_address", "the sheet-address pin crosses as before, and says what it is");
}

export async function runDirectOrderVenueOnRecordTests() {
  theRule();
  await theWords();
  await validatedByItsCustomer();
  await validatedByItsCode();
  await theDoor();
  await theAddressPin();
  await acrossFromMarketing();

  // Where it runs: before an order's hold is decided, and every hour after Marketing's own pharmacies.
  const service = readFileSync("src/lib/direct-orders/service.ts", "utf8");
  const submit = service.slice(service.indexOf("export async function submitDirectOrder("));
  assert.ok(
    submit.indexOf("await validateDirectOrderVenueOnRecordQuietly(input.pharmacyId)") > 0 &&
      submit.indexOf("await validateDirectOrderVenueOnRecordQuietly(input.pharmacyId)") < submit.indexOf("decideDirectOrderHold("),
    "a venue on record is settled before its order would be parked",
  );
  const cron = readFileSync("app/api/cron/marketing-list-check/route.ts", "utf8");
  const pharmaciesAt = cron.indexOf("await settlePharmaciesOnRecord()");
  assert.ok(pharmaciesAt > 0 && pharmaciesAt < cron.indexOf("await settleDirectOrderVenues()"));
}
