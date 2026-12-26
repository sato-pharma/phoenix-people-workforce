// bash-guard C21 — a `gh pr merge` of a PR whose checks are red, still running or not reported on its
// head commit must be REFUSED, and a green one must go straight through.
//
// WHY THIS EXISTS (2026-11-04). The repository moved to a personal account on the free plan, where a
// private repository's `branches/main/protection` answers 403: GitHub stopped refusing a merge on red,
// and nothing in the hook refused it either. Measured that day against the live API: PR 18 red on
// `checks`, PR 20 with `validate` still running — both were mergeable with one command.
//
// Three layers, each of which a regression would have to get past:
//   1. the verdict itself (scripts/merge-checks-verdict.mjs), driven directly;
//   2. the REAL hook as a subprocess, with a `gh` shim on PATH answering the reads it makes — so the
//      PR-number parsing, the repo read, the AGENTS.md fallback and the refusal text are all exercised;
//   3. the declaration the fallback reads — AGENTS.md §2 must still name a pair the hook can use.
// `tests/required-check-names.test.ts` already holds that declaration against ci.yml's jobs, so the
// fallback can never name a check ci.yml does not run.

import { strict as assert } from "node:assert";
import { execFileSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { describeVerdict, mergeChecksVerdict } from "../scripts/merge-checks-verdict.mjs";
import { declaredRequiredChecks, REPO } from "../scripts/required-check-names.mjs";
import { envWithPathFirst } from "./support/path-env.ts";

const guardPath = resolve(".claude/hooks/bash-guard.mjs");
const SHA = "0123456789abcdef0123456789abcdef01234567";

type Decision = { decision: "allow" | "deny"; reason: string };
type Run = { id?: number; name: string; status: string; conclusion: string | null; app?: { slug: string } };

const run = (name: string, status: string, conclusion: string | null, id = 1, app = "github-actions"): Run => ({
  id,
  name,
  status,
  conclusion,
  app: { slug: app },
});

/**
 * A `gh` on PATH that answers by the first keyword its arguments contain, from a JSON table beside
 * it; `null` (or no match) exits 1, which is what a 403 or an unreachable API looks like to the hook.
 * One node script behind an sh and a cmd launcher, so the table is the same on every platform.
 */
function ghShim(dir: string, answers: Array<[string, string | null]>, slow?: { delayMs: number; log: string }): string {
  const binDir = mkdtempSync(join(dir, "bin-"));
  writeFileSync(join(binDir, "answers.json"), JSON.stringify(answers), "utf8");
  // `slow`: every call holds for delayMs and records when it started and ended, so a case can see
  // which reads ran at the same time and whether any question was asked twice.
  const timing = slow
    ? [
        `const log = ${JSON.stringify(slow.log)};`,
        "const started = Date.now();",
        `Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ${slow.delayMs});`,
        'appendFileSync(log, JSON.stringify({ args: process.argv.slice(2).join(" "), started, ended: Date.now() }) + "\\n");',
      ]
    : [];
  writeFileSync(
    join(binDir, "gh.mjs"),
    [
      'import { appendFileSync, readFileSync } from "node:fs";',
      'import { dirname, join } from "node:path";',
      'import { fileURLToPath } from "node:url";',
      'const table = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "answers.json"), "utf8"));',
      'const args = process.argv.slice(2).join(" ");',
      ...timing,
      "const hit = table.find(([key]) => args.includes(key));",
      "if (!hit || hit[1] === null) process.exit(1);",
      "process.stdout.write(hit[1]);",
    ].join("\n"),
    "utf8",
  );
  const sh = join(binDir, "gh");
  writeFileSync(sh, `#!/bin/sh\nexec "${process.execPath.replace(/\\/g, "/")}" "$(dirname "$0")/gh.mjs" "$@"\n`, "utf8");
  try {
    chmodSync(sh, 0o755);
  } catch {
    /* Windows has no execute bit; the .cmd below is what runs there */
  }
  writeFileSync(join(binDir, "gh.cmd"), `@"${process.execPath}" "%~dp0gh.mjs" %*\r\n`, "utf8");
  return binDir;
}

/** The reads C21 makes, answered for a Phoenix PR whose protection answers 403. */
function phoenixAnswers(runs: Run[], statuses: unknown[] = []): Array<[string, string | null]> {
  return [
    ["nameWithOwner", REPO],
    ["required_status_checks", null],
    ["headRefOid,baseRefName", JSON.stringify({ headRefOid: SHA, baseRefName: "main" })],
    ["check-runs", JSON.stringify(runs)],
    [`commits/${SHA}/status`, JSON.stringify(statuses)],
  ];
}

function runGuard(cwd: string, command: string, ghDir: string | null, tool = "Bash", minFiles = "0"): Decision {
  const env = envWithPathFirst(process.env, ghDir ?? mkdtempSync(join(cwd, "empty-")));
  delete env.CLAUDE_PROJECT_DIR;
  delete env.PHX_MERGE_OK;
  delete env.PHX_RED_MERGE_OK;
  // C22 (a migration not on production) runs after C21 and has its own file,
  // migration-merge-gate.test.ts; it is stood down here so every answer below is C21's.
  env.PHX_MIGRATION_MERGE_OK = "1";
  // C10 and C13 come after C21 and ask their own questions; a large file count keeps C10 quiet so
  // every answer below is C21's.
  env.PHX_MERGE_MIN_FILES = minFiles;
  const raw = execFileSync(process.execPath, [guardPath], {
    cwd,
    input: JSON.stringify({ tool_name: tool, cwd, tool_input: { command } }),
    encoding: "utf8",
    env,
    stdio: ["pipe", "pipe", "pipe"],
    timeout: 60000,
  });
  const start = raw.indexOf('{"hookSpecificOutput"');
  if (start < 0) return { decision: "allow", reason: "" };
  const output = JSON.parse(raw.slice(start)).hookSpecificOutput;
  return { decision: output.permissionDecision, reason: String(output.permissionDecisionReason ?? "") };
}

function verdictCases(): void {
  const pair = ["validate", "checks"];
  const green = [run("validate", "completed", "success"), run("checks", "completed", "success")];
  assert.equal(mergeChecksVerdict({ required: pair, runs: green }).ok, true, "both required checks passed");

  const red = mergeChecksVerdict({ required: pair, runs: [run("validate", "completed", "success"), run("checks", "completed", "failure")] });
  assert.equal(red.ok, false);
  assert.deepEqual(red.red, ["checks"], "the SECOND required check is judged too, not just the first");

  const running = mergeChecksVerdict({ required: pair, runs: [run("validate", "in_progress", null)] });
  assert.deepEqual(running.pending, ["validate"]);
  assert.deepEqual(running.missing, ["checks"], "a required check not reported yet is not a pass");

  // `checks` is skipped when `validate` fails — a skipped REQUIRED check never counts as passed.
  const skipped = mergeChecksVerdict({ required: pair, runs: [run("validate", "completed", "success"), run("checks", "completed", "skipped")] });
  assert.deepEqual(skipped.red, ["checks"]);

  // A re-run: the newest attempt (highest id) wins, whichever order the API lists them in.
  const rerun = [run("validate", "completed", "success"), run("checks", "completed", "success", 9), run("checks", "completed", "cancelled", 3)];
  assert.equal(mergeChecksVerdict({ required: pair, runs: rerun }).ok, true, "#5605's cancelled first run must not read as red");
  assert.equal(mergeChecksVerdict({ required: pair, runs: [...rerun, run("checks", "completed", "failure", 12)] }).ok, false);

  // A NON-required check is not the gate's business when the required list is known (`mobile`).
  assert.equal(mergeChecksVerdict({ required: pair, runs: [...green, run("mobile", "completed", "failure")] }).ok, true);

  // No required list (another repository, protection unreadable): nothing failing, nothing running.
  assert.equal(mergeChecksVerdict({ required: null, runs: [] }).ok, true, "a repository with no CI has nothing to wait for");
  assert.equal(mergeChecksVerdict({ required: null, runs: [run("build", "completed", "success"), run("lint", "completed", "skipped")] }).ok, true);
  assert.deepEqual(mergeChecksVerdict({ required: null, runs: [run("build", "completed", "failure")] }).red, ["build"]);
  assert.deepEqual(mergeChecksVerdict({ required: null, runs: [run("build", "queued", null)] }).pending, ["build"]);
  // The apps that sit at queued for ever hold nothing — but one that ran and failed still counts.
  assert.equal(mergeChecksVerdict({ required: null, runs: [run("Claude", "queued", null, 1, "claude")] }).ok, true);
  assert.equal(mergeChecksVerdict({ required: null, runs: [run("Vercel", "completed", "failure", 1, "vercel")] }).ok, false);
  // Commit statuses count as well as check-runs.
  assert.deepEqual(mergeChecksVerdict({ required: null, runs: [], statuses: [{ context: "deploy", state: "pending" }] }).pending, ["deploy"]);
  assert.equal(mergeChecksVerdict({ required: ["deploy"], runs: [], statuses: [{ context: "deploy", state: "success" }] }).ok, true);

  assert.match(describeVerdict(red), /red: checks/);
  assert.match(describeVerdict(running), /still running: validate/);
  assert.match(describeVerdict(running), /not reported on this commit yet: checks/);
}

function declarationCases(): void {
  const declared = declaredRequiredChecks(readFileSync(resolve("AGENTS.md"), "utf8"));
  assert.ok(Array.isArray(declared.names) && declared.names.length > 0, "AGENTS.md §2 must still declare the required checks — C21's fallback reads it");
  for (const name of declared.names ?? []) {
    assert.match(
      readFileSync(resolve(".github/workflows/ci.yml"), "utf8"),
      new RegExp(`^  ${name}:`, "m"),
      `ci.yml must define the declared required job \`${name}\``,
    );
  }
}

function hookCases(): void {
  const dir = mkdtempSync(join(tmpdir(), "phx-merge-checks-"));
  try {
    const green = [run("validate", "completed", "success"), run("checks", "completed", "success"), run("mobile", "completed", "skipped")];

    const allowGreen = runGuard(dir, "gh pr merge 17 --squash", ghShim(dir, phoenixAnswers(green)));
    assert.equal(allowGreen.decision, "allow", `a green PR must merge: ${allowGreen.reason}`);

    const red = runGuard(dir, "gh pr merge 18 --squash", ghShim(dir, phoenixAnswers([run("validate", "completed", "success"), run("checks", "completed", "failure")])));
    assert.equal(red.decision, "deny", "a PR red on a required check must be refused");
    assert.match(red.reason, /^C21 /);
    assert.match(red.reason, /PR #18/);
    assert.match(red.reason, /red: checks/);
    // 403 on protection: the names came from AGENTS.md, and the refusal says which list it judged.
    assert.match(red.reason, /required checks \(validate, checks\)/);
    assert.match(red.reason, /PHX_RED_MERGE_OK=1 <the same command>/);

    const pending = runGuard(dir, "gh pr merge --squash 20", ghShim(dir, phoenixAnswers([run("validate", "in_progress", null)])));
    assert.equal(pending.decision, "deny", "a PR whose checks are still running must be refused");
    assert.match(pending.reason, /still running: validate/);
    assert.match(pending.reason, /not reported on this commit yet: checks/);

    // A non-required check red does not hold a Phoenix merge — `mobile` is not in the gate.
    const mobileRed = runGuard(dir, "gh pr merge 21", ghShim(dir, phoenixAnswers([...green.slice(0, 2), run("mobile", "completed", "failure")])));
    assert.equal(mobileRed.decision, "allow", mobileRed.reason);

    // FAILS CLOSED: a gh that answers nothing refuses the merge rather than waving it through.
    const blind = runGuard(dir, "gh pr merge 22 --squash", ghShim(dir, []));
    assert.equal(blind.decision, "deny", "an unreadable check state must refuse, never allow");
    assert.match(blind.reason, /could not read the checks/);

    const ps = runGuard(dir, "gh pr merge 18 --squash", ghShim(dir, phoenixAnswers([run("validate", "completed", "failure")])), "PowerShell");
    assert.match(ps.reason, /\$env:PHX_RED_MERGE_OK=1; <the same command>/, "PowerShell gets its own stand-down spelling");

    // The stand-down, both spellings, and help — none of them reads anything.
    for (const cmd of ["PHX_RED_MERGE_OK=1 gh pr merge 18 --squash", "$env:PHX_RED_MERGE_OK=1; gh pr merge 18 --squash", "gh pr merge --help"]) {
      assert.equal(runGuard(dir, cmd, ghShim(dir, [])).decision, "allow", `${cmd} must be allowed`);
    }
    // PHX_MERGE_OK is C10's word ("this small PR may ship alone") — it must NOT pass a red merge.
    const sizeWord = runGuard(dir, "PHX_MERGE_OK=1 gh pr merge 18 --squash", ghShim(dir, phoenixAnswers([run("validate", "completed", "failure")])));
    assert.equal(sizeWord.decision, "deny", "PHX_MERGE_OK must not stand C21 down");

    // Not a merge at all.
    for (const cmd of ["gh pr view 18", "gh pr checks 18", "git merge origin/main", 'git commit -m "gh pr merge 18 later"']) {
      assert.equal(runGuard(dir, cmd, ghShim(dir, [])).decision, "allow", `${cmd} must be allowed`);
    }

    // 23 Dec 2026 — THE MERGE IS FOUND WORD BY WORD, WHEREVER IT STANDS. Until then it had to stand bare at
    // a command position, so each of these walked past C21, C22 and C10 without a single read.
    const redAnswers = phoenixAnswers([run("validate", "completed", "success"), run("checks", "completed", "failure")]);
    for (const wrapped of [
      "timeout 120 gh pr merge 18 --squash",
      "if true; then gh pr merge 18 --squash; fi",
      'bash -c "gh pr merge 18 --squash"',
      "cd . && gh pr merge 18 --squash 2>&1 | tail -3",
      "gh pr merge 18 --squash --match-head-commit 1234567",
    ]) {
      const refused = runGuard(dir, wrapped, ghShim(dir, redAnswers));
      assert.equal(refused.decision, "deny", `a red merge is refused wherever it stands in the command: ${wrapped}`);
      assert.match(refused.reason, /PR #18/, `and it is judged on the PR its own words name: ${wrapped}`);
    }
    assert.equal(runGuard(dir, "timeout 120 gh pr merge 17 --squash", ghShim(dir, phoenixAnswers(green))).decision, "allow", "a green merge behind a timeout still merges");

    // THE TARGET COMES FROM THE MERGE'S OWN WORDS. The first number anywhere after it used to be taken,
    // so this one was judged as PR 20; and a URL was ignored, so it was judged as this branch's own PR.
    const later = runGuard(dir, "gh pr merge --squash && sleep 20", ghShim(dir, redAnswers));
    assert.equal(later.decision, "deny");
    assert.doesNotMatch(later.reason, /PR #20/, "a number in a LATER command is not the PR being merged");
    const byUrl = runGuard(dir, `gh pr merge https://github.com/${REPO}/pull/18 --squash`, ghShim(dir, redAnswers));
    assert.equal(byUrl.decision, "deny", "a pull-request URL is a target like any other");
    assert.match(byUrl.reason, /PR #18/, "the URL is read as its number, never as this branch's own PR");

    // A target it cannot pin to one PR is refused, never judged on another PR's checks — green answers here.
    const unpinned: Array<[string, RegExp]> = [
      ["gh pr merge codex/some-branch --squash", /names its PR as `codex\/some-branch`, not as a number/],
      ["gh pr merge $PR --squash", /not as a number/],
      ["cd ../elsewhere && gh pr merge --squash", /names no PR and runs other commands first/],
      ["gh pr merge 17 --squash && gh pr merge 18 --squash", /merges more than one PR/],
    ];
    for (const [cmd, why] of unpinned) {
      const refused = runGuard(dir, cmd, ghShim(dir, phoenixAnswers(green)));
      assert.equal(refused.decision, "deny", `${cmd} must be refused: the checks cannot tell which PR it merges`);
      assert.match(refused.reason, why);
      assert.match(refused.reason, /gh pr merge <number> --squash/, "and the refusal names the command that works");
    }
    assert.equal(
      runGuard(dir, "PHX_RED_MERGE_OK=1 gh pr merge codex/some-branch --squash", ghShim(dir, [])).decision,
      "allow",
      "with the red-merge and the migration stand-downs both given, nothing is left for a number to answer",
    );

    // A merge through the API is read by none of the clauses, so it is refused outright; a READ of the
    // same address (is it merged?) is not a merge.
    for (const api of [
      `gh api -X PUT repos/${REPO}/pulls/18/merge -f merge_method=squash`,
      `gh api --method PUT repos/${REPO}/pulls/18/merge`,
      "gh api graphql -f query='mutation { mergePullRequest(input: {pullRequestId: \"x\"}) { clientMutationId } }'",
    ]) {
      const refused = runGuard(dir, api, ghShim(dir, phoenixAnswers(green)));
      assert.equal(refused.decision, "deny", `an API merge must be refused: ${api}`);
      assert.match(refused.reason, /through `gh api`/);
    }
    assert.equal(runGuard(dir, `gh api repos/${REPO}/pulls/18/merge`, ghShim(dir, [])).decision, "allow", "asking whether a PR is merged is a read");

    // ANOTHER repository with no readable protection: judged on every check, and a repo with no CI passes.
    const other = (runs: Run[]): Array<[string, string | null]> => [
      ["required_status_checks", null],
      ["headRefOid,baseRefName", JSON.stringify({ headRefOid: SHA, baseRefName: "main" })],
      ["check-runs", JSON.stringify(runs)],
      [`commits/${SHA}/status`, "[]"],
    ];
    const noCi = runGuard(dir, "gh pr merge 50 --repo Omar-3-xx/phoenix-next --squash", ghShim(dir, other([])));
    assert.equal(noCi.decision, "allow", `a repository with no CI must merge: ${noCi.reason}`);
    const otherRed = runGuard(dir, "gh pr merge 50 -R Omar-3-xx/phoenix-next", ghShim(dir, other([run("build", "completed", "failure")])));
    assert.equal(otherRed.decision, "deny");
    assert.match(otherRed.reason, /omar-3-xx\/phoenix-next/);
    assert.match(otherRed.reason, /every check on the commit/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * A READ THAT FAILED IS ASKED AGAIN; AN ANSWER NEVER IS (26 Dec 2026). One lost read used to refuse the
 * merge: 73 in a week, on 46 green pull requests. The `gh` here fails the check-runs read `lost` times with
 * the text `says`, then answers, and logs every call.
 */
function retryCases(): void {
  const dir = mkdtempSync(join(tmpdir(), "phx-merge-retry-"));
  try {
    const green = [run("validate", "completed", "success"), run("checks", "completed", "success")];
    const red = [run("validate", "completed", "success"), run("checks", "completed", "failure")];
    const merge = (runs: Run[], lost: number, says: string) => {
      const log = join(mkdtempSync(join(dir, "log-")), "calls.jsonl");
      const bin = ghShim(dir, phoenixAnswers(runs), { delayMs: 0, log });
      const shim = join(bin, "gh.mjs");
      const source = readFileSync(shim, "utf8");
      const answer = "const hit = table.find(";
      assert.ok(source.includes(answer), "the shim's answer line has moved");
      const failing = [
        'const before = readFileSync(' + JSON.stringify(log) + ', "utf8").trim().split("\\n").filter((l) => l.includes("check-runs")).length;',
        `if (args.includes("check-runs") && before <= ${lost}) { process.stderr.write(${JSON.stringify(says)}); process.exit(1); }`,
      ].join("\n");
      writeFileSync(shim, source.replace(answer, () => `${failing}\n${answer}`), "utf8");
      const out = runGuard(dir, `gh pr merge 17 --squash --repo ${REPO}`, bin);
      const calls = readFileSync(log, "utf8").trim().split(/\r?\n/);
      return { ...out, asked: calls.filter((l) => l.includes("check-runs")).length, protection: calls.filter((l) => l.includes("required_status_checks")).length };
    };
    const blip = 'Get "https://api.github.com/": net/http: TLS handshake timeout';

    const passed = merge(green, 1, blip);
    assert.equal(passed.decision, "allow", `one lost read must not refuse a green merge: ${passed.reason}`);
    assert.equal(passed.asked, 2);
    assert.equal(passed.protection, 1, "protection has a fallback of its own, so its 403 is never asked again");

    const stillRed = merge(red, 1, blip);
    assert.equal(stillRed.decision, "deny", "a red answer after a lost read is still red");
    assert.match(stillRed.reason, /red: checks/);
    assert.equal(merge(red, 0, blip).asked, 1, "a red ANSWER is never asked again");

    const never = merge(green, 99, blip);
    assert.equal(never.decision, "deny", "a read that never answers still refuses the merge");
    assert.equal(never.asked, 3);
    assert.match(never.reason, /could not read the checks[\s\S]*TLS handshake timeout; asked 3 times/, "and the refusal names what failed");

    const noAccess = merge(green, 99, "gh: Not Found (HTTP 404)");
    assert.equal(noAccess.decision, "deny");
    assert.equal(noAccess.asked, 1, "GitHub answered: asking again gets the same answer");
    assert.match(noAccess.reason, /HTTP 404\); asked once/);
  } finally {
    // A refusal ends the hook while another read's gh may still be closing, and Windows holds its folder.
    rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
  }
}

/** The retries stop inside a window, or the hook's own 90 s limit would end it and let the merge through. */
async function retryWindowCases(): Promise<void> {
  const { GH_READ_TIMEOUT_MS, GH_RETRY_WINDOW_MS, readWithRetry } = await import("../.claude/hooks/lib/gh-retry.mjs");
  for (const eachMs of [100, 6000, 10000, GH_READ_TIMEOUT_MS]) {
    let clock = 0;
    let asked = 0;
    const read = async (timeout: number) => {
      asked += 1;
      clock += Math.min(eachMs, timeout);
      throw new Error("TLS handshake timeout");
    };
    const sleep = async (ms: number) => {
      clock += ms;
    };
    await assert.rejects(readWithRetry(read, { startedAt: 0, now: () => clock, sleep }), /TLS handshake timeout; asked/);
    assert.ok(clock <= GH_RETRY_WINDOW_MS, `reads that take ${eachMs} ms each ended at ${clock} ms`);
    assert.ok(asked >= 1 && asked <= 3);
  }
  // A read that starts after the window is asked once, as it always was.
  let late = 0;
  const lost = async () => {
    late += 1;
    throw new Error("TLS handshake timeout");
  };
  await assert.rejects(readWithRetry(lost, { startedAt: 0, now: () => GH_RETRY_WINDOW_MS + 1, sleep: async () => {} }), /asked once/);
  assert.equal(late, 1);
}

/**
 * 🔴 THE MERGE CHECK ASKS GITHUB ITS QUESTIONS TOGETHER, AND EACH ONE ONCE (2026-11-13). C21, C13 and C10
 * asked about nine questions one after another, 1.3–2 s each: one merge profiled at 17.0 s in this hook,
 * and twice that day one read in the chain stalled past its 20 s timeout and C21 refused a green merge.
 * Every call here holds for 700 ms and records when it ran. All three clauses judge this merge (the
 * default size threshold, not the 0 the cases above use), and the answers keep every one of them quiet:
 * green checks, no roll-ups, ten changed files.
 */
function parallelReadCases(): void {
  const dir = mkdtempSync(join(tmpdir(), "phx-merge-parallel-"));
  try {
    const log = join(dir, "gh-calls.jsonl");
    const green = [run("validate", "completed", "success"), run("checks", "completed", "success")];
    const answers: Array<[string, string | null]> = [
      ["pr list", "[]"],
      ["changedFiles", "10"],
      ["state,mergeStateStatus", JSON.stringify({ state: "OPEN", mergeStateStatus: "CLEAN" })],
      ...phoenixAnswers(green),
    ];
    const merged = runGuard(dir, `gh pr merge 17 --squash --repo ${REPO}`, ghShim(dir, answers, { delayMs: 700, log }), "Bash", "4");
    assert.equal(merged.decision, "allow", `a green ten-file PR must merge: ${merged.reason}`);

    const calls = readFileSync(log, "utf8")
      .trim()
      .split(/\r?\n/)
      .map((line) => JSON.parse(line) as { args: string; started: number; ended: number });
    for (const asked of ["pr list", "changedFiles", "headRefOid,baseRefName", "check-runs", `commits/${SHA}/status`]) {
      assert.ok(calls.some((c) => c.args.includes(asked)), `the merge check must still ask ${asked}`);
    }
    const repeated = calls.map((c) => c.args).filter((a, i, all) => all.indexOf(a) !== i);
    assert.deepEqual(repeated, [], "no question goes to GitHub twice in one merge — the clauses share each answer");
    // The most reads in flight at one moment. One after another this is 1; the PR, protection, roll-up,
    // size and merge-state reads all start together, so at least three overlap even on a loaded runner.
    const inFlight = Math.max(...calls.map((c) => calls.filter((o) => o.started < c.ended && c.started < o.ended).length));
    assert.ok(inFlight >= 3, `the merge check must ask GitHub in parallel, not one read after another (at most ${inFlight} at once)`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export async function runMergeChecksGuardTests(): Promise<void> {
  verdictCases();
  declarationCases();
  hookCases();
  parallelReadCases();
  retryCases();
  await retryWindowCases();
}
