// The company drawn as the Phoenix: ONE FEATHER IS ONE SEAT.
//
// Each line that has reps is one row of feathers across both wings (the largest line is the outer row), and
// every other seat, Head Office's, is the tail. Inside a row the filled seats start at the body, then the
// people whose probation decision is due, then the open seats, so the wing tips are bare exactly as long as
// seats are open. This file only places feathers; who sits where is `buildSeatBoard`'s answer.
import type { Seat, SeatLine } from "@/lib/admin/command-center-board";

/** 0, 1 and 2 are the wing's rows from the longest feathers to the shortest; 3 is the tail. */
export type FeatherRow = 0 | 1 | 2 | 3;

export type Feather = Seat & {
  row: FeatherRow;
  /** Which feather it is counted from the body, 0 nearest: the order the wings open in. */
  rank: number;
  side: 1 | -1;
  x: number;
  y: number;
  angle: number;
  length: number;
  width: number;
};

export const WINGS_VIEW_BOX = "24 20 1072 488";
const CENTRE = 560;
const TAIL_ROW = 3;

type Point = readonly [number, number];

/** The wing's arm, from the shoulder to the wrist; x runs outward from the body. */
const ARM: readonly [Point, Point, Point, Point] = [
  [26, 360],
  [120, 290],
  [250, 236],
  [352, 176],
];

/** [at the body, at the longest, at the tip], the angle from pointing down to pointing up, and the width. */
const WING_ROWS = [
  { length: [104, 226, 206], angle: [80, -44], width: 22 },
  { length: [76, 154, 138], angle: [76, -42], width: 19 },
  { length: [52, 88, 78], angle: [70, -38], width: 16 },
] as const;

const LONGEST_AT = 0.72;

const mix = (from: number, to: number, at: number) => from + (to - from) * at;
const tenth = (value: number) => Math.round(value * 10) / 10;

function onArm(at: number): [number, number] {
  const rest = 1 - at;
  const axis = (index: 0 | 1) =>
    rest ** 3 * ARM[0][index] + 3 * rest * rest * at * ARM[1][index] + 3 * rest * at * at * ARM[2][index] + at ** 3 * ARM[3][index];
  return [axis(0), axis(1)];
}

/** A row is shared between the two wings, one seat to each in turn, so both sides open to the same width. */
function wingRow(seats: readonly Seat[], row: 0 | 1 | 2): Feather[] {
  const shape = WING_ROWS[row];
  const each = [Math.ceil(seats.length / 2), Math.floor(seats.length / 2)];
  return seats.map((seat, index) => {
    const wing = index % 2;
    const rank = Math.floor(index / 2);
    const at = each[wing] > 1 ? rank / (each[wing] - 1) : 0;
    const [x, y] = onArm(1 - (1 - at) ** 1.2);
    const length = at < LONGEST_AT
      ? mix(shape.length[0], shape.length[1], Math.sin((at / LONGEST_AT) * (Math.PI / 2)))
      : mix(shape.length[1], shape.length[2], (at - LONGEST_AT) / (1 - LONGEST_AT));
    return {
      ...seat,
      row,
      rank,
      side: wing === 0 ? 1 : -1,
      x: tenth(wing === 0 ? CENTRE + x : CENTRE - x),
      y: tenth(y),
      angle: tenth(mix(shape.angle[0], shape.angle[1], at ** 1.3)),
      length: tenth(length),
      width: shape.width,
    };
  });
}

function tailRow(seats: readonly Seat[]): Feather[] {
  const perSide = Math.max(1, Math.ceil(seats.length / 2));
  return seats.map((seat, index) => {
    const rank = Math.floor(index / 2);
    const at = (rank + 0.5) / perSide;
    const side = index % 2 === 0 ? 1 : -1;
    return {
      ...seat,
      row: TAIL_ROW,
      rank,
      side,
      x: CENTRE + side * 4,
      y: 372,
      angle: tenth(90 - at * 58),
      length: tenth(128 - at * 18),
      width: 17,
    };
  });
}

/** Which row a line is drawn on, so its name can carry the same colour. */
export function featherRowOf(lines: readonly SeatLine[], line: string): FeatherRow {
  const index = lines.filter((entry) => entry.reps).findIndex((entry) => entry.line === line);
  return index >= 0 && index < WING_ROWS.length ? (index as 0 | 1 | 2) : TAIL_ROW;
}

/**
 * Every seat as a feather, in the order they are painted: the long row first, each row from its tip to the
 * body so a feather lies over the one outside it, the tail last. Pure.
 */
export function layoutSeatWings(lines: readonly SeatLine[]): Feather[] {
  const rows: Seat[][] = [[], [], [], []];
  for (const line of lines) rows[featherRowOf(lines, line.line)].push(...line.seats);
  return [
    ...([0, 1, 2] as const).flatMap((row) => wingRow(rows[row], row).reverse()),
    ...tailRow(rows[TAIL_ROW]).reverse(),
  ];
}
