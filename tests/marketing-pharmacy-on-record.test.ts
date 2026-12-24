import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";

import type { AccessContext } from "../src/lib/auth/permissions.ts";
import type { EmployeeDirectoryRow } from "../src/lib/employees/employee-directory.ts";
import { getMarketingCustomerPhoto } from "../src/lib/marketing-requests/customer-photo-service.ts";
import { checkPharmacyOnRecord, MARKETING_PHARMACY_ON_RECORD_NOTE, MARKETING_PHARMACY_SHEET_LOCATION_NOTE, pharmacyRecordGapLabel, pharmacyRecordGapSentence } from "../src/lib/marketing-requests/pharmacy-on-record.ts";
import { validatePharmaciesOnRecord } from "../src/lib/marketing-requests/pharmacy-on-record-service.ts";
import { createMarketingValidationRecord, MARKETING_PAST_LIMIT_NOTE, resolveMarketingValidationRecordStatus } from "../src/lib/marketing-requests/service.ts";
import { MARKETING_MANUAL_HOLD_MARKER, type MarketingValidationInput } from "../src/lib/marketing-requests/types.ts";
import { placesAnUnplacedPharmacy } from "../src/lib/marketing-requests/validation-save-gate.ts";
import { agreedLocation, type PharmacyLocationFound } from "../src/lib/venues/pharmacy-location-on-file.ts";
import { registryModuleRow, withPostgrestStandIn, writesTo, writtenRow, type Row, type Seen, type StandIn } from "./support/postgrest-stand-in.ts";

/**
 * A pharmacy Phoenix already holds with a location and an Ibn Sina or POS code it recognises is validated
 * without a new photo; with either one missing it is not (owner, 2026-12-15: "regarding the pharmacies if
 * in our database with location and ibn sina or pos code then approve it and mark it as validated but
 * missing code or location then not validated"). And the customer's signboard photo is shown to the person
 * raising the request.
 */

const CUSTOMER_ID = "11111111-1111-4111-8111-111111111111";
const SHOP = { lat: 31.2158, lon: 29.9555 };
const IBN_SINA = 17;
const POS = 19;

const shop = (over: Row = {}): Row => ({
  id: "pharmacy-1", pharmacy_code: "MKT-PH-1", display_name: "صيدلية شوكت", active: true, area_id: 5, line_id: 1, owner_hr_id: "REP-1", manager_hr_id: "DM-1",
  venue_type: "pharmacy", evidence_status: "pending", validation_status: "pending", validation_notes: null, captured_latitude: SHOP.lat, captured_longitude: SHOP.lon,
  captured_address: "شارع بورسعيد، الإسكندرية", captured_at: null, merged_into_pharmacy_id: null, created_at: "2026-12-01T10:00:00+00:00", ...over,
});
const code = (over: Row = {}): Row => ({
  id: "code-1", pharmacy_id: "pharmacy-1", distributor_id: IBN_SINA, distributor_pharmacy_code: "4471", normalized_pharmacy_code: "4471", active: true,
  master_match_kind: null, reference_id: null, reference_status: "matched", ...over,
});
const customer = (over: Row = {}): Row => ({
  id: CUSTOMER_ID, customer_code: "MKT-HCP-1", display_name: "عمرو دربيل محمد", customer_type: "clinic", active: true, area_id: 5, line_id: 1, owner_hr_id: "REP-1",
  manager_hr_id: "DM-1", evidence_status: "complete", evidence_photo_name: "phoenix-crm-place-place-1.jpg", validation_status: "pending", validated_by_hr_id: null,
  captured_latitude: 31.2156, captured_longitude: 29.9553, merged_into_customer_id: null, phoenix_crm_customer_id: null, created_at: "2026-12-01T10:00:00+00:00", ...over,
});
const link = (over: Row = {}): Row => ({
  id: "link-1", customer_id: CUSTOMER_ID, pharmacy_id: "pharmacy-1", distributor_code_id: "code-1", active: true, validation_status: "pending",
  validation_notes: "Waiting for a complete live photo and location on both the customer and the pharmacy.", created_at: "2026-12-01T10:00:00+00:00", ...over,
});

function standIn(over: Record<string, Row[]> = {}): StandIn {
  return {
    storage: (seen: Seen) => {
      if (!seen.target.includes("/object/sign/")) return { body: { Id: "object-1", Key: seen.target }, status: 200 };
      return { body: { signedURL: "/object/sign/photo?token=t" }, status: 200 };
    },
    tables: {
      audit_logs: [],
      direct_order_pharmacies: [],
      direct_order_pharmacy_distributor_codes: [],
      direct_order_pharmacy_validations: [],
      marketing_customer_contacts: [],
      marketing_customer_pharmacies: [link()],
      marketing_customers: [customer()],
      marketing_distributors: [{ id: IBN_SINA, active: true, code: "IBS", display_name: "Ibn Sina" }, { id: POS, active: true, code: "POS", display_name: "POS" }],
      marketing_evidence_files: [],
      marketing_pharmacies: [shop()],
      marketing_pharmacy_code_references: [],
      marketing_pharmacy_distributor_codes: [code()],
      marketing_requests: [],
      phoenix_crm_customers: [],
      phoenix_crm_pharmacy_codes: [],
      phoenix_crm_places: [],
      workflow_registry_modules: [registryModuleRow("marketing_requests", [{ key: "create_validation_record", from: ["validation_pending"], to: "validation_pending", roles: ["Medical Rep", "Super Admin"] }])],
      ...over,
    },
  };
}

type Tables = Record<string, Row[]>;
const dataWrites = (seen: Seen[]) => seen.filter((entry) => entry.kind === "write" && entry.table !== "audit_logs" && entry.table !== "app_error_events");

/** One pass over these tables, handing back what it answered, what it left and what it wrote. */
async function pass(over: Tables, check: (found: { outcomes: Awaited<ReturnType<typeof validatePharmaciesOnRecord>>; seen: Seen[]; tables: Tables }) => void | Promise<void>) {
  const world = standIn(over);
  await withPostgrestStandIn(world, async (seen) => {
    const outcomes = await validatePharmaciesOnRecord();
    await check({ outcomes, seen, tables: world.tables });
  });
}

export async function runMarketingPharmacyOnRecordTests() {
  // ---- the rule --------------------------------------------------------------------------------
  const check = (codes: Array<Record<string, unknown>>, latitude: unknown = SHOP.lat, longitude: unknown = SHOP.lon) =>
    checkPharmacyOnRecord({ codes: codes as never, latitude, longitude });
  const known = { distributorId: IBN_SINA, referenceStatus: "matched" };
  assert.equal(check([known]).onRecord, true, "a location and an Ibn Sina code Phoenix recognises");
  assert.equal(check([{ distributorId: POS, masterMatchKind: "exact" }]).onRecord, true, "or a POS code the sales master holds");
  assert.equal(check([{ distributorId: POS, referenceStatus: "not_found" }, known]).onRecord, true, "one recognised code of the two is enough");
  assert.deepEqual(check([known], null, null), { code: "recognised", hasLocation: false, onRecord: false }, "missing location, not validated");
  assert.deepEqual(check([]), { code: "missing", hasLocation: true, onRecord: false }, "missing code, not validated");
  assert.equal(check([{ distributorId: IBN_SINA, referenceStatus: "not_found" }]).code, "not_recognised", "a code Phoenix does not recognise is not validated");
  assert.equal(check([{ distributorId: IBN_SINA, referenceStatus: "pending" }]).onRecord, false, "nor one nobody has looked up yet");
  assert.equal(check([{ distributorId: 1, referenceStatus: "matched" }]).code, "missing", "another distributor's code is not an Ibn Sina or POS code");
  assert.equal(check([{ ...known, active: false }]).onRecord, false, "a retired code does not count");
  assert.equal(check([known], 0, 0).hasLocation, false, "a phone with no fix is no location");
  assert.equal(pharmacyRecordGapLabel(check([known])), null);
  assert.equal(pharmacyRecordGapLabel(check([known], null, null)), "Pharmacy has no location", "the screen names what is missing");
  assert.equal(pharmacyRecordGapLabel(check([])), "No Ibn Sina or POS code");
  assert.match(String(pharmacyRecordGapSentence(check([{ distributorId: POS, referenceStatus: "not_found" }]))), /does not recognise the one on file/);

  // The desk places a doctor from a map search; a pharmacy short of its location or code waits there too.
  const desk = (pharmacyHolds?: boolean) => resolveMarketingValidationRecordStatus({ isOnBehalf: true, pharmacyHolds, systemStatus: "pending" });
  assert.equal(desk(false), "pending", "missing code or location is not validated at the desk either");
  assert.equal(desk(true), "sfe_validated");
  assert.equal(desk(), "sfe_validated", "the desk still decides the customer");

  const at = (latitude: number, capturedAt: string | null): PharmacyLocationFound => ({ address: null, capturedAt, latitude, longitude: SHOP.lon, source: "direct_orders" });
  assert.equal(agreedLocation([]), null);
  assert.equal(agreedLocation([at(31.2158, "2026-01-01"), at(31.2159, "2026-09-01")])?.latitude, 31.2159, "two records of one shop: the newest");
  assert.equal(agreedLocation([at(31.2158, "2026-01-01"), at(31.4, "2026-09-01")]), null, "two places kilometres apart are nobody's location");

  const pin = { capturedAt: "2026-12-15T10:00:00.000Z", latitude: 31.2, longitude: 29.9, photoCapturedAt: null, photoDataUrl: null, photoName: "" };
  assert.equal(placesAnUnplacedPharmacy(pin, false), true, "the form sends a location alone for a shop that has none");
  assert.equal(placesAnUnplacedPharmacy(pin, true), false, "never for one already placed");
  assert.equal(placesAnUnplacedPharmacy(pin, undefined), false);

  // ---- the hourly pass: validated, released, and said so --------------------------------------------
  await pass({}, async ({ outcomes, seen, tables }) => {
    assert.deepEqual(outcomes.map((row) => [row.pharmacyId, row.markedValidated, row.releasedLinkIds, row.locationFrom]), [["pharmacy-1", true, ["link-1"], null]]);
    assert.equal(tables.marketing_pharmacies[0].validation_status, "system_validated");
    assert.equal(tables.marketing_pharmacies[0].evidence_status, "pending", "no photo was taken, and the record never says one was");
    assert.equal(tables.marketing_customer_pharmacies[0].validation_status, "system_validated", "so the customer can be requested");
    assert.equal(tables.marketing_customer_pharmacies[0].validation_notes, MARKETING_PHARMACY_ON_RECORD_NOTE, "the old reason for waiting goes");
    assert.equal(tables.marketing_customers[0].validation_status, "system_validated", "and the customer with his own photo is validated with his link");
    assert.ok(writesTo(seen, "audit_logs").map(writtenRow).some((row) => JSON.stringify(row).includes("marketing_pharmacy_validated_on_record")));
    const before = dataWrites(seen).length;
    assert.deepEqual(await validatePharmaciesOnRecord(), [], "a second pass finds nothing to do");
    assert.equal(dataWrites(seen).length, before);
  });
  await withPostgrestStandIn(standIn(), async (seen) => {
    assert.equal((await validatePharmaciesOnRecord({ dryRun: true })).length, 1);
    assert.equal(seen.filter((entry) => entry.kind === "write").length, 0, "a dry run writes nothing at all");
  });

  // ---- a missing location is taken from the same code elsewhere in Phoenix ---------------------------
  const unplaced = () => shop({ captured_latitude: null, captured_longitude: null, evidence_status: "missing" });
  const directOrders = (latitude: number): Tables => ({
    direct_order_pharmacies: [{ id: "do-1", active: true, merged_into_pharmacy_id: null, verification_status: "verified" }],
    direct_order_pharmacy_distributor_codes: [{ customer_code: "4471", distributor_code: "IS", pharmacy_id: "do-1" }],
    direct_order_pharmacy_validations: [{ captured_address: "الإسكندرية", captured_at: "2026-10-01T10:00:00+00:00", captured_latitude: latitude, captured_longitude: SHOP.lon, pharmacy_id: "do-1", status: "matched_existing" }],
  });
  await pass({ ...directOrders(SHOP.lat), marketing_pharmacies: [unplaced()] }, ({ outcomes, seen, tables }) => {
    assert.equal(outcomes[0]?.locationFrom, "direct_orders");
    assert.equal(tables.marketing_pharmacies[0].captured_latitude, SHOP.lat);
    assert.equal(tables.marketing_pharmacies[0].evidence_status, "pending", "a location alone is never complete evidence");
    assert.equal(tables.marketing_pharmacies[0].location_source, "direct_orders", "🔴 a copied location says where it was copied from");
    assert.equal(tables.marketing_customer_pharmacies[0].validation_status, "system_validated");
    assert.equal(seen.filter((entry) => entry.kind === "write" && /^(direct_order|phoenix_crm)/.test(entry.table ?? "")).length, 0, "the other modules are only read");
  });
  await pass({
    marketing_pharmacies: [unplaced()],
    phoenix_crm_customers: [{ id: "crm-1", is_test: false, pharmacy_pin_address: null, pharmacy_pin_lat: null, pharmacy_pin_lon: null, status: "active" }],
    phoenix_crm_pharmacy_codes: [{ code_key: "4471", crm_customer_id: "crm-1", distributor: "ibn_sina" }],
    phoenix_crm_places: [{ address: "الإسكندرية", captured_at: "2026-11-01T10:00:00+00:00", customer_id: "crm-1", is_test: false, lat: SHOP.lat, lon: SHOP.lon, retired_at: null, status: "active" }],
  }, ({ outcomes }) => assert.equal(outcomes[0]?.locationFrom, "phoenix_crm", "a rep's own pharmacy list counts as our database"));
  await pass({ ...directOrders(SHOP.lat), marketing_pharmacies: [unplaced()], direct_order_pharmacy_distributor_codes: [{ customer_code: "4471", distributor_code: "PS", pharmacy_id: "do-1" }] }, ({ outcomes }) =>
    assert.deepEqual(outcomes, [], "the same number at the other distributor is another pharmacy"));

  // Nobody in Phoenix has been there: the point its address in the distributor's sheet leads to (owner, same
  // day: "we can pin accurate location to it from its address that came in the distributor sheet").
  const sheet: Tables = {
    distributor_address_pins: [{ brick_id: "BR-1", customer_code: "0000004471", distributor_code: "IS", google_place_id: "place-google-1", latitude: SHOP.lat, located_at: "2026-12-15T10:00:00+00:00", longitude: SHOP.lon, sheet_address: "12 شارع بورسعيد سبورتنج", sheet_name: "شوكت", verdict: "pinned" }],
    geo_locations: [{ geocode_status: "success", latitude: 31.216, longitude: 29.957, source_key: "BR-1", source_type: "brick_centroid" }],
    source_of_sales_bricks: [{ brick_id: "BR-1", brick_name: "سبورتنج" }],
    source_of_sales_customer_map: [{ active: true, address: "12 شارع بورسعيد سبورتنج", brick_id: "BR-1", customer_code: "0000004471", customer_name: "شوكت", distributor_code: "IS" }],
  };
  await pass({ ...sheet, marketing_pharmacies: [unplaced()] }, ({ outcomes, tables }) => {
    assert.equal(outcomes[0]?.locationFrom, "distributor_address");
    const [row] = tables.marketing_pharmacies;
    assert.deepEqual([row.captured_latitude, row.captured_at, row.validation_status], [SHOP.lat, null, "system_validated"], "validated, with no capture time nobody has");
    assert.ok(String(row.validation_notes).includes(MARKETING_PHARMACY_SHEET_LOCATION_NOTE), "and its record says where the location came from");
  });
  await pass({ ...sheet, ...directOrders(31.2159), marketing_pharmacies: [unplaced()] }, ({ outcomes }) =>
    assert.equal(outcomes[0]?.locationFrom, "direct_orders", "a location somebody took always comes first"));

  // What Customer potential knows counts too (owner, 24 Dec 2026: "if the location of the ph is here and the code then
  // its validated no need to validate it again"): the point it offers the distributor's shop at.
  const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
  const point = (over: Row = {}): Row => ({ book: "ibn_sina", code_key: "4471", customer_code: "0000004471", google_place_id: "g-1", latitude: SHOP.lat, located_at: daysAgo(3), longitude: SHOP.lon, sheet_address: "12 شارع بورسعيد", sheet_name: "شوكت", verdict: "located", ...over });
  await pass({ distributor_shop_locations: [point()], marketing_pharmacies: [unplaced()] }, ({ outcomes, tables }) => {
    assert.deepEqual([outcomes[0]?.locationFrom, outcomes[0]?.markedValidated, tables.marketing_pharmacies[0].location_source], ["shop_point", true, "shop_point"], "🔴 the shop Customer potential offers is validated as it stands");
    const [row] = tables.marketing_pharmacies;
    assert.deepEqual([row.captured_latitude, row.captured_at, row.evidence_status], [SHOP.lat, null, "pending"], "nobody stood there, and the record never says one did");
    assert.ok(String(row.validation_notes).includes(MARKETING_PHARMACY_SHEET_LOCATION_NOTE));
  });
  await pass({ distributor_shop_locations: [point({ latitude: 31.3 })], ...directOrders(SHOP.lat), marketing_pharmacies: [unplaced()] }, ({ outcomes, tables }) => {
    assert.equal(outcomes[0]?.locationFrom, "direct_orders", "🔴 a place a person stood at always comes first");
    assert.equal(tables.marketing_pharmacies[0].captured_latitude, SHOP.lat);
  });
  const byHand = (over: Row = {}): Row => ({ captured_at: daysAgo(5), customer_id: "doctor-1", ibn_sina_code: "4471", id: "link-crm", is_test: false, lat: SHOP.lat, lon: SHOP.lon, pharma_overseas_code: null, removed_at: null, source_kind: "manual", ...over });
  await pass({ marketing_pharmacies: [unplaced()], phoenix_crm_customer_pharmacy_links: [byHand()] }, ({ outcomes }) =>
    assert.equal(outcomes[0]?.locationFrom, "customer_potential", "the place a rep captured when he added the pharmacy to a customer by hand"));
  await pass({
    marketing_pharmacies: [unplaced()],
    phoenix_crm_customers: [{ id: "crm-1", is_test: false, pharmacy_pin_address: "الإسكندرية", pharmacy_pin_lat: SHOP.lat, pharmacy_pin_lon: SHOP.lon, status: "active" }],
    phoenix_crm_pharmacy_distributor_links: [{ active: true, crm_customer_id: "crm-1", customer_code: "0000004471", distributor_code: "IS" }],
  }, ({ outcomes }) => assert.equal(outcomes[0]?.locationFrom, "customer_potential", "and a pharmacy whose code Phoenix matched, nobody having typed one"));
  // 🔴 A place its own code led to is never set against the code: a street called after another governorate held it.
  const byItsStreet: Tables = {
    marketing_pharmacy_code_references: [{ id: 9, raw_pharmacy_address: "ش مساكن العبور ش البحيرة", raw_region: "الإسكندرية" }],
    marketing_pharmacy_distributor_codes: [code({ reference_id: 9 })],
  };
  await pass({ ...byItsStreet, distributor_shop_locations: [point({ sheet_address: "ش مساكن العبور ش البحيرة" })], marketing_pharmacies: [unplaced()] }, ({ outcomes }) =>
    assert.deepEqual(outcomes[0]?.releasedLinkIds, ["link-1"]));
  await pass({ ...byItsStreet, marketing_pharmacies: [shop({ captured_address: "دمنهور، البحيرة" })] }, ({ outcomes }) =>
    assert.deepEqual(outcomes[0]?.releasedLinkIds, [], "🔴 a capture in another governorate still holds the link for a person"));
  // Google dropped the listing a validated pharmacy stood on: the hourly pass places it again and touches nothing else.
  const emptied = { location_source: "shop_point", validation_status: "system_validated" };
  await pass({ distributor_shop_locations: [point({ latitude: 31.2166 })], marketing_customer_pharmacies: [], marketing_pharmacies: [{ ...unplaced(), ...emptied }] }, ({ outcomes, tables }) => {
    assert.deepEqual([outcomes[0]?.markedValidated, tables.marketing_pharmacies[0].captured_latitude], [false, 31.2166], "a copied place that was removed is looked for again");
  });

  // ---- what keeps waiting, with nothing written --------------------------------------------------------
  const waits = async (label: string, over: Tables) =>
    pass(over, ({ outcomes, seen }) => {
      assert.deepEqual(outcomes, [], label);
      assert.equal(dataWrites(seen).length, 0, `${label}: nothing is written`);
    });
  await waits("no location anywhere", { marketing_pharmacies: [unplaced()] });
  await waits("a shop's point past Google's 30 days", { distributor_shop_locations: [point({ located_at: daysAgo(31) })], marketing_pharmacies: [unplaced()] });
  await waits("a spot Google gave to two branches", { distributor_shop_locations: [point(), point({ code_key: "9902", customer_code: "9902", sheet_address: "ش الجيش", sheet_name: "النور" })], marketing_pharmacies: [unplaced()] });
  await waits("a link a rep removed", { marketing_pharmacies: [unplaced()], phoenix_crm_customer_pharmacy_links: [byHand({ removed_at: daysAgo(1) })] });
  await waits("no code", { marketing_pharmacy_distributor_codes: [] });
  await waits("a code Phoenix does not recognise", { marketing_pharmacy_distributor_codes: [code({ reference_status: "not_found" })] });
  await waits("a pharmacy a person rejected", { marketing_pharmacies: [shop({ validation_status: "rejected" })] });
  await waits("a wholesaler", { marketing_pharmacies: [shop({ display_name: "مخزن ادوية النور" })] });
  await waits("a pharmacy switched off", { marketing_pharmacies: [shop({ active: false })] });

  // The pharmacy is validated and the link still waits, because the link has a reason of its own.
  const linkWaits = async (label: string, over: Tables) =>
    pass({ marketing_pharmacies: [shop()], ...over }, ({ outcomes, tables }) => {
      assert.equal(outcomes[0]?.markedValidated, true, label);
      assert.deepEqual(outcomes[0]?.releasedLinkIds, [], label);
      assert.notEqual(tables.marketing_customer_pharmacies[0].validation_status, "system_validated", label);
    });
  await linkWaits("a link a person holds", { marketing_customer_pharmacies: [link({ validation_notes: `Held ${MARKETING_MANUAL_HOLD_MARKER} wrong code.` })] });
  await linkWaits("a link a person rejected", { marketing_customer_pharmacies: [link({ validation_status: "rejected" })] });
  await linkWaits("a customer with no photo of his own", { marketing_customers: [customer({ evidence_status: "missing" })] });
  await linkWaits("a customer more than 4 km away", { marketing_customers: [customer({ captured_latitude: 31.3 })] });
  await linkWaits("a code registered in another governorate", {
    marketing_pharmacy_code_references: [{ id: 7, raw_pharmacy_address: "شارع الهرم، الجيزة", raw_region: "الجيزة" }],
    marketing_pharmacy_distributor_codes: [code({ reference_id: 7 })],
  });
  await linkWaits("a customer whose verdict a person took back", { marketing_customers: [customer({ validated_by_hr_id: "B-10" })] });

  // ---- the form: attaching such a pharmacy needs no photo ----------------------------------------------
  const REP = { hrId: "REP-1", loginId: "REP-1", role: "Medical Rep", scope: "self", source: "session" } as unknown as AccessContext;
  const person = (hrId: string, areaId: number, managerHrId: string | null = null): EmployeeDirectoryRow =>
    ({ areaId, displayName: `Employee ${hrId}`, employmentStatus: "active", fullName: `Employee ${hrId}`, hrId, jobTitle: managerHrId ? "Medical Representative" : "District Manager", lineId: 1, managerHrId, systemRole: managerHrId ? "Medical Rep" : "District Manager" }) as unknown as EmployeeDirectoryRow;
  const employeeRows = [person("REP-1", 5, "DM-1"), person("DM-1", 90), person("DM-2", 91), person("DM-3", 5)];
  const capture = {
    capturedAt: "2026-12-15T10:00:00.000Z", capturedLatitude: 31.2157, capturedLongitude: 29.9554, evidenceHasTimestamp: true,
    evidencePhotoCapturedAt: "2026-12-15T10:00:00.000Z", evidencePhotoDataUrl: "data:image/jpeg;base64,/9j/4AAQ", evidencePhotoName: "customer-live-1.jpg",
  };
  const saveWith = async (over: Tables, pharmacy: Record<string, unknown> = {}) => {
    const world = standIn({ marketing_customer_pharmacies: [], marketing_customers: [customer({ evidence_photo_name: null, evidence_status: "missing" })], ...over });
    let statuses: string[] = [];
    await withPostgrestStandIn(world, async () => {
      const input = { customers: [{ ...capture, customerType: "clinic", displayName: "عمرو دربيل محمد", existingCustomerId: CUSTOMER_ID, pharmacies: [{ existingPharmacyId: "pharmacy-1", ...pharmacy }] }] };
      statuses = (await createMarketingValidationRecord(input as unknown as MarketingValidationInput, REP, { employeeRows })).map((row) => row.validationStatus);
    });
    return { pharmacy: world.tables.marketing_pharmacies[0], statuses };
  };
  assert.deepEqual((await saveWith({})).statuses, ["system_validated"], "location and code on file: usable at once");
  assert.deepEqual((await saveWith({ marketing_pharmacy_distributor_codes: [code({ reference_status: "not_found" })] })).statuses, ["pending"]);
  assert.deepEqual((await saveWith({ marketing_pharmacies: [unplaced()] })).statuses, ["pending"], "no location: still not usable");
  const placed = await saveWith({ marketing_pharmacies: [unplaced()] }, { capturedAt: "2026-12-15T10:00:00.000Z", capturedLatitude: SHOP.lat, capturedLongitude: SHOP.lon });
  assert.deepEqual(placed.statuses, ["system_validated"], "and the missing location, once given, is all it needed");
  assert.equal(placed.pharmacy.evidence_status, "pending");
  const moved = await saveWith({}, { capturedAt: "2026-12-15T10:00:00.000Z", capturedLatitude: 31.2, capturedLongitude: 29.95 });
  assert.equal(moved.pharmacy.captured_latitude, SHOP.lat, "a location already on file is never replaced by one without a photo");

  // The 4 km limit holds on the form too: no photo says anybody stood at this shop.
  const FAR = { captured_latitude: 31.6 };
  assert.deepEqual((await saveWith({ marketing_pharmacies: [shop(FAR)] })).statuses, ["pending"], "a pharmacy on record, 40 km away, is not linked as validated");
  assert.deepEqual((await saveWith({ marketing_pharmacies: [unplaced()] }, { capturedAt: capture.capturedAt, capturedLatitude: 31.6, capturedLongitude: SHOP.lon })).statuses, ["pending"], "nor one placed 40 km away in this save");
  const alreadyLinkedFar = standIn({
    marketing_customer_pharmacies: [link({ distributor_code_id: "code-2", id: "link-2", pharmacy_id: "pharmacy-2" })],
    marketing_customers: [customer({ evidence_photo_name: null, evidence_status: "missing" })],
    marketing_pharmacies: [shop(), shop({ ...FAR, id: "pharmacy-2" })],
    marketing_pharmacy_distributor_codes: [code(), code({ id: "code-2", normalized_pharmacy_code: "9902", pharmacy_id: "pharmacy-2" })],
  });
  await withPostgrestStandIn(alreadyLinkedFar, async () => {
    await createMarketingValidationRecord({ customers: [{ ...capture, customerType: "clinic", displayName: "عمرو دربيل محمد", existingCustomerId: CUSTOMER_ID, pharmacies: [{ existingPharmacyId: "pharmacy-1" }] }] } as unknown as MarketingValidationInput, REP, { employeeRows });
    const far = alreadyLinkedFar.tables.marketing_customer_pharmacies.find((row) => row.id === "link-2");
    assert.equal(far?.validation_status, "pending", "a far pharmacy he was already linked to is not released by his photo");
    assert.equal(far?.validation_notes, MARKETING_PAST_LIMIT_NOTE);
  });

  // ---- the desk decides the customer in front of it, and nobody else ------------------------------------
  const DESK = { ...REP, hrId: "B-10", loginId: "B-10", role: "Super Admin", scope: "all" } as unknown as AccessContext;
  const OTHER_ID = "33333333-3333-4333-8333-333333333333";
  const deskSave = async (over: Tables, pharmacy: Record<string, unknown> = {}) => {
    const world = standIn(over);
    for (const row of world.tables.marketing_customers) row.owner_hr_id = "DM-1";
    await withPostgrestStandIn(world, async () => {
      const input = { onBehalfOfHrId: "DM-1", customers: [{ capturedAt: capture.capturedAt, capturedLatitude: capture.capturedLatitude, capturedLongitude: capture.capturedLongitude, customerType: "clinic", displayName: "عمرو دربيل محمد", existingCustomerId: CUSTOMER_ID, pharmacies: [{ existingPharmacyId: "pharmacy-1", ...pharmacy }] }] };
      await createMarketingValidationRecord(input as unknown as MarketingValidationInput, DESK, { employeeRows });
    });
    return (id: string) => world.tables.marketing_customer_pharmacies.find((row) => row.id === id)?.validation_status;
  };
  const pinned = { capturedAt: capture.capturedAt, capturedLatitude: SHOP.lat, capturedLongitude: SHOP.lon };
  const withOther = (other: Row): Tables => ({
    marketing_customer_pharmacies: [link(), link({ customer_id: OTHER_ID, id: "link-other" })],
    marketing_customers: [customer(), customer({ customer_code: "MKT-HCP-2", display_name: "محمد متولى", id: OTHER_ID, ...other })],
    marketing_pharmacies: [unplaced()],
  });
  let after = await deskSave(withOther({ evidence_status: "missing" }), pinned);
  assert.equal(after("link-1"), "sfe_validated", "control: the desk placed the pharmacy and validated its own customer");
  assert.equal(after("link-other"), "pending", "another customer with no photo of his own is not validated by somebody else's desk save");
  after = await deskSave(withOther({ captured_latitude: 31.6 }), pinned);
  assert.equal(after("link-other"), "pending", "nor one more than 4 km from the pharmacy just placed");
  after = await deskSave(withOther({}), pinned);
  assert.equal(after("link-other"), "system_validated", "and one who holds his half is released, as the system's decision and not the desk's");
  for (const verdict of ["admin_approved", "sfe_validated", "system_validated"]) {
    after = await deskSave({ marketing_customer_pharmacies: [link({ validation_status: verdict })], marketing_pharmacies: [unplaced()] });
    assert.equal(after("link-1"), verdict, "saving him again without the missing location never takes a verdict away");
  }
  after = await deskSave({ marketing_pharmacies: [shop(FAR)] });
  assert.equal(after("link-1"), "pending", "the 4 km limit holds at the desk as well");
  after = await deskSave({ marketing_customer_pharmacies: [link()], marketing_pharmacies: [unplaced()] });
  assert.equal(after("link-1"), "pending", "and gives none to a pharmacy still short of its location");

  // ---- the signboard photo, for the person raising the request -------------------------------------------
  const photoFile = { captured_at: "2026-11-11T18:01:00+00:00", created_at: "2026-12-15T10:00:00+00:00", entity_id: CUSTOMER_ID, entity_type: "customer", evidence_type: "location_photo", storage_path: "customer/photo.jpg" };
  const manager = (hrId: string) => ({ ...REP, hrId, loginId: hrId, role: "District Manager", scope: "team" }) as unknown as AccessContext;
  await withPostgrestStandIn(standIn({ marketing_evidence_files: [photoFile] }), async (seen) => {
    const own = await getMarketingCustomerPhoto(manager("DM-1"), CUSTOMER_ID, { employeeRows });
    assert.equal(own?.label, "Phoenix CRM validation photo");
    assert.equal(own?.capturedAt, photoFile.captured_at);
    assert.ok(own?.url.includes("token="), "a signed link, never the bucket's path");
    assert.ok(await getMarketingCustomerPhoto(manager("DM-3"), CUSTOMER_ID, { employeeRows }), "a manager of the same area has him in his list, so sees his photo");
    await assert.rejects(getMarketingCustomerPhoto(manager("DM-2"), CUSTOMER_ID, { employeeRows }), /not found/, "a manager of another team and area is told nothing");
    await assert.rejects(getMarketingCustomerPhoto(manager("DM-1"), "22222222-2222-4222-8222-222222222222", { employeeRows }), /not found/, "in the same words as a customer who does not exist");
    await assert.rejects(getMarketingCustomerPhoto(manager("DM-1"), "customer-1", { employeeRows }), /not found/);
    assert.equal(seen.filter((entry) => entry.kind === "write").length, 0, "reading a photo writes nothing");
  });
  await withPostgrestStandIn(standIn({ marketing_evidence_files: [photoFile], marketing_requests: [{ customer_id: CUSTOMER_ID, id: "request-1", requester_hr_id: "DM-2" }] }), async () => {
    assert.ok(await getMarketingCustomerPhoto(manager("DM-2"), CUSTOMER_ID, { employeeRows }), "whoever raised a request for him still sees whom it is for");
  });
  await withPostgrestStandIn(standIn(), async () => {
    assert.equal(await getMarketingCustomerPhoto(manager("DM-1"), CUSTOMER_ID, { employeeRows }), null, "no stored photo is answered as none");
    await assert.rejects(getMarketingCustomerPhoto(REP, CUSTOMER_ID, { employeeRows }), /cannot use marketing requests/, "a role that cannot raise requests is refused");
  });
  const requestForm = readFileSync("src/components/employee-portal/marketing-request-drafts.tsx", "utf8");
  assert.equal(requestForm.split("<MarketingCustomerPhotoBlock").length - 1, 2, "under the customer he picks, and on the request he sent");

  // ---- where it runs -------------------------------------------------------------------------------------
  const cron = readFileSync("app/api/cron/marketing-list-check/route.ts", "utf8");
  assert.ok(
    cron.indexOf("await completeWaitingCustomers()") > 0 && cron.indexOf("await completeWaitingCustomers()") < cron.indexOf("await settlePharmaciesOnRecord()"),
    "the pharmacies come after the customers, because a link is released only once its customer holds his half",
  );
  assert.match(cron, /validatePharmaciesOnRecord\(\{ maxPinLookups: PHARMACY_PIN_LOOKUPS, timeBudgetMs: PHARMACY_BUDGET_MS \}\)[\s\S]*catch \(error\)[\s\S]*return null;/, "a fault here never fails the list check");
}
