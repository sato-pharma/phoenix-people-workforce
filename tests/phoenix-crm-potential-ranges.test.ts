import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import ExcelJS from "exceljs";

import { phoenixRoles } from "../src/lib/auth/permissions.ts";
import { fakeVisitPercent } from "../src/lib/phoenix-crm/fake-visit-share.ts";
import {
  agoText,
  byRange,
  countedVisits,
  countNotVisited,
  customersNotVisited,
  countRanges,
  filledOf,
  isNotVisited,
  leftOutCounts,
  leftOutMark,
  leftOutText,
  listedCustomers,
  managersVisits,
  managerVisitFacts,
  orderCustomers,
  POTENTIAL_RANGES,
  RANGES_NOTE,
  rangeCustomersFileHref,
  rangeCustomersHref,
  rangeOf,
  rangeProducts,
  rangeStep,
  rangeSummaryFileHref,
  rangeSummaryHref,
  rangeTable,
  rangeVisitsHref,
  rangeView,
  rangeViewText,
  readRangeListChoice,
  readRangeQuery,
  readRangeSummaryChoice,
  readRangeVisitsQuery,
  visitedSince,
  visitsListed,
  visitsMarked,
  type PotentialRangesPage,
  type RangeAsked,
  type RangeCustomer,
  type RangeCustomersPage,
  type RangeVisit,
} from "../src/lib/phoenix-crm/potential-ranges-rules.ts";
import { canReadPotentialRanges, leftOutSight, potentialRangesAudience } from "../src/lib/phoenix-crm/server/potential-ranges.ts";
import { buildRangeCustomersWorkbook, buildRangeSummaryWorkbook } from "../src/lib/phoenix-crm/server/potential-ranges-workbook.ts";
import { getOrLoadShared } from "../src/lib/cache/shared-read.ts";
import { forgetPotentialSalesBasis, POTENTIAL_RANGE_CUSTOMERS_SHARED, POTENTIAL_SALES_BASIS_TTL_MS } from "../src/lib/phoenix-crm/server/potential-sales-basis-cache.ts";
import { stripComments } from "./support/comment-strip.ts";

/**
 * The Potential summary (the CEO, 27 Dec 2026, through the owner): one product at a time, the medical reps down the side,
 * how many customers each put at 0, 1 to 3, 4 to 8, 9 to 15 and above 15 prescriptions a month, the customers behind a
 * figure, and one customer's visits, with the ones left out for a fake location in red.
 */

const place = (seatId: string, repName: string | null, teamId = "T1", lineName = "Anti Infective") => ({ seatId, areaName: `Area ${seatId}`, lineName, teamId, teamName: `District ${teamId}`, teamManager: null, repName });

function everyPotentialIsInOneRange() {
  const at = (rx: number) => rangeOf(rx);
  assert.deepEqual([0, 1, 3, 4, 8, 9, 15, 16, 9999].map(at), ["0", "1-3", "1-3", "4-8", "4-8", "9-15", "9-15", "above-15", "above-15"], "his edges: 3, 8 and 15 close a range, and no number is in two");
  assert.deepEqual(POTENTIAL_RANGES.map((range) => range.label), ["0", "1 to 3", "4 to 8", "9 to 15", "Above 15"], "in his order");
}

function theTableAddsUp() {
  const rows = countRanges(
    [place("A", "Rep B"), place("B", "Rep A"), place("C", null), place("D", "Rep D", "T2"), place("P", "Rep P", "T3", "Pedia")],
    [
      { seatId: "A", potential: { Royafloxacin: 0, Saginko: 20 } },
      { seatId: "A", potential: { Royafloxacin: 4 } },
      { seatId: "A", potential: {} },
      { seatId: "B", potential: { Royafloxacin: 16 } },
      { seatId: "C", potential: { Royafloxacin: 9 } },
      { seatId: "D", potential: { Royafloxacin: 2 } },
      { seatId: "P", potential: { Ivyronc: 5 } },
      { seatId: "elsewhere", potential: { Royafloxacin: 5 } },
    ],
  );
  const products = rangeProducts(rows, { "Anti Infective": ["Royafloxacin", "Saginko"], Pedia: ["Guamusin", "Ivyronc"] });
  assert.deepEqual(products.map((product) => product.family), ["Royafloxacin", "Saginko", "Guamusin", "Ivyronc"], "every product of every line, filled or not");

  const table = rangeTable({ products, rows }, products[0]);
  assert.deepEqual(table.counts, { "0": 1, "1-3": 1, "4-8": 1, "9-15": 0, "above-15": 1 }, "a saved zero is an answer; a customer with nothing saved is in no range");
  assert.equal(table.filled, table.teams.reduce((sum, team) => sum + filledOf(team.counts), 0), "the districts add up to the total");
  assert.equal(table.reps, 3, "another line's rep is in no row of this product");
  assert.deepEqual(table.vacant, { areas: 1, filled: 1 }, "an area with nobody on it is counted apart and in no total");
  assert.deepEqual(table.teams[0].reps.map((rep) => rep.repName), ["Rep A", "Rep B"]);
  assert.deepEqual(table.teams[0].reps[1], { seatId: "A", repName: "Rep B", areaName: "Area A", customers: 3, filled: 2, counts: { "0": 1, "1-3": 0, "4-8": 1, "9-15": 0, "above-15": 0 }, notVisited: null }, "and who was not visited is not known yet, never a zero");
  assert.deepEqual(byRange(table.teams.flatMap((team) => team.reps), "above-15", (rep) => rep.repName).map((rep) => rep.repName), ["Rep A", "Rep B", "Rep D"], "a heading puts the most customers in its range first");

  // From the largest to the smallest (owner, 27 Dec 2026): the lines, a product's regions, a region's reps.
  const page = { products, rows };
  const lines = rangeStep(page, { product: null, team: null });
  assert.ok(lines.step === "lines");
  assert.deepEqual(lines.lines.map((line) => [line.lineName, line.reps, line.products.map((entry) => [entry.product.family, entry.filled])]), [["Anti Infective", 3, [["Royafloxacin", 4], ["Saginko", 1]]], ["Pedia", 1, [["Guamusin", 0], ["Ivyronc", 1]]]], "each product under its own line, and nothing added across products");
  assert.equal(rangeStep(page, { product: "Nothing", team: null }).step, "lines", "an address that names no product opens the lines");
  const regions = rangeStep(page, { product: "Royafloxacin", team: null });
  assert.ok(regions.step === "regions" && regions.table.teams.length === 2);
  assert.equal(rangeStep(page, { product: "Royafloxacin", team: "nowhere" }).step, "regions", "a region that is not there opens the list of them");
  const reps = rangeStep(page, { product: "Royafloxacin", team: "T1" });
  assert.ok(reps.step === "reps" && reps.team?.teamId === "T1");
  assert.deepEqual(reps.team.vacant, { areas: 1, filled: 1 }, "a region says its own vacant areas");
  const every = rangeStep(page, { product: "Royafloxacin", team: "all" });
  assert.ok(every.step === "reps" && every.team === null, "or every rep of the line");
  const one = rangeStep(page, { product: "Ivyronc", team: null });
  assert.ok(one.step === "reps" && one.team?.teamId === "T3", "a reader with one region goes straight to its reps");
  assert.deepEqual(lines.lines.map((line) => line.products.map((entry) => entry.regions)), [[2, 2], [1, 1]], "a product says how many regions it opens, so the page names the right next step");
}

/** The light portal glazes every measured orange bar in one shade, which drew 4 to 8 and 9 to 15 in one colour (27 Dec 2026). */
function aRangeKeepsItsOwnColour() {
  const parts = stripComments(readFileSync("src/components/phoenix-crm/potential-ranges-parts.tsx", "utf8"));
  assert.match(parts, /data-range=\{range\} style=\{\{ backgroundImage: "none", \.\.\.style \}\}/, "a range's bar is flat, whatever the portal glazes");
}

function theAddressesReadBack() {
  const href = rangeCustomersHref("/x", { product: "Lacto Advanced", range: "above-15", rep: "SEAT 1" });
  assert.deepEqual(readRangeQuery(Object.fromEntries(new URL(href, "https://x").searchParams)), { product: "Lacto Advanced", range: "above-15", line: null, team: null, rep: "SEAT 1" });
  assert.deepEqual([rangeSummaryHref("/x"), rangeSummaryHref("/x", { product: "Lacto Advanced", team: "T1" }), rangeSummaryHref("/x", { line: "CNS", team: "T1" }), rangeSummaryHref("/x", { team: "all" })], ["/x", "/x?product=Lacto+Advanced&team=T1", "/x?line=CNS&team=T1", "/x"], "a region without its product filters the lines; every region is a step of a product alone");
  assert.equal(readRangeQuery({ range: "3-8" }).range, null, "a range that is not one of the five opens nothing");
  assert.deepEqual(readRangeVisitsQuery(Object.fromEntries(new URL(rangeVisitsHref("/x", "c1", "all"), "https://x").searchParams)), { customer: "c1", since: "all" });
  assert.equal(readRangeVisitsQuery({ customer: "c1" }).since, "joined", "the count he presses is the one since the rep joined");
}

const customer = (over: Partial<RangeCustomer>): RangeCustomer => ({ customerId: "c", name: "A", speciality: null, grade: null, brick: null, rx: 5, products: [{ family: "Saginko", rx: 5 }], visits: 0, visitsSinceJoined: 0, managerVisits: 0, managerVisitsSinceJoined: 0, lastVisit: null, lastVisitByManager: false, fakeVisits: 0, fakeVisitsSinceJoined: 0, notCounted: 0, notCountedSinceJoined: 0, repName: "Rep", areaName: "Area", lineName: "CNS", joinedOn: "2026-06-01", ...over });
const visit = (day: string, leftOut: RangeVisit["leftOut"] = null): RangeVisit => ({ visitId: day, day, at: null, kind: "single", by: "Rep", withPeople: [], products: [], objection: null, comment: null, detail: null, nextStep: null, nextStepOn: null, samples: [], offPlan: null, enteredByAdmin: false, leftOut });

function theCustomersAndTheirVisits() {
  const list = [customer({ customerId: "1", name: "B", lastVisit: "2026-12-01", visits: 2 }), customer({ customerId: "2", name: "A", rx: 9, visits: 7 }), customer({ customerId: "3", name: "C", lastVisit: "2026-12-20" })];
  assert.deepEqual(orderCustomers(list, "potential", false).map((row) => row.customerId), ["2", "1", "3"]);
  assert.deepEqual(orderCustomers(list, "last", false).map((row) => row.customerId), ["3", "1", "2"], "never visited stands last");
  assert.deepEqual(orderCustomers(list, "last", true).map((row) => row.customerId), ["2", "1", "3"], "and first when turned round");
  assert.deepEqual(["2026-12-27", "2026-12-26", "2026-12-01"].map((day) => agoText(day, "2026-12-27")), ["Today", "Yesterday", "26 days ago"]);

  const page = { customer: customer({ joinedOn: "2026-06-01" }), visits: [visit("2026-12-01"), visit("2026-08-01", { mark: "fake", percent: 97 }), visit("2026-06-01"), visit("2026-05-31")] };
  assert.deepEqual(visitsListed(page, "joined").map((row) => row.day), ["2026-12-01", "2026-08-01", "2026-06-01"], "his first day counts, the day before does not");
  assert.equal(countedVisits(visitsListed(page, "joined")), 2, "a fake visit is listed and counted nowhere");
  assert.equal(visitsListed(page, "all").length, 4);
  const withManager = [visit("2026-12-01"), { ...visit("2026-12-10"), kind: "manager" as const }];
  assert.deepEqual([countedVisits(withManager), managersVisits(withManager)], [1, 1], "a visit a manager made himself is shown, and never in the rep's count");
  assert.deepEqual(managerVisitFacts(["2026-07-02", "2026-05-31", "2026-06-01"], "2026-06-01"), { all: 3, since: 2, last: "2026-07-02" });
  assert.deepEqual(managerVisitFacts([], null), { all: 0, since: 0, last: null });
  assert.equal(visitsListed({ ...page, customer: customer({ joinedOn: null }) }, "joined").length, 4, "a rep with no joining date on file loses no visit");
}

function howSureAFakeIsIsMeasured() {
  const reasons: Array<[string, number | null]> = [
    ["Fake location: the phone's error was written as exactly 0 m by an app", 99],
    ["Fake location: the phone's error was written as exactly 1 m by an app", 97],
    ["Fake location: the phone's error was written as exactly 1 m by an app. Which app is not proven", 97],
    ["Fake location: Fake GPS Location Professional. A longer number than an Android phone writes, with an error inside the 4 to 25 m this app holds", 99],
    ["Fake location: the same point, to the last digit, came back on different days", 96],
    ["Fake location: the same point, to the last digit and with the same error, came back six weeks apart", 96],
    ["Fake location: Fake GPS Location Professional. One point that never moved, at a height of about 100 m, where the same phone read 76 to 82 m that afternoon", 87],
    ["Fake location: LocaEdit. One point that never moved, at a height of about 100 m, with the error, direction and speed that app writes", 87],
    ["Something nobody measured", null],
  ];
  for (const [reason, percent] of reasons) assert.equal(fakeVisitPercent(reason), percent, reason);
  assert.equal(leftOutText(97), "This visit is not counted in the KPIs or anywhere, because the location is 97% likely fake.");
  assert.ok(!/\d/.test(leftOutText(null)), "a mark nobody measured carries no invented figure");
}

const ALL_FAKE = { alone: "fake", withManager: "fake" } as const;
const SOME_FAKE = { alone: "fake", withManager: "not_counted" } as const;
const NO_FAKE = { alone: "hidden", withManager: "not_counted" } as const;

function whoOpensItAndWhoSeesTheFakeOnes() {
  const viewer = (role: string, tiers: string[] = []) => ({ role, managerSeats: tiers.map((tier) => ({ tier })) }) as unknown as Parameters<typeof canReadPotentialRanges>[0];
  assert.deepEqual(
    phoenixRoles.filter((role) => canReadPotentialRanges(viewer(role))).map((role) => [role, potentialRangesAudience(viewer(role)), leftOutSight(viewer(role))]).sort(),
    [["CEO", "company", ALL_FAKE], ["Group Product Manager", "line", SOME_FAKE], ["Marketing Manager", "company", ALL_FAKE], ["Product Manager", "line", SOME_FAKE], ["Super Admin", "company", ALL_FAKE]],
    "by role: the people the CEO named and nobody else, a rep, SFE and Training included",
  );
  for (const [tier, sight] of [["DM", NO_FAKE], ["ACTING_DM", NO_FAKE], ["RSM", SOME_FAKE], ["NSM", SOME_FAKE]] as const) {
    assert.equal(potentialRangesAudience(viewer("District Manager", [tier])), "team", `${tier} reads the team`);
    assert.deepEqual(leftOutSight(viewer("District Manager", [tier])), sight, `${tier}: a district manager is shown no visit as fake, and nobody below the CEO one a manager was on`);
  }
  assert.deepEqual(leftOutSight(viewer("Medical Rep")), { alone: "hidden", withManager: "hidden" });

  // A visit a manager was on (owner, 27 Dec 2026): fake for the three above alone, "Not counted" for the others.
  assert.deepEqual([leftOutMark(ALL_FAKE, true, 97), leftOutMark(SOME_FAKE, true, 97), leftOutMark(NO_FAKE, true, 97)], [{ mark: "fake", percent: 97 }, { mark: "not_counted" }, { mark: "not_counted" }], "and its percentage goes with the word fake alone");
  assert.deepEqual([leftOutMark(ALL_FAKE, false, 97), leftOutMark(SOME_FAKE, false, 97), leftOutMark(NO_FAKE, false, 97)], [{ mark: "fake", percent: 97 }, { mark: "fake", percent: 97 }, "hidden"]);
  assert.deepEqual([ALL_FAKE, SOME_FAKE, NO_FAKE].map((sight) => leftOutCounts(sight, 5, 2)), [{ fake: 5, notCounted: 0 }, { fake: 3, notCounted: 2 }, { fake: 0, notCounted: 2 }], "the figures say what the list behind them shows");
  const both = [visit("2026-12-01"), visit("2026-12-02", { mark: "fake", percent: 97 }), visit("2026-12-03", { mark: "not_counted" })];
  assert.deepEqual([countedVisits(both), visitsMarked(both, "fake"), visitsMarked(both, "not_counted")], [1, 1, 1], "neither is in the count");

  const loader = stripComments(readFileSync("src/lib/phoenix-crm/server/potential-ranges.ts", "utf8"));
  assert.match(loader, /return isLocationBlind\(viewer, seat\) \? HIDDEN : leftOutSight\(viewer\);/, "nobody is shown one on a territory he holds as its rep");
  assert.match(loader, /const visits = stored\.filter\(\(row\) => marks\.get\(String\(row\.id\)\) !== "hidden"\);/, "what a reader is not told of is dropped before its comment or its people are read");
  assert.match(loader, /"visit_id, reason", "visit_id", saidFake,/, "and no reason is read of a visit he sees unexplained");
  assert.equal(loader.match(/phoenix_crm_visits"/g)?.length, 1, "visits come from the countable view; the raw table gives the write-ups alone");
  const columns = /const VISIT_COLUMNS =\s*([^;]+);/.exec(loader)?.[1] ?? "";
  assert.ok(columns.includes("comment") && !/\blat\b|\blon\b|accuracy|distance|location_flag|photo|voice/.test(columns), "no position, distance, accuracy or photo is read");
  const names = stripComments(readFileSync("src/components/phoenix-crm/potential-range-visits.tsx", "utf8"));
  assert.ok(!/reason/i.test(names), "the page says how sure it is, never the mark that gave it away");

  for (const base of ["app/employee-portals/potential-summary", "app/(admin)/admin/phoenix-crm/potential-summary"]) {
    for (const [file, load] of [["page.tsx", "loadPotentialRanges("], ["customers/page.tsx", "loadPotentialRangeCustomers("], ["visits/page.tsx", "loadPotentialRangeVisits("]]) {
      const page = stripComments(readFileSync(`${base}/${file}`, "utf8"));
      const gate = page.indexOf("!canReadPotentialRanges(viewer)) redirect(");
      assert.ok(gate > page.indexOf('canAccess(access, "phoenix_crm", "read")') && gate < page.indexOf(`await ${load}`), `${base}/${file} turns away anyone the gate refuses, before any read`);
    }
  }
}

/** A figure is how many customers, never how many prescriptions, and the page says so (owner, 27 Dec 2026: "are these Rx or customers?"). */
function aFigureIsCustomers() {
  assert.match(RANGES_NOTE, /The numbers are customers\./);
  const screen = stripComments(readFileSync("src/components/phoenix-crm/potential-ranges.tsx", "utf8"));
  assert.equal(screen.match(/note=\{`\$\{RANGES_NOTE\}/g)?.length, 2, "said over the lines and over the regions and reps");
}

/** "make the page faster its too slow", "make it more faster" (owner, 27 Dec 2026): one small held read, and no question waits for one it does not need. */
function thePageAsksForLittleAndTogether() {
  const loader = stripComments(readFileSync("src/lib/phoenix-crm/server/potential-ranges.ts", "utf8"));
  assert.ok(!loader.includes("loadPotentialStates"), "never the dashboard's read again: 1.5 MB for about 100 numbers");
  assert.equal(loader.match(/\.rpc\("phoenix_crm_potential_range_rows"/g)?.length, 1, "the table and the list ask one read");
  assert.equal(loader.match(/heldRangeCustomers\(viewer, seats\)[,\]]/g)?.length, 3, "and the table, the list and the Excel file all through its held copy");
  assert.match(loader, /return \(await heldCompanyCustomers\(viewer, seats\)\)\.filter\(\(row\) => seats\.has\(row\.seatId\)\);/, "🔴 the copy is the company's, and a reader is given his own territories out of it and no other");
  assert.match(loader, /await Promise\.all\(\[loadPlaces\(viewer, seats\), heldRangeCustomers\(viewer, seats\), Promise\.all\(/, "the table: names, customers and products together");
  assert.match(loader, /await Promise\.all\(\[loadPlaces\(viewer, seats\), heldRangeCustomers\(viewer, seats\), loadJoiningDays\(seats\)\]\)/, "the list: names, customers and joining days together");
  assert.match(loader, /const \[customer, places, joining\] = await Promise\.all\(\[/, "one customer's visits: the same");
  assert.ok(loader.indexOf("throw notFoundError(") < loader.indexOf("const ownRead = "), "and nothing of his visits is read before he is known to be in the reader's reach");

  const sql = readFileSync("supabase/migrations/20261227204637_phoenix_crm_potential_range_rows.sql", "utf8");
  for (const filter of ["c.list_type = 'PM'", "c.status = 'active'", "c.is_test = false", "p.is_test = false", "p.seat_id = any (p_seat_ids)"]) assert.ok(sql.includes(filter), `the dashboard's own customers: ${filter}`);
  assert.match(sql, /when s\.stamp is distinct from p_known then/, "the full list is sent only when something changed");
  for (const part of ["l.id::text || ' ' || l.seat_id", "f.customer_id::text || ' ' || f.rx_per_month::text || ' ' || f.product_family"]) assert.ok(sql.includes(`sum(hashtextextended(${part}, 0))`), `a move, a new customer and a new figure all change the stamp: ${part}`);
  assert.match(loader, /if \(last && customers === null && stamp === last\.stamp\) return last\.rows;/, "a held answer stands on its own stamp alone; an empty answer to anybody else is a failure");
  assert.match(sql, /revoke execute on function public\.phoenix_crm_potential_range_rows\(text\[\], text\) from public, anon, authenticated;/);
}

/** A rep's save is on the next opening: the one clear every potential and link write already calls drops this copy too. */
async function aSaveClearsTheHeldCopy() {
  let reads = 0;
  const read = () => getOrLoadShared(POTENTIAL_RANGE_CUSTOMERS_SHARED, "company", async () => [{ read: ++reads }], { maxEntries: 2, maxRowsTotal: 10, ttlMs: POTENTIAL_SALES_BASIS_TTL_MS, frozen: true });
  assert.deepEqual([(await read()).rows, (await read()).rows], [[{ read: 1 }], [{ read: 1 }]], "held between two openings");
  forgetPotentialSalesBasis();
  assert.deepEqual((await read()).rows, [{ read: 2 }], "and read again after a save");
  forgetPotentialSalesBasis();
}

/** The second of my suggestions he took (owner, 27 Dec 2026: "build 1 and 2"): the customers above 15 nobody visited in 30 days. */
function whoWasNotVisited() {
  const today = "2026-12-27";
  assert.equal(visitedSince(today), "2026-11-27");
  assert.deepEqual([null, "2026-11-26", "2026-11-27", today].map((day) => isNotVisited(day, today)), [true, true, false, false], "a visit 30 days ago still counts, one of 31 days does not, and never visited is not visited");

  const states: Array<{ customerId: string; seatId: string; potential: Record<string, number> }> = [
    { customerId: "1", seatId: "A", potential: { Royafloxacin: 20, Saginko: 16 } },
    { customerId: "2", seatId: "A", potential: { Royafloxacin: 20, Saginko: 15 } },
    { customerId: "3", seatId: "A", potential: { Royafloxacin: 20 } },
    { customerId: "4", seatId: "C", potential: { Royafloxacin: 20 } },
    { customerId: "5", seatId: "A", potential: { Royafloxacin: 15 } },
  ];
  const held = countNotVisited(states, new Set(["1", "2", "4", "5"]), new Set(["A"]));
  assert.deepEqual(held, { bySeat: { A: { Royafloxacin: 2, Saginko: 1 }, C: { Royafloxacin: 1 } }, customersBySeat: { A: 2 } }, "each customer once in the whole, once in each product he is above 15 for, and an area with nobody on it is not in the whole");
  const rows = countRanges([place("A", "Rep B"), place("B", "Rep A"), place("C", null)], states);
  assert.deepEqual([customersNotVisited(held, rows), customersNotVisited(held, [rows[1]])], [2, 0], "the one figure over the lines is of the territories shown");
  const page: PotentialRangesPage = { products: rangeProducts(rows, { "Anti Infective": ["Royafloxacin", "Saginko"] }), rows, notVisited: held };
  const table = rangeTable(page, page.products[0]);
  assert.deepEqual([table.notVisited, table.teams[0].notVisited, table.teams[0].reps.map((rep) => [rep.repName, rep.notVisited])], [2, 2, [["Rep A", 0], ["Rep B", 2]]], "a rep, his region and the product add up");
  assert.deepEqual(byRange(table.teams[0].reps, "not-visited", (rep) => rep.repName).map((rep) => rep.repName), ["Rep B", "Rep A"], "and its heading puts the most first");
  assert.equal(rangeTable({ ...page, notVisited: null }, page.products[0]).notVisited, null, "🔴 visits that could not be read are never a zero");

  const loader = stripComments(readFileSync("src/lib/phoenix-crm/server/potential-ranges.ts", "utf8"));
  assert.match(loader, /if \(!Array\.isArray\(data\)\) throw new Error\("Could not read who was not visited/, "nor is a broken answer");
  assert.match(loader, /countNotVisited\(company\.filter\(\(row\) => seats\.has\(row\.seatId\)\)/, "🔴 the read is the company's, and a reader is given his own territories out of it");
  for (const file of ["app/employee-portals/potential-summary/page.tsx", "app/(admin)/admin/phoenix-crm/potential-summary/page.tsx"]) {
    assert.match(stripComments(readFileSync(file, "utf8")), /const notVisited = loadPotentialRangeNotVisited\(viewer\);\s*const page = await loadPotentialRanges\(viewer\);/, `${file}: the table never waits for the visits`);
  }
  const sql = readFileSync("supabase/migrations/20261227211845_phoenix_crm_potential_not_visited.sql", "utf8");
  assert.match(sql, /from public\.phoenix_crm_countable_visits_with_history v[\s\S]*?and v\.left_out_of_kpis = false/, "the visits behind the list's own Last visit: never a fake one");
  assert.match(loader, /const byManager = new Set\(managersOwn\.filter\(\(row\) => String\(row\.visit_date \?\? ""\) >= since\)/, "and a customer a manager visited himself was visited, read through the managers' own reader and never in SQL");
  assert.match(sql, /revoke execute on function public\.phoenix_crm_potential_not_visited\(uuid\[\], date\) from public, anon, authenticated;/);
}

const LIST: RangeCustomersPage = {
  product: null,
  range: "above-15",
  line: null,
  team: null,
  rep: null,
  who: { kind: "line", name: "Anti Infective and CNS", note: "2 reps", joinedOn: null },
  counts: { "0": 0, "1-3": 0, "4-8": 0, "9-15": 0, "above-15": 0 },
  customers: [
    customer({ customerId: "1", name: "أحمد سمير", rx: 40, products: [{ family: "Saginko", rx: 40 }, { family: "Royafloxacin", rx: 20 }], lastVisit: "2026-12-20", visits: 3 }),
    customer({ customerId: "2", name: "Mona", rx: 30, products: [{ family: "Saginko", rx: 30 }], lastVisit: "2026-10-01", visits: 1, fakeVisits: 2, notCounted: 1 }),
    customer({ customerId: "3", name: "Hany", rx: 50, products: [{ family: "Conviban", rx: 50 }] }),
  ],
  today: "2026-12-27",
};

function theListFollowsWhatIsChosen() {
  const named = (params: Record<string, string>) => listedCustomers(LIST, readRangeListChoice(params)).map((row) => row.name);
  assert.deepEqual(named({}), ["Hany", "أحمد سمير", "Mona"]);
  assert.deepEqual(named({ visited: "no" }), ["Hany", "Mona"], "not visited in 30 days");
  assert.deepEqual(named({ visited: "no", order: "last", turned: "yes" }), ["Hany", "Mona"]);
  assert.deepEqual(named({ find: "احمد" }), ["أحمد سمير"], "the Arabic spelling is folded");
  assert.deepEqual(named({ find: "royaflox" }), ["أحمد سمير"], "a product finds its customers");
  const choice = { find: "mona", notVisited: true, order: "last" as const, turned: true };
  const file = new URL(rangeCustomersFileHref({ range: "above-15", line: "CNS", team: "T1" }, choice), "https://x");
  assert.equal(file.pathname, "/api/phoenix-crm/potential-summary/export");
  const params = Object.fromEntries(file.searchParams);
  assert.deepEqual([readRangeListChoice(params), readRangeQuery(params)], [choice, { product: null, range: "above-15", line: "CNS", team: "T1", rep: null }], "🔴 the Excel button carries the whole choice");
  assert.deepEqual(readRangeListChoice({ order: "toString" }), { find: "", notVisited: false, order: "potential", turned: false }, "an order nobody offered is the usual one");
  const summary = Object.fromEntries(new URL(rangeSummaryFileHref({ product: "Saginko", line: "CNS", team: "all", rep: null, order: "not-visited" }), "https://x").searchParams);
  assert.deepEqual([readRangeSummaryChoice(summary), readRangeQuery(summary).range], [{ product: "Saginko", line: null, team: "all", rep: null, order: "not-visited" }, null], "and the summary's button carries its step");
  const filtered = { product: null, line: "CNS", team: "T1", rep: "SEAT 1", order: null };
  assert.deepEqual(readRangeSummaryChoice(Object.fromEntries(new URL(rangeSummaryFileHref(filtered), "https://x").searchParams)), filtered, "🔴 and every filter over it");
}

/** The owner, 27 Dec 2026: "whatever I am choosing or filtering on, if I export, it exports the full 3 lines". */
function theFiltersNarrowEverything() {
  const rows = countRanges(
    [place("A", "Rep A"), place("B", "Rep B", "T2"), place("V", null, "T2"), place("P", "Rep P", "T3", "Pedia")],
    [{ seatId: "A", potential: { Saginko: 20 } }, { seatId: "B", potential: { Saginko: 5 } }, { seatId: "V", potential: { Saginko: 9 } }, { seatId: "P", potential: { Ivyronc: 5 } }],
  );
  const page: PotentialRangesPage = { products: rangeProducts(rows, {}), rows };
  const none: RangeAsked = { product: null, line: null, team: null, rep: null };
  const seen = (asked: Partial<RangeAsked>) => {
    const { at, page: shown, pick } = rangeView(page, { ...none, ...asked });
    return [at.step, shown.products.map((entry) => entry.family), shown.rows.map((row) => row.seatId), pick];
  };
  assert.deepEqual(seen({}), ["lines", ["Saginko", "Ivyronc"], ["A", "B", "V", "P"], { line: null, team: null, rep: null }], "nothing chosen is everything in the reader's reach");
  assert.deepEqual(seen({ line: "Pedia" }), ["lines", ["Ivyronc"], ["P"], { line: "Pedia", team: null, rep: null }], "🔴 a line is that line alone");
  assert.deepEqual(seen({ team: "T2" }), ["lines", ["Saginko"], ["B", "V"], { line: null, team: "T2", rep: null }], "a region, before any product");
  assert.deepEqual(seen({ rep: "A" }), ["lines", ["Saginko"], ["A"], { line: null, team: null, rep: "A" }], "a rep");
  assert.deepEqual(seen({ product: "Saginko", rep: "B" }), ["reps", ["Saginko"], ["B"], { line: "Anti Infective", team: null, rep: "B" }], "a rep of one product");
  assert.deepEqual(seen({ product: "Saginko", team: "T1" })[0], "reps", "a region of one product is its step");
  assert.deepEqual(seen({ product: "Saginko", team: "all" })[0], "reps", "and so is every region of it");
  assert.deepEqual(seen({ line: "nowhere", team: "T9", rep: "V" }), seen({}), "out of reach, or a territory with nobody on it, is no filter at all");
  assert.deepEqual(seen({ line: "Pedia", team: "T1", rep: "A" }), seen({ line: "Pedia" }), "and a region or a rep of another line never widens the line");
  assert.deepEqual(seen({ product: "Saginko", line: "Pedia" }), seen({ line: "Pedia" }), "nor does another line's product");
  const words = (asked: Partial<RangeAsked>) => rangeViewText(rangeView(page, { ...none, ...asked }));
  assert.deepEqual([words({}), words({ line: "Pedia" }), words({ rep: "B" }), words({ product: "Saginko", team: "T1" })], ["Every product · Every line", "Every product · Pedia", "Every product · Anti Infective · Rep B (Area B)", "Saginko · Anti Infective · District T1"], "said on the file's first sheet");

  const screen = stripComments(readFileSync("src/components/phoenix-crm/potential-ranges.tsx", "utf8"));
  const loader = stripComments(readFileSync("src/lib/phoenix-crm/server/potential-ranges.ts", "utf8"));
  assert.match(screen, /rangeView\(\{ \.\.\.drawn, notVisited \}, readRangeAsked\(/, "🔴 the screen and");
  assert.match(loader, /const \{ at, page: shown \} = rangeView\(page, choice\);/, "the file read one rule");
  assert.match(screen, /rangeSummaryFileHref\(\{ product: null, \.\.\.pick, order: null \}\)/, "🔴 the first page's button carries the filters");
  assert.match(screen, /rangeSummaryFileHref\(\{ product: family, line: pick\.line, team: [^}]*rep: pick\.rep, order \}\)/, "and so does a product's");
}

type Cells = unknown[][];
async function sheetsOf(file: Buffer): Promise<Map<string, Cells>> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(file as unknown as ArrayBuffer);
  return new Map(workbook.worksheets.map((sheet) => [sheet.name, (sheet.getSheetValues() as unknown[][]).slice(1).map((row) => (row ?? []).slice(1))]));
}

/** The first (owner, 27 Dec 2026: "build 1 and 2"): what is on the screen, as an Excel file. */
async function theExcelFileIsTheScreen() {
  const when = "2026-12-27T19:00:00Z";
  const list = (await sheetsOf(await buildRangeCustomersWorkbook(LIST, readRangeListChoice({ visited: "no" }), ALL_FAKE, "Somebody", when))).get("Customers") as Cells;
  assert.deepEqual(list.slice(2).map((row) => row[3]), ["Hany", "Mona"], "the list as it stands on the screen");
  const headings = list[1];
  assert.deepEqual([headings[7], list[2][7], list[3][7]], ["Rx a month", "Conviban 50", "Saginko 30"]);
  const last = headings.indexOf("Last visit");
  assert.deepEqual([list[2][last], list[3][last + 1], list[3][last + 2]], ["Not visited yet", 87, 1]);
  assert.equal(new Date(list[3][last] as string).toISOString().slice(0, 10), "2026-10-01", "a day is a real date, so the column sorts and filters");
  assert.deepEqual([headings.at(-1), list[3].at(-1)], ["Fake location, not counted", 2]);

  // What a reader is not told of is in no heading, no cell and no line of the cover.
  const district = await sheetsOf(await buildRangeCustomersWorkbook(LIST, readRangeListChoice({}), NO_FAKE, "Somebody", when));
  assert.ok(![...district.values()].flat(2).some((cell) => /fake/i.test(String(cell ?? ""))), "🔴 a district manager's file never says fake");
  assert.equal(district.get("Customers")?.[1].at(-1), "Not counted");

  const rows = countRanges([place("A", "Rep B"), place("D", "Rep D", "T2"), place("C", null)], [{ seatId: "A", potential: { Saginko: 20 } }, { seatId: "A", potential: {} }, { seatId: "D", potential: { Saginko: 0 } }, { seatId: "C", potential: { Saginko: 3 } }]);
  const page: PotentialRangesPage = { products: rangeProducts(rows, { "Anti Infective": ["Saginko"] }), rows, notVisited: { bySeat: { A: { Saginko: 1 } }, customersBySeat: { A: 1 } } };
  const customers = [
    { ...customer({ customerId: "1", name: "Hany", rx: 20, products: [{ family: "Saginko", rx: 20 }], lineName: "Anti Infective" }), seatId: "A" },
    { ...customer({ customerId: "2", name: "Mona", rx: 0, products: [{ family: "Saginko", rx: 0 }], lineName: "Anti Infective" }), seatId: "D" },
  ];
  const build = (params: Record<string, string>) => buildRangeSummaryWorkbook({ page, choice: readRangeSummaryChoice(params), customers, sight: ALL_FAKE, today: "2026-12-27" }, "Somebody", when).then(sheetsOf);
  const company = await build({});
  assert.deepEqual([...company.keys()], ["Cover", "Lines and products", "Regions", "Reps", "Anti Infective customers", "Above 15, not visited"]);
  assert.deepEqual(company.get("Lines and products")?.[2], ["Anti Infective", "Saginko", 2, 2, 1, 0, 0, 0, 1, 1, 2], "the screen's own row, the vacant area in none of it");
  assert.deepEqual(company.get("Above 15, not visited")?.slice(2).map((row) => [row[3], row[7]]), [["Hany", "Saginko 20"]]);
  const product = await build({ product: "Saginko" });
  assert.deepEqual(product.get("Regions")?.at(-1), ["Saginko total", "", "", "", 2, 1, 0, 0, 0, 1, 1, 2], "one product has a total");
  const region = await build({ product: "Saginko", team: "T2" });
  assert.deepEqual([...region.keys()].slice(1, 3), ["Reps", "Anti Infective customers"], "inside one region there is no sheet of regions");
  assert.deepEqual(region.get("Reps")?.slice(2).map((row) => row[4] || row[0]), ["Rep D", "Saginko total"], "🔴 and no rep of another");

  const oneRep = await build({ rep: "D" });
  assert.deepEqual([oneRep.get("Lines and products")?.slice(2), oneRep.get("Reps")?.slice(2).map((row) => row[4]), oneRep.get("Regions")?.slice(2).map((row) => row[2])], [[["Anti Infective", "Saginko", 1, 1, 1, 0, 0, 0, 0, 0, 1]], ["Rep D"], ["District T2"]], "🔴 a rep chosen over every product is the only rep in the file");
  assert.ok(oneRep.get("Cover")?.flat().includes("Every product · Anti Infective · Rep D (Area D)"), "and the first sheet says so");

  const route = stripComments(readFileSync("app/api/phoenix-crm/potential-summary/export/route.ts", "utf8"));
  const at = (words: string) => route.indexOf(words);
  assert.ok(at('assertPermission(access, "phoenix_crm", "read")') > 0 && at("await assertExportRateLimit(") > at("assertPermission(access") && at("await loadPotentialRangeCustomers(") > at("await assertExportRateLimit("), "asked for the module, then metered, before any read");
  assert.match(route, /loadPotentialRangeFile\(viewer, /, "🔴 both files are the screens' own loaders, which refuse and narrow the reader");
  assert.match(route, /await writeAuditLog\(/);
}

function theDatabaseCountsTheSameVisits() {
  const sql = readFileSync("supabase/migrations/20261227190221_phoenix_crm_potential_customer_rows.sql", "utf8");
  assert.match(sql, /join public\.phoenix_crm_countable_visits_with_history v/);
  assert.match(sql, /count\(\*\) filter \(where not s\.left_out\) as visits,/, "a visit left out is in no count");
  assert.match(sql, /count\(\*\) filter \(where s\.with_manager\) as with_manager,/, "the ones a manager was on are told from the rest");
  assert.match(sql, /max\(s\.visit_date\) filter \(where not s\.left_out\) as last_visit,/, "nor is it ever the last visit");
  assert.ok(!sql.includes("phoenix_crm_manager_visits"), "a manager's own visits join no figure of the rep's");
  assert.match(sql, /revoke execute on function public\.phoenix_crm_potential_customer_rows\(uuid\[\], date\[\]\) from public, anon, authenticated;/);
}

export async function runPhoenixCrmPotentialRangesTests() {
  everyPotentialIsInOneRange();
  theTableAddsUp();
  aRangeKeepsItsOwnColour();
  theAddressesReadBack();
  theCustomersAndTheirVisits();
  howSureAFakeIsIsMeasured();
  whoOpensItAndWhoSeesTheFakeOnes();
  aFigureIsCustomers();
  thePageAsksForLittleAndTogether();
  await aSaveClearsTheHeldCopy();
  whoWasNotVisited();
  theFiltersNarrowEverything();
  theListFollowsWhatIsChosen();
  await theExcelFileIsTheScreen();
  theDatabaseCountsTheSameVisits();
}
