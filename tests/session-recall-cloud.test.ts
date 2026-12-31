// A compacted CLOUD session must get its own story back, as a laptop session does.
//
// WHY (owner, 16 Dec 2026): asked something in the middle of a session, Claude answered as if it had never
// worked on the project. `~/.claude/hooks/session-recall.mjs` fixed that on the laptop, and a cloud session
// has no `~/.claude`. `.claude/hooks/session-recall-cloud.mjs` runs the mirrored copy of that hook there.
//
// Everything below starts the REAL starter as Claude Code would, in an empty home folder, and reads what it
// prints. Nothing here reads the laptop: CI has no `~/.claude` either.

import { strict as assert } from "node:assert";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const STARTER = join(REPO_ROOT, ".claude", "hooks", "session-recall-cloud.mjs");
const ENGINE = join(REPO_ROOT, ".claude", "cloud-context", "laptop-hooks", "session-recall.mjs");

// A ratchet, not an equality: cases may RISE and must never FALL.
const MIN_CASES = 24;

type HookEntry = { command?: string; args?: string[] };
type HookGroup = { matcher?: string; hooks: HookEntry[] };

export function runSessionRecallCloudTests() {
  const home = mkdtempSync(join(tmpdir(), "recall-cloud-"));
  try {
    const start = (args: string[], input: object, remote: string | undefined) => {
      const env: NodeJS.ProcessEnv = { ...process.env, HOME: home, USERPROFILE: home, CLAUDE_PROJECT_DIR: REPO_ROOT };
      delete env.CLAUDE_CODE_REMOTE;
      delete env.PHX_RECALL_OFF;
      if (remote) env.CLAUDE_CODE_REMOTE = remote;
      const run = spawnSync(process.execPath, [STARTER, ...args], {
        cwd: REPO_ROOT,
        encoding: "utf8",
        env,
        input: JSON.stringify(input),
        timeout: 60_000,
      });
      assert.equal(run.status, 0, `the starter must always exit 0: ${run.stderr}`);
      return run.stdout;
    };
    const context = (out: string): string => (out ? JSON.parse(out).hookSpecificOutput.additionalContext : "");

    // The engine's own table, on the copy a cloud session runs.
    const table = spawnSync(process.execPath, [ENGINE, "--selftest"], { cwd: REPO_ROOT, encoding: "utf8", timeout: 60_000 });
    const cases = (table.stdout.match(/^ok {3}/gm) ?? []).length;
    assert.equal(table.status, 0, `session-recall.mjs --selftest failed on the mirrored copy:\n${table.stdout}${table.stderr}`);
    assert.ok(/^0 failed$/m.test(table.stdout), `the selftest must reach its summary line:\n${table.stdout}`);
    assert.ok(cases >= MIN_CASES, `the selftest ran ${cases} cases and must never drop below ${MIN_CASES}`);

    // A session with two earlier messages, whose rules are already marked as delivered.
    const transcript = join(home, "session.jsonl");
    const at = "2026-12-16T00:00:00Z";
    writeFileSync(
      transcript,
      [
        { type: "user", timestamp: at, message: { content: "count the zebra invoices" } },
        {
          type: "assistant",
          timestamp: at,
          message: { content: [{ type: "text", text: "**Next step:** nothing needs you — 41 zebra invoices counted" }] },
        },
        { type: "user", timestamp: at, message: { content: "and the giraffe ones" } },
      ]
        .map((line) => JSON.stringify(line))
        .join("\n"),
    );
    const session = { session_id: "cloud-recall-test", transcript_path: transcript, cwd: REPO_ROOT };
    const marks = join(home, ".claude", "relay", "state", "modules-cloud-recall-test.json");
    mkdirSync(join(home, ".claude", "relay", "state"), { recursive: true });
    writeFileSync(marks, JSON.stringify({ seen: ["payroll"], touched: ["payroll"] }));

    // On the laptop the laptop's own hook has already answered: this one says nothing and touches nothing.
    assert.equal(start(["compact"], session, undefined), "", "outside the cloud the starter must do nothing");
    assert.equal(start([], { ...session, prompt: "what did we do with the payroll" }, undefined), "", "outside the cloud the starter must stay silent");
    assert.deepEqual(JSON.parse(readFileSync(marks, "utf8")).seen, ["payroll"], "outside the cloud the marks must be left alone");

    // In the cloud: the compaction clears the marks, and the next message brings the story back once.
    start(["compact"], session, "true");
    assert.deepEqual(
      JSON.parse(readFileSync(marks, "utf8")),
      { seen: [], touched: ["payroll"] },
      "a compaction must forget what was delivered (its text is gone) and keep what was touched",
    );
    const back = context(start([], { ...session, prompt: "كمل" }, "true"));
    assert.ok(
      back.includes("count the zebra invoices") && back.includes("41 zebra invoices counted") && back.includes("and the giraffe ones"),
      `the first message after a compaction must bring back what he asked and what was answered; got:\n${back}`,
    );
    assert.ok(back.includes(transcript), "the story must name the transcript to search");
    assert.ok(
      !context(start([], { ...session, prompt: "كمل" }, "true")).includes("count the zebra invoices"),
      "the story is handed over once, not with every message",
    );

    // An Arabic message finds this repo's own rules, not the laptop's paths.
    const arabic = context(start([], { ...session, prompt: "المرتبات بتاعت نوفمبر اتقفلت ولا لسه، وخصم الاجازات اتحسب؟" }, "true"));
    assert.ok(
      arabic.includes(join(REPO_ROOT, ".claude", "rules", "payroll")),
      `an Arabic payroll question must name the payroll rules of this clone; got:\n${arabic}`,
    );
    // The notes left this public repository on 24 Dec 2026, so a cloud session is never sent to a copy of them.
    assert.ok(!arabic.includes("memory-mirror"), `a cloud session has no notes to be pointed at; got:\n${arabic}`);

    // Wired to both moments, through the starter, never straight to the engine.
    const { hooks } = JSON.parse(readFileSync(join(REPO_ROOT, ".claude", "settings.json"), "utf8")) as {
      hooks: Record<string, HookGroup[]>;
    };
    const wired = (event: string) =>
      hooks[event].flatMap((group) =>
        group.hooks
          .filter((hook) => hook.args?.[0]?.endsWith("/.claude/hooks/session-recall-cloud.mjs"))
          .map((hook) => ({ matcher: group.matcher, mode: hook.args?.[1] })),
      );
    assert.deepEqual(wired("UserPromptSubmit"), [{ matcher: undefined, mode: undefined }], "every message must reach the starter");
    assert.deepEqual(wired("SessionStart"), [{ matcher: "compact", mode: "compact" }], "a compaction, and only a compaction, must reach the starter");
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
}
