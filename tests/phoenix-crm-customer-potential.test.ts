import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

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
  linkedPharmacyCount,
  pharmaciesStillNeeded,
  pharmaciesStillNeededText,
  PHARMACIES_HINT,
  POTENTIAL_LOCKED,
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

  assert.equal(PHARMACY_LINKS_MAX, 4, "up to four pharmacies a customer");
  assert.equal(PHARMACY_LINK_RADIUS_METERS, 1500, "within 1,500 m of the customer");
  assert.equal(slotsLeft(0), 4);
  assert.equal(slotsLeft(3), 1);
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
      ...["c1", "c2", "c3", "c4"].map((id) => ({ pharmacyKey: "p1", pharmacyName: "Downstairs", satoCode: null, customerId: id, customerName: id, repName: null })),
      { pharmacyKey: "p1", pharmacyName: "Downstairs", satoCode: "DOP-000009", customerId: "c1", customerName: "c1", repName: null },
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
  assert.equal(potentialBoardAudience(viewer({ role: "CEO", managerSeats: [seat("ceo", "NSM")] })), null, "the CEO was not named");
  assert.equal(potentialBoardAudience(viewer({ role: "Medical Rep" })), null, "a rep reads his own customers on their pages, never the board");
  assert.equal(potentialBoardAudience(viewer({ isTestPersona: true, isSuperAdmin: true })), null, "a test persona never reads real entries");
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

function theScreensHoldTheirGates() {
  for (const [file, home] of [
    ["app/(admin)/admin/phoenix-crm/customer-potential/page.tsx", "/admin"],
    ["app/employee-portals/customer-potential/page.tsx", "/employee-portals"],
  ] as const) {
    const page = stripComments(read(file));
    assert.match(page, /canAccess\(access, "phoenix_crm", "read"\)/, `${file} asks for the module first`);
    assert.match(page, new RegExp(`!canReadPotentialBoard\\(viewer\\)\\) redirect\\("${home}"\\)`), `${file} redirects anybody the owner did not name`);
  }
  assert.equal(POTENTIAL_BOARD_PATHS.admin, "/admin/phoenix-crm/customer-potential");
  assert.equal(POTENTIAL_BOARD_PATHS.portal, "/employee-portals/customer-potential");

  const exportRoute = stripComments(read("app/api/phoenix-crm/customer-potential/export/route.ts"));
  assert.match(exportRoute, /assertExportRateLimit/);
  assert.match(exportRoute, /writeAuditLog/);
  assert.match(exportRoute, /loadPotentialBoard\(viewer\)/, "the file is the screen's own loader, so it never holds more");

  const loader = stripComments(read("src/lib/phoenix-crm/server/customer-potential.ts"));
  assert.match(loader, /readsPotentialOnCustomerPage\(viewer, seat\)/, "🔴 the customer page's section is the named people's only");

  const section = stripComments(read("src/components/phoenix-crm/customer-potential.tsx"));
  assert.match(section, /if \(!view\.shown \|\| !view\.applies\) return null;/, "the section is not drawn for anybody else");
  assert.match(section, /CANNOT_CHANGE_LATER/, "the rep confirms before a figure or a pharmacy is kept for good");

  // 🔴 THE OWNER'S REASONING IS NEVER WRITTEN ON A SCREEN, and the screens say customer, never doctor or account.
  for (const file of [
    "src/components/phoenix-crm/customer-potential.tsx",
    "src/components/phoenix-crm/customer-potential-board-view.tsx",
  ]) {
    const text = stripComments(read(file));
    assert.doesNotMatch(text, /\b(?:doctors?|accounts?)\b/i, `${file} says customer`);
    assert.doesNotMatch(text, /(?<!\.)\btarget\b|list[- ]fill|productive/i, `${file} never explains why the figures are asked`);
  }
}

// 🔴 THE PHARMACIES COME FIRST (owner, 13 Dec 2026, from the manager's briefing: "minimum 2, maximum 4", and "make him
// blocked to pass next step"): the rep fills no potential while the customer has fewer than two pharmacies.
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
  assert.match(PHARMACIES_HINT, /^At least 2 and up to 4 pharmacies/);
  assert.match(POTENTIAL_LOCKED, /at least 2 pharmacies/);

  // The server is the boundary: the rep's save reads the links and refuses below the minimum, BEFORE it writes.
  const server = stripComments(read("src/lib/phoenix-crm/server/customer-potential.ts"));
  const save = server.slice(server.indexOf("export async function saveCustomerPotential"), server.indexOf("export async function linkCustomerPharmacies"));
  assert.ok(save.length > 0, "saveCustomerPotential is found");
  const refusal = save.search(/if \(pharmaciesStillNeeded\(linkedCountOf\(links\)\) > 0\) throw validationError\(POTENTIAL_LOCKED\);/);
  assert.ok(refusal > 0, "the rep's save refuses a customer with fewer than two pharmacies");
  assert.ok(refusal < save.indexOf(".insert("), "the refusal comes before anything is written");
  assert.match(save, /readActiveLinks\(customerId\)/, "the count is the customer's active links");
  assert.match(server, /pharmaciesNeeded: pharmaciesStillNeeded\(linkedCountOf\(links\)\)/, "the section is told how many are still needed");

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
  assert.equal((server.match(/nursery: /g) ?? []).length, 4, "every source says whether it is a nursery");
  assert.match(server, /nursery: row\.nursery \|\| linkedPharmacy\?\.nursery === true/, "a nursery on either side is a nursery");
  assert.match(server, /validated: pharmacy\.verified/, "a direct-order pharmacy is verified by its desk");
  assert.match(server, /new Map\(recommendPharmacies\(sightings, clinics/, "the save finds a pick in the same validated list");
}

export async function runPhoenixCrmCustomerPotentialTests(): Promise<void> {
  theRules();
  aDirectOrderPharmacyIsLinkedOnlyWithItsSatoCode();
  everyDeskCodeCanBeLinked();
  whoReadsTheBoard();
  theBoard();
  theScreensHoldTheirGates();
  atLeastTwoPharmaciesBeforeThePotential();
  onlyValidatedPharmaciesAreRecommended();
  console.log("phoenix-crm-customer-potential: PASS");
}
