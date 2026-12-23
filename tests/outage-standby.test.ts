import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

import {
  SNAPSHOT_IDENTITY,
  STANDBY_ENV,
  STANDBY_GITHUB_BRANCH,
  actionsAreWorking,
  gitAuthEnv,
  parseStandbyTrailer,
  pipelineVerdict,
  railwayTarget,
  shipRefusal,
  standbyApi,
  standbyBranch,
  standbyConfig,
  standbyMarker,
  standbyRemoteUrl,
  standbyTrailer,
  userVariableFromRegistry,
} from "../scripts/lib/outage-standby-plan.mjs";
import { stripComments, stripHashComments } from "./support/comment-strip.ts";

/**
 * The standby route for a GitHub Actions outage (owner, 7 Dec 2026: "find a backup way to merge when github is in
 * an outage", "we can use gitlab or any other", then his pick "GitLab tests, laptop ships"; docs/deployment.md,
 * "The standby route").
 *
 * What would fail silently if lost, and is pinned here:
 *   1. `ship` uploads only code GitLab PASSED, only while GitHub Actions is down, only with its migrations applied.
 *   2. GitLab's pipeline runs every command GitHub's own `checks` gates on — a standby that tests less is a way
 *      to ship what the real gate would have refused.
 *   3. GitLab holds no production key and gets no history; its token never reaches a command line.
 *   4. Nothing on GitHub runs for the standby's branch, and nothing in the route merges.
 */
export function runOutageStandbyTests(): void {
  const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

  // ── 1. What the laptop must hold, read forgivingly and refused plainly ─────────────────────────
  {
    const none = standbyConfig({});
    assert.equal(none.problems.length, 2, "with nothing set, both the project and the token are named");
    assert.ok(none.problems.some((problem: string) => problem.includes(STANDBY_ENV.project)) && none.problems.some((problem: string) => problem.includes(STANDBY_ENV.token)));
    const set = standbyConfig({ [STANDBY_ENV.project]: " https://gitlab.com/sato-standby/phoenix-standby.git ", [STANDBY_ENV.token]: " glpat-abc " });
    assert.deepEqual([set.problems, set.project, set.token], [[], "sato-standby/phoenix-standby", "glpat-abc"], "a pasted address is read as the path");
    assert.equal(standbyConfig({ [STANDBY_ENV.project]: "phoenix-standby", [STANDBY_ENV.token]: "t" }).problems.length, 1, "a bare name is not a project path");
    assert.equal(standbyRemoteUrl("a/b"), "https://gitlab.com/a/b.git");
    assert.equal(standbyApi("a/b", "/pipelines?sha=x"), "https://gitlab.com/api/v4/projects/a%2Fb/pipelines?sha=x");
    assert.equal(standbyBranch(989), "standby/pr-989");
    const registry = ["", "HKEY_CURRENT_USER/Environment", "    PHOENIX_GITLAB_STANDBY_TOKEN    REG_SZ    glpat-abc", "", ""].join("\r\n");
    assert.equal(userVariableFromRegistry(registry, STANDBY_ENV.token), "glpat-abc", "a variable set after the app started is read from his own registry key");
    assert.equal(userVariableFromRegistry(registry, STANDBY_ENV.project), null, "another variable's value is never taken for this one");
    assert.equal(userVariableFromRegistry("ERROR: The system was unable to find the specified registry key or value.", STANDBY_ENV.token), null);
  }

  // ── 2. The token signs ONE git command in through the environment, and never opens a sign-in window ──
  {
    const env = gitAuthEnv("glpat-secret");
    assert.equal(env.GIT_CONFIG_KEY_0, "http.https://gitlab.com/.extraheader", "the header goes to GitLab and nowhere else");
    assert.equal(env.GIT_CONFIG_VALUE_0, `Authorization: Basic ${Buffer.from("oauth2:glpat-secret").toString("base64")}`);
    assert.deepEqual([env.GIT_CONFIG_KEY_1, env.GIT_CONFIG_VALUE_1, env.GIT_TERMINAL_PROMPT, env.GIT_CONFIG_COUNT], ["credential.helper", "", "0", "2"], "a refused token fails; it never prompts");
  }

  // ── 3. GitLab's answer for one commit ──────────────────────────────────────────────────
  {
    const sha = "a".repeat(40);
    const other = "b".repeat(40);
    assert.equal(pipelineVerdict([], sha).verdict, "none");
    assert.equal(pipelineVerdict(null, sha).verdict, "none", "an unreadable answer is never a pass");
    assert.equal(pipelineVerdict([{ id: 9, sha: other, status: "success" }], sha).verdict, "none", "another commit's pass is not this commit's");
    assert.equal(pipelineVerdict([{ id: 1, sha, status: "success" }], sha).verdict, "passed");
    for (const status of ["failed", "canceled", "skipped"]) assert.equal(pipelineVerdict([{ id: 1, sha, status }], sha).verdict, "failed", `${status} is not a pass`);
    for (const status of ["created", "pending", "running", "manual", "waiting_for_resource", "anything-new"]) {
      assert.equal(pipelineVerdict([{ id: 1, sha, status }], sha).verdict, "running", `${status} is not finished, and never a pass`);
    }
    assert.equal(pipelineVerdict([{ id: 1, sha, status: "failed" }, { id: 2, sha, status: "success" }], sha).verdict, "passed", "a retry that passed outranks the failure before it");
    assert.equal(pipelineVerdict([{ id: 2, sha, status: "failed" }, { id: 1, sha, status: "success" }], sha).verdict, "failed", "🔒 the NEWEST pipeline decides: a later failure outranks an earlier pass");
  }

  // ── 4. GitHub's own word on Actions ───────────────────────────────────────────────────
  {
    assert.equal(actionsAreWorking([{ name: "Actions", status: "operational" }]), true);
    assert.equal(actionsAreWorking([{ name: "Actions", status: "major_outage" }, { name: "Pages", status: "operational" }]), false);
    assert.equal(actionsAreWorking([{ name: "Actions", status: "degraded_performance" }]), false);
    assert.equal(actionsAreWorking([{ name: "Pages", status: "operational" }]), false, "a page that does not name Actions is not 'working'");
    assert.equal(actionsAreWorking(null), false);
  }

  // ── 5. 🔒 Why `ship` refuses ────────────────────────────────────────────────────────
  {
    const ok = { actionsWorking: false, force: false, migrationsOnProduction: true, prState: "open", verdict: "passed" };
    assert.equal(shipRefusal(ok), null, "an open PR, GitLab passed, Actions down, migrations applied: it may upload");
    assert.match(shipRefusal({ ...ok, verdict: "failed" }) ?? "", /FAILED/, "🔒 a red GitLab run is never uploaded");
    assert.match(shipRefusal({ ...ok, verdict: "none" }) ?? "", /has not tested this exact code/, "🔒 untested code is never uploaded");
    assert.match(shipRefusal({ ...ok, verdict: "running" }) ?? "", /still testing/);
    assert.match(shipRefusal({ ...ok, verdict: "something-new" }) ?? "", /FAILED/, "an unknown verdict is not a pass");
    assert.match(shipRefusal({ ...ok, actionsWorking: true }) ?? "", /normal route/, "🔒 while GitHub Actions works the standby stays shut");
    assert.equal(shipRefusal({ ...ok, actionsWorking: true, force: true }), null, "only the named flag opens it then");
    assert.equal(shipRefusal({ ...ok, actionsWorking: null }), null, "a status page that cannot be read does not shut the standby during an outage");
    assert.match(shipRefusal({ ...ok, migrationsOnProduction: false }) ?? "", /migration/, "🔒 code is never uploaded ahead of its migration");
    assert.match(shipRefusal({ ...ok, prState: "merged" }) ?? "", /already merged/);
    assert.match(shipRefusal({ ...ok, prState: "closed" }) ?? "", /closed without merging/);
    assert.match(shipRefusal({ ...ok, actionsWorking: true, force: true, verdict: "failed" }) ?? "", /FAILED/, "the flag opens the outage gate only, never the test gate");
  }

  // ── 6. What the upload carries, and where every Railway command points ──────────────────────────
  {
    const sha = "c".repeat(40);
    const marker = JSON.parse(standbyMarker({ builtAt: "2026-12-07T19:00:00.000Z", pr: 989, sha }));
    assert.deepEqual(marker, { builtAt: "2026-12-07T19:00:00.000Z", prs: [989], revision: sha, route: "standby" }, "healthz reads `revision`; the release gate lets a marked upload through");
    assert.deepEqual(railwayTarget({ environment: "production", project: "p", service: "s" }), ["--service", "s", "--environment", "production", "--project", "p"]);
    assert.equal(parseStandbyTrailer(`standby deploy: #989 on top of main\n\n${standbyTrailer(989)}\n`), 989);
    assert.equal(parseStandbyTrailer("Urgent-PR: 7"), null);
    for (const key of ["GIT_AUTHOR_DATE", "GIT_AUTHOR_EMAIL", "GIT_AUTHOR_NAME", "GIT_COMMITTER_DATE", "GIT_COMMITTER_EMAIL", "GIT_COMMITTER_NAME"] as const) {
      assert.ok(SNAPSHOT_IDENTITY[key], `${key} is fixed, so one tree always makes the same snapshot commit`);
    }
  }

  // ── 7. The script: the gate comes first, the token stays out of sight, nothing merges ───────────────
  {
    const script = stripComments(read("scripts/outage-standby.mjs"));
    const ship = script.slice(script.indexOf("async function ship("));
    const refusal = ship.indexOf("if (refusal) {");
    assert.ok(refusal > 0 && refusal < ship.indexOf('"push", "--force", "origin"') && refusal < ship.indexOf('["up",'), "🔒 `ship` refuses before it pushes or uploads anything");
    assert.ok(ship.indexOf("readVerdict(config, built.snapshot)") > 0, "the verdict asked for is the one for exactly the code being shipped");
    // 🔴 THE EXTRACT (23 Dec 2026). From a session's shell the first `tar` is Git Bash's GNU tar, which reads
    // the `C:` of an absolute Windows path as a remote host and exits 128. It ran after the push and past the
    // dry run's return, so a rehearsal passed and a real ship failed with the standby branch already moved.
    const extract = ship.indexOf('run("tar", ["-xf", "tree.tar", "-C", "tree", ...(dryRun ? ["package.json"] : [])], { cwd: folder })');
    assert.ok(extract > 0, "🔒 the tree is extracted by relative name from inside its folder, never by an absolute Windows path");
    assert.ok(!/run\("tar", \[[^\]]*(tarball|join\()/.test(ship), "no absolute path is handed to tar");
    assert.ok(extract < ship.indexOf("if (dryRun) {"), "a dry run performs the extract too, so a rehearsal meets what a real ship meets");
    assert.ok(extract < ship.indexOf('"push", "--force", "origin"'), "and it runs before the push, so a failed extract leaves the standby branch where it was");
    assert.ok(refusal < extract, "still after the refusal");
    const saidUnread = ship.indexOf("if (actionsWorking === null) say(");
    assert.ok(saidUnread > refusal && saidUnread < extract, "a status page that could not be read is SAID as `ship` goes ahead, and never above a refusal");
    assert.ok(ship.includes('spawnSync("node", ["scripts/migration-merge-gate.mjs", String(pr)]'), "the migration gate is the repo's own");
    assert.ok(!/oauth2|PRIVATE-TOKEN.*argv|\$\{config\.token\}/.test(script.replace('headers: { "PRIVATE-TOKEN": config.token', "")), "the token is never written into a command or an address");
    assert.ok(script.includes("env: { ...process.env, ...gitAuthEnv(config.token) }"), "the push signs in through git's environment");
    assert.ok(/spawnSync\("reg", \["query", "HKCU[^"]*Environment", "\/v", name\]/.test(script), "the registry is asked by the variable's NAME; its value never reaches a command line");
    assert.equal(script.split("= standbyConfig(").length, script.split("= standbyConfig(standbyEnvironment())").length, "every read of the config goes through the registry fallback");
    const railwayCalls = script.match(/(spawnSync|railwayStreaming)\(\s*("railway", )?\[[^\]]*\]/g) ?? [];
    const naming = railwayCalls.filter((call) => /"deployment"|"up"/.test(call));
    assert.ok(naming.length >= 3, "the Railway calls are found");
    for (const call of naming) assert.ok(/\.\.\.(target\(|railwayTarget\()/.test(call), `🔒 every Railway command names the project, environment and service: ${call.slice(0, 60)}`);
    assert.ok(!/gh["',\s[\]]+pr["',\s[\]]+merge|"merge", "--|update-ref|rmSync/.test(script), "the route never merges, never moves a ref on main, never deletes a folder");
    assert.ok(script.includes('if (project.visibility !== "private") throw new Error('), "no code is sent to a project that is not private");
    assert.ok(script.includes("refs/heads/${STANDBY_GITHUB_BRANCH}") && STANDBY_GITHUB_BRANCH === "standby/production");
  }

  // ── 8. 🔒 GitLab runs everything GitHub's `checks` gates on ─────────────────────────────────
  {
    const gitlab = stripHashComments(read(".gitlab-ci.yml"));
    const ci = read(".github/workflows/ci.yml");
    const staticJob = ci.slice(ci.indexOf("\n  static:\n"), ci.indexOf("\n  unit:\n"));
    const gating = staticJob
      .split(/\n      - name: /)
      .slice(1)
      .filter((step) => !/continue-on-error: true/.test(step))
      .flatMap((step) => step.split("\n").map((line) => line.replace(/^\s*(run:\s*)?/, "").trim()))
      // EVERY command a gating step runs, whatever its shape: a new gate of a new kind is caught too.
      .filter((line) => /^(pnpm|node|npx|npm) /.test(line));
    assert.ok(gating.length >= 13, `ci.yml's static job is read (${gating.length} gating commands)`);
    for (const command of gating) assert.ok(gitlab.includes(command), `🔒 the standby pipeline runs "${command}", as ci.yml's static job does`);
    const unitJob = ci.slice(ci.indexOf("\n  unit:\n"), ci.indexOf("\n  checks:\n"));
    assert.ok(/part: \[1, 2, 3, 4\]/.test(unitJob) && /PHX_TEST_SHARDS: "2"/.test(unitJob), "ci.yml's suite is four parts of two shards");
    assert.ok(/PHX_PART: \["1", "2"\]/.test(gitlab) && /PHX_TEST_SHARDS: "2"/.test(gitlab) && gitlab.includes('PHX_TEST_PART="$PHX_PART/2"'), "the standby runs the same suite as two parts of two: its GitLab project is private, so its minutes are counted");
    assert.ok(gitlab.includes("pnpm run test:sharded") && gitlab.includes("node scripts/ci-unit-coverage.mjs unit-coverage"), "with the proof that every test ran exactly once");
    assert.ok(gitlab.includes("pnpm install --frozen-lockfile"), "from the locked dependencies");
    assert.match(gitlab, /workflow:\s*\n\s*rules:\s*\n\s*- if: '\$CI_COMMIT_BRANCH =~ \/\^standby\\\/\/'/, "🔒 it runs on a standby branch and on nothing else");
    assert.ok(!/railway|deploy|token|secret/i.test(gitlab), "🔒 GitLab's pipeline holds no key and deploys nothing");
    assert.ok(!/allow_failure:\s*true|when:\s*manual/.test(gitlab), "no job may fail quietly or wait for a click");
  }

  // ── 9. Nothing on GitHub runs for the standby's branch ─────────────────────────────────────
  {
    // The upload's commit is pushed to GitHub as `standby/production` so healthz's revision can be resolved. A
    // workflow whose `push:` trigger names no branches would run on that push (and bill for it, or deploy).
    const folder = new URL("../.github/workflows/", import.meta.url);
    let pushTriggers = 0;
    for (const file of readdirSync(folder)) {
      const workflow = stripHashComments(readFileSync(new URL(file, folder), "utf8"));
      assert.ok(!/standby\/(production|pr-|\*)/.test(workflow), `${file} must not name a standby branch`);
      const push = /^ {2}push:[^\n]*\n((?: {4}[^\n]*\n|[ \t]*\n)*)/m.exec(workflow);
      if (!push) continue;
      pushTriggers += 1;
      assert.match(push[1], /^ {4}branches:/m, `🔒 ${file} runs on a push to ANY branch, so it would run on ${STANDBY_GITHUB_BRANCH}`);
    }
    assert.ok(pushTriggers >= 5, `the workflows' push triggers are found (${pushTriggers})`);
  }
}
