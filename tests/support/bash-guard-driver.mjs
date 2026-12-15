// tests/support/bash-guard-driver.mjs
// ---------------------------------------------------------------------------
// ONE PROCESS, MANY COMMANDS — bash-guard.mjs answering a test's cases without a node start for each.
//
// tests/secret-scan-push-guard.test.ts started the guard 131 times, 4.7 s of its 6.5 s on the spare laptop and
// 12.7 s in all on CI (15 Dec 2026), and about half of every start was node loading before the guard ran.
//
// `shared-bash-guard.ts` forks this file and sends { id, cwd, env, skipPauses, payload }. Each one runs the REAL guard file from the
// top, the way hook-dispatch.mjs runs it in a session: stdin answered from memory, stdout captured, and
// process.exit() ending the guard instead of the process. The `?run=` makes the module evaluate again, so no
// case sees a variable another case left behind.
//
// 🔴 It never judges a case. A guard that ended any way but its own process.exit() is sent back as an ERROR,
// because an empty answer means "allowed" and half the cases assert exactly that.
//
// `skipPauses` fires the guard's own short waits at once and reports each one it asked for: C10 waits 1.5 s before
// it asks GitHub a second time, and four such cases were 6 of the 8 s of tests/merge-cooldown-guard.test.ts.
// ---------------------------------------------------------------------------
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const guard = resolve(".claude/hooks/bash-guard.mjs");
const guardUrl = pathToFileURL(guard).href;
const realExit = process.exit;
const realWrite = process.stdout.write;
const realRead = fs.readFileSync;
const realSetTimeout = globalThis.setTimeout;

// A longer timer is a deadline, not a pause, and keeps its real delay.
const LONGEST_PAUSE_MS = 2_000;

let stdin = "";
fs.readFileSync = function readFileSync(target, options) {
  if (target !== 0) return realRead.apply(this, arguments);
  const encoding = typeof options === "string" ? options : options?.encoding;
  return encoding ? stdin : Buffer.from(stdin, "utf8");
};
syncBuiltinESMExports();

class GuardExit extends Error {}

async function answer({ id, cwd, env, skipPauses, payload }) {
  for (const key of Object.keys(process.env)) if (!(key in env)) delete process.env[key];
  Object.assign(process.env, env);
  process.chdir(cwd);
  stdin = payload;

  let stdout = "";
  let code = null;
  let thrown = null;
  const pauses = [];
  process.argv = [process.execPath, guard];
  process.stdout.write = (chunk) => {
    // After the guard's first exit a real process is gone, so nothing later may reach the answer.
    if (code === null) stdout += typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8");
    return true;
  };
  globalThis.setTimeout = (handler, ms = 0, ...args) => {
    const pause = ms > 0 && ms <= LONGEST_PAUSE_MS;
    if (pause) pauses.push(ms);
    return realSetTimeout(handler, pause && skipPauses ? 0 : ms, ...args);
  };
  process.exit = (value) => {
    if (code === null) code = Number(value ?? 0);
    throw new GuardExit(`exit ${code}`);
  };
  try {
    await import(`${guardUrl}?run=${id}`);
  } catch (error) {
    if (!(error instanceof GuardExit)) thrown = String(error?.stack ?? error);
  } finally {
    process.stdout.write = realWrite;
    process.exit = realExit;
    globalThis.setTimeout = realSetTimeout;
  }
  if (thrown) return { id, error: `the guard threw: ${thrown}` };
  if (code !== 0) return { id, error: code === null ? "the guard ended without process.exit()" : `the guard exited ${code}` };
  return { id, stdout, pauses };
}

let queue = Promise.resolve();
process.on("message", (request) => {
  queue = queue
    .then(() => answer(request))
    .catch((error) => ({ id: request.id, error: String(error?.stack ?? error) }))
    .then((reply) => process.send(reply));
});
process.on("disconnect", () => realExit(0));
