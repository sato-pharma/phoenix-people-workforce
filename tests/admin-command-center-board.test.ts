import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  buildSeatBoard,
  monthName,
  placesToGo,
  seatGroupTotal,
  summarizeProbationDue,
  visitedByManager,
  type SeatLine,
} from "../src/lib/admin/command-center-board.ts";
import { featherRowOf, layoutSeatWings, WINGS_VIEW_BOX } from "../src/lib/admin/seat-wings.ts";
import type { CeoDvManagerRow } from "../src/lib/ceo/command-center.ts";
import type { PublishedClosingSales } from "../src/lib/ceo/published-closing-sales.ts";
import { adminTeamReportLinks } from "../src/lib/employee-portal/regional-team-reports.ts";
import { stripComments } from "./support/comment-strip.ts";

/**
 * The admin Command Center (owner, 24 Dec 2026: "show me a visibly new Command Center design", then of the first
 * version "I do not like this orange block or the The company ... show me a godmode new design"). The company is
 * drawn as the Phoenix and one feather is one seat, so the feathers must add up to the totals; a figure that was
 * not read is left out and never drawn as zero; and no door is offered twice.
 */

const REP = "Medical Representative";
const DM = "District Sales Manager";

function published(input: Partial<PublishedClosingSales> = {}): PublishedClosingSales {
  return {
    period: "2026-11",
    totalValue: 9_000_000,
    byLine: [
      { name: "CNS", share: 0.6, target: 6_000_000, value: 5_400_000 },
      { name: "Pedia", share: 0.4, target: 12_000_000, value: 3_600_000 },
    ],
    byRegion: [],
    monthly: [],
    ...input,
  } as PublishedClosingSales;
}

function seats() {
  const board = buildSeatBoard({
    byLine: published().byLine,
    employees: [
      { areaName: "Test Area", fullName: "Mina Test", hrId: "T-1", jobTitle: DM, lineName: "Pedia" },
      { areaName: "Test Area", fullName: "Sara Test", hrId: "T-2", jobTitle: REP, lineName: "Pedia" },
      { areaName: "Test Area", fullName: "Hoda Test", hrId: "T-3", jobTitle: REP, lineName: "Pedia" },
      { areaName: "Test Area", fullName: "Adam Test", hrId: "T-4", jobTitle: REP, lineName: "CNS" },
      { areaName: "Test Area", fullName: "Laila Test", hrId: "T-5", jobTitle: "Accountant", lineName: "Head Office" },
      { areaName: "Test Area", fullName: "Karim Test", hrId: "T-6", jobTitle: "Accountant", lineName: "Head Office" },
      { areaName: "Test Area", fullName: "Nour Test", hrId: "T-7", jobTitle: "Driver", lineName: "  " },
    ],
    openSeats: [
      { jobTitle: REP, lineName: "Pedia" },
      { positionTitle: DM, lineName: "CNS" },
    ],
    probationDueHrIds: ["t-3"],
  });
  assert.deepEqual(
    board.lines.map((row) => row.line),
    ["CNS", "Pedia", "Head Office", "No line"],
    "lines with published sales come first, largest first; the rest by size",
  );
  const line = (name: string) => board.lines.find((row) => row.line === name)!;
  assert.deepEqual(line("Pedia").reps, { due: 1, filled: 1, open: 1 }, "a probation decision takes the person out of filled, so nobody is counted twice");
  assert.deepEqual(line("CNS").others, { due: 0, filled: 0, open: 1 }, "an open seat that names only its position is still a manager's");
  assert.equal(line("Head Office").reps, null, "a line with no rep seat is one group");
  assert.equal(line("Head Office").sales, null, "Head Office is outside the closing, so no figure and never a zero");
  assert.deepEqual(line("Pedia").sales, { target: 12_000_000, value: 3_600_000 });
  assert.equal(board.total, 9, "seven people and two open seats");
  assert.equal(board.filled, 7);
  assert.deepEqual(board.reps, { filled: 3, total: 4 });
  assert.deepEqual(line("Pedia").seats, [
    { href: "/employee-360/T-1", state: "filled", what: "District Sales Manager, Pedia, Test Area", who: "Mina Test" },
    { href: "/employee-360/T-2", state: "filled", what: "Medical Representative, Pedia, Test Area", who: "Sara Test" },
    { href: "/probation", state: "due", what: "Medical Representative, Pedia, Test Area", who: "Hoda Test" },
    { href: "/reports/vacancies", state: "open", what: "Open seat, Pedia", who: "Medical Representative" },
  ], "managers first, then reps, then a decision due, then the open seat, each opening its own page");
  const drawn = board.lines.reduce((sum, row) => sum + seatGroupTotal(row.others) + (row.reps ? seatGroupTotal(row.reps) : 0), 0);
  assert.equal(drawn, board.total, "the seats drawn add up to the total printed over them");
  return board;
}

/** One feather is one seat: none lost, none twice, the open ones at the tips, and all of them inside the picture. */
function wings(board: ReturnType<typeof seats>) {
  const feathers = layoutSeatWings(board.lines);
  assert.equal(feathers.length, board.total, "every seat is a feather, and no feather is not a seat");
  assert.deepEqual([...feathers.map((feather) => feather.who)].sort(), board.lines.flatMap((line) => line.seats.map((seat) => seat.who)).sort(), "each feather is its own person or its own open job");
  assert.deepEqual(["CNS", "Pedia", "Head Office", "No line"].map((line) => featherRowOf(board.lines, line)), [0, 1, 3, 3], "a line with reps is a row of the wings, every other seat is the tail");

  const line = (name: string, filled: number, due: number, open: number, reps = true): SeatLine => ({
    line: name,
    others: { due: 0, filled: 0, open: 0 },
    reps: reps ? { due, filled, open } : null,
    sales: null,
    seats: [...Array(filled).fill("filled"), ...Array(due).fill("due"), ...Array(open).fill("open")].map((state, index) => ({ href: "/", state, what: name, who: `${name} ${index}` })),
  });
  const [left, top, width, height] = WINGS_VIEW_BOX.split(" ").map(Number);
  for (const lines of [
    [line("One", 33, 3, 6), line("Two", 29, 8, 13), line("Three", 31, 6, 10), line("Office", 14, 0, 2, false)],
    [line("One", 1, 0, 0)],
    [line("One", 60, 0, 40), line("Two", 0, 0, 3), line("Three", 2, 0, 0), line("Four", 5, 0, 5), line("Office", 40, 0, 0, false)],
    [],
  ]) {
    const drawn = layoutSeatWings(lines);
    assert.equal(drawn.length, lines.reduce((sum, entry) => sum + entry.seats.length, 0));
    for (const feather of drawn) {
      const turn = (feather.angle * Math.PI) / 180;
      const tip = [feather.x + feather.side * feather.length * Math.cos(turn), feather.y + feather.length * Math.sin(turn)];
      assert.ok(tip[0] >= left && tip[0] <= left + width && tip[1] >= top && tip[1] <= top + height, `${feather.who} is inside the picture`);
    }
    for (const side of [1, -1]) {
      const outer = drawn.filter((feather) => feather.row === 0 && feather.side === side).sort((a, b) => a.rank - b.rank).map((feather) => feather.state);
      const order = ["filled", "due", "open"];
      assert.deepEqual(outer, [...outer].sort((a, b) => order.indexOf(a) - order.indexOf(b)), "filled from the body, open at the tip");
    }
  }
}

function probation() {
  assert.deepEqual(summarizeProbationDue(["2026-12-30", "2027-01-23", "2026-12-30", null]), { count: 4, lastDate: "2027-01-23", nextDate: "2026-12-30", onNextDate: 2 });
  assert.deepEqual(summarizeProbationDue([]), { count: 0, lastDate: null, nextDate: null, onNextDate: 0 });
  assert.equal(monthName("2026-11"), "November");
}

function visited() {
  const row = (input: Partial<CeoDvManagerRow>) =>
    ({ distinctMrs: 0, lineName: "CNS", neglectedMrCount: 0, role: null, roleCode: "DSM", ...input }) as CeoDvManagerRow;
  const rows = visitedByManager([
    row({ distinctMrs: 9, managerHrId: "N-1", managerName: "Manager One", neglectedMrCount: 1, role: "National Sales Manager", roleCode: "NSM" }),
    row({ distinctMrs: 2, managerHrId: "R-1", managerName: "Manager Two", neglectedMrCount: 8, role: "Regional Sales Manager", roleCode: "RSM" }),
    row({ distinctMrs: 4, managerHrId: "D-1", managerName: "Manager Three", neglectedMrCount: 1 }),
    row({ distinctMrs: 3, managerHrId: "D-2", managerName: "Manager Four", neglectedMrCount: 2 }),
    row({ distinctMrs: 5, managerHrId: "P-1", managerName: "Manager Five", neglectedMrCount: null, roleCode: "PM" }),
  ]);
  assert.deepEqual(rows.map((entry) => entry.name), ["Manager Two", "Manager One", "2 district managers"], "the least visited team first, the districts as one row, an unmeasured manager left out");
  assert.deepEqual([rows[2].visited, rows[2].notYet], [7, 3]);
}

function places() {
  const today = "2026-12-24";
  const hrefs = placesToGo(today).flatMap((group) => group.places.map((place) => place.href));
  assert.equal(new Set(hrefs).size, hrefs.length, "one door is offered once");
  for (const link of adminTeamReportLinks(today)) assert.ok(hrefs.includes(link.href), `${link.label} is still on the page`);
  for (const href of ["/admin/m-payroll", "/admin/approvals-hub", "/admin/finance-command-center", "/admin/marketing-roi", "/admin/needs-you", "/organogram"]) {
    assert.ok(hrefs.includes(href), `${href} was a card on the old page and keeps its door`);
  }
}

function page() {
  const source = stripComments(readFileSync("src/components/admin/system-admin-overview.tsx", "utf8"));
  const order = ["<PhoenixIdentityStrip", "<WaitingBand", "<CompanyAsPhoenix", "<ClosingAndMoney", "<CommandCenterLater ", "<PlacesToGo"];
  const at = order.map((tag) => source.indexOf(tag));
  assert.ok(at.every((index) => index > 0), `every part is on the page: ${order.filter((_, i) => at[i] < 0).join(", ")}`);
  assert.deepEqual([...at].sort((a, b) => a - b), at, "what waits for the reader comes before every figure");
  // His word on the first version: no orange block, and no "The company" band in the banner.
  const look = readFileSync("src/components/admin/command-center/command-center.module.css", "utf8");
  const waiting = /\n\.wait \{([^}]*)\}/.exec(look)?.[1] ?? "";
  assert.ok(waiting.includes("padding"), "the waiting block is still styled here");
  assert.doesNotMatch(waiting, /background/, "what waits is ink on white, never a block of colour");
  assert.doesNotMatch(source, /Scoreboard/, "the banner carries no scoreboard");
}

export function runAdminCommandCenterBoardTests() {
  wings(seats());
  probation();
  visited();
  places();
  page();
}
