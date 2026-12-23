// bash-guard C12's pre-push secret scan — WHERE it scans, WHETHER it needs to, and a run that can
// never outlast the dispatcher it lives in (`.claude/hooks/lib/secret-scan.mjs`).
//
// On 23 Oct 2026, 08:40–10:13 Cairo, every `git push` from every session spent 30–95s in this scan
// and three crossed the PreToolUse dispatcher's 90s budget; Claude Code then killed the dispatcher
// whole, so those pushes ran with NO guard's answer at all. The gitleaks call had a 120s timeout
// inside that 90s, ran through `shell: true` (a timeout killed cmd.exe and orphaned the scanner), and
// scanned the session's cwd — the primary checkout — while every one of those pushes was
// `cd <worktree> && git push`, so it waited the full time over an empty range and checked nothing.
//
// The end-to-end cases drive the real hook as a subprocess with a FAKE gitleaks first on PATH that
// only records the folder it ran in, so they pass the same on a runner with no gitleaks at all.
//
// They run in ONE process, `tests/support/bash-guard-driver.mjs`: 131 starts of the hook were most of this
// test's 12.7 s on CI (15 Dec 2026). Section 5b starts it for real and holds the two to the same answer.

import { strict as assert } from "node:assert";
import { execFileSync } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  commitsAhead,
  GITLEAKS_ARGS,
  readPushes,
  scanBranchCommits,
  SECRET_SCAN_TIMEOUT_MS,
} from "../.claude/hooks/lib/secret-scan.mjs";

import { commandSegments } from "../.claude/hooks/lib/git-command.mjs";
import { sharedBashGuard, startBashGuard } from "./support/shared-bash-guard.ts";

const isWin = process.platform === "win32";

function git(cwd: string, args: string[]): void {
  execFileSync("git", args, { cwd, stdio: ["ignore", "ignore", "pipe"], timeout: 60000 });
}

/** Same folder, however it was spelled (8.3 names, case, separators). */
function same(a: string, b: string): boolean {
  const norm = (p: string) => {
    const r = realpathSync.native(p);
    return isWin ? r.toLowerCase() : r;
  };
  return norm(a) === norm(b);
}

/** A bare origin plus a work repo whose `main` carries `.gitleaks.toml`; `ahead` commits on a branch. */
function repoFixture(root: string, ahead: number): string {
  const origin = join(root, "origin.git");
  const work = join(root, "work tree"); // a space, the way every path on this machine has one
  mkdirSync(origin, { recursive: true });
  git(origin, ["init", "--bare", "-b", "main"]);
  mkdirSync(work, { recursive: true });
  git(work, ["init", "-b", "main"]);
  git(work, ["config", "user.email", "fixture@example.invalid"]);
  git(work, ["config", "user.name", "Fixture"]);
  git(work, ["config", "commit.gpgsign", "false"]);
  writeFileSync(join(work, ".gitleaks.toml"), "# identifies the repo\n");
  git(work, ["add", "-A"]);
  git(work, ["commit", "-m", "base"]);
  git(work, ["remote", "add", "origin", origin]);
  git(work, ["push", "-u", "origin", "main"]);
  if (ahead > 0) {
    git(work, ["switch", "-c", "codex/probe"]);
    for (let i = 0; i < ahead; i++) {
      writeFileSync(join(work, `change-${i}.txt`), `change ${i}\n`);
      git(work, ["add", "-A"]);
      git(work, ["commit", "-m", `change ${i}`]);
    }
  }
  return work;
}

/** A fake `gitleaks` first on PATH that appends the folder it ran in to `log` and exits PHX_FAKE_GITLEAKS_EXIT (0). */
function fakeGitleaksEnv(root: string, log: string): NodeJS.ProcessEnv {
  const bin = join(root, "fakebin");
  mkdirSync(bin, { recursive: true });
  const env: NodeJS.ProcessEnv = { ...process.env, PHX_FAKE_GITLEAKS_LOG: log };
  if (isWin) {
    // A real .exe is needed (the hook spawns with no shell), so node itself stands in, renamed, and
    // a preload that acts only under that name records the folder and exits before any script runs.
    const exe = join(bin, "gitleaks.exe");
    try {
      linkSync(process.execPath, exe);
    } catch {
      copyFileSync(process.execPath, exe);
    }
    const preload = join(root, "fake-gitleaks.cjs");
    writeFileSync(
      preload,
      "const p = require('path');\n" +
        "if (/^gitleaks(\\.exe)?$/i.test(p.basename(process.execPath))) {\n" +
        "  require('fs').appendFileSync(process.env.PHX_FAKE_GITLEAKS_LOG, process.cwd() + '\\n');\n" +
        "  const range = process.argv.find((a) => a.startsWith('--log-opts=')) || '';\n" +
        "  require('fs').appendFileSync(process.env.PHX_FAKE_GITLEAKS_LOG + '.ranges', range.slice(11) + '\\n');\n" +
        "  process.exit(Number(process.env.PHX_FAKE_GITLEAKS_EXIT || 0));\n" +
        "}\n",
    );
    env.NODE_OPTIONS = `--require "${preload.replace(/\\/g, "/")}"`; // NODE_OPTIONS reads a backslash as an escape
  } else {
    const script = join(bin, "gitleaks");
    writeFileSync(
      script,
      '#!/bin/sh\npwd -P >> "$PHX_FAKE_GITLEAKS_LOG"\n' +
        'printf \'%s\\n\' "${3#--log-opts=}" >> "$PHX_FAKE_GITLEAKS_LOG.ranges"\nexit "${PHX_FAKE_GITLEAKS_EXIT:-0}"\n',
    );
    chmodSync(script, 0o755);
  }
  const pathKey = Object.keys(env).find((k) => k.toLowerCase() === "path") ?? "PATH";
  env[pathKey] = `${bin}${isWin ? ";" : ":"}${env[pathKey] ?? ""}`;
  delete env.CLAUDE_PROJECT_DIR;
  delete env.PHX_SECRETS_OK;
  return env;
}

/** The command bash-guard rewrote it to, or "" when it did not rewrite it. */
function rewriteOf(stdout: string): string {
  const start = stdout.indexOf('{"hookSpecificOutput"');
  if (start < 0) return "";
  const parsed = JSON.parse(stdout.slice(start)) as {
    hookSpecificOutput?: { permissionDecision?: string; updatedInput?: { command?: string } };
  };
  const out = parsed.hookSpecificOutput;
  return out?.permissionDecision === "allow" ? String(out.updatedInput?.command ?? "") : "";
}

/** The reason bash-guard refused with, or "" when it let the command through. */
function refusalOf(stdout: string): string {
  const start = stdout.indexOf('{"hookSpecificOutput"');
  if (start < 0) return "";
  const parsed = JSON.parse(stdout.slice(start)) as {
    hookSpecificOutput?: { permissionDecision?: string; permissionDecisionReason?: string };
  };
  return parsed.hookSpecificOutput?.permissionDecision === "deny"
    ? String(parsed.hookSpecificOutput.permissionDecisionReason ?? "")
    : "";
}

function scannedFolders(log: string): string[] {
  return existsSync(log) ? readFileSync(log, "utf8").split(/\r?\n/).filter(Boolean) : [];
}

function scannedRanges(log: string): string[] {
  return scannedFolders(`${log}.ranges`);
}

function processAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

export async function runSecretScanPushGuardTests(): Promise<void> {
  const root = mkdtempSync(join(tmpdir(), "phx-secret-scan-"));
  const { run: runGuard, stop } = sharedBashGuard();
  try {
    // 1. The cap fits inside the dispatcher's 90s budget, with room for every other guard.
    assert.ok(
      SECRET_SCAN_TIMEOUT_MS <= 30000,
      `the scan cap must sit well inside the 90s hook budget; it is ${SECRET_SCAN_TIMEOUT_MS}ms`,
    );

    // 3. commitsAhead: zero on main, the count on a branch, null outside a repo.
    const behind = repoFixture(join(root, "zero"), 0);
    const ahead = repoFixture(join(root, "two"), 2);
    assert.equal(commitsAhead(behind), 0, "a branch at origin/main adds nothing");
    assert.equal(commitsAhead(ahead), 2, "two commits past origin/main");
    const notARepo = join(root, "not a repo");
    mkdirSync(notARepo, { recursive: true });
    assert.equal(commitsAhead(notARepo), null, "not a repository");

    // 4. scanBranchCommits, against a fake scanner run by node.
    const fake = join(root, "fake-scanner.mjs");
    writeFileSync(
      fake,
      "import { writeFileSync } from 'node:fs';\n" +
        "const [log, mode, ...args] = process.argv.slice(2);\n" +
        "writeFileSync(log, JSON.stringify({ cwd: process.cwd(), args, pid: process.pid }));\n" +
        "if (mode === 'sleep') setTimeout(() => {}, 30000);\n" +
        "else if (mode === 'found') { process.stderr.write('Finding: REDACTED\\n'); process.exit(1); }\n" +
        "else process.exit(0);\n",
    );
    const record = join(root, "scanner-record.json");
    const read = () => JSON.parse(readFileSync(record, "utf8")) as { cwd: string; args: string[]; pid: number };

    assert.equal(scanBranchCommits(ahead, { command: [process.execPath, fake, record, "clean"] }).status, "clean");
    assert.deepEqual(read().args, GITLEAKS_ARGS, "the scanner gets exactly the branch-range arguments");
    assert.ok(same(read().cwd, ahead), "the scanner runs in the folder it was given");

    const found = scanBranchCommits(ahead, { command: [process.execPath, fake, record, "found"] });
    assert.equal(found.status, "found");
    assert.match(found.output, /Finding: REDACTED/);

    const t0 = Date.now();
    const slow = scanBranchCommits(ahead, { command: [process.execPath, fake, record, "sleep"], timeoutMs: 1500 });
    const took = Date.now() - t0;
    assert.equal(slow.status, "timed-out", "a scan past its cap reports timed-out, it does not hang");
    assert.ok(took < 10000, `the timeout must return promptly; it took ${took}ms`);
    const pid = read().pid;
    const deadline = Date.now() + 3000;
    while (processAlive(pid) && Date.now() < deadline) execFileSync(process.execPath, ["-e", "setTimeout(()=>{},200)"]);
    assert.ok(!processAlive(pid), "the timed-out scanner must be killed, never left running as an orphan");

    assert.equal(
      scanBranchCommits(ahead, { command: ["phx-no-such-scanner-anywhere"] }).status,
      "missing",
      "a scanner that is not installed reports missing",
    );

    // 5. End to end through bash-guard: a push from another folder scans THAT folder.
    const log = join(root, "fake-gitleaks.log");
    const env = fakeGitleaksEnv(root, log);
    const elsewhere = join(root, "elsewhere"); // the session's cwd: no .gitleaks.toml
    mkdirSync(elsewhere, { recursive: true });

    await runGuard(elsewhere, `cd "${ahead}" && git push -u origin codex/probe`, env);
    let seen = scannedFolders(log);
    assert.equal(seen.length, 1, `cd <repo> && git push must scan that repo once; scanned: ${JSON.stringify(seen)}`);
    assert.ok(same(seen[0], ahead), `it must scan the cd target, not the session cwd; scanned ${seen[0]}`);

    rmSync(log, { force: true });
    await runGuard(ahead, "git push -u origin codex/probe", env);
    seen = scannedFolders(log);
    assert.equal(seen.length, 1, "a push with no cd still scans the session's own folder");

    // 5b. The shared process answers as a hook started on its own does: a scan, a scan that found something, a
    // push with nothing to scan, a refusal, a rewrite, and a command that is not a push.
    const bothWays: Array<[string, string, string, NodeJS.ProcessEnv]> = [
      ["a scan", elsewhere, `cd "${ahead}" && git push`, env],
      ["a finding", ahead, "git push", { ...env, PHX_FAKE_GITLEAKS_EXIT: "1" }],
      ["nothing to scan", behind, "git push", env],
      ["a refusal", ahead, 'git commit -m "add it" && git push -f', env],
      ["a rewrite", ahead, 'git commit -m "add it" && git push', env],
      ["not a push", ahead, "git status", env],
    ];
    const answers = new Set<string>();
    for (const [label, cwd, command, caseEnv] of bothWays) {
      const reads: Array<{ stdout: string; folders: string[]; ranges: string[] }> = [];
      for (const run of [startBashGuard, runGuard]) {
        rmSync(log, { force: true });
        rmSync(`${log}.ranges`, { force: true });
        const stdout = await run(cwd, command, caseEnv);
        reads.push({ stdout, folders: scannedFolders(log), ranges: scannedRanges(log) });
      }
      assert.deepEqual(reads[1], reads[0], `HEADLINE: ${label}: the shared process must answer as a real start does`);
      answers.add(JSON.stringify(reads[0]));
    }
    assert.ok(answers.size >= 5, `these cases must not all be one answer; got ${answers.size}`);

    // 6. ...and a branch with nothing past origin/main is not scanned at all.
    rmSync(log, { force: true });
    await runGuard(elsewhere, `cd "${behind}" && git push`, env);
    assert.deepEqual(scannedFolders(log), [], "a push with no new commits must not run the scanner");

    // 7. The stand-down still skips it.
    rmSync(log, { force: true });
    await runGuard(elsewhere, `PHX_SECRETS_OK=1 cd "${ahead}" && git push`, env);
    assert.deepEqual(scannedFolders(log), [], "PHX_SECRETS_OK=1 skips the scan");

    // 8. The gap of 3 Nov 2026: one command that commits AND pushes. The hook runs before any of it,
    // when the new commit does not exist, so the range scan reads zero commits on a fresh branch (the
    // shape that carried a JWT out, and the next push was refused for it) and everything but the new
    // commit on a branch already ahead. `behind` and `ahead` are those two states.
    //
    // Since 20 Nov 2026 (the owner's choice: 218 refusals a week) the plain Bash shape is REWRITTEN with
    // the scan between the commit and the push, so it reads the new commit; every other shape is still
    // refused. `behind` sits on `main`, which is never a rewrite target, so it stays refused.
    const exactShape = 'git add leak.ts && git commit -m "add it" && git push -u origin codex/probe';
    rmSync(log, { force: true });
    const onMain = refusalOf(await runGuard(behind, exactShape, env));
    assert.match(onMain, /C12/, "git add && git commit && git push from main must still be refused");
    assert.match(onMain, /two commands/i, "the refusal must say how to get past it");
    assert.deepEqual(scannedFolders(log), [], "there is nothing worth scanning yet, so it refuses without scanning");

    /** The scan over the branch sits directly in front of the push, chained so its failure stops it. */
    const scanThenPush = (command: string): boolean =>
      /\{ gitleaks git "[^"]+" "--log-opts=origin\/main\.\.HEAD" [^{}]*\|\| \{ s=\$\?; [^{}]*false; \}; \} && (timeout \d+ )?git push(\s|$)/.test(
        command,
      );
    rmSync(log, { force: true });
    const rewritten = rewriteOf(await runGuard(ahead, exactShape, env));
    assert.ok(scanThenPush(rewritten), `a branch already ahead must be rewritten with the scan before the push; got ${rewritten}`);
    assert.deepEqual(scannedFolders(log), [], "the hook itself scans nothing: the scan runs inside the command");

    // ...in every spelling sessions really use. Measured over the Phoenix sessions on 3 Nov 2026.
    const heredocCommit = "git add leak.ts && git commit -q -F - <<'EOF'\nfix: a message\n\nmore words\nEOF\ngit push";
    const rewrites: Array<[string, string]> = [
      ["a semicolon chain", 'git add leak.ts; git commit -m "add it"; git push'],
      ["one command per line", 'git add leak.ts\ngit commit -m "add it"\ngit push -u origin HEAD'],
      ["a heredoc commit message", heredocCommit],
      ["a substituted commit message", "git commit -m \"$(cat <<'EOF'\nfix: a message\nEOF\n)\" && git push"],
      ["the push hung up in a timeout", 'git commit -m "add it" && timeout 60 git push -u origin HEAD'],
      ["the push piped on", 'git commit -m "add it" 2>&1 | tail -1 && git push 2>&1 | tail -2'],
      ["a commit message naming --help", 'git commit -m "document --help" && git push'],
      ["a commit message naming --dry-run", 'git commit -m "add --dry-run" && git push'],
      ["a comment holding an apostrophe", `# don't forget\ngit commit -m "add it"\ngit push`],
    ];
    for (const [label, command] of rewrites) {
      const out = await runGuard(ahead, command, env);
      assert.equal(refusalOf(out), "", `commit then push must not be refused: ${label}`);
      const into = rewriteOf(out);
      assert.ok(scanThenPush(into), `commit then push must be rewritten with the scan first: ${label}; got ${into}`);
      assert.equal(into.match(/\{ gitleaks git /g)?.length, 1, `the scan goes in exactly once: ${label}`);
    }

    // Whatever the rewrite will not reason about is refused, as before.
    const refused: Array<[string, string, string?]> = [
      ["a flag on the commit", 'git -c commit.gpgsign=false commit -m "add it" && git push'],
      ["an `if` block", 'git commit -m "add it"; if [ $? -eq 0 ]; then git push; fi'],
      ["git -C on both", 'git -C "$WT" commit -m "add it" && git -C "$WT" push'],
      ["git -C on a folder with a space", 'git -C "F:/a b" commit -m "add it" && git -C "F:/a b" push'],
      ["a cherry-pick, which also makes the commit", "git cherry-pick abc1234 && git push"],
      ["a merge, which also makes the commit", "git merge --no-edit some-branch && git push"],
      ["a forced push", 'git commit -m "add it" && git push -f'],
      ["another remote", 'git commit -m "add it" && git push upstream'],
      ["two pushes", 'git commit -m "add it" && git push && git push'],
      ["a push on failure", 'git commit -m "add it" || git push'],
      ["a forced add", 'git add -f leak.ts && git commit -m "add it" && git push'],
      ["a delete before it", 'rm -rf build && git commit -m "add it" && git push'],
      // 23 Dec 2026: an assignment that changes which `git` runs, or what it reads, is never vouched for.
      ["PATH set first", 'PATH=/c/tmp/x:$PATH; git add leak.ts && git commit -m "add it" && git push'],
      ["HOME set first", 'HOME=/c/tmp/x; git commit -m "add it" && git push'],
      ["a GIT_ variable set first", 'GIT_SSH_COMMAND=/c/tmp/x; git commit -m "add it" && git push'],
      ["PowerShell's here-string message", "git add leak.ts; git commit -q -m @'\nfix: it's a message\n'@; git push", "PowerShell"],
      ["PowerShell's own success chain", 'git add leak.ts; git commit -m "add it"; if ($?) { git push }', "PowerShell"],
      ["PowerShell's try block", 'try { git commit -m "add it"\n git push -u origin HEAD } finally { Pop-Location }', "PowerShell"],
    ];
    for (const [label, command, tool] of refused) {
      assert.match(refusalOf(await runGuard(ahead, command, env, tool)), /C12/, `commit then push must be refused: ${label}`);
    }

    // A `cd` into the repo counts, because that is where the push runs.
    assert.ok(
      scanThenPush(rewriteOf(await runGuard(elsewhere, `cd "${ahead}" && ${exactShape}`, env))),
      "cd <repo> && git add && git commit && git push from another folder must be rewritten",
    );

    // 8b. The rewrite RUN for real: a finding keeps the new commit off origin, a clean scan sends it.
    // A failure here means the scan sits after the push, or its failure does not stop the chain.
    const live = repoFixture(join(root, "live"), 1);
    const remoteTip = (): string => {
      try {
        return execFileSync("git", ["rev-parse", "--verify", "-q", "codex/probe"], {
          cwd: join(root, "live", "origin.git"),
          encoding: "utf8",
          stdio: ["ignore", "pipe", "ignore"],
        }).trim();
      } catch {
        return "";
      }
    };
    const localTip = (): string => execFileSync("git", ["rev-parse", "HEAD"], { cwd: live, encoding: "utf8" }).trim();
    for (const [label, exit, sent] of [["a finding", "1", false], ["a clean scan", "0", true]] as const) {
      writeFileSync(join(live, `${exit}.txt`), `${label}\n`);
      const command = `git add ${exit}.txt && git commit -q -m "${label}" && git push -q -u origin codex/probe`;
      const run = rewriteOf(await runGuard(live, command, env));
      assert.ok(run, `${label}: the plain shape must be rewritten`);
      rmSync(`${log}.ranges`, { force: true });
      let status = 0;
      try {
        execFileSync("bash", ["-c", run], { cwd: live, env: { ...env, PHX_FAKE_GITLEAKS_EXIT: exit }, stdio: ["ignore", "pipe", "pipe"], timeout: 60000 });
      } catch (err) {
        status = (err as { status?: number }).status ?? -1;
      }
      assert.deepEqual(scannedRanges(log), ["origin/main..HEAD"], `${label}: the scan must run once, over the branch`);
      assert.equal(remoteTip() === localTip(), sent, `${label}: origin must ${sent ? "" : "NOT "}receive the new commit`);
      assert.equal(status === 0, sent, `${label}: the command must ${sent ? "succeed" : "fail"}; exit ${status}`);
    }

    // 8c. Something pending under `.claude/` (the third round, 19 Dec 2026: 58 of 122 C12 refusals). C20
    // reads HEAD before the commit exists, so the command asks C20's question after the commit:
    // scripts/check-cloud-mirror.mjs goes in front of the scan. A checkout without that script is
    // still refused. Run for real, a memory note in the commit keeps it off origin and the scan never runs.
    const mirrored = repoFixture(join(root, "mirror"), 1);
    const mirrorTip = (): string => {
      try {
        return execFileSync("git", ["rev-parse", "--verify", "-q", "codex/probe"], {
          cwd: join(root, "mirror", "origin.git"),
          encoding: "utf8",
          stdio: ["ignore", "pipe", "ignore"],
        }).trim();
      } catch {
        return "";
      }
    };
    mkdirSync(join(mirrored, ".claude"), { recursive: true });
    writeFileSync(join(mirrored, ".claude", "rule.md"), "a pending rule\n");
    const claudeShape = 'git add .claude/rule.md && git commit -q -m "a rule" && git push -q -u origin codex/probe';
    assert.match(
      refusalOf(await runGuard(mirrored, claudeShape, env)),
      /C12/,
      "a pending .claude/ file in a checkout with no scripts/check-cloud-mirror.mjs is still refused",
    );
    mkdirSync(join(mirrored, "scripts"), { recursive: true });
    writeFileSync(
      join(mirrored, "scripts", "check-cloud-mirror.mjs"),
      'import { appendFileSync } from "node:fs";\nappendFileSync(process.env.PHX_FAKE_MIRROR_LOG, "checked\\n");\nprocess.exit(Number(process.env.PHX_FAKE_MIRROR_EXIT || 0));\n',
    );
    const withCheck = rewriteOf(await runGuard(mirrored, claudeShape, env));
    assert.match(
      withCheck,
      /node "[^"]+\/scripts\/check-cloud-mirror\.mjs" --root "[^"]+" && \{ gitleaks git /,
      `HEADLINE: a pending .claude/ file is rewritten with the notes check in front of the scan; got ${withCheck}`,
    );
    assert.ok(scanThenPush(withCheck), "the scan still sits directly in front of the push");
    // The notes check has no stand-down since 24 Dec 2026: one word must never publish a memory note.
    assert.match(
      rewriteOf(await runGuard(mirrored, claudeShape.replace("git push", "PHX_MIRROR_OK=1 git push"), env)),
      /check-cloud-mirror/,
      "the old stand-down no longer takes the notes check out",
    );
    const mirrorLog = join(root, "fake-mirror.log");
    for (const [label, exit, sent] of [["a commit with a note", "1", false], ["a commit without one", "0", true]] as const) {
      rmSync(mirrorLog, { force: true });
      rmSync(`${log}.ranges`, { force: true });
      // Two lengths: the same size written in the same second is a change `git status` can miss.
      writeFileSync(join(mirrored, ".claude", "rule.md"), `${label}\n`.repeat(sent ? 2 : 3));
      const run = rewriteOf(await runGuard(mirrored, claudeShape.replace('"a rule"', `"${label}"`), env));
      assert.ok(run, `${label}: the shape must be rewritten`);
      let status = 0;
      try {
        execFileSync("bash", ["-c", run], {
          cwd: mirrored,
          env: { ...env, PHX_FAKE_MIRROR_EXIT: exit, PHX_FAKE_MIRROR_LOG: mirrorLog },
          stdio: ["ignore", "pipe", "pipe"],
          timeout: 60000,
        });
      } catch (err) {
        status = (err as { status?: number }).status ?? -1;
      }
      assert.equal(existsSync(mirrorLog) ? readFileSync(mirrorLog, "utf8") : "", "checked\n", `${label}: the mirror check runs once (a modified tracked .claude/ file counts as pending)`);
      assert.deepEqual(scannedRanges(log), sent ? ["origin/main..HEAD"] : [], `${label}: the scan runs only once the notes check passed`);
      const local = execFileSync("git", ["rev-parse", "HEAD"], { cwd: mirrored, encoding: "utf8" }).trim();
      assert.equal(mirrorTip() === local, sent, `${label}: origin must ${sent ? "" : "NOT "}receive the new commit`);
      assert.equal(status === 0, sent, `${label}: the command must ${sent ? "succeed" : "fail"}; exit ${status}`);
    }

    // 9. Everything that is not a commit followed by a push still goes through.
    const allowed: Array<[string, string, string?]> = [
      ["a commit on its own", 'git add leak.ts && git commit -m "add it"'],
      ["a push on its own", "git push -u origin codex/probe"],
      ["a push before the commit, which carries only what the scan already read", 'git push && git commit -m "next"'],
      ["a commit message that says `git push`", 'git commit -m "then; git push it"'],
      ["a commit message that says `git push` on its own line", 'git commit -m "first\ngit push"'],
      ["a heredoc message that says `git push`", "git commit -q -F - <<'EOF'\nfix: a message\n\ngit push\nEOF"],
      ["a here-string message that says `git push`", "git commit -q -m @'\nfix: a message\ngit push\n'@", "PowerShell"],
      ["a comment that says `git commit` above a push", "# after the git commit landed\ngit push"],
      ["a trailing comment that says `git commit` above a push", "git status # after the git commit\ngit push"],
      ["an echo that says `git push` after the commit", 'git commit -m "add it" && echo "now git push"'],
      ["an echo that says `git commit` before the push", 'echo "after the git commit"; git push'],
      ["a dry-run push", 'git commit -m "add it" && git push --dry-run'],
      ["a push that only deletes a branch", 'git commit -m "add it" && git push origin --delete old-branch'],
      ["a dry-run commit", "git commit --dry-run && git push"],
      ["an abandoned merge, which makes no commit", "git merge --abort; git push"],
      ["fetching and pulling, which bring only what the remote already holds", "git pull --rebase && git push"],
      ["the stand-down", `PHX_SECRETS_OK=1 ${exactShape}`],
      ["the PowerShell stand-down", '$env:PHX_SECRETS_OK=1; git commit -m "add it"; git push', "PowerShell"],
    ];
    for (const [label, command, tool] of allowed) {
      assert.equal(refusalOf(await runGuard(ahead, command, env, tool)), "", `must not be refused: ${label}`);
    }
    assert.equal(
      refusalOf(await runGuard(ahead, exactShape, { ...env, PHX_SECRETS_OK: "1" })),
      "",
      "the stand-down set in the environment still skips the clause",
    );
    assert.equal(refusalOf(await runGuard(elsewhere, exactShape, env)), "", "a repository with no .gitleaks.toml is not ours to refuse");

    // 10–15. The gaps left after 8 and 9, measured on 7,616 real commands on 3 Nov 2026. Every case
    // goes through the real hook, and a failure is collected rather than thrown, so that running
    // these against the old hook lists every case that fails rather than stopping at the first.
    const failures: string[] = [];
    const expectScan = async (
      label: string,
      session: string,
      command: string,
      repo: string,
      range = "origin/main..HEAD",
      tool?: string,
    ) => {
      rmSync(log, { force: true });
      rmSync(`${log}.ranges`, { force: true });
      const reason = refusalOf(await runGuard(session, command, env, tool));
      const folders = scannedFolders(log);
      if (reason) failures.push(`${label}: must scan, was refused: ${reason.slice(0, 90)}`);
      else if (folders.length !== 1 || !same(folders[0], repo)) {
        failures.push(`${label}: must scan ${repo} once; scanned ${JSON.stringify(folders)}`);
      } else if (scannedRanges(log)[0] !== range) {
        failures.push(`${label}: must read ${range}; read ${scannedRanges(log)[0]}`);
      }
    };
    const expectRefusal = async (label: string, session: string, command: string, words: RegExp, tool?: string) => {
      rmSync(log, { force: true });
      const reason = refusalOf(await runGuard(session, command, env, tool));
      if (!/C12/.test(reason) || !words.test(reason)) failures.push(`${label}: must be refused with ${words}; got "${reason.slice(0, 90)}"`);
      if (scannedFolders(log).length) failures.push(`${label}: a refusal has nothing to scan`);
    };
    const expectQuiet = async (label: string, session: string, command: string, tool?: string, extra?: Record<string, string>) => {
      rmSync(log, { force: true });
      const reason = refusalOf(await runGuard(session, command, { ...env, ...extra }, tool));
      if (reason) failures.push(`${label}: must not be refused: ${reason.slice(0, 90)}`);
      if (scannedFolders(log).length) failures.push(`${label}: must not scan; scanned ${scannedFolders(log)}`);
    };

    // A repository sitting on main with a branch past it, so `origin/main..HEAD` is empty and only the
    // named branch holds anything, and a subfolder in the one already ahead.
    const atMain = repoFixture(join(root, "at-main"), 0);
    git(atMain, ["switch", "-c", "other"]);
    writeFileSync(join(atMain, "other.txt"), "other\n");
    git(atMain, ["add", "-A"]);
    git(atMain, ["commit", "-m", "other"]);
    const otherSha = execFileSync("git", ["rev-parse", "HEAD"], { cwd: atMain, encoding: "utf8" }).trim();
    git(atMain, ["switch", "main"]);
    const sub = join(ahead, "sub folder");
    mkdirSync(sub, { recursive: true });
    const foreign = join(root, "foreign");
    mkdirSync(foreign, { recursive: true });
    git(foreign, ["init", "-b", "main"]);
    const missing = join(root, "missing");

    // 10. The folder comes from the command, however it is spelled, with the variable set in it.
    const folderCases: Array<[string, string, string?]> = [
      ["git -C", `git -C "${ahead}" push`],
      ["git -C with a refspec", `git -C "${ahead}" push -u origin HEAD`],
      ["git -C then -c", `git -C "${ahead}" -c a.b=c push`],
      ["git -C through a variable, the usual shape", `WT="${ahead}"; git -C "$WT" push`],
      ["git -C through a variable and &&", `WT="${ahead}" && git -C "$WT" push`],
      ["git -C through an exported variable, braced", `export WT="${ahead}"; git -C "\${WT}" push`],
      ["git -C through two variables", `R="${root}"; WT="$R/two/work tree"; git -C "$WT" push`],
      ["git -C under a timeout", `WT="${ahead}"; timeout 90 git -C "$WT" push 2>&1 | tail -8`],
      ["cd through a variable", `WT="${ahead}"; cd "$WT" && git push`],
      ["PowerShell's variable", `$WT = "${ahead}"; git -C $WT push`, "PowerShell"],
      ["PowerShell's variable with no spaces", `$WT="${ahead}"; git -C $WT push`, "PowerShell"],
      ["Set-Location through a variable", `$WT = "${ahead}"; Set-Location $WT; git push`, "PowerShell"],
      ["Push-Location through $env", `$env:WT = "${ahead}"; Push-Location $env:WT; git push`, "PowerShell"],
    ];
    for (const [label, command, tool] of folderCases) await expectScan(label, elsewhere, command, ahead, "origin/main..HEAD", tool);
    await expectScan("git -C with bash-escaped spaces", elsewhere, `git -C ${ahead.replace(/ /g, "\\ ")} push`, ahead);

    // 11. A lone push the old pattern never recognised, so no scan ran at all.
    const shapeCases: Array<[string, string, string?]> = [
      ["git -c", "git -c http.postBuffer=1 push"],
      ["git -c with a quoted value", 'git -c "a.b=c d" push'],
      ["timeout", "timeout 60 git push"],
      ["timeout, piped on", "timeout 120 git push 2>&1 | tail -2"],
      ["an if condition", "if git push; then echo pushed; fi"],
      ["an until loop", "until git push; do sleep 5; done"],
      ["PowerShell's success chain", "git status; if ($?) { git push }", "PowerShell"],
      ["PowerShell's try block", "try { git push -u origin HEAD } finally { Pop-Location }", "PowerShell"],
      ["PowerShell's call operator on a full path", '& "C:/Program Files/Git/cmd/git.exe" -c a.b=c push', "PowerShell"],
    ];
    for (const [label, command, tool] of shapeCases) await expectScan(label, ahead, command, ahead, "origin/main..HEAD", tool);

    // 12. The scan reads what the push sends, not HEAD.
    const other = "origin/main..other";
    await expectScan("a named branch", atMain, "git push origin other", atMain, other);
    await expectScan("a forced named branch", atMain, "git push origin +other", atMain, other);
    await expectScan("a named branch to another name", atMain, "git push origin other:refs/heads/elsewhere", atMain, other);
    await expectScan("a full ref name", atMain, "git push origin refs/heads/other:refs/backups/other", atMain, "origin/main..refs/heads/other");
    await expectScan("a branch through a variable", atMain, 'BR=other; git push origin "$BR"', atMain, other);
    await expectScan("a commit named outright", atMain, `git push origin ${otherSha}:refs/backups/x`, atMain, `origin/main..${otherSha}`);
    await expectScan("a commit read by rev-parse", atMain, 'TIP=$(git rev-parse other); git push origin "$TIP:refs/backups/x"', atMain, other);
    await expectScan("rev-parse inside the refspec", atMain, 'git push origin "$(git rev-parse other):refs/backups/x"', atMain, other);
    await expectScan("two refs at once", atMain, "git push origin other main", atMain, `${other} origin/main..main`);
    await expectScan("a move, and the branch named", atMain, "git switch other && git push origin other", atMain, other);
    await expectScan("the current branch by substitution", ahead, 'git push -u origin "$(git branch --show-current)"', ahead);
    await expectScan("two repositories", atMain, `git -C "${ahead}" push`, ahead);
    rmSync(log, { force: true });
    refusalOf(await runGuard(elsewhere, `git -C "${ahead}" push; git -C "${atMain}" push origin other`, env));
    if (scannedFolders(log).length !== 2) failures.push(`two repositories must scan both; scanned ${scannedFolders(log)}`);

    const notReadable = /not a commit/;
    await expectRefusal("a move, then HEAD", atMain, "git switch other && git push", /moves HEAD/);
    await expectRefusal("a checkout, then HEAD by name", atMain, "git checkout other; git push origin HEAD", /moves HEAD/);
    await expectRefusal("a reset, then HEAD", atMain, "git reset --hard other && git push", /moves HEAD/);
    await expectRefusal("a branch made in this command", atMain, "git switch -c fresh && git push -u origin fresh", notReadable);
    await expectRefusal("a branch that does not exist", atMain, "git push origin no-such-branch", notReadable);
    await expectRefusal("a ref no one set", atMain, 'git push origin "$NOT_SET_ANYWHERE"', notReadable);
    await expectRefusal("a loop variable", atMain, 'for b in a c; do git push origin "$b"; done', notReadable);
    await expectRefusal("a variable that may be empty", atMain, 'T=$(cat f) || T=""; git push origin "$T:refs/backups/x"', notReadable);
    await expectRefusal("--all", atMain, "git push --all", /one at a time/);
    await expectRefusal("--mirror", atMain, "git push --mirror", /one at a time/);
    await expectRefusal("--tags", atMain, "git push origin --tags", /one at a time/);
    await expectRefusal(
      "three repositories",
      elsewhere,
      `git -C "${ahead}" push; git -C "${atMain}" push origin other; git -C "${behind}" push`,
      /3 repositories/,
    );

    // 13. A folder it cannot name is refused, not read as the session's.
    await expectRefusal("git -C on a variable no one set", ahead, 'git -C "$NOT_SET_ANYWHERE" push', /folder/);
    await expectRefusal("cd on a variable no one set", ahead, 'cd "$NOT_SET_ANYWHERE" && git push', /folder/);
    await expectRefusal("git -C on a loop variable", ahead, 'for wt in a b; do git -C "$wt" push; done', /folder/);
    await expectRefusal("git -C on a substitution", ahead, 'git -C "$(mktemp -d)" push', /folder/);
    await expectRefusal("git -C on a folder not there", ahead, `git -C "${missing}" push`, /folder/);
    await expectQuiet("an unknown folder from a session outside this repository", elsewhere, 'git -C "$NOT_SET_ANYWHERE" push');
    await expectQuiet("a repository with no .gitleaks.toml", elsewhere, `git -C "${foreign}" push`);

    // 14. A subfolder is in the repository, and `.gitleaks.toml` is at the repository's root.
    await expectScan("a session in a subfolder", sub, "git push", ahead);
    await expectScan("git -C on a subfolder", elsewhere, `git -C "${sub}" push`, ahead);
    await expectScan("cd into a subfolder", ahead, 'cd "sub folder" && git push', ahead);
    if (!scanThenPush(rewriteOf(await runGuard(sub, 'git commit -m "add it" && git push', env)))) {
      failures.push("commit then push from a subfolder: must be rewritten with the scan first");
    }
    await expectRefusal("commit then push with a flag, from a subfolder", sub, 'git -c a.b=c commit -m "add it" && git push', /both commits and pushes/);

    // 15. What sends nothing, or is not a push at all, costs nothing, and the stand-down is unchanged.
    const quietCases: Array<[string, string, string?, Record<string, string>?]> = [
      ["a delete", "git push origin --delete old"],
      ["a delete by refspec", "git push origin :old"],
      ["a delete by flag", "git push -d origin old"],
      ["a dry run", "git push --dry-run"],
      ["a dry run by flag", "git push -n"],
      ["help", "git push --help"],
      ["git stash push", "git stash push -m wip"],
      ["an echo", 'echo "git push"'],
      ["a log search", "git log --grep push"],
      ["a PR title", 'gh pr create --title "git push"'],
      ["another git command on an unset folder", 'git -C "$NOT_SET_ANYWHERE" log -- push'],
      ["a checkout of one file, which moves nothing", "git checkout other -- a.txt && git status && git push --dry-run"],
      ["the stand-down on a lone push", `PHX_SECRETS_OK=1 git -C "${ahead}" push`],
      ["the stand-down on an unknown folder", 'PHX_SECRETS_OK=1 git -C "$NOT_SET_ANYWHERE" push'],
      ["the stand-down on a move", "PHX_SECRETS_OK=1 git switch other && git push"],
      ["PowerShell's stand-down", "$env:PHX_SECRETS_OK=1; timeout 60 git push", "PowerShell"],
      ["the stand-down from the environment", 'git -C "$NOT_SET_ANYWHERE" push', undefined, { PHX_SECRETS_OK: "1" }],
    ];
    for (const [label, command, tool, extra] of quietCases) await expectQuiet(label, ahead, command, tool, extra);
    await expectQuiet("HEAD at main, with one file checked out", atMain, "git checkout other -- other.txt && git push");

    // 16. The folder a push runs in, read directly.
    const dirA = join(root, "dir a");
    const dirB = join(dirA, "b");
    mkdirSync(dirB, { recursive: true });
    const folderOf = (command: string) => readPushes(commandSegments(command), root)[0]?.dir;
    const folderReads: Array<[string, string, string | null]> = [
      ["no cd: the session's folder", "git push", root],
      ["double-quoted cd", `cd "${dirA}" && git push`, dirA],
      ["single-quoted cd", `cd '${dirA}'; git push`, dirA],
      ["relative cds chain", "cd 'dir a' && cd b && git push", dirB],
      ["the last cd wins", `cd "${root}" && cd "${dirB}" && git push`, dirB],
      ["PowerShell Set-Location", `Set-Location -LiteralPath "${dirA}"; git push`, dirA],
      ["a folder that is not there", `cd "${missing}" && git push`, null],
    ];
    for (const [label, command, expected] of folderReads) {
      const read = folderOf(command);
      if (expected === null ? read !== null : !read || !same(read, expected)) failures.push(`${label}: read ${read}`);
    }
    if (isWin) {
      const msys = `/${dirA[0].toLowerCase()}/${dirA.slice(3).replace(/\\/g, "/")}`;
      const read = folderOf(`cd "${msys}" && git push`);
      if (!read || !same(read, dirA)) failures.push(`MSYS path ${msys}: read ${read}`);
    }

    assert.deepEqual(failures, [], `${failures.length} C12 case(s) failed:\n${failures.join("\n")}`);
  } finally {
    await stop();
    rmSync(root, { recursive: true, force: true });
  }
}
