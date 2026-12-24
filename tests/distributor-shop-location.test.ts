import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { PHARMACY_LINK_RADIUS_METERS, recommendPharmacies, type PharmacySighting } from "../src/lib/phoenix-crm/customer-potential-rules.ts";
import type { OrgSeat } from "../src/lib/phoenix-crm/scope.ts";
import type { PhoenixCrmViewer } from "../src/lib/phoenix-crm/server/access.ts";
import { otherBookPairs } from "../src/lib/phoenix-crm/potential-sales-rules.ts";
import { linkCustomerPharmacies, loadPharmacySightings, sheetShopSightings, sheetSourceText } from "../src/lib/phoenix-crm/server/customer-potential.ts";
import { sheetRowCanBePinned, type SheetPharmacy } from "../src/lib/venues/distributor-address-pin.ts";
import {
  ownerSaidOneShop,
  bookOf,
  EVERY_LINES_NAMED_SHOPS,
  isOfferedToEveryLine,
  linksAnyDistributor,
  SHOP_BOOK_CODES,
  shopBookOf,
  checkTurn,
  FREE_LOOKUPS_A_MONTH,
  shopBareName,
  shopDisplayName,
  shopLinkKey,
  shopSearchWords,
  verdictFromSuggestions,
  verdictFromTheListing,
  verdictFromThePoint,
  verdictFromTheSheet,
  searchedFromItsTown,
  sheetAddressesAgree,
  sheetNamesAgree,
} from "../src/lib/venues/distributor-shop-location.ts";
import {
  buyingMonths,
  checkSearchedPlaces,
  freeLookupsLeft,
  readDistributorShopsInBox,
  refreshDistributorShopLocations,
  searchDistributorShops,
  type LocatedShop,
  type ShopLookups,
} from "../src/lib/venues/distributor-shop-location-service.ts";
import { googlePharmacyIdSearch, googlePharmacySuggestions } from "../src/lib/google-maps/server.ts";
import { withPostgrestStandIn, writesTo, writtenRow, type Row, type StandIn } from "./support/postgrest-stand-in.ts";

/**
 * A pharmacy of the Ibn Sina or Pharma Overseas sheets, placed from its own sheet address and offered to the rep
 * on Customer potential (owner, 17 Dec 2026: "u will get the customer long and lat from his text addess in the
 * disb sheet … i mean pharmacies", "proceed with the 66710 look ups but use a free accurate way"). The real functions run against the shared in-memory database; Google is the
 * `lookups` each test hands in, so nothing leaves the machine.
 */

const BRICK = { latitude: 30.05, longitude: 31.25 };
const NOW = new Date("2026-12-17T08:00:00Z");
const TABLE = "distributor_shop_locations";
const CANDIDATES = "distributor_shop_candidates";
const FREE = "google_free_lookups";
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
  turn: 1,
  ...extra,
});

const SHOP = { name: "صيدلية يوسف سمير", placeId: "g1" };

/** Google answering the shop itself, 400 m north of the brick's centre; a test replaces the answer it is about. */
function google(answers: Partial<ShopLookups> = {}) {
  const asked = { listing: [] as string[], point: [] as string[], search: [] as string[], suggestions: [] as string[] };
  const lookups: ShopLookups = {
    listing: async (placeId) => {
      asked.listing.push(placeId);
      return answers.listing ? answers.listing(placeId) : { closed: false, lat: north(400), lng: BRICK.longitude, name: SHOP.name, status: "found" };
    },
    point: async (placeId) => {
      asked.point.push(placeId);
      return answers.point ? answers.point(placeId) : { lat: north(400), lng: BRICK.longitude, status: "found" };
    },
    search: async (shop) => {
      asked.search.push(shopSearchWords(shop));
      return answers.search ? answers.search(shop) : { answers: 1, placeId: SHOP.placeId };
    },
    suggestions: async (shop) => {
      asked.suggestions.push(shopBareName(shop));
      return answers.suggestions ? answers.suggestions(shop) : [SHOP];
    },
  };
  return { asked, lookups };
}

/**
 * The database's three functions, over the stand-in's own tables. What each lists is the migration's job; what
 * the service does with the answer is the test's.
 */
function database(toSearch: Row[], tables: Record<string, Row[]> = {}): StandIn {
  return {
    rpc: {
      phx_distributor_places_to_name: (args, world) => {
        const open = world.tables[CANDIDATES].filter((row) => row.google_place_id && !row.settled_at && (args.p_step === "suggestions" ? !row.suggested_at : row.suggested_at));
        const places = [...new Set(open.map((row) => row.google_place_id))].slice(0, Number(args.p_limit));
        return open
          .filter((row) => places.includes(row.google_place_id))
          .map((row) => shopRow(String(row.code_key), { address: row.sheet_address, book: row.book, customer_name: row.sheet_name, google_place_id: row.google_place_id }));
      },
      phx_distributor_shops_to_search: (args) => toSearch.slice(0, Number(args.p_limit)),
      phx_take_free_google_lookup: (args, world) => {
        const row = world.tables[FREE].find((used) => used.month === args.p_month && used.kind === args.p_kind);
        if (row && Number(row.used) >= Number(args.p_cap)) return false;
        if (row) row.used = Number(row.used) + 1;
        else world.tables[FREE].push({ kind: args.p_kind, month: args.p_month, used: 1 });
        return true;
      },
    },
    tables: { [CANDIDATES]: [], [FREE]: [], [TABLE]: [], ...tables },
  };
}

/** A shop the free search has answered for. */
const candidate = (code: string, placeId: string | null, extra: Row = {}): Row => ({
  book: "ibn_sina",
  brick_id: "b1",
  code_key: code,
  google_place_id: placeId,
  settled_at: null,
  sheet_address: "12 ش النصر",
  sheet_name: "ص يوسف سمير",
  suggested_at: null,
  ...extra,
});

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
  assert.equal(verdictFromSuggestions(sheet(), "g1", [SHOP, { name: "صيدلية محمود عزت", placeId: "g2" }]), "confirmed");
  assert.equal(verdictFromSuggestions(sheet(), "g1", [SHOP, { ...SHOP, placeId: "g2" }]), "two_of_that_name", "🔴 two pharmacies of one name near the brick: neither is taken");
  assert.equal(verdictFromSuggestions(sheet(), "g9", [SHOP]), "another_name", "🔴 the search answered one place and the name belongs to another");
  assert.equal(verdictFromSuggestions(sheet(), "g1", [{ name: "صيدلية محمود عزت", placeId: "g1" }]), "another_name", "the searched place has a name of its own, so its listing is not read");
  assert.equal(verdictFromSuggestions(sheet(), "g1", [{ name: "صيدلية محمود عزت", placeId: "g2" }]), null, "nobody of that name: the listing has to say");
  assert.equal(verdictFromSuggestions(sheet(), "g1", [{ name: "صيدلية يوسف سمير الجديدة", placeId: "g1" }]), "another_name", "🔴 the new shop is not the old one");
  assert.equal(verdictFromSuggestions(sheet({ name: "ص يوسف سمير الجديدة" }), "g1", [{ name: "صيدلية يوسف سمير الجديدة", placeId: "g1" }]), "confirmed", "unless the sheet says new as well");

  assert.deepEqual(verdictFromThePoint(sheet(), "g1", at), { latitude: at.lat, longitude: at.lng, placeId: "g1", verdict: "located" });
  assert.deepEqual(verdictFromThePoint(sheet(), "g1", { ...at, lat: north(6_000) }), { verdict: "far_from_brick" });

  const listing = { ...at, closed: false, name: "صيدلية يوسف سمير", status: "found" as const };
  assert.deepEqual(verdictFromTheListing(sheet(), "g1", listing), { latitude: at.lat, longitude: at.lng, placeId: "g1", verdict: "located" });
  assert.deepEqual(verdictFromTheListing(sheet(), "g1", { ...listing, name: "صيدلية محمود عزت" }), { verdict: "another_name" }, "🔴 another shop at the address is not this one");
  assert.deepEqual(verdictFromTheListing(sheet(), "g1", { ...listing, closed: true }), { verdict: "not_a_shop" }, "a shop Google says shut is not offered");
  assert.deepEqual(verdictFromTheListing(sheet(), "g1", { ...listing, name: "صيدلية يوسف سمير الحديثة" }), { verdict: "another_name" });
  assert.deepEqual(verdictFromTheListing(sheet(), "g1", { ...listing, lat: north(6_000) }), { verdict: "far_from_brick" });
  assert.deepEqual(verdictFromTheListing(sheet(), "g1", { status: "none" }), { verdict: "not_a_shop" });

  assert.deepEqual(buyingMonths(NOW), ["2026-11", "2026-10", "2026-09"], "the three whole months before this one");
  assert.deepEqual(buyingMonths(new Date("2026-12-31T22:30:00Z")), ["2026-12", "2026-11", "2026-10"], "it is already January in Cairo");
}

/** The search is asked in the words its accuracy was measured with, so a change here is a change to measure again. */
function theWordsAskedAreTheMeasuredOnes() {
  assert.ok(checkTurn(1_000_003, 1) < checkTurn(3, 2), "a shop with a single answer, a buyer or not, comes before a buyer with two");
  assert.equal(shopSearchWords(sheet({ brickName: "مدينة قنا - Qena 1", name: "صيدلية الامل - دشنا" })), "صيدلية الامل - دشنا، مدينة قنا", "🔴 the shop and its brick, without the area's code name");
  assert.equal(shopBareName(sheet({ name: "صيدلية الامل - دشنا" })), "صيدلية الامل", "the search box gets the name alone");
  assert.equal(shopBareName(sheet({ name: "الشفاء ن" })), "صيدلية الشفاء");
}

/** 🔴 One more field in that mask and every search of 60,000 is paid. */
/** The brick دمنهور شبراخيت: its one centre stands in Shubrakhit, 23 km from Damanhour (owner, 18 Dec 2026: "Fix Damanhour first"). */
const DAMANHOUR = { latitude: 31.0424566, longitude: 30.4727503 };
const SHUBRAKHIT = { latitude: 31.0282981, longitude: 30.7129784 };

async function aDamanhourShopIsSearchedFromDamanhour() {
  const twoTowns = (address: string, name = "احمد يحيى") => searchedFromItsTown(sheet({ address, brickCentre: { latitude: 31.02776, longitude: 30.70934 }, brickId: "B182-1", brickName: "دمنهور شبراخيت", name }));
  assert.deepEqual([twoTowns("ش/ عرابى – دمنهور").brickCentre, twoTowns("ش/ عرابى – دمنهور").brickName], [DAMANHOUR, "دمنهور"], "🔴 a Damanhour shop is searched around Damanhour, never around Shubrakhit 23 km away");
  assert.deepEqual(twoTowns("امام مستشفى الحميات بندر دمنهو").brickCentre, DAMANHOUR, "the sheet cuts an address at 30 letters, and دمنهو is still Damanhour");
  assert.deepEqual([twoTowns("خلف مسجد السلام شبراخيت").brickCentre, twoTowns("خلف مسجد السلام شبراخيت").brickName], [SHUBRAKHIT, "شبراخيت"], "a Shubrakhit shop is searched around Shubrakhit, and without دمنهور in the words");
  assert.deepEqual(twoTowns("ش المحطة", "احمد يحيى دمنهور").brickCentre, DAMANHOUR, "an address naming no town: the name says which");
  assert.equal(twoTowns("طريق دمنهور شبراخيت").brickName, "دمنهور شبراخيت", "naming both towns, it stays on its brick");
  assert.equal(twoTowns("قرية الدفراوى").brickName, "دمنهور شبراخيت", "naming neither, it stays on its brick");
  assert.deepEqual(searchedFromItsTown(sheet({ address: "ش دمنهور", brickName: "مدينة نصر" })), sheet({ address: "ش دمنهور", brickName: "مدينة نصر" }), "🔴 every other brick is searched from its own centre, whatever its address names");

  const asked: { centre: unknown; words: string }[] = [];
  const { lookups } = google({ search: async (shop) => (asked.push({ centre: shop.brickCentre, words: shopSearchWords(shop) }), { answers: 1, placeId: "g1" }) });
  const row = shopRow("44", { address: "ش/ عرابى – دمنهور", brick_id: "B182-1", brick_latitude: 31.02776, brick_longitude: 30.70934, brick_name: "دمنهور شبراخيت", customer_name: "احمد يحيى دمنهور" });
  await withPostgrestStandIn(database([row]), async () => {
    await searchDistributorShops({ limit: 5, lookups, now: NOW });
  });
  assert.deepEqual(asked, [{ centre: DAMANHOUR, words: "صيدلية احمد يحيى دمنهور، دمنهور" }], "🔴 and the search itself is asked around Damanhour");
}

/**
 * Two villages too far from their brick's one town centre (owner, 22 Dec 2026, AI-0026's Minia 2 sheet:
 * "find a Google pin since they have codes"). The rows and Google's point are the real ones of that day.
 */
const BADRAMAN = { latitude: 27.66577, longitude: 30.7420257 };
const RAWDA = { latitude: 27.8003229, longitude: 30.8609387 };

function twoVillagesAreSearchedFromTheirOwnCentre() {
  const deirMawas = (address: string, name: string) => sheet({ address, brickCentre: { latitude: 27.6403156, longitude: 30.8517334 }, brickId: "B132-36", brickName: "دير مواس", name });
  const mallawi = (address: string, name: string) => sheet({ address, brickCentre: { latitude: 27.735907, longitude: 30.844808 }, brickId: "B204-2", brickName: "ملاوى", name });

  const shaimaa = deirMawas("البدرمان ـ مركز ديرمواس ـ المن", "الشيماء عادل الجديدة ـ البدرم");
  const googles = { lat: 27.6659002, lng: 30.7402678 };
  assert.equal(verdictFromThePoint(shaimaa, "g1", googles).verdict, "far_from_brick", "from the دير مواس centre, 11.3 km away, the village's shop is refused");
  assert.deepEqual([searchedFromItsTown(shaimaa).brickCentre, searchedFromItsTown(shaimaa).brickName], [BADRAMAN, "البدرمان"], "🔴 an البدرمان shop is searched around البدرمان");
  assert.equal(verdictFromThePoint(searchedFromItsTown(shaimaa), "g1", googles).verdict, "located", "🔴 and Google's صيدلية الشيماء عادل, 351 m from Dr منصور's clinic, is placed");
  assert.equal(verdictFromTheListing(searchedFromItsTown(shaimaa), "g1", { closed: false, name: "صيدلية الشيماء عادل", status: "found", ...googles }).verdict, "located", "the listing bears its name");
  assert.equal(shopSearchWords(searchedFromItsTown(shaimaa)), "صيدلية الشيماء عادل الجديدة ـ البدرم، البدرمان", "the search names the village");
  assert.deepEqual(searchedFromItsTown(deirMawas("ش المرسى بو العباس", "مصطفى سيد البدرمان ن.م")).brickCentre, BADRAMAN, "an address naming no village: the name says which");
  assert.equal(searchedFromItsTown(deirMawas("ش الجيش ديرمواس", "حمادة محمود")).brickName, "دير مواس", "a دير مواس shop keeps its brick's centre");

  const nadia = mallawi("قرية الروضة ملوىمايكل عادل", "ناديه محمد");
  assert.deepEqual([searchedFromItsTown(nadia).brickCentre, searchedFromItsTown(nadia).brickName], [RAWDA, "الروضة"], "🔴 a الروضة shop is searched around الروضة, 7 km from the ملوى centre");
  assert.equal(verdictFromThePoint(searchedFromItsTown(nadia), "g2", { lat: 27.7978548, lng: 30.8584311 }).verdict, "located", "a point by Dr زين's clinic is placed");
  assert.deepEqual(searchedFromItsTown(mallawi("الروضه البلد", "")).brickCentre, RAWDA, "the sheet's الروضه, with ه, is the village too");
  assert.equal(searchedFromItsTown(mallawi("ش الجلاء ملوى", "هاني شوقي")).brickName, "ملاوى", "a ملوى shop keeps its brick's centre");
}

/**
 * Seven villages from the Pedia sheets (owner, 22 Dec 2026: "FIND THE PEDIA NOW", then "deep audit, find an accurate
 * location"). The rows, the brick centres and Google's points are the real ones of that day; each point stands in the
 * village OpenStreetMap names, and العباسية's beside Google's own العباسية post office.
 */
function sevenPediaVillagesAreSearchedFromTheirOwnCentre() {
  const cases: Array<{ address: string; brick: [string, string, number, number]; google: [number, number]; name: string; village: string }> = [
    { address: "دمياط الجديدة . الحي الخامس .", brick: ["B207-1", "دمياط", 31.41754, 31.81444], google: [31.43312, 31.65256], name: "رشا ايوب دمياط الجديدة", village: "دمياط الجديدة" },
    { address: "العباسية مركز كفر سعد", brick: ["B207-6", "كفر سعد", 31.35397, 31.68491], google: [31.39097, 31.63981], name: "الطبلاوي كفر سعد", village: "العباسية" },
    { address: "دفش - سمالوط", brick: ["B130-38", "سمالوط", 28.31395, 30.71034], google: [28.36095, 30.71391], name: "ميرفت نصحى-دفش", village: "دفش" },
    { address: "بنى محمد المراونه- مركز ابنوب", brick: ["B161-M1", "أبنوب", 27.26498, 31.15409], google: [27.28331, 31.07231], name: "احمد عبد الباسط- بنى محمد", village: "بني محمديات" },
    { address: "ش الفداء ابشنا بم", brick: ["B191-2", "مدينة بنى سويف", 29.06613, 31.09939], google: [29.14654, 31.05171], name: "احمد محمد شعبان", village: "إبشنا" },
    { address: "قرية كوم الفرج مركز ابو المطام", brick: ["B155-1", "أبو المطامير", 30.91176, 30.17185], google: [30.97631, 30.05538], name: "فؤاد عبد الهادى سلام كوم الفرج", village: "كوم الفرج" },
    { address: "منيه شنتنا عياش المحله", brick: ["B192-1", "المحله الكبرى", 30.96967, 31.16808], google: [30.92937, 31.13659], name: "الاء محمد عصام الدين الباز", village: "منية شنتنا عياش" },
  ];
  for (const c of cases) {
    const shop = sheet({ address: c.address, brickCentre: { latitude: c.brick[2], longitude: c.brick[3] }, brickId: c.brick[0], brickName: c.brick[1], name: c.name });
    const point = { lat: c.google[0], lng: c.google[1] };
    assert.equal(verdictFromThePoint(shop, "g", point).verdict, "far_from_brick", `from the ${c.brick[1]} centre, the ${c.village} shop is refused`);
    assert.equal(searchedFromItsTown(shop).brickName, c.village, `🔴 a ${c.village} shop is searched around ${c.village}`);
    assert.equal(verdictFromThePoint(searchedFromItsTown(shop), "g", point).verdict, "located", `🔴 and Google's listing in ${c.village} is placed`);
  }
  const damietta = (address: string, name = "محمد") => searchedFromItsTown(sheet({ address, brickCentre: { latitude: 31.41754, longitude: 31.81444 }, brickId: "B207-1", brickName: "دمياط", name })).brickName;
  assert.equal(damietta("32840الحى الخامس مج28قطعه", "محمد جمال بحيرى"), "دمياط الجديدة", "the Ibn Sina row names only its district, and the fifth district is New Damietta's");
  assert.equal(damietta("دمياط – شارع الكوبري الجديد"), "دمياط", "🔴 old Damietta's new bridge is not New Damietta");
  assert.equal(damietta("كفر سعددمياط ش المستشفى الجديدة"), "دمياط", "nor is a new hospital");
  assert.equal(damietta("0 دمياط", "وليد دمياط الجديدة"), "دمياط الجديدة", "an address naming no district: the name says New Damietta");
  const kafrSaad = (name: string) => searchedFromItsTown(sheet({ address: "ش الجيش كفر سعد", brickCentre: { latitude: 31.35397, longitude: 31.68491 }, brickId: "B207-6", brickName: "كفر سعد", name })).brickName;
  assert.equal(kafrSaad("محمد العباسي"), "كفر سعد", "a pharmacist called العباسي is not the village العباسية");
}

/**
 * The towns behind the last PM customers with no pharmacy near them (owner, 24 Dec 2026). The rows, the brick centres
 * and Google's points are the real ones of that evening; الرياض in its own brick is read by the town's own streets.
 */
function theTownsOfTheLastCustomersAreSearchedFromTheirOwnCentre() {
  const cases: Array<{ address: string; brick: [string, string, number, number]; google: [number, number]; name: string; town: string }> = [
    { address: "الطريق السياحي سنهور القبلية س", brick: ["B125-10", "سنورس - فيوم", 29.4055739, 30.8660436], google: [29.4087214, 30.7704092], name: "عبد التواب معيوف-سنهور", town: "سنهور" },
    { address: "ش 23 يوليو مبنى الجمعية الزراع", brick: ["B200-1", "مركز الرياض", 31.286529, 30.964687], google: [31.2405469, 30.9429313], name: "هبة الله محمود عبد العظيم-الري", town: "الرياض" },
    { address: "الشراقوه - الرياض - كفر الشيخ", brick: ["B200-1", "مركز الرياض", 31.286529, 30.964687], google: [31.2448472, 30.941726], name: "محمد عبد الله شيحة", town: "الرياض" },
    { address: "ش البحر ابوشعيشع الرياض", brick: ["B200-1", "مركز الرياض", 31.286529, 30.964687], google: [31.2424846, 30.9461032], name: "سميرةنزيه", town: "الرياض" },
    { address: "الرياض الرياض", brick: ["B199-8", "دسوق", 31.134096, 30.646038], google: [31.2398632, 30.9466496], name: "المدينة", town: "الرياض" },
    { address: "محل 10 السنتر التجاري ح الاهرا", brick: ["B195-7", "الهرم", 30.0024864, 31.1826935], google: [29.9796901, 31.0972838], name: "شيري وشريف /ح الاهرام    ن", town: "حدائق الأهرام" },
    { address: "صفط ترابالمحلة الكبرىبم محمد", brick: ["B192-1", "المحله الكبرى", 30.96967, 31.16808], google: [30.8960788, 31.1194839], name: "محمد خالد ليمون", town: "صفط تراب" },
    { address: "بنى محمدالشهابيةابنوب اسيوط", brick: ["B181-1", "مدينة أسيوط", 27.1801994, 31.1898782], google: [27.2834067, 31.083015], name: "محمد عبدالمحسن مصطفى الجديدة", town: "بني محمديات" },
  ];
  for (const c of cases) {
    const shop = sheet({ address: c.address, brickCentre: { latitude: c.brick[2], longitude: c.brick[3] }, brickId: c.brick[0], brickName: c.brick[1], name: c.name });
    const point = { lat: c.google[0], lng: c.google[1] };
    assert.equal(verdictFromThePoint(shop, "g", point).verdict, "far_from_brick", `from the ${c.brick[1]} centre, ${c.name} is refused`);
    assert.equal(searchedFromItsTown(shop).brickName, c.town, `🔴 ${c.name} is searched around ${c.town}`);
    assert.equal(verdictFromThePoint(searchedFromItsTown(shop), "g", point).verdict, "located", `🔴 and Google's listing in ${c.town} is placed`);
  }
  const riyad = (address: string, name: string) => searchedFromItsTown(sheet({ address, brickCentre: { latitude: 31.286529, longitude: 30.964687 }, brickId: "B200-1", brickName: "مركز الرياض", name })).brickName;
  assert.equal(riyad("عزبة السياح الرغامة الرياض", "أسماء مصطفي محمد"), "مركز الرياض", "🔴 a village of the markaz keeps the brick's centre");
  assert.equal(riyad("الرياض خلف مركز الشرطة بملك مح", "محمد جمال الدين ن م – الرياض"), "الرياض", "an address that opens with the town is in the town");
  const haram = (address: string) => searchedFromItsTown(sheet({ address, brickCentre: { latitude: 30.0024864, longitude: 31.1826935 }, brickId: "B195-7", brickName: "الهرم", name: "محمد" })).brickName;
  assert.equal(haram("ش الهرم محطة المريوطية"), "الهرم", "El Haram street is not Hadayek El Ahram");
}

async function theSearchAsksForTheIdAlone() {
  const key = process.env.GOOGLE_MAPS_SERVER_KEY;
  process.env.GOOGLE_MAPS_SERVER_KEY = "test-key";
  try {
    let answer: { body: unknown; status: number } = { body: { places: [{ id: "g1" }, { id: "g2" }] }, status: 200 };
    await withPostgrestStandIn({ outbound: () => answer, tables: {} }, async (seen) => {
      const centre = { lat: BRICK.latitude, lng: BRICK.longitude };
      assert.deepEqual(await googlePharmacyIdSearch("صيدلية الامل، قنا", centre, 5), { answers: 2, placeId: "g1" });
      assert.equal(seen[0].headers.get("x-goog-fieldmask"), "places.id", "🔴 the id and nothing else is what Google gives free without a limit");
      answer = { body: {}, status: 200 };
      assert.deepEqual(await googlePharmacyIdSearch("x", centre, 5), { answers: 0, placeId: "" }, "no pharmacy is an answer");
      assert.deepEqual(await googlePharmacySuggestions("x", centre, 5), []);
      answer = { body: { suggestions: [{ placePrediction: { placeId: "g1", structuredFormat: { mainText: { text: SHOP.name } } } }, { queryPrediction: {} }] }, status: 200 };
      assert.deepEqual(await googlePharmacySuggestions("x", centre, 5), [SHOP]);
      answer = { body: {}, status: 429 };
      assert.deepEqual([await googlePharmacyIdSearch("x", centre, 5), await googlePharmacySuggestions("x", centre, 5)], [null, null], "🔴 a refusal is not an answer");
    });
  } finally {
    if (key === undefined) delete process.env.GOOGLE_MAPS_SERVER_KEY;
    else process.env.GOOGLE_MAPS_SERVER_KEY = key;
  }
}

async function everyShopIsSearchedAndItsPlaceChecked() {
  const world = database([
    shopRow("12345"),
    shopRow("998877", { book: "pharma_overseas", distributor_code: "PS" }),
    shopRow("777", { customer_name: "مستشفى السلام" }),
    shopRow("888", { customer_name: "ص الشفاء" }),
    shopRow("999", { customer_name: "ص الندى" }),
  ]);
  const { asked, lookups } = google({
    listing: async () => ({ closed: false, lat: north(700), lng: BRICK.longitude, name: "صيدلية الشفاء", status: "found" }),
    search: async (shop) => ({ answers: shop.name.includes("الشفاء") ? 5 : 1, placeId: shop.name.includes("الشفاء") ? "g8" : shop.name.includes("الندى") ? "" : "g1" }),
    suggestions: async (shop) => (shop.name.includes("الشفاء") ? [] : [SHOP]),
  });
  await withPostgrestStandIn(world, async () => {
    assert.deepEqual(await searchDistributorShops({ limit: 10, lookups, now: NOW }), { failed: 0, found: 3, searched: 4, settledByTheSheet: 1 });
    assert.deepEqual(world.tables[FREE], [], "🔴 the search has no monthly limit, so it takes nothing from the allowance");
    assert.equal(world.tables[CANDIDATES].find((row) => row.code_key === "999")!.google_place_id, null, "nothing found is kept, so it is not searched every hour");
    const turns = new Map(world.tables[CANDIDATES].map((row) => [row.code_key, row.turn]));
    assert.deepEqual([turns.get("12345"), turns.get("888")], [1, 1_500_001], "🔴 a long answer waits: the month's free checks go where the search knew the name");

    const first = await checkSearchedPlaces("suggestions", { limit: 10, lookups, now: NOW });
    assert.deepEqual(first, { failed: 0, places: 2, verdicts: { located: 2 }, waitingForTheListing: 1 });
    assert.deepEqual([asked.suggestions.length, asked.point], [2, ["g1"]], "🔴 one check and one point serve both books' rows of a place");
    const second = await checkSearchedPlaces("listing", { limit: 10, lookups, now: NOW });
    assert.deepEqual([second.verdicts, asked.listing], [{ located: 1 }, ["g8"]], "only the place the search box said nothing about is read");
    assert.deepEqual(await freeLookupsLeft(NOW), { listing: FREE_LOOKUPS_A_MONTH.listing - 1, point: FREE_LOOKUPS_A_MONTH.point - 1, suggestion: FREE_LOOKUPS_A_MONTH.suggestion - 2 });

    assert.equal((await checkSearchedPlaces("suggestions", { limit: 10, lookups, now: NOW })).places, 0, "a settled place is asked about once");
  });
  const rows = new Map(world.tables[TABLE].map((row) => [row.code_key, row]));
  assert.deepEqual(["12345", "998877", "888"].map((code) => rows.get(code)!.google_place_id), ["g1", "g1", "g8"]);
  assert.deepEqual([rows.get("777")!.verdict, rows.get("777")!.latitude], ["not_one_shop", null]);
  assert.ok(!JSON.stringify(world.tables).includes(SHOP.name), "🔴 Google's own name for the shop is compared and never kept");
}

async function theMonthsFreeAllowanceIsNeverPassed() {
  const used = (kind: "listing" | "point" | "suggestion", left: number): Row => ({ kind, month: "2026-12", used: FREE_LOOKUPS_A_MONTH[kind] - left });
  const five = ["1", "2", "3", "4", "5"].map((code) => candidate(code, `g-${code}`));
  const world = database([], { [CANDIDATES]: five, [FREE]: [used("suggestion", 2), { kind: "suggestion", month: "2026-11", used: 9_000 }, used("point", 1)] });
  const { asked, lookups } = google({ suggestions: async (shop) => [{ ...SHOP, placeId: `g-${shop.customerCode.replace(/^0+/, "")}` }] });
  await withPostgrestStandIn(world, async () => {
    const run = await checkSearchedPlaces("suggestions", { limit: 500, lookups, now: NOW, parallel: 3 });
    assert.deepEqual([asked.suggestions.length, asked.point.length], [2, 1], "🔴 only what is left of the month, whatever was asked for");
    assert.deepEqual([run.verdicts, run.waitingForTheListing], [{ located: 1 }, 1], "a confirmed shop with no free point left waits for the listing");
    await checkSearchedPlaces("suggestions", { limit: 500, lookups, now: NOW });
    assert.equal(asked.suggestions.length, 2, "🔴 a spent month asks Google nothing");
  });
}

async function aFailedLookupIsKeptNowhere() {
  const many = Array.from({ length: 20 }, (_, index) => String(1000 + index));
  const searching = database(many.map((code) => shopRow(code)));
  await withPostgrestStandIn(searching, async (seen) => {
    const result = await searchDistributorShops({ limit: 20, lookups: google({ search: async () => null }).lookups, now: NOW });
    assert.deepEqual([result.searched, result.failed], [0, 5], "🔴 five in a row is an outage or a refused key, so the run stops");
    assert.deepEqual([writesTo(seen, CANDIDATES).length, writesTo(seen, TABLE).length], [0, 0], "🔴 a failed question is not a no");
  });
  const down = google({ listing: async () => ({ status: "failed" }), suggestions: async () => null });
  await withPostgrestStandIn(database([], { [CANDIDATES]: [candidate("1", "g1"), candidate("2", "g2", { suggested_at: NOW.toISOString() })] }), async (seen) => {
    await checkSearchedPlaces("suggestions", { limit: 5, lookups: down.lookups, now: NOW });
    await checkSearchedPlaces("listing", { limit: 5, lookups: down.lookups, now: NOW });
    assert.deepEqual([writesTo(seen, CANDIDATES).length, writesTo(seen, TABLE).length], [0, 0]);
  });
  const world = database([], { [CANDIDATES]: [candidate("1", "g1")] });
  await withPostgrestStandIn(world, async () => {
    await checkSearchedPlaces("suggestions", { limit: 5, lookups: google({ point: async () => ({ status: "failed" }) }).lookups, now: NOW });
    assert.deepEqual([world.tables[TABLE].length, world.tables[CANDIDATES][0].settled_at], [0, null], "nor when only the point failed: the listing step takes it");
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
  const world = database([], { [CANDIDATES]: [candidate("20", "g-20")], [TABLE]: [located("10", 100, { located_at: daysAgo(29) }), located("11", 100, { book: "pharma_overseas", google_place_id: "g-10", located_at: daysAgo(29) }), located("20", 200, { located_at: daysAgo(29.5) }), located("30", 300, { located_at: daysAgo(28.5) }), located("40", 400, { located_at: daysAgo(3) })] });
  const { asked, lookups } = google({
    point: async (placeId) => (placeId === "g-20" ? { status: "none" } : placeId === "g-30" ? { status: "failed" } : { lat: north(150), lng: BRICK.longitude, status: "found" }),
  });
  await withPostgrestStandIn(world, async () => {
    assert.deepEqual(await refreshDistributorShopLocations({ limit: 15, lookups, now: NOW }), { gone: 1, handedOver: 0, refreshed: 1 });
  });
  assert.deepEqual(asked.point, ["g-20", "g-10", "g-30"], "the oldest first, one read for both books' rows, and one of three days is not due");
  const rows = new Map(world.tables[TABLE].map((row) => [row.code_key, row]));
  assert.deepEqual([rows.get("10")!.latitude, rows.get("10")!.located_at], [north(150), NOW.toISOString()]);
  assert.equal(rows.get("11")!.latitude, north(150));
  assert.deepEqual([rows.has("20"), world.tables[CANDIDATES].length], [false, 0], "a listing Google dropped is searched afresh");
  assert.equal(rows.get("30")!.located_at, daysAgo(28.5), "a failed read changes nothing");

  const box = { maxLat: north(1_600), maxLon: 31.27, minLat: north(-1_600), minLon: 31.23 };
  await withPostgrestStandIn({ tables: { [TABLE]: [located("10", 100), located("20", 200, { located_at: daysAgo(31) }), located("30", 5_000), located("40", 300, { latitude: null, longitude: null, verdict: "another_name" })] } }, async () => {
    const shops = await readDistributorShopsInBox(box, NOW);
    assert.deepEqual(shops.map((shop) => shop.code), ["10"], "🔴 a point past Google's 30 days is not offered");
  });
}

/** Owner, 17 Dec 2026: "save the pin the pharmacy will not change its location", then "Rep's GPS becomes the pin". */
async function aShopAPersonStoodAtIsNeverAskedAgain() {
  const daysAgo = (days: number) => new Date(NOW.getTime() - days * 86_400_000).toISOString();
  const world = database([], {
    [TABLE]: [
      located("50", 100, { located_at: daysAgo(29.9) }),
      located("60", 200, { located_at: daysAgo(29.5) }),
      located("70", 300, { google_place_id: "g-70", located_at: daysAgo(29) }),
      located("71", 300, { book: "pharma_overseas", google_place_id: "g-70", located_at: daysAgo(29) }),
    ],
    phoenix_crm_customers: [{ id: "c-ph", is_test: false, pharmacy_pin_address: "x", pharmacy_pin_lat: north(120), pharmacy_pin_lon: BRICK.longitude, status: "active" }],
    phoenix_crm_pharmacy_codes: [
      { code_key: "50", crm_customer_id: "c-ph", distributor: "ibn_sina" },
      { code_key: "70", crm_customer_id: "c-ph", distributor: "ibn_sina" },
    ],
  });
  const { asked, lookups } = google({ point: async () => ({ lat: north(150), lng: BRICK.longitude, status: "found" }) });
  await withPostgrestStandIn(world, async () => {
    assert.deepEqual(await refreshDistributorShopLocations({ limit: 15, lookups, now: NOW }), { gone: 0, handedOver: 1, refreshed: 2 });
  });
  assert.deepEqual(asked.point, ["g-60", "g-70"], "🔴 a shop a rep stood at is never asked about again; a place that also holds a shop nobody stood at still is");
  const rows = new Map(world.tables[TABLE].map((row) => [row.code_key, row]));
  assert.deepEqual(
    [rows.get("50")!.verdict, rows.get("50")!.google_place_id, rows.get("50")!.latitude, rows.get("50")!.longitude, rows.get("50")!.located_at],
    ["placed_by_a_person", null, null, null, null],
    "🔴 and Google's point is deleted, as its 30 days require: the rep's own pin is the one kept",
  );
  assert.deepEqual([rows.get("70")!.verdict, rows.get("71")!.latitude], ["located", north(150)]);
}

/** Owner, 24 Dec 2026: Customer Validation validates a pharmacy at this point, so its copies keep Google's 30 days too. 🔴 Only its copies. */
async function theCopiesOfAPointMoveWithIt() {
  const daysAgo = (days: number) => new Date(NOW.getTime() - days * 86_400_000).toISOString();
  const copy = (id: string, metres: number, extra: Row = {}): Row => ({ captured_latitude: north(metres), captured_longitude: BRICK.longitude, captured_at: null, evidence_status: "pending", id, location_source: "shop_point", ...extra });
  const world = database([], {
    marketing_pharmacies: [copy("m-10", 100), copy("m-11", 130), copy("m-20", 200), copy("m-50", 500), copy("desk", 100, { captured_at: daysAgo(9), location_source: null }), copy("desk-20", 200, { captured_at: daysAgo(9), location_source: null })],
    phoenix_crm_customers: [{ id: "c-ph", is_test: false, pharmacy_pin_address: "x", pharmacy_pin_lat: north(520), pharmacy_pin_lon: BRICK.longitude, status: "active" }],
    phoenix_crm_pharmacy_codes: [{ code_key: "50", crm_customer_id: "c-ph", distributor: "ibn_sina" }],
    // One listing read on two days: its two books hold two points, and each point has its own copy.
    [TABLE]: [located("10", 100, { located_at: daysAgo(29) }), located("11", 130, { book: "pharma_overseas", google_place_id: "g-10", located_at: daysAgo(3) }), located("20", 200, { located_at: daysAgo(29) }), located("50", 500, { located_at: daysAgo(29) })],
  });
  const { lookups } = google({ point: async (placeId) => (placeId === "g-20" ? { status: "none" } : { lat: north(150), lng: BRICK.longitude, status: "found" }) });
  await withPostgrestStandIn(world, async () => {
    await refreshDistributorShopLocations({ limit: 15, lookups, now: NOW });
  });
  const row = (id: string) => world.tables.marketing_pharmacies.find((entry) => entry.id === id)!;
  const at = (id: string) => row(id).captured_latitude;
  assert.equal(at("m-10"), north(150), "🔴 a pharmacy validated at the shop's point takes the fresh reading with it");
  assert.equal(at("m-11"), north(150), "🔴 so does the copy of the place's other point, or it would outlive its 30 days");
  assert.deepEqual([at("m-20"), row("m-20").location_source], [null, "shop_point"], "🔴 and loses it with a listing Google dropped, marked so the hourly pass places it again");
  assert.deepEqual([at("m-50"), row("m-50").location_source], [north(520), "phoenix_crm"], "where a rep stood there since, his own place is kept, and says it is his");
  assert.deepEqual([at("desk"), at("desk-20")], [north(100), north(200)], "🔴 a pin a person put on Google's own spot is never moved and never emptied");

  // 🔴 A shop asked about again, because its sheet row changed, lets its old point go: the copies go with it, unless
  // another book still holds that very point and renews it for them.
  const again = database([], {
    [CANDIDATES]: [candidate("12345", "g1"), candidate("60", "g1"), candidate("70", null)],
    marketing_pharmacies: [copy("old", 900), copy("shared", 800)],
    [TABLE]: [located("12345", 900), located("60", 800), located("61", 800, { book: "pharma_overseas", google_place_id: "g-60" })],
  });
  await withPostgrestStandIn(again, async () => {
    await checkSearchedPlaces("suggestions", { limit: 5, lookups: google({ point: async () => ({ lat: north(150), lng: BRICK.longitude, status: "found" }), suggestions: async () => [SHOP] }).lookups, now: NOW });
  });
  assert.deepEqual(again.tables[TABLE].map((entry) => [entry.code_key, entry.latitude]), [["12345", north(150)], ["60", north(150)], ["61", north(800)]]);
  assert.deepEqual(again.tables.marketing_pharmacies.map((entry) => entry.captured_latitude), [north(150), north(800)]);

  // A copy that could not be moved holds its point back: the two never part.
  const stuck = database([], { marketing_pharmacies: [copy("m-10", 100)], [TABLE]: [located("10", 100, { located_at: daysAgo(29) })] });
  await withPostgrestStandIn({ ...stuck, failWrites: { marketing_pharmacies: { body: { code: "XX000", message: "down" }, status: 500 } } }, async () => {
    assert.equal((await refreshDistributorShopLocations({ limit: 15, lookups, now: NOW })).refreshed, 0);
  });
  assert.equal(stuck.tables[TABLE][0].latitude, north(100), "🔴 the point waits for the next hour with its copy");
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
    assert.deepEqual(recommendPharmacies(twins, CLINICS), [], "🔴 one name at two addresses is two branches, and Google gave both one spot: which stands there is unknown, so neither is offered");
    const one = await sheetShopSightings([shop("ibn_sina", "111", 400, { placeId: "g1" }), shop("ibn_sina", "222", 400, { placeId: "g1" })]);
    assert.deepEqual(
      recommendPharmacies(one, CLINICS).map((candidate) => [candidate.linkKey, candidate.distanceMeters]),
      [["manual:ibn_sina:111", 400]],
      "🔴 two codes of one book under one name at one address are one shop, offered once (owner, 18 Dec 2026)",
    );
    assert.deepEqual(one[0].codes, { ibnSina: "111/222", pharmaOverseas: null }, "and it carries both codes, so the sales of both count");
    const held = await sheetShopSightings([shop("ibn_sina", "111", 400, { placeId: "g1", name: "معوض صوابى أبو حمص", address: "أبو حمص ارض الارشاد الزراعى" }), shop("ibn_sina", "222", 400, { placeId: "g1", name: "معوض الصوابي", address: "ابو حمص" })]);
    assert.equal(recommendPharmacies(held, CLINICS).length, 1, "🔴 one name and one address standing inside the others are one shop");
    const long = await sheetShopSightings([shop("pharma_overseas", "0001556095", 400, { placeId: "g1" }), shop("pharma_overseas", "1512197", 400, { placeId: "g1" }), shop("pharma_overseas", "0001501473000", 400, { placeId: "g1" }), shop("pharma_overseas", "77", 400, { placeId: "g1" })]);
    assert.deepEqual(long[0].codes, { ibnSina: null, pharmaOverseas: "0001556095/1512197" }, "a link holds 30 characters: the codes that fit are kept, and a code too short for a link is not one of them");
    const two = await sheetShopSightings([shop("ibn_sina", "111", 400, { placeId: "g1" }), shop("ibn_sina", "222", 400, { placeId: "g1", name: "ص الشفاء" })]);
    assert.deepEqual(recommendPharmacies(two, CLINICS), [], "🔴 two codes of one book at one place under two names: which shop stands there is unknown, so neither is offered");
    // 🔴 الشيماء عادل (owner, 22 Dec 2026: "Yes, one shop"): his word about these two codes, and no other.
    const shaimaa = (first: string, second: string) => sheetShopSightings([
      shop("pharma_overseas", first, 200, { placeId: "g-shaimaa", name: "الشيماء عادل الجديدة ـ البدرم", address: "البدرمان ـ مركز ديرمواس ـ المن" }),
      shop("pharma_overseas", second, 200, { placeId: "g-shaimaa", name: "ن.م الشيماء عادل البدرمان", address: "نزلة البدرمان ديرمواس المنيا" }),
    ]);
    const said = await shaimaa("1581383", "0001572095");
    assert.equal(recommendPharmacies(said, CLINICS).length, 1, "🔴 two codes the owner said are one shop are offered, once");
    assert.deepEqual(said[0].codes, { ibnSina: null, pharmaOverseas: "1581383/0001572095" }, "and the link carries both, so the sales of both count");
    assert.deepEqual(recommendPharmacies(await shaimaa("1581383", "1572096"), CLINICS), [], "🔴 the same names under a code he did not name stay held back");
    assert.equal(ownerSaidOneShop("ibn_sina", ["1581383", "1572095"]), false, "🔴 his word is about the Pharma Overseas codes, never the same codes in another book");
    // 🔴 مينا جورجى / ميرا ملاك (owner, 22 Dec 2026: "مكان ميرا ملاك هي نفس الصيدليه"), Ibn Sina 406104 and 445691.
    const mina = await sheetShopSightings([
      shop("ibn_sina", "406104", 300, { placeId: "g-mina", name: "مينا جورجى", address: "ش بورسعيد العدوه بم" }),
      shop("ibn_sina", "445691", 300, { placeId: "g-mina", name: "ميرا ملاك", address: "ش الشئون الاجتماعيةالعدوهبم" }),
      shop("pharma_overseas", "0001552198", 300, { placeId: "g-mina", name: "ميرا ملاك-العدوه", address: "ش الشئون الاجتماعيه-العدوه-الم" }),
    ]);
    assert.equal(recommendPharmacies(mina, CLINICS).length, 1, "🔴 Ibn Sina 406104 and 445691 are one shop on his word, offered once");
    assert.deepEqual(mina[0].codes, { ibnSina: "406104/445691", pharmaOverseas: "0001552198" }, "and the link carries both Ibn Sina codes, so the sales of both count");
    assert.equal(ownerSaidOneShop("pharma_overseas", ["406104", "445691"]), false, "🔴 his word is about the Ibn Sina codes alone");
  });
}

function oneShopIsOneName() {
  const agree = (...names: string[]) => sheetNamesAgree(names);
  assert.equal(agree("صوابى ابو حمص", "صوابى ابو حمص"), true, "the same name twice");
  assert.equal(agree("علاء الحويلي نقدى", "علاء الحويلى ن"), true, "the sheet's payment marks and the spelling of ى say nothing");
  assert.equal(agree("معوض صوابى أبو حمص", "معوض الصوابي"), true, "🔴 one name inside the other, ال or not");
  assert.equal(agree("التوحيد", "التوحيد - اسيوط"), true, "the town after the name");
  assert.equal(agree("عبد المعتمد", "صيدلية عبدالمعتمد - اسيوط"), true, "عبد X is one word, and صيدلية is no name");
  assert.equal(agree("محمد هيبة ك.الدوار (السعرانية)", "محمد راغب هيبة كفر الدوار (ش الجمهورية)"), false, "🔴 two addresses in two names are two shops");
  assert.equal(agree("محمد عبد اللطيف عاشور", "محمد عبداللطيف حمدى"), false, "🔴 one father's name, two shops");
  assert.equal(agree("ص الشفاء", "ص النور"), false, "two names");
  assert.equal(agree("ص", "ص الشفاء"), false, "🔴 a name with no word of its own names nobody");
  assert.equal(agree("التوحيد", "التوحيد", "النور"), false, "every code must agree, not two of three");

  const here = (...addresses: string[]) => sheetAddressesAgree(addresses);
  assert.equal(here("رقم 17 ش مصطفى نصار", "رقم 17 ش مصطفى نصار"), true, "the same address twice");
  assert.equal(here("ش الجامعه", "ش الجامعة الرئيس جوار مدرسة ال"), true, "one address inside the other");
  assert.equal(here("7ش خاتم المرسلين من ش الملكه", "ش خاتم المرسلين"), true, "ش and its number say nothing");
  assert.equal(here("ش النيل مساكن الاوقاف", "ش هندسةالرىالقديم"), false, "🔴 two streets are two branches");
  assert.equal(here("ش الحريه برديس", "ش الكنيسة طما"), false, "🔴 two towns are two branches");
  assert.equal(here("ش", "ش النصر"), false, "🔴 an address with no word of its own places nobody");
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

  // 🔴 A Marketing pharmacy placed at the shop's own point is that shop, not somebody who stood there (24 Dec 2026).
  const copied: Row = { active: true, captured_latitude: north(400), captured_longitude: BRICK.longitude, display_name: "ص يوسف سمير", evidence_status: "pending", id: "m-1", location_source: "shop_point", merged_into_pharmacy_id: null, validation_status: "system_validated", venue_type: "pharmacy" };
  const codeOnIt = { active: true, distributor_id: 17, id: "mc-1", normalized_pharmacy_code: "12345", pharmacy_id: "m-1", reference_status: "matched" };
  const here = { located_at: new Date().toISOString() };
  await withPostgrestStandIn({ tables: { [LINKS]: [], [TABLE]: [located("12345", 400, here)], marketing_pharmacies: [copied], marketing_pharmacy_distributor_codes: [codeOnIt] } }, async () => {
    const offered = recommendPharmacies(await loadPharmacySightings(CLINICS), CLINICS);
    assert.deepEqual(offered.map((candidate) => candidate.kind), ["distributor_address"], "🔴 the sheet's shop stays the one offered, so no link ever keeps Google's point");
  });
  await withPostgrestStandIn({ tables: { [LINKS]: [], [TABLE]: [located("12345", 400, here)], marketing_pharmacies: [{ ...copied, location_source: null }], marketing_pharmacy_distributor_codes: [codeOnIt] } }, async () => {
    const offered = recommendPharmacies(await loadPharmacySightings(CLINICS), CLINICS);
    assert.deepEqual(offered.map((candidate) => candidate.kind), ["marketing_pharmacy"], "one a person placed is Marketing's, as before, on the very same spot too");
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

/** Owner, 18 Dec 2026: "in CNS line only line CNS, any distributor pharmacy can be linked … CNS only", then "no el qema no". */
async function theCnsLineIsOfferedEveryDistributor() {
  const migration = readFileSync(new URL("../supabase/migrations/20261218152443_distributor_shop_books_for_cns.sql", import.meta.url), "utf8");
  const cases = Object.fromEntries(
    [...migration.matchAll(/when m\.distributor_code in \(([^)]*)\) then '([a-z_]+)'/g)].map((match) => [match[2], match[1].split(",").map((code) => code.trim().replace(/'/g, ""))]),
  );
  assert.deepEqual(cases, SHOP_BOOK_CODES, "🔴 the queue's books and the code's are one list");
  const checks = [...migration.matchAll(/check \(book in \(([^)]*)\)\)/g)];
  assert.equal(checks.length, 2);
  for (const check of checks) {
    assert.deepEqual(check[1].split(",").map((book) => book.trim().replace(/'/g, "")).sort(), Object.keys(SHOP_BOOK_CODES).sort(), "both tables take every book");
  }
  const everyCode = Object.values(SHOP_BOOK_CODES).flat();
  assert.ok(!everyCode.includes("QM") && !everyCode.includes("EP-PHS"), "🔴 never El Qema, never EPDA-Pharmacies");
  assert.deepEqual([shopBookOf("rm-t"), shopBookOf("QM"), shopBookOf("EP-PHS"), shopBookOf("IS-S")], ["ramco", null, null, "ibn_sina"]);
  assert.deepEqual(["CNS", "cns", "pedia", "anti_infective", null].map(linksAnyDistributor), [true, true, false, false, false], "🔴 CNS alone");

  // 18 Dec 2026, 15:37 Cairo: the gate of Ibn Sina and Pharma Overseas codes alone settled 60 queued Ramco, EGD, Sofico
  // and EPDA shops "not one shop" before Google was asked anything.
  for (const code of ["RM", "RM-T", "SF", "EG-BR", "EP-BK", "MC", "EZB"]) assert.equal(verdictFromTheSheet(sheet({ distributorCode: code })), null, `🔴 a ${code} pharmacy is asked about`);
  for (const code of ["QM", "EP-PHS"]) assert.equal(verdictFromTheSheet(sheet({ distributorCode: code })), "not_one_shop", `never ${code}`);
  assert.equal(sheetRowCanBePinned(sheet({ distributorCode: "RM" })), false, "Direct Orders and Marketing still pin Ibn Sina and Pharma Overseas rows alone");
  const queue = database([shopRow("4455", { book: "ramco", distributor_code: "RM" })]);
  const asks: unknown[] = [];
  const toSearch = queue.rpc!.phx_distributor_shops_to_search;
  queue.rpc!.phx_distributor_shops_to_search = (args, world) => (asks.push(args.p_other_books), toSearch(args, world));
  const searched = google();
  await withPostgrestStandIn(queue, async () => {
    assert.deepEqual(await searchDistributorShops({ limit: 5, lookups: searched.lookups, now: NOW }), { failed: 0, found: 1, searched: 1, settledByTheSheet: 0 });
  });
  assert.deepEqual([asks, searched.asked.search.length, queue.tables[TABLE].length], [[true], 1, 0], "🔴 the run asks the queue for every book, and a Ramco shop is searched, not settled");

  await withPostgrestStandIn({ tables: {} }, async () => {
    const [both, alone] = await sheetShopSightings([shop("ramco", "4455", 400, { placeId: "g1" }), shop("ibn_sina", "12345", 400, { placeId: "g1" }), shop("sofico", "7788", 600)]);
    assert.equal(both.linkKey, "manual:ibn_sina:12345", "🔴 a shop every line is offered keeps its Ibn Sina key whichever line links it");
    assert.deepEqual(both.codes, { ibnSina: "12345", pharmaOverseas: null, others: ["ramco:4455"] });
    assert.deepEqual([alone.linkKey, alone.codes], ["manual:sofico:7788", { ibnSina: null, pharmaOverseas: null, others: ["sofico:7788"] }]);
    assert.equal(alone.validated, true, "a shop of another book is offered as the two books' are");
  });
  assert.equal(sheetSourceText({ ibnSina: "12345", pharmaOverseas: null, others: ["ramco:4455", "sofico:7788"] }), "On the Ibn Sina, Ramco and Sofico lists");
  assert.equal(sheetSourceText({ ibnSina: null, pharmaOverseas: null, others: ["mec:9", "qm:1"] }), "On the MEC list", "an entry of no known book says nothing");

  const fresh = { located_at: new Date().toISOString() };
  const world: StandIn = {
    tables: {
      [LINKS]: [],
      [TABLE]: [located("12345", 400, { ...fresh, google_place_id: "g1" }), located("4455", 600, { ...fresh, book: "ramco", distributor_code: "RM", google_place_id: "g2", sheet_name: "ص الشفاء" })],
      phoenix_crm_customers: customers(),
      phoenix_crm_places: clinics(),
    },
  };
  await withPostgrestStandIn(world, async (seen) => {
    assert.deepEqual((await loadPharmacySightings(CLINICS)).map((sighting) => sighting.linkKey), ["manual:ibn_sina:12345"], "🔴 any other line reads Ibn Sina and Pharma Overseas only");
    const cns = recommendPharmacies(await loadPharmacySightings(CLINICS, undefined, { anyDistributor: true }), CLINICS);
    assert.deepEqual(cns.map((candidate) => candidate.linkKey), ["manual:ibn_sina:12345", "manual:ramco:4455"]);
    await linkCustomerPharmacies(theRep(), { customerId: CUSTOMER, picks: [cns[1].key], seatId: SEAT, test: "0" });
    const row = writtenRow(writesTo(seen, LINKS)[0]);
    assert.deepEqual([row.pharmacy_key, row.ibn_sina_code, row.pharma_overseas_code, row.other_distributor_codes], ["manual:ramco:4455", null, null, ["ramco:4455"]], "🔴 the link keeps the Ramco code, so its sales are read");
  });
  const pedia = (): PhoenixCrmViewer => {
    const viewer = theRep();
    const seat = { ...viewer.ownTerritories[0], lineCode: "pedia" } as OrgSeat;
    return { ...viewer, org: { seats: new Map([[SEAT, seat]]) }, ownTerritories: [seat] } as unknown as PhoenixCrmViewer;
  };
  world.tables[LINKS] = [];
  await withPostgrestStandIn(world, async (seen) => {
    const key = recommendPharmacies(await loadPharmacySightings(CLINICS, undefined, { anyDistributor: true }), CLINICS)[1].key;
    await assert.rejects(linkCustomerPharmacies(pedia(), { customerId: CUSTOMER, picks: [key], seatId: SEAT, test: "0" }), /no longer offered/, "🔴 another line cannot link it from an older screen");
    assert.equal(writesTo(seen, LINKS).length, 0);
  });

  const pairs = otherBookPairs(["ramco:4455/0066", "ibn_sina:1234", "qm:999", "egd:12a"]).map((pair) => pair.distributorCode + "|" + pair.codeKey);
  assert.deepEqual(pairs, ["RM|4455", "RM-T|4455", "RM|66", "RM-T|66", "EG|12a", "EG-HOS|12a", "EG-BR|12a"], "🔴 every channel of the book; Ibn Sina has its own column, El Qema is no book");
  assert.deepEqual([otherBookPairs(null), otherBookPairs("ramco:1")], [[], []]);
}

/**
 * 🔴 The owner's named EPDA shops are offered to every line, and nothing else of the book (22 Dec 2026, of Mohamed
 * Hamed's Anti Infective doctors: "make an exception and put it under its EPDA code").
 */
async function theOwnersNamedShopsAreOfferedToEveryLine() {
  assert.deepEqual(EVERY_LINES_NAMED_SHOPS.map((named) => `${named.book}:${named.code}`), ["epda:164070", "epda:1504635", "epda:1505752", "ramco:8070110"], "🔴 his four shops, by their own codes");
  // 🔴 عبدالنبي حجازي is on EPDA's Pharmacies list (EP-PHS), whose codes repeat across bricks: its sales are read by its
  // code AND its brick, and never from EPDA's own channels, which may give the same code to another shop.
  const pairText = (entries: string[]) => otherBookPairs(entries).map((pair) => `${pair.distributorCode}|${pair.codeKey}|${pair.brickId ?? ""}`);
  assert.deepEqual(pairText(["epda:1505752"]), ["EP-PHS|1505752|B11-11"], "🔴 the EP-PHS shop is read by its code and its brick alone");
  assert.deepEqual(pairText(["epda:0001505752"]), ["EP-PHS|1505752|B11-11"], "the code's leading zeros change nothing");
  assert.deepEqual(pairText(["epda:164070"]), ["EP|164070|", "EP-BK|164070|"], "a named shop of EPDA's own channels is read from both");
  assert.deepEqual(pairText(["ramco:1505752"]), ["RM|1505752|", "RM-T|1505752|"], "the same code in another book is that book's shop");
  assert.deepEqual(
    [
      isOfferedToEveryLine({ book: "epda", code: "164070" }),
      isOfferedToEveryLine({ book: "epda", code: "0001504635" }),
      isOfferedToEveryLine({ book: "epda", code: "164071" }),
      isOfferedToEveryLine({ book: "ramco", code: "164070" }),
      isOfferedToEveryLine({ book: "ibn_sina", code: "5" }),
      // Owner, 22 Dec 2026, of PD-0043's Pedia doctors in El Manzala: "Offer it to every line" (Ramco's التعاون).
      isOfferedToEveryLine({ book: "ramco", code: "8070110" }),
      isOfferedToEveryLine({ book: "ramco", code: "8070111" }),
      isOfferedToEveryLine({ book: "epda", code: "8070110" }),
    ],
    [true, true, false, false, true, true, false, false],
    "🔴 one shop by its code in its own book, never the book's other shops and never the same code in another book",
  );

  const fresh = { located_at: new Date().toISOString() };
  const world: StandIn = {
    tables: {
      [LINKS]: [],
      [TABLE]: [
        located("1504635", 300, { ...fresh, book: "epda", distributor_code: "EP", google_place_id: "g-tiba", sheet_name: "طيبة - عين شمس" }),
        located("777888", 500, { ...fresh, book: "epda", distributor_code: "EP", google_place_id: "g-other", sheet_name: "ص الشفاء" }),
      ],
      phoenix_crm_customers: customers(),
      phoenix_crm_places: clinics(),
    },
  };
  const antiInfective = (): PhoenixCrmViewer => {
    const viewer = theRep();
    const seat = { ...viewer.ownTerritories[0], lineCode: "anti_infective", lineName: "Anti Infective" } as OrgSeat;
    return { ...viewer, org: { seats: new Map([[SEAT, seat]]) }, ownTerritories: [seat] } as unknown as PhoenixCrmViewer;
  };
  await withPostgrestStandIn(world, async (seen) => {
    const offered = recommendPharmacies(await loadPharmacySightings(CLINICS), CLINICS);
    assert.deepEqual(offered.map((candidate) => candidate.linkKey), ["manual:epda:1504635"], "🔴 another line is offered the named EPDA shop, and not the book's other one");
    await linkCustomerPharmacies(antiInfective(), { customerId: CUSTOMER, picks: [offered[0].key], seatId: SEAT, test: "0" });
    const row = writtenRow(writesTo(seen, LINKS)[0]);
    assert.deepEqual([row.pharmacy_key, row.ibn_sina_code, row.pharma_overseas_code, row.other_distributor_codes], ["manual:epda:1504635", null, null, ["epda:1504635"]], "🔴 the link keeps the EPDA code, so its sales are read");
  });
}

export async function runDistributorShopLocationTests(): Promise<void> {
  theRule();
  theWordsAskedAreTheMeasuredOnes();
  await theSearchAsksForTheIdAlone();
  await aDamanhourShopIsSearchedFromDamanhour();
  twoVillagesAreSearchedFromTheirOwnCentre();
  sevenPediaVillagesAreSearchedFromTheirOwnCentre();
  theTownsOfTheLastCustomersAreSearchedFromTheirOwnCentre();
  await everyShopIsSearchedAndItsPlaceChecked();
  await theMonthsFreeAllowanceIsNeverPassed();
  await aFailedLookupIsKeptNowhere();
  await aPointIsReadAgainBeforeGooglesThirtyDays();
  await aShopAPersonStoodAtIsNeverAskedAgain();
  await theCopiesOfAPointMoveWithIt();
  await aCustomerOfBothDistributorsIsOneShop();
  oneShopIsOneName();
  await aPlaceAPersonRecordedWins();
  await theRepLinksAShopOfTheSheet();
  await theCnsLineIsOfferedEveryDistributor();
  await theOwnersNamedShopsAreOfferedToEveryLine();
  console.log("distributor-shop-location: PASS");
}
