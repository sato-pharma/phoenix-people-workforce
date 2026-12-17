import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { PHARMACY_LINK_RADIUS_METERS, recommendPharmacies, type PharmacySighting } from "../src/lib/phoenix-crm/customer-potential-rules.ts";
import { governorateArForPlace } from "../src/lib/hiring-pack/national-id.ts";
import type { OrgSeat } from "../src/lib/phoenix-crm/scope.ts";
import type { PhoenixCrmViewer } from "../src/lib/phoenix-crm/server/access.ts";
import { linkCustomerPharmacies, loadPharmacySightings, sheetShopSightings } from "../src/lib/phoenix-crm/server/customer-potential.ts";
import type { SheetPharmacy } from "../src/lib/venues/distributor-address-pin.ts";
import {
  bookOf,
  SHOP_LOOKUPS_A_MONTH,
  shopAddressQuery,
  shopAddressWords,
  shopDisplayName,
  shopLinkKey,
  verdictFromTheAddress,
  verdictFromTheListing,
  verdictFromTheSheet,
} from "../src/lib/venues/distributor-shop-location.ts";
import {
  buyingMonths,
  locateDistributorShops,
  readDistributorShopsInBox,
  refreshDistributorShopLocations,
  shopLookupsLeft,
  type LocatedShop,
  type ShopLookups,
} from "../src/lib/venues/distributor-shop-location-service.ts";
import { withPostgrestStandIn, writesTo, writtenRow, type Row, type StandIn } from "./support/postgrest-stand-in.ts";

/**
 * A pharmacy of the Ibn Sina or Pharma Overseas sheets, placed from its own sheet address and offered to the rep
 * on Customer potential (owner, 17 Dec 2026: "u will get the customer long and lat from his text addess in the
 * disb sheet … i mean pharmacies"). The real functions run against the shared in-memory database; Google is the
 * `lookups` each test hands in, so nothing leaves the machine.
 */

const BRICK = { latitude: 30.05, longitude: 31.25 };
const NOW = new Date("2026-12-17T08:00:00Z");
const TABLE = "distributor_shop_locations";
const LINKS = "phoenix_crm_customer_pharmacy_links";
const SEAT = "seat-1";
const CUSTOMER = "11111111-1111-4111-8111-111111111111";
const OTHER_CUSTOMER = "22222222-2222-4222-8222-222222222222";

/** Metres north of the brick's centre, as a latitude. */
const north = (metres: number) => BRICK.latitude + metres / 111_195;

function sheet(extra: Partial<SheetPharmacy> = {}): SheetPharmacy {
  return { address: "12 ش النصر", brickCentre: BRICK, brickId: "b1", brickName: "مدينة نصر", customerCode: "0000012345", distributorCode: "IS", name: "ص يوسف سمير", ...extra };
}

const shopRow = (code: string, extra: Row = {}): Row => ({
  address: "12 ش النصر",
  book: "ibn_sina",
  brick_id: "b1",
  brick_latitude: BRICK.latitude,
  brick_longitude: BRICK.longitude,
  brick_name: "مدينة نصر",
  code_key: code,
  customer_code: code.padStart(10, "0"),
  customer_name: "ص يوسف سمير",
  distributor_code: "IS",
  ...extra,
});

/** Google answering the shop itself, 400 m north of the brick's centre; a test replaces the answer it is about. */
function google(answers: Partial<ShopLookups> = {}): { asked: { address: string[]; listing: string[]; place: string[] }; lookups: ShopLookups } {
  const asked = { address: [] as string[], listing: [] as string[], place: [] as string[] };
  return {
    asked,
    lookups: {
      address: async (query) => {
        asked.address.push(query);
        return answers.address ? answers.address(query) : { lat: north(400), lng: BRICK.longitude, placeId: "g1", status: "found", types: ["pharmacy", "establishment"] };
      },
      listing: async (placeId) => {
        asked.listing.push(placeId);
        return answers.listing ? answers.listing(placeId) : { closed: false, lat: north(400), lng: BRICK.longitude, name: "صيدلية يوسف سمير", status: "found" };
      },
      place: async (placeId) => {
        asked.place.push(placeId);
        return answers.place ? answers.place(placeId) : { lat: north(410), lng: BRICK.longitude, status: "found" };
      },
    },
  };
}

function theRule() {
  assert.equal(bookOf("IS-S"), "ibn_sina");
  assert.equal(bookOf("ps"), "pharma_overseas");
  assert.equal(bookOf("UCP"), null, "any other distributor is not one of the two");
  assert.equal(shopLinkKey("ibn_sina", "0000012345"), "manual:ibn_sina:12345", "🔴 the key a pharmacy added by hand is held under, so the two are one pharmacy");
  assert.equal(shopDisplayName("* ص يوسف سمير -"), "ص يوسف سمير", "the sheet's symbols are not part of the shop's name");

  assert.equal(verdictFromTheSheet(sheet()), null, "a pharmacy is asked about");
  assert.equal(verdictFromTheSheet(sheet({ name: "ص يوسف سمير مغلق" })), "closed", "the sheet itself says it shut");
  for (const name of ["مستشفى السلام", "حضانة الأمل"]) assert.equal(verdictFromTheSheet(sheet({ name })), "not_one_shop", `🔴 pharmacies only: ${name}`);

  const at = { lat: north(400), lng: BRICK.longitude };
  const place = { ...at, placeId: "g1", status: "found" as const };
  assert.equal(verdictFromTheAddress(sheet(), { ...place, types: ["pharmacy"] }), null);
  assert.equal(verdictFromTheAddress(sheet(), { status: "none" }), "address_not_found");
  assert.equal(verdictFromTheAddress(sheet(), { ...place, types: ["route"] }), "not_a_shop", "🔴 a street is never a pharmacy's place");
  assert.equal(verdictFromTheAddress(sheet(), { ...place, types: ["locality", "political"] }), "not_a_shop", "nor is a district");
  assert.equal(verdictFromTheAddress(sheet(), { ...place, lat: north(6_000), types: ["pharmacy"] }), "far_from_brick");

  const listing = { ...at, closed: false, name: "صيدلية يوسف سمير", status: "found" as const };
  assert.deepEqual(verdictFromTheListing(sheet(), "g1", listing), { latitude: at.lat, longitude: at.lng, placeId: "g1", verdict: "located" });
  assert.deepEqual(verdictFromTheListing(sheet(), "g1", { ...listing, name: "صيدلية محمود عزت" }), { verdict: "another_name" }, "🔴 another shop at the address is not this one");
  assert.deepEqual(verdictFromTheListing(sheet(), "g1", { ...listing, closed: true }), { verdict: "not_a_shop" }, "🔴 Google was asked to learn it shut, so the verdict is one the month counts");
  assert.deepEqual(verdictFromTheListing(sheet(), "g1", { ...listing, lat: north(6_000) }), { verdict: "far_from_brick" });
  assert.deepEqual(verdictFromTheListing(sheet(), "g1", { status: "none" }), { verdict: "not_a_shop" });

  assert.deepEqual(buyingMonths(NOW), ["2026-11", "2026-10", "2026-09"], "the three whole months before this one");
  assert.deepEqual(buyingMonths(new Date("2026-12-31T22:30:00Z")), ["2026-12", "2026-11", "2026-10"], "it is already January in Cairo");
}

/** "use the address + pharmacy name + sos normalizer to know the brick and area then region" (owner, 17 Dec 2026). */
function theQuestionNamesTheBrickAndTheRegion() {
  assert.equal(
    shopAddressQuery(sheet({ address: "2ش النصر $ بملك حسن على", brickName: "مدينة قنا - Qena 1", name: "صيدلية الامل - دشنا ن" }), "قنا"),
    "صيدلية الامل - دشنا، 2شارع النصر، مدينة قنا، محافظة قنا، مصر",
    "🔴 the shop, its address, its brick and its region, without the sheet's marks, the landlord or the area's code name",
  );
  assert.equal(shopAddressQuery(sheet(), null), "صيدلية ص يوسف سمير، 12 شارع النصر، مدينة نصر، مصر", "a brick on no district names no region, and never an empty one");
  assert.equal(shopAddressWords("عمارة 4 بملك حسن شارع الجيش"), "عمارة 4 شارع الجيش", "🔴 a landlord's name never takes the street after it along");
  assert.equal(shopAddressWords("المشير - شبرا"), "المشير - شبرا", "a ش inside a word is a letter, not a street");

  const districts = (JSON.parse(readFileSync(new URL("../src/lib/geo/egypt-districts.generated.json", import.meta.url), "utf8")) as { districts: { governorate: string }[] }).districts;
  const governorates = [...new Set(districts.map((district) => district.governorate))];
  assert.equal(governorates.length, 27);
  assert.deepEqual(governorates.filter((name) => !governorateArForPlace(name)), [], "🔴 every governorate of the official map has its Arabic name, Menoufia (\"Monufia\" there) included");
  assert.equal(new Set(governorates.map((name) => governorateArForPlace(name))).size, 27, "and no two share one");
}

const asking = (rows: Row[]) => ({ phx_distributor_shops_to_locate: (args: Record<string, unknown>) => rows.slice(0, Number(args.p_limit)) });

async function oneShopIsAskedOnceAndTheAnswerIsKept() {
  const world: StandIn = { rpc: asking([shopRow("12345"), shopRow("777", { customer_name: "مستشفى السلام" }), shopRow("888")]), tables: { [TABLE]: [] } };
  const { asked, lookups } = google({
    // The third shop's address leads to a street.
    address: async () => (asked.address.length === 2 ? { lat: north(100), lng: BRICK.longitude, placeId: "road", status: "found", types: ["route"] } : { lat: north(400), lng: BRICK.longitude, placeId: "g1", status: "found", types: ["pharmacy"] }),
  });
  await withPostgrestStandIn(world, async (seen) => {
    const result = await locateDistributorShops({ limit: 10, lookups, now: NOW });
    assert.deepEqual(result.verdicts, { located: 1, not_a_shop: 1, not_one_shop: 1 });
    assert.deepEqual([result.asked, result.leftThisMonth], [2, SHOP_LOOKUPS_A_MONTH - 2], "the hospital is settled by the sheet and costs nothing");
    assert.equal(writesTo(seen, TABLE).length, 3, "a no is kept as well, so it is never asked again");
  });
  assert.equal(asked.address[0], "صيدلية ص يوسف سمير، 12 شارع النصر، مدينة نصر، محافظة القاهرة، مصر", "🔴 the shop and its address are asked together, with the region its brick's centre stands in");
  assert.deepEqual(asked.listing, ["g1"], "a street costs no second question");
  const rows = new Map(world.tables[TABLE].map((row) => [row.code_key, row]));
  assert.equal(rows.get("12345")!.google_place_id, "g1");
  assert.ok(!JSON.stringify(world.tables[TABLE]).includes("صيدلية يوسف سمير"), "🔴 Google's own name for the shop is compared and never kept");
  for (const code of ["777", "888"]) assert.deepEqual([rows.get(code)!.latitude, rows.get(code)!.google_place_id, rows.get(code)!.located_at], [null, null, null], "a shop not located holds no point");
}

async function theMonthsFreeAllowanceIsNeverPassed() {
  const used = (count: number, looked_up_at: string, verdict: string) => Array.from({ length: count }, (_, index) => ({ book: "ibn_sina", code_key: `${looked_up_at}-${verdict}-${index}`, looked_up_at, verdict }));
  const tables = {
    [TABLE]: [
      ...used(SHOP_LOOKUPS_A_MONTH - 2, "2026-12-02T10:00:00Z", "another_name"),
      ...used(40, "2026-11-20T10:00:00Z", "another_name"),
      ...used(40, "2026-12-03T10:00:00Z", "not_one_shop"),
    ],
  };
  const { asked, lookups } = google();
  await withPostgrestStandIn({ rpc: asking(["1", "2", "3", "4", "5"].map((code) => shopRow(code))), tables }, async () => {
    assert.equal(await shopLookupsLeft(NOW), 2, "last month's and the ones the sheet settled are not counted");
    const first = await locateDistributorShops({ limit: 500, lookups, now: NOW });
    assert.equal(first.asked, 2, "🔴 only what is left of the month, whatever was asked for");
  });
  assert.equal(asked.address.length, 2);

  const spent = google();
  await withPostgrestStandIn({ rpc: asking([shopRow("1")]), tables: { [TABLE]: used(SHOP_LOOKUPS_A_MONTH, "2026-12-02T10:00:00Z", "located") } }, async () => {
    assert.deepEqual(await locateDistributorShops({ limit: 10, lookups: spent.lookups, now: NOW }), { asked: 0, failed: 0, leftThisMonth: 0, verdicts: {} });
  });
  assert.equal(spent.asked.address.length, 0, "🔴 a spent month asks Google nothing");
}

async function aFailedLookupIsKeptNowhere() {
  const world: StandIn = { rpc: asking(Array.from({ length: 20 }, (_, index) => shopRow(String(1000 + index)))), tables: { [TABLE]: [] } };
  const down = google({ address: async () => ({ status: "failed" }) });
  await withPostgrestStandIn(world, async (seen) => {
    const result = await locateDistributorShops({ limit: 20, lookups: down.lookups, now: NOW });
    assert.deepEqual([result.asked, result.failed], [0, 5], "🔴 five in a row is an outage or a spent quota, so the run stops");
    assert.equal(writesTo(seen, TABLE).length, 0, "🔴 a failed lookup is not a no");
  });
  const half = google({ listing: async () => ({ status: "failed" }) });
  await withPostgrestStandIn({ ...world, tables: { [TABLE]: [] } }, async (seen) => {
    await locateDistributorShops({ limit: 1, lookups: half.lookups, now: NOW });
    assert.equal(writesTo(seen, TABLE).length, 0, "nor when only the second question failed");
  });
}

const located = (code: string, metres: number, extra: Row = {}): Row => ({
  book: "ibn_sina",
  brick_id: "b1",
  code_key: code,
  customer_code: code.padStart(10, "0"),
  distributor_code: "IS",
  google_place_id: `g-${code}`,
  latitude: north(metres),
  located_at: NOW.toISOString(),
  longitude: BRICK.longitude,
  looked_up_at: NOW.toISOString(),
  sheet_address: "12 ش النصر",
  sheet_name: "ص يوسف سمير",
  verdict: "located",
  ...extra,
});

async function aPointIsReadAgainBeforeGooglesThirtyDays() {
  const daysAgo = (days: number) => new Date(NOW.getTime() - days * 86_400_000).toISOString();
  const world: StandIn = { tables: { [TABLE]: [located("10", 100, { located_at: daysAgo(29) }), located("20", 200, { located_at: daysAgo(29.5) }), located("30", 300, { located_at: daysAgo(28.5) }), located("40", 400, { located_at: daysAgo(3) })] } };
  const { asked, lookups } = google({
    place: async (placeId) => (placeId === "g-20" ? { status: "none" } : placeId === "g-30" ? { status: "failed" } : { lat: north(150), lng: BRICK.longitude, status: "found" }),
  });
  await withPostgrestStandIn(world, async () => {
    assert.deepEqual(await refreshDistributorShopLocations({ limit: 15, lookups, now: NOW }), { gone: 1, refreshed: 1 });
  });
  assert.deepEqual(asked.place, ["g-20", "g-10", "g-30"], "the oldest first, and one of three days is not due");
  const rows = new Map(world.tables[TABLE].map((row) => [row.code_key, row]));
  assert.deepEqual([rows.get("10")!.latitude, rows.get("10")!.located_at], [north(150), NOW.toISOString()]);
  assert.equal(rows.has("20"), false, "a listing Google dropped is asked about afresh");
  assert.equal(rows.get("30")!.located_at, daysAgo(28.5), "a failed read changes nothing");

  const box = { maxLat: north(1_600), maxLon: 31.27, minLat: north(-1_600), minLon: 31.23 };
  await withPostgrestStandIn({ tables: { [TABLE]: [located("10", 100), located("20", 200, { located_at: daysAgo(31) }), located("30", 5_000), located("40", 300, { latitude: null, longitude: null, verdict: "another_name" })] } }, async () => {
    const shops = await readDistributorShopsInBox(box, NOW);
    assert.deepEqual(shops.map((shop) => shop.code), ["10"], "🔴 a point past Google's 30 days is not offered");
  });
}

const CLINICS = [{ lat: BRICK.latitude, lon: BRICK.longitude }];
const shop = (book: LocatedShop["book"], code: string, metres: number, extra: Partial<LocatedShop> = {}): LocatedShop => ({ address: "12 ش النصر", book, code, latitude: north(metres), longitude: BRICK.longitude, name: "ص يوسف سمير", placeId: `g-${code}`, ...extra });

async function aCustomerOfBothDistributorsIsOneShop() {
  await withPostgrestStandIn({ tables: {} }, async () => {
    const sightings = await sheetShopSightings([shop("ibn_sina", "12345", 400, { placeId: "g1" }), shop("pharma_overseas", "998877", 400, { placeId: "g1" }), shop("ibn_sina", "5", 700, { name: "ص الشفاء" })]);
    assert.equal(sightings.length, 2, "one Google place is one shop, whichever books it stands in");
    assert.deepEqual(sightings[0].codes, { ibnSina: "12345", pharmaOverseas: "998877" }, "and it carries both codes");
    assert.deepEqual(sightings[1].codes, { ibnSina: null, pharmaOverseas: null }, "a one-figure code is too short for the link: the key names the shop");
    const offered = recommendPharmacies(sightings, CLINICS);
    assert.deepEqual(offered.map((candidate) => [candidate.linkKey, candidate.distanceMeters]), [["manual:ibn_sina:12345", 400], ["manual:ibn_sina:5", 700]], "nearest first");
    assert.deepEqual(recommendPharmacies(sightings, CLINICS, new Set(["manual:pharma_overseas:998877"])).map((candidate) => candidate.linkKey), ["manual:ibn_sina:5"], "🔴 linked already under its other code, it is not offered twice");

    const twins = await sheetShopSightings([shop("ibn_sina", "111", 400, { placeId: "g1" }), shop("ibn_sina", "222", 400, { address: "سندبيس", placeId: "g1" })]);
    assert.deepEqual(recommendPharmacies(twins, CLINICS), [], "🔴 two codes of one book at one place: which shop stands there is unknown, so neither is offered");
  });
}

const recorded = (metres: number, extra: Partial<PharmacySighting> = {}): PharmacySighting => ({ directOrderPharmacyId: null, id: "crm-1", kind: "crm_pharmacy", lat: north(metres), lon: BRICK.longitude, name: "صيدلية يوسف سمير", nursery: false, satoCode: null, validated: true, ...extra });

async function aPlaceAPersonRecordedWins() {
  const world: StandIn = {
    tables: {
      phoenix_crm_customers: [{ id: "c-ph", is_test: false, pharmacy_pin_address: "x", pharmacy_pin_lat: north(1_200), pharmacy_pin_lon: BRICK.longitude, status: "active" }],
      phoenix_crm_pharmacy_codes: [{ code_key: "12345", crm_customer_id: "c-ph", distributor: "ibn_sina" }],
    },
  };
  await withPostgrestStandIn(world, async () => {
    const [same, other] = await sheetShopSightings([shop("ibn_sina", "12345", 400), shop("ibn_sina", "67890", 600, { name: "ص الشفاء" })]);
    assert.equal(same.validated, false, "🔴 a rep stood at this pharmacy: its sheet address is not offered as a second one");
    assert.equal(other.validated, true);
    assert.deepEqual(recommendPharmacies([same, other], CLINICS).map((candidate) => candidate.linkKey), ["manual:ibn_sina:67890"]);
  });

  await withPostgrestStandIn({ tables: {} }, async () => {
    const sighting = (await sheetShopSightings([shop("ibn_sina", "12345", 400)]))[0];
    const one = recommendPharmacies([recorded(200), sighting], CLINICS);
    assert.deepEqual(one.map((candidate) => [candidate.kind, candidate.distanceMeters]), [["crm_pharmacy", 200]], "🔴 the same name within 300 m is the shop somebody recorded, at his point");
    assert.equal(recommendPharmacies([recorded(20), sighting], CLINICS).length, 2, "380 m apart is a doubt no more");
    assert.equal(recommendPharmacies([recorded(200, { name: "صيدلية الشفاء" }), sighting], CLINICS).length, 2, "another name is another pharmacy");
    assert.deepEqual(recommendPharmacies([recorded(200, { validated: false }), sighting], CLINICS).map((candidate) => candidate.kind), ["distributor_address"], "a record nobody validated hides nothing");
  });

  // Chosen from the sheet for another customer, then recorded by a rep: it stays one pharmacy, under the first key.
  const held = { tables: { [LINKS]: [{ id: "l1", is_test: false, lat: null, lon: null, pharmacy_key: "manual:ibn_sina:12345", removed_at: null }] } };
  await withPostgrestStandIn(held, async () => {
    const sighting = (await sheetShopSightings([shop("ibn_sina", "12345", 400)]))[0];
    const [only] = recommendPharmacies([recorded(200), sighting], CLINICS);
    assert.deepEqual([only.kind, only.linkKey], ["crm_pharmacy", "manual:ibn_sina:12345"], "🔴 the key the first customer holds it under");
  });
}

function theRep(): PhoenixCrmViewer {
  const seat = { areaName: "Area", lineCode: "CNS", lineName: "CNS", occupantHrId: "CN-1", parentSeatId: null, path: [SEAT], regionName: "Cairo", seatId: SEAT, seatLabel: null, tier: "REP" } as OrgSeat;
  return { canCreate: true, hrId: "CN-1", isSuperAdmin: false, isTestPersona: false, org: { seats: new Map([[SEAT, seat]]) }, ownTerritories: [seat], waitingTerritories: [] } as unknown as PhoenixCrmViewer;
}

const customers = () => [CUSTOMER, OTHER_CUSTOMER].map((id) => ({ id, is_test: false, list_type: "PM", name: "Ahmed", seat_id: SEAT, status: "active" }));
const clinics = () => [CUSTOMER, OTHER_CUSTOMER].map((customer_id) => ({ customer_id, is_test: false, lat: BRICK.latitude, lon: BRICK.longitude, seat_id: SEAT, status: "active" }));

async function theRepLinksAShopOfTheSheet() {
  const fresh = { located_at: new Date().toISOString() };
  const world: StandIn = {
    tables: {
      [LINKS]: [],
      [TABLE]: [located("12345", 400, { ...fresh, google_place_id: "g1" }), located("998877", 400, { ...fresh, book: "pharma_overseas", distributor_code: "PS", google_place_id: "g1" })],
      phoenix_crm_customers: customers(),
      phoenix_crm_places: clinics(),
    },
  };
  const link = (customerId: string, pick: string) => linkCustomerPharmacies(theRep(), { customerId, picks: [pick], seatId: SEAT, test: "0" });
  await withPostgrestStandIn(world, async (seen) => {
    const [offered] = recommendPharmacies(await loadPharmacySightings(CLINICS), CLINICS);
    assert.equal(offered.name, "ص يوسف سمير");
    assert.ok(offered.distanceMeters <= PHARMACY_LINK_RADIUS_METERS);
    assert.deepEqual(await link(CUSTOMER, offered.key), { linked: 1, waitingForSatoCode: 0 });
    const row = writtenRow(writesTo(seen, LINKS)[0]);
    assert.deepEqual([row.origin, row.source_kind, row.source_id], ["recommended", "distributor_address", null]);
    assert.deepEqual([row.lat, row.lon], [null, null], "🔴 Google's point is never copied onto a link");
    assert.deepEqual([row.ibn_sina_code, row.pharma_overseas_code, row.pharmacy_key, row.distance_meters], ["12345", "998877", "manual:ibn_sina:12345", 400]);

    await assert.rejects(link(CUSTOMER, offered.key), /already linked to this customer/, "🔴 the same shop twice on one customer is refused");
    await link(OTHER_CUSTOMER, offered.key);
    assert.equal(writtenRow(writesTo(seen, LINKS)[1]).pharmacy_key, "manual:ibn_sina:12345", "two customers of one shop hold one pharmacy");
  });

  await withPostgrestStandIn({ ...world, failReads: { [TABLE]: { body: { code: "PGRST205", message: "no such table" }, status: 404 } } }, async () => {
    assert.deepEqual(await loadPharmacySightings(CLINICS), [], "🔴 the sheets' shops cannot be read: the rep's list still opens");
  });

  // The customer already holds it under its Pharma Overseas code, typed by hand.
  const byHand = { customer_id: CUSTOMER, id: "l9", is_test: false, lat: null, lon: null, pharmacy_key: "manual:pharma_overseas:998877", removed_at: null, seat_id: SEAT };
  // Another customer holds the shop under its Ibn Sina code, so the list says that key first.
  world.tables[LINKS] = [byHand, { ...byHand, customer_id: OTHER_CUSTOMER, id: "l8", pharmacy_key: "manual:ibn_sina:12345" }];
  await withPostgrestStandIn(world, async (seen) => {
    const [offered] = recommendPharmacies(await loadPharmacySightings(CLINICS), CLINICS);
    await assert.rejects(link(CUSTOMER, offered.key), /already linked to this customer/, "🔴 linked by hand under one code, it is not linked again under the other");
    assert.equal(writesTo(seen, LINKS).length, 0);
  });
}

export async function runDistributorShopLocationTests(): Promise<void> {
  theRule();
  theQuestionNamesTheBrickAndTheRegion();
  await oneShopIsAskedOnceAndTheAnswerIsKept();
  await theMonthsFreeAllowanceIsNeverPassed();
  await aFailedLookupIsKeptNowhere();
  await aPointIsReadAgainBeforeGooglesThirtyDays();
  await aCustomerOfBothDistributorsIsOneShop();
  await aPlaceAPersonRecordedWins();
  await theRepLinksAShopOfTheSheet();
  console.log("distributor-shop-location: PASS");
}
