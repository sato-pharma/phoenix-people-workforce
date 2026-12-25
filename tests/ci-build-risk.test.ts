// The targeted PR build — scripts/ci-build-risk.mjs and the ci.yml step that feeds it.
//
// A pull request used to never build (#4802), so a build break first surfaced on `main` and withheld
// the deploy. Since 2026-10-08 a PR also builds when it touches a ROUTE or a BUILD CONFIG file —
// narrowed the same day at the owner's word ("narrow the PR build to routes and config") from a
// build-unless-inert rule that built 52.5% of PRs. These tests pin what must build, what is now
// deliberately skipped (a src/** library or component change — main's build catches it), the
// fail-safe answers (empty, unreadable, odd, error → build), rename/delete handling, and that `main`
// and the required checks are untouched.
//
// 🔴 2026-11-05: CI.YML NO LONGER CALLS THE CLASSIFIER — A PULL REQUEST NEVER BUILDS. CI moved onto one
// self-hosted laptop where every job waits for the one before it, and the owner chose "Yes, skip the PR
// build": Railway builds every merge, and a build that fails there keeps the old version serving. §7
// below now pins that the step is GONE and the Build reads the event alone. The script and its own
// tests (§1-§6) stay, so the narrowing can be restored in one step if CI ever runs in parallel again.

import { strict as assert } from "node:assert";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { BUILD_PATHS, classifyBuildRisk } from "../scripts/ci-build-risk.mjs";
import { gradeActionsStages } from "../scripts/remote-check-plan.mjs";

const SCRIPT = resolve("scripts/ci-build-risk.mjs");
const WORKFLOW = resolve(".github/workflows/ci.yml");

function cli(stdin: string): { stdout: string; status: number | null } {
  const run = spawnSync(process.execPath, [SCRIPT], { input: stdin, encoding: "utf8", timeout: 20000 });
  return { stdout: run.stdout, status: run.status };
}

/** One ci.yml step, from its `- name:` line to the next step at the same indent. */
function step(yml: string, name: string): string {
  const at = yml.indexOf(`      - name: ${name}\n`);
  assert.ok(at >= 0, `ci.yml has no step named "${name}"`);
  const next = yml.indexOf("\n      - name: ", at + 1);
  return yml.slice(at, next < 0 ? undefined : next);
}

export function runCiBuildRiskTests(): void {
  // 1 — every route and every build-config change builds.
  const mustBuild: Array<[string, string[]]> = [
    ["a page", ["app/(admin)/payroll/page.tsx"]],
    ["a deleted route (the diff lists the deleted path)", ["app/(admin)/payroll/page.tsx"]],
    ["an API route handler", ["app/api/employees/route.ts"]],
    ["a layout", ["app/(admin)/layout.tsx"]],
    ["an error boundary", ["app/(admin)/sales/error.tsx"]],
    ["a not-found boundary", ["app/not-found.tsx"]],
    ["a metadata route", ["app/robots.ts"]],
    ["the global stylesheet", ["app/globals.css"]],
    ["the lockfile", ["pnpm-lock.yaml"]],
    ["package.json", ["package.json"]],
    ["next.config", ["next.config.ts"]],
    ["tsconfig", ["tsconfig.json"]],
    ["proxy", ["proxy.ts"]],
    ["middleware", ["middleware.ts"]],
    ["instrumentation", ["instrumentation.ts"]],
    ["postcss", ["postcss.config.mjs"]],
    ["ci.yml itself (the Build step lives there)", [".github/workflows/ci.yml"]],
    ["the Dockerfile", ["Dockerfile"]],
    ["a mix: docs, tests, a library file and one route", ["docs/testing.md", "tests/a.test.ts", "src/lib/payroll/run.ts", "app/(admin)/payroll/page.tsx"]],
  ];
  for (const [what, paths] of mustBuild) {
    const verdict = classifyBuildRisk(paths);
    assert.equal(verdict.build, true, `${what} must build — got build=false (${verdict.reason})`);
  }

  // 2 — FAIL-SAFE: nothing to classify, or anything odd, builds.
  for (const [what, input] of [
    ["an empty list", []],
    ["only blank lines", ["", "  ", "\r"]],
    ["not an array", "src/x.ts"],
    ["null", null],
    ["a parent-escaping path", ["docs/../src/lib/x.ts"]],
    ["an absolute path", ["/etc/passwd"]],
  ] as Array<[string, unknown]>) {
    assert.equal(classifyBuildRisk(input).build, true, `${what} must answer build=true`);
  }
  const throwing = new Proxy([] as string[], {
    get(target, key) {
      if (key === "map") throw new Error("boom");
      return Reflect.get(target, key);
    },
  });
  const crashed = classifyBuildRisk(throwing);
  assert.equal(crashed.build, true, "a classifier error must answer build=true");
  assert.match(crashed.reason, /classifier error/, "the error path itself must be the one exercised");

  // 3 — everything else skips the build. The src/** lines are the owner's accepted trade-off
  // (2026-10-08): a library or component break is caught by main's build, or earlier by remote-check all.
  const skip = [
    "src/lib/payroll/run.ts", "src/components/ui/form-kit.tsx", "src/config/system-settings.ts",
    "app/(admin)/payroll/payroll-table.tsx", "docs/testing.md", "README.md", "tests/ci-build-risk.test.ts",
    ".claude/rules/engineering.md", ".github/workflows/deploy-drift-check.yml", "mobile/app/index.tsx",
    "supabase/migrations/20261008000000_x.sql", "xlsx/sheet.xlsx", "scripts/remote-check.mjs",
    "public/brand/sato-pharma-logo.png", ".env.example",
  ];
  assert.equal(classifyBuildRisk(skip).build, false, `a diff with no route or build config must skip the build: ${classifyBuildRisk(skip).reason}`);
  for (const path of skip) {
    assert.equal(classifyBuildRisk([path]).build, false, `${path} alone must skip the build`);
  }
  assert.ok(BUILD_PATHS.length > 0 && BUILD_PATHS.length <= 12, "the build list changed shape — re-measure the build share on recent PRs");

  // 4 — the CLI: one `build=` line on stdout, and the same fail-safe.
  assert.equal(cli("app/x/page.tsx\n").stdout.trim(), "build=true");
  assert.equal(cli("src/lib/x.ts\n").stdout.trim(), "build=false", "a library file alone no longer builds (owner, 2026-10-08)");
  assert.equal(cli("docs/a.md\ntests/b.test.ts\n").stdout.trim(), "build=false");
  assert.equal(cli("").stdout.trim(), "build=true", "an empty diff on stdin must answer build=true");
  assert.equal(cli("docs/a.md\r\n").stdout.trim(), "build=false", "CRLF input must still classify");

  // 5 — a REAL git rename: `--no-renames` must list both halves, so moving a route out of app/ builds.
  const repo = mkdtempSync(join(tmpdir(), "phx-buildrisk-"));
  try {
    const git = (...args: string[]) => {
      const r = spawnSync("git", ["-c", "user.email=t@t", "-c", "user.name=t", "-c", "commit.gpgsign=false", ...args], { cwd: repo, encoding: "utf8" });
      assert.equal(r.status, 0, `git ${args.join(" ")} failed: ${r.stderr}`);
      return r.stdout;
    };
    git("init", "-q");
    mkdirSync(join(repo, "app", "reports"), { recursive: true });
    writeFileSync(join(repo, "app", "reports", "page.tsx"), "export default function Page() { return null; }\n".repeat(10));
    git("add", "-A");
    git("commit", "-q", "-m", "base");
    mkdirSync(join(repo, "docs"), { recursive: true });
    git("mv", "app/reports/page.tsx", "docs/page.tsx");
    git("commit", "-q", "-m", "move");
    const listed = git("diff", "--name-only", "--no-renames", "HEAD^1", "HEAD");
    assert.match(listed, /^app\/reports\/page\.tsx$/m, "--no-renames must list a rename's OLD path");
    assert.match(listed, /^docs\/page\.tsx$/m, "--no-renames must list a rename's NEW path");
    assert.equal(cli(listed).stdout.trim(), "build=true", "moving a route out of app/ deletes it, so it must build");
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }

  // 7 — ci.yml: no step reads the PR's diff, the Build reads the event alone, and nothing else moved.
  const yml = readFileSync(WORKFLOW, "utf8").replace(/\r\n/g, "\n");
  assert.equal(yml.indexOf("      - name: Build risk\n"), -1,
    "ci.yml has a `Build risk` step again. Since 2026-11-05 a pull request never builds (owner: \"Yes, skip the PR build\").");
  assert.doesNotMatch(yml, /steps\.buildrisk\.|node scripts\/ci-build-risk\.mjs/,
    "ci.yml feeds the build-risk classifier again, but a pull request never builds since 2026-11-05");
  assert.match(
    step(yml, "Build"),
    /\n {8}if: github\.event_name != 'pull_request'\n/,
    "the Build's condition must be exactly `github.event_name != 'pull_request'` — `main` and a dispatch always build, a PR never does",
  );
  // 🔴 THE BUILD STAYS TWO PROCESSES (23 Oct 2026). One `next build` ran the 7.9 GB runner out of
  // memory at "Collecting page data" (exit 137, the kernel's kill, read only as "The operation was
  // canceled"); compile-then-generate hands the compiler's ~6.5 GB back before page data starts.
  const build = step(yml, "Build");
  assert.match(
    build,
    /pnpm exec next build --experimental-build-mode compile\n {14}pnpm exec next build --experimental-build-mode generate\n/,
    "the CI build must compile and generate in two processes, compile first — one process OOMs the runner",
  );
  // 🔴 A HUNG BUILD STOPS AT 10 MINUTES AND TRIES ONCE MORE (owner, 18 Dec 2026). Three of fifteen
  // `main` runs on 17-18 Dec sat in the Build until the job's ceiling cancelled them; a good build
  // takes 3.5 to 6.2 minutes. One attempt is both halves under one `timeout 10m`, only a timeout or a
  // kill earns the second, a real error exits at once, and the budgets nest so a second hang FAILS
  // the step rather than cancelling the job (a cancelled job sends no red-main Telegram).
  assert.match(
    build,
    /build_once\(\) \{\n {12}date \+%s > "\$RUNNER_TEMP\/phx-attempt-start"\n {12}timeout --kill-after=30s 10m bash -eo pipefail -c '\n {14}pnpm exec next build --experimental-build-mode compile\n/,
    "one build attempt must stamp its start, then run both halves under a single `timeout 10m`",
  );
  // 🔴 AND IT SAYS WHAT IT IS DOING ONCE A MINUTE (owner, 18 Dec 2026: "Log build progress"). The four
  // stalls of 14-18 Dec left a silent log, because `next build` prints only at stage boundaries. The
  // heartbeat starts before the first attempt and is stopped on every exit; from minute 8 of an attempt
  // it adds the process list and the kernel's out-of-memory lines. 🔴 Its privileged read is `sudo -n`
  // under `timeout 5`: a plain `sudo` asking for a password hung the heartbeat for good in the
  // 18 Dec rehearsal, which is the very silent stall this exists to expose.
  const beat = build.indexOf("build_heartbeat &");
  assert.ok(beat > -1 && beat < build.indexOf("\n          build_once\n"), "the heartbeat must start before the first attempt");
  assert.match(build, /\n {12}while sleep 60; do\n/, "one heartbeat line a minute");
  assert.match(
    build,
    /echo "build heartbeat, attempt minute \$\{m\}: \$\{mem\}, load \$\(cut -d' ' -f1-3 \/proc\/loadavg\), busiest: \$\{busiest\}"/,
    "each line names the attempt minute, the memory and swap, the load and the busiest process",
  );
  assert.match(build, /if \[ "\$m" -ge 8 \]; then\n {18}echo "::group::/, "from minute 8 of an attempt the line adds the full picture, folded");
  assert.match(build, /\n {14}\} \|\| true\n {12}done\n/, "no read in the heartbeat may fail or stop the build");
  assert.match(
    build,
    /trap 'pkill -P "\$heartbeat_pid" 2>\/dev\/null \|\| true; kill "\$heartbeat_pid" 2>\/dev\/null \|\| true' EXIT\n/,
    "the heartbeat's sleep is killed first on every exit, so nothing outlives the step",
  );
  // THE CLEAN-UP NEVER DECIDES THE STEP (25 Dec 2026, #1602: a build that had finished was reported red). The step's
  // own trap, under its own `bash -e`, with a heartbeat that has already gone.
  const trap = /^ +(trap .* EXIT)$/m.exec(build)?.[1] ?? "";
  for (const status of [0, 3]) {
    const step = spawnSync("bash", ["-e", "-c", `true & heartbeat_pid=$!\nwait "$heartbeat_pid"\n${trap}\n[ ${status} -eq 0 ] || exit ${status}\n`], { encoding: "utf8", timeout: 20000 });
    assert.equal(step.status, status, `a build that ends ${status} leaves the step at ${status}: ${step.error ?? step.stderr}`);
  }
  const dmesgReads = build.match(/^.*dmesg.*$/gm) ?? [];
  assert.equal(dmesgReads.length, 2, "the kernel log is read in the heartbeat and once after a timeout");
  for (const line of dmesgReads) {
    assert.match(line, /timeout 5 sudo -n dmesg -T 2>\/dev\/null <\/dev\/null \|/, `a kernel-log read must never wait for a password: ${line.trim()}`);
  }
  assert.match(
    build,
    /if \[ "\$status" -eq 124 \] \|\| \[ "\$status" -eq 137 \]; then\n[\s\S]*?rm -rf \.next\n {12}build_once\n {10}elif \[ "\$status" -ne 0 \]; then\n {12}exit "\$status"\n/,
    "only a timeout (124) or a kill (137) retries, once, from a clean .next; any other failure exits with its own code",
  );
  assert.equal((build.match(/^\s+build_once$/gm) ?? []).length, 2, "the build is attempted at most twice");
  const stepBudget = Number(/\n {8}timeout-minutes: (\d+)\n/.exec(build)?.[1] ?? "0");
  const validateJob = yml.slice(yml.indexOf("\n  validate:\n"), yml.indexOf("\n  static:\n"));
  const jobBudget = Number(/\n {4}timeout-minutes: (\d+)\n/.exec(validateJob)?.[1] ?? "0");
  assert.ok(stepBudget >= 21, `the Build step needs room for two 10-minute attempts (has ${stepBudget})`);
  assert.ok(
    jobBudget >= stepBudget + 6,
    `validate's ${jobBudget}-minute ceiling must hold the Build's ${stepBudget} plus set-up and the login smoke, or a hang cancels the job`,
  );
  assert.doesNotMatch(build, /pnpm run build/, "a one-process `pnpm run build` here brings the out-of-memory kill back");
  assert.ok(
    build.indexOf("swapon") > -1 && build.indexOf("swapon") < build.indexOf("--experimental-build-mode compile"),
    "the extra swap must be switched on before the compile, the half that still peaks near the runner's RAM",
  );
  for (const name of [
    "Verify @napi-rs/canvas is reachable inside .next/standalone",
    "Assemble the standalone runtime (mirrors the Dockerfile)",
    "Run Playwright login smoke test",
  ]) {
    const block = step(yml, name);
    assert.match(block, /if: github\.event_name != 'pull_request'/, `"${name}" must stay main-only`);
    assert.doesNotMatch(block, /buildrisk/, `"${name}" must not follow a build-risk output`);
  }
  assert.match(yml, /\n {2}validate:\n/, "the required `validate` job is gone or renamed");
  assert.match(yml, /\n {2}checks:\n/, "the required `checks` job is gone or renamed");
  const onBlock = yml.slice(yml.indexOf("\non:"), yml.indexOf("\njobs:"));
  assert.match(onBlock, /push:\s*\n(?:\s*#.*\n)*\s*branches:\s*\n\s*- main/, "`push: main` — the production deploy gate — must stay");

  // 8 — remote-check must never read a PR's skipped-or-run Build as a build verdict: the job can be
  // green with the Build skipped, so a run whose Build step was skipped answers NO VERDICT for `build`.
  const skippedBuild = [
    {
      name: "validate",
      status: "completed",
      conclusion: "success",
      steps: [
        { name: "Set up job", conclusion: "success" },
        { name: "Build", conclusion: "skipped" },
      ],
    },
  ];
  const graded = gradeActionsStages(["build"], skippedBuild);
  assert.equal(graded.verdict, "no-verdict", "a green PR validate whose Build was skipped is not a build PASS");
  assert.deepEqual(graded.stages, {}, "and it must not be recorded as a build verdict either");
}
