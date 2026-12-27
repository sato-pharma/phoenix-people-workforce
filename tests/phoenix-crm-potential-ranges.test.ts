import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { phoenixRoles } from "../src/lib/auth/permissions.ts";
import { fakeVisitPercent } from "../src/lib/phoenix-crm/fake-visit-share.ts";
import {
  agoText,
  byRange,
  countedVisits,
  countRanges,
  filledOf,
  leftOutCounts,
  leftOutMark,
  leftOutText,
  managersVisits,
  managerVisitFacts,
  orderCustomers,
  POTENTIAL_RANGES,
  RANGES_NOTE,
  rangeCustomersHref,
  rangeOf,
  rangeProducts,
  rangeStep,
  rangeSummaryHref,
  rangeTable,
  rangeVisitsHref,
  readRangeQuery,
  readRangeVisitsQuery,
  visitsListed,
  visitsMarked,
  type RangeCustomer,
  type RangeVisit,
} from "../src/lib/phoenix-crm/potential-ranges-rules.ts";
import { canReadPotentialRanges, leftOutSight, potentialRangesAudience } from "../src/lib/phoenix-crm/server/potential-ranges.ts";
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
  assert.deepEqual(table.teams[0].reps[1], { seatId: "A", repName: "Rep B", areaName: "Area A", customers: 3, filled: 2, counts: { "0": 1, "1-3": 0, "4-8": 1, "9-15": 0, "above-15": 0 } });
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
  assert.deepEqual(readRangeQuery(Object.fromEntries(new URL(href, "https://x").searchParams)), { product: "Lacto Advanced", range: "above-15", team: null, rep: "SEAT 1" });
  assert.deepEqual([rangeSummaryHref("/x"), rangeSummaryHref("/x", { product: "Lacto Advanced", team: "T1" }), rangeSummaryHref("/x", { team: "T1" })], ["/x", "/x?product=Lacto+Advanced&team=T1", "/x"], "a region without its product is the lines");
  assert.equal(readRangeQuery({ range: "3-8" }).range, null, "a range that is not one of the five opens nothing");
  assert.deepEqual(readRangeVisitsQuery(Object.fromEntries(new URL(rangeVisitsHref("/x", "c1", "all"), "https://x").searchParams)), { customer: "c1", since: "all" });
  assert.equal(readRangeVisitsQuery({ customer: "c1" }).since, "joined", "the count he presses is the one since the rep joined");
}

const customer = (over: Partial<RangeCustomer>): RangeCustomer => ({ customerId: "c", name: "A", speciality: null, grade: null, brick: null, rx: 5, visits: 0, visitsSinceJoined: 0, managerVisits: 0, managerVisitsSinceJoined: 0, lastVisit: null, lastVisitByManager: false, fakeVisits: 0, fakeVisitsSinceJoined: 0, notCounted: 0, notCountedSinceJoined: 0, repName: "Rep", areaName: "Area", joinedOn: "2026-06-01", ...over });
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
  assert.equal(loader.match(/heldRangeCustomers\(viewer, seats\)[,\]]/g)?.length, 2, "and both through its held copy");
  assert.match(loader, /return \(rows \?\? \[\]\)\.filter\(\(row\) => seats\.has\(row\.seatId\)\);/, "🔴 the copy is the company's, and a reader is given his own territories out of it and no other");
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
  theDatabaseCountsTheSameVisits();
}
