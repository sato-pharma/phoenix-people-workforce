import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  adminScoreboardKpis,
  buildSeatBoard,
  monthName,
  placesToGo,
  seatGroupTotal,
  summarizeProbationDue,
  visitedByManager,
} from "../src/lib/admin/command-center-board.ts";
import type { CeoDvManagerRow } from "../src/lib/ceo/command-center.ts";
import type { PublishedClosingSales } from "../src/lib/ceo/published-closing-sales.ts";
import { adminTeamReportLinks } from "../src/lib/employee-portal/regional-team-reports.ts";
import { stripComments } from "./support/comment-strip.ts";

/**
 * The admin Command Center (owner, 24 Dec 2026: "show me a visibly new Command Center design", then "make the
 * admin identity banner like the TA current identity banner"). One square is one seat, so the squares must add up
 * to the totals; a figure that was not read is left out and never drawn as zero; and no door is offered twice.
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
      { hrId: "T-1", jobTitle: DM, lineName: "Pedia" },
      { hrId: "T-2", jobTitle: REP, lineName: "Pedia" },
      { hrId: "T-3", jobTitle: REP, lineName: "Pedia" },
      { hrId: "T-4", jobTitle: REP, lineName: "CNS" },
      { hrId: "T-5", jobTitle: "Accountant", lineName: "Head Office" },
      { hrId: "T-6", jobTitle: "Accountant", lineName: "Head Office" },
      { hrId: "T-7", jobTitle: "Driver", lineName: "  " },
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
  const squares = board.lines.reduce((sum, row) => sum + seatGroupTotal(row.others) + (row.reps ? seatGroupTotal(row.reps) : 0), 0);
  assert.equal(squares, board.total, "the squares drawn add up to the total printed over them");
  return board;
}

function scoreboard(board: ReturnType<typeof seats>) {
  const cards = adminScoreboardKpis(board, published());
  assert.deepEqual(cards.map((card) => card.label), ["Seats filled", "Reps in place", "November sales"]);
  assert.deepEqual(cards.map((card) => [card.numerator, card.denominator]), [[7, 9], [3, 4], [9, 18]], "the closed month against the same month's target, in millions");
  assert.equal(cards[2].rate, 0.5);
  assert.deepEqual(adminScoreboardKpis(null, published()).map((card) => card.key), ["closing"], "an unread staff list leaves its cards out, never at 0%");
  assert.deepEqual(adminScoreboardKpis(null, null), [], "nothing read, nothing drawn");
  // Rounded to millions first these read 68%; the exact figures are 68.6%, which is what the page prints.
  const close = published({ byLine: [{ name: "CNS", share: 1, target: 22_450_000, value: 15_400_000 }], totalValue: 15_400_000 });
  assert.equal(Math.round((adminScoreboardKpis(null, close)[0].rate ?? 0) * 100), 69, "the banner and the page give one percentage for one month");
  const noTarget = published({ byLine: [{ name: "CNS", share: 1, target: 0, value: 9_000_000 }] });
  assert.equal(adminScoreboardKpis(null, noTarget)[0].rate, null, "a month with no target has no percentage");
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
  const order = ["<PhoenixIdentityStrip", "<WaitingBand", "<SeatBoardSection", "<ClosingAndMoney", "<CommandCenterLater ", "<PlacesToGo"];
  const at = order.map((tag) => source.indexOf(tag));
  assert.ok(at.every((index) => index > 0), `every part is on the page: ${order.filter((_, i) => at[i] < 0).join(", ")}`);
  assert.deepEqual([...at].sort((a, b) => a - b), at, "what waits for the reader comes before every figure");
  const banner = stripComments(readFileSync("src/components/admin/command-center/admin-scoreboard.tsx", "utf8"));
  assert.match(banner, /import \{ TaScoreboard \} from "@\/components\/hr\/talent-acquisition-overview"/, "Talent Acquisition's own scoreboard, never a copy");
}

export function runAdminCommandCenterBoardTests() {
  scoreboard(seats());
  probation();
  visited();
  places();
  page();
}
