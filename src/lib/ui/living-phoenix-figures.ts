// The two birds of the sign-in page, in numbers (owner, 25 Dec 2026). The large one sits on the hall's stone from a laptop up,
// the small one on the round stone of a phone. Both are the owner's own pictures, each painted twice: eye to eye and looking
// away. Every number is in that picture's own pixels, on the size `picture` gives; the file itself may be larger, for a sharp
// screen. How they move is one thing for both: `living-phoenix-pose.ts`. Pinned by tests/living-phoenix.test.ts.

/** Three layers, back to front: his left wing opens behind his tail and his head turns before his body, and none pulls another. */
export const PARTS = ["wing", "body", "head"] as const;
export type PhoenixPart = (typeof PARTS)[number];

/** Four heads: 0 eye to eye, the one in the picture; 3 looking away; and two between. The last three are in a row in a file of their own. */
export const HEADS = 4;
export const AWAY = HEADS - 1;

/**
 * Where the page has the phone's hall, bird and name: a narrow window, and one nearly as tall as it is wide (a large tablet
 * upright), where the form would be written over him. It is the opposite of the wide page's own line in auth-poster.module.css.
 */
export const PHONE = "not all and (min-width: 1024px) and (min-aspect-ratio: 5 / 4)";

type Point = { readonly x: number; readonly y: number };
type Line = readonly (readonly [number, number])[];
type Box = { readonly bottom: number; readonly left: number; readonly right: number; readonly top: number };
/** The corners of an eye, and how far the lids stand above and below the line between them. */
type Eye = { bottom: number; ends: readonly [number, number, number, number]; top: number };
/** A limb turns round its joint. `holds`, 0 to 1, says how much of a point belongs to it. */
type Limb = { readonly holds: (x: number, y: number) => number; readonly joint: Point };

export type PhoenixFigure = {
  /** The still picture, the row of turned heads, and the name of the figure. */
  readonly files: { readonly heads: string; readonly still: string };
  readonly picture: { readonly height: number; readonly width: number };
  /** How far past the picture an opened wing may reach. */
  readonly room: Box;
  /** Between his eyes, eye to eye: where he looks from. */
  readonly eye: Point;
  /** The paper each turned head is on, and the place of it in the picture. */
  readonly headBox: Box;
  readonly eyes: readonly (readonly Eye[])[];
  /** Where the head ends and the body begins, left to right. */
  readonly neckLine: Line;
  /** Where the left wing ends and the tail begins, left to right, as far as `wingRight`. A folded wing is not cut off at all. */
  readonly wingLine: Line;
  readonly wingRight: number;
  readonly neck: Point;
  readonly chest: Point & { readonly wide: number };
  /** From this height down he stands still, and a breath is not seen. */
  readonly hips: number;
  readonly crest: (x: number, y: number) => number;
  readonly left: Limb & { readonly beat: number; readonly open: number };
  readonly right: Limb & { readonly beat: number; readonly open: number };
  readonly tail: Limb;
};

export const ease = (part: number) => {
  const at = Math.min(1, Math.max(0, part));
  return at * at * (3 - 2 * at);
};

/** The height of a line at one place along it. */
export const along = (line: Line, at: number) => {
  for (let point = 1; point < line.length; point += 1) {
    const [from, low] = line[point - 1];
    const [to, high] = line[point];
    if (at < to) return low + (high - low) * Math.max(0, (at - from) / (to - from));
  }
  return line[line.length - 1][1];
};

/** Along the upper edge of the tail's own feathers. */
const HALL_WING_LINE = [
  [0, 1196], [60, 1186], [90, 1172], [105, 1128], [150, 1092], [185, 1040], [205, 1006], [250, 968], [300, 948], [350, 934], [368, 902],
  [400, 878], [450, 856], [468, 842], [482, 824], [500, 808], [550, 786], [600, 764], [650, 741], [690, 722],
] as const;

export const HALL_PHOENIX: PhoenixFigure = {
  files: { heads: "/brand/phoenix-bird/sign-in-heads.webp", still: "/brand/phoenix-bird/sign-in.webp" },
  picture: { height: 1416, width: 1200 },
  room: { bottom: 20, left: 230, right: 170, top: 90 },
  eye: { x: 905, y: 211 },
  headBox: { bottom: 560, left: 480, right: 1120, top: 0 },
  eyes: [
    [{ bottom: 12, ends: [848, 202, 871.5, 217], top: 8 }, { bottom: 12.5, ends: [938, 218, 962.5, 201.5], top: 7.2 }],
    [{ bottom: 10.5, ends: [883, 195.5, 914, 214], top: 7 }, { bottom: 10.5, ends: [962, 211, 978, 194], top: 6.8 }],
    [{ bottom: 15, ends: [921, 184, 959, 190], top: 11 }],
    [{ bottom: 11.5, ends: [959, 182, 989, 186], top: 12 }],
  ],
  // Over the wing, down the hollow of the neck, across the chest.
  neckLine: [
    [480, 262], [674, 262], [680, 288], [694, 292], [698, 334], [724, 408], [745, 420], [797, 448], [836, 456], [876, 460], [916, 471], [955, 450], [995, 427], [1034, 425],
    [1074, 434], [1092, 440], [1112, 396], [1120, 380],
  ],
  wingLine: HALL_WING_LINE,
  wingRight: 690,
  neck: { x: 900, y: 440 },
  chest: { wide: 260, x: 985, y: 600 },
  hips: 560,
  crest: (x) => ease((800 - x) / 200),
  left: { beat: 0.12, holds: (x) => ease((670 - x) / 260), joint: { x: 668, y: 330 }, open: 0.27 },
  // It hangs behind his leg: it ends where the claws begin.
  right: { beat: 0.06, holds: (x, y) => ease((x - 1088 + 118 * ease((y - 500) / 340)) / 110) * (1 - ease((y - 836) / 26)), joint: { x: 1088, y: 500 }, open: 0.13 },
  tail: {
    holds: (x, y) => ease((y - along(HALL_WING_LINE, x) + 10) / 90) * Math.max(ease((700 - x) / 70), ease((y - 950) / 70)),
    joint: { x: 640, y: 800 },
  },
};

export const PHONE_PHOENIX: PhoenixFigure = {
  files: { heads: "/brand/phoenix-bird/sign-in-phone-heads.webp", still: "/brand/phoenix-bird/sign-in-phone.webp" },
  picture: { height: 1420, width: 1050 },
  room: { bottom: 20, left: 170, right: 40, top: 60 },
  eye: { x: 409, y: 217 },
  headBox: { bottom: 500, left: 160, right: 610, top: 0 },
  eyes: [
    [{ bottom: 11.6, ends: [359.3, 207, 383, 226.5], top: 7 }, { bottom: 11, ends: [434.8, 226.5, 457.9, 208.5], top: 6.6 }],
    [{ bottom: 11.2, ends: [376.5, 210.5, 410, 227.5], top: 7.5 }, { bottom: 9, ends: [453, 227, 466.4, 208], top: 5.4 }],
    [{ bottom: 10, ends: [426.3, 214.5, 451.5, 222], top: 6.6 }],
    [{ bottom: 10.3, ends: [443.8, 214, 470.3, 222], top: 6.5 }],
  ],
  neckLine: [
    [160, 386], [300, 386], [306, 404], [320, 412], [340, 411], [351, 395], [370, 388], [388, 392], [426, 394], [445, 386], [464, 384], [483, 394], [502, 384], [521, 389],
    [545, 391], [610, 391],
  ],
  // Both his wings are folded over his sides, so they bend open and nothing behind them has to be drawn.
  wingLine: [[0, -99], [1050, -99]],
  wingRight: 0,
  neck: { x: 410, y: 392 },
  chest: { wide: 200, x: 410, y: 530 },
  hips: 600,
  crest: (x, y) => ease((Math.hypot(x - 410, y - 200) - 70) / 120) * ease((212 - y) / 60),
  // The left wing's low feathers pass behind his claw, and the claw does not move.
  left: { beat: 0.065, holds: (x, y) => ease((300 - 40 * ease((y - 840) / 70) - x) / 200), joint: { x: 290, y: 425 }, open: 0.135 },
  right: { beat: 0.05, holds: (x, y) => ease((x - 535 + 80 * ease((y - 430) / 380)) / 90) * (1 - ease((y - 806) / 40)), joint: { x: 548, y: 415 }, open: 0.12 },
  tail: { holds: (x, y) => ease((y - 850) / 110) * ease((x - 490) / 80), joint: { x: 480, y: 860 } },
};

/** The layer a point of the picture is drawn in. */
export function partOf(figure: PhoenixFigure, x: number, y: number): PhoenixPart {
  if (x > figure.headBox.left && x < figure.headBox.right && y < along(figure.neckLine, x)) return "head";
  return x < figure.wingRight && y < along(figure.wingLine, x) ? "wing" : "body";
}
