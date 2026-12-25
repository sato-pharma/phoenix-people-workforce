// How the sign-in page's phoenix moves (owner, 25 Dec 2026: "i want animations in movement, example the phoenix turns
// his head and looks"). His picture is one flat bird who sits; this file says where each point of it stands at a moment:
// he breathes, his crest and tail stir, his head answers what the person does, and his wings open when the sign-in goes
// through. PURE numbers, the same for both birds: which bird is `living-phoenix-figures.ts`, and the drawing is
// `living-phoenix-canvas.ts`. Pinned by tests/living-phoenix.test.ts.
import { AWAY, ease, type PhoenixFigure, type PhoenixPart, type PhoenixPiece } from "@/lib/ui/living-phoenix-figures";

/**
 * `watching` he turns to the name being typed and leans in · `private` he looks away and shuts his eye while a password is
 * typed · `peek` the password was made visible, so he turns back and looks with both eyes half shut · `refused` he shakes
 * his head at the person · `leaving` the sign-in is going through, and he opens his wings.
 */
export type PhoenixMood = "leaving" | "peek" | "private" | "refused" | "rest" | "watching";

type Aim = {
  /** Breaths a second: opened, his wings beat to the same time. */
  pace: number;
  /** How far his chest rises with a breath, in pixels. */
  depth: number;
  /** The head's bow, downward positive, in radians. */
  bow: number;
  /** How far the head comes forward, in pixels. */
  lean: number;
  /** 0 the eye is open, 1 it is shut. */
  lid: number;
  /** 0 to 1: how far his wings are opened. */
  open: number;
  /** Which of his heads: 0 eye to eye, 3 looking away. */
  turn: number;
};

export const MOODS: Record<PhoenixMood, Aim> = {
  leaving: { bow: -0.1, depth: 9, lean: 0, lid: 0, open: 1, pace: 1.25, turn: AWAY },
  peek: { bow: 0.04, depth: 5, lean: 8, lid: 0.42, open: 0, pace: 0.26, turn: 0 },
  private: { bow: 0.1, depth: 5, lean: -8, lid: 1, open: 0, pace: 0.22, turn: AWAY },
  refused: { bow: 0, depth: 6, lean: 0, lid: 0, open: 0.12, pace: 0.6, turn: 1 },
  rest: { bow: 0, depth: 6, lean: 0, lid: 0, open: 0, pace: 0.26, turn: 0 },
  watching: { bow: 0.1, depth: 5, lean: 16, lid: 0, open: 0, pace: 0.26, turn: AWAY },
};

/** Where the pointer draws his look: how far his head bows to it, and how far he turns from the person to see it. */
export type PhoenixGaze = Pick<Aim, "bow" | "turn">;

/**
 * `wink`, 0 to 1, is how far the second eye is shut on its own. No mood holds it: an eye that stays shut looks like a fault.
 * `met` is how long he has been eye to eye with the person, in seconds, and `glow`, 0 to 1, how bright his eyes burn.
 */
export type PhoenixState = Aim & { glow: number; met: number; mood: PhoenixMood; phase: number; shake: number; swings: Swings; time: number; wink: number };

/** How far a piece hangs from straight down, in radians, positive to the left; and how fast it goes. */
type Swing = { readonly at: number; readonly speed: number };
/** What swings after his head, and how fast the head itself was going: only a change in that sets them off. */
type Swings = { readonly beard: Swing; readonly going: number; readonly hat: Swing };

/** The first moment is the still picture itself, so the living bird takes its place unseen. */
export function stillPhoenix(): PhoenixState {
  return { bow: 0, depth: 0, glow: 0, lean: 0, lid: 0, met: 0, mood: "rest", open: 0, pace: 0, phase: 0, shake: 0, swings: { beard: { at: 0, speed: 0 }, going: 0, hat: { at: 0, speed: 0 } }, time: 0, turn: 0, wink: 0 };
}

/** With nothing to follow he keeps his eyes on the person, and now and then looks to the form and back. */
const GLANCES: readonly (PhoenixGaze & { wink?: true })[] = [
  { bow: 0, turn: 0 }, { bow: 0, turn: 0 }, { bow: 0.05, turn: AWAY }, { bow: 0.02, turn: 0 }, { bow: 0.02, turn: 0, wink: true },
  { bow: -0.04, turn: 0 }, { bow: 0.08, turn: AWAY }, { bow: -0.05, turn: AWAY }, { bow: 0, turn: 0 },
];
const GLANCE_SECONDS = 1.9;
/** Heads a second: the heads between read as one quick turn. */
const TURN_SPEED = 15;
const BLINK_SECONDS = 4.3;

/** 0 open to 1 shut: a blink every few seconds, and every third one doubled. */
export function blinkAt(time: number): number {
  const within = time % BLINK_SECONDS;
  const shut = (from: number) => Math.max(0, 1 - Math.abs(within - from) / 0.09);
  return Math.max(shut(3.1), Math.floor(time / BLINK_SECONDS) % 3 === 2 ? shut(3.4) : 0);
}

const GLOW_SECONDS = 3.2;

/**
 * "when the Phoenix is looking to you, his eyes to glow bright … and go and come" (owner, 25 Dec 2026): from the moment their
 * eyes meet the light wells up, holds, dies down and comes again. 0 dark to 1 bright.
 */
export function glowAt(met: number): number {
  const within = met % GLOW_SECONDS;
  return ease(within / 0.8) * (1 - ease((within - 1.7) / 1.1));
}

/** The bow of his head at a moment, the shake of a refusal in it. */
const tiltOf = ({ bow, shake, time }: Pick<PhoenixState, "bow" | "shake" | "time">) => bow + Math.sin(time * 17) * 0.07 * shake;

/**
 * "When he moves, it moves" (owner, 25 Dec 2026, of Papa Noel's hat): what hangs from his head stays behind when the head sets
 * off, flies on when it stops, and swings itself quiet. `pull` brings it back under the point it hangs from, `drag` tires it,
 * `flung` is what one quarter of a turn of his head gives it, and `most` is as far as it may go.
 */
const HANGS = {
  beard: { drag: 7, flung: 0.3, most: 0.16, pull: 95 },
  hat: { drag: 2.6, flung: 0.95, most: 0.5, pull: 46 },
} as const;
/** From his neck up to where they hang, and from there down to the ball, in pixels. */
const NECK_TO_HAT = 330;
const HAT_TO_BALL = 230;

function swingAfter(before: PhoenixState, now: Omit<PhoenixState, "swings">, step: number): Swings {
  if (step <= 0) return before.swings;
  const going = (now.lean - before.lean + NECK_TO_HAT * (tiltOf(now) - tiltOf(before))) / step;
  const jolt = (going - before.swings.going) / HAT_TO_BALL;
  const next = (piece: "beard" | "hat"): Swing => {
    const { drag, flung, most, pull } = HANGS[piece];
    let { at, speed } = before.swings[piece];
    speed += jolt + flung * (now.turn - before.turn);
    // In short steps, or a slow computer would swing it further than a quick one.
    const parts = Math.ceil(step / 0.017);
    for (let part = 0; part < parts; part += 1) {
      speed -= (pull * at + drag * speed) * (step / parts);
      at += speed * (step / parts);
    }
    return Math.abs(at) > most ? { at: Math.sign(at) * most, speed: 0 } : { at, speed };
  };
  return { beard: next("beard"), going, hat: next("hat") };
}

/**
 * One step of time. Each part follows its mood at its own pace: the head is quick, the wings are heavy. `gaze` is where
 * the pointer is: at rest he looks at what moves, and at the person when nothing does.
 */
export function stepPhoenix(state: PhoenixState, mood: PhoenixMood, seconds: number, gaze: PhoenixGaze | null = null): PhoenixState {
  const step = Math.min(0.1, Math.max(0, seconds));
  const aim = MOODS[mood];
  const time = state.time + step;
  const glance = GLANCES[Math.floor(time / GLANCE_SECONDS) % GLANCES.length];
  const look = mood === "rest" ? (gaze ?? glance) : { bow: 0, turn: 0 };
  const within = time % GLANCE_SECONDS;
  const winks = mood === "rest" && !gaze && glance.wink && within > 0.6 && within < 1;
  const near = (from: number, to: number, speed: number) => from + (to - from) * (1 - Math.exp(-step * speed));
  const pace = near(state.pace, aim.pace, 2.2);
  const met = state.turn < 0.5 ? state.met + step : 0;
  const facing = aim.turn + look.turn + (mood === "refused" ? Math.sin(time * 17) : 0);
  const now = {
    bow: near(state.bow, aim.bow + look.bow, 9),
    depth: near(state.depth, aim.depth, 1.8),
    glow: near(state.glow, glowAt(met), 12),
    lean: near(state.lean, aim.lean, 6),
    lid: near(state.lid, aim.lid, 14),
    met,
    mood,
    open: near(state.open, aim.open, aim.open > state.open ? 3.4 : 2.2),
    pace,
    phase: state.phase + step * pace * Math.PI * 2,
    shake: mood === "refused" && state.mood !== "refused" ? 1 : near(state.shake, 0, 2.6),
    time,
    turn: state.turn + Math.min(TURN_SPEED * step, Math.max(-TURN_SPEED * step, facing - state.turn)),
    wink: near(state.wink, winks ? 1 : 0, 18),
  };
  return { ...now, swings: swingAfter(state, now, step) };
}

/** Which head is worn now, how far each of its eyes is shut, and how bright it burns: a shut eye gives no light. */
export function faceOf(state: PhoenixState): { glow: readonly [number, number]; head: number; lids: readonly [number, number] } {
  const near = Math.max(state.lid, blinkAt(state.time));
  const far = Math.max(near, state.wink);
  return { glow: [state.glow * (1 - near), state.glow * (1 - far)], head: Math.min(AWAY, Math.max(0, Math.round(state.turn))), lids: [near, far] };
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
 * Where each point of one layer stands now: `points` holds x, y pairs, and `into` receives theirs. His feet never move:
 * he stands on the stone. Each part turns round a joint by an angle that grows with the distance from it.
 */
export function posePhoenix(figure: PhoenixFigure, state: PhoenixState, part: PhoenixPart, points: Float32Array, into: Float32Array): void {
  const { chest, left, neck, right, tail } = figure;
  const alive = Math.min(1, state.time / 1.2);
  const breath = Math.sin(state.phase) * state.depth * alive;
  const tilt = tiltOf(state);
  const leftWing = figure.wingRight > 0 ? "wing" : "body";
  for (let at = 0; at < points.length; at += 2) {
    const fromX = points[at];
    const fromY = points[at + 1];
    spot.x = fromX;
    spot.y = fromY;

    if (part === "head") {
      const far = Math.hypot(fromX - neck.x, fromY - neck.y);
      const free = ease((far - 30) / 170) * ease((neck.y - 8 - fromY) / 130);
      turnRound(neck, tilt * free);
      spot.x += state.lean * free;
      const crest = free * figure.crest(fromX, fromY) * alive;
      const ruffle = 1 + state.shake * 2 + state.open * 1.5;
      spot.x += Math.cos(state.time * 2.3 + fromY * 0.03) * 2.6 * crest * ruffle;
      spot.y += Math.sin(state.time * 2.9 + fromX * 0.021) * 5.5 * crest * ruffle;
    }

    if (part === leftWing) {
      const held = left.holds(fromX, fromY);
      const far = Math.hypot(fromX - left.joint.x, fromY - left.joint.y);
      const beat = state.open * (left.open - left.beat * Math.cos(state.phase - far * 0.0016)); // the tips come late, and a wing is soft
      if (held > 0) turnRound(left.joint, (beat + 0.011 * Math.sin(state.phase - 0.7 - far * 0.002) * alive) * held);
    }

    if (part === "body") {
      const held = right.holds(fromX, fromY);
      if (held > 0) turnRound(right.joint, -(state.open * (right.open - right.beat * Math.cos(state.phase - 0.5)) + 0.008 * Math.sin(state.phase - 0.4) * alive) * held);
      const trails = tail.holds(fromX, fromY);
      if (trails > 0) {
        const far = Math.hypot(fromX - tail.joint.x, fromY - tail.joint.y);
        turnRound(tail.joint, (0.011 + 0.012 * state.open) * Math.sin(state.time * 1.15 - far * 0.0046) * ease((far - 60) / 420) * trails * alive);
      }
      const full = 1 - ease(Math.hypot(fromX - chest.x, fromY - chest.y) / chest.wide);
      spot.x += (fromX - chest.x) * 0.0016 * breath * full;
    }

    into[at] = spot.x;
    into[at + 1] = spot.y - breath * (1 - ease((fromY - figure.hips) / 270));
  }
}

/**
 * Where each point of a piece he wears stands: it turns round the point it hangs from, and goes with his head. It hangs from
 * the straight-down of the world, not of his head: when he bows, the ball does not.
 */
export function poseWorn(figure: PhoenixFigure, state: PhoenixState, piece: PhoenixPiece, head: number, points: Float32Array, into: Float32Array): void {
  const { neck } = figure;
  const from = piece.hangs[head];
  const tilt = tiltOf(state);
  const alive = Math.min(1, state.time / 1.2);
  const breath = Math.sin(state.phase) * state.depth * alive;
  const air = piece.swing === "hat" ? 0.03 * Math.sin(state.time * 1.4) + 0.012 * Math.sin(state.time * 3.1) : 0.012 * Math.sin(state.time * 1.1 + 1);
  const angle = state.swings[piece.swing].at + air * alive - tilt * (piece.swing === "hat" ? 1 : 0.4);
  for (let at = 0; at < points.length; at += 2) {
    spot.x = points[at];
    spot.y = points[at + 1];
    const held = piece.holds(spot.x - from.x, spot.y - from.y);
    if (held > 0) turnRound(from, angle * held);
    turnRound(neck, tilt);
    into[at] = spot.x + state.lean;
    into[at + 1] = spot.y - breath;
  }
}
