import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { JOBS as DECLARED_JOBS, ROBOT } from "../scripts/cronjob-sync.mjs";
import { createTurbifyConsoleDriver } from "../src/lib/mailbox-offboarding/robot/turbify-console.ts";
import { parseRobotActor } from "../src/lib/new-hire-mailbox/robot/actions/actor.ts";
import { forwardToRobotService, ROBOT_ACTIONS, robotActionPath } from "../src/lib/new-hire-mailbox/robot/actions/forward.ts";
import { mailboxRobotsRunFailure, ROBOT_FAILURE_DETAIL_CHARS } from "../src/lib/new-hire-mailbox/robot/robots-run-verdict.ts";
import { createJoinerDriverFromEnv } from "../src/lib/new-hire-mailbox/robot/sweep-deps.ts";
import { jobSchedulesFor } from "../src/lib/observability/job-schedule.ts";
import { resolveProcessRole, robotOnlyRouteRefusal, runsBackgroundJobs, workerOnlyRouteRefusal } from "../src/lib/platform/process-role.ts";
import {
  RobotDriverRefusedError,
  robotDriverRefusal,
  robotServiceConfigured,
  robotServiceUrl,
} from "../src/lib/platform/robot-service.ts";
import { answerNowRouteProblems } from "./cron-answer-now.test.ts";
import { stripComments } from "./support/comment-strip.ts";

/**
 * THE TURBIFY MAILBOX ROBOTS RUN ON THEIR OWN RAILWAY SERVICE ONCE IT IS SWITCHED ON (audit REC-075).
 *
 * The robots drive a real Chromium against the Turbify console. Until now they ran inside the website,
 * beside the pages employees use. The owner chose "own small Railway service": `phoenix-workforce-robot`,
 * `PHOENIX_PROCESS_ROLE=robot`, and one switch on the website, `PHOENIX_ROBOT_SERVICE_URL`. What this
 * file pins:
 *   1. with the switch OFF nothing changes — every process builds a driver as before;
 *   2. with it ON, both driver factories refuse anywhere but the robot service, BEFORE anything is read
 *      or launched;
 *   3. the robot cron route and the four internal routes refuse off the robot service, the internal
 *      ones only after the CRON_SECRET bearer;
 *   4. the four website routes keep their session, CSRF, role and rate-limit checks and forward only
 *      after them; the forwarder passes the robot service's answer through unchanged and says 502,
 *      without a credential, when it cannot reach it;
 *   5. the daily sweep skips the two robot passes once the switch is on;
 *   6. the Railway block for the service is Europe, robot role, and none of the website's variables;
 *   7. the robots' heartbeat reads what each pass reported, so a pass that could not run turns it red.
 */

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const code = (path: string) => stripComments(read(path));

const ENV_KEYS = [
  "CRON_SECRET",
  "CRON_SECRET_PREVIOUS",
  "PHOENIX_PROCESS_ROLE",
  "PHOENIX_ROBOT_SERVICE_URL",
  "PHOENIX_TURBIFY_ADMIN_PASSWORD",
  "PHOENIX_TURBIFY_ADMIN_USER",
] as const;

/** Runs `body` with exactly these variables set (the rest of ENV_KEYS unset), then puts every one back. */
async function withEnv(values: Partial<Record<(typeof ENV_KEYS)[number], string>>, body: () => Promise<void> | void) {
  const saved = new Map(ENV_KEYS.map((key) => [key, process.env[key]] as const));
  for (const key of ENV_KEYS) delete process.env[key];
  Object.assign(process.env, values);
  try {
    await body();
  } finally {
    for (const [key, value] of saved) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

const URL_ON = "https://robot.phoenix.test";
const SECRET = "robot-service-test-secret";

/** The thrown error of a factory call, or null if it returned (which must never happen here). */
async function thrownBy(factory: () => Promise<unknown>): Promise<unknown> {
  try {
    await factory();
    return null;
  } catch (error) {
    return error;
  }
}

async function runFactoryGuardCases() {
  // ── The switch and the role ──────────────────────────────────────────────────────────────────
  assert.equal(robotServiceUrl(undefined), null, "unset is OFF");
  assert.equal(robotServiceUrl("   "), null, "blank is OFF");
  assert.equal(robotServiceUrl(`${URL_ON}//`), URL_ON, "trailing slashes are dropped");
  assert.equal(robotServiceConfigured("not a url"), true, "any non-empty value is ON, so a typo forwards and fails loudly rather than running here");
  assert.equal(resolveProcessRole("robot"), "robot");
  assert.equal(resolveProcessRole(" ROBOT "), "robot", "read the way every role is read");
  assert.equal(runsBackgroundJobs("robot"), false, "the robot service runs no in-process scheduler");
  assert.ok(workerOnlyRouteRefusal("cron/inbound-intake", "robot"), "nor any worker-only cron route");

  // ── The pure refusal, every combination ──────────────────────────────────────────────────────
  for (const role of [undefined, "all", "web", "worker", "robot"]) {
    assert.equal(
      robotDriverRefusal({ PHOENIX_PROCESS_ROLE: role }),
      null,
      `switch OFF: a '${role ?? "unset"}' process builds a driver exactly as before`,
    );
  }
  for (const role of [undefined, "all", "web", "worker"]) {
    assert.ok(
      robotDriverRefusal({ PHOENIX_PROCESS_ROLE: role, PHOENIX_ROBOT_SERVICE_URL: URL_ON }),
      `switch ON: a '${role ?? "unset"}' process must refuse to build a robot driver`,
    );
  }
  assert.equal(robotDriverRefusal({ PHOENIX_PROCESS_ROLE: "robot", PHOENIX_ROBOT_SERVICE_URL: URL_ON }), null, "the robot service builds it");

  // ── The real factories. No credentials are set, so a factory that gets PAST the guard throws on the
  //    missing sign-in before any browser could open — nothing here can launch Chromium. ──────────
  const factories: Array<[string, () => Promise<unknown>]> = [
    ["createTurbifyConsoleDriver", () => createTurbifyConsoleDriver()],
    ["createJoinerDriverFromEnv", () => createJoinerDriverFromEnv()],
  ];
  for (const [name, factory] of factories) {
    await withEnv({ PHOENIX_PROCESS_ROLE: "web", PHOENIX_ROBOT_SERVICE_URL: URL_ON }, async () => {
      const error = await thrownBy(factory);
      assert.ok(
        error instanceof RobotDriverRefusedError,
        `${name}: on the website with the robot service switched on, the factory must refuse with RobotDriverRefusedError (got ${String(error)})`,
      );
    });
    await withEnv({ PHOENIX_PROCESS_ROLE: "worker", PHOENIX_ROBOT_SERVICE_URL: URL_ON }, async () => {
      assert.ok((await thrownBy(factory)) instanceof RobotDriverRefusedError, `${name}: and on the worker`);
    });
    await withEnv({ PHOENIX_PROCESS_ROLE: "web" }, async () => {
      const error = await thrownBy(factory);
      assert.ok(error instanceof Error, `${name}: switch OFF, it still throws here only for the missing sign-in`);
      assert.equal(error instanceof RobotDriverRefusedError, false, `${name}: switch OFF, the website is NOT refused — today's behaviour`);
      assert.match(error.message, /PHOENIX_TURBIFY_ADMIN_USER/, `${name}: it got past the guard to the credential check`);
    });
    await withEnv({ PHOENIX_PROCESS_ROLE: "robot", PHOENIX_ROBOT_SERVICE_URL: URL_ON }, async () => {
      const error = await thrownBy(factory);
      assert.equal(error instanceof RobotDriverRefusedError, false, `${name}: the robot service is never refused`);
    });
  }
}

async function runRobotOnlyRouteCases() {
  // ── The refusal itself ───────────────────────────────────────────────────────────────────────
  for (const role of [undefined, "all", "web", "worker"]) {
    const refusal = robotOnlyRouteRefusal("cron/mailbox-robots", role);
    assert.ok(refusal, `a '${role ?? "unset"}' process refuses a robot-only route — an unset role too`);
    assert.equal(refusal.status, 503);
    assert.equal(refusal.body.error, "wrong_process");
  }
  assert.equal(robotOnlyRouteRefusal("cron/mailbox-robots", "robot"), null);

  // ── The cron route, called for real: bearer first, then the role, before any run starts ───────
  const { GET: cronGet } = await import("../app/api/cron/mailbox-robots/route.ts");
  const cronRequest = (bearer?: string) =>
    new Request("https://phoenix.test/api/cron/mailbox-robots?wait=1", {
      headers: bearer ? { authorization: `Bearer ${bearer}` } : {},
    });
  await withEnv({ CRON_SECRET: SECRET, PHOENIX_PROCESS_ROLE: "web" }, async () => {
    assert.equal((await cronGet(cronRequest())).status, 401, "no bearer: 401, before the role is even read");
    const wrong = await cronGet(cronRequest(SECRET));
    assert.equal(wrong.status, 503, "the website refuses the robot cron loudly");
    assert.equal(((await wrong.json()) as { error?: string }).error, "wrong_process");
  });
  await withEnv({ CRON_SECRET: SECRET, PHOENIX_PROCESS_ROLE: "worker" }, async () => {
    assert.equal((await cronGet(cronRequest(SECRET))).status, 503, "and so does the worker");
  });

  const cronSource = code("../app/api/cron/mailbox-robots/route.ts");
  assert.deepEqual(
    answerNowRouteProblems(cronSource, "JOB_SLUG", /pingDeadMansSwitch\(JOB_SLUG/),
    [],
    "the robot cron checks the bearer before it answers, answers 202 at once, and reports to its heartbeat",
  );
  const handler = cronSource.slice(cronSource.indexOf("export async function GET("));
  const denied = handler.indexOf("if (denied) return denied;");
  const wrongProcess = handler.indexOf('refuseUnlessRobot(JOB)');
  const answer = handler.indexOf("answerNowThenFinish(");
  assert.ok(denied > -1 && wrongProcess > denied && answer > wrongProcess, "bearer, then role, then the answer — in that order");
  assert.match(cronSource, /claimJobLease\(client\(\), \{ holder, jobKey: LEASE_KEY, ttlSeconds: LEASE_TTL_SECONDS \}\)/, "one run at a time, by lease");
  assert.match(cronSource, /if \(!lease\.held\)/, "a run that does not hold the lease does nothing");
  assert.match(cronSource, /runRobotSweepPass\(\{ createDriver: session\.borrow \}\)/);
  assert.match(cronSource, /runJoinerSweepPass\(defaultJoinerSweepDeps\(\)\)/);

  // ── The four internal routes, called for real ────────────────────────────────────────────────
  const post = (bearer: string | null, body: unknown) =>
    new Request("https://robot.phoenix.test/api/internal/mailbox-robot/x", {
      body: JSON.stringify(body),
      headers: { "content-type": "application/json", ...(bearer ? { authorization: `Bearer ${bearer}` } : {}) },
      method: "POST",
    });
  const actor = { hrId: "B-10", loginId: "login-1" };
  for (const action of ROBOT_ACTIONS) {
    const { POST } = await import(`../app/api/internal/mailbox-robot/${action}/route.ts`);
    await withEnv({ CRON_SECRET: SECRET, PHOENIX_PROCESS_ROLE: "robot" }, async () => {
      assert.equal((await POST(post(null, { actor, request: { dryRun: false } }))).status, 401, `${action}: no bearer, no run`);
      assert.equal((await POST(post("wrong", { actor, request: { dryRun: false } }))).status, 401, `${action}: a wrong bearer, no run`);
      assert.equal(
        (await POST(post(SECRET, { request: { dryRun: false } }))).status,
        400,
        `${action}: a forwarded request that does not name who asked is refused before anything runs`,
      );
    });
    for (const role of ["web", "worker", "all"]) {
      await withEnv({ CRON_SECRET: SECRET, PHOENIX_PROCESS_ROLE: role }, async () => {
        const response = await POST(post(SECRET, { actor, request: { dryRun: false } }));
        assert.equal(response.status, 503, `${action}: a '${role}' process refuses even with the right bearer`);
        assert.equal(((await response.json()) as { error?: string }).error, "wrong_process");
      });
    }
    await withEnv({ CRON_SECRET: SECRET, PHOENIX_PROCESS_ROLE: "web" }, async () => {
      assert.equal((await POST(post(null, { actor }))).status, 401, `${action}: the bearer is checked BEFORE the role`);
    });
    const source = code(`../app/api/internal/mailbox-robot/${action}/route.ts`);
    assert.match(source, new RegExp(`handleInternalRobotRequest\\(request, "${action}"`), `${action}: through the one shared door`);
  }
  // The live-only three refuse a forwarded dry run (the website answers those itself).
  for (const action of ["invite-inbox", "app-password-controls", "app-password-rehearsal"] as const) {
    const { POST } = await import(`../app/api/internal/mailbox-robot/${action}/route.ts`);
    await withEnv({ CRON_SECRET: SECRET, PHOENIX_PROCESS_ROLE: "robot" }, async () => {
      assert.equal((await POST(post(SECRET, { actor, request: { dryRun: true } }))).status, 400, `${action}: a forwarded dry run opens nothing`);
    });
  }

  const door = code("../src/lib/new-hire-mailbox/robot/actions/internal-route.ts");
  const bearerAt = door.indexOf("assertCronAuthorized(request, job)");
  const roleAt = door.indexOf("refuseUnlessRobot(job)");
  const bodyAt = door.indexOf("request.json()");
  assert.ok(bearerAt > -1 && roleAt > bearerAt && bodyAt > roleAt, "the shared door: bearer, then role, then the body");

  assert.match(code("../proxy.ts"), /pathname\.startsWith\("\/api\/internal\/mailbox-robot\/"\)/, "the server-to-server POST is CSRF-exempt, its bearer checked in the route");

  // ── The actor ────────────────────────────────────────────────────────────────────────────────
  assert.deepEqual(parseRobotActor(actor), actor);
  assert.deepEqual(parseRobotActor({ hrId: null, loginId: "x" }), { hrId: null, loginId: "x" });
  assert.equal(parseRobotActor({ hrId: null, loginId: null }), null, "someone must be named");
  assert.equal(parseRobotActor({ hrId: 7, loginId: "x" }), null);
  assert.equal(parseRobotActor(null), null);
}

async function runWebRouteCases() {
  const routes: Array<[string, (typeof ROBOT_ACTIONS)[number], RegExp]> = [
    ["../app/api/new-hire-mailboxes/adopt/route.ts", "adopt", /if \(!parsed\.dryRun && robotServiceConfigured\(\)\)/],
    ["../app/api/new-hire-mailboxes/invite-inbox/route.ts", "invite-inbox", /if \(!dryRun && robotServiceConfigured\(\)\)/],
    ["../app/api/new-hire-mailboxes/app-password-controls/route.ts", "app-password-controls", /if \(robotServiceConfigured\(\)\)/],
    ["../app/api/new-hire-mailboxes/app-password-rehearsal/route.ts", "app-password-rehearsal", /if \(robotServiceConfigured\(\)\)/],
    ["../app/api/mailbox-offboarding/edit-form-controls/route.ts", "edit-form-controls", /if \(robotServiceConfigured\(\)\)/],
  ];
  for (const [file, action, gate] of routes) {
    const source = code(file).replace(/\s+/g, " ");
    const handler = source.slice(source.indexOf("export async function POST("));
    const csrf = handler.indexOf("assertSameOriginMutation(request)");
    const session = handler.indexOf("resolveAccessContext(request)");
    const role = handler.indexOf("canReadInitialPassword(access.role)");
    const limit = handler.indexOf("assertApiRateLimit(");
    const forward = handler.indexOf(`forwardToRobotService({ action: "${action}"`);
    assert.ok(forward > -1, `${file}: forwards to the robot service when it is switched on`);
    assert.ok(csrf > -1 && csrf < forward, `${file}: CSRF before forwarding`);
    assert.ok(session > -1 && session < forward, `${file}: the session before forwarding`);
    assert.ok(role > -1 && role < forward, `${file}: the System Administrator check before forwarding`);
    assert.ok(limit > -1 && limit < forward, `${file}: the rate limit before forwarding — a forward is a live robot run`);
    assert.match(handler, gate, `${file}: forwards only a LIVE run, and only when switched on`);
    assert.equal(/createJoinerDriverFromEnv|createTurbifyConsoleDriver/.test(source), false, `${file}: builds no driver of its own`);
    assert.match(handler, /return await run[A-Za-z]+Action\(/, `${file}: otherwise it runs the ONE shared implementation here`);
  }
}

async function runForwarderCases() {
  type Call = { body: string; headers: Record<string, string>; method: string; url: string };
  const calls: Call[] = [];
  const wakes: string[] = [];
  /** The robot service answering its wake call, then whatever the case says. */
  const awake = (then: (url: string, init: RequestInit) => Promise<Response>) => async (url: string, init: RequestInit) => {
    if (init.method !== "GET") return then(url, init);
    wakes.push(url);
    assert.equal(init.headers, undefined, "the wake call carries no credential");
    return new Response("{}", { status: 200 });
  };
  const answering = (status: number, body: string) => awake(async (url: string, init: RequestInit) => {
    calls.push({ body: String(init.body), headers: init.headers as Record<string, string>, method: String(init.method), url });
    return new Response(body, { headers: { "content-type": "application/json" }, status });
  });
  const actor = { hrId: "B-10", loginId: "login-1" };

  const passed = await forwardToRobotService({
    action: "adopt",
    actor,
    fetchImpl: answering(207, '{"result":{"x":1},"success":true}'),
    request: { dryRun: false, named: ["a@b.c"] },
    secret: SECRET,
    url: `${URL_ON}/`,
  });
  assert.equal(passed.status, 207, "the robot service's status comes back unchanged");
  assert.equal(await passed.text(), '{"result":{"x":1},"success":true}', "and its body, byte for byte");
  assert.equal(calls[0].url, `${URL_ON}${robotActionPath("adopt")}`, "to /api/internal/mailbox-robot/<action>");
  assert.equal(calls[0].method, "POST");
  assert.equal(calls[0].headers.Authorization, `Bearer ${SECRET}`, "with the CRON_SECRET bearer");
  assert.deepEqual(JSON.parse(calls[0].body), { actor, request: { dryRun: false, named: ["a@b.c"] } }, "carrying who asked, for the audit row");
  assert.deepEqual(wakes, [`${URL_ON}/api/healthz`], "after one read that wakes the service, which sleeps between its runs");

  // Asleep: the first call is refused while it starts, the next one answers, and the button is sent ONCE.
  for (const [asleep, posts, status] of [[1, 1, 200], [3, 0, 502]] as const) {
    let reads = 0;
    let sent = 0;
    const woken = await forwardToRobotService({
      action: "adopt",
      actor,
      fetchImpl: async (_url, init) => {
        if (init.method === "GET") return new Response("", { status: (reads += 1) <= asleep ? 502 : 200 });
        sent += 1;
        return new Response("{}", { status: 200 });
      },
      request: { dryRun: false },
      secret: SECRET,
      url: URL_ON,
      wakePauseMs: 0,
    });
    assert.deepEqual([woken.status, sent], [status, posts], `🔴 refused ${asleep} time(s): the button is sent ${posts} time(s), never into a service that is not up`);
    if (posts === 0) assert.match(await woken.text(), /nothing was run/, "and the person is told nothing ran");
  }

  const failing = await forwardToRobotService({
    action: "invite-inbox",
    actor,
    fetchImpl: awake(async () => {
      throw new TypeError(`fetch failed: ${SECRET}`);
    }),
    request: { dryRun: false },
    secret: SECRET,
    url: URL_ON,
  });
  assert.equal(failing.status, 502, "an unreachable robot service is a clear 502");
  const failingText = await failing.text();
  assert.match(failingText, /robot_service_unreachable/);
  assert.equal(failingText.includes(SECRET), false, "and the answer never carries the credential");

  const timedOut = await forwardToRobotService({
    action: "app-password-rehearsal",
    actor,
    fetchImpl: awake(async () => {
      throw new DOMException("timed out", "TimeoutError");
    }),
    request: { dryRun: false },
    secret: SECRET,
    url: URL_ON,
  });
  assert.equal(timedOut.status, 502);
  assert.match(await timedOut.text(), /may still be going on/, "a timeout says the run may still be going on there");

  const refused = await forwardToRobotService({ action: "adopt", actor, fetchImpl: answering(401, '{"error":"unauthorized"}'), request: {}, secret: SECRET, url: URL_ON });
  assert.equal(refused.status, 502, "a 401 from the robot service is the website's misconfiguration, never the user's");
  assert.match(await refused.text(), /robot_service_unauthorized/);

  const before = calls.length;
  assert.equal((await forwardToRobotService({ action: "adopt", actor, fetchImpl: answering(200, "{}"), request: {}, secret: "", url: URL_ON })).status, 503, "no CRON_SECRET: nothing is sent");
  assert.equal((await forwardToRobotService({ action: "adopt", actor, fetchImpl: answering(200, "{}"), request: {}, secret: SECRET, url: null })).status, 503, "no URL: nothing is sent");
  assert.equal((await forwardToRobotService({ action: "adopt", actor, fetchImpl: answering(200, "{}"), request: {}, secret: SECRET, url: "ftp://x" })).status, 502, "a non-http URL: nothing is sent");
  assert.equal(calls.length, before, "none of those three reached the network");
}

function runSweepCases() {
  const sweep = code("../app/api/cron/mailbox-offboarding-sweep/route.ts");
  assert.match(sweep, /const delegated = robotServiceConfigured\(\);/, "the sweep reads the switch");
  assert.match(sweep, /const robot = delegated \? robotPassesDelegated\(\) : await runRobotSweepPass\(\);/, "and skips the revocation robot when it is on");
  assert.match(
    sweep,
    /const joiner = delegated \? robotPassesDelegated\(\) : await runJoinerSweepPass\(defaultJoinerSweepDeps\(\)\);/,
    "and the joiner robot",
  );
  assert.match(sweep, /const access = await runDepartedAccessSweep\(\);/, "the departed-access sweep always stays");
  assert.match(sweep, /await runMailboxOffboardingSweep\(\)/, "and the register sweep");
}

function runRailwayBlockCases() {
  const iac = read("../.railway/railway.ts");
  const at = iac.indexOf('service("phoenix-workforce-robot"');
  assert.notEqual(at, -1, ".railway/railway.ts declares the robot service");
  const next = iac.indexOf('service("', at + 1);
  const block = iac.slice(at, next === -1 ? undefined : next);
  assert.match(block, /replicas: \{ "europe-west4-drams3a": 1 \}/, "one replica, in Europe — it must never start in sfo");
  assert.match(block, /healthcheckPath: "\/api\/readyz"/, "held by the same readiness gate as the website");
  assert.match(iac.slice(Math.max(0, at - 2000), at), /PHOENIX_PROCESS_ROLE \(=robot\)/, "its comment says the role it runs as");
  const env = /env: \{([^}]*)\}/.exec(block);
  assert.ok(env, "the robot block has an env list");
  const names = [...env[1].matchAll(/([A-Z0-9_]+): preserve\(\)/g)].map((m) => m[1]).sort();
  assert.ok(names.includes("PHOENIX_PROCESS_ROLE"), "it carries the process role");
  for (const needed of ["CRON_SECRET", "PHOENIX_TURBIFY_ADMIN_USER", "PHOENIX_TURBIFY_ADMIN_PASSWORD", "SUPABASE_SERVICE_ROLE_KEY", "PHOENIX_AUTH_SECRET"]) {
    assert.ok(names.includes(needed), `the robots need ${needed}`);
  }
  // None of the website's own integrations: no mail sender, no AI, no WhatsApp, no CRM poller, and the
  // switch itself only ever lives on the WEBSITE.
  const allowed = new Set([
    "APP_ENV", "CRON_SECRET", "HEALTHCHECKS_PING_KEY", "MAILBOX_MONITOR_SECRET", "NEXT_PUBLIC_APP_URL",
    "NEXT_PUBLIC_SUPABASE_ANON_KEY", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "NEXT_PUBLIC_SUPABASE_URL", "PHOENIX_AUTH_SECRET",
    "PHOENIX_NEW_MAILBOX_INITIAL_PASSWORD", "PHOENIX_PROCESS_ROLE", "PHOENIX_TURBIFY_ADMIN_PASSWORD", "PHOENIX_TURBIFY_ADMIN_USER",
    "PHOENIX_TURBIFY_JOINER_DRY_RUN", "PHOENIX_TURBIFY_JOINER_ENABLED", "PHOENIX_TURBIFY_REPORT_CONTROLS", "PHOENIX_TURBIFY_ROBOT_DRY_RUN",
    "PHOENIX_TURBIFY_ROBOT_ENABLED",
    "SUPABASE_SERVICE_ROLE_KEY",
  ]);
  const extra = names.filter((name) => !allowed.has(name));
  assert.deepEqual(extra, [], `the robot service carries only what the robots read — not the website's variables: ${extra.join(", ")}`);
  assert.equal(/PHOENIX_ROBOT_SERVICE_URL/.test(stripComments(iac)), false, "the switch is set on the website by hand, never in IaC");
  assert.match(iac, /resources: \[[^\]]*phoenixWorkforceRobot/, "and it is one of the project's resources, so a whole-project apply never deletes it");
}

/**
 * THE ROBOT SERVICE'S CRON JOB AND ITS HEARTBEAT ARE SWITCHED TOGETHER (armed 14 Nov 2026).
 *
 * Declared on with no heartbeat, a morning on which neither robot ran is silent. Declared off with the
 * heartbeat left in — which is what a rollback does if it stops at the job — the sweep pages every Super
 * Admin every 15 minutes about a job that was switched off on purpose.
 */
function runCronJobCases() {
  type DeclaredJob = { base?: string; enabled?: boolean; path: string; schedule: { hours: number[]; minutes: number[] } };
  const job = (DECLARED_JOBS as unknown as Record<string, DeclaredJob>)["mailbox-robots"];
  assert.ok(job, "scripts/cronjob-sync.mjs declares the robot service's cron job");
  assert.equal(job.base, ROBOT, "it calls the robot service — the website and the worker answer it 503 wrong_process");
  assert.equal(job.path, "/api/cron/mailbox-robots");
  // The service sleeps between its runs (31 Dec 2026), so it is woken in the minutes just before this one: Railway
  // puts it back to sleep after five quiet minutes, so an earlier wake would be wasted.
  const wake = (DECLARED_JOBS as unknown as Record<string, DeclaredJob>)["mailbox-robots-wake"];
  assert.ok(wake && wake.enabled !== false && wake.base === ROBOT && wake.path === "/api/healthz", "🔴 nothing wakes the robot service before its run");
  assert.deepEqual(wake.schedule.hours, job.schedule.hours, "in the same hour");
  for (const minute of wake.schedule.minutes) {
    const before = job.schedule.minutes[0] - minute;
    assert.ok(before >= 1 && before <= 4, `🔴 the wake call at minute ${minute} is ${before} minutes before the run; it must be 1 to 4`);
  }
  const declaredOn = job.enabled !== false;
  for (const splitOn of [false, true]) {
    const heartbeat = jobSchedulesFor(splitOn).find((declaration) => declaration.slug === "phoenix-mailbox-robots");
    assert.equal(
      Boolean(heartbeat),
      declaredOn,
      "the mailbox-robots job and its heartbeat phoenix-mailbox-robots are switched together: " +
        (declaredOn ? "the job is declared on, but JOB_SCHEDULES does not watch it" : "the job is declared off, but JOB_SCHEDULES still watches it and would page it as stranded"),
    );
    if (heartbeat) {
      assert.equal(
        heartbeat.schedule,
        job.schedule.minutes[0] + " " + job.schedule.hours[0] + " * * *",
        "the heartbeat expects the fire at the minute cron-job.org is told to make it",
      );
    }
  }
}

/**
 * 7. THE ROBOTS' HEARTBEAT SAYS WHAT THE ROBOTS DID (deep audit, 4 Dec 2026).
 *
 * The new-hire robot could not sign in to Turbify on 23 mornings running (12 Nov – 4 Dec) and
 * `phoenix-mailbox-robots` read `success` on every one: the passes never throw, and the route pinged
 * success whenever they returned. The verdict is read from each pass's report now, and the route pings
 * `fail` with it.
 */
function runHeartbeatVerdictCases() {
  const off = { dryRun: true, enabled: false, error: null, ran: false, result: null };
  const leaverResult = (failed: number) => ({ deferred: 0, deleted: 0, dryRun: false, failed, refused: 0, reset: 0 });
  const joinerResult = (over: Record<string, unknown> = {}) => ({
    blocked: null, considered: 3, deferred: 0, dryRun: false, enabled: true, existing: 0, failed: 0, outcomes: [], partial: 0, provisioned: 0, refused: 0,
    ...over,
  });
  const leaver = (over: Record<string, unknown>) => ({ ...off, enabled: true, ran: true, ...over }) as never;
  const joiner = (over: Record<string, unknown>) => ({ ...off, enabled: true, ran: true, ...over }) as never;
  const refusal = "Turbify refused the administrator's sign-in: its login service answered 401 to the email and password";

  // The measured morning: the leaver robot off, the joiner's sign-in refused.
  const measured = mailboxRobotsRunFailure(off as never, joiner({ error: refusal, ran: false, result: null }));
  assert.ok(measured, "a joiner pass that could not run is a FAILED run — it read success on 23 mornings");
  assert.match(measured, /^The new-hire mailbox robot could not run: Turbify refused the administrator's sign-in/);

  assert.equal(mailboxRobotsRunFailure(off as never, off as never), null, "both robots off: nothing failed");
  assert.equal(mailboxRobotsRunFailure(off as never, joiner({ result: joinerResult({ provisioned: 2 }) })), null, "a run that created mailboxes succeeded");
  assert.equal(
    mailboxRobotsRunFailure(leaver({ result: leaverResult(0) }), joiner({ result: joinerResult({ deferred: 4, partial: 1, refused: 2 }) })),
    null,
    "a gate's refusal, a deferral and a half-finished mailbox (Turbify's terms page is a person's step) are not job failures",
  );
  assert.equal(
    mailboxRobotsRunFailure(off as never, joiner({ result: joinerResult({ existing: 11 }) })),
    null,
    "eleven mailboxes already in Turbify (the 4 Dec 16:14 run) are not a failed run",
  );
  assert.equal(
    mailboxRobotsRunFailure({ ...off, error: "left over from a disabled pass" } as never, off as never),
    null,
    "a switched-off pass is never judged",
  );
  assert.match(
    mailboxRobotsRunFailure(off as never, joiner({ result: joinerResult({ blocked: "No usable company password is set." }) })) ?? "",
    /refused the whole run: No usable company password is set\./,
  );
  assert.match(mailboxRobotsRunFailure(off as never, joiner({ result: joinerResult({ failed: 2 }) })) ?? "", /failed on 2 mailbox\(es\)/);
  assert.match(mailboxRobotsRunFailure(leaver({ result: leaverResult(1) }), off as never) ?? "", /^The leaver mailbox robot failed on 1 mailbox/);
  const both = mailboxRobotsRunFailure(leaver({ error: "driver not calibrated", ran: false, result: null }), joiner({ error: refusal, ran: false, result: null }));
  assert.match(both ?? "", /^The leaver mailbox robot could not run: driver not calibrated \| The new-hire mailbox robot could not run: /, "both passes are named");
  const long = mailboxRobotsRunFailure(off as never, joiner({ error: `x${"y".repeat(5000)}`, ran: false, result: null })) ?? "";
  assert.ok(long.length < ROBOT_FAILURE_DETAIL_CHARS + 60, "a long refusal is cut so the alert stays readable");

  // The route pings its heartbeat FROM the verdict — never a bare success after the passes.
  const route = code("../app/api/cron/mailbox-robots/route.ts");
  const run = route.slice(route.indexOf("const joiner = await runJoinerSweepPass("));
  const verdictAt = run.indexOf("mailboxRobotsRunFailure(robot, joiner, watch)");
  const failAt = run.indexOf('pingDeadMansSwitch(JOB_SLUG, "fail", failure)');
  const successAt = run.indexOf('pingDeadMansSwitch(JOB_SLUG, "success")');
  assert.ok(verdictAt > -1, "the route reads the passes' reports");
  assert.ok(failAt > verdictAt, "a failed verdict pings fail with its detail");
  assert.ok(successAt > failAt, "success is pinged only after the failure branch");
  assert.match(run.slice(verdictAt, successAt), /if \(failure\) \{[\s\S]*return NextResponse\.json\(/, "the failure branch returns before the success ping");
}

export async function runMailboxRobotServiceTests() {
  await runFactoryGuardCases();
  await runRobotOnlyRouteCases();
  await runWebRouteCases();
  await runForwarderCases();
  runSweepCases();
  runRailwayBlockCases();
  runCronJobCases();
  runHeartbeatVerdictCases();
}
