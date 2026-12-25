import assert from "node:assert/strict";

import ExcelJS from "exceljs";

import { placeKey } from "../src/lib/sales/normalizer/address-brick.ts";
import { regionsOfBranch } from "../src/lib/sales/normalizer/branch-regions.ts";
import { dbRowToProfile } from "../src/lib/sales/normalizer/distributor-profile-store.ts";
import { normalizeRows } from "../src/lib/sales/normalizer/engine.ts";
import { distinctUnknowns } from "../src/lib/sales/normalizer/mapping.ts";
import { RAW_DISTRIBUTOR_PROFILES, rawProfileForDistributor } from "../src/lib/sales/normalizer/profiles.ts";
import { normalizeAliasKey } from "../src/lib/sales/normalizer/resolvers.ts";
import type { BrickRef, Crosswalks } from "../src/lib/sales/normalizer/types.ts";
import { exceptionToIssue } from "../src/lib/sales/source-of-sales-upload.ts";

// RAMCO'S BRANCH SAYS WHICH CITY A SHARED DISTRICT NAME MEANS (owner, 25 Dec 2026: "Read Ramco's branch").
// The district alone put 20 Alexandria pharmacies in Sharkia 1, Down town, Dakahlia 1 and New Valley. The rows
// below are read through the real RM profile, so a renamed column or a dropped flag turns this red.

const PRODUCT = "كونفيبان 25 مجم 30 قرص";
const HEADERS = ["فرع", "ك.فرع", "منطقة", "كود", "عميل", "عنوان", "ك.صنف", "صنف", "تاريخ", "صافى كمية", "صافى البيع", "خصم%"];
type Shop = { address?: string; branch: string; code?: string; label: string };

const brick = (brickId: string, brickName: string, areaCode: string, regionCode: string): BrickRef => ({
  areaCode, areaName: areaCode, blockCode: `BL-${areaCode}`, blockName: "", brickId, brickName, regionCode, regionName: regionCode,
});
const label = (text: string, targetCode: string, targetType = "brick") => [normalizeAliasKey(text), { targetCode, targetType }] as const;

function crosswalks(extra: Partial<Crosswalks> = {}): Crosswalks {
  return {
    areaAliasByKey: new Map([[normalizeAliasKey("الشرقية"), { areaCode: "D24", regionCode: "D2" }]]),
    areaByCode: new Map([["D24", { areaCode: "D24", areaName: "D24", regionCode: "D2", regionName: "D2" }]]),
    brickById: new Map([
      brick("SHARKIA", "الابراهيمية", "D24", "D2"), brick("ALEX", "الإبراهيميه", "AB2", "AB"),
      brick("DOWNTOWN", "رشدى", "CA5", "CA"), brick("ROUSHDY", "ش رشدى", "AB2", "AB"),
      brick("DAKAHLIA", "الظهرية", "D21", "D2"), brick("ZAHRIYA", "الظاهرية", "AB1", "AB"), brick("HAGAR", "حجر النواتية", "AB1", "AB"),
      brick("SOHAG", "دار السلام -سوهاج", "UE6", "UE"), brick("CAIRO", "دار السلام", "GZ5", "GZ"),
      brick("SAHEL", "الساحل", "CA6", "CA"), brick("SELIM", "ساحل سليم", "UE4", "UE"),
      brick("NOZHA", "النزهه", "AB2", "AB"), brick("NOZHA-ST", "ش النزهه", "CA2", "CA"),
      brick("NEW-NOZHA", "النزهه الجديدة", "CA1", "CA"), brick("SADAT", "مدينة السادات", "D13", "D1"),
    ].map((b) => [b.brickId, b])),
    customerBrickByCanonicalKey: new Map(),
    customerBrickByKey: new Map([["RM 777", "SADAT"], ["RM 888", "SHARKIA"], ["RM 666", "NEW-NOZHA"], ["RM 555", "SHARKIA"], ["RM 444", "HAGAR"]]),
    ownerVerifiedCustomerKeys: new Set(["RM 888"]),
    productAliasByKey: new Map(),
    productByCanonicalCode: new Map(),
    productByCode: new Map([["CV025", { factoryPrice: 10, line: "CNS", productCode: "CV025", productName: PRODUCT }]]),
    productByName: new Map([[normalizeAliasKey(PRODUCT), "CV025"]]),
    regionAliasByKey: new Map(),
    regionByCode: new Map(),
    territoryAliasByKey: new Map([
      label("الابراهيمية", "SHARKIA"), label("رشدي 1", "DOWNTOWN"), label("رشدى", "ROUSHDY"), label("الضاهرية", "DAKAHLIA"),
      label("دار السلام 1", "SOHAG"), label("الساحل", "SAHEL"), label("النزهه", "NOZHA"), label("السادات", "SADAT"),
      label("شرقية", "D24", "area"),
    ]),
    ...extra,
  } as unknown as Crosswalks;
}

function read(shop: Shop, maps = crosswalks(), distributorCode = "RM") {
  const profile = rawProfileForDistributor(distributorCode);
  assert.ok(profile);
  const sheet = new ExcelJS.Workbook().addWorksheet("sales");
  sheet.addRow(HEADERS);
  sheet.addRow([shop.branch, 23, shop.label, shop.code ?? "999", "صيدلية جديدة", shop.address ?? "", 64082, PRODUCT, new Date(Date.UTC(2026, 11, 5)), 2, 20, 0]);
  return normalizeRows(sheet, profile, maps);
}
const placed = (shop: Shop, maps = crosswalks()) => read(shop, maps).coded[0]?.brickId ?? null;

export function runNormalizerRamcoBranchTests() {
  // ── 1. The same district, two cities: the branch decides ─────────────────────────────────────
  for (const branch of ["الإسكندرية شرق", "الإسكندرية غرب", "اسكندرية", "توالف الإسكندرية شرق"]) {
    assert.equal(placed({ branch, label: "الابراهيمية" }), "ALEX", `🔴 ${branch}: الابراهيمية is Alexandria's, never Sharkia's`);
  }
  assert.equal(placed({ branch: "بنها", label: "الابراهيمية" }), "SHARKIA", "the Sharkia pharmacies stay in Sharkia");
  assert.equal(placed({ branch: "الإسكندرية شرق", label: "رشدي 1" }), "ROUSHDY", "رشدى without its number is Alexandria's own label");
  assert.equal(placed({ branch: "الإسكندرية شرق", label: "الضاهرية" }), "ZAHRIYA", "الضاهرية is Alexandria's الظاهرية, not Dakahlia's الظهرية");
  assert.equal(placed({ branch: "غرب", label: "دار السلام 1" }), "CAIRO", "West Cairo's دار السلام is not Sohag's");
  assert.equal(placed({ branch: "قنا", label: "دار السلام 1" }), "SOHAG", "and Sohag's is not Cairo's");

  // ── 2. No brick of that name in the branch's zone: the address, else the saved brick, else he is asked ──
  assert.equal(placed({ address: "الشارع العام - ساحل سليم", branch: "أسيوط", label: "الساحل" }), "SELIM", "the address names the town inside the zone");
  assert.equal(placed({ branch: "الإسكندرية غرب", code: "777", label: "السادات" }), "SADAT", "a pharmacy already mapped keeps its brick, so a person's pick is not asked for again");
  assert.equal(placed({ branch: "شرق", code: "666", label: "النزهه" }), "NEW-NOZHA", "a brick saved inside the zone stands");
  assert.equal(placed({ branch: "الإسكندرية شرق", code: "444", label: "الضاهرية" }), "HAGAR", "🔴 and it outranks a namesake, which is only a reading of the label");
  assert.equal(placed({ branch: "الإسكندرية شرق", code: "555", label: "الابراهيمية" }), "ALEX", "🔴 one saved in the wrong city moves with the next file");
  const asked = read({ address: "5 ش المدرسة - النزهه", branch: "شرق", label: "النزهه" });
  assert.equal(asked.coded.length, 0, "🔴 an East Cairo pharmacy is filed neither in Alexandria's النزهه nor on a Nasr City street of the name");
  const unknown = distinctUnknowns(asked.exceptions, []);
  assert.deepEqual(unknown.territories, [], "🔴 the district is never offered for mapping: it is right for Alexandria");
  assert.deepEqual(unknown.customers.map((u) => u.raw), ["999"], "the pharmacy is listed by its own code");
  assert.equal(unknown.darkCount, 0, "and the file is not called unreadable");
  assert.match(exceptionToIssue(asked.exceptions[0]).message, /Customer code "999" has no brick/);
  const newLabel = distinctUnknowns(read({ branch: "شرق", label: "حى جديد" }).exceptions, []);
  assert.deepEqual(newLabel.territories.map((u) => u.raw), ["حى جديد"], "a district Phoenix does not know is still offered, as before");

  // Two bricks of the name inside the zone say nothing.
  const twoInside = crosswalks();
  twoInside.brickById.set("ALEX-B", brick("ALEX-B", "الابراهيميه", "AB1", "AB"));
  assert.equal(placed({ branch: "الإسكندرية شرق", label: "الابراهيمية" }, twoInside), null, "two namesakes in one zone are a question, never a guess");
  // A brick a later move left behind is never the namesake.
  assert.equal(placed({ branch: "الإسكندرية شرق", label: "الابراهيمية" }, crosswalks({ movedBrickIds: new Set(["ALEX"]) })), null);

  // An area-only label outside the zone is refused the same way.
  for (const text of ["شرقية", "الشرقية"]) {
    assert.equal(read({ branch: "الإسكندرية شرق", label: text }).coded.length, 0, `${text}: an Alexandria branch does not sell into Sharkia`);
    assert.equal(read({ branch: "بنها", label: text }).coded[0]?.areaCode, "D24", `${text}: the branch that does still reads it`);
  }

  // ── 3. What the branch never touches ─────────────────────────────────────────────────────────
  assert.equal(placed({ branch: "الإسكندرية شرق", code: "888", label: "رشدي 1" }), "SHARKIA", "an owner ruling outranks the branch too");
  for (const branch of ["", "كبار عملاء القاهرة", "مناقصات", "فرع جديد"]) {
    assert.equal(regionsOfBranch("RM", branch), null, `"${branch}" says nothing about the place`);
    assert.equal(placed({ branch, label: "الابراهيمية" }), "SHARKIA", `"${branch}": the label is read exactly as before`);
  }
  assert.equal(regionsOfBranch("PS", "شرق"), null, "only Ramco's branches are known");
  assert.equal(read({ branch: "الإسكندرية غرب", label: "الابراهيمية" }, crosswalks(), "RM-T").coded[0]?.brickId, "ALEX", "Ramco Tender is the same file");

  // ── 4. The wiring ────────────────────────────────────────────────────────────────────────────
  const stored = dbRowToProfile({ distributor_code: "RM" } as Parameters<typeof dbRowToProfile>[0]);
  assert.deepEqual(stored?.deliveryBranchColumns, ["فرع"], "🔴 an edited profile keeps the rule");
  for (const profile of RAW_DISTRIBUTOR_PROFILES) {
    if (!["RM", "RM-T"].includes(profile.distributorCode)) assert.equal(profile.deliveryBranchColumns, undefined, `${profile.distributorCode} is read as before`);
  }
  assert.equal(placeKey("الإبراهيمية"), placeKey("الابراهيميه"));
  assert.notEqual(placeKey("النزهه"), placeKey("النزهه الجديدة"), "a longer name is another place");
  assert.notEqual(placeKey("النزهه"), placeKey("ش النزهه"), "a street is not the district");
  assert.equal(placeKey("وسط 1"), "", "a word that names no place matches nothing");
}
