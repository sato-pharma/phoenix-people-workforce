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
  /** How far along its row it is, 0 at the body and 1 at the end. */
  at: number;
  /** Which feather it is counted from the body, 0 nearest: the order the wings open in. */
  rank: number;
  side: 1 | -1;
  x: number;
  y: number;
  angle: number;
  length: number;
};

export const WINGS_VIEW_BOX = "-92 -14 1304 562";
/** Where the shade the bird throws on the page is laid: past the picture on every side, so it fades and is never cut. */
export const WINGS_SHADE = { height: 662, width: 1404, x: -142, y: -64 } as const;
/** The down along the front of a wing, over its quills: no seat. The left wing's as it is, and turned over for the right. */
export const WING_DOWN = { height: 267.7, href: "/brand/phoenix-bird/arm.webp", width: 431, x: -429, y: 130.4 } as const;
export const CENTRE = 560;

/**
 * THE POSES ARE READ OFF THE OWNER'S OWN PICTURE (25 Dec 2026: "use this"), so the wings lie as he drew them. One pose is
 * [share of the way from the body to the tip, how far out the feather's point is, its height, the way it points (0 is
 * straight out, 90 straight down), its length]. Any number of seats is spread over the same poses.
 */
type Pose = readonly [at: number, out: number, y: number, angle: number, length: number];
const WING_POSES: Record<FeatherRow, readonly Pose[]> = {
  0: [
    [0, 88, 478, 80, 92], [0.09, 138, 482, 70, 98], [0.18, 199, 474, 59, 106], [0.27, 256, 458, 50, 112], [0.35, 306, 434, 47, 112],
    [0.42, 346, 411, 44, 112], [0.49, 392, 389, 38, 114], [0.55, 434, 366, 30, 118], [0.61, 474, 336, 19, 124], [0.66, 512, 300, 10, 136],
    [0.71, 556, 246, -2, 152], [0.77, 600, 190, -12, 174], [0.83, 612, 146, -19, 174], [0.88, 624, 94, -25, 178], [0.94, 621, 32, -36, 176], [1, 566, 2, -52, 160],
  ],
  1: [
    [0, 82, 440, 76, 82], [0.1, 138, 437, 67, 92], [0.2, 208, 424, 58, 100], [0.3, 262, 404, 50, 104], [0.4, 312, 380, 45, 106],
    [0.5, 356, 350, 39, 106], [0.58, 394, 318, 32, 106], [0.66, 428, 280, 19, 106], [0.73, 446, 248, 11, 104], [0.8, 474, 214, -2, 104],
    [0.87, 500, 176, -13, 104], [0.94, 513, 132, -27, 106], [1, 490, 100, -40, 108],
  ],
  2: [
    [0, 66, 408, 74, 60], [0.1, 112, 405, 62, 78], [0.2, 164, 388, 53, 94], [0.3, 206, 368, 45, 98], [0.4, 246, 345, 36, 98],
    [0.5, 288, 312, 28, 98], [0.58, 326, 280, 18, 99], [0.66, 364, 251, 14, 108], [0.74, 402, 227, 4, 116], [0.82, 424, 203, -7, 108],
    [0.91, 446, 172, -20, 104], [1, 440, 142, -33, 100],
  ],
};

/** The tail's three fans: how far a feather's point is from the root, its length, and how far a full fan opens each side. */
const TAIL_FANS: Record<FeatherRow, { reach: number; length: number; opens: number }> = {
  0: { reach: 174, length: 116, opens: 42 },
  1: { reach: 142, length: 116, opens: 51 },
  2: { reach: 100, length: 100, opens: 70 },
};
/**
 * The middle feather is the longest, and no two beside each other are as long or lie as evenly: a fan drawn with a compass is
 * not a tail. Shares of the length, and degrees; a side takes every other one, so those are the ones that differ.
 */
const TAIL_LIES: readonly (readonly [long: number, turn: number])[] = [[0.82, 0], [0.86, 2.5], [0.95, -2], [0.96, 1.5], [0.84, -2.5], [0.89, 2], [0.95, -1]];
const TAIL_ROOT = 362;
const LINES_IN_THE_BIRD = 3;
const FULL_FAN = 7;

const mix = (from: number, to: number, at: number) => from + (to - from) * at;
const tenth = (value: number) => Math.round(value * 10) / 10;

/** A feather lying along x from its quill, `length` long and `width` across, a little fuller below the shaft. */
export function featherPath(length: number, width: number): string {
  const x = (part: number) => tenth(length * part);
  const y = (part: number) => tenth(width * part);
  return `M0 0C${x(0.22)} ${y(-0.34)} ${x(0.62)} ${y(-0.56)} ${x(0.86)} ${y(-0.42)}C${x(0.97)} ${y(-0.34)} ${length} ${y(-0.1)} ${length} 0C${x(0.99)} ${y(0.3)} ${x(0.8)} ${y(0.5)} ${x(0.6)} ${y(0.48)}C${x(0.36)} ${y(0.44)} ${x(0.14)} ${y(0.2)} 0 0Z`;
}

/**
 * The feathers cut out of the owner's picture, each lying along x: the size it was cut at, how long it is from its quill to
 * its point, and how far its quill is in from the picture's left and top. Printed by the script that cuts them, which is
 * beside his pictures ("F:/Phoenix Workforce/Phoenix Bird Pictures/cut-bird.cjs").
 */
const FEATHERS = {
  "flight-1": { height: 57.7, length: 176.1, width: 193.3, x: 9.1, y: 10.1 },
  "flight-4": { height: 49.8, length: 109.7, width: 124.7, x: 6.9, y: 11.8 },
  "flight-7": { height: 56.5, length: 110.9, width: 131.4, x: 12.5, y: 15.4 },
  "flight-5": { height: 61.9, length: 116.1, width: 134.7, x: 10.3, y: 18.9 },
  "flight-2": { height: 61.5, length: 147.9, width: 161.5, x: 5.4, y: 8.8 },
  "flight-3": { height: 52.3, length: 115.7, width: 136.4, x: 12.6, y: 22 },
  "flight-6": { height: 51, length: 85.7, width: 102.5, x: 8.9, y: 23.1 },
  "flight-due": { height: 58.1, length: 178.6, width: 193.3, x: 6.8, y: 14.6 },
  "flight-open": { height: 58.6, length: 173.9, width: 192, x: 10, y: 8.7 },
  "covert-1a": { height: 52.3, length: 103.7, width: 119.6, x: 8, y: 26.2 },
  "covert-1b": { height: 48.1, length: 83.4, width: 102.1, x: 10.5, y: 22.8 },
  "covert-2a": { height: 41, length: 91.4, width: 107.9, x: 8.4, y: 23.7 },
  "covert-2b": { height: 44.3, length: 97, width: 113, x: 8, y: 29.9 },
  "covert-1due": { height: 51.5, length: 103.8, width: 120.9, x: 9, y: 26.3 },
  "covert-2due": { height: 41.8, length: 126.2, width: 142.2, x: 8, y: 29.2 },
  "covert-1open": { height: 41.8, length: 80.5, width: 96.6, x: 8, y: 19.8 },
  "covert-2open": { height: 44.8, length: 95.1, width: 111.3, x: 8.3, y: 22.6 },
  "tail-0": { height: 43.9, length: 68.2, width: 84.9, x: 8.6, y: 24 },
  "tail-1": { height: 52.3, length: 103.7, width: 119.6, x: 8, y: 26.2 },
  "tail-2": { height: 56.5, length: 99.2, width: 115.5, x: 8.1, y: 34.9 },
  "tail-due": { height: 45.6, length: 85.7, width: 101.7, x: 7.7, y: 27 },
  "tail-open": { height: 49.4, length: 82.5, width: 98.7, x: 8.3, y: 26.9 },
} as const;
type FeatherName = keyof typeof FEATHERS;

/** Which feather a seat wears. Several take turns along a row, so a wing never shows one feather repeated. */
function featherName({ at, rank, rep, row, state }: Pick<Feather, "at" | "rank" | "rep" | "row" | "state">): FeatherName {
  if (!rep) {
    if (state !== "filled") return `tail-${state}`;
    // One broad feather down the middle of the top fan, and the wings' own gold beside it, as in his picture.
    return row === 2 && rank > 0 ? (rank % 2 === 0 ? "covert-2a" : "covert-2b") : `tail-${row}`;
  }
  // The long feathers with a curled point are the outer half of the wing; nearer the body they are broad.
  if (row === 0 && at > 0.5) {
    if (state !== "filled") return `flight-${state}`;
    return rank % 2 !== 0 ? "flight-2" : at > 0.68 ? "flight-1" : "flight-3";
  }
  if (row === 0 && state === "filled") return (["flight-4", "flight-5", "flight-7", "flight-6"] as const)[rank % 4];
  if (state !== "filled") return row === 2 ? `covert-2${state}` : `covert-1${state}`;
  return row === 2 ? (rank % 2 === 0 ? "covert-2a" : "covert-2b") : rank % 2 === 0 ? "covert-1a" : "covert-1b";
}

export type FeatherPicture = { href: string; x: number; y: number; width: number; height: number };

/** The picture of one feather, placed so that its quill is at 0,0 and its point `length` along x. */
export function featherPicture(feather: Pick<Feather, "at" | "length" | "rank" | "rep" | "row" | "state">): FeatherPicture {
  const name = featherName(feather);
  const cut = FEATHERS[name];
  const by = feather.length / cut.length;
  return {
    height: tenth(cut.height * by),
    href: `/brand/phoenix-bird/${name}.webp`,
    width: tenth(cut.width * by),
    x: tenth(-cut.x * by),
    y: tenth(-cut.y * by),
  };
}

/** The part of a feather that answers the pointer: a leaf from its quill to its point, never the picture's empty corners. */
export function featherReach({ length }: Pick<Feather, "length">): string {
  const [x, y] = [(part: number) => tenth(length * part), (part: number) => tenth(Math.min(26, length * 0.24) * part)];
  return `M0 0C${x(0.12)} ${y(-0.9)} ${x(0.6)} ${y(-1.15)} ${length} 0C${x(0.72)} ${y(1.2)} ${x(0.18)} ${y(1.25)} 0 0Z`;
}

function poseAt(poses: readonly Pose[], at: number) {
  const next = Math.max(1, poses.findIndex((pose) => pose[0] >= at));
  const [from, to] = [poses[next - 1], poses[next]];
  const share = (at - from[0]) / (to[0] - from[0]);
  const [out, y, angle, length] = ([1, 2, 3, 4] as const).map((index) => mix(from[index], to[index], share));
  return { angle, length, out, y };
}

/** A row is shared between the two wings, one seat to each in turn, so both sides open to the same width. */
function wingRow(seats: readonly Seat[], row: FeatherRow): Feather[] {
  const each = [Math.ceil(seats.length / 2), Math.floor(seats.length / 2)];
  return seats.map((seat, index) => {
    const wing = index % 2;
    const rank = Math.floor(index / 2);
    const at = each[wing] > 1 ? rank / (each[wing] - 1) : 0;
    const { angle, length, out, y } = poseAt(WING_POSES[row], at);
    const side = wing === 0 ? 1 : -1;
    const turn = (angle * Math.PI) / 180;
    return {
      ...seat,
      angle: tenth(angle),
      at: Math.round(at * 100) / 100,
      length: tenth(length),
      rank,
      row,
      side,
      x: tenth(CENTRE + side * (out - length * Math.cos(turn))),
      y: tenth(y - length * Math.sin(turn)),
    };
  });
}

/** A fan opens from its middle feather outward, left and right in turn: there is always one down the middle, over the rest. */
function tailFan(seats: readonly Seat[], row: FeatherRow): Feather[] {
  const fan = TAIL_FANS[row];
  const half = Math.floor(seats.length / 2);
  const opens = fan.opens * Math.min(1, half / ((FULL_FAN - 1) / 2));
  return seats.map((seat, index) => {
    const step = Math.ceil(index / 2) * (index % 2 === 0 ? 1 : -1);
    const at = half > 0 ? step / half : 0;
    const [long, lies] = index === 0 ? [1, 0] : TAIL_LIES[(index + row * 2) % TAIL_LIES.length];
    const angle = Math.min(90, 90 - Math.abs(at) * opens + lies);
    const side = at < 0 ? -1 : 1;
    const turn = (angle * Math.PI) / 180;
    const [length, start] = [fan.length * long * (1 - 0.08 * Math.abs(at)), (fan.reach - fan.length) * (1 - 0.1 * Math.abs(at))];
    return {
      ...seat,
      angle: tenth(angle),
      at: Math.abs(at),
      length: tenth(length),
      rank: Math.ceil(index / 2),
      row,
      side,
      x: tenth(CENTRE + side * start * Math.cos(turn)),
      y: tenth(TAIL_ROOT + start * Math.sin(turn)),
    };
  });
}

/** The lines the bird is made of, and the rest, which are named beside it. */
export function splitWingLines(lines: readonly SeatLine[]): { wings: SeatLine[]; beside: SeatLine[] } {
  const wings = lines.filter((line) => line.reps).slice(0, LINES_IN_THE_BIRD);
  return { wings, beside: lines.filter((line) => !wings.includes(line)) };
}

/**
 * Every seat of the lines as a feather, in the order they are painted: the long row first, each row from its
 * tip to the body so a feather lies over the one outside it, the tail last. Pure.
 */
export function layoutSeatWings(wings: readonly SeatLine[]): Feather[] {
  const rows = wings.slice(0, LINES_IN_THE_BIRD).map((line, index) => ({ row: index as FeatherRow, seats: line.seats }));
  return [
    ...rows.flatMap(({ row, seats }) => wingRow(seats.filter((seat) => seat.rep), row).reverse()),
    ...rows.flatMap(({ row, seats }) => tailFan(seats.filter((seat) => !seat.rep), row).reverse()),
  ];
}
