// How the sign-in page's phoenix moves (owner, 25 Dec 2026: "i want animations in movement, example the phoenix turns
// his head and looks"). His picture is one flat bird; this file says where each point of it stands at a moment: the wings
// beat from the shoulder outward in front of the tail, the tail and the crest trail behind, and the head answers what the
// person does. PURE numbers in the picture's own pixels: the drawing is `living-phoenix-canvas.ts`. Pinned by
// tests/living-phoenix.test.ts.

/** The size the numbers below are measured on. The file itself is larger, for a sharp screen. */
export const PICTURE = { height: 1068, width: 1121 } as const;
/** How far past the picture a beating wing or a rising bird may reach. */
export const ROOM = { bottom: 60, left: 50, right: 90, top: 110 } as const;
/** The eye he follows the pointer with, side on. */
export const EYE = { x: 641, y: 153 } as const;

/**
 * His head was painted five times by the owner, from side on (0, the one in the picture) to eye to eye (4). The other four
 * stand in a row in a file of their own, each on a piece of paper of this size and in this place.
 */
export const HEAD_BOX = { bottom: 306, left: 392, right: 772, top: 34 } as const;
export const HEADS = 5;
type Eye = { bottom: number; ends: readonly [number, number, number, number]; top: number };
/** The eyes of each head: the corners, and how far the lids stand above and below the line between them. */
export const EYES: readonly (readonly Eye[])[] = [
  [{ bottom: 6, ends: [631.3, 151.5, 652.2, 156], top: 5 }],
  [{ bottom: 6.8, ends: [620.8, 150, 644.3, 156], top: 5.3 }],
  [{ bottom: 6.7, ends: [608, 150, 629.7, 156], top: 5.4 }, { bottom: 6.3, ends: [668.4, 155.2, 676.4, 151], top: 4.6 }],
  [{ bottom: 6.6, ends: [589.7, 150, 608.5, 156.8], top: 5.4 }, { bottom: 6.2, ends: [651.8, 156.8, 665.2, 150.5], top: 4.8 }],
  [{ bottom: 6.7, ends: [571.3, 149, 588.2, 157.5], top: 4.7 }, { bottom: 6.7, ends: [632.2, 157.5, 648.8, 149], top: 4.6 }],
];

/** Three layers, back to front: a wing may pass over the tail, and the crest over a wing, without pulling on it. */
export const PARTS = ["tail", "body", "head"] as const;
export type PhoenixPart = (typeof PARTS)[number];
/** Where the tail ends and the wing begins, left to right: the empty paper between them, then the feathers' own edge. */
export const TAIL_LINE = [[0, 420], [100, 420], [180, 446], [220, 453], [260, 468], [300, 470], [360, 483], [400, 478], [440, 470], [575, 452]] as const;
export const TAIL_RIGHT = 575;
/** Where the crest ends and the wing begins, top to bottom: the empty paper between them, down to the neck. */
export const CREST_LINE = [[0, 330], [100, 338], [160, 372], [200, 412], [220, 416], [240, 450], [260, 472], [280, 512], [292, 540]] as const;
export const HEAD_RIGHT = 730;
export const HEAD_FOOT = 290;

const along = (line: readonly (readonly [number, number])[], at: number) => {
  for (let point = 1; point < line.length; point += 1) {
    const [from, low] = line[point - 1];
    const [to, high] = line[point];
    if (at < to) return low + (high - low) * Math.max(0, (at - from) / (to - from));
  }
  return line[line.length - 1][1];
};

/** The layer a point of the picture is drawn in. */
export function partOf(x: number, y: number): PhoenixPart {
  if (y < HEAD_FOOT && x < HEAD_RIGHT && x > along(CREST_LINE, y)) return "head";
  return x < TAIL_RIGHT && y > along(TAIL_LINE, x) ? "tail" : "body";
}

/**
 * `watching` he leans in to the name being typed · `private` he shuts his eye while a password is typed · `peek` the
 * password was made visible, so he turns and looks with both eyes half shut · `refused` he shakes his head at the person ·
 * `leaving` the sign-in is going through.
 */
export type PhoenixMood = "leaving" | "peek" | "private" | "refused" | "rest" | "watching";

type Aim = {
  /** Wing beats a second. */
  beat: number;
  /** How far a wing comes down from where it is painted, in radians: half of the whole beat. */
  reach: number;
  /** The head's turn, downward positive, in radians. */
  bow: number;
  /** How far the head comes forward, in pixels. */
  lean: number;
  /** 0 the eye is open, 1 it is shut. */
  lid: number;
  /** How far the whole bird has risen, in pixels. */
  rise: number;
  /** 0 to 1: how many sparks his wings throw. */
  heat: number;
  /** Which of his five heads: 0 side on, 4 eye to eye. */
  turn: number;
};

export const MOODS: Record<PhoenixMood, Aim> = {
  leaving: { beat: 1.5, bow: -0.14, heat: 1, lean: 8, lid: 0, reach: 0.34, rise: 70, turn: 0 },
  peek: { beat: 0.34, bow: 0.03, heat: 0, lean: 4, lid: 0.42, reach: 0.1, rise: 0, turn: 4 },
  private: { beat: 0.3, bow: 0.3, heat: 0, lean: -10, lid: 1, reach: 0.08, rise: 0, turn: 0 },
  refused: { beat: 0.9, bow: 0, heat: 0.7, lean: 0, lid: 0, reach: 0.2, rise: 0, turn: 3 },
  rest: { beat: 0.4, bow: 0, heat: 0, lean: 0, lid: 0, reach: 0.16, rise: 0, turn: 0 },
  watching: { beat: 0.4, bow: 0.12, heat: 0, lean: 20, lid: 0, reach: 0.12, rise: 0, turn: 0 },
};

/** Where the pointer draws his look: how far his head bows to it, and how far it comes round. */
export type PhoenixGaze = Pick<Aim, "bow" | "turn">;

/** `wink`, 0 to 1, is how far the second eye is shut on its own. No mood holds it: an eye that stays shut looks like a fault. */
export type PhoenixState = Aim & { mood: PhoenixMood; phase: number; shake: number; time: number; wink: number };

/** The first moment is the still picture itself, so the living bird takes its place unseen. */
export function stillPhoenix(): PhoenixState {
  return { beat: 0, bow: 0, heat: 0, lean: 0, lid: 0, mood: "rest", phase: 0, reach: 0, rise: 0, shake: 0, time: 0, turn: 0, wink: 0 };
}

const ease = (part: number) => {
  const at = Math.min(1, Math.max(0, part));
  return at * at * (3 - 2 * at);
};

/** With nothing to follow he looks about in quick turns with rests between, and every so often straight at the person. */
const GLANCES: readonly (PhoenixGaze & { wink?: true })[] = [
  { bow: 0, turn: 0 }, { bow: 0.02, turn: 4 }, { bow: 0, turn: 4 }, { bow: 0.12, turn: 0 }, { bow: -0.08, turn: 0 },
  { bow: 0.05, turn: 2 }, { bow: 0, turn: 4 }, { bow: 0.03, turn: 4, wink: true }, { bow: 0.14, turn: 0 }, { bow: 0, turn: 1 },
];
const GLANCE_SECONDS = 1.5;
/** Heads a second: five painted heads read as one quick turn. */
const TURN_SPEED = 15;
const BLINK_SECONDS = 4.3;

/** 0 open to 1 shut: a blink every few seconds, and every third one doubled. */
export function blinkAt(time: number): number {
  const within = time % BLINK_SECONDS;
  const shut = (from: number) => Math.max(0, 1 - Math.abs(within - from) / 0.09);
  return Math.max(shut(3.6), Math.floor(time / BLINK_SECONDS) % 3 === 2 ? shut(3.9) : 0);
}

/**
 * One step of time. Each part follows its mood at its own pace: the head is quick, the wings are heavy. `gaze` is where
 * the pointer is: at rest he looks at what moves, and glances about when nothing does.
 */
export function stepPhoenix(state: PhoenixState, mood: PhoenixMood, seconds: number, gaze: PhoenixGaze | null = null): PhoenixState {
  const step = Math.min(0.1, Math.max(0, seconds));
  const aim = MOODS[mood];
  const time = state.time + step;
  const glance = GLANCES[Math.floor(time / GLANCE_SECONDS) % GLANCES.length];
  const look = mood === "rest" ? (gaze ?? glance) : { bow: 0, turn: 0 };
  const within = time % GLANCE_SECONDS;
  const winks = mood === "rest" && !gaze && glance.wink && within > 0.45 && within < 0.85;
  const near = (from: number, to: number, pace: number) => from + (to - from) * (1 - Math.exp(-step * pace));
  const beat = near(state.beat, aim.beat, 2.2);
  const facing = aim.turn + look.turn + (mood === "refused" ? Math.sin(time * 17) : 0);
  return {
    beat,
    bow: near(state.bow, aim.bow + look.bow, 9),
    heat: near(state.heat, aim.heat, 2),
    lean: near(state.lean, aim.lean, 6),
    lid: near(state.lid, aim.lid, 14),
    mood,
    phase: state.phase + step * beat * Math.PI * 2,
    reach: near(state.reach, aim.reach, 1.8),
    rise: near(state.rise, aim.rise, 2.4),
    shake: mood === "refused" && state.mood !== "refused" ? 1 : near(state.shake, 0, 2.6),
    time,
    turn: state.turn + Math.min(TURN_SPEED * step, Math.max(-TURN_SPEED * step, facing - state.turn)),
    wink: near(state.wink, winks ? 1 : 0, 18),
  };
}

/** Which head is worn now, and how far each of its eyes is shut. */
export function faceOf(state: PhoenixState): { head: number; lids: readonly [number, number] } {
  const lid = Math.max(state.lid, blinkAt(state.time));
  return { head: Math.min(HEADS - 1, Math.max(0, Math.round(state.turn))), lids: [lid, Math.max(lid, state.wink)] };
}

const LEFT_SHOULDER = { x: 560, y: 310 } as const;
const RIGHT_SHOULDER = { x: 715, y: 305 } as const;
const TAIL_ROOT = { x: 575, y: 455 } as const;
const NECK = { x: 612, y: 288 } as const;

/** How far down the wing stands at a distance from the shoulder. The tip follows late, which is what makes a wing soft. */
function wingAngle(state: PhoenixState, far: number): number {
  const late = state.phase - far * 0.0023;
  const beat = 1 - Math.cos(late + 0.3 * Math.sin(late)); // down quicker than up
  const flutter = 0.014 * Math.sin(state.time * 7.3 - far * 0.021) * ease((far - 260) / 240) * Math.min(1, state.reach * 9);
  return state.reach * beat + flutter;
}

/** The point being placed. One object for all of them: thousands a frame, and an old tablet pays for each new one. */
const spot = { x: 0, y: 0 };

function turnRound(joint: { x: number; y: number }, angle: number): void {
  const dx = spot.x - joint.x;
  const dy = spot.y - joint.y;
  spot.x = joint.x + dx * Math.cos(angle) - dy * Math.sin(angle);
  spot.y = joint.y + dx * Math.sin(angle) + dy * Math.cos(angle);
}

/**
 * Where each point of one layer stands now: `points` holds x, y pairs, and `into` receives theirs. Wing, tail and head
 * each turn round a joint by an angle that grows with the distance from it, and such a turn can never fold the picture.
 */
export function posePhoenix(state: PhoenixState, part: PhoenixPart, points: Float32Array, into: Float32Array): void {
  const alive = Math.min(1, state.time / 1.2);
  const body = -Math.sin(state.phase) * 7 * alive - state.rise;
  const tilt = state.bow + Math.sin(state.time * 17) * 0.07 * state.shake;
  for (let at = 0; at < points.length; at += 2) {
    const fromX = points[at];
    const fromY = points[at + 1];
    spot.x = fromX;
    spot.y = fromY;

    if (part === "body") {
      const left = LEFT_SHOULDER.x - fromX;
      const right = fromX - RIGHT_SHOULDER.x;
      if (left > 0) turnRound(LEFT_SHOULDER, -wingAngle(state, Math.hypot(left, fromY - LEFT_SHOULDER.y)) * ease(left / 240));
      if (right > 0) turnRound(RIGHT_SHOULDER, wingAngle(state, Math.hypot(right, fromY - RIGHT_SHOULDER.y)) * ease(right / 240));
      const feet = ease((fromY - 480) / 110) * ease((fromX - 540) / 40) * (1 - ease((fromX - 700) / 60)) * alive;
      spot.x += Math.sin(state.phase * 0.5) * 5 * feet;
      spot.y += (Math.cos(state.phase) * 2.5 + state.rise * 0.12) * feet;
    }

    if (part === "tail") {
      const far = Math.hypot(fromX - TAIL_ROOT.x, fromY - TAIL_ROOT.y);
      const sway = 0.06 * Math.sin(state.phase * 0.5 - far * 0.0042) + 0.022 * Math.sin(state.time * 1.9 - far * 0.011);
      turnRound(TAIL_ROOT, (sway - state.rise * 0.0011) * ease((far - 90) / 380) * alive);
    }

    if (part === "head") {
      const far = Math.hypot(fromX - NECK.x, fromY - NECK.y);
      const free = ease((far - 26) / 110) * ease((HEAD_FOOT - fromY) / 62);
      turnRound(NECK, tilt * free);
      spot.x += state.lean * free;
      const crest = free * ease((590 - fromX) / 130) * alive;
      const ruffle = 1 + state.shake * 2 + state.heat * 0.5;
      spot.x += Math.cos(state.time * 4.6 + fromY * 0.045) * 1.8 * crest * ruffle;
      spot.y += Math.sin(state.time * 5.6 + fromX * 0.032) * 3.4 * crest * ruffle;
    }

    into[at] = spot.x;
    into[at + 1] = spot.y + body;
  }
}
