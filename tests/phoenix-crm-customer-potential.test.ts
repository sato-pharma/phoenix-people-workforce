import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import type { PhoenixCrmViewer } from "../src/lib/phoenix-crm/server/access.ts";
import type { OrgSeat } from "../src/lib/phoenix-crm/scope.ts";
import {
  CANNOT_CHANGE_LATER,
  firstAlreadySaved,
  nearestClinicMeters,
  normalizeSatoCode,
  parsePotentialEntries,
  PHARMACY_LINK_RADIUS_METERS,
  PHARMACY_LINKS_MAX,
  pharmacyTooFarText,
  potentialByPharmacy,
  potentialText,
  slotsLeft,
  type PotentialEntry,
} from "../src/lib/phoenix-crm/customer-potential-rules.ts";
import { buildPotentialBoard, POTENTIAL_BOARD_PATHS, potentialBoardAudience } from "../src/lib/phoenix-crm/server/customer-potential-board.ts";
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
      { customer_id: "c1", seat_id: "r1", pharmacy_key: "p1", pharmacy_name: "Downstairs", direct_order: true, sato_code: null, linked_at: "2026-12-13T10:00:00Z" },
      { customer_id: "c2", seat_id: "r1", pharmacy_key: "p1", pharmacy_name: "Downstairs", direct_order: true, sato_code: null, linked_at: "2026-12-13T11:00:00Z" },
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
  assert.equal(ahmed.pharmacies[0].waitingForSatoCode, true, "a direct-order pharmacy with no code waits for its Sato code");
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

export async function runPhoenixCrmCustomerPotentialTests(): Promise<void> {
  theRules();
  whoReadsTheBoard();
  theBoard();
  theScreensHoldTheirGates();
  console.log("phoenix-crm-customer-potential: PASS");
}
