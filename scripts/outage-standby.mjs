#!/usr/bin/env node
// The STANDBY route to production — for the hours GitHub Actions is down (owner, 7 Dec 2026).
//
// WHY. Every route to production starts on GitHub Actions: a PR's two required checks, the release gate that
// lets a merged commit take traffic, the urgent route, the fallback image and the emergency host. On 7 Dec 2026
// GitHub's Actions service went down at 21:29 Cairo and a finished, tested change (PR 989) could not merge:
// `main` accepts only checks GitHub's own Actions ran, and no account may bypass that. The owner asked for "a
// backup way to merge when github is in an outage", said "we can use gitlab or any other", and picked
// "GitLab tests, laptop ships".
//
// WHAT IT DOES — the PR goes LIVE first and MERGES after. Nothing in `main`'s protection changes.
//   test <pr>   builds the PR merged onto the current `main`, sends a SNAPSHOT of that code (two commits, no
//               history) to a private GitLab project, and waits for GitLab's pipeline (.gitlab-ci.yml: the same
//               lint, typecheck, contract checks and whole suite the required `checks` stands for).
//   ship <pr>   refuses unless GitLab PASSED exactly that code, GitHub Actions is still down, and every
//               migration the PR carries is on production. Then it uploads the code to production from THIS
//               laptop with `railway up` and waits until /api/healthz reports it.
//   status      what GitHub says about Actions, what production serves, and whether the standby is set up.
//
// 🔴 A SESSION RUNS `ship` ONLY WHEN THE OWNER'S OWN MESSAGE SAYS TO SHIP THAT PR THROUGH THE STANDBY.
// 🔴 THE PR STILL MERGES THE NORMAL WAY THE MOMENT GITHUB IS BACK (the `ship` skill). Until it does, the
//    change lives only in the uploaded build: the next normal deploy of `main` removes it.
// 🔴 NO PRODUCTION KEY IS AT GITLAB. GitLab only tests; the upload uses this laptop's own Railway sign-in.
//    The GitLab token is read from a Windows user variable and reaches git through its environment, never a
//    command line, a remote address or a file.
//
//   node scripts/outage-standby.mjs status
//   node scripts/outage-standby.mjs test <pr> [--retry]
//   node scripts/outage-standby.mjs ship <pr> [--worker] [--dry-run] [--even-though-actions-work]
//
// Account and rules: docs/deployment.md, "The standby route". Pinned by tests/outage-standby.test.ts.

import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import {
  GITHUB_STATUS_URL,
  SNAPSHOT_IDENTITY,
  STANDBY_ENV,
  STANDBY_GITHUB_BRANCH,
  actionsAreWorking,
  gitAuthEnv,
  pipelineVerdict,
  railwayTarget,
  shipRefusal,
  snapshotBaseMessage,
  snapshotHeadMessage,
  standbyApi,
  standbyBranch,
  standbyConfig,
  standbyMarker,
  standbyRemoteUrl,
  standbyTrailer,
  userVariableFromRegistry,
} from "./lib/outage-standby-plan.mjs";
import { REPO } from "./required-check-names.mjs";
import { MARKER_PATH, PRODUCTION_URL, RAILWAY_ENVIRONMENT, RAILWAY_PROJECT_ID, SERVICES } from "./urgent-deploy.mjs";

/** GitLab's verdict is waited for this long; the suite takes about ten minutes there. */
export const TEST_WAIT_MINUTES = 45;
export const LIVE_WAIT_MINUTES = 20;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const say = (text) => console.log(`[standby] ${text}`);
const cairo = () => new Date().toLocaleTimeString("en-GB", { timeZone: "Africa/Cairo" });

function run(cmd, args, { allowFail = false, cwd, env, input } = {}) {
  const res = spawnSync(cmd, args, { cwd, encoding: "utf8", env: env ?? process.env, input, maxBuffer: 256 * 1024 * 1024 });
  if (!allowFail && res.status !== 0) {
    throw new Error(`${cmd} ${args.slice(0, 3).join(" ")} failed (${res.status}): ${(res.stderr || res.stdout || "").trim().slice(0, 600)}`);
  }
  return res;
}
const git = (args, opts) => run("git", args, opts);
const gitOut = (args, opts) => git(args, opts).stdout.trim();

function prInfo(number) {
  const p = JSON.parse(run("gh", ["api", `repos/${REPO}/pulls/${number}`]).stdout);
  return { number, state: p.merged ? "merged" : p.state, title: p.title };
}

async function githubActionsWorking() {
  try {
    const res = await fetch(GITHUB_STATUS_URL, { cache: "no-store", signal: AbortSignal.timeout(15_000) });
    if (!res.ok) return null;
    return actionsAreWorking((await res.json()).components);
  } catch {
    return null;
  }
}

async function liveRevision() {
  try {
    const res = await fetch(`${PRODUCTION_URL}/api/healthz`, { cache: "no-store", signal: AbortSignal.timeout(10_000) });
    if (!res.ok) return null;
    const body = await res.json();
    return typeof body.revision === "string" && body.revision ? body.revision : null;
  } catch {
    return null;
  }
}

// ── Building what is tested and what is shipped ───────────────────────────────────────────────

/**
 * The PR merged onto the newest origin/main, three ways:
 *   real      a commit with main and the PR head as parents — pushed to GitHub and named by the upload's marker
 *   snapshot  the same tree as a commit with NO history (its one parent is main's tree, also without history) —
 *             what GitLab tests. One tree always makes the same snapshot, so `ship` can ask about it later.
 */
export function buildStandbyCommits(pr) {
  git(["fetch", "--quiet", "origin", "main", `+pull/${pr}/head:refs/standby/pr-${pr}`]);
  const main = gitOut(["rev-parse", "origin/main"]);
  const head = gitOut(["rev-parse", `refs/standby/pr-${pr}`]);
  const merge = git(["merge-tree", "--write-tree", "--name-only", main, head], { allowFail: true });
  if (merge.status !== 0) {
    throw new Error(`PR #${pr} does not merge cleanly onto main — resolve the conflict on its branch first.\n${merge.stdout.slice(0, 600)}`);
  }
  const tree = merge.stdout.split("\n")[0].trim();
  const mainTree = gitOut(["rev-parse", `${main}^{tree}`]);
  const fixed = { ...process.env, ...SNAPSHOT_IDENTITY };
  const base = gitOut(["commit-tree", mainTree, "-F", "-"], { env: fixed, input: snapshotBaseMessage() });
  const snapshot = gitOut(["commit-tree", tree, "-p", base, "-F", "-"], { env: fixed, input: snapshotHeadMessage(pr) });
  const real = gitOut(["commit-tree", tree, "-p", main, "-p", head, "-F", "-"], {
    env: fixed,
    input: `standby deploy: #${pr} on top of main\n\n${standbyTrailer(pr)}\n`,
  });
  return { head, main, real, snapshot, tree };
}

// ── GitLab ─────────────────────────────────────────────────────────────────────

async function gitlab(config, path, init = {}) {
  const res = await fetch(standbyApi(config.project, path), {
    ...init,
    cache: "no-store",
    headers: { "PRIVATE-TOKEN": config.token, ...(init.headers ?? {}) },
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`GitLab answered ${res.status} for ${path || "the project"}.`);
  return res.json();
}

const readVerdict = async (config, sha) => pipelineVerdict(await gitlab(config, `/pipelines?sha=${sha}&per_page=20`), sha);

/**
 * The two variables as this laptop holds them: this process's own, and for one that is missing on Windows,
 * the user's registry key (see `userVariableFromRegistry`). Only the variable's NAME goes on the command
 * line; the value is read into memory and never printed.
 */
function standbyEnvironment() {
  const env = { ...process.env };
  if (process.platform !== "win32") return env;
  for (const name of Object.values(STANDBY_ENV)) {
    if (String(env[name] ?? "").trim()) continue;
    const read = spawnSync("reg", ["query", "HKCU\\Environment", "/v", name], { encoding: "utf8" });
    const value = read.status === 0 ? userVariableFromRegistry(read.stdout, name) : null;
    if (value) env[name] = value;
  }
  return env;
}

function requireConfig() {
  const config = standbyConfig(standbyEnvironment());
  if (config.problems.length > 0) {
    throw new Error(`The standby is not set up on this laptop:\n  - ${config.problems.join("\n  - ")}\nSetup: docs/deployment.md, "The standby route".`);
  }
  return config;
}

// ── Commands ───────────────────────────────────────────────────────────────────

async function status() {
  const working = await githubActionsWorking();
  say(`GitHub Actions: ${working === null ? "could not be read" : working ? "working — the normal route is the route" : "NOT working"}`);
  const live = await liveRevision();
  say(`production serves: ${live ? live.slice(0, 9) : "could not be read"}`);
  const config = standbyConfig(standbyEnvironment());
  if (config.problems.length > 0) {
    say("GitLab standby: NOT set up");
    for (const problem of config.problems) say(`  - ${problem}`);
  } else {
    try {
      const project = await gitlab(config, "");
      say(`GitLab standby: ${project.path_with_namespace} (${project.visibility}) — reachable, token accepted`);
      if (project.visibility !== "private") say("  🔴 the GitLab project is NOT private — make it private before any code is sent.");
    } catch (error) {
      say(`GitLab standby: set, but ${error.message}`);
    }
  }
  const probe = spawnSync("railway", ["deployment", "list", "--limit", "1", "--json", ...railwayTarget({ environment: RAILWAY_ENVIRONMENT, project: RAILWAY_PROJECT_ID, service: SERVICES.web })], {
    encoding: "utf8",
    shell: process.platform === "win32",
  });
  say(`Railway sign-in on this laptop: ${probe.status === 0 ? "reads the production service" : "does NOT read the production service — sign in with `railway login`"}`);
}

async function test(argv) {
  const pr = Number(argv.find((a) => /^\d+$/.test(a)));
  if (!pr) throw new Error("Usage: node scripts/outage-standby.mjs test <pr> [--retry]");
  const config = requireConfig();
  const info = prInfo(pr);
  if (info.state !== "open") throw new Error(`PR #${pr} is ${info.state} — nothing to test.`);
  const project = await gitlab(config, "");
  if (project.visibility !== "private") throw new Error("The GitLab project is not private. No code is sent to it.");

  const built = buildStandbyCommits(pr);
  say(`#${pr} ${info.title}`);
  say(`built ${built.real.slice(0, 9)} (PR ${built.head.slice(0, 9)} onto main ${built.main.slice(0, 9)}); snapshot ${built.snapshot.slice(0, 9)}`);

  let { pipeline, verdict } = await readVerdict(config, built.snapshot);
  if (verdict === "none") {
    git(["push", "--force", standbyRemoteUrl(config.project), `${built.snapshot}:refs/heads/${standbyBranch(pr)}`], { env: { ...process.env, ...gitAuthEnv(config.token) } });
    say(`sent the snapshot to GitLab (${standbyBranch(pr)}), no history with it.`);
  } else if (verdict === "failed" && argv.includes("--retry")) {
    await gitlab(config, `/pipelines/${pipeline.id}/retry`, { method: "POST" });
    say(`asked GitLab to run pipeline ${pipeline.id} again.`);
    verdict = "running";
  } else {
    say(`GitLab already holds a pipeline for this exact code: ${verdict}.`);
  }

  const deadline = Date.now() + TEST_WAIT_MINUTES * 60_000;
  let last = "";
  while (verdict === "none" || verdict === "running") {
    if (Date.now() > deadline) {
      say(`NO VERDICT — GitLab had not finished after ${TEST_WAIT_MINUTES} minutes. This is not a pass.`);
      process.exitCode = 2;
      return;
    }
    await sleep(30_000);
    ({ pipeline, verdict } = await readVerdict(config, built.snapshot).catch(() => ({ pipeline, verdict })));
    const now = pipeline ? `${pipeline.status}` : "waiting for GitLab to start";
    if (now !== last) say(`[${cairo()}] pipeline: ${now}`);
    last = now;
  }
  if (verdict === "passed") {
    say(`PASS — GitLab ran lint, the typecheck, the contract checks and the whole suite on this code. ${pipeline.web_url}`);
    return;
  }
  const jobs = await gitlab(config, `/pipelines/${pipeline.id}/jobs?per_page=50`).catch(() => []);
  say(`FAIL — ${pipeline.web_url}`);
  for (const job of jobs.filter((j) => j.status !== "success")) say(`  ${job.name}: ${job.status}  ${job.web_url}`);
  process.exitCode = 1;
}

function railwayStreaming(args, cwd) {
  return new Promise((resolvePromise) => {
    const child = spawn("railway", args, { cwd, shell: process.platform === "win32", stdio: "inherit" });
    child.on("close", (code) => resolvePromise(code ?? 1));
    child.on("error", () => resolvePromise(1));
  });
}

async function ship(argv) {
  const known = new Set(["--worker", "--dry-run", "--even-though-actions-work"]);
  const unknown = argv.filter((a) => a.startsWith("--") && !known.has(a));
  if (unknown.length) throw new Error(`Unknown option(s): ${unknown.join(" ")}`);
  const pr = Number(argv.find((a) => /^\d+$/.test(a)));
  if (!pr) throw new Error("Usage: node scripts/outage-standby.mjs ship <pr> [--worker] [--dry-run] [--even-though-actions-work]");
  const dryRun = argv.includes("--dry-run");
  const config = requireConfig();
  const info = prInfo(pr);

  const built = info.state === "open" ? buildStandbyCommits(pr) : null;
  const verdict = built ? (await readVerdict(config, built.snapshot)).verdict : "none";
  const migrations = spawnSync("node", ["scripts/migration-merge-gate.mjs", String(pr)], { encoding: "utf8" });
  const actionsWorking = await githubActionsWorking();
  const refusal = shipRefusal({
    actionsWorking,
    force: argv.includes("--even-though-actions-work"),
    migrationsOnProduction: migrations.status === 0,
    prState: info.state,
    verdict,
  });
  if (refusal) {
    say(`REFUSED — ${refusal}`);
    process.exitCode = 3;
    return;
  }
  // An unreadable status page never shuts the standby (in an outage it may be the page that is down), but it
  // is SAID: until 23 Dec 2026 `ship` went ahead on "could not be read" exactly as on "NOT working", in silence.
  // Said only here, past the refusals, because "going ahead" above one was not true.
  if (actionsWorking === null) say("GitHub's status page could not be read — going ahead as in an outage. If Actions is in fact working, stop here: the normal route is the route.");

  const services = argv.includes("--worker") ? [SERVICES.worker, SERVICES.web] : [SERVICES.web];
  const target = (service) => railwayTarget({ environment: RAILWAY_ENVIRONMENT, project: RAILWAY_PROJECT_ID, service });
  // A clean copy of exactly that tree, OUTSIDE the repo. Every Railway command below names the project, the
  // environment and the service: a folder outside the repo can be linked to another project.
  // The copy is left where it is afterwards (it holds the repo's own documents, and no session deletes those);
  // Windows clears the temp folder in its own time.
  //
  // 🔴 THE EXTRACT RUNS BEFORE THE PUSH, IN A DRY RUN TOO, AND WITH RELATIVE NAMES. From a session's shell the
  // first `tar` on the path is Git Bash's GNU tar, which reads the `C:` of an absolute Windows path as a remote
  // host and exits 128 ("Cannot connect to C: resolve failed", reproduced 23 Dec 2026). It used to run after the
  // push and past the dry run's return, so a rehearsal passed and a real ship failed with the standby branch
  // already moved. Inside the folder, by name, both tars extract it. A dry run extracts ONE small file by the
  // same command: it meets the same failure, and does not leave a 281 MB copy in Temp at every rehearsal.
  const folder = mkdtempSync(join(tmpdir(), "phoenix-standby-"));
  const tree = join(folder, "tree");
  mkdirSync(tree);
  git(["archive", "--format=tar", "-o", join(folder, "tree.tar"), built.real]);
  run("tar", ["-xf", "tree.tar", "-C", "tree", ...(dryRun ? ["package.json"] : [])], { cwd: folder });
  unlinkSync(join(folder, "tree.tar"));

  if (dryRun) {
    const probe = spawnSync("railway", ["deployment", "list", "--limit", "1", "--json", ...target(SERVICES.web)], { encoding: "utf8", shell: process.platform === "win32" });
    if (probe.status !== 0) throw new Error("Dry run: this laptop's Railway sign-in could not read the production service.");
    say(`DRY RUN — ${built.real.slice(0, 9)} for #${pr} passed GitLab and every gate; its archive extracts; the Railway sign-in works; nothing uploaded.`);
    return;
  }

  // The uploaded commit is named on GitHub, so the drift check and the ship skill can resolve what healthz reports.
  git(["push", "--force", "origin", `${built.real}:refs/heads/${STANDBY_GITHUB_BRANCH}`]);

  {
    mkdirSync(join(tree, "public"), { recursive: true });
    writeFileSync(resolve(tree, MARKER_PATH), standbyMarker({ builtAt: new Date().toISOString(), pr, sha: built.real }));

    const started = Date.now();
    for (const service of services) {
      const web = service === SERVICES.web;
      say(`uploading ${built.real.slice(0, 9)} to ${service} …`);
      const code = await railwayStreaming(["up", web ? "--ci" : "--detach", ...target(service)], tree);
      if (code !== 0) throw new Error(`railway up for ${service} failed — read the build log above. Production still serves the old version.`);
    }
    while (Date.now() - started < LIVE_WAIT_MINUTES * 60_000) {
      if ((await liveRevision()) === built.real) {
        say(`LIVE at ${cairo()} Cairo — production serves ${built.real.slice(0, 9)} (#${pr} ${info.title}).`);
        say("🔴 Merge the PR the normal way the moment GitHub is back: until then the next normal deploy of main removes this change.");
        return;
      }
      await sleep(10_000);
    }
    throw new Error(`production did not report ${built.real.slice(0, 9)} within ${LIVE_WAIT_MINUTES} minutes. Read Railway's deployments before anything else.`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [command, ...rest] = process.argv.slice(2);
  const commands = { ship, status, test };
  if (!commands[command]) {
    console.error("Usage: node scripts/outage-standby.mjs status | test <pr> [--retry] | ship <pr> [--worker] [--dry-run]");
    process.exit(2);
  }
  commands[command](rest).catch((error) => {
    console.error(`[standby] ${error.message}`);
    process.exit(1);
  });
}
