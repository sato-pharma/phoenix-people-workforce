// When the page server freezes, this says which code was holding it.
//
// 🔴 WHY (31 Dec 2026, "fix the 113 shorter freezes"). The process-health line says THAT the server froze, never what
// held it: "Server froze for 1.4 s while no background job ran". Of 171 freezes in three days about 70 could be traced,
// by profiling the pages that were open and matching times; the other 100 left nothing to go on. From here on a freeze
// names itself.
//
// HOW. The page thread adds one to a shared counter ten times a second. A second thread watches the counter. When it
// has not moved for FREEZE_RECORD_AFTER_MS the watcher attaches V8's own sampling profiler to the page thread for at
// most FREEZE_RECORD_FOR_MS, detaches, and hands back one summary: the functions that were running and a few words of
// each one's code, because production's function names are one letter long.
//
// 🔴 ATTACHED ONLY DURING A FREEZE. Nothing is attached the rest of the time: an attached session makes Node wait for it
// at shutdown. No port is opened and nobody outside can reach it. The watcher thread gets NO environment (`env: {}`), so
// no key reaches it, and what it reports is code and milliseconds, never a request, a row or a name.
//
// A freeze that is ONE native step (a huge JSON.parse) cannot be interrupted, so the reading starts as it ends and says
// so (`missedMs`): what ran next is usually its caller.
//
// Page server only, production only. `PHOENIX_FREEZE_RECORDER=off` switches it off without a release.
// Read them back: `railway logs … | grep server_freeze_reading`.

import { Worker } from "node:worker_threads";

import { logInfo, logWarning } from "@/lib/observability/log";
import { resolveProcessRole } from "@/lib/platform/process-role";

/** Under the 1 s the freeze alarm counts from, so a freeze it reports has been read while it lasted. */
export const FREEZE_RECORD_AFTER_MS = 600;
export const FREEZE_RECORD_FOR_MS = 1_000;
/** One reading a minute at most, and this many an hour: a server in trouble is not made to explain itself all day. */
export const FREEZE_RECORD_GAP_MS = 60_000;
export const FREEZE_RECORDS_PER_HOUR = 20;
const BEAT_MS = 100;

export type FreezeFrame = {
  /** The function's own name, one letter in production. */
  name: string;
  /** The file it is in, and where the function starts. */
  at: string;
  /** Milliseconds of the reading spent in it, or under it. */
  ms: number;
  /** A few words of its code, to find it by. */
  code?: string;
};

export type FreezeReading = {
  /** How long the page thread had been held when the reading was asked for. */
  heldMs: number;
  /** How long it was held after that before the reading could begin: a native step that cannot be interrupted. */
  missedMs: number;
  readMs: number;
  /** Phoenix's own functions the time went under, outermost first. */
  path: FreezeFrame[];
  /** Where the time went itself, heaviest first. */
  self: FreezeFrame[];
};

/**
 * The watcher, as text: it runs in a thread of its own with no build, no import of ours and no environment. Plain
 * JavaScript, so the bundler has nothing to resolve and the standalone image nothing to trace.
 */
export const FREEZE_WATCHER_SOURCE = `
const { parentPort, workerData } = require("node:worker_threads");
const { readFileSync } = require("node:fs");
const { fileURLToPath } = require("node:url");
const inspector = require("node:inspector");
const { afterMs, beatMs, beats, forMs, gapMs, perHour } = workerData;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
// One file at a time and none kept: production's files are megabytes on a line.
const codeOf = (frame) => {
  if (!frame.url || frame.url.startsWith("node:")) return undefined;
  try {
    const text = readFileSync(frame.url.startsWith("file:") ? fileURLToPath(frame.url) : frame.url, "utf8");
    let line = 0;
    for (let past = 0; past < frame.lineNumber; past += 1) {
      line = text.indexOf("\\n", line) + 1;
      if (line === 0) return undefined;
    }
    const at = line + frame.columnNumber;
    return text.slice(Math.max(line, at - 30), at + 130).split("\\n")[0].trim();
  } catch {
    return undefined;
  }
};
const describe = (frame, ms) => ({
  name: frame.functionName || "(no name)",
  at: frame.url ? frame.url.replace(/^.*?(\\.next\\/server\\/|node_modules\\/|src\\/|tests\\/)/, "$1").slice(-110) + ":" + (frame.lineNumber + 1) + ":" + (frame.columnNumber + 1) : "",
  ms: Math.round(ms),
  code: codeOf(frame),
});
const isOurs = (frame) => Boolean(frame.url) && !frame.url.startsWith("node:") && !/node_modules/.test(frame.url);
function summarize(profile) {
  const nodes = new Map(profile.nodes.map((node) => [node.id, { node, own: 0, total: 0, parent: null }]));
  for (const { node } of nodes.values()) for (const child of node.children || []) nodes.get(child).parent = node.id;
  profile.samples.forEach((id, index) => { nodes.get(id).own += Math.max(0, profile.timeDeltas[index] || 0) / 1000; });
  // A child always comes after its parent in V8's list, so one pass from the end adds every subtree up.
  for (const node of [...profile.nodes].reverse()) {
    const entry = nodes.get(node.id);
    entry.total += entry.own;
    if (entry.parent !== null) nodes.get(entry.parent).total += entry.total;
  }
  const path = [];
  for (let at = nodes.get(profile.nodes[0].id); at; ) {
    if (isOurs(at.node.callFrame)) path.push(describe(at.node.callFrame, at.total));
    at = (at.node.children || []).map((id) => nodes.get(id)).sort((a, b) => b.total - a.total)[0];
    if (at && at.total < 20) break;
  }
  const own = new Map();
  for (const { node, own: ms } of nodes.values()) {
    const key = node.callFrame.url + ":" + node.callFrame.lineNumber + ":" + node.callFrame.columnNumber + ":" + node.callFrame.functionName;
    const held = own.get(key) || { frame: node.callFrame, ms: 0 };
    held.ms += ms;
    own.set(key, held);
  }
  const self = [...own.values()].filter((entry) => entry.ms >= 20 && entry.frame.functionName !== "(root)").sort((a, b) => b.ms - a.ms).slice(0, 6);
  return { path: path.slice(-8), self: self.map((entry) => describe(entry.frame, entry.ms)) };
}
async function read(heldMs, seen) {
  const session = new inspector.Session();
  session.connectToMainThread();
  const post = (method, params) => new Promise((resolve, reject) => {
    session.post(method, params, (error, result) => (error ? reject(new Error(method + ": " + (error.message || error.code))) : resolve(result)));
  });
  try {
    const asked = performance.now();
    await post("Profiler.enable");
    await post("Profiler.setSamplingInterval", { interval: 4000 });
    await post("Profiler.start");
    const began = performance.now();
    while (Atomics.load(beats, 0) === seen && performance.now() - began < forMs) await sleep(25);
    const { profile } = await post("Profiler.stop");
    await post("Profiler.disable");
    return { heldMs: Math.round(heldMs), missedMs: Math.round(began - asked), readMs: Math.round(performance.now() - began), ...summarize(profile) };
  } finally {
    session.disconnect();
  }
}
// Waiting for the page thread's answer does not count as work: without this the watcher would end while it waits.
setInterval(() => {}, 60000);
(async () => {
  let seen = Atomics.load(beats, 0);
  let since = performance.now();
  let last = -Infinity;
  let times = [];
  for (;;) {
    const slept = performance.now();
    await sleep(beatMs);
    const now = performance.now();
    const beat = Atomics.load(beats, 0);
    // The watcher itself was held: the whole machine was, so it cannot tell a freeze from a pause.
    if (beat !== seen || beat === 0 || now - slept > beatMs * 4) { seen = beat; since = now; continue; }
    if (now - since < afterMs || now - last < gapMs) continue;
    times = times.filter((time) => now - time < 3600000);
    if (times.length >= perHour) continue;
    last = now;
    times.push(now);
    try { parentPort.postMessage({ reading: await read(now - since, seen) }); }
    catch (error) { parentPort.postMessage({ failed: String((error && error.message) || error).slice(0, 200) }); }
    seen = Atomics.load(beats, 0);
    since = performance.now();
  }
})();
`;

type Options = {
  afterMs?: number;
  forMs?: number;
  gapMs?: number;
  onFailure?: (reason: string) => void;
  onReading?: (reading: FreezeReading) => void;
};

/** Starts watching this thread. Answers how to stop. The server never stops it; a test does. */
export function watchForFreezes(options: Options = {}): { stop: () => Promise<void> } {
  const beats = new Int32Array(new SharedArrayBuffer(Int32Array.BYTES_PER_ELEMENT));
  const timer = setInterval(() => Atomics.add(beats, 0, 1), BEAT_MS);
  timer.unref();
  const report = options.onReading ?? logFreezeReading;
  const failed = options.onFailure ?? ((reason: string) => logWarning("A freeze could not be read", { context: { reason }, labels: { event: "server_freeze_reading_failed" } }));
  const worker = new Worker(FREEZE_WATCHER_SOURCE, {
    env: {},
    eval: true,
    // The server is started with `--import serve-compressed-page-files.mjs`, which is not the watcher's business.
    execArgv: [],
    name: "freeze-recorder",
    resourceLimits: { maxOldGenerationSizeMb: 128 },
    workerData: {
      afterMs: options.afterMs ?? FREEZE_RECORD_AFTER_MS,
      beatMs: BEAT_MS,
      beats,
      forMs: options.forMs ?? FREEZE_RECORD_FOR_MS,
      gapMs: options.gapMs ?? FREEZE_RECORD_GAP_MS,
      perHour: FREEZE_RECORDS_PER_HOUR,
    },
  });
  worker.unref();
  worker.on("message", (message: { failed?: string; reading?: FreezeReading }) => {
    if (message.reading) report(message.reading);
    else failed(message.failed ?? "no reason given");
  });
  // Without a listener an error in the watcher would end the server.
  worker.on("error", (error) => failed(error instanceof Error ? error.message : String(error)));
  let stopping = false;
  worker.on("exit", () => {
    clearInterval(timer);
    if (!stopping) failed("the watcher ended");
  });
  return {
    stop: async () => {
      stopping = true;
      await worker.terminate();
    },
  };
}

function logFreezeReading(reading: FreezeReading): void {
  logInfo("What the page server was doing when it froze", { context: { ...reading }, labels: { event: "server_freeze_reading" } });
}

/** Why this process keeps no recorder, or null when it should. Pure. */
export function freezeRecorderRefusal(env: { NODE_ENV?: string; PHOENIX_FREEZE_RECORDER?: string; PHOENIX_PROCESS_ROLE?: string }): string | null {
  if (env.NODE_ENV !== "production") return "not a production build";
  if (env.PHOENIX_FREEZE_RECORDER?.trim().toLowerCase() === "off") return "switched off by PHOENIX_FREEZE_RECORDER";
  const role = resolveProcessRole(env.PHOENIX_PROCESS_ROLE);
  // A freeze anywhere else makes no page wait.
  return role === "web" || role === "all" ? null : `the ${role} service answers no page`;
}

let started = false;

/** Starts the recorder in this process, once. */
export function startFreezeRecorder(): { reason?: string; started: boolean } {
  if (started) return { reason: "already running", started: false };
  const refusal = freezeRecorderRefusal({
    NODE_ENV: process.env.NODE_ENV,
    PHOENIX_FREEZE_RECORDER: process.env.PHOENIX_FREEZE_RECORDER,
    PHOENIX_PROCESS_ROLE: process.env.PHOENIX_PROCESS_ROLE,
  });
  if (refusal) return { reason: refusal, started: false };
  started = true;
  watchForFreezes();
  return { started: true };
}
