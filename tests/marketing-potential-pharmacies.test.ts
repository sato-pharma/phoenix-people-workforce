import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";

import type { AccessContext } from "../src/lib/auth/permissions.ts";
import {
  countNearbyPharmacies,
  type NearbyPharmacy,
  type NearbyPharmacyCandidate,
  oneRowACode,
  onFileRecords,
  pharmacyAnswersSearch,
  rankNearbyPharmacies,
  settleStanding,
  type StandingFacts,
} from "../src/lib/marketing-requests/nearby-pharmacies.ts";
import { countPharmaciesNearDoctors, loadPharmaciesNearDoctor } from "../src/lib/marketing-requests/nearby-pharmacies-service.ts";
import { codesRecognisedBy } from "../src/lib/marketing-requests/pharmacy-code-recognition.ts";
import { searchPharmacies, shopsOfHits, type SheetHit } from "../src/lib/marketing-requests/pharmacy-search-service.ts";
import { codeLinesOf, oneOfEachCode, potentialPharmaciesOf, sheetCodeLines } from "../src/lib/marketing-requests/potential-pharmacies-service.ts";
import type { PharmacySighting } from "../src/lib/phoenix-crm/customer-potential-rules.ts";
import type { PharmacyOnCustomer } from "../src/lib/phoenix-crm/server/customer-potential.ts";
import { withPostgrestStandIn, type Row, type Seen, type StandIn } from "./support/postgrest-stand-in.ts";

/**
 * Customer Validation brings the pharmacies of Customer potential (owner, 24 Dec 2026): "when the dm chose the dr that
 * he want to do the request for the the system should do all the pharmacies that the system recommended in the customer
 * potential and the dm choose what he wants to link also make him able to search by name or code of the pharmacy and if
 * the location of the ph is here and the code then its validated no need to validate it again". And the same day: "not
 * only what the reps linked but show all phs within 1500 m of the dr".
 */

const CLINIC = { latitude: 30.05, longitude: 31.25 };
const north = (metres: number) => CLINIC.latitude + metres / 111_195;
const IBN_SINA = 17;
const POS = 19;
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

const sighting = (id: string, metres: number, extra: Partial<PharmacySighting> = {}): PharmacySighting =>
  ({ directOrderPharmacyId: null, id, kind: "crm_pharmacy", lat: north(metres), lon: CLINIC.longitude, name: `صيدلية رقم${id}`, nursery: false, satoCode: null, validated: true, ...extra });

const onHim = (key: string, extra: Partial<PharmacyOnCustomer> = {}): PharmacyOnCustomer =>
  ({ codes: { ibnSina: null, pharmaOverseas: null }, customerId: "doctor-1", directOrderPharmacyId: null, key, lat: null, linkId: `link-${key}`, linked: true, lon: null, name: "الشفاء", sourceId: null, sourceKind: "manual", ...extra });

function everyPharmacyWithin1500Metres() {
  const clinics = [{ lat: CLINIC.latitude, lon: CLINIC.longitude }];
  const forty = Array.from({ length: 40 }, (_, index) => sighting(String(100 + index), 20 * (index + 1)));
  const shown = potentialPharmaciesOf(clinics, [], [...forty, sighting("in", 1_490), sighting("out", 1_510), sighting("waiting", 60, { validated: false })]);
  assert.equal(shown.length, 41, "🔴 all of them, not the nearest 30 a rep is shown, and only within 1,500 m");
  assert.ok(shown.every((row) => row.link === null) && shown.some((row) => row.shop?.id === "in"));
  assert.ok(!shown.some((row) => row.shop?.id === "out" || row.shop?.id === "waiting"), "one past 1,500 m, or one nobody validated, is not Customer potential's to offer");

  // One the doctor already holds is one row, found by the key it is held under, and it stays when the list forgets it.
  const held = potentialPharmaciesOf(clinics, [onHim("crm_pharmacy:100"), onHim("manual:ibn_sina:9")], forty);
  assert.equal(held.length, 41);
  assert.deepEqual([held[0].link?.key, held[0].shop?.id], ["crm_pharmacy:100", "100"]);
  assert.deepEqual([held[1].link?.key, held[1].shop], ["manual:ibn_sina:9", null], "a pharmacy on him is never dropped because no list knows it today");
  const service = read("src/lib/marketing-requests/potential-pharmacies-service.ts");
  assert.ok(service.includes("{ anyDistributor: true }") && !/linksAnyDistributor\(/.test(service), "🔴 every distributor's shops, whatever the doctor's line");
}

function theCodesOfAPharmacy() {
  assert.deepEqual(codeLinesOf("pharma_overseas", "1581383/0001572095"), [{ code: "1581383", distributorId: POS }, { code: "0001572095", distributorId: POS }], "two codes of one shop are two lines of the form");
  assert.deepEqual(codeLinesOf("el_ezaby", "EZ-1"), [], "a book the form has no distributor for brings no code");
  assert.deepEqual(codeLinesOf(null, "1"), []);
  const lines = sheetCodeLines({ ibnSina: null, others: ["ramco:8070110", "unknown:1"], pharmaOverseas: "1508456" });
  assert.deepEqual(lines, [{ code: "1508456", distributorId: POS }, { code: "8070110", distributorId: 20 }]);
  assert.deepEqual(
    oneOfEachCode([{ code: "8070110", distributorId: 20 }, { code: "0001508456", distributorId: POS }, { code: "1508456", distributorId: POS }]).map((line) => line.distributorId),
    [POS, 20],
    "each code once however it is padded, the ones that validate a pharmacy first",
  );
}

/** "Validated" is the save's word: said only where the save would say it. */
function whatEachPharmacyIsCalled() {
  const row: NearbyPharmacy = { address: null, codes: [{ code: "4471", distributorId: IBN_SINA }], id: "a", metres: 900, name: "الشفاء", place: null, source: "customer_potential", standing: "x", validated: false };
  const at = (metres: number) => ({ latitude: north(metres), longitude: CLINIC.longitude });
  const said = (over: Partial<NearbyPharmacy>, isRecognised: boolean, metres: number | null) => {
    const settled = settleStanding({ ...row, ...over }, { isRecognised, location: metres === null ? null : at(metres) }, [CLINIC]);
    return [settled.standing, settled.validated, settled.metres, settled.isTooFar === true];
  };
  assert.deepEqual(said({}, true, 300), ["Validated", true, 300, false], "🔴 its location and its code on file: validated, at the distance of that location");
  assert.deepEqual(said({}, false, 300), ["Pharmacy code not recognised", false, 900, false]);
  assert.deepEqual(said({}, true, null), ["Needs its location", false, 900, false]);
  assert.deepEqual(said({}, true, 4_200), ["More than 4 km from this doctor", false, 4_200, true], "🔴 the save would hold that link, so it is not offered as validated");
  assert.deepEqual(said({ codes: [{ code: "8070110", distributorId: 20 }] }, true, 300), ["Needs its live photo", false, 900, false], "another distributor's code never stood in for the photo");
  assert.deepEqual(said({ codes: [] }, false, null), ["Needs its distributor code", false, 900, false]);
  assert.deepEqual(said({ codes: [], metres: null }, false, null), ["Needs its location and code", false, null, false]);
  // One on file brings its own record's word, and is held back where the save would hold it.
  const onFile = (over: Partial<NearbyPharmacy>, facts: Partial<StandingFacts>) => {
    const settled = settleStanding({ ...row, metres: null, source: "on_file", standing: "Validated", validated: true, ...over }, { isRecognised: true, location: at(300), ...facts }, [CLINIC]);
    return [settled.standing, settled.validated, settled.metres, settled.isTooFar === true];
  };
  assert.deepEqual(onFile({}, {}), ["Validated", true, 300, false]);
  assert.deepEqual(onFile({}, { location: at(30_000) }), ["More than 4 km from this doctor", false, 30_000, true], "🔴 a validated pharmacy across the country is not this doctor's");
  assert.deepEqual(onFile({}, { hasOwnPhoto: true, location: at(30_000) }), ["Validated", true, 30_000, false], "with its own live photo the save does not ask the 4 km");
  assert.deepEqual(onFile({ standing: "Pharmacy has no location", validated: false }, { location: null }), ["Pharmacy has no location", false, null, false]);
  assert.deepEqual(onFile({ standing: "Pharmacy has no location", validated: false }, {}), ["Validated", true, 300, false], "the save gives it the location Phoenix holds, and validates it");
  assert.deepEqual(onFile({ standing: "Pharmacy code not recognised", validated: false }, { isRecognised: false }), ["Pharmacy code not recognised", false, 300, false]);
  const elsewhere = settleStanding(row, { isElsewhere: true, isRecognised: true, location: at(300) }, [CLINIC]);
  assert.deepEqual([elsewhere.standing, elsewhere.validated, elsewhere.isTooFar === true], ["Code registered in another governorate", false, false], "🔴 the save holds that link for a person, so it is not called validated; he may still add it");
  assert.equal(onFile({}, { isElsewhere: true })[0], "Code registered in another governorate");
  assert.equal(settleStanding(row, { isRecognised: true, location: at(300) }, []).metres, null, "a doctor typed by hand has no place to measure from");
}

function whichCodesPhoenixKnows() {
  const ask = (code: string, distributorId = IBN_SINA) => ({ code, distributorId });
  const master = (customerCode: string, brickId: string | null, distributorCode = "IS") => ({ brickId, customerCode, distributorCode });
  const known = (code: ReturnType<typeof ask>, evidence: Partial<Parameters<typeof codesRecognisedBy>[1]>) => codesRecognisedBy([code], { master: [], references: [], ...evidence }).size === 1;
  assert.ok(known(ask("4471"), { references: [{ code: "0000004471", distributorId: IBN_SINA }] }), "on the distributor's list, however padded");
  assert.ok(!known(ask("4471"), { references: [{ code: "4471", distributorId: POS }] }), "the other distributor's 4471 is another pharmacy");
  assert.ok(!known(ask("4471"), { references: [{ code: "04471", distributorId: IBN_SINA }, { code: "004471", distributorId: IBN_SINA }] }), "two rows and neither as asked: nobody knows which");
  assert.ok(known(ask("4471"), { references: [{ code: "4471", distributorId: IBN_SINA }, { code: "004471", distributorId: IBN_SINA }] }));
  assert.ok(known(ask("4471"), { master: [master("0000004471", "B1"), master("4471", "B1", "IS-S")] }), "in one brick of the sales master");
  assert.ok(!known(ask("4471"), { master: [master("4471", "B1"), master("4471", "B2")] }), "🔴 in two bricks it is two shops");
  assert.ok(!known(ask("4471"), { master: [master("4471", "B1", "PS")] }));
  assert.ok(!known(ask("8070110", 20), { references: [{ code: "8070110", distributorId: 20 }] }), "only an Ibn Sina or POS code validates a pharmacy");
}

function theSearch() {
  const shop = { codes: ["0001572095"], name: "صيدلية د/ أحمد الشفاء الجديدة" };
  for (const typed of ["الشفاء", "شفاء احمد", "صيدلية الشفاء", "1572095", "0001572095", "57209"]) assert.ok(pharmacyAnswersSearch(shop, typed), typed);
  for (const typed of ["", "ا", "النور", "الشفاء النور", "999", "صيدلية"]) assert.ok(!pharmacyAnswersSearch(shop, typed), `"${typed}" does not name it`);

  // 🔴 A shop whose code one Marketing record holds IS that record: Add attaches it, so its own place and word are told.
  const row = (id: string, code: string, over: Partial<NearbyPharmacy> = {}): NearbyPharmacy => ({ address: null, codes: [{ code, distributorId: IBN_SINA }], id, metres: 100, name: id, place: null, source: "customer_potential", standing: "", validated: false, ...over });
  const asRecords = onFileRecords([row("filed", "0044", { codes: [{ code: "0044", distributorId: IBN_SINA }, { code: "9", distributorId: POS }], source: "on_file" }), row("twin-1", "55", { source: "on_file" }), row("twin-2", "55", { source: "on_file" })]);
  assert.deepEqual(
    asRecords([row("near", "44", { isLinked: true }), row("same", "x", { codes: [{ code: "9", distributorId: POS }] }), row("unclear", "55"), row("other", "66")]).map((entry) => [entry.id, entry.source, entry.isLinked === true]),
    [["filed", "on_file", true], ["unclear", "customer_potential", false], ["other", "customer_potential", false]],
    "one record is one row and stays his; a code two records hold names neither",
  );

  const hit = (book: SheetHit["book"], code: string, placeId: string | null = null): SheetHit => ({ address: null, book, code, name: "الشفاء", placeId });
  assert.deepEqual(shopsOfHits([hit("ibn_sina", "0044"), hit("ibn_sina", "44")]).length, 1, "a code two copies of one book print is one shop");
  assert.deepEqual(shopsOfHits([hit("ibn_sina", "1", "g1"), hit("pharma_overseas", "2", "g1")]).map((group) => group.length), [2], "one listing, two distributors: one shop with both codes");
  assert.equal(shopsOfHits([hit("ibn_sina", "1", "g1"), hit("ibn_sina", "2", "g1")]).length, 2, "🔴 two codes of one book on one listing may be two branches");
  assert.equal(shopsOfHits([hit("ibn_sina", "1"), hit("pharma_overseas", "2")]).length, 2, "nothing says they are one");

  const rows = oneRowACode([{ codes: [{ code: "44", distributorId: IBN_SINA }], id: "list" }, { codes: [{ code: "0044", distributorId: IBN_SINA }, { code: "9", distributorId: POS }], id: "sheet" }, { codes: [], id: "bare" }, { codes: [], id: "bare-2" }]);
  assert.deepEqual(rows.map((row) => [row.id, row.codes.length]), [["list", 2], ["bare", 0], ["bare-2", 0]], "one code is one shop, and it takes the other's codes");
}

function linkedOnesComeFirst() {
  const candidate = (id: string, metres: number, extra: Partial<NearbyPharmacyCandidate> = {}): NearbyPharmacyCandidate =>
    ({ address: null, approximate: false, codes: [], id, name: `صيدلية ${id}`, place: null, point: { latitude: north(metres), longitude: CLINIC.longitude }, source: "customer_potential", standing: "", validated: false, ...extra });
  const code = [{ code: "4471", distributorId: IBN_SINA }];
  const around = [candidate("filed", 100, { codes: code, source: "on_file", validated: true })];
  const own = [candidate("twin", 120, { codes: code, isLinked: true }), candidate("far", 2_600, { isLinked: true }), candidate("near", 50), candidate("past", 2_600)];
  const listed = rankNearbyPharmacies([CLINIC], [...around, ...own]);
  assert.deepEqual(listed.map((row) => [row.id, row.isLinked === true]), [["filed", true], ["far", true], ["near", false]],
    "🔴 the doctor's own first, wherever they stand; one on file stays the row that can do most, and says he holds it");
  assert.deepEqual(countNearbyPharmacies(new Map([["d", [CLINIC]]]), around, new Map([["d", own]])), { d: listed.length }, "the number beside the doctor counts them too");
}

// ── From the database to the list ──────────────────────────────────────────────────────────────

const DM = { hrId: "DM-1", loginId: "DM-1", role: "District Manager", scope: "team", source: "session" } as unknown as AccessContext;
const DOCTOR = "11111111-1111-4111-8111-111111111111";
const DO_ID = "22222222-2222-4222-8222-222222222222";
const LINK_ID = "33333333-3333-4333-8333-333333333333";
const NOW = new Date().toISOString();

const seat = (seatId: string, parent: string | null, tier: string, path: string[], occupant: string): Row => ({
  area_code: "D26", area_name: "Area 26", is_other_pseudo_dm: false, line_code: "ped", line_name: "Pedia", occupant_hr_id: occupant, parent_seat_id: parent, path, region_code: "CA", region_name: "Cairo", seat_id: seatId, seat_label: seatId, seat_tier: tier,
});
const shopPoint = (code: string, metres: number, extra: Row = {}): Row => ({
  book: "ibn_sina", code_key: code, customer_code: code, google_place_id: `g-${code}`, latitude: north(metres), located_at: NOW, longitude: CLINIC.longitude, sheet_address: "12 ش النصر", sheet_name: `شفاء ${code}`, verdict: "located", ...extra,
});
const crmPharmacy = (id: string, metres: number | null): Row => ({ id, is_test: false, list_type: "Pharmacy", name: `صيدلية ${id}`, pharmacy_pin_address: null, pharmacy_pin_lat: metres === null ? null : north(metres), pharmacy_pin_lon: metres === null ? null : CLINIC.longitude, seat_id: "S-REP", status: "active" });

const linkTo = (id: string, shop: string): Row => ({
  customer_id: DOCTOR, direct_order: false, direct_order_pharmacy_id: null, distance_meters: 80, ibn_sina_code: null, id, is_test: false, lat: null, linked_at: NOW, lon: null, other_distributor_codes: null,
  pharma_overseas_code: null, pharmacy_key: `crm_pharmacy:${shop}`, pharmacy_name: `صيدلية ${shop}`, removed_at: null, sato_code: null, source_id: shop, source_kind: "crm_pharmacy",
});

function world(over: Record<string, Row[]> = {}): StandIn {
  const reference = (code: string, distributorId = IBN_SINA): Row => ({ compact_pharmacy_code: code, distributor_id: distributorId, id: Number(code), normalized_pharmacy_code: code });
  return {
    rpc: {
      phx_search_area_pharmacies: () => [
        { address: "1 ش النيل", area_code: "D26", brick_id: "B1", customer_code: "7001", customer_name: "ص الشفاء", distributor_code: "IS" },
        { address: null, area_code: "D26", brick_id: "B1", customer_code: "7002", customer_name: "مخزن ادوية الشفاء", distributor_code: "IS" },
        { address: null, area_code: "D11", brick_id: "B9", customer_code: "7003", customer_name: "الشفاء الجديدة", distributor_code: "PS" },
      ],
    },
    tables: {
      au_v_org_tree: [seat("S-DM", null, "DM", ["S-DM"], "DM-1"), seat("S-REP", "S-DM", "REP", ["S-DM", "S-REP"], "REP-1")],
      direct_order_pharmacies: [{ active: true, id: DO_ID, merged_into_pharmacy_id: null, pharmacy_name: "المباشرة", phoenix_pharmacy_code: "DOP-000001", venue_type: "pharmacy", verification_status: "verified" }],
      direct_order_pharmacy_distributor_codes: [{ customer_code: "5001", distributor_code: "PS", pharmacy_id: DO_ID }],
      direct_order_pharmacy_validations: [{ captured_address: null, captured_at: NOW, captured_latitude: north(700), captured_longitude: CLINIC.longitude, claimed_pharmacy_name: "المباشرة", pharmacy_id: DO_ID, photo_latitude: null, photo_longitude: null, status: "matched_existing" }],
      distributor_address_pins: [],
      distributor_shop_locations: [shopPoint("6001", 400), shopPoint("6002", 1_700), shopPoint("8070110", 900, { book: "ramco" }), shopPoint("7001", 500)],
      employees: ["DM-1", "REP-1"].map((hrId) => ({ employment_status: "active", full_name: `Employee ${hrId}`, hr_id: hrId, nickname: null })),
      geo_locations: [],
      marketing_customer_pharmacies: [],
      marketing_pharmacies: [],
      marketing_pharmacy_code_references: [reference("6001"), reference("5001", POS), reference("7001"), reference("7003", POS), reference("6100"), reference("6200")],
      marketing_pharmacy_direct_order_venues: [],
      marketing_pharmacy_distributor_codes: [],
      phoenix_crm_customer_pharmacy_links: [linkTo(LINK_ID, "shop-a"), linkTo("44444444-4444-4444-8444-444444444444", "shop-b")],
      phoenix_crm_customers: [
        { customer_type: "Clinic", id: DOCTOR, is_test: false, list_type: "PM", name: "الدكتور", seat_id: "S-REP", speciality: "Pediatrics", status: "active" },
        crmPharmacy("shop-a", 80),
        crmPharmacy("shop-b", null),
      ],
      phoenix_crm_pharmacy_codes: ["shop-a", "shop-b"].map((shop, index) => ({ code: `6${index + 1}00`, code_key: `6${index + 1}00`, crm_customer_id: shop, distributor: "ibn_sina", id: `c-${shop}` })),
      phoenix_crm_pharmacy_distributor_links: [],
      phoenix_crm_places: [{ address: "عيادة", captured_at: NOW, customer_id: DOCTOR, id: "place-1", is_test: false, lat: CLINIC.latitude, lon: CLINIC.longitude, retired_at: null, seat_id: "S-REP", status: "active" }],
      phoenix_crm_visits: [],
      source_of_sales_bricks: [],
      source_of_sales_customer_map: [],
      ...over,
    },
  };
}

async function theDoctorsListFromTheDatabase() {
  const ask = { areaSeatId: "S-REP", crmCustomerId: DOCTOR };
  await withPostgrestStandIn(world(), async (seen: Seen[]) => {
    const answer = await loadPharmaciesNearDoctor(DM, ask);
    assert.equal(answer.phoenixCrmUnread, false);
    assert.deepEqual(
      answer.pharmacies.map((row) => [row.name, row.isLinked === true, row.standing, row.metres]),
      [
        ["صيدلية shop-a", true, "Validated", 80],
        ["صيدلية shop-b", true, "Needs its location", null],
        ["شفاء 6001", false, "Validated", 400],
        ["شفاء 7001", false, "Validated", 500],
        ["المباشرة", false, "Validated", 700],
        ["شفاء 8070110", false, "Needs its live photo", 900],
      ],
      "🔴 his own first, then every shop within 1,500 m with its location and code on file, validated as it stands; and none past it",
    );
    assert.deepEqual(answer.pharmacies.find((row) => row.name === "صيدلية shop-b")?.codes, [{ code: "6200", distributorId: IBN_SINA }],
      "🔴 a link to a rep's own pharmacy keeps no code, so the pharmacy's own record is asked for it");
    assert.deepEqual(answer.pharmacies.find((row) => row.name === "المباشرة")?.codes, [{ code: "5001", distributorId: POS }], "a direct-order pharmacy brings the desk's code");
    assert.deepEqual(answer.pharmacies.find((row) => row.name === "شفاء 6001")?.place, null, "🔴 Google's point is never handed to the form to keep");
    assert.equal((await countPharmaciesNearDoctors(DM, { areaSeatId: "S-REP" })).counts[DOCTOR], answer.pharmacies.length, "the number beside him is this list, counted");
    assert.equal(seen.filter((entry) => entry.kind === "write" || entry.kind === "outbound").length, 0, "it writes nothing and asks Google nothing");
    await assert.rejects(loadPharmaciesNearDoctor({ ...DM, hrId: "DM-9" } as AccessContext, ask), /own areas/, "a doctor outside his reach is refused");
  });
  await withPostgrestStandIn({ ...world(), failReads: { phoenix_crm_customer_pharmacy_links: { body: { code: "XX000", message: "down" }, status: 500 } } }, async () => {
    const answer = await loadPharmaciesNearDoctor(DM, ask);
    assert.equal(answer.phoenixCrmUnread, true, "🔴 Customer potential unread: the list says it may be short");
    assert.ok(answer.pharmacies.length > 0, "and what else is known is still offered");
    await assert.rejects(countPharmaciesNearDoctors(DM, { areaSeatId: "S-REP" }), "and no short number is given");
  });
}

/** One on file: the form knows its name and codes, never where it stands, so the server judges it. */
async function theOnesOnFileFromTheDatabase() {
  const filed = (id: string, metres: number | null, over: Row = {}): Row => ({
    active: true, area_id: null, captured_address: null, captured_latitude: metres === null ? null : north(metres), captured_longitude: metres === null ? null : CLINIC.longitude, display_name: `النصر ${id}`,
    evidence_status: "pending", id, manager_hr_id: "DM-1", owner_hr_id: "REP-1", validation_status: "system_validated", venue_type: "pharmacy", ...over,
  });
  const code = (pharmacyId: string, value: string): Row => ({ active: true, distributor_id: IBN_SINA, distributor_pharmacy_code: value, id: `code-${value}`, normalized_pharmacy_code: value, pharmacy_id: pharmacyId, reference_status: "matched" });
  const tables = {
    marketing_pharmacies: [filed("near", 300), filed("far", 30_000), filed("photographed", 30_000, { evidence_status: "complete" }), filed("unplaced", null), filed("elsewhere", 200, { captured_address: "شارع الهرم، الجيزة" }), filed("by-its-code", 250, { captured_address: "ش الجيزة", location_source: "shop_point" }), filed("strangers", 100, { manager_hr_id: "DM-7", owner_hr_id: "REP-7" })],
    // 7001 stands 500 m from the doctor on the distributor's sheet, and the record that holds the code 30 km away.
    marketing_pharmacy_distributor_codes: [code("near", "8001"), code("far", "7001"), code("photographed", "8003"), code("unplaced", "6001"), code("elsewhere", "8005"), code("by-its-code", "8007"), code("strangers", "8006")],
    marketing_pharmacy_code_references: [
      { compact_pharmacy_code: "8005", distributor_id: IBN_SINA, id: 8005, normalized_pharmacy_code: "8005", raw_region: "الاسكندرية" },
      { compact_pharmacy_code: "8007", distributor_id: IBN_SINA, id: 8007, normalized_pharmacy_code: "8007", raw_region: "الاسكندرية" },
      { compact_pharmacy_code: "6001", distributor_id: IBN_SINA, id: 6001, normalized_pharmacy_code: "6001" },
    ],
  };
  await withPostgrestStandIn(world(tables), async () => {
    const found = (await searchPharmacies(DM, { areaSeatId: "S-REP", crmCustomerId: DOCTOR, query: "النصر" })).pharmacies.filter((row) => row.source === "on_file");
    assert.deepEqual(found.map((row) => [row.id, row.standing, row.metres]), [
      ["by-its-code", "Validated", 250],
      ["near", "Validated", 300],
      ["unplaced", "Validated", 400],
      ["photographed", "Validated", 30_000],
      ["elsewhere", "Code registered in another governorate", 200],
      ["far", "More than 4 km from this doctor", 30_000],
    ], "🔴 each in the save's own words, and none that is not his to attach");
    const byCode = (await searchPharmacies(DM, { areaSeatId: "S-REP", crmCustomerId: DOCTOR, query: "الشفاء" })).pharmacies.find((row) => row.codes.some((line) => line.code === "7001"));
    assert.deepEqual([byCode?.id, byCode?.isTooFar], ["far", true], "🔴 the sheet's shop is the record that holds its code, far as that record stands");
    const list = await loadPharmaciesNearDoctor(DM, { areaSeatId: "S-REP", crmCustomerId: DOCTOR });
    assert.deepEqual(list.pharmacies.filter((row) => row.source === "on_file").map((row) => row.id).sort(), ["by-its-code", "elsewhere", "near", "unplaced"], "around him, and the one whose shop the sheet has beside him");
    assert.equal((await countPharmaciesNearDoctors(DM, { areaSeatId: "S-REP" })).counts[DOCTOR], list.pharmacies.length, "and the number beside the doctor still is the list, counted");
  });
}

async function theSearchFromTheDatabase() {
  const search = (query: string, over: Record<string, unknown> = {}) => searchPharmacies(DM, { areaSeatId: "S-REP", crmCustomerId: DOCTOR, query, ...over });
  await withPostgrestStandIn(world({ marketing_pharmacies: [] }), async (seen: Seen[]) => {
    const { pharmacies } = await search("الشفاء");
    assert.deepEqual(pharmacies.map((row) => [row.name, row.standing, row.metres]), [["ص الشفاء", "Validated", 500], ["الشفاء الجديدة", "Needs its location", null]],
      "🔴 found by its name, validated where its location is on file; a wholesaler is never an answer");
    const asked = seen.find((entry) => entry.kind === "rpc" && entry.rpc === "phx_search_area_pharmacies")?.body as Record<string, unknown>;
    assert.deepEqual([asked.p_area_code, asked.p_region_code], ["D26", "CA"], "the doctor's own area comes first");
    assert.ok(!(asked.p_distributor_codes as string[]).some((code) => ["QM", "EP-PHS"].includes(code)), "🔴 never El Qema, never EPDA-Pharmacies");
    const byCode = await search("6100");
    assert.ok(byCode.pharmacies.some((row) => row.name === "صيدلية shop-a" && row.validated), "a rep's own pharmacy is found by its code");
    const typedDoctor = await search("الشفاء", { crmCustomerId: null });
    assert.deepEqual([typedDoctor.pharmacies[0].validated, typedDoctor.pharmacies[0].metres], [true, null], "a doctor typed by hand has the search too, with no distance to tell");
    assert.deepEqual((await search("ا")).pharmacies, [], "one letter is no search");
    await assert.rejects(search("الشفاء", { areaSeatId: "S-OTHER" }), /own areas/, "only inside the areas he may choose");
    assert.equal(seen.filter((entry) => entry.kind === "write" || entry.kind === "outbound").length, 0);
  });
}

function theForm() {
  const form = read("src/components/employee-portal/marketing-validation-workspace.tsx");
  const add = form.slice(form.indexOf("function addNearbyPharmacy("), form.indexOf("function applyLivePhoto("));
  assert.ok(add.includes('const onRecord = nearby.validated && (nearby.source === "on_file" || !onFileId);') && add.match(/onRecord, source: "(new|existing)"/g)?.length === 2, "one the save validates asks for nothing more, on file or not");
  assert.ok(form.includes('pharmacy.onRecord && pharmacy.source === "new" ? (') && form.includes("<PharmacyOnRecordCard"), "it shows as a finished card, without the camera");
  assert.ok(form.includes("onEdit={() => updatePharmacy(customer.key, pharmacy.key, { onRecord: false })}"), "and opens in full when he wants to change it");
  const payload = form.slice(form.indexOf("function buildSubmissionPayload("), form.indexOf("function buildSubmissionPayload(") + 5_000);
  assert.ok(!payload.includes("onRecord"), "🔴 the server is never told a pharmacy is validated: it decides from its own records");
  assert.ok(form.includes("(customer.crmCustomerId || customer.notOnCrmList) ? ("), "a doctor typed by hand has the search too");
  const panel = read("src/components/marketing-requests/nearby-pharmacies-panel.tsx");
  assert.ok(panel.includes("pharmacy.isTooFar ? null : ("), "one past 4 km has no Add");
  assert.ok(!panel.includes(".slice("), "every pharmacy is listed, none behind a second press");
}

export async function runMarketingPotentialPharmaciesTests(): Promise<void> {
  everyPharmacyWithin1500Metres();
  theCodesOfAPharmacy();
  whatEachPharmacyIsCalled();
  whichCodesPhoenixKnows();
  theSearch();
  linkedOnesComeFirst();
  await theDoctorsListFromTheDatabase();
  await theOnesOnFileFromTheDatabase();
  await theSearchFromTheDatabase();
  theForm();
  console.log("marketing-potential-pharmacies: PASS");
}
