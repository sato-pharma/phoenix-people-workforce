// When the page server freezes, this says which code was holding it.
//
// 🔴 WHY (31 Dec 2026, "fix the 113 shorter freezes"). The process-health line says THAT the server froze, never what
// held it: "Server froze for 1.4 s while no background job ran". Of 171 freezes in three days about 70 could be traced,
// by profiling the pages that were open and matching times; the other 100 left nothing to go on. From here on a freeze
// names itself.
//
// HOW. The page thread adds one to a shared counter ten times a second. A second thread watches the counter. When it
// has not moved for FREEZE_RECORD_AFTER_MS the watcher asks the page thread for its own list of open calls, 40 times a
// second for at most FREEZE_RECORD_FOR_MS, lets go, and hands back one summary: the functions that were running and a few
// words of the code each was at, because production's function names are one letter long.
//
// 🔴 NEVER V8's PROFILER HERE. Starting it holds the very thread it is about to read while it lists every function the
// process has compiled: 0.07 s in a small process, 1.4 s with 60,000 functions, so it would double the freeze it came to
// explain. And it cannot name a loop V8 had already compiled in place, only its caller. One list of open calls costs
// half a millisecond in either process and is exact (measured 31 Dec 2026).
//
// 🔴 ATTACHED ONLY DURING A FREEZE. Nothing is attached the rest of the time: an attached session makes Node wait for it
// at shutdown. No port is opened and nobody outside can reach it. The watcher thread gets NO environment (`env: {}`), so
// no key reaches it, and what it reports is code and milliseconds, never a request, a row or a name. The one line it runs
// on the page thread (FREEZE_STACK_EXPRESSION) is fixed text that reads the call list and leaves nothing behind.
//
// A freeze that is ONE native step (a huge JSON.parse) cannot be interrupted, so the reading starts as it ends and says
// so (`missedMs`): what ran next is usually its caller.
//
// `waitedMs` is how much of the freeze the page thread was ready to run but Railway's machine gave it no processor
// (processor-share.ts): that part is the machine's, not the code's the reading names.
//
// Page server only, production only. `PHOENIX_FREEZE_RECORDER=off` switches it off without a release.
// Read them back: `railway logs … | grep server_freeze_reading`.

import { Worker } from "node:worker_threads";

import { logInfo, logWarning } from "@/lib/observability/log";
import { rememberFreezeReading } from "@/lib/observability/long-freeze";
import { PROCESSOR_SHARE_FILE } from "@/lib/observability/processor-share";
import { resolveProcessRole } from "@/lib/platform/process-role";

/** Under the 1 s the freeze alarm counts from, so a freeze it reports has been read while it lasted. */
export const FREEZE_RECORD_AFTER_MS = 600;
export const FREEZE_RECORD_FOR_MS = 1_000;
/** One reading a minute at most, and this many an hour: a server in trouble is not made to explain itself all day. */
export const FREEZE_RECORD_GAP_MS = 60_000;
/**
 * A freeze this long is read whatever was read a moment ago. On the first morning (31 Dec 2026) a 0.8 s freeze took the
 * minute's reading, and the 4.6 s one that came ten seconds later, the longest of the day, left nothing to go on.
 */
export const FREEZE_ALWAYS_READ_AFTER_MS = 2_000;
export const FREEZE_RECORDS_PER_HOUR = 20;
const BEAT_MS = 100;
/** How often the open calls are read during a reading. */
const READ_EVERY_MS = 25;

export type FreezeFrame = {
  /** The function's own name, one letter in production. */
  name: string;
  /** The file it is in, and the place it was at most of the time. */
  at: string;
  /** Milliseconds of the reading spent in it, or under it. */
  ms: number;
  /** A few words of the code at that place, to find it by. */
  code?: string;
};

export type FreezeReading = {
  /** How long the page thread had been held when the reading was asked for. */
  heldMs: number;
  /** How long it was held after that before the reading could begin: a native step that cannot be interrupted. */
  missedMs: number;
  readMs: number;
  /** Of the whole freeze, how long the thread was ready to run but had no processor. Null where the kernel does not say. */
  waitedMs: number | null;
  /** Phoenix's own functions the time went under, outermost first; the ones awaiting the held call come first of all. */
  path: FreezeFrame[];
  /** Where the time went itself, heaviest first. */
  self: FreezeFrame[];
};

const STACK_SOURCE = "phoenix-freeze-recorder";

/**
 * What the watcher asks of the held thread: its open calls, innermost first. It runs between two steps of whatever holds
 * the thread, so it must leave no trace: both settings it borrows are put back before it answers.
 */
export const FREEZE_STACK_EXPRESSION = `(() => {
  const limit = Error.stackTraceLimit;
  const prepare = Object.getOwnPropertyDescriptor(Error, "prepareStackTrace");
  try {
    Error.stackTraceLimit = 200;
    Object.defineProperty(Error, "prepareStackTrace", { configurable: true, writable: true, value: (_, calls) => calls.map((call) => [
      call.getFunctionName() || "", call.getFileName() || "", call.getLineNumber() || 0, call.getColumnNumber() || 0,
      call.getEnclosingLineNumber() || 0, call.getEnclosingColumnNumber() || 0,
    ]) });
    return JSON.stringify(new Error().stack);
  } finally {
    Error.stackTraceLimit = limit;
    if (prepare) Object.defineProperty(Error, "prepareStackTrace", prepare);
    else delete Error.prepareStackTrace;
  }
})()
//# sourceURL=${STACK_SOURCE}`;

/**
 * The watcher, as text: it runs in a thread of its own with no build, no import of ours and no environment. Plain
 * JavaScript, so the bundler has nothing to resolve and the standalone image nothing to trace.
 */
export const FREEZE_WATCHER_SOURCE = `
const { parentPort, workerData } = require("node:worker_threads");
const { readFileSync } = require("node:fs");
const { fileURLToPath } = require("node:url");
const inspector = require("node:inspector");
const { afterMs, alwaysAfterMs, beatMs, beats, everyMs, expression, forMs, gapMs, perHour, shareFile, stackSource } = workerData;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
// The kernel's own account of the page thread, in ms: how long it has been ready to run and not running.
const waited = () => {
  try {
    const ms = Number(readFileSync(shareFile, "utf8").trim().split(" ")[1]) / 1e6;
    return Number.isFinite(ms) ? ms : null;
  } catch {
    return null;
  }
};
// One file at a time and none kept: production's files are megabytes on a line.
const codeAt = (file, lineNumber, columnNumber) => {
  if (!file || file.startsWith("node:")) return undefined;
  try {
    const text = readFileSync(file.startsWith("file:") ? fileURLToPath(file) : file, "utf8");
    let line = 0;
    for (let past = 1; past < lineNumber; past += 1) {
      line = text.indexOf("\\n", line) + 1;
      if (line === 0) return undefined;
    }
    const at = line + columnNumber - 1;
    return text.slice(Math.max(line, at - 60), at + 100).split("\\n")[0].trim();
  } catch {
    return undefined;
  }
};
const describe = (call) => {
  const [place] = [...call.places.values()].sort((a, b) => b.ms - a.ms);
  return {
    name: call.name || "(no name)",
    at: call.file ? call.file.replace(/^.*?(\\.next\\/server\\/|node_modules\\/|src\\/|tests\\/)/, "$1").slice(-110) + ":" + place.line + ":" + place.column : "",
    ms: Math.round(call.ms),
    code: codeAt(call.file, place.line, place.column),
  };
};
const isOurs = (call) => Boolean(call.file) && !call.file.startsWith("node:") && !/node_modules/.test(call.file);
// A function is its file and where it starts; where it was AT moves from one list to the next.
const add = (held, [name, file, line, column, fromLine, fromColumn], ms) => {
  const key = file + ":" + fromLine + ":" + fromColumn + ":" + name;
  const call = held.get(key) || { name, file: file.split("\\\\").join("/"), ms: 0, places: new Map(), under: new Map() };
  const spot = line + ":" + column;
  const place = call.places.get(spot) || { line, column, ms: 0 };
  place.ms += ms;
  call.places.set(spot, place);
  call.ms += ms;
  held.set(key, call);
  return call;
};
function summarize(lists) {
  const outermost = new Map();
  const own = new Map();
  for (const { calls, ms } of lists) {
    let level = outermost;
    for (const call of [...calls].reverse()) level = add(level, call, ms).under;
    if (calls.length > 0) add(own, calls[0], ms);
  }
  const heaviest = (held) => [...held.values()].sort((a, b) => b.ms - a.ms);
  const path = [];
  for (let [at] = heaviest(outermost); at && at.ms >= 20; [at] = heaviest(at.under)) if (isOurs(at)) path.push(describe(at));
  return { path: path.slice(-8), self: heaviest(own).filter((call) => call.ms >= 20).slice(0, 6).map(describe) };
}
async function read(heldMs, seen, waitedBefore) {
  const session = new inspector.Session();
  session.connectToMainThread();
  const openCalls = () => new Promise((resolve, reject) => {
    session.post("Runtime.evaluate", { expression, returnByValue: true, silent: true }, (error, answer) => {
      if (error || answer.exceptionDetails) return reject(new Error("the call list was not given: " + (error ? error.message || error.code : answer.exceptionDetails.text)));
      resolve(JSON.parse(answer.result.value).filter((call) => call[1] !== stackSource));
    });
  });
  try {
    const asked = performance.now();
    const lists = [];
    let began = 0;
    let last = 0;
    do {
      const calls = await openCalls();
      const now = performance.now();
      if (began === 0) began = now;
      // No open call: the thread was let go before it answered.
      if (calls.length === 0) break;
      lists.push({ calls, ms: lists.length === 0 ? everyMs : now - last });
      last = now;
      await sleep(everyMs);
    } while (Atomics.load(beats, 0) === seen && performance.now() - began < forMs);
    const readMs = Math.round(performance.now() - began);
    const waitedNow = waited();
    const waitedMs = waitedBefore === null || waitedNow === null ? null : Math.round(waitedNow - waitedBefore);
    return { heldMs: Math.round(heldMs), missedMs: Math.round(began - asked), readMs, waitedMs, ...summarize(lists) };
  } finally {
    session.disconnect();
  }
}
// Waiting for the page thread's answer does not count as work: without this the watcher would end while it waits.
setInterval(() => {}, 60000);
(async () => {
  let seen = Atomics.load(beats, 0);
  let since = performance.now();
  let waitedAtLastBeat = waited();
  let last = -Infinity;
  let times = [];
  for (;;) {
    const slept = performance.now();
    await sleep(beatMs);
    const now = performance.now();
    const beat = Atomics.load(beats, 0);
    // The watcher itself was held: the whole machine was, so it cannot tell a freeze from a pause.
    if (beat !== seen || beat === 0 || now - slept > beatMs * 4) { seen = beat; since = now; waitedAtLastBeat = waited(); continue; }
    if (now - since < afterMs || (now - last < gapMs && now - since < alwaysAfterMs)) continue;
    times = times.filter((time) => now - time < 3600000);
    if (times.length >= perHour) continue;
    last = now;
    times.push(now);
    try { parentPort.postMessage({ reading: await read(now - since, seen, waitedAtLastBeat) }); }
    catch (error) { parentPort.postMessage({ failed: String((error && error.message) || error).slice(0, 200) }); }
    seen = Atomics.load(beats, 0);
    since = performance.now();
    waitedAtLastBeat = waited();
  }
})();
`;

type Options = {
  afterMs?: number;
  alwaysAfterMs?: number;
  forMs?: number;
  gapMs?: number;
  onFailure?: (reason: string) => void;
  onReading?: (reading: FreezeReading) => void;
  /** Where the page thread's processor account is read; a test gives its own. */
  shareFile?: string;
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
      alwaysAfterMs: options.alwaysAfterMs ?? FREEZE_ALWAYS_READ_AFTER_MS,
      beatMs: BEAT_MS,
      beats,
      everyMs: READ_EVERY_MS,
      expression: FREEZE_STACK_EXPRESSION,
      forMs: options.forMs ?? FREEZE_RECORD_FOR_MS,
      gapMs: options.gapMs ?? FREEZE_RECORD_GAP_MS,
      perHour: FREEZE_RECORDS_PER_HOUR,
      shareFile: options.shareFile ?? PROCESSOR_SHARE_FILE,
      stackSource: STACK_SOURCE,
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
  // The long-freeze Telegram says whose freeze it was from the same reading.
  rememberFreezeReading(reading);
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
