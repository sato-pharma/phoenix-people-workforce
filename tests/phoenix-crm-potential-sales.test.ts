import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { DISTRIBUTORS_WHOSE_CODE_IS_NOT_PROOF } from "../src/lib/customer-identity/suggestions.ts";
import type { PhoenixCrmViewer } from "../src/lib/phoenix-crm/server/access.ts";
import type { OrgSeat } from "../src/lib/phoenix-crm/scope.ts";
import {
  buildPotentialSales,
  CODE_NEEDS_BRICK,
  NEVER_COUNTED,
  officeCellKey,
  OFFICE_SHARE_LINES,
  readPotentialSalesQuery,
  potentialSalesQueryString,
  salesPair,
  summarisePotentialSales,
  typedCodePairs,
  withOfficeShare,
  type ClosingProductRow,
  type OfficeAreaProduct,
  type SalesCustomerInput,
  type SalesLink,
} from "../src/lib/phoenix-crm/potential-sales-rules.ts";
import { potentialSalesAudience } from "../src/lib/phoenix-crm/server/potential-sales.ts";
import { MASKED_SOURCE_DISTRIBUTORS } from "../src/lib/sales/closing-source-mask.ts";

// Potential vs sales (owner, 17 Dec 2026): "A REP PUT DR SAMPLE 5RX SAGINKGO AND 10 ROYAFLOXACIN AND CHOSE THE
// PHARMACIES ... CONSIDER THE 5RX SAGINKGO AS A TARGET OF 5 BOXES SAGINKGO". Each rule below is one he decided.

const FAMILY: Record<string, string> = { SG001: "Saginkgo", RF001: "Royafloxacin", RF002: "Royafloxacin", TB001: "Tebofortin" };
const familyOf = (code: string) => FAMILY[code] ?? null;
const MONTHS = ["2026-07", "2026-08"];
const PUBLISHED = new Set(["anti_infective|2026-07", "cns|2026-07", "cns|2026-08"]);

function customer(customerId: string, potential: Record<string, number>, extra: Partial<SalesCustomerInput> = {}): SalesCustomerInput {
  return {
    customerId,
    customerName: `Dr ${customerId}`,
    seatId: "SEAT-REP-1",
    lineCode: "anti_infective",
    lineName: "Anti Infective",
    areaName: "Area 1",
    repName: "Rep One",
    teamId: "team",
    potential,
    ...extra,
  };
}

function link(customerId: string, pharmacyKey: string, codes: Array<[string, string, string?]>, extra: Partial<SalesLink> = {}): SalesLink {
  return {
    customerId,
    pharmacyKey,
    pharmacyName: `Pharmacy ${pharmacyKey}`,
    pairs: codes.flatMap(([distributor, code, brick]) => salesPair(distributor, code, brick ?? null) ?? []),
    waiting: false,
    ...extra,
  };
}

function row(distributorCode: string, codeKey: string, productCode: string, units: number, value: number, extra: Partial<ClosingProductRow> = {}): ClosingProductRow {
  return { period: "2026-07", distributorCode, codeKey, brickId: null, areaCode: "D16", productCode, units, value, ...extra };
}

function build(customers: SalesCustomerInput[], links: SalesLink[], rows: ClosingProductRow[], seatSales = new Map(), wanted = customers.map((c) => c.customerId)) {
  return buildPotentialSales({ customers, links, rows, familyOf, months: MONTHS, published: PUBLISHED, seatSales, wanted: new Set(wanted) });
}

function theTargetAndTheSplit() {
  // His own example: 5 Rx Saginkgo is a target of 5 boxes a month.
  const [alone] = build([customer("a", { Saginkgo: 5, Royafloxacin: 10 })], [link("a", "p1", [["IS", "805681"]])], [row("IS", "805681", "SG001", 4, 400)]);
  const saginkgo = alone.products.find((product) => product.family === "Saginkgo");
  assert.equal(saginkgo?.months["2026-07"].boxes, 4);
  assert.equal(saginkgo?.months["2026-07"].percent, 80, "4 boxes against 5 Rx is 80%");
  assert.equal(alone.products[0].family, "Royafloxacin", "the bigger potential is listed first");
  assert.equal(alone.products[0].months["2026-07"].percent, 0, "nothing bought is 0%, the month is closed");

  // "Split by prescriptions": two customers on one pharmacy share its boxes by their Rx of that product.
  const shared = build(
    [customer("a", { Saginkgo: 6 }), customer("b", { Saginkgo: 2 })],
    [link("a", "p1", [["IS", "805681"]]), link("b", "p1", [["IS", "805681"]])],
    [row("IS", "805681", "SG001", 8, 800)],
  );
  assert.equal(shared.find((c) => c.customerId === "a")?.products[0].months["2026-07"].boxes, 6, "6 of 8 Rx takes 6 of 8 boxes");
  assert.equal(shared.find((c) => c.customerId === "b")?.products[0].months["2026-07"].boxes, 2);
  assert.equal(shared.find((c) => c.customerId === "a")?.pharmacies[0].sharedWith, 1);

  // One shop through a shared code: two pharmacy entries carrying one code are one shop, never counted twice.
  const oneShop = build(
    [customer("a", { Saginkgo: 5 })],
    [link("a", "p1", [["IS", "805681"]]), link("a", "p2", [["IS", "0805681"]])],
    [row("IS", "805681", "SG001", 5, 500)],
  );
  assert.equal(oneShop[0].pharmacies.length, 1, "a shared code is one shop");
  assert.equal(oneShop[0].products[0].months["2026-07"].boxes, 5, "and its boxes are counted once");

  // A customer with no prescription of a product takes none of it.
  const none = build(
    [customer("a", { Saginkgo: 5 }), customer("b", { Royafloxacin: 3 })],
    [link("a", "p1", [["IS", "1"]]), link("b", "p1", [["IS", "1"]])],
    [row("IS", "1", "SG001", 5, 500)],
  );
  assert.equal(none.find((c) => c.customerId === "a")?.products[0].months["2026-07"].boxes, 5, "b has no Saginkgo Rx, so a takes it all");
  assert.equal(none.find((c) => c.customerId === "b")?.products[0].months["2026-07"].boxes, 0);

  // Zero Rx is no target: a customer whose every potential is zero is not listed.
  assert.equal(build([customer("z", { Saginkgo: 0 })], [], []).length, 0);
}

function theCodes() {
  // Two codes in one box: "805681/1520695" reaches both, on every Ibn Sina channel.
  const pairs = typedCodePairs("ibn_sina", "805681/1520695");
  assert.deepEqual(new Set(pairs.map((pair) => pair.codeKey)), new Set(["805681", "1520695"]));
  assert.deepEqual(new Set(pairs.map((pair) => pair.distributorCode)), new Set(["IS", "IS-S", "IS-L"]));
  assert.equal(typedCodePairs("pharma_overseas", " 0066905 ")[0].codeKey, "66905", "leading zeros and spaces fall away");

  // EP-PHS is not proof of a shop: without a brick it is dropped, with one it is matched on it.
  assert.equal(salesPair("EP-PHS", "1234"), null);
  assert.equal(salesPair("EP-PHS", "1234", "BR-1")?.brickId, "BR-1");
  assert.equal(salesPair("IS", "1234", "BR-1")?.brickId, null, "any other distributor ignores the brick");
  // El Qema is never counted.
  assert.equal(salesPair("QM", "1234"), null);

  // The two lists are the repo's own, never a second copy that drifts.
  assert.deepEqual([...CODE_NEEDS_BRICK].sort(), [...DISTRIBUTORS_WHOSE_CODE_IS_NOT_PROOF].sort());
  assert.deepEqual([...NEVER_COUNTED].sort(), [...MASKED_SOURCE_DISTRIBUTORS].sort());
}

function thePharmacyStates() {
  const [result] = build(
    [customer("a", { Saginkgo: 5 })],
    [
      link("a", "bought", [["IS", "1"]]),
      link("a", "other", [["IS", "2"]]),
      link("a", "none", [["IS", "3"]]),
      link("a", "nocode", []),
      link("a", "waiting", [], { waiting: true }),
    ],
    [row("IS", "1", "SG001", 2, 200), row("IS", "2", "RF001", 3, 300)],
  );
  const state = (key: string) => result.pharmacies.find((pharmacy) => pharmacy.name === `Pharmacy ${key}`)?.months["2026-07"].state;
  assert.equal(state("bought"), "bought");
  assert.equal(state("other"), "other", "bought only products the doctor has no potential of");
  assert.equal(state("none"), "none");
  assert.equal(state("nocode"), "no-code", "a pharmacy with no code is never 'did not buy'");
  assert.equal(state("waiting"), "waiting");
  assert.equal(result.months.find((month) => month.period === "2026-08")?.closed, false, "Anti Infective August is not published");
  assert.equal(result.products[0].months["2026-08"], undefined, "an unpublished month has no figure, never a zero");
}

function theContribution() {
  const seatSales = new Map([["SEAT-REP-1|2026-07", { value: 10_000, areas: new Set(["D16"]) }]]);
  const [result] = build(
    [customer("a", { Saginkgo: 5 })],
    [link("a", "p1", [["IS", "1"]]), link("a", "p2", [["IS", "2"]])],
    [row("IS", "1", "SG001", 2, 500), row("IS", "2", "SG001", 3, 700, { areaCode: "C01" })],
    seatSales,
  );
  assert.equal(result.contribution["2026-07"].value, 500, "only the sales in the areas the rep's seat held count");
  assert.equal(result.contribution["2026-07"].share, 5);

  const [noSeat] = build([customer("a", { Saginkgo: 5 })], [link("a", "p1", [["IS", "1"]])], [row("IS", "1", "SG001", 2, 500)]);
  assert.equal(noSeat.contribution["2026-07"].share, null, "a seat with no sales has no share, never 0%");

  const summary = summarisePotentialSales([result], seatSales);
  const saginkgo = summary.products.find((product) => product.family === "Saginkgo");
  assert.equal(saginkgo?.target, 5);
  assert.equal(saginkgo?.months["2026-07"].boxes, 5);
  assert.equal(saginkgo?.months["2026-07"].percent, 100);
  assert.equal(summary.contribution["2026-07"].share, 5);
}

function theOfficeShare() {
  // His words: "IN CNS ... CUSTOMER INVOICED ROWS OF THE TAGGED PRODUCT + OFFICE SHARE FOR THIS CUSTOMER THIS PRODUCT",
  // divided "BY ITS OWN PRODUCT SALES", on this page only.
  assert.deepEqual([...OFFICE_SHARE_LINES], ["cns"]);
  const office = new Map<string, OfficeAreaProduct>([[officeCellKey("2026-07", "UE7", "TB001"), { officeUnits: 40, officeValue: 4_000, baseUnits: 100 }]]);
  const fold = (area: string) => (area === "UE8" ? "UE7" : area);
  const [shared, otherProduct, returned, direct, folded] = withOfficeShare(
    [
      row("IS", "1", "TB001", 10, 1_000, { areaCode: "UE7" }),
      row("IS", "1", "CO001", 10, 1_000, { areaCode: "UE7" }),
      row("IS", "2", "TB001", -3, -300, { areaCode: "UE7" }),
      row("DIRECTREQ", "3", "TB001", 10, 1_000, { areaCode: "UE7" }),
      row("IS", "4", "TB001", 10, 1_000, { areaCode: "UE8" }),
    ],
    office,
    fold,
  );
  assert.equal(shared.units, 14, "10 of the area's 100 own boxes takes 10% of its 40 Office boxes");
  assert.equal(shared.value, 1_400);
  assert.equal(otherProduct.units, 10, "an area's Office of one product never reaches another");
  assert.equal(returned.units, -3, "a return takes no Office");
  assert.equal(direct.units, 10, "a direct order is outside the retail grid");
  assert.equal(folded.units, 14, "the row's area is folded onto the row the closing renders");

  const [capped] = withOfficeShare([row("IS", "1", "TB001", 300, 1, { areaCode: "UE7" })], office, fold);
  assert.equal(capped.units, 340, "a pharmacy never takes more than the area's whole Office");

  // The page wires it in, CNS only, and never reaches into the closing's own rule.
  const loader = readFileSync("src/lib/phoenix-crm/server/potential-sales.ts", "utf8");
  assert.match(loader, /withOfficeShare\(invoiced, office,/, "the loader adds the share before the split");
  assert.match(loader, /loadMonthlyClosingPartsWithStoreSplit\(/, "the Office grid is the closing's own, through its load gate");
  assert.ok(!/office-allocation/.test(loader), "the locked Office golden rule is never imported here");
  // His switch (07:46): off is the customer's own invoiced closing rows, so the Office is not even read.
  assert.match(loader, /asked\.office \? readOffice\(periodsByLine\) : Promise\.resolve\(new Map/, "the Office is read only when the switch is on");
}

type AudienceViewer = Parameters<typeof potentialSalesAudience>[0];

function seat(seatId: string, tier: string): OrgSeat {
  return { areaName: "Area", isOtherPseudoDm: false, lineCode: "CNS", lineName: "CNS", occupantHrId: null, parentSeatId: null, path: [seatId], regionName: "Cairo", seatId, seatLabel: null, tier } as OrgSeat;
}

function viewer(flags: Partial<PhoenixCrmViewer>): AudienceViewer {
  return { isSuperAdmin: false, isSfeManager: false, isTestPersona: false, role: "Medical Rep", managerSeats: [], ownTerritories: [], ...flags } as AudienceViewer;
}

function theAudience() {
  // "SAME AS CUSTOMER POTENTIAL BUT EVERYONE HIS SCOPE AND ALSO REPS EVERYONE OPEN THEIR SCOPE".
  assert.equal(potentialSalesAudience(viewer({ ownTerritories: [seat("rep", "REP")] })), "own", "a rep reads his own customers");
  assert.equal(potentialSalesAudience(viewer({})), null, "a rep with no territory reads nothing");
  assert.equal(potentialSalesAudience(viewer({ isSuperAdmin: true, role: "Super Admin" })), "company");
  assert.equal(potentialSalesAudience(viewer({ role: "District Manager", managerSeats: [seat("dm", "DM")] })), "team");
  assert.equal(potentialSalesAudience(viewer({ isTestPersona: true, isSuperAdmin: true, ownTerritories: [seat("rep", "REP")] })), null, "a test persona opens nothing");

  const query = readPotentialSalesQuery({ half: "2026-H2", page: "3", find: ["  Ahmed  "] });
  assert.equal(query.half, "2026-H2");
  assert.equal(query.page, 3);
  assert.equal(query.find, "Ahmed");
  assert.equal(query.office, false, "CNS opens on the invoiced sales; the Office share is the switch's");
  assert.equal(readPotentialSalesQuery({ office: "1" }).office, true);
  assert.equal(readPotentialSalesQuery({ office: "yes" }).office, false, "only office=1 turns it on");
  assert.match(potentialSalesQueryString({ office: true, line: "CNS" }), /office=1/, "the switch survives the next pick");
  assert.ok(!/office/.test(potentialSalesQueryString({ office: false, line: "CNS" })), "off leaves the address clean");
}

export function runPhoenixCrmPotentialSalesTests() {
  theTargetAndTheSplit();
  theCodes();
  thePharmacyStates();
  theContribution();
  theOfficeShare();
  theAudience();
}
