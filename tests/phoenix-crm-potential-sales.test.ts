import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

import { DISTRIBUTORS_WHOSE_CODE_IS_NOT_PROOF } from "../src/lib/customer-identity/suggestions.ts";
import type { PhoenixCrmViewer } from "../src/lib/phoenix-crm/server/access.ts";
import type { OrgSeat } from "../src/lib/phoenix-crm/scope.ts";
import {
  BRICK_NOT_KNOWN,
  brickMonths,
  buildPotentialSales,
  buildPotentialSalesPaced,
  CODE_NEEDS_BRICK,
  filedCodePairs,
  groupByBrick,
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
import { oneReadersBasis, potentialSalesAudience } from "../src/lib/phoenix-crm/server/potential-sales.ts";
import {
  forgetPotentialSalesBasis,
  heldPotentialSalesBasis,
  POTENTIAL_SALES_BASIS_TTL_MS,
} from "../src/lib/phoenix-crm/server/potential-sales-basis-cache.ts";
import { MASKED_SOURCE_DISTRIBUTORS } from "../src/lib/sales/closing-source-mask.ts";
import { stripComments } from "./support/comment-strip.ts";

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
  // Zeros alone are no code. Typed to get past the box, they made fourteen pharmacies one shop (24 Dec 2026).
  for (const zeros of ["0", "0000", " 00 "]) assert.equal(salesPair("PS", zeros), null, `"${zeros}" is no code`);
  assert.deepEqual(typedCodePairs("ibn_sina", "0/428628").map((pair) => pair.codeKey), ["428628", "428628", "428628"], "the real code beside it still counts");
  // El Qema is never counted.
  assert.equal(salesPair("QM", "1234"), null);

  // Owner, 24 Dec 2026: "Count all three Ibn Sina channels in Potential vs sales". A code FILED under one Ibn Sina channel
  // (a marketing pharmacy, a direct-order venue, a CRM distributor link) reaches all three, as a typed one always did.
  for (const channel of ["IS", "IS-S", "is-l"]) {
    assert.deepEqual(filedCodePairs(channel, "0428628").map((pair) => [pair.distributorCode, pair.codeKey]), [["IS", "428628"], ["IS-S", "428628"], ["IS-L", "428628"]], `filed under ${channel}`);
  }
  assert.deepEqual(filedCodePairs("IS-T", "1").map((pair) => pair.distributorCode), ["IS-T"], "the tender channel is not one of the three");
  assert.deepEqual(filedCodePairs("PS", "1").map((pair) => pair.distributorCode), ["PS"], "any other distributor is read as it is filed");
  assert.deepEqual(filedCodePairs("EP-PHS", "1234"), [], "EP-PHS still needs its brick");
  assert.equal(filedCodePairs("EP-PHS", "1234", "BR-1")[0].brickId, "BR-1");
  assert.deepEqual(filedCodePairs("QM", "1234"), [], "El Qema is still never counted");
  // The case it was found on: filed under IS, its boxes billed on IS-S. Three channels are one shop, each box counted once.
  const [billedElsewhere] = build(
    [customer("a", { Saginkgo: 5 })],
    [link("a", "p1", [], { pairs: filedCodePairs("IS", "428628") })],
    [row("IS-S", "428628", "SG001", 3, 300), row("IS", "428628", "SG001", 1, 100)],
  );
  assert.equal(billedElsewhere.products[0].months["2026-07"].boxes, 4, "3 on IS-S and 1 on IS are 4 boxes");
  assert.equal(billedElsewhere.pharmacies.length, 1);
  // Every filed code goes through that door; the one salesPair left in the loader is the Sato code typed on the link.
  const codeLoader = stripComments(readFileSync("src/lib/phoenix-crm/server/potential-sales.ts", "utf8"));
  assert.equal((codeLoader.match(/\bfiledCodePairs\(/g) ?? []).length, 4, "the CRM links, the marketing codes, the venue codes and the merged Sato codes");
  assert.equal((codeLoader.match(/\bsalesPair\(/g) ?? []).length, 1, "a filed code read by salesPair alone is one channel again");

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
  assert.equal(state("other"), "other", "bought only products the customer has no potential of");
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
  assert.match(loader, /input\.office \? readOffice\(periodsByLine\) : Promise\.resolve\(new Map/, "the Office is read only when the switch is on");
  assert.match(loader, /figuresOf\(\{ links, grouping, customers, wanted, months, published, office: asked\.office, families \}\)/, "the page passes its own switch");
  // The approval windows (owner, 18 Dec 2026) read the page's default: the invoiced rows, the Office off.
  assert.match(loader, /figuresOf\(\{ links, grouping, customers, wanted, months, published, office: false, families \}\)/, "the approval read keeps the switch off");
}

function theBricks() {
  // His words (17 Dec 2026): every rep sees his area grouped by bricks, the customers under each with their potential and
  // their achievement, so he knows whether a brick gains him or loses him, and which customers and pharmacies help.
  const seatSales = new Map([["SEAT-REP-1|2026-07", { value: 10_000, areas: new Set(["D16"]) }]]);
  const smouha = { brickId: "BR-1", brickName: "Smouha" };
  const sporting = { brickId: "BR-2", brickName: "Sporting" };
  const customers = build(
    [
      customer("a", { Saginkgo: 6, Royafloxacin: 4 }, smouha),
      customer("b", { Saginkgo: 2 }, smouha),
      customer("c", { Saginkgo: 5 }, sporting),
      customer("d", { Saginkgo: 3 }),
    ],
    [
      link("a", "shared", [["IS", "1"]]),
      link("b", "shared", [["IS", "1"]]),
      link("a", "idle", [["IS", "2"]]),
      link("b", "nocode", []),
      link("c", "p3", [["IS", "3"]]),
    ],
    [row("IS", "1", "SG001", 8, 800), row("IS", "1", "RF001", 5, 500), row("IS", "3", "SG001", 1, 100)],
    seatSales,
  );
  assert.deepEqual(brickMonths(customers), ["2026-07"], "only a closed month can be picked");
  const bricks = groupByBrick(customers, "2026-07", seatSales);
  const brick = (name: string) => bricks.find((entry) => entry.brickName === name);

  // A brick's target of a product is its customers' prescriptions of it; boxes never cross products.
  const one = brick("Smouha");
  assert.deepEqual(
    one?.products.map((product) => [product.family, product.target, product.boxes]),
    [
      ["Saginkgo", 8, 8],
      ["Royafloxacin", 4, 5],
    ],
  );
  assert.equal(one?.standing, "at-target", "every product at its target");
  assert.equal(one?.value, 1_300, "the value its customers brought in the rep's own areas");
  assert.equal(one?.share, 13, "as a share of the rep's month");
  assert.equal(bricks[0].brickName, "Smouha", "the brick bringing the most comes first");

  assert.equal(brick("Sporting")?.standing, "below", "1 box of 5 is below target");
  assert.equal(brick(BRICK_NOT_KNOWN)?.customers.length, 1, "a customer with no brick is kept, under its own heading");

  // Customers who bring sales first, then the ones to work on.
  assert.deepEqual(one?.customers.map((customer) => [customer.customerId, customer.helping]), [
    ["a", true],
    ["b", true],
  ]);
  const sportingDoctor = brick("Sporting")?.customers[0];
  assert.equal(sportingDoctor?.products[0].percent, 20);

  // Pharmacies: their boxes for THIS brick's customers, split by prescriptions; bought, then did not, then no code.
  assert.deepEqual(
    one?.pharmacies.map((pharmacy) => [pharmacy.name, pharmacy.state, pharmacy.customers]),
    [
      ["Pharmacy shared", "bought", 2],
      ["Pharmacy idle", "none", 1],
      ["Pharmacy nocode", "no-code", 1],
    ],
  );
  assert.equal(one?.pharmacies[0].boxes.Saginkgo, 8, "a shop shared by two of the brick's customers is counted whole, once");

  // Owner, 17 Dec 2026: press a customer's name and the pharmacies linked to that customer open — each with the
  // customer's OWN split of what it bought, never the shop's whole figure.
  const first = one?.customers.find((entry) => entry.customerId === "a");
  assert.deepEqual(
    first?.pharmacies.map((pharmacy) => [pharmacy.name, pharmacy.state, pharmacy.sharedWith]),
    [
      ["Pharmacy shared", "bought", 1],
      ["Pharmacy idle", "none", 0],
    ],
  );
  assert.equal(first?.pharmacies[0].boxes.Saginkgo, 6, "customer a's 6 of the shared shop's 8, split 6 : 2 by prescriptions");
  assert.equal(first?.pharmacies[0].boxes.Royafloxacin, 5, "only a prescribes Royafloxacin, so all 5 are a's");
  assert.deepEqual(
    one?.customers.find((entry) => entry.customerId === "b")?.pharmacies.map((pharmacy) => [pharmacy.name, pharmacy.state]),
    [
      ["Pharmacy shared", "bought"],
      ["Pharmacy nocode", "no-code"],
    ],
  );

  // Part of the way: one product at target, one not.
  const part = groupByBrick(build([customer("x", { Saginkgo: 2, Royafloxacin: 10 }, smouha)], [link("x", "p", [["IS", "1"]])], [row("IS", "1", "SG001", 2, 200), row("IS", "1", "RF001", 1, 100)]), "2026-07", new Map());
  assert.equal(part[0].standing, "part");
  assert.equal(part[0].productsAtTarget, 1);
  assert.equal(part[0].share, null, "a seat with no sales has no share, never 0%");

  // A month not closed for the line is never a zero.
  const august = groupByBrick(customers, "2026-08", seatSales);
  assert.ok(august.every((entry) => entry.standing === "not-closed" && entry.share === null));
  const augustA = august.find((entry) => entry.brickName === "Smouha")?.customers.find((entry) => entry.customerId === "a");
  assert.deepEqual(augustA?.pharmacies.map((pharmacy) => pharmacy.state), [null, null], "a month not closed names no pharmacy as bought or not");

  // The address keeps the view, the month and the open brick, and only in the brick view.
  const asked = readPotentialSalesQuery({ view: "bricks", month: "2026-07", brick: "SEAT-REP-1|BR-1" });
  assert.equal(asked.view, "bricks");
  assert.equal(asked.month, "2026-07");
  assert.equal(asked.brick, "SEAT-REP-1|BR-1");
  assert.equal(readPotentialSalesQuery({ brick: "x" }).brick, null, "a brick outside the brick view is dropped");
  assert.equal(readPotentialSalesQuery({ view: "bricks", month: "July" }).month, null);
  assert.match(potentialSalesQueryString(asked), /view=bricks&month=2026-07&brick=SEAT-REP-1%7CBR-1/);
  assert.ok(!/view|month|brick/.test(potentialSalesQueryString({ ...asked, view: "customers" })), "customer by customer leaves the address clean");

  // The loader reads the brick from the customer's validated place, and only for the brick view.
  const loader = readFileSync("src/lib/phoenix-crm/server/potential-sales.ts", "utf8");
  assert.match(loader, /if \(asked\.view === "bricks"\) \{\s+const bricks = await readBricks/);
  assert.match(loader, /"phoenix_crm_places", "id, customer_id, brick_id, brick_name, created_at"/);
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
  // A test login reads as the person it mirrors (owner, 21 Dec 2026: "Show it to tests").
  assert.equal(potentialSalesAudience(viewer({ isTestPersona: true, ownTerritories: [seat("rep", "REP")] })), "own", "a test rep reads his own customers");
  assert.equal(potentialSalesAudience(viewer({ isTestPersona: true, role: "District Manager", managerSeats: [seat("dm", "DM")] })), "team", "a test district manager reads his team");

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

// The held copy (owner, 18 Dec 2026: "Speed it up") — the company-wide read behind every approval window's Customer
// potential box is kept five minutes, shared by callers that arrive together, cleared by every potential or link write,
// never kept when it failed, and each reader gets its own customers so one reader's names never reach the next.
async function theHeldCopy() {
  forgetPotentialSalesBasis();
  let builds = 0;
  const build = () => Promise.resolve({ n: ++builds });
  const t0 = 1_000_000;

  const [a, b] = await Promise.all([heldPotentialSalesBasis(build, t0), heldPotentialSalesBasis(build, t0)]);
  assert.equal(builds, 1, "two windows opened together read the company once");
  assert.equal(a, b);
  assert.equal((await heldPotentialSalesBasis(build, t0 + POTENTIAL_SALES_BASIS_TTL_MS - 1)).n, 1, "inside five minutes the copy is served");
  assert.equal((await heldPotentialSalesBasis(build, t0 + POTENTIAL_SALES_BASIS_TTL_MS)).n, 2, "at five minutes the company is read again");

  forgetPotentialSalesBasis();
  assert.equal((await heldPotentialSalesBasis(build, t0 + POTENTIAL_SALES_BASIS_TTL_MS)).n, 3, "a rep's save clears the copy at once");

  forgetPotentialSalesBasis();
  let fail = true;
  const flaky = () => (fail ? Promise.reject(new Error("timed out")) : Promise.resolve({ n: 99 }));
  await assert.rejects(heldPotentialSalesBasis(flaky, t0));
  fail = false;
  assert.equal((await heldPotentialSalesBasis(flaky, t0)).n, 99, "a failed read is never kept: the next window tries again");

  // A write that lands while a read is in flight: that read's answer predates the write, so it is not served after it.
  forgetPotentialSalesBasis();
  let release: (value: { n: number }) => void = () => {};
  const slow = heldPotentialSalesBasis(() => new Promise<{ n: number }>((resolve) => (release = resolve)), t0);
  forgetPotentialSalesBasis();
  release({ n: 1 });
  await slow;
  assert.equal((await heldPotentialSalesBasis(() => Promise.resolve({ n: 2 }), t0)).n, 2, "a write during a read is not hidden by it");
  forgetPotentialSalesBasis();

  const held = { customers: [{ customerId: "c1", repName: null, potential: { SAG: 5 } }] as unknown as SalesCustomerInput[], links: [] };
  const first = oneReadersBasis(held);
  first.customers[0].repName = "filled by the page";
  first.customers[0].potential.SAG = 0;
  const second = oneReadersBasis(held);
  assert.equal(second.customers[0].repName, null, "one reader's names never reach the next");
  assert.equal(second.customers[0].potential.SAG, 5, "nor its potentials");
  assert.equal(second.links, held.links, "the shared rows are handed out as they are, never copied");

  // Every write in customer-potential.ts clears the copy: a save that did not would hide the rep's change for five minutes.
  const code = stripComments(readFileSync(new URL("../src/lib/phoenix-crm/server/customer-potential.ts", import.meta.url), "utf8"));
  assert.equal((code.match(/forgetPotentialSalesBasis\(\);/g) ?? []).length, 7, "saved, linked, coded, and the four administered moves");
}

// The Find button stood 4px above its search box (owner, 26 Dec 2026: "fix the Find button on Potential vs sales"):
// the box is h-10 and the button was min-h-11. Heights are compared in Tailwind's own steps, 4px each.
function theFindButton() {
  const folder = new URL("../src/components/phoenix-crm/", import.meta.url);
  const field = readFileSync(new URL("../src/components/ui/form-tokens.ts", import.meta.url), "utf8").match(/phxFieldClassName =\s*"h-(\d+) /);
  const button = readFileSync(new URL("crm-button.tsx", folder), "utf8").match(/^ {2}field: "min-h-(\d+) px-4 py-2 text-sm sm:min-h-(\d+)",$/m);
  assert.ok(field && button, "the field's height and the button's field size are both readable");
  assert.equal(button[2], field[1], "from a tablet up, a button beside a field is exactly as tall as the field");
  assert.equal(button[1], "11", "on a phone it has a row of its own and keeps a thumb's 44px");

  // Every search row that puts its button beside the box, wherever it is drawn next.
  const rows: string[] = [];
  for (const name of readdirSync(folder, { recursive: true, encoding: "utf8" }).filter((file) => file.endsWith(".tsx"))) {
    const source = readFileSync(new URL(name.replaceAll("\\", "/"), folder), "utf8");
    for (const [form] of source.matchAll(/<form className="[^"]*sm:flex-row sm:items-end[\s\S]*?<\/form>/g)) {
      const buttons = form.split("<CrmButton").slice(1);
      rows.push(name);
      assert.ok(buttons.length > 0 && buttons.every((text) => /^[\s\S]{0,400}?size="field"/.test(text)), `${name}: every button on the search row is size="field"`);
    }
  }
  assert.ok(rows.includes("potential-sales-view.tsx") && rows.includes("potential-detailed.tsx"), `the two Find rows were read, found ${rows.join(", ")}`);
}

/** The page works it out a little at a time (31 Dec 2026): in one go the company's held the page server for 1.4 s. */
async function pacedIsTheSameAnswer() {
  const input = {
    customers: [customer("a", { Saginkgo: 5, Royafloxacin: 10 }), customer("b", { Saginkgo: 15 }), customer("c", {})],
    familyOf,
    links: [link("a", "p1", [["IS", "805681"]]), link("b", "p1", [["IS", "805681"]]), link("b", "p2", [["PS", "77"]]), link("a", "p3", [], { waiting: true })],
    months: MONTHS,
    published: PUBLISHED,
    rows: [row("IS", "805681", "SG001", 4, 400), row("PS", "77", "SG001", 2, 200)],
    seatSales: new Map(),
    wanted: new Set(["a", "b", "c", "nobody"]),
  };
  const [paced, atOnce] = [await buildPotentialSalesPaced(input), buildPotentialSales(input)];
  assert.equal(atOnce.length, 2, "the two with a potential");
  assert.deepEqual(paced, atOnce);
}

export async function runPhoenixCrmPotentialSalesTests() {
  await pacedIsTheSameAnswer();
  theFindButton();
  theTargetAndTheSplit();
  theCodes();
  thePharmacyStates();
  theContribution();
  theOfficeShare();
  theBricks();
  theAudience();
  await theHeldCopy();
}
