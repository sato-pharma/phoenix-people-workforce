import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { resolveInProcessHostRefusal } from "../src/lib/platform/in-process-host.ts";
import { clearTelegramGovernanceCache } from "../src/lib/notifications/telegram-governance.ts";
import { LONG_FREEZE_GAP_MS, LONG_FREEZE_MS, createLongFreezeWatch, freezeCause, keepForNextMessage, longFreezeText, longFreezesDue, rememberFreezeReading, takeLongestFreezeReading, type LongFreeze } from "../src/lib/observability/long-freeze.ts";
import { sendLongFreezes } from "../src/lib/observability/long-freeze-alert.ts";
import { EVENT_LOOP_STALL_ALERT_MS, createFeltFreezeMeter, createLongFreezeTeller, stallAlertFor } from "../src/lib/observability/process-health.ts";
import { beginJob, drainJobWindow, trackJob } from "../src/lib/observability/running-jobs.ts";
import {
  isUnrecognisedProcessRole,
  processRoleRefusal,
  resolveProcessRole,
  runsBackgroundJobs,
} from "../src/lib/platform/process-role.ts";
import { _resetVisitorsLetIn, visitorsMayComeNow } from "../src/lib/platform/start-up-hold.ts";
import { stripComments } from "./support/comment-strip.ts";
import { outboundCalls, withPostgrestStandIn, type StandIn } from "./support/postgrest-stand-in.ts";

// ─────────────────────────────────────────────────────────────────────────────
// THE PAGE SERVER MUST NOT FREEZE FOR WORK NOBODY IS WAITING ON (2026-10-16).
//
// Phoenix ran as ONE Railway process that answered every page AND ran the background jobs. Node runs
// JavaScript on one thread, so a job's heavy stretch froze every page in flight. Measured that day from
// the per-minute process-health line:
//   - three 4.3-second freezes in three and a half hours, each straight after the biggest slice of the
//     hourly doctor-list scrape;
//   - and, while a page survey traced every page with a CPU profiler on, the worst stall of a typical
//     minute rose from 31-88 ms to 372 ms at the same traffic (that profiler is gone with its vendor).
//
// Four guards, each pinned here:
//   (2) a process told it is the `web` role starts none of the background schedulers;
//   (3) the jobs register themselves, so a stall line names the job that ran;
//   (4) a page server's minute past the alert line raises a named alert, once per culprit;
//   (5) a freeze of two seconds or more that people felt is told to the owner every time (31 Dec 2026).
// ─────────────────────────────────────────────────────────────────────────────

function code(path: string): string {
  return stripComments(readFileSync(new URL(`../${path}`, import.meta.url), "utf8").replace(/\r\n/g, "\n"));
}

const ENV_KEYS = ["PHOENIX_PROCESS_ROLE", "PHOENIX_LIVE_CRM_POLL", "NODE_ENV", "RAILWAY_ENVIRONMENT_NAME"] as const;

// ── (5) The long-freeze Telegram ─────────────────────────────────────────────
const AT = Date.parse("2026-12-31T10:06:26.000Z"); // 12:06 in Cairo
const MINUTE = 60_000;
const froze = (minute: number, ms: number, cause: LongFreeze["cause"] = "phoenix"): LongFreeze => ({ at: AT + minute * MINUTE, cause, ms });
const share = (heldMs: number, waitedMs: number | null) => ({ heldMs, missedMs: 0, readMs: 1_000, waitedMs });

function whenAndInWhatWords() {
  const watch = createLongFreezeWatch();
  assert.equal(longFreezesDue(watch, null, AT), null, "a quiet minute says nothing");
  assert.deepEqual(longFreezesDue(watch, froze(0, 2_300), AT), [froze(0, 2_300)], "the first is told at once");
  assert.equal(longFreezesDue(watch, froze(3, 4_200), AT + 3 * MINUTE), null, "the next waits for ten minutes to pass");
  assert.equal(longFreezesDue(watch, froze(5, 2_100), AT + 5 * MINUTE), null);
  assert.equal(longFreezesDue(watch, null, AT + LONG_FREEZE_GAP_MS - 1), null);
  const together = longFreezesDue(watch, null, AT + LONG_FREEZE_GAP_MS);
  assert.deepEqual(together, [froze(3, 4_200), froze(5, 2_100)], "and then goes with the others, even in a minute without a freeze");
  assert.equal(longFreezesDue(watch, null, AT + 60 * MINUTE), null, "and none is told twice");
  keepForNextMessage(watch, together ?? []);
  assert.deepEqual(longFreezesDue(watch, froze(61, 2_500), AT + 61 * MINUTE)?.map((one) => one.ms), [4_200, 2_100, 2_500], "what could not be sent goes with the next, in order");

  assert.equal(freezeCause(share(1_000, 1_000)), "machine", "half of it waiting for a processor: Railway's machine");
  assert.equal(freezeCause(share(1_000, 999)), "phoenix");
  assert.equal(freezeCause(share(1_000, null)), "unread", "no account is never called ours or theirs");
  assert.equal(freezeCause(null), "unread");

  assert.deepEqual(longFreezeText([froze(0, 2_349)]), { message: "· Every open page waited, at 12:06. Why: Phoenix's own work. The server log names the code.", title: "Phoenix froze for 2.3 seconds" }, "in Cairo time");
  assert.deepEqual(longFreezeText([froze(3, 2_100), froze(5, 4_200, "machine"), froze(7, 2_000)]), {
    message: "· Every open page waited, 3 times between 12:09 and 12:13. The longest was 4.2 seconds, at 12:11. Why: Railway's machine was full, and Phoenix was waiting for its turn.",
    title: "Phoenix froze 3 times",
  }, "several in one message, with the longest and its own cause");
  assert.match(longFreezeText([froze(0, 2_000, "unread")]).message, /Why: not known/);
}

function holdThisThread(ms: number): void {
  const until = performance.now() + ms;
  while (performance.now() < until) Math.sqrt(until);
}

async function onlyWhatPeopleFelt() {
  const rest = () => new Promise((resolve) => setTimeout(resolve, 60));
  _resetVisitorsLetIn();
  const meter = createFeltFreezeMeter();
  await rest();
  holdThisThread(300);
  await rest();
  assert.equal(meter.takeLongestMs(30), 0, "RED a new server's own loading, before anybody is sent to it, is nobody's freeze: 40 releases a day would be 40 false alarms");
  rememberFreezeReading(share(2_000, 0));
  visitorsMayComeNow();
  visitorsMayComeNow();
  assert.equal(takeLongestFreezeReading(), null, "nor is what was read before they came");
  await rest();
  holdThisThread(300);
  await rest();
  const felt = meter.takeLongestMs(31);
  assert.ok(felt >= 250, `from then on a hold is measured, got ${felt} ms`);
  // A busy machine can hold any one of these short rests by itself, but not all of them for as long.
  let next = felt;
  for (let attempt = 0; attempt < 10 && next >= felt; attempt += 1) {
    await rest();
    next = meter.takeLongestMs(32);
  }
  assert.ok(next < felt, "and each minute starts again");

  _resetVisitorsLetIn();
  const neverAsked = createFeltFreezeMeter();
  neverAsked.takeLongestMs(15 * 60);
  await rest();
  holdThisThread(300);
  await rest();
  assert.ok(neverAsked.takeLongestMs(16 * 60) >= 250, "a server nobody ever asked whether it is ready is watched after fifteen minutes all the same");
  _resetVisitorsLetIn();
}

async function theMinuteTellsHim() {
  const sent: LongFreeze[][] = [];
  let works = true;
  let now = AT;
  takeLongestFreezeReading();
  const tell = createLongFreezeTeller(async (freezes) => (sent.push(freezes), works), 30, () => now);
  rememberFreezeReading(share(5_000, 6_000), AT - 5 * MINUTE);
  await tell(LONG_FREEZE_MS - 1);
  assert.equal(sent.length, 0, "under two seconds nothing is sent");

  // The recorder hands its reading over just after the freeze, which can be after the minute's line.
  const told = tell(2_300);
  rememberFreezeReading(share(100, 0), AT - 2_000);
  rememberFreezeReading(share(1_300, 0), AT - 1_000);
  await told;
  assert.deepEqual(sent, [[{ at: AT - 1_000, cause: "phoenix", ms: 2_300 }]], "RED the reading that arrives late still names the time and the cause, and an old one never does");

  works = false;
  now += LONG_FREEZE_GAP_MS;
  await tell(3_000);
  works = true;
  now += LONG_FREEZE_GAP_MS;
  await tell(0);
  assert.deepEqual(sent.slice(1).map((freezes) => freezes.map((one) => [one.ms, one.cause])), [[[3_000, "unread"]], [[3_000, "unread"]]], "RED a message that could not go out is tried again, not lost");

  await createLongFreezeTeller(async () => Promise.reject(new Error("no way out")), 1)(5_000);
}

async function theRealMessage() {
  const host = "api.telegram.org";
  const world = (): StandIn => ({
    outbound: (seen) => (seen.target === host ? { body: { ok: true, result: { message_id: 7 } }, status: 200 } : null),
    tables: {
      app_auth_users: [{ hr_id: "B-10", is_active: true, login_id: "B-10", role: "Super Admin" }],
      employees: [{ employment_status: "active", hr_id: "B-10" }],
      notification_channel_settings: [{ channel: "telegram", enabled_globally: true }],
      notification_deliveries: [],
      notification_events: [],
      notification_outbox: [],
      notification_preferences: [{ email_enabled: true, hr_id: "B-10", in_app_enabled: true, module_preferences: {}, preferred_channel: "telegram", push_enabled: true, quiet_hours_end: null, quiet_hours_start: null, telegram_enabled: true, user_id: "B-10" }],
      telegram_connections: [{ created_at: "2026-11-01T08:00:00Z", hr_id: "B-10", id: "00000000-0000-4000-8000-000000000051", status: "connected", telegram_chat_id: "51", user_id: "B-10" }],
    },
  });
  const run = async (standIn: StandIn, appEnv: string) => {
    let answer = false;
    const seen = await withPostgrestStandIn(standIn, async () => void (answer = await sendLongFreezes([froze(0, 2_300, "machine")])), {
      env: { APP_ENV: appEnv, TELEGRAM_BOT_TOKEN: "stand-in-bot-token-never-sent" },
      resets: [clearTelegramGovernanceCache],
    });
    return { answer, messages: outboundCalls(seen).filter((call) => call.target === host).map((call) => String((call.body as { text?: string } | null)?.text ?? "")), others: outboundCalls(seen).filter((call) => call.target !== host).length };
  };

  const live = world();
  const { answer, messages, others } = await run(live, "production");
  assert.deepEqual([answer, messages.length, others], [true, 1, 0], "one Telegram, and nothing by any other road");
  assert.match(messages[0], /Phoenix froze for 2\.3 seconds/);
  assert.match(messages[0], /Module: System · Every open page waited, at 12:06\. Why: Railway(?:'|&#39;|&apos;)s machine was full/, "and it reads as sentences in the one block Telegram makes of it");
  assert.deepEqual(live.tables.notification_outbox, [], "RED and no email is queued");
  assert.deepEqual((live.tables.notification_deliveries ?? []).map((row) => row.channel), ["telegram"]);

  assert.deepEqual(await run(world(), "staging"), { answer: true, messages: [], others: 0 }, "RED staging builds as production too, and tells nobody");
  const unreadable: StandIn = { ...world(), failReads: { app_auth_users: { body: { code: "57014", message: "canceling statement due to statement timeout" }, status: 500 } } };
  assert.deepEqual(await run(unreadable, "production"), { answer: false, messages: [], others: 0 }, "RED when it cannot learn whom to tell, it says so, and the freeze goes with the next message");
}

function longFreezeWiring() {
  const health = code("src/lib/observability/process-health.ts");
  assert.match(health, /const felt = role === "worker" \? null : createFeltFreezeMeter\(\);/, "a freeze of the worker makes no page wait");
  assert.match(health, /const feltMs = felt\?\.takeLongestMs\(process\.uptime\(\)\) \?\? 0;\s*if \(felt\) void tellOfLongFreezes\(feltMs\);/, "asked every minute, a quiet one too, or what waits is never sent");
  assert.match(health, /if \(feltMs < LONG_FREEZE_MS\) void alertFirstStall\(alert\);/, "never two messages about one freeze");
  assert.match(health, /await import\("@\/lib\/observability\/long-freeze-alert"\)/, "the notification stack is loaded only when there is something to send");
  assert.match(code("src/lib/observability/freeze-recorder.ts"), /function logFreezeReading\(reading: FreezeReading\): void \{\s*rememberFreezeReading\(reading\);/, "the recorder hands its reading over");
  assert.match(code("app/api/readyz/route.ts"), /if \(ready\) visitorsMayComeNow\(\);/, "the first ready opens the count");
}

export async function runServerFreezeGuardsTests() {
  whenAndInWhatWords();
  await onlyWhatPeopleFelt();
  // The teller never keeps a server alive, so the test stays awake for it.
  const awake = setInterval(() => {}, 1_000);
  await theMinuteTellsHim().finally(() => clearInterval(awake));
  await theRealMessage();
  longFreezeWiring();

  // ── (2) The role: unset means today's behaviour, `web` refuses the schedulers ──
  assert.equal(resolveProcessRole(undefined), "all", "unset is exactly the behaviour before the split");
  assert.equal(resolveProcessRole(""), "all");
  assert.equal(resolveProcessRole(" Web "), "web", "case and spaces are forgiven");
  assert.equal(resolveProcessRole("worker"), "worker");
  assert.equal(resolveProcessRole("wrker"), "all", "a typo must never be the reason the background jobs stop");
  assert.equal(isUnrecognisedProcessRole("wrker"), true, "and it is said at boot");
  assert.equal(isUnrecognisedProcessRole(undefined), false);
  assert.equal(isUnrecognisedProcessRole("all"), false);
  assert.equal(runsBackgroundJobs("web"), false);
  assert.equal(runsBackgroundJobs("worker"), true);
  assert.equal(runsBackgroundJobs("all"), true);
  assert.match(processRoleRefusal("web") ?? "", /worker service runs the background jobs/);
  assert.equal(processRoleRefusal("worker"), null);
  assert.equal(processRoleRefusal(undefined), null);

  // Behaviour through the shared host guard every scheduler uses (the Early Birds close and CRM
  // housekeeping): with every other guard passing, only the role decides.
  const env = process.env as Record<string, string | undefined>;
  const saved = new Map<string, string | undefined>(ENV_KEYS.map((key) => [key, env[key]]));
  try {
    env.PHOENIX_LIVE_CRM_POLL = "true";
    env.NODE_ENV = "production";
    env.RAILWAY_ENVIRONMENT_NAME = "production";
    delete env.PHOENIX_PROCESS_ROLE;
    assert.equal(resolveInProcessHostRefusal(), null, "precondition: a production host with no role runs the jobs, as before");
    env.PHOENIX_PROCESS_ROLE = "worker";
    assert.equal(resolveInProcessHostRefusal(), null, "the worker runs them");
    env.PHOENIX_PROCESS_ROLE = "web";
    assert.match(
      resolveInProcessHostRefusal() ?? "",
      /PHOENIX_PROCESS_ROLE is 'web'/,
      "RED the page server must refuse every background scheduler — a job there freezes every page while it runs",
    );
  } finally {
    for (const [key, value] of saved) {
      if (value === undefined) delete env[key];
      else env[key] = value;
    }
  }
  for (const path of ["src/lib/crm/housekeeping-scheduler.ts", "src/lib/early-birds/close-scheduler.ts"]) {
    assert.match(code(path), /const hostRefusal = resolveInProcessHostRefusal\(\);/, `${path} must keep the shared host guard, which now carries the role`);
  }

  // ── (3) The job register ──────────────────────────────────────────────────
  // The register is one per process, and the suite shares the process: the step-runner test's two
  // never-settling steps stay registered for good, so a shard that runs it first carries their names
  // into every window. Read only this test's own names.
  const drainOwn = () => drainJobWindow().filter((name) => /^job-[abc]$/.test(name));
  drainOwn();
  const endA = beginJob("job-a");
  await trackJob("job-b", async () => undefined);
  assert.deepEqual(drainOwn(), ["job-a", "job-b"], "a job that FINISHED inside the minute is still named — the culprit has usually ended by the report");
  assert.deepEqual(drainOwn(), ["job-a"], "a job still running is carried into the next window");
  endA();
  endA();
  assert.deepEqual(drainOwn(), ["job-a"], "it ended during this window, so this window still names it");
  assert.deepEqual(drainOwn(), [], "and the window after that is empty");
  await assert.rejects(trackJob("job-c", async () => { throw new Error("boom"); }), /boom/, "a failing job's error is passed through untouched");
  assert.deepEqual(drainOwn(), ["job-c"]);
  assert.deepEqual(drainOwn(), [], "a failed job is unregistered too");

  assert.match(code("src/lib/notifications/step-runner.ts"), /trackJob\(`cron:process:\$\{name\}`, thunk\)/, "RED every step of the 5-minute notification job must register itself");
  assert.match(code("src/lib/early-birds/close-scheduler.ts"), /trackJob\("early-birds:close", runDueEarlyBirdsClose\)/);
  assert.match(code("src/lib/crm/housekeeping-scheduler.ts"), /trackJob\("crm:housekeeping", /);

  // ── (4) The stall alert ───────────────────────────────────────────────────
  assert.equal(EVENT_LOOP_STALL_ALERT_MS, 1_000, "one second: below it a stall is felt, above it a page visibly hangs");
  assert.equal(stallAlertFor({ jobs: ["crm:contact-lists"], maxMs: EVENT_LOOP_STALL_ALERT_MS - 1, role: "web" }), null, "under the line nothing is raised");
  assert.equal(stallAlertFor({ jobs: [], maxMs: Number.NaN, role: "all" }), null, "an unusable reading raises nothing");
  assert.equal(
    stallAlertFor({ jobs: ["crm:contact-lists"], maxMs: 4_349.5, role: "worker" }),
    null,
    "RED the worker's stalls make no page wait — alerting on them would page him for the design working",
  );
  const alert = stallAlertFor({ jobs: ["crm:contact-lists", "crm:live-poll"], maxMs: 4_349.5, role: "all" });
  assert.ok(alert, "RED a page server frozen past the line must raise an alert");
  assert.equal(alert.message, "Server froze for 4.3 s (all process) while crm:contact-lists + crm:live-poll ran");
  assert.deepEqual(alert.fingerprint, ["event-loop-stall", "all", "crm:contact-lists + crm:live-poll"], "one issue per culprit, so a new culprit is a new Telegram");
  assert.equal(
    stallAlertFor({ jobs: [], maxMs: 1_500, role: "web" })?.message,
    "Server froze for 1.5 s (web process) while no background job ran",
    "a freeze with no job to blame says so — that is a page's own work, and worth knowing",
  );

  const health = code("src/lib/observability/process-health.ts");
  assert.match(health, /const jobs = drainJobWindow\(\);/, "the line names the jobs of its minute");
  assert.match(health, /\n\s+role,\n/, "the line names the role, so the web and worker logs read apart");
  assert.match(health, /labels: \{ event: "event_loop_stall" \}/, "a stall is its own searchable event");
  // The 2026-10-17 freezes recurred every exactly 65:00 with no job running; the gap since the last stall and the process age
  // are what say whether a timer of this process owns that period.
  assert.match(
    health,
    /event: "event_loop_stall" \},\s*context: \{[^}]*sinceLastStallS,[^}]*uptimeS: Math\.round\(process\.uptime\(\)\)/,
    "the stall warning carries the seconds since the previous stall and the process uptime",
  );
  assert.match(
    health,
    /const sinceLastStallS = lastStallAtMs == null \? null : Math\.round\(\(nowMs - lastStallAtMs\) \/ 1000\);/,
    "the gap is measured from the previous stall, null for the first",
  );
  assert.match(
    health,
    /const \{ alertNewError \} = await import\("@\/lib\/error-monitor\/new-error-alert"\);\s*await alertNewError\(\{ message: alert\.message, moduleLabel: "Server health", signature: alert\.fingerprint\.join\("\|"\), source: "server" \}\);/,
    "RED the freeze reaches the new-error Telegram, grouped by its culprit — never by its seconds, which change every time",
  );
  assert.match(health, /void alertFirstStall\(alert\);/, "the alert is fire-and-forget: the minute's line never waits on it");
}
