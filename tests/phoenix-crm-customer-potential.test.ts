import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

import ExcelJS from "exceljs";

import type { PhoenixCrmViewer } from "../src/lib/phoenix-crm/server/access.ts";
import type { OrgSeat } from "../src/lib/phoenix-crm/scope.ts";
import {
  CANNOT_CHANGE_LATER,
  firstAlreadySaved,
  isPharmacyLinked,
  linkCodesFromDesk,
  nearestClinicMeters,
  normalizeSatoCode,
  parsePotentialEntries,
  PHARMACY_LINK_RADIUS_METERS,
  PHARMACY_LINKS_MAX,
  PHARMACY_LINKS_MIN,
  ONE_PHARMACY_CUSTOMERS,
  pharmacyLinksMinFor,
  linkedPharmacyCount,
  pharmaciesStillNeeded,
  pharmaciesStillNeededText,
  PHARMACIES_HINT,
  POTENTIAL_LOCKED,
  heldTwinOf,
  pharmacyNamesAgree,
  pharmacyTooFarText,
  potentialByPharmacy,
  potentialText,
  recommendPharmacies,
  SATO_CODE_SHAPE,
  slotsLeft,
  type PharmacySighting,
  type PotentialEntry,
} from "../src/lib/phoenix-crm/customer-potential-rules.ts";
import { buildPotentialBoard, POTENTIAL_BOARD_PATHS, potentialBoardAudience } from "../src/lib/phoenix-crm/server/customer-potential-board.ts";
import { buildPotentialBoardWorkbook } from "../src/lib/phoenix-crm/server/customer-potential-workbook.ts";
import { buildDetailed, buildPotentialWorkbookView } from "../src/lib/phoenix-crm/server/potential-dashboard.ts";
import { countTerritories, customerStates, customerStatesFromSummary, placesOf, type PotentialSummaryTuple } from "../src/lib/phoenix-crm/server/potential-territories.ts";
import {
  choiceInReach,
  chosenTerritories,
  filledShare,
  LIST_POTENTIAL_FILTERS,
  listPotentialCounts,
  listPotentialLine,
  matchesListPotential,
  readListPotentialFilter,
  orderPotential,
  pageOf,
  placesToList,
  potentialQueryString,
  potentialStage,
  readPotentialQuery,
  sumPotential,
  teamsOf,
  vacantTerritories,
  workingTerritories,
} from "../src/lib/phoenix-crm/potential-dashboard-rules.ts";
import {
  dayRows,
  daysWorked,
  everyDay,
  orderProgress,
  periodOf,
  periodText,
  pharmaciesFrom,
  pressDay,
  progressIn,
  readPeriodChoice,
  type PotentialPeriodChoice,
} from "../src/lib/phoenix-crm/potential-progress-rules.ts";
import { manualLinkRow } from "../src/lib/phoenix-crm/server/customer-potential.ts";
import { buildMarketingVenuePhoenixCode } from "../src/lib/marketing-requests/direct-order-venue-sync.ts";
import { stripComments } from "./support/comment-strip.ts";

function read(path: string): string {
  return readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
}

function seat(seatId: string, tier: string, extra: Partial<OrgSeat> = {}): OrgSeat {
  return {
    areaName: `Area ${seatId}`,
    isOtherPseudoDm: false,
    lineCode: "CNS",
    lineName: "CNS",
    occupantHrId: null,
    parentSeatId: null,
    path: [seatId],
    regionName: "Cairo",
    seatId,
    seatLabel: null,
    tier,
    ...extra,
  } as OrgSeat;
}

type AudienceViewer = Parameters<typeof potentialBoardAudience>[0];

function viewer(flags: Partial<PhoenixCrmViewer>): AudienceViewer {
  return { isSuperAdmin: false, isSfeManager: false, isTestPersona: false, role: "Medical Rep", managerSeats: [], ...flags } as AudienceViewer;
}

function theRules() {
  const families = ["Saginkgo", "Royafloxacin"];
  const parsed = parsePotentialEntries(
    [
      { family: "saginkgo", rxPerMonth: "5" },
      { family: "Royafloxacin", rxPerMonth: 7 },
    ],
    families,
  );
  assert.ok(parsed.ok);
  assert.deepEqual(parsed.ok && parsed.value, [
    { family: "Saginkgo", rxPerMonth: 5 },
    { family: "Royafloxacin", rxPerMonth: 7 },
  ], "the owner's own example: Dr Ahmed, 5 Rx Saginkgo and 7 Rx Royafloxacin");
  const skipped = parsePotentialEntries([{ family: "Saginkgo", rxPerMonth: "" }, { family: "Royafloxacin", rxPerMonth: "0" }], families);
  assert.deepEqual(skipped.ok && skipped.value, [{ family: "Royafloxacin", rxPerMonth: 0 }], "an empty box is left for later; a zero is a figure");
  assert.equal(parsePotentialEntries([{ family: "Saginkgo", rxPerMonth: "" }], families).ok, false, "nothing to save is refused");
  assert.equal(parsePotentialEntries([{ family: "Lacto", rxPerMonth: "3" }], families).ok, false, "a product off the line is refused");
  assert.equal(parsePotentialEntries([{ family: "Saginkgo", rxPerMonth: "2.5" }], families).ok, false, "a fraction is refused");
  assert.equal(parsePotentialEntries([{ family: "Saginkgo", rxPerMonth: "10000" }], families).ok, false, "past 9,999 is refused");
  assert.equal(
    parsePotentialEntries([{ family: "Saginkgo", rxPerMonth: "1" }, { family: "SAGINKGO", rxPerMonth: "2" }], families).ok,
    false,
    "the same product twice is refused",
  );

  assert.equal(firstAlreadySaved([{ family: "Saginkgo", rxPerMonth: 5 }], new Set(["Saginkgo"])), "Saginkgo", "🔴 a saved box is never written again by the rep");
  assert.equal(firstAlreadySaved([{ family: "Royafloxacin", rxPerMonth: 5 }], new Set(["Saginkgo"])), null);

  // 🔴 A SATO CODE IS READ, NEVER MADE (owner, 13 Dec 2026): only an existing code's shape is accepted.
  assert.equal(normalizeSatoCode("DOP-000123"), "DOP-000123");
  assert.equal(normalizeSatoCode("dop 123"), "DOP-000123");
  assert.equal(normalizeSatoCode("١٢٣"), "DOP-000123", "Arabic digits read as the same code");
  assert.equal(normalizeSatoCode("0"), null);
  assert.equal(normalizeSatoCode("ABC-12"), null);
  assert.equal(normalizeSatoCode(""), null);

  assert.equal(PHARMACY_LINKS_MAX, 5, "up to five pharmacies a customer (owner, 24 Dec 2026: \"Allow a fifth\")");
  assert.equal(PHARMACY_LINK_RADIUS_METERS, 1500, "within 1,500 m of the customer");
  assert.equal(slotsLeft(0), 5);
  assert.equal(slotsLeft(4), 1, "🔴 a customer with four can take the near one");
  assert.equal(slotsLeft(5), 0);
  assert.equal(slotsLeft(6), 0);

  const clinic = { lat: 30.0444, lon: 31.2357 };
  const near = nearestClinicMeters({ lat: 30.0534, lon: 31.2357 }, [clinic]);
  assert.ok(near !== null && near > 950 && near < 1050, `about a kilometre north reads about 1,000 m (read ${near})`);
  assert.equal(nearestClinicMeters({ lat: 30.05, lon: 31.24 }, []), null, "no clinic, no distance");
  assert.match(pharmacyTooFarText(1820), /1,820 m/);
  assert.match(CANNOT_CHANGE_LATER, /Only the System Administrator/);

  // The polyclinic: four customers, five prescriptions each, make the pharmacy downstairs twenty.
  const potentials = new Map<string, PotentialEntry[]>(
    ["c1", "c2", "c3", "c4"].map((id) => [id, [{ family: "Saginkgo", rxPerMonth: 5 }]]),
  );
  potentials.set("c4", [{ family: "Saginkgo", rxPerMonth: 5 }, { family: "Royafloxacin", rxPerMonth: 2 }]);
  const rows = potentialByPharmacy(
    [
      ...["c1", "c2", "c3", "c4"].map((id) => ({ pharmacyKey: "p1", pharmacyName: "Downstairs", satoCode: null, customerId: id, customerName: id, repName: null, byHand: false })),
      { pharmacyKey: "p1", pharmacyName: "Downstairs", satoCode: "DOP-000009", customerId: "c1", customerName: "c1", repName: null, byHand: false },
    ],
    potentials,
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0].customers.length, 4, "a customer is counted once in a pharmacy");
  assert.deepEqual(rows[0].potential, { Saginkgo: 20, Royafloxacin: 2 });
  assert.equal(rows[0].satoCode, "DOP-000009", "a code on any of its links reaches the pharmacy");
  assert.equal(potentialText(rows[0].potential), "Royafloxacin 2 · Saginkgo 20");
  assert.equal(potentialText([{ family: "Saginkgo", rxPerMonth: 5 }, { family: "Royafloxacin", rxPerMonth: 7 }]), "Saginkgo 5 · Royafloxacin 7");
}

function aDirectOrderPharmacyIsLinkedOnlyWithItsSatoCode() {
  // His words, 13 Dec 2026: "if a rep choose that this pharmacy is direct order … he must put its name and must
  // capture the location … the Ibn Sina or Pharma Overseas code are not required by him. But once the manager get
  // the pharmacy SATU code, then the system identify this pharmacy distributor code and put it, and then the
  // pharmacy is linked. Without those steps, the pharmacy is not linked."
  assert.equal(isPharmacyLinked({ directOrder: true, satoCode: null }), false, "🔴 no Sato code, not linked");
  assert.equal(isPharmacyLinked({ directOrder: true, satoCode: "  " }), false);
  assert.equal(isPharmacyLinked({ directOrder: true, satoCode: "DOP-000123" }), true);
  assert.equal(isPharmacyLinked({ directOrder: false, satoCode: null }), true, "a pharmacy with a distributor code is linked when saved");

  // The system puts the desk's codes on the link: Pharma Overseas PS, else PS-T; Ibn Sina IS, else IS-S, else IS-L.
  assert.deepEqual(
    linkCodesFromDesk([
      { distributorCode: "PS-T", customerCode: "777" },
      { distributorCode: "PS", customerCode: "0001513103" },
      { distributorCode: "IS-L", customerCode: "4455" },
      { distributorCode: "UCP", customerCode: "99999" },
    ]),
    { pharma_overseas_code: "0001513103", ibn_sina_code: "4455" },
  );
  assert.deepEqual(linkCodesFromDesk([{ distributorCode: "UCP", customerCode: "12345" }]), { pharma_overseas_code: null, ibn_sina_code: null }, "a distributor that is neither is left on the desk");
  assert.deepEqual(linkCodesFromDesk([{ distributorCode: "is", customerCode: "12" }]), { pharma_overseas_code: null, ibn_sina_code: null }, "a code the link would refuse is left out");

  const clinics = [{ lat: 30.0444, lon: 31.2357 }];
  const pin = { lat: 30.045, lon: 31.2357, accuracyMeters: 12 };
  // The name and the location are enough for a direct-order pharmacy; with no match it waits for its Sato code.
  const waiting = manualLinkRow({ name: "صيدلية النور", codes: {}, directOrder: true, pin }, clinics, []);
  assert.equal(waiting.direct_order, true);
  assert.equal(waiting.sato_code, null);
  assert.equal(isPharmacyLinked({ directOrder: waiting.direct_order === true, satoCode: waiting.sato_code as string | null }), false, "🔴 added by hand with no Sato code: not linked");
  // A code typed beside the mark is not his to give: the desk's codes come with the Sato code.
  const typed = manualLinkRow({ name: "صيدلية النور", codes: { pharmaOverseas: "123456" }, directOrder: true, pin }, clinics, []);
  assert.equal(typed.pharma_overseas_code, null, "🔴 a direct-order pharmacy keeps no code the rep typed");
  // Without the mark, a code is still needed.
  assert.throws(() => manualLinkRow({ name: "صيدلية النور", codes: {}, directOrder: false, pin }, clinics, []), /Pharma Overseas code or its Ibn Sina code/);
  // The name and the location stay required for a direct-order pharmacy.
  assert.throws(() => manualLinkRow({ name: "", codes: {}, directOrder: true, pin }, clinics, []));
  assert.throws(() => manualLinkRow({ name: "صيدلية النور", codes: {}, directOrder: true, pin: null }, clinics, []));

  // Every door that puts a Sato code on a link puts the desk's codes on it too.
  const server = stripComments(read("src/lib/phoenix-crm/server/customer-potential.ts"));
  assert.match(server, /insert\(await withDeskCodes\(rows\)\)/, "a link saved with its Sato code carries the desk's codes");
  assert.match(server, /readDirectOrderDistributorCodes\(\[found\.id\]\)/, "the manager's Sato code brings the desk's codes");
  assert.match(server, /\.\.\.deskCodeStamp\(desk\.get\(found\.id\) \?\? \[\]\)/, "and they ride the same stamp to every customer waiting on it");
}

// 🔴 EVERY CODE THE DIRECT-ORDER DESK HOLDS CAN BE LINKED (15 Dec 2026). The table accepted only DOP-######, so a rep who
// picked a pharmacy that crossed from marketing was told "Could not link the pharmacies" — 166 live pharmacies.
function everyDeskCodeCanBeLinked() {
  // The check as the database holds it: the newest migration that writes it.
  const folder = "supabase/migrations";
  const checks = readdirSync(folder)
    .filter((file) => file.endsWith(".sql"))
    .sort()
    .map((file) => readFileSync(`${folder}/${file}`, "utf8").replace(/--.*$/gm, ""))
    .filter((sql) => sql.includes("phoenix_crm_customer_pharmacy_links"))
    .flatMap((sql) => [...sql.matchAll(/check \(sato_code is null or sato_code ~ '([^']+)'\)/g)].map((match) => match[1]));
  assert.ok(checks.length > 0, "the table's check on the Sato code is found");
  const accepted = new RegExp(checks[checks.length - 1]);

  const marketingId = "6c1f0000-0000-0000-0000-00000000abcd";
  const deskCodes = [
    "DOP-000123",
    "PHX-MP-021AD25EE2", // صيدلية نبيل, the one refused on 15 Dec 2026
    "PHX-MT-133F06A467",
    buildMarketingVenuePhoenixCode(null, marketingId),
    buildMarketingVenuePhoenixCode("142301", marketingId),
    buildMarketingVenuePhoenixCode("GIZ000123", marketingId),
    buildMarketingVenuePhoenixCode("MP-00012", marketingId, 1),
    buildMarketingVenuePhoenixCode(null, marketingId, 3),
  ];
  for (const code of deskCodes) {
    assert.ok(accepted.test(code), `🔴 the table accepts ${code}`);
    assert.equal(normalizeSatoCode(code), code, `a manager can type ${code}`);
  }
  for (const code of ["", "DOP-123", "PHX-MP-", "PHX-MX-021AD25EE2", "PHX-MP-021AD25EE2F", "phx-mp-021ad25ee2", "0001513103"]) {
    assert.equal(accepted.test(code), false, `the table still refuses "${code}"`);
  }
  assert.equal(checks[checks.length - 1], SATO_CODE_SHAPE.source, "🔴 the table and the screen hold one shape");

  assert.equal(normalizeSatoCode("phx mp 021ad25ee2"), "PHX-MP-021AD25EE2");
  assert.equal(normalizeSatoCode("phx-mp-٠٢١ad25ee2"), "PHX-MP-021AD25EE2", "Arabic digits read as the same code");
  assert.equal(normalizeSatoCode("PHX-MP-"), null);
  assert.equal(normalizeSatoCode("PHX-MP-021AD25EE2F"), null, "eleven letters is no code");

  // Added by hand, matched by the system: the same code goes on the link.
  const point = { lat: 30.045, lon: 31.2357 };
  const matched = manualLinkRow(
    { name: "صيدلية نبيل", codes: {}, directOrder: true, pin: { ...point, accuracyMeters: 12 } },
    [{ lat: 30.0444, lon: 31.2357 }],
    [{ kind: "marketing_pharmacy", id: "m1", name: "صيدلية نبيل", ...point, directOrderPharmacyId: "d1", satoCode: "PHX-MP-021AD25EE2", validated: true, nursery: false }],
  );
  assert.equal(matched.sato_code, "PHX-MP-021AD25EE2");
  assert.ok(accepted.test(String(matched.sato_code)), "🔴 and the table accepts it");
}

function whoReadsTheBoard() {
  // His words: "The District Manager, the SFE and you see it read only. AND TRAINING MANAGER AND ALL MARKETERS
  // PRODUCT MANAGERS GROUP PRODUCT MANAGERS AND MARKETING MANAGER". "Their own line only" for the product people.
  assert.equal(potentialBoardAudience(viewer({ isSuperAdmin: true, role: "Super Admin" })), "company");
  assert.equal(potentialBoardAudience(viewer({ isSfeManager: true, role: "SFE Manager" })), "company");
  assert.equal(potentialBoardAudience(viewer({ role: "Training Manager" })), "company");
  assert.equal(potentialBoardAudience(viewer({ role: "Marketing Manager" })), "company");
  assert.equal(potentialBoardAudience(viewer({ role: "Product Manager" })), "line");
  assert.equal(potentialBoardAudience(viewer({ role: "Group Product Manager" })), "line");
  assert.equal(potentialBoardAudience(viewer({ role: "District Manager", managerSeats: [seat("dm", "DM")] })), "team");
  assert.equal(potentialBoardAudience(viewer({ role: "District Manager", managerSeats: [seat("dm", "ACTING_DM")] })), "team");
  assert.equal(potentialBoardAudience(viewer({ role: "National Sales Manager", managerSeats: [seat("nsm", "NSM")] })), "team");
  assert.equal(potentialBoardAudience(viewer({ role: "CEO" })), "company", "the CEO reads every line (owner, 17 Dec 2026: \"everydm and above\")");
  assert.equal(potentialBoardAudience(viewer({ role: "Medical Rep" })), null, "a rep reads his own customers on their pages, never the board");
  // A test login reads the board as the person it mirrors (owner, 21 Dec 2026: "Show it to tests").
  assert.equal(potentialBoardAudience(viewer({ isTestPersona: true, role: "District Manager", managerSeats: [seat("dm", "DM")] })), "team", "a test district manager reads his team, as the manager he mirrors");
  assert.equal(potentialBoardAudience(viewer({ isTestPersona: true, role: "CEO" })), "company", "a test CEO reads every line");
  assert.equal(potentialBoardAudience(viewer({ isTestPersona: true, role: "Medical Rep" })), null, "a test rep reads the board no more than a real rep");
}

function theBoard() {
  const seats = [
    seat("r1", "REP", { occupantHrId: "H1", lineName: "CNS" }),
    seat("r2", "REP", { occupantHrId: "H2", lineName: "Pedia", lineCode: "PED" }),
  ];
  const board = buildPotentialBoard({
    audience: "company",
    seats,
    customers: [
      { id: "c1", name: "Ahmed", seat_id: "r1" },
      { id: "c2", name: "Mona", seat_id: "r1" },
      { id: "c3", name: "Sara", seat_id: "r1" },
      { id: "c4", name: "Hany", seat_id: "r2" },
    ],
    potentials: [
      { customer_id: "c1", seat_id: "r1", product_family: "Saginkgo", rx_per_month: 5 },
      { customer_id: "c1", seat_id: "r1", product_family: "Royafloxacin", rx_per_month: 7 },
      { customer_id: "c2", seat_id: "r1", product_family: "Saginkgo", rx_per_month: 5 },
      { customer_id: "gone", seat_id: "r1", product_family: "Saginkgo", rx_per_month: 99 },
    ],
    links: [
      { customer_id: "c1", seat_id: "r1", pharmacy_key: "p1", pharmacy_name: "Downstairs", direct_order: true, sato_code: "DOP-000009", linked_at: "2026-12-13T10:00:00Z" },
      { customer_id: "c2", seat_id: "r1", pharmacy_key: "p1", pharmacy_name: "Downstairs", direct_order: true, sato_code: "DOP-000009", linked_at: "2026-12-13T11:00:00Z" },
      { customer_id: "c1", seat_id: "r1", pharmacy_key: "p3", pharmacy_name: "Waiting", direct_order: true, sato_code: null, linked_at: "2026-12-13T12:30:00Z" },
      { customer_id: "c4", seat_id: "r2", pharmacy_key: "p2", pharmacy_name: "Corner", direct_order: false, sato_code: null, linked_at: "2026-12-13T12:00:00Z" },
    ],
    repNameOf: (hrId) => (hrId === "H1" ? "Rep One" : hrId === "H2" ? "Rep Two" : null),
  });
  assert.deepEqual(board.validatedByLine, { CNS: 3, Pedia: 1 });
  assert.deepEqual(board.emptyByLine, { CNS: 1 }, "🔴 a validated customer with nothing filled is counted — the point of the board");
  assert.deepEqual(board.lines, ["CNS", "Pedia"]);
  assert.equal(board.customers.length, 3, "a customer with nothing filled is not listed");
  assert.ok(!board.customers.some((row) => row.customerId === "gone"), "a potential of a customer out of reach is ignored");
  const ahmed = board.customers.find((row) => row.customerId === "c1")!;
  assert.equal(ahmed.totalRx, 12);
  assert.equal(ahmed.repName, "Rep One");
  assert.equal(ahmed.pharmacies[0].waitingForSatoCode, false, "a direct-order pharmacy with its Sato code is linked");
  const waiting = ahmed.pharmacies.find((pharmacy) => pharmacy.name === "Waiting")!;
  assert.equal(waiting.waitingForSatoCode, true, "a direct-order pharmacy with no code waits for its Sato code");
  assert.ok(
    !board.pharmacies.some((row) => row.pharmacyKey === "p3"),
    "🔴 a direct-order pharmacy waiting for its Sato code is NOT linked: no pharmacy row, no sum, no count (owner, 13 Dec 2026)",
  );
  const hany = board.customers.find((row) => row.customerId === "c4")!;
  assert.equal(hany.totalRx, 0, "a pharmacy alone lists the customer with no potential");
  const downstairs = board.pharmacies.find((row) => row.pharmacyKey === "p1")!;
  assert.deepEqual(downstairs.potential, { Royafloxacin: 7, Saginkgo: 10 }, "two customers of one pharmacy add up");
  assert.equal(downstairs.totalRx, 17);
  assert.deepEqual(downstairs.lineNames, ["CNS"]);
  assert.deepEqual(board.familiesByLine, { CNS: ["Royafloxacin", "Saginkgo"], Pedia: [] }, "a line listed by a pharmacy alone has no product column yet");
}

// ── The dashboard (owner, 17 Dec 2026): "i want to make a dashboard for everydm and above and track their teams
// cusromer potentials and get summarizef view and detailed one also sfe marketing and training" ────────────────

/** Two CNS districts, one with a vacant manager seat and a vacant territory, and the Pedia line with one rep. */
function theField() {
  const nsm = seat("nsm", "NSM", { occupantHrId: "N" });
  const dm1 = seat("dm1", "DM", { occupantHrId: "D1", path: ["nsm", "dm1"], regionName: "Giza" });
  const dm2 = seat("dm2", "DM", { path: ["nsm", "dm2"], regionName: "Delta" });
  const reps = [
    seat("r1", "REP", { occupantHrId: "H1", path: ["nsm", "dm1", "r1"] }),
    seat("r2", "REP", { occupantHrId: "H2", path: ["nsm", "dm2", "r2"] }),
    seat("r3", "REP", { path: ["nsm", "dm2", "r3"] }),
    seat("r4", "REP", { occupantHrId: "H4", path: ["r4"], lineName: "Pedia", lineCode: "PED" }),
  ];
  const org = { seats: new Map([nsm, dm1, dm2, ...reps].map((entry) => [entry.seatId, entry])) };
  const names: Record<string, string> = { N: "The National", D1: "The District", H1: "Rep One", H2: "Rep Two", H4: "Rep Four" };
  const rows = {
    customers: [
      { id: "c1", name: "Ahmed", seat_id: "r1" },
      { id: "c2", name: "Mona", seat_id: "r1" },
      { id: "c3", name: "Sara", seat_id: "r1" },
      { id: "c4", name: "Hany", seat_id: "r1" },
      { id: "c5", name: "Laila", seat_id: "r2" },
      { id: "c6", name: "Nour", seat_id: "r3" },
      { id: "c7", name: "Omar", seat_id: "r4" },
    ],
    potentials: [
      { customer_id: "c1", seat_id: "r1", product_family: "Saginkgo", rx_per_month: 5, entered_at: "2026-12-16T22:30:00Z" },
      { customer_id: "c1", seat_id: "r1", product_family: "Conviban", rx_per_month: 7, entered_at: "2026-12-18T09:00:00Z" },
      { customer_id: "c6", seat_id: "r3", product_family: "Conviban", rx_per_month: 40, entered_at: "2026-12-16T10:00:00Z" },
      { customer_id: "c7", seat_id: "r4", product_family: "Lacto", rx_per_month: 0, entered_at: "2026-12-17T10:00:00Z" },
    ],
    links: [
      { customer_id: "c1", seat_id: "r1", pharmacy_key: "p1", pharmacy_name: "Downstairs", direct_order: false, sato_code: null, origin: "recommended", linked_at: "2026-12-13T10:00:00Z" },
      { customer_id: "c1", seat_id: "r1", pharmacy_key: "p2", pharmacy_name: "Corner", direct_order: false, sato_code: null, origin: "manual", linked_at: "2026-12-13T10:00:00Z" },
      { customer_id: "c2", seat_id: "r1", pharmacy_key: "p1", pharmacy_name: "Downstairs", direct_order: false, sato_code: null, origin: "recommended", linked_at: "2026-12-13T10:00:00Z" },
      { customer_id: "c2", seat_id: "r1", pharmacy_key: "p2", pharmacy_name: "Corner", direct_order: true, sato_code: "DOP-000009", origin: "recommended", linked_at: "2026-12-13T10:00:00Z" },
      { customer_id: "c3", seat_id: "r1", pharmacy_key: "p3", pharmacy_name: "Waiting", direct_order: true, sato_code: null, origin: "manual", linked_at: "2026-12-13T10:00:00Z" },
    ],
  };
  const nameIt = (hrId: string) => names[hrId] ?? hrId;
  const places = placesOf(org, reps, nameIt);
  const states = customerStates(rows);
  return { reps, org, rows, places, states, nameIt, territories: countTerritories(places, states) };
}

/**
 * The summary is ONE request (25 Dec 2026): the database adds the rows up per Cairo day and decides nothing, and the
 * figures come out of the same fold as the three reads' — the detailed list's and the Excel file's.
 */
function theSummaryIsOneReadOfTheSameFigures() {
  const { places, rows, states, territories } = theField();
  const day13 = "2026-12-13";
  const tuples: PotentialSummaryTuple[] = [
    // 22:30 UTC on the 16th is 00:30 on the 17th in Cairo.
    ["c1", "r1", [["2026-12-17", "Saginkgo", 5], ["2026-12-18", "Conviban", 7]], [[day13, false, false, "manual", 1], [day13, false, false, "recommended", 1]]],
    ["c2", "r1", [], [[day13, false, false, "recommended", 1], [day13, true, true, "recommended", 1]]],
    ["c3", "r1", [], [[day13, true, false, "manual", 1]]],
    ["c4", "r1", [], []],
    ["c5", "r2", [], []],
    ["c6", "r3", [["2026-12-16", "Conviban", 40]], []],
    ["c7", "r4", [["2026-12-17", "Lacto", 0]], []],
  ];
  assert.deepEqual(customerStatesFromSummary(tuples), states, "the summary's one read gives every customer the state the three reads gave him");
  assert.deepEqual(countTerritories(places, customerStatesFromSummary(tuples)), territories, "and every territory the same counts, a saved zero filled and a pharmacy waiting for its code apart");

  const links = [0, 1, 2].map((n) => ({ customer_id: "c4", seat_id: "r1", direct_order: false, sato_code: null, origin: "manual", linked_at: `${day13}T1${n}:00:00Z` }));
  assert.deepEqual(
    customerStatesFromSummary([["c4", "r1", [], [[day13, false, false, "manual", 3]]]]),
    customerStates({ customers: rows.customers.filter((row) => row.id === "c4"), potentials: [], links }),
    "three pharmacies of one day and one kind count three, linked and by hand",
  );

  const code = (path: string) => stripComments(readFileSync(new URL(`../${path}`, import.meta.url), "utf8")).replace(/\r\n/g, "\n");
  const dashboard = code("src/lib/phoenix-crm/server/potential-dashboard.ts");
  assert.match(dashboard, /summary \? loadPotentialStates\(\[\.\.\.read\]\) : null,\s*summary \? null : readPotentialRows\(\[\.\.\.read\]\)/, "🔴 the summary never fetches the rows the detailed list prints: 60 requests and 11 MB for the company");
  const board = code("src/lib/phoenix-crm/server/customer-potential-board.ts");
  const loader = board.slice(board.indexOf("export async function loadPotentialStates("), board.indexOf("export type PotentialWorkbookView"));
  assert.match(loader, /\.rpc\("phoenix_crm_potential_summary_rows", \{ p_seat_ids: \[\.\.\.seatIds\] \}\)/, "one request, naming the territories the caller may read");
  assert.match(loader, /if \(isMissingRpcError\(error\)\) return customerStates\(await readPotentialRows\(seatIds\)\);\s*if \(error\) throw/, "only a missing function falls back to the three reads; any other failure is said");
  assert.match(loader, /if \(!Array\.isArray\(data\)\) throw/, "a broken answer is an error, never 'nothing filled'");

  const sql = readFileSync(new URL("../supabase/migrations/20261225025834_phoenix_crm_potential_summary_rows.sql", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  assert.equal(sql.split("at time zone 'Africa/Cairo')::date").length - 1, 2, "a day is Cairo's, for the figures and for the pharmacies");
  assert.match(sql, /and l\.is_test = false\s+and l\.removed_at is null/, "a pharmacy taken off a customer is in no count");
  assert.match(sql, /and c\.list_type = 'PM'\s+and c\.status = 'active'\s+and c\.is_test = false;/, "active PM customers, real ones");
  assert.ok(sql.includes("revoke execute on function public.phoenix_crm_potential_summary_rows(text[]) from public, anon, authenticated;"), "never the browser roles");

  // Building a formatter costs forty times what using one does, and this page asked for 35,000 days.
  const format = code("src/lib/i18n/format.ts");
  const parts = format.slice(format.indexOf("export function currentCairoDateParts("), format.indexOf("export function currentCairoDateOnlyIso("));
  assert.match(parts, /CAIRO_DATE_PARTS\.formatToParts\(now\)/, "the Cairo day comes from one kept formatter");
  assert.doesNotMatch(parts, /new Intl\./, "🔴 never a formatter built per row: it held the server 4.4 s on every open");
}

function theDashboardSummary() {
  assert.equal(potentialStage({ filled: true, linked: 0, pharmacies: 0 }), "filled");
  assert.equal(potentialStage({ filled: false, linked: 2, pharmacies: 2 }), "ready", "two linked pharmacies open the box");
  assert.equal(potentialStage({ filled: false, linked: 1, pharmacies: 4 }), "started", "🔴 one linked and three waiting is not ready");
  assert.equal(potentialStage({ filled: false, linked: 0, pharmacies: 0 }), "untouched");

  const { territories } = theField();
  const one = territories.find((row) => row.seatId === "r1")!;
  assert.deepEqual(
    [one.customers, one.filled, one.ready, one.started, one.untouched, one.withPharmacies, one.totalRx],
    [4, 1, 1, 1, 1, 2, 12],
    "one stage each, and only a LINKED pharmacy counts",
  );
  assert.equal(one.days["2026-12-17"].filled, 1, "🔴 a customer is counted once, on the CAIRO day of the first figure");
  assert.equal(one.days["2026-12-18"].filled, 0);
  assert.equal(one.teamManager, "The District");
  assert.equal(one.teamName, "Giza");
  const four = territories.find((row) => row.seatId === "r4")!;
  assert.deepEqual([four.filled, four.totalRx], [1, 0], "a zero is a figure, so the customer is filled");
  assert.equal(four.teamName, "No district");

  // 🔴 THE FIGURES ARE THE DAILY SHEETS' OWN: a territory with nobody on it is counted apart, never in a headline.
  const total = sumPotential(workingTerritories(territories));
  assert.deepEqual([total.reps, total.repsStarted, total.customers, total.filled, total.totalRx], [3, 2, 6, 2, 12]);
  assert.equal(sumPotential(vacantTerritories(territories)).totalRx, 40);
  assert.equal(filledShare({ customers: 0, filled: 0 }), null, "no customer is no share, never 0%");

  assert.deepEqual(teamsOf(territories).map((team) => team.teamName), ["Delta", "Giza", "No district"]);
  assert.deepEqual(chosenTerritories(territories, { line: "CNS", team: "dm2", rep: null }).map((row) => row.seatId), ["r2", "r3"]);
  assert.deepEqual(orderPotential(workingTerritories(territories), "behind", (row) => row.repName ?? "").map((row) => row.seatId), ["r2", "r1", "r4"], "by the share filled, not the count");
}

/** "and filter by day ot period no get daily progress" · "day or multiplr day" (owner, 17 Dec 2026). */
function theDailyProgress() {
  const { territories } = theField();
  const today = "2026-12-18";
  const working = workingTerritories(territories);
  const total = sumPotential(working);
  const on = (day: string) => progressIn(total.days, [day]);

  // 🔴 THE DAYS ADD UP TO THE TOTALS: with every day picked the progress is the dashboard's own figures.
  const every = progressIn(total.days, periodOf(readPeriodChoice({ period: "range", from: "2026-12-01", to: today, days: null }), today)!);
  assert.deepEqual([every.filled, every.withPharmacies, every.totalRx, every.potential], [total.filled, total.withPharmacies, total.totalRx, total.potential]);
  assert.deepEqual([on("2026-12-13").links, on("2026-12-13").withPharmacies, on("2026-12-13").waiting], [4, 2, 1], "a pharmacy waiting for its Sato code is said apart, and two pharmacies are one customer");
  assert.deepEqual([on("2026-12-17").filled, on("2026-12-17").totalRx, on("2026-12-18").filled, on("2026-12-18").totalRx], [2, 5, 0, 7], "a second product is that day's prescriptions, never a second customer");
  const one = territories.find((row) => row.seatId === "r1")!;
  assert.equal(daysWorked(one.days, ["2026-12-13", "2026-12-14", "2026-12-17"]), 2);

  // Several days need not follow one another: the day between them is not counted.
  const two = progressIn(total.days, periodOf({ period: "days", from: null, to: null, days: ["2026-12-13", "2026-12-18"] }, today)!);
  assert.deepEqual([two.links, two.filled, two.totalRx], [4, 0, 7], "🔴 two days picked are those two days and not the ones between");

  assert.deepEqual(dayRows(total.days, null, today).map((row) => row.day), ["2026-12-18", "2026-12-17", "2026-12-16", "2026-12-15", "2026-12-14", "2026-12-13"], "every day since the start, quiet ones too, the latest first");
  assert.deepEqual(orderProgress(working.map((row) => ({ ...row, progress: progressIn(row.days, ["2026-12-17"]) })), "filled", (row) => row.repName ?? "").map((row) => row.seatId), ["r4", "r1", "r2"]);

  // Pressing days: one, then more, then off again.
  let choice: PotentialPeriodChoice = readPeriodChoice({ period: "week", from: null, to: null, days: null });
  assert.equal(periodOf(choice, today)!.length, 7);
  choice = pressDay(choice, "2026-12-15", today);
  assert.deepEqual(periodOf(choice, today), ["2026-12-15"], "a day pressed out of a week is that one day");
  choice = pressDay(choice, "2026-12-18", today);
  choice = pressDay(choice, "2026-12-13", today);
  assert.deepEqual(periodOf(choice, today), ["2026-12-13", "2026-12-15", "2026-12-18"]);
  assert.equal(periodText(periodOf(choice, today)!), "Sun 13 Dec, Tue 15 Dec, Fri 18 Dec 2026");
  assert.deepEqual(readPotentialQuery(Object.fromEntries(new URLSearchParams(potentialQueryString(choice)))).days, choice.days, "the address holds every day pressed");
  choice = pressDay(pressDay(choice, "2026-12-13", today), "2026-12-15", today);
  assert.equal(choice.period, "today", "the one day left is said by its own word, so the link is always today");
  assert.equal(pressDay(choice, today, today).period, "all", "the last day taken off shows where everything stands");
  assert.deepEqual(periodOf(pressDay(readPeriodChoice({ period: "today", from: null, to: null, days: null }), "2026-12-17", today), today), ["2026-12-17", "2026-12-18"]);

  const range = (from: string | null, to: string | null) => periodOf(readPeriodChoice({ period: "range", from, to, days: null }), today);
  assert.deepEqual(range("2026-12-17", "2026-12-15"), ["2026-12-15", "2026-12-16", "2026-12-17"], "typed the wrong way round");
  assert.deepEqual(range("2026-12-17", "2027-03-01"), ["2026-12-17", "2026-12-18"], "a day still to come is left out");
  assert.equal(range("2026-02-31", null), null, "no real day is the plain view, never an error");
  assert.deepEqual(periodOf(readPeriodChoice({ period: "month", from: null, to: null, days: null }), "2026-12-02"), ["2026-12-01", "2026-12-02"]);
  assert.equal(periodText(["2026-12-31", "2027-01-01", "2027-01-02"]), "Thu 31 Dec 2026 to Sat 2 Jan 2027");
}

function theDashboardDetail() {
  const { nameIt, places, reps, rows } = theField();
  const ask = (params: Record<string, string>) => {
    const query = choiceInReach(places, readPotentialQuery({ view: "detailed", ...params }));
    const listed = new Set(placesToList(places, query).map((place) => place.seatId));
    const inside = <T extends { seat_id: string }>(list: T[]) => list.filter((row) => listed.has(row.seat_id));
    const part = { customers: inside(rows.customers), potentials: inside(rows.potentials), links: inside(rows.links) };
    const board = buildPotentialBoard({ audience: "company", seats: reps, ...part, repNameOf: (hrId) => (hrId ? nameIt(hrId) : null) });
    return buildDetailed({ query, period: periodOf(query, "2026-12-18"), places, customers: part.customers, links: part.links, states: customerStates(part), board });
  };
  const every = ask({});
  assert.equal(every.total, 6, "🔴 a customer with nothing yet IS on the detailed list; the vacant territory is not");
  assert.deepEqual(every.stages, { filled: 2, ready: 1, started: 1, untouched: 2 });
  assert.deepEqual(ask({ rep: "r3" }).customers.map((row) => [row.customerName, row.totalRx]), [["Nour", 40]], "a vacant territory opens when it is picked by name");
  assert.deepEqual(every.customers.map((row) => row.stage), ["filled", "filled", "ready", "started", "untouched", "untouched"], "the customers with progress open the list");
  const untouched = ask({ stage: "untouched" });
  assert.deepEqual(untouched.customers.map((row) => row.customerName), ["Hany", "Laila"]);
  assert.equal(untouched.stages.filled, 2, "the stage picked never changes the counts beside it");
  assert.deepEqual(ask({ find: "downst" }).customers.map((row) => row.customerName), ["Ahmed", "Mona"], "a pharmacy finds its customers");
  assert.deepEqual(ask({ find: "rep two" }).customers.map((row) => row.customerName), ["Laila"]);
  assert.deepEqual(ask({ by: "pharmacy" }).pharmacies.map((row) => [row.pharmacyName, row.customers.length]).sort(), [["Corner", 2], ["Downstairs", 2]]);
  assert.equal(ask({ rep: "somebody-else" }).total, 6, "🔴 a choice outside the reader's reach opens his own view, never more");

  const thursday = ask({ period: "days", days: "2026-12-17" });
  assert.ok(Object.keys(every.days).length > 1);
  assert.deepEqual(thursday.days, every.days, "the bars on the days to press are the choice's whole story, whatever day is picked");
  assert.deepEqual(untouched.days, every.days, "a stage narrows the list, never the bars");
  assert.deepEqual(ask({ by: "pharmacy" }).days, every.days);
  assert.notDeepEqual(ask({ rep: "r3" }).days, every.days, "another rep, his own days");
  assert.deepEqual(thursday.customers.map((row) => [row.customerName, row.filledOn]), [["Ahmed", "2026-12-17"], ["Omar", "2026-12-17"]], "🔴 with a day picked only the customers with progress on it are listed");
  assert.deepEqual(thursday.stages, { filled: 2, ready: 0, started: 0, untouched: 0 });
  assert.deepEqual(ask({ period: "days", days: "2026-12-13" }).customers.map((row) => row.customerName), ["Ahmed", "Mona", "Sara"], "a pharmacy still waiting for its code is that day's work too");
  assert.equal(ask({ by: "pharmacy", period: "days", days: "2026-12-13" }).total, 2);
  assert.equal(ask({ by: "pharmacy", period: "days", days: "2026-12-17" }).total, 0);

  assert.deepEqual(pageOf([1, 2, 3, 4, 5], 9, 2), { rows: [5], page: 3, pages: 3, total: 5 }, "a page past the end answers the last one");
  const address = potentialQueryString(readPotentialQuery({ view: "detailed", line: "CNS", team: "dm1", stage: "ready", source: "hand", find: "منى", page: "3" }));
  assert.deepEqual(readPotentialQuery(Object.fromEntries(new URLSearchParams(address))), { view: "detailed", by: "customer", line: "CNS", team: "dm1", rep: null, period: "all", from: null, to: null, days: [], stage: "ready", source: "hand", find: "منى", page: 3 }, "an address opens the list it was copied from");
  assert.equal(potentialQueryString(readPotentialQuery({ view: "x", stage: "x", page: "-2" })), "", "nonsense is the plain summary");
}

/** "must be able to know the pharmacies chosen from the system reccomeend and the pharmacies aadded by hand" (owner, 17 Dec 2026). */
function theSystemsPharmaciesAndTheOnesAddedByHand() {
  const { places, reps, rows, nameIt, states, territories } = theField();
  const one = territories.find((row) => row.seatId === "r1")!;
  const from = pharmaciesFrom(everyDay(one.days));
  assert.deepEqual(from, { system: 3, hand: 2 }, "🔴 the rep's pharmacies are split by how each was added, the one waiting for its Sato code included");
  assert.equal(from.system + from.hand, 4 + 1, "the two parts are the linked and the waiting together");
  assert.deepEqual(pharmaciesFrom(progressIn(one.days, ["2026-12-13"])), from);
  assert.deepEqual(pharmaciesFrom(progressIn(one.days, ["2026-12-17"])), { system: 0, hand: 0 }, "a day with no pharmacy added has none of either");
  assert.equal(orderPotential(workingTerritories(territories), "hand", (row) => row.repName ?? "")[0].seatId, "r1");

  const board = buildPotentialBoard({ audience: "company", seats: reps, ...rows, repNameOf: (hrId) => (hrId ? nameIt(hrId) : null) });
  const ahmed = board.customers.find((row) => row.customerId === "c1")!;
  assert.deepEqual(ahmed.pharmacies.map((pharmacy) => [pharmacy.name, pharmacy.byHand]), [["Downstairs", false], ["Corner", true]], "each pharmacy says how it was added");
  const corner = board.pharmacies.find((row) => row.pharmacyKey === "p2")!;
  assert.deepEqual(corner.customers.map((customer) => [customer.customerName, customer.byHand]), [["Ahmed", true], ["Mona", false]], "added by hand for one customer, then chosen from the list for another");

  const ask = (params: Record<string, string>) => {
    const query = readPotentialQuery({ view: "detailed", ...params });
    return buildDetailed({ query, period: periodOf(query, "2026-12-18"), places, customers: rows.customers, links: rows.links, states, board });
  };
  assert.deepEqual(ask({ source: "hand" }).customers.map((row) => row.customerName), ["Ahmed", "Sara"], "🔴 only the customers given a pharmacy by hand");
  assert.deepEqual(ask({ source: "hand" }).stages, { filled: 1, ready: 0, started: 1, untouched: 0 }, "the stages count the same customers as the list");
  assert.deepEqual(ask({ source: "system" }).customers.map((row) => row.customerName), ["Ahmed", "Mona"]);
  assert.equal(ask({ source: "hand", period: "days", days: "2026-12-17" }).total, 0, "a potential filled that day is not a pharmacy added that day");
  assert.deepEqual(ask({ by: "pharmacy", source: "hand" }).pharmacies.map((row) => row.pharmacyName), ["Corner"], "one still waiting for its Sato code is on no pharmacy row");
  assert.deepEqual(ask({ by: "pharmacy", source: "system" }).pharmacies.map((row) => row.pharmacyName).sort(), ["Corner", "Downstairs"]);
  assert.equal(readPotentialQuery({ view: "detailed", source: "guess" }).source, null);
}

/** The Excel file opens each line with the screen's own summary. */
async function theWorkbookCarriesTheSummary() {
  const { nameIt, reps, rows, territories } = theField();
  const board = buildPotentialBoard({ audience: "company", seats: reps, ...rows, repNameOf: (hrId) => (hrId ? nameIt(hrId) : null) });
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load((await buildPotentialBoardWorkbook({ ...board, territories, chosenText: "Everything", listed: false }, "Somebody", "2026-12-17T08:00:00Z", { period: ["2026-12-17", "2026-12-18"], today: "2026-12-18" })) as unknown as ArrayBuffer);
  assert.deepEqual(workbook.worksheets.map((sheet) => sheet.name).slice(1), ["CNS summary", "CNS daily", "CNS customers", "Pedia summary", "Pedia daily", "Pedia customers", "Pharmacies"]);
  const text = (workbook.getWorksheet("CNS summary")!.getSheetValues() as unknown[][]).flat().filter((value) => value !== undefined && value !== null);
  for (const expected of ["The District", "Seat vacant", "Rep One", "Rep Two", "1 of 2", "1 vacant territory with 1 customer not counted here."]) assert.ok(text.includes(expected), `the summary sheet says "${expected}"`);
  assert.ok(!text.includes(40), "🔴 the vacant territory's prescriptions are in no total");
  const daily = (workbook.getWorksheet("CNS daily")!.getSheetValues() as unknown[][]).flat().filter((value) => value !== undefined && value !== null);
  for (const expected of ["CNS · day by day · Thu 17 Dec, Fri 18 Dec 2026", "Thu 17 Dec 2026", "1 of 2", "2 of 2", "Rep Two"]) assert.ok(daily.includes(expected), `the daily sheet says "${expected}"`);
  const headed = (name: string, header: string, value: (row: ExcelJS.Row, at: number) => void) => {
    const sheet = workbook.getWorksheet(name)!;
    let at = 0;
    sheet.eachRow((row) => {
      if (at > 0) value(row, at);
      else row.eachCell((cell, column) => { if (cell.value === header) at = column; });
    });
    assert.ok(at > 0, `${name} has a "${header}" column`);
  };
  const byHand: unknown[] = [];
  headed("CNS summary", "Pharmacies added by hand", (row, at) => { if (row.values && (row.values as unknown[]).includes("Rep One")) byHand.push(row.getCell(at).value); });
  assert.deepEqual(byHand, [2], "🔴 the rep's row says how many pharmacies were added by hand");
  headed("CNS daily", "Pharmacies from the system", () => undefined);
  const customers = (workbook.getWorksheet("CNS customers")!.getSheetValues() as unknown[][]).flat();
  assert.ok(customers.includes("Downstairs (from the system) · Corner (added by hand)"), "each pharmacy says how it was added");
}

/** "the export excel not follow the filter i choose … when export all 3 lines was exported" (owner, 27 Dec 2026). */
async function theFileFollowsTheScreen() {
  const { nameIt, places, reps, rows } = theField();
  const today = "2026-12-18";
  const take = (params: Record<string, string>) => {
    const query = choiceInReach(places, readPotentialQuery(params));
    return buildPotentialWorkbookView({ audience: "company", query, period: periodOf(query, today), seats: reps, places, rows, repNameOf: (hrId) => (hrId ? nameIt(hrId) : null) });
  };
  const named = (params: Record<string, string>) => take(params).customers.map((row) => row.customerName).sort();
  const seatsOf = (params: Record<string, string>) => take(params).territories.map((row) => row.seatId).sort();

  assert.deepEqual(take({}).lines, ["CNS", "Pedia"], "nothing chosen is every line");
  assert.equal(take({}).chosenText, "Everything");
  assert.deepEqual(take({ line: "Pedia" }).lines, ["Pedia"], "🔴 one line chosen, one line in the file");
  assert.deepEqual(seatsOf({ line: "CNS", team: "dm1" }), ["r1"], "🔴 the district chosen is the only one counted");
  assert.deepEqual(named({ line: "CNS", team: "dm1" }), ["Ahmed", "Mona", "Sara"]);
  assert.deepEqual(seatsOf({ line: "CNS", team: "dm2" }), ["r2", "r3"], "a vacant territory of the district is still counted apart");
  assert.deepEqual(named({ rep: "r3" }), ["Nour"]);
  assert.equal(take({ line: "CNS", team: "dm1" }).chosenText, "CNS · Giza (The District)");
  assert.deepEqual(seatsOf({ rep: "somebody-else" }), seatsOf({}), "a choice out of reach opens the reader's own view, never more");

  // On the detailed view the file holds the very list on the screen, every page of it.
  for (const params of [{ stage: "untouched" }, { stage: "ready" }, { source: "hand" }, { find: "downst" }, { period: "days", days: "2026-12-17" }] as Array<Record<string, string>>) {
    const query = readPotentialQuery({ view: "detailed", ...params });
    const listed = new Set(placesToList(places, query).map((place) => place.seatId));
    const inside = <T extends { seat_id: string }>(list: T[]) => list.filter((row) => listed.has(row.seat_id));
    const part = { customers: inside(rows.customers), potentials: inside(rows.potentials), links: inside(rows.links) };
    const board = buildPotentialBoard({ audience: "company", seats: reps, ...part, repNameOf: (hrId) => (hrId ? nameIt(hrId) : null) });
    const screen = buildDetailed({ query, period: periodOf(query, today), places, customers: part.customers, links: part.links, states: customerStates(part), board });
    assert.deepEqual(named({ view: "detailed", ...params }), screen.customers.map((row) => row.customerName).sort(), `the file and the screen list the same customers for ${JSON.stringify(params)}`);
  }
  assert.deepEqual(named({ view: "detailed", stage: "untouched" }), ["Hany", "Laila"], "🔴 the ones with nothing yet are in the file when they are what was chosen");
  assert.deepEqual(take({ view: "detailed", stage: "untouched" }).pharmacies, [], "the pharmacies follow the customers listed");
  const byPharmacy = take({ view: "detailed", by: "pharmacy", source: "hand" });
  assert.deepEqual([byPharmacy.pharmacies.map((row) => row.pharmacyName), byPharmacy.customers.map((row) => row.customerName).sort()], [["Corner"], ["Ahmed", "Mona"]], "listed by pharmacy, the customers follow the pharmacies");
  assert.deepEqual(named({ stage: "untouched" }), named({}), "the summary view has no list to narrow");

  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load((await buildPotentialBoardWorkbook(take({ line: "Pedia" }), "Somebody", "2026-12-18T08:00:00Z", { period: null, today })) as unknown as ArrayBuffer);
  assert.deepEqual(workbook.worksheets.map((sheet) => sheet.name).slice(1), ["Pedia summary", "Pedia daily", "Pedia customers", "Pharmacies"], "🔴 no sheet of a line that was not chosen");
  assert.ok((workbook.worksheets[0].getSheetValues() as unknown[][]).flat().includes("Pedia"), "the cover says what was chosen");

  const button = stripComments(read("src/components/phoenix-crm/customer-potential-board-view.tsx"));
  assert.match(button, /href=\{`\$\{exportHref\}\$\{potentialQueryString\(\{ \.\.\.asked, page: 1 \}\)\}`\}/, "🔴 the Excel button carries the whole choice, not only the days");
}

function theScreensHoldTheirGates() {
  for (const [file, home] of [
    ["app/(admin)/admin/phoenix-crm/customer-potential/page.tsx", "/admin"],
    ["app/employee-portals/customer-potential/page.tsx", "/employee-portals"],
  ] as const) {
    const page = stripComments(read(file));
    assert.match(page, /canAccess\(access, "phoenix_crm", "read"\)/, `${file} asks for the module first`);
    assert.match(page, /loadPotentialDashboard\(viewer, /, `${file} reads the one dashboard`);
    assert.match(page, new RegExp(`!canReadPotentialBoard\\(viewer\\)\\) redirect\\("${home}"\\)`), `${file} redirects anybody the owner did not name`);
  }
  assert.equal(POTENTIAL_BOARD_PATHS.admin, "/admin/phoenix-crm/customer-potential");
  assert.equal(POTENTIAL_BOARD_PATHS.portal, "/employee-portals/customer-potential");

  const exportRoute = stripComments(read("app/api/phoenix-crm/customer-potential/export/route.ts"));
  assert.match(exportRoute, /assertExportRateLimit/);
  assert.match(exportRoute, /writeAuditLog/);
  assert.match(exportRoute, /loadPotentialWorkbook\(viewer, query\)/, "🔴 the file is the screen's own reach, narrowed by the screen's own choice");

  const loader = stripComments(read("src/lib/phoenix-crm/server/customer-potential.ts"));
  assert.match(loader, /readsPotentialOnCustomerPage\(viewer, seat\)/, "🔴 the customer page's section is the named people's only");
  // A test customer whose own clinic was never captured is offered pharmacies around its real twin's clinic (owner,
  // 21 Dec 2026), on the screen and in the save alike — both read through readClinics.
  assert.match(loader, /if \(clinics\.length > 0 \|\| !isTest\) return clinics;\s*const twin = await realTwinOf\(seat, customerId\);\s*return twin \? readClinicsOf\(seat, false, twin\) : clinics;/, "a test customer falls back to its real twin's clinics");
  assert.match(loader, /\.eq\("reference_contact_crm_id", ref\)[\s\S]{0,80}\.eq\("is_test", false\)/, "the twin is the real customer copied from the same contact");
  assert.equal((loader.match(/readClinicsOf\(/g) ?? []).length, 3, "only readClinics reads a customer's clinics directly");

  const section = stripComments(read("src/components/phoenix-crm/customer-potential.tsx"));
  assert.match(section, /if \(!view\.shown \|\| !view\.applies\) return null;/, "the section is not drawn for anybody else");
  assert.match(section, /CANNOT_CHANGE_LATER/, "the rep confirms before a figure or a pharmacy is kept for good");

  // 🔴 THE OWNER'S REASONING IS NEVER WRITTEN ON A SCREEN, and the screens say customer, never doctor or account.
  for (const file of [
    "src/components/phoenix-crm/customer-potential.tsx",
    "src/components/phoenix-crm/customer-potential-board-view.tsx",
    "src/components/phoenix-crm/potential-summary.tsx",
    "src/components/phoenix-crm/potential-detailed.tsx",
    "src/components/phoenix-crm/potential-parts.tsx",
    "src/components/phoenix-crm/potential-period.tsx",
    "src/components/phoenix-crm/potential-progress.tsx",
    "src/lib/phoenix-crm/potential-progress-rules.ts",
    "src/lib/phoenix-crm/potential-dashboard-rules.ts",
  ]) {
    const text = stripComments(read(file));
    assert.doesNotMatch(text, /\b(?:doctors?|accounts?)\b/i, `${file} says customer`);
    assert.doesNotMatch(text, /(?<!\.)\btarget\b|list[- ]fill|productive/i, `${file} never explains why the figures are asked`);
  }
}

// 🔴 THE PHARMACIES COME FIRST (owner, 13 Dec 2026, from the manager's briefing: "minimum 2, maximum 4", and "make him
// blocked to pass next step"): the rep fills no potential while the customer has fewer than two pharmacies.
// 🔴 ONE CUSTOMER THE OWNER NAMED NEEDS ONE PHARMACY, NOT TWO (owner, 22 Dec 2026, of Dr بهاء محمد الشيخ, B-137's
// CNS October-Zayed doctor, who holds Bloom and has no second coded shop within 1,500 m: "make exception for him for
// this dr to be 1 ph only"). Only that customer; every other customer still needs two.
function oneNamedCustomerNeedsOnePharmacy() {
  const bahaa = "e4f751f9-442e-467d-a581-754669a48efe";
  assert.deepEqual([...ONE_PHARMACY_CUSTOMERS], [bahaa], "one customer, by his word");
  assert.equal(pharmacyLinksMinFor(bahaa), 1);
  assert.equal(pharmacyLinksMinFor("00000000-0000-4000-8000-000000000000"), 2, "every other customer still needs two");
  assert.equal(pharmacyLinksMinFor(null), 2);
  assert.equal(pharmaciesStillNeeded(1, bahaa), 0, "his one pharmacy opens the potential");
  assert.equal(pharmaciesStillNeeded(0, bahaa), 1);
  assert.equal(pharmaciesStillNeeded(1, "00000000-0000-4000-8000-000000000000"), 1);
  assert.equal(potentialStage({ customerId: bahaa, filled: false, linked: 1, pharmacies: 1 }), "ready", "he reads Ready to fill");
  assert.equal(potentialStage({ customerId: "x", filled: false, linked: 1, pharmacies: 1 }), "started");
  const states = customerStates({ customers: [{ id: bahaa, seat_id: "SEAT-CNS-REP-GZ7" }], potentials: [], links: [{ id: "l1", customer_id: bahaa, direct_order: false, sato_code: null, origin: "recommended", linked_at: "2026-12-22T15:03:07Z" }] });
  assert.equal(potentialStage(states.get(bahaa)!), "ready", "the board and the rep's list read him ready too");
}

function atLeastTwoPharmaciesBeforeThePotential() {
  assert.equal(PHARMACY_LINKS_MIN, 2, "at least two pharmacies a customer");
  assert.equal(pharmaciesStillNeeded(0), 2);
  assert.equal(pharmaciesStillNeeded(1), 1);
  assert.equal(pharmaciesStillNeeded(2), 0, "two is enough");
  assert.equal(pharmaciesStillNeeded(4), 0);
  assert.match(pharmaciesStillNeededText(1), /only 1 linked pharmacy\. Link at least 2/);
  assert.match(pharmaciesStillNeededText(0), /no linked pharmacy yet/);
  // A direct-order pharmacy waiting for its Sato code "is not linked", so it does not count toward the two.
  assert.equal(
    linkedPharmacyCount([
      { directOrder: false, satoCode: null },
      { directOrder: true, satoCode: null },
    ]),
    1,
    "a direct-order pharmacy with no Sato code is not counted",
  );
  assert.equal(
    linkedPharmacyCount([
      { directOrder: false, satoCode: null },
      { directOrder: true, satoCode: "DOP-000123" },
    ]),
    2,
    "once its Sato code lands it counts",
  );
  assert.match(PHARMACIES_HINT, /^At least 2 and up to 5 pharmacies/);
  assert.match(POTENTIAL_LOCKED, /at least 2 pharmacies/);

  // The server is the boundary: the rep's save reads the links and refuses below the minimum, BEFORE it writes.
  const server = stripComments(read("src/lib/phoenix-crm/server/customer-potential.ts"));
  const save = server.slice(server.indexOf("export async function saveCustomerPotential"), server.indexOf("export async function linkCustomerPharmacies"));
  assert.ok(save.length > 0, "saveCustomerPotential is found");
  const refusal = save.search(/if \(pharmaciesStillNeeded\(linkedCountOf\(links\), customerId\) > 0\) throw validationError\(POTENTIAL_LOCKED\);/);
  assert.ok(refusal > 0, "the rep's save refuses a customer with fewer than two pharmacies");
  assert.ok(refusal < save.indexOf(".insert("), "the refusal comes before anything is written");
  assert.match(save, /readActiveLinks\(customerId\)/, "the count is the customer's active links");
  assert.match(server, /pharmaciesNeeded: pharmaciesStillNeeded\(linkedCountOf\(links\), customerId\)/, "the section is told how many are still needed");

  // The screen: the rep's boxes stay shut, and the foot of the pharmacies says how many he has.
  const section = stripComments(read("src/components/phoenix-crm/customer-potential.tsx"));
  assert.match(section, /const locked = view\.can\.fill && view\.pharmaciesNeeded > 0;/);
  assert.match(section, /open\.length > 0 && canWrite && !locked && !confirming/, "no box or save button while locked");
  assert.match(section, /<CrmNote tone="warn">\{POTENTIAL_LOCKED\}<\/CrmNote>/);
  assert.match(section, /view\.pharmaciesNeeded > 0 \? <CrmNote tone="warn">\{pharmaciesStillNeededText\(view\.pharmacies\.filter\(\(pharmacy\) => !pharmacy\.waitingForSatoCode\)\.length\)\}/);
}

// 🔴 ONLY VALIDATED PHARMACIES ARE RECOMMENDED (owner, 15 Dec 2026: "do not show all pharmacies, show only validated
// recommendations"). Validated is his own definition: verified or validated at its source, or a location with a code.
function onlyValidatedPharmaciesAreRecommended() {
  const clinics = [{ lat: 30.0444, lon: 31.2357 }];
  const sighting = (extra: Partial<PharmacySighting>): PharmacySighting => ({
    kind: "crm_pharmacy",
    id: "a",
    name: "صيدلية النور",
    lat: 30.045,
    lon: 31.2357,
    directOrderPharmacyId: null,
    satoCode: null,
    validated: false,
    nursery: false,
    ...extra,
  });
  assert.deepEqual(recommendPharmacies([sighting({})], clinics), [], "🔴 a pharmacy that is not validated is never offered");
  const offered = recommendPharmacies(
    [
      sighting({}),
      sighting({ id: "b", name: "صيدلية الشفاء", lat: 30.047, validated: true }),
      sighting({ kind: "marketing_pharmacy", id: "c", name: "صيدلية الحياة", lat: 30.049 }),
      sighting({ kind: "direct_order", id: "d", name: "صيدلية السلام", lat: 30.046, directOrderPharmacyId: "d", satoCode: "DOP-000001", validated: true }),
    ],
    clinics,
  );
  assert.deepEqual(offered.map((shop) => shop.key), ["direct_order:d", "crm_pharmacy:b"], "the validated ones alone, nearest first");

  // 🔴 PHARMACIES ONLY (owner, 15 Dec 2026): a validated nursery is never recommended, whichever source saw it.
  for (const kind of ["direct_order", "marketing_pharmacy", "linked"] as const) {
    assert.deepEqual(recommendPharmacies([sighting({ kind, validated: true, nursery: true })], clinics), [], `🔴 a nursery is never recommended (${kind})`);
  }
  assert.deepEqual(recommendPharmacies([sighting({ name: "حضانه دكتور كريم", validated: true })], clinics), [], "🔴 a nursery filed as a pharmacy is read by its name");
  assert.equal(recommendPharmacies([sighting({ name: "صيدلية الحضانة", validated: true })], clinics).length, 1, "a pharmacy named after a nursery is still a pharmacy");

  // The SHOP is judged: one validated sighting is enough, it is the one shown, and a shared pharmacy keeps its key.
  const twice = [sighting({ kind: "marketing_pharmacy", id: "m" }), sighting({ id: "v", lat: 30.0451, validated: true })];
  assert.deepEqual(recommendPharmacies(twice, clinics).map((shop) => shop.key), ["crm_pharmacy:v"], "one shop, shown by its validated sighting");
  const shared = recommendPharmacies([...twice, sighting({ kind: "linked", id: "l", linkKey: "crm_pharmacy:old" })], clinics);
  assert.equal(shared.length, 1);
  assert.equal(shared[0].linkKey, "crm_pharmacy:old", "🔴 a pharmacy shared with another customer keeps the key it is held under there");

  // Each source says whether it is validated, and the save reads the same list as the screen.
  const server = stripComments(read("src/lib/phoenix-crm/server/customer-potential.ts"));
  assert.match(server, /validated: codesOnFile\.has\(String\(row\.id\)\)/, "a Phoenix CRM pharmacy needs a distributor code beside its location");
  assert.match(server, /validated: row\.validated \|\| linkedPharmacy\?\.verified === true/, "a marketing pharmacy is validated there or at the direct-order desk");
  assert.equal((server.match(/nursery: /g) ?? []).length, 5, "every source says whether it is a nursery");
  assert.match(server, /nursery: row\.nursery \|\| linkedPharmacy\?\.nursery === true/, "a nursery on either side is a nursery");
  assert.match(server, /validated: pharmacy\.verified/, "a direct-order pharmacy is verified by its desk");
  assert.match(server, /new Map\(recommendPharmacies\(sightings, clinics/, "the save finds a pick in the same validated list");
}

/**
 * 🔴 ONE SHOP SPELLED TWO WAYS IS ONE SHOP (owner, 21 Dec 2026, "Fix the double pharmacy"). B-161's
 * "السلام خيري" and "السلام الخيري" were two Phoenix CRM records 2 m apart; the one was linked to three of his doctors
 * and the other was still offered to the same three, so a doctor could hold one shop twice.
 */
function oneShopSpelledTwoWaysIsOneShop() {
  // The article and the joined "عبد" are spellings, never another pharmacy.
  assert.equal(pharmacyNamesAgree("السلام خيري", "السلام الخيري"), true, "🔴 the article is a spelling");
  assert.equal(pharmacyNamesAgree("صيدلية الامل", "امل"), true);
  assert.equal(pharmacyNamesAgree("اسامة عبدالغنى", "اسامة عبد الغنى"), true, "🔴 عبدالغني and عبد الغني are one word");
  assert.equal(pharmacyNamesAgree("اسامة عبد غني", "اسامه عبد الغني"), true);
  assert.equal(pharmacyNamesAgree("الصيدلية الكبرى", "الكبري"), true, "the pharmacy word is dropped with its article");
  // Different pharmacies stay different.
  assert.equal(pharmacyNamesAgree("السلام خيري", "السلام"), true, "one name's words all inside the other's, as before");
  assert.equal(pharmacyNamesAgree("الشفاء", "الحياة"), false);
  assert.equal(pharmacyNamesAgree("عبد الله زين", "عبد الرحمن زين"), false, "🔴 two عبد names are two names");
  assert.equal(pharmacyNamesAgree("ماري ابو الفضول", "مينا فارم"), false);

  const clinics = [{ lat: 30.1505, lon: 31.3225 }];
  const shop = (extra: Partial<PharmacySighting>): PharmacySighting => ({
    kind: "crm_pharmacy",
    id: "a",
    name: "السلام خيري",
    lat: 30.1520351,
    lon: 31.3232365,
    directOrderPharmacyId: null,
    satoCode: null,
    validated: true,
    nursery: false,
    ...extra,
  });
  const sightings = [
    shop({ kind: "linked", id: "l", linkKey: "crm_pharmacy:a" }),
    shop({}),
    shop({ id: "b", name: "السلام الخيري", lat: 30.1520531, lon: 31.3232465 }),
    shop({ id: "c", name: "ماري ابو الفضول حلمي", lat: 30.151, lon: 31.3226 }),
  ];
  const offered = recommendPharmacies(sightings, clinics);
  assert.deepEqual(offered.map((one) => one.name), ["ماري ابو الفضول حلمي", "السلام خيري"], "🔴 the two spellings are offered once");
  assert.equal(offered.find((one) => one.name === "السلام خيري")!.linkKey, "crm_pharmacy:a", "it keeps the key other doctors hold it under");
  assert.deepEqual(
    recommendPharmacies(sightings, clinics, new Set(["crm_pharmacy:a"])).map((one) => one.name),
    ["ماري ابو الفضول حلمي"],
    "🔴 a doctor who holds the shop is never offered its other spelling",
  );
}

/**
 * 🔴 ONE SHOP IS LINKED ONCE (owner, 21 Dec 2026, "Fix the double pharmacy"): a pharmacy added by hand that stands
 * within 80 m of one the doctor already holds, under an agreeing name, is that pharmacy, whatever its code.
 */
function aShopAddedByHandIsNotLinkedTwice() {
  const held = (extra: Partial<PharmacySighting>): PharmacySighting => ({
    kind: "linked",
    id: "l1",
    name: "الشفاء",
    lat: 26.159667,
    lon: 32.722683,
    directOrderPharmacyId: null,
    satoCode: null,
    validated: true,
    nursery: false,
    linkKey: "manual:ibn_sina:374185",
    ...extra,
  });
  const theSecondCode = { lat: 26.159605, lon: 32.72252, name: "صيدلية الشفاء" };
  const sightings = [held({})];
  assert.equal(heldTwinOf(theSecondCode, sightings, new Set(["manual:ibn_sina:374185"]))?.id, "l1", "🔴 the same shop under its other code is the one he holds");
  assert.equal(heldTwinOf(theSecondCode, sightings, new Set(["manual:ibn_sina:999"])), null, "a shop another doctor holds is not this doctor's");
  assert.equal(heldTwinOf({ ...theSecondCode, name: "النور" }, sightings, new Set(["manual:ibn_sina:374185"])), null, "another name is another shop");
  assert.equal(heldTwinOf({ ...theSecondCode, lat: 26.1608 }, sightings, new Set(["manual:ibn_sina:374185"])), null, "past 80 m it is another shop");
  // A shop he chose from the list, then added by hand as a direct order.
  const listed = [held({ kind: "crm_pharmacy", id: "p1", name: "رافت", lat: 30.729455, lon: 31.795802, linkKey: undefined })];
  assert.equal(heldTwinOf({ lat: 30.729456, lon: 31.79579, name: "رافت" }, listed, new Set(["crm_pharmacy:p1"]))?.id, "p1", "🔴 chosen, then added by hand, is one shop");
  // Two direct-order records of one shop, 3 m apart: the doctor who holds one is never offered the other.
  const clinics = [{ lat: 31.19535, lon: 29.9129 }];
  const desk = [
    held({ kind: "direct_order", id: "d1", name: "زمزم", lat: 31.195307, lon: 29.912865, directOrderPharmacyId: "d1", satoCode: "DOP-000131", linkKey: undefined }),
    held({ kind: "direct_order", id: "d2", name: "صيدلية زمزم مستشفى زمزم", lat: 31.195331, lon: 29.912849, directOrderPharmacyId: "d2", satoCode: "PHX-MP-26BBFEBF0F", linkKey: undefined }),
  ];
  assert.equal(recommendPharmacies(desk, clinics).length, 1, "the two records are offered as one shop");
  assert.deepEqual(recommendPharmacies(desk, clinics, new Set(["direct_order:d1"])), [], "🔴 holding one record, he is never offered the other");
}

/**
 * 🔴 THE REP'S OWN LIST SAYS WHICH DOCTORS STILL NEED A POTENTIAL (owner, 17 Dec 2026, "Potential not filled"), from
 * the dashboard's own stage, so his count is his manager's count; and it says nothing about being checked.
 */
function theRepsListSaysWhoIsLeft() {
  // The same rows, read the dashboard's way, give the List its stages.
  const { rows, states } = theField();
  const listed = rows.customers.filter((row) => row.seat_id === "r1").map((row) => String(row.id));
  const stages = listed.map((id) => potentialStage(states.get(id)!));
  const counts = listPotentialCounts(stages);
  const { territories } = theField();
  const one = territories.find((row) => row.seatId === "r1")!;
  assert.equal(counts.customers, one.customers, "the List counts the doctors the dashboard counts");
  assert.equal(counts.filled, one.filled, "🔴 and the same filled count as his manager's dashboard");
  assert.equal(counts.ready, one.ready);
  assert.equal(counts.needsPharmacies, one.started + one.untouched, "needs pharmacies = started + untouched");

  // The filter.
  assert.equal(matchesListPotential("filled", ""), true);
  assert.equal(matchesListPotential(null, ""), true, "an AM doctor or a pharmacy stays on the whole list");
  for (const filter of ["to_fill", "ready", "needs_pharmacies", "filled"] as const) {
    assert.equal(matchesListPotential(null, filter), false, `🔴 ${filter}: no stage, no potential — an AM doctor never reads as "not filled"`);
  }
  assert.equal(matchesListPotential("ready", "to_fill"), true);
  assert.equal(matchesListPotential("started", "to_fill"), true);
  assert.equal(matchesListPotential("untouched", "to_fill"), true);
  assert.equal(matchesListPotential("filled", "to_fill"), false, "🔴 a saved figure, zero included, is filled");
  assert.equal(matchesListPotential("untouched", "needs_pharmacies"), true);
  assert.equal(matchesListPotential("started", "needs_pharmacies"), true);
  assert.equal(matchesListPotential("ready", "needs_pharmacies"), false);
  assert.equal(readListPotentialFilter("to_fill"), "to_fill");
  assert.equal(readListPotentialFilter("anything"), "", "an unknown value is the whole list");
  assert.deepEqual(
    LIST_POTENTIAL_FILTERS.map((option) => option.label),
    ["All customers", "Potential not filled", "Ready to fill", `Needs ${PHARMACY_LINKS_MIN} pharmacies first`, "Potential filled"],
  );

  // The line: his own progress, never a share, a rank or a comparison (Golden Rule 1).
  assert.equal(listPotentialLine(listPotentialCounts([null, null])), null, "no PM doctor, no line and no filter");
  assert.equal(listPotentialLine({ customers: 101, filled: 99, ready: 1, needsPharmacies: 1 }), "Potential still to fill: 2 of 101 PM customers. 1 of them is ready to fill now.");
  assert.equal(listPotentialLine({ customers: 12, filled: 0, ready: 0, needsPharmacies: 12 }), "Potential still to fill: 12 of 12 PM customers.");
  assert.equal(listPotentialLine({ customers: 1, filled: 1, ready: 0, needsPharmacies: 0 }), "Potential filled for all 1 PM customer.");
  for (const line of [listPotentialLine({ customers: 40, filled: 10, ready: 5, needsPharmacies: 25 })!]) {
    assert.doesNotMatch(line, /%|rank|behind|manager|team|check/i, "🔴 Golden Rule 1: nothing about being checked");
  }

  // The List reads it for the validated PM doctors only, and a failed read takes the filter away, not the List.
  const list = readFileSync("src/lib/phoenix-crm/server/list.ts", "utf8");
  assert.match(list, /row\.list_type === "PM" && row\.status === "active"/, "only a validated PM doctor is asked for");
  assert.match(list, /potentialStage: potentialStages\.get\(customerId\) \?\? null/);
  assert.match(list, /phoenix_crm_list_potential_failed[\s\S]{0,120}return new Map<string, PotentialStage>\(\)/, "a failed read leaves the List whole");
  const read = readFileSync("src/lib/phoenix-crm/server/customer-potential.ts", "utf8");
  assert.match(read, /export async function loadListPotentialStages[\s\S]{0,1200}fetchAllRowsKeyset[\s\S]{0,400}fetchAllRowsKeyset[\s\S]{0,400}customerStates\(/, "🔴 paged, and the dashboard's own calculation");
  const board = readFileSync("src/components/phoenix-crm/customer-list-board.tsx", "utf8");
  assert.match(board, /variant === "active" \? listPotentialCounts/, "the filter is on his own List only");
  assert.match(board, /!offersPotential \|\| matchesListPotential\(customer\.potentialStage, potential\)/);
}

export async function runPhoenixCrmCustomerPotentialTests(): Promise<void> {
  theRules();
  aDirectOrderPharmacyIsLinkedOnlyWithItsSatoCode();
  everyDeskCodeCanBeLinked();
  whoReadsTheBoard();
  theBoard();
  theDashboardSummary();
  theDailyProgress();
  theDashboardDetail();
  theSummaryIsOneReadOfTheSameFigures();
  theSystemsPharmaciesAndTheOnesAddedByHand();
  await theWorkbookCarriesTheSummary();
  await theFileFollowsTheScreen();
  theScreensHoldTheirGates();
  atLeastTwoPharmaciesBeforeThePotential();
  oneNamedCustomerNeedsOnePharmacy();
  onlyValidatedPharmaciesAreRecommended();
  oneShopSpelledTwoWaysIsOneShop();
  aShopAddedByHandIsNotLinkedTwice();
  theRepsListSaysWhoIsLeft();
  console.log("phoenix-crm-customer-potential: PASS");
}
