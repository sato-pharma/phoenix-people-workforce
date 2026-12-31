// THE WEEKLY DEPENDENCY REFRESH — the scheduled `pnpm update` the fast-uri floor's note called due.
//
// WHY THIS EXISTS (owner, 2026-10-23: "schedule the recurring pnpm update the fast-uri note says is
// due"). Five advisories on fast-uri, then hono and ip-address on 2026-10-23, all had one shape: the
// range ALLOWED the patched version, the lockfile had resolved the one before it, and nothing ever
// re-resolved it. The refresh re-resolves every package weekly, on GitHub, and opens one PR.
//
// A scheduled job cannot be tested by running it, so this pins every way its pieces go quietly wrong:
//   - lockfile.yml's default changing, so `remote-check.mjs lockfile` silently starts moving every package
//   - the refresh losing `--no-save` (it would rewrite every range in package.json) or `--depth Infinity`
//     (it would stop reaching the transitive packages, which is the whole point)
//   - the version diff reading the wrong lockfile section, so the PR names nothing or names peers twice
//   - a second refresh PR opening while a fresh one is still open, or a quarantine exception slipping through
//   - a stuck refresh PR stopping every week after it, or being closed with nothing open in its place
//   - the launcher growing a dependency, parsing flags, or failing without writing its log
//   - the task losing wake/catch-up/no-overlap, or wrapping node in `cmd /c`, which writes no log at all
import { strict as assert } from "node:assert";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { lockMoves, openRefreshVerdict, resolvedVersions, BRANCH_PREFIX } from "../scripts/deps-refresh/refresh.mjs";
import { stripComments, stripHashComments } from "./support/comment-strip.ts";
import { assertFetchRetriesALostLock } from "./support/launcher-fetch-retry.ts";

const ROOT = path.resolve(import.meta.dirname, "..");
const read = (rel: string) => readFileSync(path.join(ROOT, rel), "utf8").replace(/\r\n/g, "\n");

const LOCK_BEFORE = [
  "lockfileVersion: '9.0'",
  "",
  "importers:",
  "  .:",
  "    dependencies:",
  "      hono:",
  "        specifier: ^4.13.5",
  "        version: 4.13.7",
  "",
  "packages:",
  "",
  "  '@hono/node-server@2.0.12':",
  "    resolution: {integrity: sha512-a}",
  "",
  "  hono@4.13.7:",
  "    resolution: {integrity: sha512-b}",
  "",
  "  ip-address@10.7.2:",
  "    resolution: {integrity: sha512-c}",
  "",
  "  left-pad@1.0.0:",
  "    resolution: {integrity: sha512-d}",
  "",
  "snapshots:",
  "",
  "  '@hono/node-server@2.0.12(hono@4.13.7)':",
  "    dependencies:",
  "      hono: 4.13.7",
  "",
  "  hono@4.13.7: {}",
  "",
].join("\n");

const LOCK_AFTER = LOCK_BEFORE.replace(/4\.13\.7/g, "4.13.13")
  .replace("ip-address@10.7.2", "ip-address@10.7.4")
  .replace("  left-pad@1.0.0:\n    resolution: {integrity: sha512-d}\n\n", "  right-pad@2.0.0:\n    resolution: {integrity: sha512-e}\n\n");

/**
 * A pretend `git` and `gh`, loaded with --import BEFORE refresh.mjs, so the real script runs whole and every command it
 * would have sent is written down in order. Nothing reaches GitHub, and no wait really waits.
 */
const PRETEND_COMMANDS = `
import childProcess from "node:child_process";
import { appendFileSync, writeFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import path from "node:path";
const world = JSON.parse(process.env.PHX_PRETEND_WORLD);
Atomics.wait = () => "timed-out";
const asked = {};
childProcess.execFileSync = (cmd, args) => {
  appendFileSync(world.log, JSON.stringify([cmd, ...args]) + String.fromCharCode(10));
  const line = args.join(" ");
  if (cmd === "git") {
    if (line === "rev-parse --show-toplevel") return world.root;
    if (line === "rev-parse HEAD") return "a".repeat(40);
    return "";
  }
  if (line.startsWith("pr list")) return JSON.stringify(world.open);
  if (line.startsWith("pr view")) {
    const answers = world.views[args[2]];
    asked[args[2]] = (asked[args[2]] ?? -1) + 1;
    return JSON.stringify(answers[Math.min(asked[args[2]], answers.length - 1)]);
  }
  if (line.startsWith("run list")) return JSON.stringify([{ databaseId: 7, status: "completed", conclusion: world.conclusion, headSha: "a".repeat(40), createdAt: new Date().toISOString(), url: "https://example.test/run/7" }]);
  if (line.startsWith("run download")) {
    writeFileSync(path.join(args[args.indexOf("--dir") + 1], "pnpm-lock.yaml"), world.after);
    return "";
  }
  if (line.startsWith("pr create")) return "https://example.test/pull/900";
  if (line.startsWith("pr close") && world.closeFails) throw new Error("HTTP 502");
  return "";
};
syncBuiltinESMExports();
`;

type PretendPr = { mergeable: string; createdAt: string; commits: unknown[] };

function runRefresh(input: { open?: number[]; views?: Record<string, PretendPr[]>; after?: string; conclusion?: string; closeFails?: boolean; args?: string[] }) {
  const root = mkdtempSync(path.join(tmpdir(), "phx-refresh-test-"));
  try {
    const log = path.join(root, "commands.jsonl");
    const shim = path.join(root, "pretend.mjs");
    writeFileSync(shim, PRETEND_COMMANDS);
    writeFileSync(path.join(root, "pnpm-lock.yaml"), LOCK_BEFORE);
    const world = {
      root,
      log,
      open: [{ number: 5, headRefName: "codex/something-else", url: "u5" }, ...(input.open ?? []).map((number) => ({ number, headRefName: `${BRANCH_PREFIX}2026-12-21`, url: `u${number}` }))],
      views: input.views ?? {},
      after: input.after ?? LOCK_AFTER,
      conclusion: input.conclusion ?? "success",
      closeFails: input.closeFails ?? false,
    };
    const result = spawnSync(process.execPath, ["--import", pathToFileURL(shim).href, path.join(ROOT, "scripts/deps-refresh/refresh.mjs"), ...(input.args ?? [])], {
      cwd: root,
      encoding: "utf8",
      timeout: 60_000,
      env: { ...process.env, PHX_PRETEND_WORLD: JSON.stringify(world) },
    });
    const commands = readFileSync(log, "utf8").split("\n").filter(Boolean).map((line) => (JSON.parse(line) as string[]).join(" "));
    return { status: result.status, said: result.stdout, commands, at: (start: string) => commands.findIndex((command) => command.startsWith(start)) };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

/** A STUCK REFRESH PR IS REPLACED (owner, 31 Dec 2026: "Make it self-rebuild"; #1395 sat ten days in conflict). */
function assertStuckRefreshIsReplaced() {
  const now = Date.parse("2026-12-27T08:00:00Z");
  const pr = (mergeable: string, createdAt: string, commits = 1): PretendPr => ({ mergeable, createdAt, commits: Array.from({ length: commits }, () => ({})) });
  assert.equal(openRefreshVerdict(pr("CONFLICTING", "2026-12-27T07:00:00Z"), now).replace, true, "a refresh PR that conflicts can never merge, however new it is");
  assert.equal(openRefreshVerdict(pr("MERGEABLE", "2026-12-20T08:46:00Z"), now).replace, true, "last Sunday's PR, still open, has missed its week, even when the task started 46 minutes late that day");
  assert.equal(openRefreshVerdict(pr("MERGEABLE", "2026-12-24T08:00:00Z"), now).replace, false, "a fresh, mergeable one is waiting for his word and is left alone");
  assert.equal(openRefreshVerdict(pr("UNKNOWN", "2026-12-26T08:00:00Z"), now).replace, false, "GitHub not having answered is not a conflict");
  assert.equal(openRefreshVerdict(pr("CONFLICTING", "2026-12-01T08:00:00Z", 2), now).replace, false, "a PR somebody added a commit to is never thrown away");

  const old = new Date(Date.now() - 10 * 86_400_000).toISOString();
  const fresh = new Date(Date.now() - 3_600_000).toISOString();

  // The whole run, on #1395's own case. GitHub answers UNKNOWN first, as it really does.
  const replaced = runRefresh({ open: [1395], views: { "1395": [pr("UNKNOWN", fresh), pr("CONFLICTING", fresh)] } });
  assert.equal(replaced.status, 0, replaced.said);
  assert.ok(replaced.at("gh pr create") > 0, "HEADLINE: a stuck refresh PR no longer stops the week's update");
  assert.ok(replaced.at("gh pr close 1395") > replaced.at("gh pr create"), "HEADLINE: the old PR is closed only once its replacement is open");
  assert.match(replaced.commands[replaced.at("gh pr close 1395")], /conflicts with main.*https:\/\/example\.test\/pull\/900/, "the old PR says why it was closed and names the new one");
  assert.ok(!replaced.commands.some((command) => /--delete/.test(command)), "HEADLINE: nothing is deleted on a schedule, so the old branch stays (his rule, 23 Dec 2026)");
  assert.ok(!replaced.commands.some((command) => command.includes("close 5 ") || /pr merge/.test(command)), "no other PR is touched, and nothing is merged");

  const waiting = runRefresh({ open: [1500], views: { "1500": [pr("MERGEABLE", fresh)] } });
  assert.equal(waiting.at("git push"), -1, "a fresh open one still stops the run before anything is pushed");
  assert.match(waiting.said, /still open \(#1500, u1500\)/);

  const failed = runRefresh({ open: [1395], views: { "1395": [pr("CONFLICTING", old)] }, conclusion: "failure" });
  assert.notEqual(failed.status, 0, "a failed rebuild is a failed run");
  assert.equal(failed.at("gh pr close"), -1, "HEADLINE: a rebuild that failed leaves the old PR open");

  const nothingLeft = runRefresh({ open: [1395], views: { "1395": [pr("CONFLICTING", old)] }, after: LOCK_BEFORE });
  assert.equal(nothingLeft.at("gh pr create"), -1);
  assert.ok(nothingLeft.at("gh pr close 1395") > 0, "a stuck PR main has overtaken is closed, or it would block every week after");

  for (const after of [LOCK_AFTER, LOCK_BEFORE]) {
    const rehearsal = runRefresh({ open: [1395], views: { "1395": [pr("CONFLICTING", old)] }, after, args: ["--dry-run"] });
    assert.ok(
      rehearsal.at("gh workflow run") > 0 && rehearsal.at("gh pr close") === -1 && rehearsal.at("gh pr create") === -1,
      "a rehearsal closes and opens nothing, in a week with moves and in a week without",
    );
  }

  const closeLost = runRefresh({ open: [1395], views: { "1395": [pr("CONFLICTING", old)] }, closeFails: true });
  assert.equal(closeLost.status, 0, "a close GitHub refused must not fail the run: that would delete the new PR's branch");
  assert.match(closeLost.said, /could not close #1395, close it by hand/);
  assert.ok(!closeLost.commands.some((command) => /--delete/.test(command)));
}

export function runDepsRefreshTests() {
  assertStuckRefreshIsReplaced();

  // ---- the version diff the PR body is built from ------------------------------------------------
  const before = resolvedVersions(LOCK_BEFORE);
  assert.deepEqual([...before.keys()].sort(), ["@hono/node-server", "hono", "ip-address", "left-pad"], "only the packages: section is read — never importers or snapshots");
  assert.deepEqual([...before.get("hono")!], ["4.13.7"], "a snapshot's peer-suffixed key must not add a second version");
  assert.deepEqual(
    lockMoves(LOCK_BEFORE, LOCK_AFTER),
    [
      { name: "hono", from: "4.13.7", to: "4.13.13" },
      { name: "ip-address", from: "10.7.2", to: "10.7.4" },
      { name: "left-pad", from: "1.0.0", to: "(removed)" },
      { name: "right-pad", from: "(new)", to: "2.0.0" },
    ],
    "every move, sorted by name, with new and removed packages named as such; an unmoved scoped package is not listed",
  );
  assert.deepEqual(lockMoves(LOCK_BEFORE, LOCK_BEFORE.replace(/\n/g, "\r\n")), [], "CRLF on one side is not a move");

  // ---- lockfile.yml: the refresh is an OPT-IN mode, never the default -------------------------------
  const workflow = read(".github/workflows/lockfile.yml");
  const workflowCode = stripHashComments(workflow);
  assert.match(workflowCode, /mode:\n\s+description:[^\n]*\n\s+type: choice\n\s+options: \[regenerate, refresh\]\n\s+default: regenerate/, "mode is a choice whose DEFAULT is regenerate — remote-check.mjs lockfile dispatches without it");
  assert.match(workflowCode, /- name: Regenerate the lockfile\n\s+if: inputs\.mode != 'refresh'\n\s+run: pnpm install --lockfile-only --no-frozen-lockfile/, "the regenerate step runs for every mode but refresh");
  const refreshStep = /- name: Refresh every dependency inside its declared range\n\s+if: inputs\.mode == 'refresh'\n\s+run: ([^\n]+)/.exec(workflowCode);
  assert.ok(refreshStep, "the refresh step must exist and run only for mode=refresh");
  assert.match(refreshStep![1], /^pnpm update\b/, "the refresh is a pnpm update");
  assert.match(refreshStep![1], /--depth Infinity/, "--depth Infinity: without it the transitive packages — the whole point — never move");
  assert.match(refreshStep![1], /--no-save/, "--no-save: without it every range in package.json is rewritten, exact pins included");
  assert.doesNotMatch(refreshStep![1], /--latest|-L\b/, "never --latest: it crosses the declared ranges, majors included");

  // The runtime image's pins follow the lockfile in BOTH modes (26 Oct 2026: the 25 Oct refresh moved puppeteer-core
  // to 25.16.0 and left the image on 25.15.0, red on tests/offer-pdf-runtime.test.ts). No `if:`, after both steps.
  const syncStep = /- name: Bring the runtime image's pins in step with the lockfile\n\s+run: (node scripts\/sync-runtime-extras\.mjs[^\n]*)\n/.exec(workflowCode);
  assert.ok(syncStep, "lockfile.yml must run sync-runtime-extras with no `if:`, so a moved puppeteer-core or sharp brings the image's pin with it in either mode");
  assert.equal(syncStep![1].trim(), "node scripts/sync-runtime-extras.mjs", "the sync WRITES the two files; --check would only report the drift");
  assert.ok(syncStep!.index > workflowCode.indexOf("- name: Refresh every dependency"), "the sync runs AFTER pnpm has moved the lockfile");
  const uploaded = workflowCode.slice(workflowCode.indexOf("- name: Upload the regenerated files"));
  for (const file of ["infra/runtime-extras/package.json", "infra/runtime-extras/package-lock.json"]) {
    assert.ok(uploaded.includes(`\n            ${file}\n`), `lockfile.yml uploads ${file}, or the sync's work never leaves the runner`);
  }

  // ---- refresh.mjs ---------------------------------------------------------------------------------
  const refresh = stripComments(read("scripts/deps-refresh/refresh.mjs"));
  assert.equal(BRANCH_PREFIX, "codex/weekly-deps-refresh-", "the branch prefix the one-open-PR guard matches on");
  assert.ok(!"codex/deps-refresh-weekly".startsWith(BRANCH_PREFIX), "the prefix must not match the branch that built this feature");
  assert.match(refresh, /headRefName\.startsWith\(BRANCH_PREFIX\)/, "one refresh PR at a time: a fresh open one stops the run");
  assert.ok(refresh.indexOf("headRefName.startsWith(BRANCH_PREFIX)") < refresh.indexOf('"push"'), "the open-PR check comes BEFORE anything is pushed");
  assert.match(refresh, /"workflow", "run", WORKFLOW, "--ref", branch, "-f", "mode=refresh"/, "it dispatches lockfile.yml with mode=refresh on its own branch");
  assert.match(refresh, /changed\.includes\("pnpm-workspace\.yaml"\)[\s\S]{0,200}REFUSED/, "a change to pnpm-workspace.yaml (a quarantine exception) is refused, never opened");
  assert.match(refresh, /if \(dryRun\)[\s\S]{0,300}return;[\s\S]*"pr", "create"/, "a dry run returns before the PR is created");
  assert.match(refresh, /if \(!keepBranch\)[\s\S]{0,120}"--delete", branch/, "every run that opens no PR deletes the branch it pushed");
  assert.match(refresh, /"pr", "create", "--base", "main"/, "the PR targets main");
  const extrasPair = '"infra/runtime-extras/package.json", "infra/runtime-extras/package-lock.json"';
  assert.ok(
    refresh.includes(`const FILES = ["pnpm-lock.yaml", "pnpm-workspace.yaml", ${extrasPair}];`),
    "the refresh copies the runtime image's two pin files back as well, or its PR is red on the puppeteer pin",
  );
  assert.ok(
    stripComments(read("scripts/remote-check.mjs")).includes(`["pnpm-lock.yaml", "pnpm-workspace.yaml", ${extrasPair}]`),
    "remote-check.mjs lockfile copies the runtime image's two pin files back as well",
  );
  assert.doesNotMatch(refresh, /"pr", "merge"|--auto\b/, "the refresh never merges anything — every merge is the owner's own word");

  // ---- the launcher --------------------------------------------------------------------------------
  const launcher = read("scripts/deps-refresh/run-refresh.mjs");
  const launcherCode = stripComments(launcher);
  const imports = [...launcher.matchAll(/^import .*?from "([^"]+)";$/gm)].map((m) => m[1]);
  assert.ok(imports.length > 0, "the launcher must import something — otherwise the builtins check proves nothing");
  for (const spec of imports) assert.ok(spec.startsWith("node:"), `the launcher may import node builtins only (found "${spec}") — it runs from ~/.claude/scripts with no node_modules`);
  const refusal = launcherCode.indexOf("REFUSED — unknown argument");
  assert.ok(refusal > 0, "the launcher refuses ANY argument — it takes none, so a --dry-run passed to it must not open a real PR in silence");
  assert.match(launcherCode, /if \(REFRESH_ARGS\.length > 0\)[\s\S]{0,300}process\.exit\(2\)/, "the refusal exits 2 before doing anything");
  assert.ok(refusal < launcherCode.indexOf("fetchMain();") && refusal < launcherCode.indexOf('"worktree", "add"'), "the refusal comes BEFORE the fetch and the worktree");
  assert.doesNotMatch(launcherCode, /\.env\.local|mklink/, "no secret and no junction: refresh.mjs reads no database and needs no node_modules");
  assert.match(launcher, /git\(\["worktree", "add", "-q", "--detach", tree, "origin\/main"\]\)/, "it runs refresh.mjs from a throwaway worktree at origin/main");
  assert.match(launcher, /scripts", "deps-refresh", "refresh\.mjs"/, "it runs origin/main's own refresh.mjs");
  assert.match(launcher, /appendFileSync\(LOG/, "it writes its own log — the task runs node directly");
  assert.ok(new RegExp("say\\(" + String.fromCharCode(96) + "FAILED — ").test(launcher), "a failure lands in the log with its reason");
  assert.match(launcher, /timeZone: "Africa\/Cairo"/, "log lines carry Cairo time");
  assertFetchRetriesALostLock(launcherCode, "scripts/deps-refresh/run-refresh.mjs");

  // ---- the Windows task ----------------------------------------------------------------------------
  const installer = read("scripts/deps-refresh/install-task.ps1");
  const installerCode = stripHashComments(installer);
  assert.match(installerCode, /Register-ScheduledTask/, "the comment-free installer must still hold its real commands");
  assert.match(installer, /New-ScheduledTaskAction -Execute \$node\b/, "node runs directly");
  assert.doesNotMatch(installerCode, /cmd\s*\/c|>>|Out-File/i, "no cmd wrapper and no redirection — it returns 0x1 and writes no log");
  assert.match(installer, /Copy-Item -Path \(Join-Path \$scriptRoot "run-refresh\.mjs"\)/, "the launcher is copied out of the repo — the task may not name a file in a working tree");
  assert.match(installerCode, /New-ScheduledTaskTrigger -Weekly -DaysOfWeek \$Day -At \$At/, "one weekly trigger");
  assert.match(installer, /\[string\]\$Day = "Sunday"/, "Sunday by default — the first working morning of the week");
  assert.match(installer, /\[string\]\$At = "10:00"/, "10:00 Cairo by default, clear of the memory fold's 09:00");
  for (const flag of ["-WakeToRun", "-StartWhenAvailable", "-AllowStartIfOnBatteries", "-DontStopIfGoingOnBatteries"]) {
    assert.ok(installerCode.includes(flag), `${flag} must stay: a shut lid would otherwise mean no refresh and no error`);
  }
  assert.match(installerCode, /-MultipleInstances IgnoreNew/, "a slow run is never overlapped by the next one");

  // ---- playwright and @playwright/test are one version -----------------------------------------------
  // #458 bumped `playwright` alone (17 Nov 2026). The 1.65.0 runner then refused the test() of
  // @playwright/test 1.64.1, "did not expect test() to be called here", and main's login smoke test went
  // red on every commit after it. The pins, the lockfile and the Dependabot group must keep them together.
  const manifest = JSON.parse(read("package.json")) as { devDependencies?: Record<string, string>; dependencies?: Record<string, string> };
  const pinOf = (name: string) => manifest.devDependencies?.[name] ?? manifest.dependencies?.[name];
  assert.equal(pinOf("@playwright/test"), pinOf("playwright"), "HEADLINE: package.json pins playwright and @playwright/test to the same version");
  const locked = resolvedVersions(read("pnpm-lock.yaml"));
  for (const name of ["playwright", "playwright-core", "@playwright/test"]) {
    assert.deepEqual([...(locked.get(name) ?? [])], [pinOf("playwright")], `HEADLINE: the lockfile resolves exactly one ${name}, the pinned version`);
  }
  assert.match(
    stripHashComments(read(".github/dependabot.yml")),
    /groups:\s*\n\s+playwright:\s*\n\s+patterns:\s*\n\s+- "playwright"\s*\n\s+- "@playwright\/test"/,
    "Dependabot bumps playwright and @playwright/test in one PR",
  );

  // ---- every other minor and patch npm update is ONE weekly PR ---------------------------------------
  // Each Dependabot PR rewrites package.json and pnpm-lock.yaml, so two of them never share a roll-up: on
  // 18 Dec 2026 #1113 and #1114 were folded into #1112 by hand to ship in one merge. The catch-all comes
  // AFTER playwright (a dependency joins the first group it matches), takes minors and patches only (a
  // major is read on its own), and never claims security updates (a fix is never held behind a bump).
  const npmEcosystem = stripHashComments(read(".github/dependabot.yml"))
    .split(/^ {2}- package-ecosystem:/m)
    .find((block) => block.trimStart().startsWith("npm"));
  assert.ok(npmEcosystem, "dependabot.yml keeps its npm ecosystem");
  const catchAll = /\n( {6})npm-minor-and-patch:\s*\n((?:\1 {2}.*\n|\s*\n)+)/.exec(npmEcosystem!);
  assert.ok(catchAll, "HEADLINE: Dependabot groups every other minor and patch npm update into one PR (npm-minor-and-patch)");
  const catchAllBody = catchAll![2];
  assert.match(catchAllBody, /patterns:\s*\n\s+- "\*"/, "the npm-minor-and-patch group takes every dependency");
  assert.match(catchAllBody, /update-types:\s*\n\s+- "minor"\s*\n\s+- "patch"\s*(\n|$)/, "the npm-minor-and-patch group takes minors and patches, and nothing else");
  assert.doesNotMatch(catchAllBody, /major|applies-to/, "a major, or a security update, is never swept into the weekly group");
  assert.ok(
    npmEcosystem!.indexOf("playwright:") < npmEcosystem!.indexOf("npm-minor-and-patch:"),
    "the playwright group comes first, so playwright and @playwright/test keep their own group",
  );

  // ---- and every minor and patch GitHub Actions update is ONE weekly PR too ---------------------------
  // setup-node 7.2.0 (#1112) sat four days as a PR of its own. Majors stay one each: a major action can
  // change what a workflow gets (inputs, artifact names, the Node it runs on).
  const actionsEcosystem = stripHashComments(read(".github/dependabot.yml"))
    .split(/^ {2}- package-ecosystem:/m)
    .find((block) => block.trimStart().startsWith("github-actions"));
  assert.ok(actionsEcosystem, "dependabot.yml keeps its github-actions ecosystem");
  const actionsGroup = /\n( {6})actions-minor-and-patch:\s*\n((?:\1 {2}.*\n|\s*\n)+)/.exec(actionsEcosystem! + "\n");
  assert.ok(actionsGroup, "HEADLINE: Dependabot groups every minor and patch GitHub Actions update into one PR (actions-minor-and-patch)");
  assert.match(actionsGroup![2], /patterns:\s*\n\s+- "\*"/, "the actions-minor-and-patch group takes every action");
  assert.match(actionsGroup![2], /update-types:\s*\n\s+- "minor"\s*\n\s+- "patch"\s*(\n|$)/, "the actions-minor-and-patch group takes minors and patches, and nothing else");
  assert.doesNotMatch(actionsGroup![2], /major|applies-to/, "a major action update is never swept into the weekly group");

  // ---- both weekly runs start at 06:00 Cairo -------------------------------------------------------
  // Without a time, Dependabot picks its own hour on Monday, so a report that reads the week's PRs at
  // noon could run before they exist (18 Dec 2026).
  for (const [name, block] of [["npm", npmEcosystem!], ["github-actions", actionsEcosystem!]] as const) {
    assert.match(
      block,
      /schedule:\s*\n\s+interval: weekly\s*\n\s+day: monday\s*\n\s+time: "06:00"\s*\n\s+timezone: "Africa\/Cairo"/,
      `HEADLINE: Dependabot's weekly ${name} run starts Monday 06:00 Cairo`,
    );
  }
  // ---- and the monthly base-image run starts at 06:00 Cairo on the 1st too ---------------------------
  const dockerEcosystem = stripHashComments(read(".github/dependabot.yml"))
    .split(/^ {2}- package-ecosystem:/m)
    .find((block) => block.trimStart().startsWith("docker"));
  assert.ok(dockerEcosystem, "dependabot.yml keeps its docker ecosystem");
  assert.match(
    dockerEcosystem!,
    /schedule:\s*\n\s+interval: monthly\s*\n\s+time: "06:00"\s*\n\s+timezone: "Africa\/Cairo"/,
    "HEADLINE: Dependabot's monthly docker run starts 06:00 Cairo",
  );

  // ---- the floor that asked for it now points here -------------------------------------------------
  assert.match(read("pnpm-workspace.yaml"), /SCHEDULED 2026-10-23[\s\S]{0,200}scripts\/deps-refresh/, "the fast-uri note must say the refresh is scheduled, and where");
}
