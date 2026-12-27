/**
 * What the player has seen since the server last heard from it: the seconds played at normal speed, the seconds played
 * faster, and each play, pause, skip and change of speed. Pure, so the tests play a video without one.
 */
import { mergeSpans, NORMAL_SPEED, spanSeconds, type Span } from "./watching";

type LogEvent = { from: number | null; kind: "play" | "pause" | "skip" | "speed" | "end"; speed: number | null; to: number | null };
export type BeatPayload = { events: LogEvent[]; fast: number; position: number; spans: Span[] };

/** The player tells the time about four times a second. A longer step than this is a jump, never watching. */
const LONGEST_STEP_SECONDS = 3;
/** What the server takes in one beat. */
const MOST_EVENTS = 60;

export class WatchLog {
  private at: number;
  private events: LogEvent[] = [];
  private fast = 0;
  /** The first beat of a part opens it on the server, so that the time it takes is counted from there. */
  private opening: boolean;
  private readonly seconds: number;
  private spans: Span[] = [];

  constructor(input: { at: number; opens: boolean; seconds: number }) {
    this.at = input.at;
    this.opening = input.opens;
    this.seconds = input.seconds;
  }

  get position(): number {
    return this.at;
  }

  /** Played and not saved yet. */
  get unsaved(): readonly Span[] {
    return this.spans;
  }

  private note(event: LogEvent) {
    this.events = [...this.events, event].slice(-MOST_EVENTS);
  }

  /** The player stands here now and nothing was played to get here: where the person stopped last time. */
  moveTo(at: number) {
    this.at = at;
  }

  play(at: number, speed: number) {
    this.at = at;
    this.note({ from: at, kind: "play", speed, to: null });
  }

  tick(at: number, speed: number) {
    const step = at - this.at;
    if (step > 0 && step <= LONGEST_STEP_SECONDS * Math.max(1, speed)) {
      if (speed <= NORMAL_SPEED) this.spans = mergeSpans([...this.spans, [this.at, at]], this.seconds);
      else this.fast += step;
    }
    this.at = at;
  }

  pause(at: number) {
    this.note({ from: at, kind: "pause", speed: null, to: null });
  }

  end(at: number) {
    this.note({ from: at, kind: "end", speed: null, to: null });
  }

  /** From where the person was to where they went, forward or back. Less than a second is the player's own step. */
  seek(from: number, to: number) {
    this.at = to;
    if (Math.abs(to - from) > 1) this.note({ from, kind: "skip", speed: null, to });
  }

  changeSpeed(at: number, speed: number) {
    this.note({ from: at, kind: "speed", speed, to: null });
  }

  /** Everything not sent yet, once. Null when there is nothing to say. */
  take(): BeatPayload | null {
    if (!this.opening && this.events.length === 0 && this.fast === 0 && spanSeconds(this.spans) === 0) return null;
    const payload = { events: this.events, fast: this.fast, position: this.at, spans: this.spans };
    this.opening = false;
    this.events = [];
    this.fast = 0;
    this.spans = [];
    return payload;
  }

  /** It did not arrive: it goes with the next one. */
  putBack(payload: BeatPayload) {
    this.opening = true;
    this.events = [...payload.events, ...this.events].slice(-MOST_EVENTS);
    this.fast += payload.fast;
    this.spans = mergeSpans([...payload.spans, ...this.spans], this.seconds);
  }
}
