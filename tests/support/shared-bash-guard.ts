// The parent half of `bash-guard-driver.mjs`: one process that answers every command a test hands it with the
// REAL `.claude/hooks/bash-guard.mjs`, run from the top each time. `startBashGuard` is the hook in a process of
// its own, the way Claude Code starts one; each test that shares a process also starts it for real a few times
// and holds the two to the same answer, so a driver that drifts from the hook turns that test red.

import { type ChildProcess, execFileSync, fork } from "node:child_process";
import { resolve } from "node:path";

const guardPath = resolve(".claude/hooks/bash-guard.mjs");

const payloadFor = (cwd: string, command: string, toolName: string) =>
  JSON.stringify({ tool_name: toolName, cwd, tool_input: { command } });

/** The hook's stdout from a process of its own. */
export function startBashGuard(cwd: string, command: string, env: NodeJS.ProcessEnv, toolName = "Bash"): string {
  return execFileSync(process.execPath, [guardPath], {
    cwd,
    input: payloadFor(cwd, command, toolName),
    encoding: "utf8",
    env,
    stdio: ["pipe", "pipe", "pipe"],
    timeout: 60000,
  });
}

type Reply = { id: number; stdout?: string; pauses?: number[]; error?: string };

export type SharedBashGuard = {
  /** The hook's stdout. Rejects when the hook crashed, ended without its own exit, or never answered. */
  run: (cwd: string, command: string, env: NodeJS.ProcessEnv, toolName?: string) => Promise<string>;
  /** The pauses the last run asked for, in ms, whether or not they were skipped. */
  pauses: () => number[];
  stop: () => Promise<void>;
};

/** `skipPauses` fires the hook's own short waits at once (the driver names the limit); it still asks for them. */
export function sharedBashGuard({ skipPauses = false }: { skipPauses?: boolean } = {}): SharedBashGuard {
  const child: ChildProcess = fork(resolve("tests/support/bash-guard-driver.mjs"), [], {
    execArgv: [],
    stdio: ["ignore", "ignore", "inherit", "ipc"],
  });
  const gone = new Promise<void>((done) => child.once("exit", () => done()));
  let runs = 0;
  let lastPauses: number[] = [];
  return {
    run: (cwd, command, env, toolName = "Bash") =>
      new Promise((answered, failed) => {
        const id = ++runs;
        lastPauses = [];
        const settle = (act: () => void) => {
          clearTimeout(timer);
          child.off("message", onMessage);
          child.off("exit", onExit);
          act();
        };
        const onMessage = (reply: Reply) => {
          if (reply.id !== id) return;
          const { stdout, error } = reply;
          lastPauses = reply.pauses ?? [];
          settle(() => (stdout === undefined ? failed(new Error(`${error} — on: ${command}`)) : answered(stdout)));
        };
        const onExit = () => settle(() => failed(new Error(`the guard's process ended — on: ${command}`)));
        const timer = setTimeout(() => settle(() => failed(new Error(`no answer in 60 s — on: ${command}`))), 60000);
        child.on("message", onMessage);
        child.on("exit", onExit);
        child.send({ id, cwd, env, skipPauses, payload: payloadFor(cwd, command, toolName) });
      }),
    pauses: () => lastPauses,
    // Waited for, because Windows will not remove a folder a live process is sitting in.
    stop: async () => {
      child.kill();
      await gone;
    },
  };
}
