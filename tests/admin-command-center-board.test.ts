import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";

import sharp from "sharp";

import {
  buildSeatBoard,
  monthName,
  placesToGo,
  regionsOfLine,
  seatGroupTotal,
  summarizeProbationDue,
  visitedByManager,
  type SeatLine,
} from "../src/lib/admin/command-center-board.ts";
import { CENTRE, featherPicture, layoutSeatWings, splitWingLines, WING_DOWN, WINGS_VIEW_BOX } from "../src/lib/admin/seat-wings.ts";
import type { CeoDvManagerRow } from "../src/lib/ceo/command-center.ts";
import type { PublishedClosingSales } from "../src/lib/ceo/published-closing-sales.ts";
import { adminTeamReportLinks } from "../src/lib/employee-portal/regional-team-reports.ts";
import { stripComments } from "./support/comment-strip.ts";

/**
 * The admin Command Center (owner, 24 Dec 2026: "show me a visibly new Command Center design", then of the first
 * version "I do not like this orange block or the The company ... show me a godmode new design"). The company is
 * drawn as the Phoenix and one feather is one seat of the three lines, Head Office beside them ("remove from it the
 * head office"), so the feathers and the seats beside them must add up to the totals; a figure that was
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
    { href: "/employee-360/T-1", rep: false, state: "filled", what: "District Sales Manager, Pedia, Test Area", who: "Mina Test" },
    { href: "/employee-360/T-2", rep: true, state: "filled", what: "Medical Representative, Pedia, Test Area", who: "Sara Test" },
    { href: "/probation", rep: true, state: "due", what: "Medical Representative, Pedia, Test Area", who: "Hoda Test" },
    { href: "/reports/vacancies", rep: true, state: "open", what: "Open seat, Pedia", who: "Medical Representative" },
  ], "managers first, then reps, then a decision due, then the open seat, each opening its own page");
  const drawn = board.lines.reduce((sum, row) => sum + seatGroupTotal(row.others) + (row.reps ? seatGroupTotal(row.reps) : 0), 0);
  assert.equal(drawn, board.total, "the seats drawn add up to the total printed over them");
  return board;
}

/** One feather is one seat of the three lines: none lost, none twice, the open ones at the tips, all in the picture. */
function wings(board: ReturnType<typeof seats>) {
  const split = splitWingLines(board.lines);
  assert.deepEqual(split.wings.map((line) => line.line), ["CNS", "Pedia"], "the bird is the lines that have reps");
  assert.deepEqual(split.beside.map((line) => line.line), ["Head Office", "No line"], "Head Office is named beside the bird and is no part of it");
  const feathers = layoutSeatWings(split.wings);
  const who = (lines: readonly SeatLine[]) => lines.flatMap((line) => line.seats.map((seat) => `${seat.who}|${seat.what}`)).sort();
  assert.deepEqual(feathers.map((feather) => `${feather.who}|${feather.what}`).sort(), who(split.wings), "each feather is its own person or its own open job");
  assert.equal(feathers.length + who(split.beside).length, board.total, "the bird and the lines beside it are the whole company");

  const line = (name: string, reps: [number, number, number], managers: [number, number, number] | null): SeatLine => {
    const of = (rep: boolean, counts: readonly number[]) =>
      (["filled", "due", "open"] as const).flatMap((state, at) => [...Array(counts[at]).keys()].map((index) => ({ href: "/", rep, state, what: name, who: `${name} ${state} ${rep} ${index}` })));
    const group = ([filled, due, open]: readonly number[]) => ({ due, filled, open });
    return { line: name, others: group(managers ?? [0, 0, 0]), reps: group(reps), sales: null, seats: [...of(true, reps), ...of(false, managers ?? [0, 0, 0])] };
  };
  const [left, top, width, height] = WINGS_VIEW_BOX.split(" ").map(Number);
  const painted = new Set<string>([WING_DOWN.href, "/brand/phoenix-bird/shade.webp"]);
  for (const lines of [
    [line("One", [27, 3, 5], [6, 0, 1]), line("Two", [20, 7, 12], [9, 1, 1]), line("Three", [22, 6, 9], [9, 0, 1])],
    [line("One", [1, 0, 0], null)],
    [line("One", [60, 0, 40], [1, 0, 0]), line("Two", [0, 0, 3], [2, 0, 0]), line("Three", [2, 0, 0], [20, 5, 5])],
    [],
  ]) {
    const drawn = layoutSeatWings(lines);
    assert.equal(drawn.length, who(lines).length, "every seat is a feather, and no feather is not a seat");
    for (const feather of drawn) {
      const picture = featherPicture(feather);
      assert.ok(picture.width > 0 && picture.height > 0, `${feather.who} is drawn`);
      if (feather.state !== "filled") assert.match(picture.href, new RegExp(`${feather.state}\\.webp$`), `${feather.who} is told apart by its own feather`);
      painted.add(picture.href);
      const turn = (feather.angle * Math.PI) / 180;
      const tip = [feather.x + feather.side * feather.length * Math.cos(turn), feather.y + feather.length * Math.sin(turn)];
      assert.ok(tip[0] >= left && tip[0] <= left + width && tip[1] >= top && tip[1] <= top + height, `${feather.who} is inside the picture`);
    }
    for (const side of [1, -1]) {
      const outer = drawn.filter((feather) => feather.row === 0 && feather.rep && feather.side === side).sort((a, b) => a.rank - b.rank).map((feather) => feather.state);
      const order = ["filled", "due", "open"];
      assert.deepEqual(outer, [...outer].sort((a, b) => order.indexOf(a) - order.indexOf(b)), "filled from the body, open at the tip");
    }
  }
  // His tail (his picture of 25 Dec 2026): one broad feather down the middle of every fan, over the rest, the wings' own gold
  // beside it on the top one, and no two neighbours as long as each other, or it is a fan drawn with a compass.
  for (let count = 1; count <= 12; count++) {
    const tail = layoutSeatWings(["One", "Two", "Three"].map((name) => line(name, [1, 0, 0], [count, 0, 0]))).filter((feather) => !feather.rep);
    for (const row of [0, 1, 2]) {
      const fan = tail.filter((feather) => feather.row === row);
      const middle = fan.at(-1)!;
      assert.ok(middle.angle === 90 && middle.x === CENTRE && featherPicture(middle).href.endsWith(`/tail-${row}.webp`), `${count}: one broad feather hangs down the middle and is painted last`);
      assert.ok(fan.slice(0, -1).every((feather) => feather.angle < 88 && feather.length < middle.length), `${count}: the others open to its sides, and none is longer`);
      if (row === 2) assert.ok(fan.slice(0, -1).every((feather) => /\/covert-2[ab]\.webp$/.test(featherPicture(feather).href)), `${count}: those of the top fan are the wings' own gold`);
      const across = [...fan].sort((a, b) => a.side * (90 - a.angle) - b.side * (90 - b.angle));
      across.slice(1).forEach((feather, index) => assert.ok(Math.abs(feather.length - across[index].length) > middle.length * 0.045, `${count}: neighbours are not cut to one length`));
    }
  }
  // The feathers are cut from the owner's own picture, so a missing file is a hole in the bird.
  for (const href of painted) assert.ok(existsSync(`public${href}`), `${href} is in the app`);
  assert.ok([...painted].reduce((sum, href) => sum + statSync(`public${href}`).size, 0) < 300_000, "the whole bird weighs under 300 KB");
}

/** The down over the wings fades out over the tail. Cropped before it had, it drew a straight line across the chest (25 Dec 2026). */
async function theDownFades() {
  const { data, info } = await sharp(`public${WING_DOWN.href}`).ensureAlpha().extractChannel(3).raw().toBuffer({ resolveWithObject: true });
  const foot = [...data.subarray((info.height - 2) * info.width)];
  assert.ok(Math.max(...foot) < 24, `the last rows of ${WING_DOWN.href} are still ${Math.max(...foot)} of 255 there: cut it lower, or it ends in a line`);
  assert.ok(Math.abs(info.width / info.height - WING_DOWN.width / WING_DOWN.height) < 0.01, "and it is drawn in its own shape");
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
  assert.ok(placesToGo(today).every((group) => group.note && group.places.every((place) => place.note)), "each group and each page says what it is for");
  for (const href of ["/admin/m-payroll", "/admin/approvals-hub", "/admin/finance-command-center", "/admin/marketing-roi", "/admin/needs-you", "/organogram"]) {
    assert.ok(hrefs.includes(href), `${href} was a card on the old page and keeps its door`);
  }
}

/** His word on 24 Dec 2026, of Pedia: "there are missing regions, the Upper Egypt and the Cairo". */
function regions() {
  const region = (name: string, value: number, target: number, others = false) => ({ name, others, target, value });
  const pedia = regionsOfLine({
    name: "Pedia",
    regions: [region("Upper Egypt 1", 170, 0), region("Delta (1)", 60, 120), region("Cairo", 65, 0), region("Giza", 90, 100), region("Others", 46, 0, true)],
    target: 220,
    value: 431,
  });
  assert.deepEqual(
    pedia.regions.map((row) => [row.name, row.rate]),
    [["Giza", 0.9], ["Delta (1)", 0.5], ["Upper Egypt 1", null], ["Cairo", null]],
    "a region without a target is shown after the others, with no percentage, and never left out",
  );
  assert.deepEqual(pedia.outside.map((row) => row.name), ["Others"], "the Others bucket is no region, so it stands apart");
}

function page() {
  const source = stripComments(readFileSync("src/components/admin/system-admin-overview.tsx", "utf8"));
  const order = ["<PhoenixIdentityStrip", "<WaitingBand", "<CompanyAsPhoenix", "<ClosingSection", "<MoneySection", "<CommandCenterLater ", "<PlacesToGo"];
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

/** The charts wrote Jul, Aug, Sep: each name cut to three letters by the code, which no measuring of a screen can see (26 Dec 2026). */
function monthsAreWhole() {
  const folder = "src/components/admin/command-center/";
  const named = ["closing-section.tsx", "money-section.tsx", "product-sides.tsx"].map((file) => stripComments(readFileSync(folder + file, "utf8")));
  for (const source of named) {
    assert.match(source, /name: monthName\(row\.period\),/, "a chart's month is written whole");
    assert.doesNotMatch(source, /monthName\([^)]*\)\s*\.(?:slice|substring|substr)\(/, "and never cut to its first letters");
  }
  const look = readFileSync(`${folder}command-center.module.css`, "utf8").replace(/\r\n/g, "\n");
  assert.match(look, /\n\.months \{[^}]*container: months \/ inline-size;/, "the chart reads its own width");
  assert.match(look, /\.months li:nth-last-child\(even\) em \{\s*padding-top: calc\(5px \+ var\(--drop\)\);/, "where the months stand close, every second name takes the row below");
  // The longest name is 64px at 13px, and the last one is bold: under 72px a month, two neighbours would touch.
  const upTo = [...look.matchAll(/@container months \(max-width: (\d+)px\) \{\n {2}\.months > div(:has\(li:nth-child\(6\)\))? \{\n {4}--drop: 18px;/g)].map((m) => [m[2] ? 6 : 5, Number(m[1])]);
  assert.deepEqual(upTo.map(([months, width]) => width / months), [72, 72], "five months and six both step down before they touch");
}

export async function runAdminCommandCenterBoardTests() {
  await theDownFades();
  wings(seats());
  probation();
  visited();
  places();
  regions();
  page();
  monthsAreWhole();
}
