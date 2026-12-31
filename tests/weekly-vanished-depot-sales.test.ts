import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { decumulateRows } from "../src/lib/sales/weekly/decumulate.ts";
import { vanishedCells, vanishedDepotSalesInView, type WeeklySheetRef } from "../src/lib/sales/weekly/vanished-depot-sales.ts";
import { stripComments } from "./support/comment-strip.ts";

// Sales on an earlier weekly sheet that the distributor's last sheet of the month no longer holds are NAMED on
// the Weekly Sales Dashboard, and no figure changes (owner, 23 Dec 2026, "Flag vanished products").

const WEEKS = ["", "2026-10-10", "2026-10-17", "2026-10-24", "2026-10-31"];

type Sheet = { week: number; depot: string; product?: string; units: number; distributor?: string; month?: string; region?: string };

/** One line of a cumulative sheet, valued at EGP 10 a unit. */
const line = (input: Sheet) => ({
  batchId: `${input.distributor ?? "PS"}-w${input.week}`,
  weekStart: WEEKS[input.week],
  cycleMonth: input.month ?? "2026-10-01",
  weekNumber: input.week,
  distributorCode: input.distributor ?? "PS",
  distributorName: "Overseas",
  regionCode: input.region ?? "CA",
  branchCode: "",
  branchName: input.depot,
  productCode: input.product ?? "TE002",
  productName: input.product ?? "Tebofortin 120",
  salesValue: input.units * 10,
  salesQty: input.units,
  netQty: input.units,
  stockQty: 0,
});

const everySheet = () => true;
const flagged = (sheets: Sheet[], inView: (sheet: WeeklySheetRef & { cycleMonth: string }) => boolean = everySheet) => {
  const real = decumulateRows(sheets.map(line));
  return vanishedDepotSalesInView(
    real.filter((row) => inView({ weekStart: row.weekStart, weekNumber: row.weekNumber, batchId: row.batchId, cycleMonth: row.cycleMonth })),
    vanishedCells(real),
    inView,
  );
};

// Pharma Overseas in October 2026: week 1 unallocated, week 2 on under the named depots.
const MOVED: Sheet[] = [
  { week: 1, depot: "Unallocated POS", units: 1658 },
  { week: 1, depot: "Retail Giza", units: 51 },
  { week: 2, depot: "Retail Giza", units: 2626 },
  { week: 4, depot: "Retail Giza", units: 4306 },
];

function aMovedSaleIsNamed() {
  const real = decumulateRows(MOVED.map(line));
  assert.equal(
    real.reduce((sum, row) => sum + row.netQty, 0),
    4306 + 1658,
    "control: the month reads the last sheet PLUS the units that moved, which is what the notice is for",
  );
  assert.deepEqual(flagged(MOVED), [
    {
      distributorCode: "PS",
      distributorName: "Overseas",
      branchName: "Unallocated POS",
      productCode: "TE002",
      productName: "Tebofortin 120",
      cycleMonth: "2026-10-01",
      lastSeenWeekNumber: 1,
      lastSheetWeekNumber: 4,
      salesValue: 16580,
      salesUnits: 1658,
    },
  ]);
}

function whatIsNotAVanishedSale() {
  assert.deepEqual(
    flagged([
      { week: 1, depot: "Retail Giza", units: 100 },
      { week: 2, depot: "Retail Qena", units: 5 },
      { week: 3, depot: "Retail Giza", units: 150 },
      { week: 3, depot: "Retail Qena", units: 5 },
    ]),
    [],
    "a cell left off one sheet and back on the last is already counted once",
  );
  assert.deepEqual(
    flagged([{ week: 1, depot: "Retail Giza", units: 100 }]),
    [],
    "a month of one sheet has nothing to compare",
  );
  assert.deepEqual(
    flagged([
      { week: 1, depot: "Retail Giza", units: 0 },
      { week: 2, depot: "Retail Qena", units: 5 },
    ]),
    [],
    "a line that sold nothing leaves nothing counted",
  );
  assert.deepEqual(
    flagged([
      { week: 1, depot: "Direct - Giza", units: 100, distributor: "Direct" },
      { week: 2, depot: "Direct - Qena", units: 5, distributor: "Direct" },
    ]),
    [],
    "a Direct sheet is its own week and never restates the month",
  );
  assert.deepEqual(
    flagged([
      { week: 1, depot: "Retail Giza", units: 100 },
      { week: 2, depot: "Retail Giza", units: 5, distributor: "IS" },
    ]),
    [],
    "another distributor's later sheet says nothing about this one's",
  );
}

function onlyWhatThisSelectionCounts() {
  assert.deepEqual(flagged(MOVED, (sheet) => sheet.weekNumber === 1), [], "week 1 on its own is right as it stands");
  assert.equal(
    flagged(MOVED, (sheet) => sheet.weekNumber !== 4)[0].lastSheetWeekNumber,
    2,
    "the sheet named is the last one the selection holds",
  );

  const twoWeeks = decumulateRows(
    [
      { week: 1, depot: "Unallocated POS", units: 10 },
      { week: 2, depot: "Unallocated POS", units: 25 },
      { week: 3, depot: "Retail Giza", units: 30 },
    ].map(line),
  );
  const cells = vanishedCells(twoWeeks);
  assert.equal(vanishedDepotSalesInView(twoWeeks, cells, everySheet)[0].salesUnits, 25, "the amount is all the weeks it was counted in");
  assert.equal(
    vanishedDepotSalesInView(twoWeeks.filter((row) => row.weekNumber !== 1), cells, (sheet) => sheet.weekNumber !== 1)[0].salesUnits,
    15,
    "and only the part the selection holds",
  );

  const real = decumulateRows([...MOVED, { week: 1, depot: "Alex Store", units: 7, region: "AB" }].map(line));
  assert.deepEqual(
    vanishedDepotSalesInView(real.filter((row) => row.regionCode === "AB"), vanishedCells(real), everySheet).map((sale) => sale.branchName),
    ["Alex Store"],
    "a viewer is told only of his own rows, though every sheet was read to know which depots were left off",
  );
}

function theLargestComesFirst() {
  assert.deepEqual(
    flagged([
      { week: 1, depot: "Aswan Store", units: 3 },
      { week: 1, depot: "Zagazig Store", units: 90 },
      { week: 2, depot: "Retail Giza", units: 95 },
    ]).map((sale) => sale.branchName),
    ["Zagazig Store", "Aswan Store"],
    "by value, though the alphabet says the opposite",
  );
}

function theDashboardAsksForIt() {
  const code = (path: string) => stripComments(readFileSync(fileURLToPath(new URL(`../${path}`, import.meta.url)), "utf8"));
  assert.match(
    code("src/lib/sales/weekly/service.ts"),
    /vanishedDepotSalesInView\(weekRows, derived\.vanishedCells/,
    "the loader names them from the viewer's own filtered rows, never from every row it read",
  );
  for (const door of ["app/(admin)/sales/weekly/dashboard/page.tsx", "app/api/sales/weekly/dashboard/route.ts"]) {
    assert.ok(code(door).includes("includeVanishedDepotSales: true"), `${door} asks for them, so the notice stays when a filter changes`);
  }
  assert.ok(
    code("src/components/sales/weekly/weekly-dashboard-view-impl.tsx").includes("<VanishedDepotSalesNotice rows={data.vanishedDepotSales ?? []} />"),
    "and the screen shows them",
  );
}

export function runWeeklyVanishedDepotSalesTests() {
  aMovedSaleIsNamed();
  whatIsNotAVanishedSale();
  onlyWhatThisSelectionCounts();
  theLargestComesFirst();
  theDashboardAsksForIt();
}
