import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { buildPotentialSales, groupShops, pairKey, salesPair, type ClosingProductRow, type SalesCustomerInput, type SalesLink } from "../src/lib/phoenix-crm/potential-sales-rules.ts";
import { shopNameKey, withSameShopCodes, type SameShopCode, type SameShopGroup, type SameShopKind } from "../src/lib/phoenix-crm/same-shop-rules.ts";
import { sameShopGroupsOf } from "../src/lib/sales/same-shop-codes.ts";
import { stripComments } from "./support/comment-strip.ts";

// Potential vs sales counts everything a linked pharmacy bought (owner, 24 Dec 2026: "from all distributors, not just Ibn
// Sina or POS … even if direct order to this pharmacy"), and only what is certain. Every name here is made up.

function link(pharmacyKey: string, codes: Array<[string, string]>, customerId = "a"): SalesLink {
  return { customerId, pharmacyKey, pharmacyName: `Pharmacy ${pharmacyKey}`, waiting: false, pairs: codes.flatMap(([distributor, code]) => salesPair(distributor, code) ?? []) };
}

function code(distributorCode: string, customerCode: string, name = "صيدلية النموذج", extra: Partial<SameShopCode> = {}): SameShopCode {
  return { distributorCode, customerCode, brickId: "B1", name, address: null, brickName: "مدينة المثال", ...extra };
}

const group = (kind: SameShopKind, codes: SameShopCode[], id = "g1"): SameShopGroup => ({ kind, id, codes });

/** The codes a lone link reaches after the groups, its own left out, as "DIST:code". */
function gained(own: SalesLink, groups: SameShopGroup[]): string[] {
  const held = new Set(own.pairs.map(pairKey));
  const [wide] = withSameShopCodes([own], groups);
  assert.deepEqual(wide.pairs.slice(0, own.pairs.length), own.pairs, "the link's own codes stay first and untouched");
  return wide.pairs.filter((pair) => !held.has(pairKey(pair))).map((pair) => `${pair.distributorCode}:${pair.codeKey}`);
}

function everyDistributorAndDirectOrders() {
  const linked = link("p1", [["PS", "1500001"]]);
  assert.deepEqual(gained(linked, [group("name", [code("PS", "0001500001"), code("RM", "700"), code("SF", "TNT55")])]), ["RM:700", "RM-T:700", "SF:tnt55", "SF-T:tnt55"], "every channel of the other distributors");
  assert.deepEqual(gained(linked, [group("venue", [code("PS", "0001500001"), code("DIRECTREQ", "DOP-000900")])]), ["DIRECTREQ:dop-000900"], "its direct orders");
  assert.deepEqual(gained(linked, [group("marketing", [code("PS", "1500001"), code("IS-S", "44")])]), ["IS:44", "IS-S:44", "IS-L:44"], "an Ibn Sina code on all three channels");
  assert.deepEqual(gained(linked, [group("place", [code("PS", "1500001", "النموذج الجديدة"), code("IS", "44", "صيدلية النموذج الجديدة")])]), ["IS:44", "IS-S:44", "IS-L:44"]);
  // A venue and those merged into it: every Sato code is its own.
  assert.deepEqual(gained(linked, [group("venue", [code("PS", "1500001"), code("DIRECTREQ", "DOP-000900"), code("DIRECTREQ", "DOP-000901")])]), ["DIRECTREQ:dop-000900", "DIRECTREQ:dop-000901"]);
  // EPDA's pharmacies list repeats a code across bricks, so it counts with its brick alone.
  const [epda] = withSameShopCodes([linked], [group("name", [code("PS", "1500001"), code("EP-PHS", "88")])]);
  assert.equal(epda.pairs.find((pair) => pair.distributorCode === "EP-PHS")?.brickId, "B1");
  assert.deepEqual(gained(linked, [group("name", [code("PS", "1500001"), code("QM", "5"), code("IS-T", "6")])]), [], "never El Qema, and a tender list is not tied");

  // End to end: 2 boxes at Pharma Overseas, 3 at Ramco and 5 by direct order are 10 boxes, on one pharmacy.
  const customer: SalesCustomerInput = { customerId: "a", customerName: "Dr A", seatId: "SEAT-1", lineCode: "cns", lineName: "CNS", areaName: "Area", repName: null, teamId: "t", potential: { Sample: 20 } };
  const sold = (distributorCode: string, codeKey: string, units: number): ClosingProductRow => ({ period: "2026-07", distributorCode, codeKey, brickId: null, areaCode: "A1", productCode: "SM001", units, value: units * 10 });
  const links = withSameShopCodes([linked], [group("name", [code("PS", "1500001"), code("RM", "700"), code("DIRECTREQ", "DOP-000900")])]);
  const [result] = buildPotentialSales({ customers: [customer], links, rows: [sold("PS", "1500001", 2), sold("RM", "700", 3), sold("DIRECTREQ", "dop-000900", 5)], familyOf: () => "Sample", months: ["2026-07"], published: new Set(["cns|2026-07"]), seatSales: new Map(), wanted: new Set(["a"]) });
  assert.equal(result.products[0].months["2026-07"].boxes, 10);
  assert.equal(result.products[0].months["2026-07"].percent, 50);
  assert.equal(result.pharmacies.length, 1);
}

function certainOrNotCounted() {
  const linked = link("p1", [["PS", "1500001"]]);
  assert.deepEqual(gained(linked, [group("name", [code("PS", "1500001"), code("RM", "700"), code("RM", "701")])]), [], "two Ramco shops of one name: neither is taken");
  assert.deepEqual(gained(linked, [group("name", [code("PS", "1500001"), code("IS", "44"), code("RM", "700"), code("RM", "701")])]), [], "and the name says nothing about any distributor");
  assert.deepEqual(gained(linked, [group("crm", [code("PS", "1500001"), code("RM", "700"), code("RM", "701"), code("IS", "44")])]), ["IS:44", "IS-S:44", "IS-L:44"], "a record's one code at another distributor still counts");
  assert.deepEqual(gained(link("p1", [["PS", "1500001"], ["IS", "10"]]), [group("marketing", [code("PS", "1500001"), code("IS", "44")])]), [], "the code it already has at a distributor is never replaced");
  assert.deepEqual(gained(link("p1", []), [group("name", [code("PS", "1500001"), code("RM", "700")])]), [], "a pharmacy with no code is nobody's twin");
  assert.deepEqual(gained(linked, [group("place", [code("PS", "1500001", "النموذج"), code("IS", "44", "المثال")])]), [], "two names at one place are two shops");
  assert.deepEqual(gained(linked, [group("name", [code("PS", "1500001", "مخزن النموذج"), code("RM", "700", "مخزن النموذج")])]), [], "a warehouse is never a pharmacy's other code");

  // The place a sheet writes after the name: the other row's, or the brick's own, or it is another village's shop.
  const says = (left: Partial<SameShopCode>, right: Partial<SameShopCode>, kind: SameShopKind = "name") => gained(linked, [group(kind, [code("PS", "1500001", "النموذج", left), code("RM", "700", "النموذج", right)])]).length > 0;
  assert.equal(says({ name: "النموذج - القرية البعيدة" }, { address: "شارع السوق" }), false, "a village the other row does not name");
  assert.equal(says({ name: "النموذج - القرية البعيدة" }, { address: "شارع السوق" }, "crm"), false, "a CRM link is held to it too");
  assert.equal(says({ name: "النموذج - القرية البعيدة" }, { address: "السوق بالقرية البعيدة" }), true, "the other row names the same village");
  assert.equal(says({ name: "النموذج / المثال" }, {}), true, "the brick's own town says nothing against it");
  assert.equal(says({ name: "النموذج - الجديدة" }, {}), true, "a word that is no place is not read as one");
}

function twoLinkedPharmaciesStayTwo() {
  // One record ties both to one Ramco code, but they hold different Pharma Overseas codes: two shops, and neither takes it.
  const two = [link("p1", [["PS", "1"]]), link("p2", [["PS", "2"]], "b")];
  const ties = [group("marketing", [code("PS", "1"), code("RM", "700")], "m1"), group("marketing", [code("PS", "2"), code("RM", "700")], "m2")];
  const apart = withSameShopCodes(two, ties);
  assert.equal(groupShops(apart).shops.size, 2, "they are never joined into one shop");
  assert.ok(apart.every((entry) => entry.pairs.every((pair) => pair.distributorCode !== "RM")), "and the shared code is counted for neither");
  // A code another linked pharmacy holds is its own.
  const held = withSameShopCodes([link("p1", [["PS", "1"]]), link("p2", [["PS", "2"], ["IS", "44"]], "b")], [group("marketing", [code("PS", "1"), code("IS", "44")])]);
  assert.equal(groupShops(held).shops.size, 2);
  // One pharmacy linked twice, once by each distributor's code, IS one shop, so its boxes are split between both customers.
  const joined = withSameShopCodes([link("p1", [["PS", "1"]]), link("p2", [["IS", "44"]], "b")], [group("name", [code("PS", "1"), code("IS", "44")])]);
  assert.equal(groupShops(joined).shops.size, 1);
}

function theNameKey() {
  assert.equal(shopNameKey("صيدلية النموذج - منشأة المثال"), "نموذج", "the place after the name is not the name");
  assert.equal(shopNameKey("نموذج جابر سليمان / المثال"), "نموذججابرسليمان");
  assert.equal(shopNameKey("ص.د نموذج ( نموذج الدين )"), "نموذج", "titles and the word pharmacy say nothing");
  assert.equal(shopNameKey("عبد الغنى"), shopNameKey("عبدالغني"));
  assert.equal(shopNameKey("ص"), "", "a name under three letters is no key");
  // The database's copy keys the index these groups are found by, so its word lists are this file's.
  const sql = readFileSync("supabase/migrations/20261224155527_phx_same_shop_codes.sql", "utf8");
  const rules = readFileSync("src/lib/phoenix-crm/same-shop-rules.ts", "utf8");
  const words = /PHARMACY_WORDS[^=]*= new Set\(\[([^\]]+)\]/.exec(rules)?.[1].match(/"([^"]+)"/g)?.map((word) => word.slice(1, -1)) ?? [];
  assert.equal(words.length, 11);
  assert.ok(sql.includes(`(?:${words.join("|")})(?= )`), "one list of the words every pharmacy carries, in both places");
}

function theRead() {
  const groups = sameShopGroupsOf([
    ["venue", "v1", "PS", "0001", "B1", "النموذج", null, null],
    ["venue", "v1", "DIRECTREQ", "DOP-000900", null, "النموذج", " ", null],
    ["other", "x", "PS", "1", null, "النموذج", null, null],
  ]);
  assert.equal(groups.length, 1, "a kind the rules do not know is not read");
  assert.equal(groups[0].codes.length, 2);
  assert.equal(groups[0].codes[1].address, null);
  assert.throws(() => sameShopGroupsOf(null), /could not be read/, "a failed read says so, never fewer boxes");
  // Every reader of Potential vs sales comes through `activeLinks`, so the page and the approval windows cannot differ.
  const loader = stripComments(readFileSync("src/lib/phoenix-crm/server/potential-sales.ts", "utf8"));
  assert.match(loader, /withSameShopCodes\(links, await loadSameShopGroups\(/);
  assert.equal((loader.match(/\blinksWithCodes\(/g) ?? []).length, 2, "its definition and the one call that widens it");
}

export async function runPhoenixCrmSameShopTests() {
  everyDistributorAndDirectOrders();
  certainOrNotCounted();
  twoLinkedPharmaciesStayTwo();
  theNameKey();
  theRead();
}
