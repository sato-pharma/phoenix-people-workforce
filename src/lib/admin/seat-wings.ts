// The three sales lines drawn as the Phoenix: ONE FEATHER IS ONE SEAT.
//
// Each line is one row across both wings, its reps, and one fan of the tail, its managers, in the same colour;
// the largest line is the outer row. Head Office is not in the bird (owner, 24 Dec 2026: "remove from it the
// head office ... we are now talking about closing"); its seats are named at the top right instead. In a row
// the filled seats start at the body, then the people whose probation decision is due, then the open seats, so
// the wing tips are bare exactly as long as seats are open. This file only places feathers; who sits where is
// `buildSeatBoard`'s answer.
import type { Seat, SeatLine } from "@/lib/admin/command-center-board";

/** Which line a feather belongs to, from the outer row of the wings to the inner one. */
export type FeatherRow = 0 | 1 | 2;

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

export const WINGS_VIEW_BOX = "24 20 1072 514";
const CENTRE = 560;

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

/** The tail's three fans: how long, how wide a feather, and how far each side opens when the fan is full. */
const TAIL_ROWS = [
  { length: 158, width: 29, opens: 37 },
  { length: 122, width: 23, opens: 44 },
  { length: 82, width: 18, opens: 51 },
] as const;
const TAIL_ROOT = 372;
const FULL_FAN = 7;

const LONGEST_AT = 0.72;

const mix = (from: number, to: number, at: number) => from + (to - from) * at;
const tenth = (value: number) => Math.round(value * 10) / 10;

/** A feather lying along x from its quill, `length` long and `width` across, a little fuller below the shaft. */
export function featherPath(length: number, width: number): string {
  const x = (part: number) => tenth(length * part);
  const y = (part: number) => tenth(width * part);
  return `M0 0C${x(0.22)} ${y(-0.34)} ${x(0.62)} ${y(-0.56)} ${x(0.86)} ${y(-0.42)}C${x(0.97)} ${y(-0.34)} ${length} ${y(-0.1)} ${length} 0C${x(0.99)} ${y(0.3)} ${x(0.8)} ${y(0.5)} ${x(0.6)} ${y(0.48)}C${x(0.36)} ${y(0.44)} ${x(0.14)} ${y(0.2)} 0 0Z`;
}

function onArm(at: number): [number, number] {
  const rest = 1 - at;
  const axis = (index: 0 | 1) =>
    rest ** 3 * ARM[0][index] + 3 * rest * rest * at * ARM[1][index] + 3 * rest * at * at * ARM[2][index] + at ** 3 * ARM[3][index];
  return [axis(0), axis(1)];
}

/** A row is shared between the two wings, one seat to each in turn, so both sides open to the same width. */
function wingRow(seats: readonly Seat[], row: FeatherRow): Feather[] {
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

/** A fan opens from its middle feather outward, left and right in turn. */
function tailFan(seats: readonly Seat[], row: FeatherRow): Feather[] {
  const shape = TAIL_ROWS[row];
  const half = (seats.length - 1) / 2;
  const opens = shape.opens * Math.min(1, half / ((FULL_FAN - 1) / 2));
  const middle = seats.length % 2 === 0 ? 0.5 : 0;
  return seats.map((seat, index) => {
    const step = Math.ceil(index / 2) * (index % 2 === 0 ? 1 : -1) + middle;
    const at = half > 0 ? step / half : 0;
    return {
      ...seat,
      row,
      rank: Math.ceil(index / 2),
      side: 1,
      x: CENTRE,
      y: TAIL_ROOT,
      angle: tenth(90 - at * opens),
      length: tenth(shape.length * (1 - 0.14 * Math.abs(at))),
      width: shape.width,
    };
  });
}

/** The lines the bird is made of, and the rest, which are named beside it. */
export function splitWingLines(lines: readonly SeatLine[]): { wings: SeatLine[]; beside: SeatLine[] } {
  const wings = lines.filter((line) => line.reps).slice(0, WING_ROWS.length);
  return { wings, beside: lines.filter((line) => !wings.includes(line)) };
}

/**
 * Every seat of the lines as a feather, in the order they are painted: the long row first, each row from its
 * tip to the body so a feather lies over the one outside it, the tail last. Pure.
 */
export function layoutSeatWings(wings: readonly SeatLine[]): Feather[] {
  const rows = wings.slice(0, WING_ROWS.length).map((line, index) => ({ row: index as FeatherRow, seats: line.seats }));
  return [
    ...rows.flatMap(({ row, seats }) => wingRow(seats.filter((seat) => seat.rep), row).reverse()),
    ...rows.flatMap(({ row, seats }) => tailFan(seats.filter((seat) => !seat.rep), row).reverse()),
  ];
}
