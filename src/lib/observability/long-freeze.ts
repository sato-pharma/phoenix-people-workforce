// Which freezes of the page server the owner is told about, and in what words (owner, 31 Dec 2026: "Add the alert").
// The sending is long-freeze-alert.ts; process-health.ts asks once a minute.
//
// WHY A SECOND MESSAGE BESIDE THE NEW-ERROR ONE. That one is sent once for each culprit, ever, and the page server runs no
// background job, so every freeze of it has had the same culprit since the first: "no background job". He had been told
// once, and the 113 that followed were found by asking. A long freeze is now told every time.
//
// 🔴 ONLY WHAT A PERSON FELT. A new server loads for up to half a minute before Railway sends it anybody, and on a full
// machine one step of that can hold it for two seconds. About 40 releases a day would each be a false alarm, so the
// counting starts when the server first says it is ready (start-up-hold.ts).
//
// 🔴 ONE MESSAGE IN TEN MINUTES, AND NONE IS DROPPED. The freezes in between wait and go together in the next one.

import { stableEnGbFormatter } from "@/lib/format/cairo-datetime";

/** Two seconds: a page visibly hangs. It is also the length from which the recorder always takes a reading. */
export const LONG_FREEZE_MS = 2_000;
export const LONG_FREEZE_GAP_MS = 10 * 60_000;
/** One a minute at most, so this is over three hours in which nothing could be sent. */
const KEPT_AT_MOST = 200;

export type FreezeCause = "machine" | "phoenix" | "unread";
export type LongFreeze = { at: number; cause: FreezeCause; ms: number };

/** The part of the recorder's reading that says whose freeze it was (freeze-recorder.ts). */
export type FreezeShare = { heldMs: number; missedMs: number; readMs: number; waitedMs: number | null };

const readFor = (share: FreezeShare) => share.heldMs + share.missedMs + share.readMs;

/** Railway's machine when the page thread spent at least half of what was read waiting for a processor. */
export function freezeCause(share: FreezeShare | null): FreezeCause {
  if (!share || share.waitedMs === null) return "unread";
  return share.waitedMs * 2 >= readFor(share) ? "machine" : "phoenix";
}

// Held on `globalThis`, like running-jobs.ts, so the recorder and the minute's line meet however the build bundles them.
const READINGS_KEY = Symbol.for("phoenix.freezeReadings");
type Reading = { at: number; share: FreezeShare };

function readings(): Reading[] {
  const holder = globalThis as unknown as Record<symbol, Reading[] | undefined>;
  return (holder[READINGS_KEY] ??= []);
}

export function rememberFreezeReading(share: FreezeShare, at: number = Date.now()): void {
  const kept = readings();
  kept.push({ at, share });
  if (kept.length > 20) kept.shift();
}

/** The longest freeze read since the last time this was asked, and nothing of it is kept. */
export function takeLongestFreezeReading(): Reading | null {
  return readings()
    .splice(0)
    .reduce<Reading | null>((longest, one) => (longest && readFor(longest.share) >= readFor(one.share) ? longest : one), null);
}

export type LongFreezeWatch = { lastSentAt: number | null; waiting: LongFreeze[] };

export function createLongFreezeWatch(): LongFreezeWatch {
  return { lastSentAt: null, waiting: [] };
}

/** This minute's long freeze, or null for a quiet minute. Answers what to send now, or null when nothing is due yet. */
export function longFreezesDue(watch: LongFreezeWatch, freeze: LongFreeze | null, nowMs: number): LongFreeze[] | null {
  if (freeze && watch.waiting.length < KEPT_AT_MOST) watch.waiting.push(freeze);
  if (watch.waiting.length === 0) return null;
  if (watch.lastSentAt !== null && nowMs - watch.lastSentAt < LONG_FREEZE_GAP_MS) return null;
  watch.lastSentAt = nowMs;
  return watch.waiting.splice(0);
}

/** A message that could not be sent goes back, to go with the next one. */
export function keepForNextMessage(watch: LongFreezeWatch, freezes: LongFreeze[]): void {
  watch.waiting = [...freezes, ...watch.waiting].slice(0, KEPT_AT_MOST);
}

const seconds = (ms: number) => `${(Math.round(ms / 100) / 10).toFixed(1)} seconds`;
const cairoClock = stableEnGbFormatter({ hour: "2-digit", minute: "2-digit", timeZone: "Africa/Cairo" });
const clock = (at: number) => cairoClock.format(new Date(at));

const WHY: Record<FreezeCause, string> = {
  machine: "Why: Railway's machine was full, and Phoenix was waiting for its turn.",
  phoenix: "Why: Phoenix's own work. The server log names the code.",
  unread: "Why: not known. The server log has the minute.",
};

/**
 * Plain sentences behind a dot: Telegram's own shape for this module is one block that starts "Module: System"
 * (telegramMessageFor, cleanTelegramText), so a line break would be lost and the first word would run into it.
 */
export function longFreezeText(freezes: LongFreeze[]): { message: string; title: string } {
  const longest = freezes.reduce((worst, one) => (one.ms > worst.ms ? one : worst));
  if (freezes.length === 1) {
    return { message: `· Every open page waited, at ${clock(longest.at)}. ${WHY[longest.cause]}`, title: `Phoenix froze for ${seconds(longest.ms)}` };
  }
  return {
    message: `· Every open page waited, ${freezes.length} times between ${clock(freezes[0].at)} and ${clock(freezes[freezes.length - 1].at)}. The longest was ${seconds(longest.ms)}, at ${clock(longest.at)}. ${WHY[longest.cause]}`,
    title: `Phoenix froze ${freezes.length} times`,
  };
}
