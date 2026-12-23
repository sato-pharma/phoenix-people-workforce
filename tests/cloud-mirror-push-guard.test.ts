// bash-guard C20: a push never carries a memory note (owner, 24 Dec 2026: "Take the notes out"). This repository is
// PUBLIC and the notes name employees, hospitals and sales amounts. Until that day the clause asked for the opposite.
//
// Hermetic: every case builds its own bare origin plus work repo and drives the real hook as a subprocess, the way
// settings.json runs it. What counts as "carrying" is pinned commit by commit in tests/private-notes.test.ts.

import { strict as assert } from "node:assert";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const guardPath = resolve(".claude/hooks/bash-guard.mjs");

const MIRROR_DIR = ".claude/cloud-context/memory-mirror";
const NOTE = "note-one.md";
/** What the mirror committed in the fixture holds. A live copy differing from this IS the drift. */
const MIRROR_TEXT = "the mirrored copy, as a cloud session would read it\n";

type Decision = { decision: "allow" | "deny"; reason: string };

function git(cwd: string, args: string[]): void {
  execFileSync("git", args, { cwd, stdio: ["ignore", "ignore", "pipe"], timeout: 60000 });
}

function write(root: string, rel: string, text: string): void {
  const file = join(root, rel);
  mkdirSync(join(file, ".."), { recursive: true });
  writeFileSync(file, text);
}

/**
 * A work repo on a branch off `origin/main`, plus the memory directory the guard will resolve for
 * it. `touches` is the file the branch commit adds — that is what decides whether C20 looks at all.
 *
 * The laptop's copy of {@link NOTE} is written with `liveText`, or not at all for `null` (a cloud runner).
 * `refreshOnBranch` commits that text on the branch: the push that carries a note.
 */
function fixture(
  liveText: string | null,
  touches = ".claude/hooks/placeholder.md",
  { refreshOnBranch = false }: { refreshOnBranch?: boolean } = {},
) {
  const root = mkdtempSync(join(tmpdir(), "phx-mirror-guard-"));
  const origin = join(root, "origin.git");
  const work = join(root, "work");
  const config = join(root, "config");

  mkdirSync(origin, { recursive: true });
  git(origin, ["init", "--bare", "-b", "main"]);
  mkdirSync(work, { recursive: true });
  git(work, ["init", "-b", "main"]);
  git(work, ["config", "user.email", "fixture@example.invalid"]);
  git(work, ["config", "user.name", "Fixture"]);
  git(work, ["config", "commit.gpgsign", "false"]);

  // `main` holds the old copy, as every branch cut before 24 Dec 2026 does.
  write(work, "scripts/sync-cloud-context.mjs", "// stub: the command the refusal names\n");
  write(work, `${MIRROR_DIR}/${NOTE}`, MIRROR_TEXT);
  git(work, ["add", "-A"]);
  git(work, ["commit", "-m", "base"]);
  git(work, ["remote", "add", "origin", origin]);
  git(work, ["push", "-u", "origin", "main"]);

  git(work, ["switch", "-c", "codex/probe"]);
  write(work, touches, "a change this branch adds\n");
  if (refreshOnBranch && liveText !== null) write(work, `${MIRROR_DIR}/${NOTE}`, liveText);
  git(work, ["add", "-A"]);
  git(work, ["commit", "-m", "the branch change"]);

  if (liveText !== null) {
    const slug = resolve(work).replace(/[^A-Za-z0-9]/g, "-");
    write(config, join("projects", slug, "memory", NOTE), liveText);
  } else {
    mkdirSync(config, { recursive: true });
  }

  return { root, work, config };
}

function runGuard(
  work: string,
  config: string,
  command = "git push -u origin codex/probe",
  tool = "Bash",
): Decision {
  // Annotated, not inferred: Next augments NodeJS.ProcessEnv, so a bare object literal is typed as
  // exactly the keys written here and `delete env.CLAUDE_PROJECT_DIR` is then TS2339 (checks/Typecheck
  // red on 2e06e88df). `tests/ci-eslint-cache-node-runtime.test.ts` carries the same annotation.
  const env: NodeJS.ProcessEnv = { ...process.env, CLAUDE_CONFIG_DIR: config };
  delete env.CLAUDE_PROJECT_DIR;
  delete env.PHX_MIRROR_OK;
  const raw = execFileSync(process.execPath, [guardPath], {
    cwd: work,
    input: JSON.stringify({ tool_name: tool, cwd: work, tool_input: { command } }),
    encoding: "utf8",
    env,
    stdio: ["pipe", "pipe", "pipe"],
    timeout: 60000,
  });
  if (!raw.trim()) return { decision: "allow", reason: "" };
  const start = raw.indexOf('{"hookSpecificOutput"');
  assert.ok(start >= 0, `hook emitted something that is not a decision:\n${raw}`);
  const output = JSON.parse(raw.slice(start)).hookSpecificOutput;
  return { decision: output.permissionDecision, reason: String(output.permissionDecisionReason ?? "") };
}

export function runCloudMirrorPushGuardTests(): void {
  // 1. HEADLINE: a push whose commit adds or edits a note is refused, and says which one and what to do.
  {
    const { root, work, config } = fixture("an edited note\n", ".claude/hooks/placeholder.md", { refreshOnBranch: true });
    try {
      const result = runGuard(work, config);
      assert.equal(result.decision, "deny", `C20 must refuse a push that carries a memory note; got: ${result.reason}`);
      assert.match(result.reason, /^C20 /, "the refusal must name its clause");
      assert.ok(result.reason.includes(NOTE), `the refusal must NAME the note:\n${result.reason}`);
      assert.match(result.reason, /PUBLIC repository/, "and say why");
      // 🔴 NO STAND-DOWN. The old clause had one, and a stand-down here is a one-word way to publish the notes.
      for (const command of ["PHX_MIRROR_OK=1 git push -u origin codex/probe", "$env:PHX_MIRROR_OK=1; git push -u origin codex/probe"]) {
        assert.equal(runGuard(work, config, command).decision, "deny", `the old stand-down must not publish a note: ${command}`);
      }
      assert.equal(runGuard(work, config, "git push --dry-run -u origin codex/probe").decision, "allow", "a dry run sends nothing");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }

  // 2. A push that touches `.claude/` and carries no note passes, however far the laptop's notes have moved on:
  //    the refusal that forced the notes into pushes is gone. An older branch's unchanged copy is already on GitHub.
  for (const [label, live] of [["the laptop's notes moved on", "the live copy, nothing like the old one\n"], ["a machine with no notes", null]] as const) {
    const { root, work, config } = fixture(live);
    try {
      const result = runGuard(work, config);
      assert.equal(result.decision, "allow", `${label}: a .claude push without a note must pass; got: ${result.reason}`);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }
}
