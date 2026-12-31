import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { FREEZE_ALWAYS_READ_AFTER_MS, FREEZE_RECORD_AFTER_MS, FREEZE_STACK_EXPRESSION, FREEZE_WATCHER_SOURCE, freezeRecorderRefusal, watchForFreezes, type FreezeReading } from "../src/lib/observability/freeze-recorder.ts";
import { EVENT_LOOP_STALL_ALERT_MS } from "../src/lib/observability/process-health.ts";
import { parseProcessorShare, processorShareBetween, readProcessorShare } from "../src/lib/observability/processor-share.ts";
import { stripComments } from "./support/comment-strip.ts";

// 🔴 A FREEZE NAMES ITS OWN CODE (31 Dec 2026). Of 171 freezes of the page server in three days about 100 could not be
// traced: the log said how long, never what. The recorder reads the page thread WHILE it is held. Pinned here with a
// real freeze: it names the function, says nothing about a short one, and is attached to nothing in between.

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function holdTheThreadOnPurpose(ms: number): number {
  const until = performance.now() + ms;
  let made = 0;
  while (performance.now() < until) made += Math.sqrt(made + 1);
  return made;
}

async function until(done: () => boolean, ms: number): Promise<void> {
  const limit = performance.now() + ms;
  while (!done() && performance.now() < limit) await wait(25);
}

async function aFreezeNamesItself() {
  const readings: FreezeReading[] = [];
  const failures: string[] = [];
  const watch = watchForFreezes({ afterMs: 300, forMs: 400, gapMs: 0, onFailure: (reason) => failures.push(reason), onReading: (reading) => readings.push(reading) });
  // The reading runs INSIDE the freeze, so it must let nothing else run there and leave both borrowed settings alone.
  const before = { limit: Error.stackTraceLimit, prepare: Error.prepareStackTrace };
  let ranInside = 0;
  const names = (reading: FreezeReading) => [...reading.path, ...reading.self].map((frame) => frame.name);
  const named = () => readings.some((reading) => names(reading).includes("holdTheThreadOnPurpose"));
  try {
    // The watcher takes a moment to start, and on a busy machine longer; a freeze before that is not seen.
    for (let attempt = 0; attempt < 5 && !named(); attempt += 1) {
      await wait(400);
      let held = true;
      const inside = () => {
        if (held) ranInside += 1;
      };
      process.nextTick(inside);
      void Promise.resolve().then(inside);
      setImmediate(inside);
      holdTheThreadOnPurpose(1_300);
      held = false;
      await until(named, 1_500);
    }
    assert.deepEqual(failures, [], "the reading never fails");
    const reading = readings.find((one) => names(one).includes("holdTheThreadOnPurpose"));
    assert.ok(reading, `a freeze is read while it lasts and names the function that held the thread, got ${JSON.stringify(readings).slice(0, 600)}`);
    assert.ok(reading.heldMs >= 300, "it is asked for only once the thread has been held");
    const frame = [...reading.path, ...reading.self].find((one) => one.name === "holdTheThreadOnPurpose");
    assert.match(String(frame?.at), /tests\/freeze-recorder\.test\.ts:\d+:\d+$/, "with the file and the place");
    assert.match(String(frame?.code), /performance\.now|Math\.sqrt/, "and a few words of the code it was at, which is all production's one-letter names leave to go on");
    assert.ok(reading.path.some((one) => one.name === "aFreezeNamesItself"), "and who called it");
    assert.ok(Number(frame?.ms) > 50, "and how much of the reading went in it");
    assert.ok(reading.self.length > 0, "and what the time went in itself");
    assert.equal(ranInside, 0, "nothing that was waiting for the thread ran in the middle of the held call");
    assert.deepEqual({ limit: Error.stackTraceLimit, prepare: Error.prepareStackTrace }, before, "and what the reading borrowed was put back");
  } finally {
    await watch.stop();
  }
}

async function aShortOneIsLeftAlone() {
  const readings: FreezeReading[] = [];
  // Far above anything a busy test machine adds by itself.
  const watch = watchForFreezes({ afterMs: 8_000, forMs: 200, gapMs: 0, onReading: (reading) => readings.push(reading) });
  try {
    await wait(300);
    holdTheThreadOnPurpose(500);
    await wait(300);
    assert.deepEqual(readings, [], "a stop shorter than the line is not read");
  } finally {
    await watch.stop();
  }
}

async function aLongOneIsAlwaysRead() {
  // 31 Dec 2026: a 0.8 s freeze took the minute's one reading, and the 4.6 s one ten seconds later left nothing.
  const readings: FreezeReading[] = [];
  const watch = watchForFreezes({ afterMs: 300, alwaysAfterMs: 1_200, forMs: 200, gapMs: 600_000, onReading: (reading) => readings.push(reading) });
  try {
    for (let attempt = 0; attempt < 5 && readings.length === 0; attempt += 1) {
      await wait(400);
      holdTheThreadOnPurpose(700);
      await until(() => readings.length > 0, 1_000);
    }
    assert.equal(readings.length, 1, "the first is read");
    holdTheThreadOnPurpose(2_200);
    await until(() => readings.length > 1, 2_000);
    const later = readings.slice(1);
    assert.ok(later.length > 0, "a long one is read although the gap is not over");
    assert.ok(later.every((reading) => reading.heldMs >= 1_200), `and a short one inside the gap is not: ${later.map((reading) => reading.heldMs)}`);
    assert.ok(FREEZE_ALWAYS_READ_AFTER_MS > FREEZE_RECORD_AFTER_MS && FREEZE_ALWAYS_READ_AFTER_MS <= 2_000, "two seconds is long");
  } finally {
    await watch.stop();
  }
}

async function itSaysWhatWasTheMachines() {
  // 31 Dec 2026: two freezes of 1.2 and 1.3 s named no code. Railway's machine was full, and the page thread had waited
  // for a processor for as long as it had worked. The kernel's account of it is a file; the test keeps its own.
  assert.deepEqual(parseProcessorShare("140331848572 139271707417 372382\n"), { ranMs: 140_332, waitedMs: 139_272 }, "production's own line that morning");
  assert.equal(parseProcessorShare(""), null, "no account is no answer, never a zero");
  assert.deepEqual(processorShareBetween({ ranMs: 100, waitedMs: 40 }, { ranMs: 350, waitedMs: 90 }), { ranMs: 250, waitedMs: 50 });
  assert.equal(processorShareBetween(null, { ranMs: 1, waitedMs: 1 }), null);
  if (process.platform === "linux") assert.ok(Number(readProcessorShare()?.ranMs) > 0, "Linux keeps one for this very process");

  const folder = mkdtempSync(path.join(tmpdir(), "phx-processor-"));
  const shareFile = path.join(folder, "schedstat");
  const readings: FreezeReading[] = [];
  // 🔴 THE FILE CHANGES WITH THE THREAD ALREADY HELD, NEVER JUST BEFORE. The watcher looks ten times a second, so it can see
  // the last beat, and take its "before", up to 0.1 s after that beat. Written just before the hold, the new figure was
  // often the "before" too, and the answer 0: 8 of 12 tries, and two merges kept from shipping (31 Dec 2026). A machine
  // that stalls on its own can still give a 0, so a try is repeated; a wrong sum never gives the right figure.
  const read = async (file: string, change: () => void, wanted: number | null) => {
    readings.length = 0;
    const right = () => readings.some((reading) => reading.waitedMs === wanted);
    const watch = watchForFreezes({ afterMs: 300, forMs: 200, gapMs: 0, onReading: (reading) => readings.push(reading), shareFile: file });
    try {
      for (let attempt = 0; attempt < 6 && !right(); attempt += 1) {
        writeFileSync(shareFile, "5000000000 100000000 9\n");
        await wait(400);
        holdTheThreadOnPurpose(250);
        change();
        holdTheThreadOnPurpose(900);
        await until(right, 1_500);
      }
      return { right: right(), said: readings.map((reading) => reading.waitedMs) };
    } finally {
      await watch.stop();
    }
  };
  try {
    const waited = await read(shareFile, () => writeFileSync(shareFile, "5200000000 730000000 11\n"), 630);
    assert.ok(waited.right, `the reading says how much of the freeze was spent waiting for a processor, 630 ms, got ${waited.said}`);
    const nothing = await read(path.join(folder, "no such file"), () => {}, null);
    assert.ok(nothing.right && nothing.said.every((said) => said === null), `and says nothing where the kernel keeps no account, got ${nothing.said}`);
  } finally {
    rmSync(folder, { force: true, recursive: true });
  }
}

function whoKeepsOne() {
  const web = { NODE_ENV: "production", PHOENIX_PROCESS_ROLE: "web" };
  assert.equal(freezeRecorderRefusal(web), null, "the page server does");
  assert.equal(freezeRecorderRefusal({ NODE_ENV: "production" }), null, "and an unsplit one, which answers pages too");
  assert.match(String(freezeRecorderRefusal({ ...web, PHOENIX_PROCESS_ROLE: "worker" })), /worker/, "the worker's freezes make no page wait");
  assert.match(String(freezeRecorderRefusal({ ...web, NODE_ENV: "development" })), /not a production build/);
  assert.match(String(freezeRecorderRefusal({ ...web, PHOENIX_FREEZE_RECORDER: " OFF " })), /switched off/, "one setting switches it off without a release");
  assert.ok(FREEZE_RECORD_AFTER_MS < EVENT_LOOP_STALL_ALERT_MS, "a freeze the alarm reports was read before it was long enough to report");
}

function wiring() {
  const read = (path: string) => stripComments(readFileSync(new URL(`../${path}`, import.meta.url), "utf8").replace(/\r\n/g, "\n"));
  const recorder = read("src/lib/observability/freeze-recorder.ts");
  assert.match(recorder, /env: \{\},/, "the watcher thread is given no environment, so no key reaches it");
  assert.match(recorder, /execArgv: \[\],/, "nor the server's own --import");
  assert.match(recorder, /worker\.on\("error"/, "an error in the watcher never ends the server");
  assert.match(FREEZE_WATCHER_SOURCE, /finally \{\s*session\.disconnect\(\);/, "the reading lets go however it ended");
  assert.equal(FREEZE_WATCHER_SOURCE.split("connectToMainThread").length - 1, 1, "and is attached in one place, inside a freeze");
  assert.ok(!/inspector\.open|--inspect|inspector\.url/.test(recorder), "no port is ever opened");
  // Starting V8's profiler lists every compiled function on the held thread: 1.4 s more freeze in a large process.
  assert.ok(!/Profiler\.|Debugger\./.test(FREEZE_WATCHER_SOURCE + FREEZE_STACK_EXPRESSION), "and no profiler or debugger is started: the reading never lengthens the freeze it reads");

  // Both lines an operator reads: the minute's own, and the alarm's.
  const health = read("src/lib/observability/process-health.ts");
  assert.match(health, /const processor = processorShareBetween\(processorBefore, processorNow\);\s*processorBefore = processorNow;/, "the minute's own share, not the total since the start");
  assert.equal(health.match(/^\s+processor,$/gm)?.length, 2, "the minute's line and the freeze's both carry it");

  const boot = read("instrumentation.ts");
  const production = boot.slice(boot.indexOf('if (process.env.NODE_ENV === "production") {'));
  assert.match(production, /await import\("@\/lib\/observability\/freeze-recorder"\)/, "started at boot, in a production build only");
}

export async function runFreezeRecorderTests() {
  whoKeepsOne();
  wiring();
  await aFreezeNamesItself();
  await aShortOneIsLeftAlone();
  await aLongOneIsAlwaysRead();
  await itSaysWhatWasTheMachines();
}
