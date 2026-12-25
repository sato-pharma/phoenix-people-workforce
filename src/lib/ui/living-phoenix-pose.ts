// How the sign-in page's phoenix moves (owner, 25 Dec 2026: "i want animations in movement, example the phoenix turns
// his head and looks"). His picture is one flat bird; this file says where each point of it stands at a moment, so the
// wings bend from the shoulder outward, the tail and the crest trail behind, and the head answers what the person does.
// PURE numbers in the picture's own pixels: the drawing is `living-phoenix-canvas.ts`. Pinned by tests/living-phoenix.test.ts.

/** The picture's own size; every number below is a place on it. */
export const PICTURE = { height: 811, width: 1474 } as const;
/** How far past the picture a beating wing may reach. */
export const ROOM = { bottom: 70, left: 60, right: 60, top: 200 } as const;
/** The eye, and how far its lid has to travel. */
export const EYE = { high: 9.5, wide: 12.5, x: 779, y: 109 } as const;

/**
 * `watching` he leans in to the name being typed · `private` he shuts his eye while a password is typed · `peek` the
 * password was made visible, so he looks · `refused` he shakes his head · `leaving` the sign-in is going through.
 */
export type PhoenixMood = "leaving" | "peek" | "private" | "refused" | "rest" | "watching";

type Aim = {
  /** Wing beats a second. */
  beat: number;
  /** How far a wing bends, in radians. */
  reach: number;
  /** The head's turn, downward positive, in radians. */
  bow: number;
  /** How far the head comes forward, in pixels. */
  lean: number;
  /** 0 the eye is open, 1 it is shut. */
  lid: number;
  /** How far the whole bird has risen, in pixels. */
  rise: number;
  /** 0 to 1: the light that runs along the feathers. */
  heat: number;
  /** 0 in profile, 1 the face brought round towards us: the beak shortens as it comes. */
  turn: number;
};

export const MOODS: Record<PhoenixMood, Aim> = {
  leaving: { beat: 1.45, bow: -0.16, heat: 1, lean: 8, lid: 0, reach: 0.4, rise: 52, turn: 0 },
  peek: { beat: 0.36, bow: 0.02, heat: 0.4, lean: 18, lid: 0.45, reach: 0.12, rise: 0, turn: 0.5 },
  private: { beat: 0.32, bow: 0.34, heat: 0.2, lean: -14, lid: 1, reach: 0.1, rise: 0, turn: 0 },
  refused: { beat: 0.9, bow: 0, heat: 0.8, lean: 0, lid: 0, reach: 0.24, rise: 0, turn: 0 },
  rest: { beat: 0.42, bow: 0, heat: 0.4, lean: 0, lid: 0, reach: 0.21, rise: 0, turn: 0 },
  watching: { beat: 0.42, bow: 0.13, heat: 0.45, lean: 22, lid: 0, reach: 0.15, rise: 0, turn: 0 },
};

export type PhoenixState = Aim & { mood: PhoenixMood; phase: number; shake: number; time: number };

/** The first moment is the still picture itself, so the living bird takes its place unseen. */
export function stillPhoenix(): PhoenixState {
  return { beat: 0, bow: 0, heat: 0, lean: 0, lid: 0, mood: "rest", phase: 0, reach: 0, rise: 0, shake: 0, time: 0, turn: 0 };
}

const ease = (part: number) => {
  const at = Math.min(1, Math.max(0, part));
  return at * at * (3 - 2 * at);
};

/** A bird looks about in quick turns with rests between them, never in a slow swing. */
const GLANCES = [
  { bow: 0, turn: 0 }, { bow: 0.12, turn: 0.1 }, { bow: 0.12, turn: 0.75 }, { bow: -0.09, turn: 0 }, { bow: 0.02, turn: 0 },
  { bow: 0.17, turn: 0.5 }, { bow: -0.03, turn: 1 }, { bow: -0.12, turn: 0.15 }, { bow: 0.05, turn: 0 },
] as const;
const STILL = { bow: 0, turn: 0 } as const;
const GLANCE_SECONDS = 1.5;
const BLINK_SECONDS = 4.3;

/** 0 open to 1 shut: a blink every few seconds, and every third one doubled. */
export function blinkAt(time: number): number {
  const within = time % BLINK_SECONDS;
  const shut = (from: number) => Math.max(0, 1 - Math.abs(within - from) / 0.09);
  return Math.max(shut(3.6), Math.floor(time / BLINK_SECONDS) % 3 === 2 ? shut(3.9) : 0);
}

/** One step of time. Each part follows its mood at its own pace: the head is quick, the wings are heavy. */
export function stepPhoenix(state: PhoenixState, mood: PhoenixMood, seconds: number): PhoenixState {
  const step = Math.min(0.1, Math.max(0, seconds));
  const aim = MOODS[mood];
  const time = state.time + step;
  const glance = mood === "rest" ? GLANCES[Math.floor(time / GLANCE_SECONDS) % GLANCES.length] : STILL;
  const near = (from: number, to: number, pace: number) => from + (to - from) * (1 - Math.exp(-step * pace));
  const beat = near(state.beat, aim.beat, 2.2);
  return {
    beat,
    bow: near(state.bow, aim.bow + glance.bow, 9),
    heat: near(state.heat, aim.heat, 2),
    lean: near(state.lean, aim.lean, 6),
    lid: near(state.lid, aim.lid, 14),
    mood,
    phase: state.phase + step * beat * Math.PI * 2,
    reach: near(state.reach, aim.reach, 1.8),
    rise: near(state.rise, aim.rise, 2.4),
    shake: mood === "refused" && state.mood !== "refused" ? 1 : near(state.shake, 0, 2.6),
    time,
    turn: near(state.turn, aim.turn + glance.turn, 8),
  };
}

const CENTRE = 742;
const SHOULDER = 95;
const SPAN = 650;
const WING_LINE = 255;
const NECK = { x: 752, y: 236 } as const;
/** The line the head turns round: the beak lies to its right, the crest to its left. */
const SKULL = 732;
const JOINTS = 26;

/** The wing's own line, joint by joint from the shoulder: how far out, how far down, and the way it points there. */
function wingLine(state: PhoenixState): { down: Float32Array; out: Float32Array; turn: Float32Array } {
  const out = new Float32Array(JOINTS + 1);
  const down = new Float32Array(JOINTS + 1);
  const turn = new Float32Array(JOINTS + 1);
  const length = SPAN / JOINTS;
  for (let joint = 0; joint <= JOINTS; joint += 1) {
    const along = joint / JOINTS;
    const late = state.phase - along * 1.15; // the tip follows the shoulder, which is what makes a wing soft
    const beat = Math.sin(late) + 0.2 * Math.sin(2 * late + 0.6) - 0.2 * Math.sin(0.6) * Math.exp(-state.time * 2);
    const flutter = 0.018 * Math.sin(state.time * 7.3 - along * 9) * ease((along - 0.5) * 2) * Math.min(1, state.reach * 9);
    turn[joint] = state.reach * beat * ease(along * 2.6) + flutter;
    if (joint > 0) {
      const middle = (turn[joint] + turn[joint - 1]) / 2;
      out[joint] = out[joint - 1] + Math.cos(middle) * length;
      down[joint] = down[joint - 1] + Math.sin(middle) * length;
    }
  }
  return { down, out, turn };
}

/** Where each point of the picture stands now: `points` holds x, y pairs, and `into` receives theirs. */
export function posePhoenix(state: PhoenixState, points: Float32Array, into: Float32Array): void {
  const wing = wingLine(state);
  const alive = Math.min(1, state.time / 1.2);
  const body = -Math.sin(state.phase) * 7 * alive - state.rise;
  const turnHead = state.bow + Math.sin(state.time * 27) * 0.19 * state.shake;
  for (let at = 0; at < points.length; at += 2) {
    let x = points[at];
    let y = points[at + 1];
    const side = x < CENTRE ? -1 : 1;
    const across = Math.abs(x - CENTRE);
    const tail = ease((y - 430) / 370) * (1 - ease((across - 190) / 170));

    const past = across - SHOULDER;
    if (past > 0 && tail < 1) {
      const joint = Math.min(JOINTS - 0.001, (past / SPAN) * JOINTS);
      const from = Math.floor(joint);
      const part = joint - from;
      const mix = (line: Float32Array) => line[from] + (line[from + 1] - line[from]) * part;
      const turn = mix(wing.turn);
      const below = Math.min(240, y - WING_LINE); // a wing's own depth: the empty paper under it must not fold
      const hold = 1 - tail;
      x += side * (mix(wing.out) - past - Math.sin(turn) * below) * hold;
      y += (mix(wing.down) + (Math.cos(turn) - 1) * below) * hold;
    }

    const head = ease((238 - points[at + 1]) / 120) * (1 - ease((across - 150) / 80));
    if (head > 0) {
      const angle = turnHead * head;
      const face = x - SKULL;
      x = SKULL + face * (1 - (face > 0 ? 0.2 : 0.07) * state.turn * head);
      const dx = x - NECK.x;
      const dy = y - NECK.y;
      x = NECK.x + dx * Math.cos(angle) - dy * Math.sin(angle) + state.lean * head;
      y = NECK.y + dx * Math.sin(angle) + dy * Math.cos(angle);
      const crest = head * ease((712 - points[at]) / 100) * alive;
      const ruffle = 1 + state.shake * 2.4 + state.heat * 0.6;
      x += Math.cos(state.time * 5.1 + points[at + 1] * 0.05) * 2.2 * crest * ruffle;
      y += Math.sin(state.time * 6.3 + points[at] * 0.035) * 4 * crest * ruffle;
    }

    if (tail > 0) {
      x += Math.sin(state.phase * 0.5 - tail * 2.4) * 30 * tail * alive;
      y += (Math.cos(state.phase - 1) * 9 + state.rise * 0.35) * tail * alive;
    }

    into[at] = x;
    into[at + 1] = y + body;
  }
}
