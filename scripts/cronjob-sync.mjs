#!/usr/bin/env node
/**
 * Create or correct ONE cron-job.org job, from the declaration in this file.
 *
 * WHY THIS EXISTS
 * Merging a cron route ships the code and arms nothing. cron-job.org is a third-party scheduler
 * with no representation in this repository at all, so a route can be live, correct, CI-green and
 * called by nobody — and there is no signal anywhere that says so. It has now happened twice.
 * `/api/cron/territory-restamp` merged on 2026-08-29 and had never run when this was written.
 * A Healthchecks check does not catch it either: a check that has never been pinged does not go
 * red, it sits "new" forever.
 *
 *   node scripts/cronjob-sync.mjs                       # dry run - list what differs, change nothing
 *   node scripts/cronjob-sync.mjs --job <key>           # narrow to one declaration
 *   node scripts/cronjob-sync.mjs --job <key> --apply   # create or patch that one job
 *   node scripts/cronjob-sync.mjs --job <key> --apply --hold   # ...create it switched OFF
 *
 * WHY IT IS DELIBERATELY NOT A BULK SYNC, and must not be turned into one.
 * The cron-job.org REST API allows **100 requests per DAY** across the whole account. Past the cap
 * every endpoint returns 429 with no `Retry-After`, so the scheduler that runs the entire company's
 * automation becomes unmanageable for the rest of the day. A single sweep over the ~21 live jobs
 * has been measured at roughly 34 requests, a third of the daily budget in one command, and a bulk
 * edit CANNOT be rolled back — the API returns no prior state to restore from. So this script does
 * one job at a time, on purpose, and prints its request count as it goes. Resist the urge to add
 * `--all`.
 *
 * NEEDS two values, both read from the environment or from .env.local and neither ever printed:
 *   `CRONJOB_API_KEY` — authenticates this script to cron-job.org, sent as `Authorization: Bearer …`.
 *   `CRON_SECRET`     — the bearer the CREATED JOB will carry to Phoenix on every fire.
 *
 * `CRON_SECRET` lives in TWO stores (Railway and GitHub Actions), so a half-rotation leaves a local
 * copy that production no longer accepts — and a job built from it 401s silently every night while
 * cron-job.org shows a tidy red that nobody is watching. Before writing anything, this script
 * therefore compares the LENGTH of the header it is about to set against the length of the same
 * header on a job known to be firing successfully right now. Lengths only: enough to catch a stale
 * or truncated copy, and it reveals nothing. Mismatch aborts before any job is created.
 *
 * TIMEZONE. Every schedule here is Africa/Cairo, matching the rest of the account and the
 * `docs/observability.md` table. A job left on UTC drifts two to three hours from the schedule its
 * Healthchecks check expects, and shifts again at every Egyptian DST change.
 *
 * THE 30-SECOND CUT. cron-job.org kills every request at 30s. That is a PLATFORM cap and
 * `requestTimeout` cannot raise it — the field is accepted and read back at whatever you set, and
 * the request is still cut at 30. The server nevertheless finishes the work, so a long route logs a
 * false `Failed (timeout)` while succeeding. Do not read a red execution here as proof the work did
 * not happen; read the route's own terminal artefact (its audit row, its log line).
 */

import { readFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { refuseUnknownFlags } from "./lib/refuse-arguments.mjs";

// A flag this script does not know is refused, never ignored (scripts/lib/refuse-arguments.mjs).
refuseUnknownFlags({
  name: "cronjob-sync",
  entry: import.meta.url,
  known: ["--apply", "--hold", "--job"],
});

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const API = "https://api.cron-job.org";
const TZ = "Africa/Cairo";
const PROD = "https://phoenix-hr.satopharma.com";
/**
 * The worker service: same code as PROD, running the background jobs so the page server never freezes
 * under them (owner, 2026-10-16, "Separate worker service"). A job whose route does heavy work is called
 * HERE, and its declaration says so with `base: WORKER`. Jobs are matched on the full URL, so a moved
 * job declared without it reads as MISSING and `--apply` would create a duplicate on the website.
 */
const WORKER = "https://phoenix-workforce-worker-production.up.railway.app";
/**
 * The robot service (audit REC-075): same code again, with PHOENIX_PROCESS_ROLE=robot, running ONLY the
 * Turbify mailbox robots so a Chromium never opens beside the page server. 🔴 This address is the one
 * Railway generates for a service named `phoenix-workforce-robot` in the `production` environment, the
 * way it generated WORKER's. Read back from Railway on 14 Nov 2026, the day the service was created:
 * the generated domain is this one, so nothing here needed correcting before its job was armed.
 */
const ROBOT = "https://phoenix-workforce-robot-production.up.railway.app";

const APPLY = process.argv.includes("--apply");
/**
 * Create the job switched OFF.
 *
 * For the case where a job must EXIST before it may FIRE: its id has to be written into
 * `docs/observability.md` in the same pull request that makes the route safe to run on a cadence,
 * and that id cannot be known until the job is created. Creating it live would mean the first fire
 * lands before the fix that made it worth scheduling. So `--hold` creates it disabled, and the
 * plain `--apply` afterwards is the arming step: a held job reads as DRIFT "disabled", which the
 * existing patch path corrects. There is no `--unhold` for that reason — arming is the default.
 */
const HOLD = process.argv.includes("--hold");
const JOB_FILTER = (() => {
  const i = process.argv.indexOf("--job");
  return i === -1 ? null : process.argv[i + 1] ?? null;
})();

/**
 * The jobs this script knows how to manage.
 *
 * Only add a row here for a job you are about to create or correct. This is not an inventory of
 * the account — the account holds ~21 jobs and enumerating them here would invite exactly the bulk
 * sweep the header rules out.
 *
 * 🔴 `adopted` ROWS ARE READ, NEVER WRITTEN (23 Oct 2026 audit, S-INT-19). Five live jobs were made by
 * hand and had no row here at all — among them the four that call the WORKER, so nothing in the
 * repository said which address runs the heavy routes. They are declared below with `adopted`: the
 * script reports each one (OK, DRIFT, MISSING) and NEVER creates or patches it, even with `--apply`,
 * and `cron-autoarm.yml` arming a newly added row therefore writes nothing for them. `enabled: false`
 * on an adopted row means "switched off on purpose", so a disabled job is not drift.
 * To take over an adopted job, remove `adopted` in its own PR. Four remain: the fifth, the CRM
 * contact lists job `8344730`, left with the iReports360 vendor on 6 November 2026 (switched off in
 * the account that day; its route is deleted).
 *
 * `hours` / `minutes` are Africa/Cairo. `-1` means "every", which is cron-job.org's wildcard.
 */
/** A job known to be firing successfully right now, used ONLY to compare header lengths. 8200914
 *  is the notification outbox drain: every 5 minutes, HTTP 200. If its bearer is the length ours
 *  is, ours is the credential production currently accepts. */
const REFERENCE_JOB_ID = 8200914;

const JOBS = {
  "marketing-list-check": {
    title: "Phoenix — marketing doctor-list check",
    path: "/api/cron/marketing-list-check",
    // Hourly at :37. A full pass over fewer than 120 customers; the platform cuts at 30s and the work
    // carries on, so the heartbeat is the truth. Arm it only AFTER scripts/marketing-list-check.ts --apply,
    // or the owner's seeded answers are skipped.
    schedule: { hours: [-1], minutes: [37], mdays: [-1], months: [-1], wdays: [-1] },
    requestTimeout: 300,
  },
  "territory-restamp": {
    title: "Phoenix — nightly territory re-stamp",
    path: "/api/cron/territory-restamp",
    // 03:20 Cairo. Deliberately in the quiet hour and offset from its neighbours: 02:17 and 02:27
    // are the Direct Orders jobs, 03:23 and 03:43 the Friday token rotations. Nothing else runs at
    // :20, so a red execution here is unambiguous about which job produced it.
    schedule: { hours: [3], minutes: [20], mdays: [-1], months: [-1], wdays: [-1] },
    // Every open period's geography is re-derived; published closings are skipped by the domain
    // service itself. Steady state is one indexed scan — the read-only reconciliation over a full
    // 12-month window measured 1.19s — so the 30s platform cut is not expected to bite. 300 matches
    // what the rest of the account sets; the platform still cuts at 30 regardless (see header).
    requestTimeout: 300,
  },
  "satoslim-orders-sync": {
    title: "Phoenix — Satoslim online orders sync",
    path: "/api/cron/satoslim-orders-sync",
    // Every two minutes, around the clock, matching JOB_SCHEDULES (owner, 6 Dec 2026) — even minutes only,
    // so it never shares 09:57 with the approval nudge. Easy Orders has no
    // "list orders" call and allows 40 requests a minute, so each run reads at most 30 order numbers.
    // A run answers in under 30 s (30 reads at ~0.3 s), inside the platform cut.
    schedule: { hours: [-1], minutes: [0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24, 26, 28, 30, 32, 34, 36, 38, 40, 42, 44, 46, 48, 50, 52, 54, 56, 58], mdays: [-1], months: [-1], wdays: [-1] },
    requestTimeout: 300,
  },
  "satoslim-daily-report": {
    title: "Phoenix — Satoslim daily email",
    path: "/api/cron/satoslim-daily-report",
    // 08:30 Cairo, yesterday's orders and returns (owner, 6 Dec 2026; moved from 09:00 on 10 Dec 2026), matching
    // JOB_SCHEDULES. A changed schedule is NOT re-armed by cron-autoarm: patch it with --job satoslim-daily-report --apply.
    schedule: { hours: [8], minutes: [30], mdays: [-1], months: [-1], wdays: [-1] },
    requestTimeout: 300,
  },
  "satoslim-returns-reminder": {
    title: "Phoenix — Satoslim returns reminder",
    path: "/api/cron/satoslim-returns-reminder",
    // 11:00 Cairo every day, Fridays included (owner, 22 Dec 2026), matching JOB_SCHEDULES. One short email.
    schedule: { hours: [11], minutes: [0], mdays: [-1], months: [-1], wdays: [-1] },
    requestTimeout: 300,
  },
  "training-reminders": {
    title: "Phoenix — training reminders",
    path: "/api/cron/training-reminders",
    // 10:00, 14:00 and 18:00 Cairo every day, Fridays included (owner, 27 Dec 2026), matching JOB_SCHEDULES. Only the
    // 10:00 run speaks on an ordinary day; the other two are for the last three days of a new joiner's month.
    schedule: { hours: [10, 14, 18], minutes: [6], mdays: [-1], months: [-1], wdays: [-1] },
    requestTimeout: 300,
  },
  "satoslim-meta-health": {
    title: "Phoenix — Satoslim Meta account health",
    path: "/api/cron/satoslim-meta-health",
    // Every hour at :57 EXCEPT 09:57, which the Phoenix CRM approval nudge holds alone (owner, 7 Dec 2026),
    // matching JOB_SCHEDULES. Read-only: eight GETs on Meta's Graph API (three ad accounts, their rejected ads,
    // the page and its Instagram account), answered in a few seconds. With no META_MARKETING_ACCESS_TOKEN the
    // run answers { ran: false } and reads nothing.
    schedule: { hours: [0, 1, 2, 3, 4, 5, 6, 7, 8, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23], minutes: [57], mdays: [-1], months: [-1], wdays: [-1] },
    requestTimeout: 300,
  },
  "satoslim-ad-spend": {
    title: "Phoenix — Satoslim Meta ad spend",
    path: "/api/cron/satoslim-ad-spend",
    // Every hour at :25 (owner, 22 Dec 2026), matching JOB_SCHEDULES. Read-only: what each Meta campaign spent over the
    // last ten Cairo days, about a dozen GETs answered in some four seconds. With no META_MARKETING_ACCESS_TOKEN the
    // run answers { ran: false } and reads nothing. The same run reads TikTok's campaigns once their key is set.
    schedule: { hours: [-1], minutes: [25], mdays: [-1], months: [-1], wdays: [-1] },
    requestTimeout: 300,
  },
  "satoslim-reorder-reminder": {
    title: "Phoenix — Satoslim reorder reminder",
    path: "/api/cron/satoslim-reorder-reminder",
    // Every hour at :52 from 10:52 to 20:52 Cairo (owner, 31 Dec 2026), matching JOB_SCHEDULES: nobody is messaged
    // before 10:00 or after 21:00. Off by default: with the switch off a run reads one row and sends nothing.
    schedule: { hours: [10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20], minutes: [52], mdays: [-1], months: [-1], wdays: [-1] },
    requestTimeout: 300,
  },
  "satoslim-comment-replies": {
    title: "Phoenix — Satoslim comment replies",
    path: "/api/cron/satoslim-comment-replies",
    // Every five minutes on minutes ending 3 and 8 (owner, 22 Dec 2026), matching JOB_SCHEDULES. Off by default:
    // with the switch off the run reads nothing on Meta and sends nothing.
    schedule: { hours: [-1], minutes: [3, 8, 13, 18, 23, 28, 33, 38, 43, 48, 53, 58], mdays: [-1], months: [-1], wdays: [-1] },
    requestTimeout: 300,
  },
  "brick-move-drain": {
    title: "Phoenix — brick move rollup drain",
    path: "/api/cron/brick-move-drain",
    // Every twenty minutes on :19/:39/:59, around the clock, matching docs/observability.md and
    // JOB_SCHEDULES. Those three minutes are unused across the account, so a red execution here is
    // unambiguous about which job produced it.
    //
    // Frequent BECAUSE a brick move lands on the mapping at once and on the TOTALS only when its
    // queued sales files are rebuilt. Until this clock existed the only thing that rebuilt them was a
    // poller on the Database Mapping screen, so closing the tab left the move half-applied with no
    // signal anywhere — measured 2026-10-12, 71 files stranded for a day.
    schedule: { hours: [-1], minutes: [19, 39, 59], mdays: [-1], months: [-1], wdays: [-1] },
    // A fire with nothing waiting is one indexed count and answers in milliseconds. A fire that finds
    // a real backlog runs its four-minute budget and WILL pass the 30s platform cut, which logs
    // `Failed (timeout)` here while the drain carries on server-side and the heartbeat reads success
    // (see the header). Read liveness from the heartbeat, never from this execution list. 300 matches
    // the rest of the account; the platform still cuts at 30 regardless.
    requestTimeout: 300,
  },
  "mapping-guard-notify": {
    title: "Phoenix — mapping guard notify",
    path: "/api/cron/mapping-guard-notify",
    // Every 15 minutes, around the clock, matching docs/observability.md and JOB_SCHEDULES.
    //
    // On the :05 offsets rather than the :00 quarters the heartbeat sweep already occupies, so a red
    // execution is unambiguous about which job produced it — the same reasoning the morning block
    // uses, applied to a job that fires 96 times a day.
    //
    // Frequent BECAUSE a held change means the map is refusing that write until somebody decides.
    // The gap between the hold and the message is a window in which an import quietly under-applies,
    // so a daily cadence would mean learning tomorrow that today's import was incomplete.
    schedule: { hours: [-1], minutes: [5, 20, 35, 50], mdays: [-1], months: [-1], wdays: [-1] },
    // One indexed read of pending, un-notified holds — empty on almost every fire — then at most one
    // notification write per batch, to a single recipient. Nowhere near the 30s platform cut. 300
    // matches the rest of the account; the platform still cuts at 30 regardless (see header).
    requestTimeout: 300,
  },
  "interview-reminders": {
    title: "Phoenix — interview reminders",
    // Back on the website since 2026-10-16 (owner): it ran on the worker for an evening while its run
    // reached cron-job.org's 30-second cut, and the run now answers in about three seconds.
    path: "/api/cron/interview-reminders",
    // Every ten minutes on :03, around the clock — matching docs/observability.md and JOB_SCHEDULES.
    // Ten because the one-hour-before reminder lands in the ten-minute window before the hour
    // (50 to 60 minutes ahead); the evening list needs only the first tick after 5:00 PM Cairo. Off the
    // :00/:15/:30/:45 quarters the heartbeat sweep holds and the :05/:20/:35/:50 ones of the mapping
    // guard, so a red execution names one job. Silent on almost every fire: an idempotency key means a
    // repeat tells nobody twice.
    schedule: { hours: [-1], minutes: [3, 13, 23, 33, 43, 53], mdays: [-1], months: [-1], wdays: [-1] },
    // One read of the interviews, one bulk read of what was already delivered, then only the
    // reminders with something left to send. Measured 2.4 to 4.5 s, against 28 to 30 s before the
    // already-delivered ones were skipped. 300 matches the rest of the account.
    requestTimeout: 300,
  },
  "recruitment-requisition-autopilot": {
    title: "Phoenix — requisition autopilot",
    path: "/api/cron/recruitment-requisition-autopilot",
    // Hourly on :27 (owner, 2026-10-16): every empty seat gets an open requisition and every
    // requisition whose seat is filled is closed as Filled, with nobody pressing anything. On :27,
    // a minute no other job holds, so a red execution names one job. Matches JOB_SCHEDULES exactly.
    schedule: { hours: [-1], minutes: [27], mdays: [-1], months: [-1], wdays: [-1] },
    // The directory, two indexed reads, then at most MAX_OPENINGS_PER_RUN openings plus the fills —
    // none on most fires.
    requestTimeout: 300,
  },
  "hire-handoff-reconcile": {
    title: "Phoenix — hire hand-off reconciler",
    path: "/api/cron/hire-handoff-reconcile",
    // Hourly on :09 (enterprise audit 2026-11-13, REC-027): re-runs the follow-up steps a new hire's
    // door left failed (offer link, candidate hired, login, CV, mailbox task, offer stamp, audit row)
    // and gives up visibly after five attempts. On :09, a minute no other hourly job holds, so a red
    // execution names one job. Matches JOB_SCHEDULES exactly.
    schedule: { hours: [-1], minutes: [9], mdays: [-1], months: [-1], wdays: [-1] },
    // One indexed read of the unfinished ledger rows, then at most 25 retries inside a 40-second
    // budget — none on almost every fire.
    requestTimeout: 300,
  },
  "recruitment-manager-cv-reminders": {
    title: "Phoenix — manager CV folder reminders",
    path: "/api/cron/recruitment-manager-cv-reminders",
    // Hourly on :41 (owner, 2026-10-16: the folder keeps notifying until its CV is opened). The route
    // itself stays quiet outside 08:00-21:59 Cairo, so the schedule is a plain hourly one and the
    // heartbeat stays a straight hourly one. On :41, a minute no other job holds. Matches
    // JOB_SCHEDULES exactly.
    schedule: { hours: [-1], minutes: [41], mdays: [-1], months: [-1], wdays: [-1] },
    // The org tree, the live sends and the managers' views are indexed reads; at most one message per
    // manager follows. None on most fires.
    requestTimeout: 300,
  },
  "recruitment-archive-rejections": {
    title: "Phoenix — archive old rejections",
    path: "/api/cron/recruitment-archive-rejections",
    // 03:29 Cairo daily (owner, 2026-10-20): every rejection older than 30 days leaves the workspace's
    // tabs for the archive — never deleted, still searchable. Matches JOB_SCHEDULES exactly.
    schedule: { hours: [3], minutes: [29], mdays: [-1], months: [-1], wdays: [-1] },
    // One indexed read and one batched update; sends nothing.
    requestTimeout: 300,
  },
  "recruitment-whatsapp-reask": {
    title: "Phoenix — WhatsApp re-ask (in-window)",
    path: "/api/cron/recruitment-whatsapp-reask",
    // Every 30 minutes on :01 and :31 (owner, 2026-10-20). Sends nothing until the re-ask switch on
    // the Screening Questions screen is on — it starts OFF. Then re-asks each quiet applicant ONCE,
    // inside WhatsApp's 24-hour window, at most 20 a run. Matches JOB_SCHEDULES exactly.
    schedule: { hours: [-1], minutes: [1, 31], mdays: [-1], months: [-1], wdays: [-1] },
    // One indexed read of the open sessions, then at most 20 sends — none while the switch is off.
    requestTimeout: 300,
  },
  "approval-whatsapp-reminders": {
    title: "Phoenix — WhatsApp approval reminders",
    path: "/api/cron/approval-whatsapp-reminders",
    // Five ticks at 10:xx Cairo, every day (owner, 3 Nov 2026). Sends nothing on a Friday or Saturday, and nothing at all
    // until the switch, the third number and Meta's approval are in place. --hold does not hold: cron-autoarm.yml arms a
    // new row on merge, so the off position lives in the code. Odd minutes no other job holds. Matches JOB_SCHEDULES exactly.
    schedule: { hours: [10], minutes: [9, 11, 17, 29, 47], mdays: [-1], months: [-1], wdays: [-1] },
    // Six reads, then at most eight sends a tick and none while it is off.
    requestTimeout: 300,
  },
  "marketing-pharmacy-code-sync": {
    title: "Phoenix — pharmacy-code sync",
    path: "/api/cron/marketing-pharmacy-code-sync",
    // 02:47 Cairo nightly (owner, 2026-11-03). Additive and idempotent; a new vendor starts hidden; it
    // refuses to run if it would retire too many codes. Matches JOB_SCHEDULES exactly.
    schedule: { hours: [2], minutes: [47], mdays: [-1], months: [-1], wdays: [-1] },
    // One function call over about 100,000 candidate rows, plus two read-only counts.
    requestTimeout: 300,
  },
  "pharmacy-register": {
    base: WORKER,
    title: "Phoenix — pharmacy register",
    path: "/api/cron/pharmacy-register",
    // 03:17 Cairo nightly (owner, 24 Dec 2026), on the worker: it compares about 95,000 distributor customers for some 15
    // seconds. After the 02:47 pharmacy-code sync. Matches JOB_SCHEDULES exactly.
    schedule: { hours: [3], minutes: [17], mdays: [-1], months: [-1], wdays: [-1] },
    requestTimeout: 300,
  },
  "code-backup-verify": {
    title: "Phoenix — code backup on Drive check",
    path: "/api/cron/code-backup-verify",
    // 10:57 Cairo daily (owner, 2026-11-03). Three short Drive reads, then the heartbeat. Matches JOB_SCHEDULES exactly.
    schedule: { hours: [10], minutes: [57], mdays: [-1], months: [-1], wdays: [-1] },
    requestTimeout: 90,
  },
  "whatsapp-handset-reminder": {
    title: "Phoenix — HR handset 14-day reminder",
    path: "/api/cron/whatsapp-handset-reminder",
    // 10:37 Cairo daily, Friday included (owner, 2026-11-03). Tells the Super Admin only, from seven
    // days with no send from the phone. Matches JOB_SCHEDULES exactly.
    schedule: { hours: [10], minutes: [37], mdays: [-1], months: [-1], wdays: [-1] },
    // One indexed read and a few Meta reads, then at most one message.
    requestTimeout: 300,
  },
  "github-workflow-watch": {
    title: "Phoenix — watch the checks on GitHub",
    path: "/api/cron/github-workflow-watch",
    // Hourly on :21 (owner, 2026-11-03). Matches JOB_SCHEDULES exactly.
    schedule: { hours: [-1], minutes: [21], mdays: [-1], months: [-1], wdays: [-1] },
    // Eight GitHub reads, each cut at 15 seconds, and at most one message.
    requestTimeout: 300,
  },
  "run-deploy-drift-check": {
    title: "Phoenix — start the deploy drift check on GitHub",
    path: "/api/cron/run-deploy-drift-check",
    // Every 30 minutes at :09 and :39 (10 Dec 2026). GitHub's own schedule for the workflow fired 53
    // times in 20 days, so this is its one clock. Matches JOB_SCHEDULES exactly.
    schedule: { hours: [-1], minutes: [9, 39], mdays: [-1], months: [-1], wdays: [-1] },
    // One GitHub call, answered 204 at once.
    requestTimeout: 30,
  },
  "evidence-offsite-copy": {
    base: WORKER,
    title: "Phoenix — copy the evidence photos off-site to Cloudflare R2",
    path: "/api/cron/evidence-offsite-copy",
    // Hourly on :23 (owner, 14 Dec 2026), on the worker: it downloads and uploads files for up to four
    // minutes, which the page server must never carry. Matches JOB_SCHEDULES exactly.
    schedule: { hours: [-1], minutes: [23], mdays: [-1], months: [-1], wdays: [-1] },
    requestTimeout: 300,
  },
  "tablet-fleet-watch": {
    title: "Phoenix — watch the rep tablets",
    path: "/api/cron/tablet-fleet-watch",
    // Hourly on :11 (owner, 2026-11-03). Matches JOB_SCHEDULES exactly.
    schedule: { hours: [-1], minutes: [11], mdays: [-1], months: [-1], wdays: [-1] },
    // One read of the device list and at most one message.
    requestTimeout: 300,
  },
  "phoenix-support-digest": {
    title: "Phoenix — Phoenix Support digest",
    path: "/api/cron/phoenix-support-digest",
    // Hourly on :51 (owner, 6 Dec 2026). Each fire asks Cairo's clock which hour it is: at the hours the
    // Super Admin set on the Phoenix Support screen it repeats the chats still waiting for an answer, at
    // the hour the night ends it lists what arrived overnight, and at every other hour it does nothing.
    // Hourly so that changing those hours on the screen never needs a change here. On :51, a minute no
    // other job in this account holds. Matches JOB_SCHEDULES exactly.
    schedule: { hours: [-1], minutes: [51], mdays: [-1], months: [-1], wdays: [-1] },
    // One read of the waiting tickets and at most a handful of messages.
    requestTimeout: 300,
  },
  "phoenix-support-watch": {
    title: "Phoenix — Phoenix Support watch",
    path: "/api/cron/phoenix-support-watch",
    // Four times an hour (owner, 6 Dec 2026 — Phoenix Support Phase 3). Every fire looks for a screen
    // that is failing for several different people and PROPOSES an outage notice to the Super Admin;
    // nothing reaches an employee without his tap. The first fire of each Cairo hour (:07) also sends the
    // reminder of a returned request and a new joiner's next guide page, and on its day the weekly
    // report. On :07, :17, :29 and :47 — minutes no around-the-clock job in this account holds. Not :57:
    // the approval nudge's 09:57 is its alone (tests/phoenix-crm-approval-nudge.test.ts), so a red
    // execution names one job. The longest gap is 20 minutes, inside the 30-minute window the outage
    // rule reads. Matches JOB_SCHEDULES exactly.
    schedule: { hours: [-1], minutes: [7, 17, 29, 47], mdays: [-1], months: [-1], wdays: [-1] },
    // One read of the last half hour's errors on most fires; the hourly part is held to 200 seconds.
    requestTimeout: 300,
  },
  "phoenix-crm-daily-digest": {
    title: "Phoenix — CRM daily digest",
    path: "/api/cron/phoenix-crm-daily-digest",
    // 06:55 Cairo, every day, before the field day starts. On :55 so it shares a minute with nothing
    // else in this account and a red execution names one job. It runs on Fridays too and simply finds
    // the Thursday before — a daily fire keeps the heartbeat a straight daily one.
    schedule: { hours: [6], minutes: [55], mdays: [-1], months: [-1], wdays: [-1] },
    // Four reads over the whole company's territories, then at most a dozen notifications. Most
    // mornings it sends nothing at all, which is the feature rather than a fault.
    requestTimeout: 300,
  },
  "phoenix-crm-integrity-sweep": {
    title: "Phoenix — CRM integrity sweep",
    path: "/api/cron/phoenix-crm-integrity-sweep",
    // 03:35 Cairo, every night. On :35 so it shares a minute with nothing else in this account and a
    // red execution names one job. It is the only Phoenix CRM job that downloads anything, so it runs
    // while the field is asleep and three hours before the digest.
    schedule: { hours: [3], minutes: [35], mdays: [-1], months: [-1], wdays: [-1] },
    // Reads at most a few hundred photos it has never seen, then one comparison pass in memory. The
    // platform still cuts at 30s regardless; a night cut short simply finds the rest tomorrow,
    // oldest first, which is why the backlog drains from the old end rather than the new one.
    requestTimeout: 300,
  },
  "phoenix-crm-plan-reminder": {
    title: "Phoenix — CRM plan reminder",
    path: "/api/cron/phoenix-crm-plan-reminder",
    // 12:57 and 17:57 Cairo, every day (owner, 2026-10-02). It speaks only from the day a week is due
    // until the day before it starts, to the rep and his district manager in the teams that have
    // started; every other day it sends nothing. The 17:57 tick tells whoever is STILL not sent
    // (owner, 2026-10-02: "Yes, remind again"); the keys are per person per day per tick, so a retry of
    // one tick tells nobody twice. On :57, a minute no other job holds.
    schedule: { hours: [12, 17], minutes: [57], mdays: [-1], months: [-1], wdays: [-1] },
    // One read of the week's plans, then at most a few dozen notifications.
    requestTimeout: 300,
  },
  "phoenix-crm-approval-nudge": {
    title: "Phoenix — CRM approval nudge",
    path: "/api/cron/phoenix-crm-approval-nudge",
    // 09:57 Cairo, every day (owner, 2026-10-02). Whoever has a list request, an off-plan visit or a
    // request to edit a week waiting on him for more than a day at his step — the district manager or
    // the SFE Manager — gets one message naming the counts. A morning with nothing overdue sends
    // nothing. The key is per approver per day, so a second fire tells nobody twice. On :57 at 9, a
    // minute no other job holds.
    schedule: { hours: [9], minutes: [57], mdays: [-1], months: [-1], wdays: [-1] },
    // Three small reads of what is waiting, then one notification per approver.
    requestTimeout: 300,
  },
  "phoenix-crm-visit-rollup": {
    title: "Phoenix — CRM routine-visit rollup",
    path: "/api/cron/phoenix-crm-visit-rollup",
    // Hourly on :49 (owner, 2026-10-05). The batched half of the activity mirror: routine planned
    // visits — about 600 a working day — gathered into one message an hour per in-scope manager (the
    // national sales manager and the SFE Managers), rather than one notice each. On :49, an odd minute
    // no other hourly job holds — inbound-intake takes every even minute. Each fire reports the
    // previous completed clock hour, so a quiet hour (overnight) sends nothing at all.
    schedule: { hours: [-1], minutes: [49], mdays: [-1], months: [-1], wdays: [-1] },
    // One keyset-paged read of an hour of visits, then at most a handful of notifications.
    requestTimeout: 300,
  },
  "phoenix-crm-fraud-scan": {
    title: "Phoenix — CRM weekly fraud scan",
    path: "/api/cron/phoenix-crm-fraud-scan",
    // 07:00 Cairo on Thursday (owner, 2026-10-07). Weekly, the morning after the Sat–Wed working week
    // it reports. On :00 of an hour no other job holds and on wday 4 (Thursday — cron-job.org counts
    // 0=Sunday, matching the `0 7 * * 4` in JOB_SCHEDULES and docs/observability.md), so a red
    // execution names one job. It reads the integrity board for the week and sends at most one notice
    // per Super Admin and SFE Manager, so it is nowhere near the 30s platform cut.
    schedule: { hours: [7], minutes: [0], mdays: [-1], months: [-1], wdays: [4] },
    requestTimeout: 300,
  },
  "private-calendar-gap-notice": {
    title: "Phoenix — Private Calendar gap notice",
    path: "/api/cron/private-calendar-gap-notice",
    // 08:09 Cairo on Saturday (owner, 2026-10-08). Weekly, the first working morning after the Sat-Thu
    // week it reports, so the week is closed and the employee has the new week to answer. On wday 6
    // (Saturday — cron-job.org counts 0=Sunday, matching the `9 8 * * 6` in JOB_SCHEDULES and
    // docs/observability.md) at minute 9, which nothing else in the account fires on, so a red
    // execution names one job. One engine read over the week plus at most one notice per employee with
    // a gap, so it stays well inside the platform cut.
    schedule: { hours: [8], minutes: [9], mdays: [-1], months: [-1], wdays: [6] },
    requestTimeout: 300,
  },
  "rep-development-weekly-list": {
    title: "Phoenix — Rep Development weekly list",
    path: "/api/cron/rep-development-weekly-list",
    // 09:37 Cairo on Saturday (owner, 9 Dec 2026: Rep Development reminders on the bell, Telegram and
    // email). Weekly, the first morning of the working week: each District Manager with a step of
    // their own waiting gets one list, and every Training Manager one list of the appraisals waiting
    // for the HR / L&D signature. On wday 6 (Saturday — cron-job.org counts 0=Sunday, matching the
    // `37 9 * * 6` in JOB_SCHEDULES and docs/observability.md). The Settings tab can switch the list
    // off, and a week with nothing waiting sends nothing. The key is per person per ISO week, so a
    // second fire tells nobody twice. One read of the year's forms, then one notice per person.
    schedule: { hours: [9], minutes: [37], mdays: [-1], months: [-1], wdays: [6] },
    requestTimeout: 300,
  },
  "search-console-index-watch": {
    title: "Phoenix — careers pages on Google check",
    path: "/api/cron/search-console-index-watch",
    // 09:41 Cairo on Sunday (owner, 15 Dec 2026): is every open job on the satopharma.com careers page on
    // Google. On wday 0 (Sunday — cron-job.org counts 0=Sunday, matching the `41 9 * * 0` in JOB_SCHEDULES
    // and docs/observability.md). Dormant until a Google key is set and Search Console lets the service
    // account in. Matches JOB_SCHEDULES exactly.
    schedule: { hours: [9], minutes: [41], mdays: [-1], months: [-1], wdays: [0] },
    // One careers-list read, one Google sign-in, then at most 40 inspections four at a time, each cut at
    // 15 seconds, and at most one message.
    requestTimeout: 300,
  },
  "clinical-trials-refresh": {
    title: "Phoenix — clinical trials weekly read",
    path: "/api/cron/clinical-trials-refresh",
    // 08:53 Cairo on Sunday (owner, 22 Dec 2026): reads ClinicalTrials.gov, free and with no key, for every
    // product on the Clinical Trials list. On wday 0 (Sunday — cron-job.org counts 0=Sunday, matching the
    // `53 8 * * 0` in JOB_SCHEDULES and docs/observability.md). Two products at a time, and no message.
    schedule: { hours: [8], minutes: [53], mdays: [-1], months: [-1], wdays: [0] },
    requestTimeout: 300,
  },
  "market-watch": {
    title: "Phoenix — market watch",
    path: "/api/cron/market-watch",
    // 08:10 and 16:10 Cairo, every day (owner, 24 Dec 2026): the Drug Authority's notices page and GDELT's open
    // news files, both free and with no key. Matches `10 8,16 * * *` in JOB_SCHEDULES and docs/observability.md.
    // Half a day of news is about fifty files and a minute's work.
    schedule: { hours: [8, 16], minutes: [10], mdays: [-1], months: [-1], wdays: [-1] },
    requestTimeout: 300,
  },
  "fuel-price-watch": {
    title: "Phoenix — fuel price watch",
    path: "/api/cron/fuel-price-watch",
    // 09:13 Cairo daily (owner, 23 Dec 2026): two public pages read, 20 seconds each at most, and one notice
    // to the Super Admin when petrol changes. Matches JOB_SCHEDULES exactly.
    schedule: { hours: [9], minutes: [13], mdays: [-1], months: [-1], wdays: [-1] },
    requestTimeout: 60,
  },
  "lookalike-domains": {
    title: "Phoenix — lookalike web addresses",
    path: "/api/cron/lookalike-domains",
    // 09:29 Cairo on Sunday (owner, 26 Dec 2026): about 180 short questions to a public name service, twelve at
    // a time, some six seconds in all, and one notice to the Super Admin when an address is new. On wday 0
    // (Sunday), matching the `29 9 * * 0` in JOB_SCHEDULES and docs/observability.md.
    schedule: { hours: [9], minutes: [29], mdays: [-1], months: [-1], wdays: [0] },
    requestTimeout: 300,
  },
  "job-heartbeat-sweep": {
    title: "Phoenix — job heartbeat sweep",
    path: "/api/cron/job-heartbeat-sweep",
    // Every 15 minutes, around the clock. This is the sweep that reads public.job_heartbeats and
    // pages when a scheduled job has stopped reporting, so it is the one job whose own silence is
    // not covered by anything else in this account -- the Healthchecks free tier is full at 20 and
    // there is no slot left for it. 15 minutes is the granularity the declared graces assume: the
    // tightest is 30m, so a sweep interval above that could let a stranded job go a full cycle
    // unnoticed.
    schedule: { hours: [-1], minutes: [0, 15, 30, 45], mdays: [-1], months: [-1], wdays: [-1] },
    // Reads 24 rows, judges each against its cron expression, and writes only when something is
    // wrong. Nowhere near the 30s platform cut. 300 matches the rest of the account; the platform
    // still cuts at 30 regardless (see header).
    requestTimeout: 300,
  },
  "distributor-upload-overdue-nudge": {
    title: "Phoenix — distributor upload overdue nudge",
    path: "/api/cron/distributor-upload-overdue-nudge",
    // 07:20 Cairo, matching docs/observability.md and JOB_SCHEDULES. Offset from its neighbours in
    // the morning block: 06:36-07:32 the morning jobs (one entry each, below), 06:50 the marketing
    // field-capture nudge, 07:05 the marketing invoice-overdue nudge, 08:15 the mailbox offboarding
    // sweep.
    // Nothing else runs at :20 in this hour, so a red execution here is unambiguous about which job
    // produced it.
    schedule: { hours: [7], minutes: [20], mdays: [-1], months: [-1], wdays: [-1] },
    // Two indexed reads — the active distributor list, and two periods of validated import batches
    // — then at most one notification write per recipient, where the default audience is two roles.
    // Nowhere near the 30s platform cut. 300 matches the rest of the account; the platform still
    // cuts at 30 regardless (see header).
    requestTimeout: 300,
  },
  "cv-lifecycle-rotate-sheet-token": {
    title: "Phoenix — CV lifecycle sheet token rotation",
    path: "/api/cron/cv-lifecycle-rotate-sheet-token",
    // 04:03 Cairo, Fridays. The third of the three weekly token rotations, twenty minutes behind
    // marketing at 03:43 and forty behind direct orders at 03:23. Each one waits on a Google Apps
    // Script round-trip that the route allows 60s, well past the 30s at which cron-job.org gives up
    // on the request, so the spacing is what stops the three overlapping on the same Apps Script
    // account. Weekly, because a feed token that reads candidates' names and phone numbers is worth
    // replacing often and the sheet only reads it once an hour.
    schedule: { hours: [4], minutes: [3], mdays: [-1], months: [-1], wdays: [5] },
    // Mints a link, POSTs it to the sheet, then waits up to 40s watching for the sheet to USE it
    // before revoking the old one — so this route is expected to run past the 30s platform cut and
    // log a false red while succeeding. Read the outcome from the link table, not from the
    // execution colour. 300 matches the rest of the account; the platform still cuts at 30 (header).
    requestTimeout: 300,
  },
  "rep-ranks": {
    title: "Phoenix — Phoenix Ranks nightly",
    path: "/api/cron/rep-ranks",
    // 04:17 Cairo (owner, 2026-10-05). Rebuilds every Phoenix Ranks window that holds yesterday —
    // day, week, month, quarter, semester — from the KPIs board and the Early Birds clock, so the
    // board every rep opens in the morning is complete. On :17, a minute nothing else holds.
    schedule: { hours: [4], minutes: [17], mdays: [-1], months: [-1], wdays: [-1] },
    // A handful of KPIs boards plus every district's day facts: past the 30 s platform cut, so
    // cron-job.org logs a timeout while the server finishes and the dead-man's switch is the witness.
    requestTimeout: 300,
  },
  "deductions-found-days": {
    title: "Phoenix — deduction checks, every morning",
    path: "/api/cron/deductions-found-days",
    // 08:33 Cairo (owner, 28 Dec 2026). Works out the days the Daily Deductions checks list and HR has not decided, for
    // Fino. After the night's Phoenix CRM and leave jobs, and on :33, a minute nothing else holds.
    schedule: { hours: [8], minutes: [33], mdays: [-1], months: [-1], wdays: [-1] },
    // Six company-wide checks, one after the other: past the 30 s platform cut, so cron-job.org logs a timeout while
    // the server finishes and the dead-man's switch is the witness.
    requestTimeout: 300,
  },
  "reconciliation-check": {
    title: "Phoenix — nightly reconciliation harness",
    path: "/api/cron/reconciliation-check",
    // 04:40 Cairo. After the 03:20 re-stamp has settled the geography the CRM checks read, and before
    // the 04:57 System Audit sweep, whose one daily message carries any breach found here (this job
    // sends nothing of its own since 2026-10-23). Nothing else in the account runs at :40.
    schedule: { hours: [4], minutes: [40], mdays: [-1], months: [-1], wdays: [-1] },
    // 16 checks, entirely read-only, measured end to end at 15.6s against production — inside the
    // 30s platform cut with room to spare. 300 matches the rest of the account; the platform still
    // cuts at 30 regardless (see header).
    requestTimeout: 300,
  },
  "system-audit-sweep": {
    title: "Phoenix — System Audit nightly sweep",
    path: "/api/cron/system-audit-sweep",
    // 04:57 Cairo, matching docs/observability.md and JOB_SCHEDULES. Seventeen minutes after the
    // 04:40 integrity checks have written their findings, so the one daily System Audit message
    // carries them too, and well before anyone starts work. Nothing else in the account runs at :57
    // in this hour, so a red execution here names one job.
    schedule: { hours: [4], minutes: [57], mdays: [-1], months: [-1], wdays: [-1] },
    // Six detectors one at a time under a 240 s budget, then the message: past the 30 s platform cut
    // on most nights, so cron-job.org logs a timeout while the server finishes and the heartbeat
    // register is the witness (see header). 300 matches the route's own maxDuration.
    requestTimeout: 300,
  },
  "retention-risk-sweep": {
    title: "Phoenix — retention risk sweep",
    path: "/api/cron/retention-risk-sweep",
    // 07:40 Cairo, matching docs/observability.md and JOB_SCHEDULES. It has to sit AFTER the
    // morning CRM sync, because it reads the absence of visit rows and a stale mirror reads as a
    // rep who has vanished. Offset from its neighbours in the morning block: 06:36-07:32 the morning
    // jobs (one entry each, below), 06:50 the marketing field-capture nudge, 07:05 marketing
    // invoice-overdue, 07:20 the distributor upload nudge, 08:15 the mailbox offboarding sweep.
    // Nothing else runs at :40 in this hour, so a red execution here is unambiguous.
    schedule: { hours: [7], minutes: [40], mdays: [-1], months: [-1], wdays: [-1] },
    // Scans ~66 days of the visits mirror for the medical reps only, plus one leave read and the
    // holiday lookup, then at most one notification per flagged rep per recipient. The page that
    // renders the same computation measured 8.6s warm and ~40s on a cold compile, so this one CAN
    // cross the 30s platform cut on a cold container and log a false red while succeeding — read
    // the response body's `announced`/`notified`, not the execution colour. 300 matches the rest
    // of the account; the platform still cuts at 30 regardless (see header).
    requestTimeout: 300,
  },
  "retention-risk-pre-payroll": {
    title: "Phoenix — retention risk pre-payroll notice",
    path: "/api/cron/retention-risk-pre-payroll",
    // 07:45 Cairo on the 25th ONLY — `mdays: [25]`. Part 1 pays at the start of the month, so the
    // 25th leaves several working days to check on somebody before any money moves. The other half
    // of this warning fires from the payroll wizard itself when Part 1 is confirmed; the two carry
    // different `reason` values in their idempotency keys and neither suppresses the other.
    // Five minutes behind the daily sweep so the two never share a minute.
    schedule: { hours: [7], minutes: [45], mdays: [25], months: [-1], wdays: [-1] },
    // Same computation as the sweep, then ONE digest per recipient rather than one per rep. It
    // sends even when nobody is flagged — a notice that only appears with bad news cannot be told
    // apart from one that has silently stopped working. Same cold-start caveat as the sweep above.
    requestTimeout: 300,
  },
  "production-planning-fx": {
    title: "Phoenix — production planner daily dollar rate",
    path: "/api/cron/production-planning-fx",
    // 06:07 Cairo, and the minute matters: 06:07 is used by NOTHING else in this account, not even
    // the every-two-minute and every-five-minute sweeps (both land on even or 5-divisible minutes),
    // so a red execution here names this job and no other. Four minutes ahead of the reorder sweep,
    // so a cost that email might carry is read off today's rate rather than yesterday's.
    schedule: { hours: [6], minutes: [7], mdays: [-1], months: [-1], wdays: [-1] },
    // One outbound GET with a 10s timeout and one upsert. It is gated by its own pair of settings
    // switches and does nothing at all until the owner arms it. 300 matches the rest of the account;
    // the platform still cuts at 30 regardless (see header).
    requestTimeout: 300,
  },
  "production-planning-reorder": {
    title: "Phoenix — production planner reorder alarm",
    path: "/api/cron/production-planning-reorder",
    // 06:11 Cairo — another minute nothing else in the account uses, for the same reason as the FX
    // job above, and early enough that the answer is waiting before the office opens. The imported
    // material needs about six months of lead time, so a day's delay is not neutral.
    schedule: { hours: [6], minutes: [11], mdays: [-1], months: [-1], wdays: [-1] },
    // The planner's own engine over one product's materials, then at most one email. SILENT until
    // the owner arms it: `alarm_enabled`, `alarm_dry_run`, the template's `is_active` and
    // EMAIL_NOTIFICATIONS_ENABLED are four independent switches and none of them is a default.
    requestTimeout: 300,
  },
  // ── THE MORNING JOBS, ONE ENTRY EACH (owner, 13 Nov 2026 — enterprise audit F-HR-012 / REC-049). ──────
  // One entry (job `8200909`, made by hand, not in this map) calls /api/notifications/daily at 06:36,
  // and that one request runs the Needs You digest and about thirty other jobs at once. These entries
  // give each job its own address, minute and heartbeat — but each answers `split_not_switched_on` and
  // runs nothing until PHOENIX_DAILY_JOBS_SPLIT is `on` on the app; then the fan-out runs nothing and
  // job `8200909` is disabled (docs/deployment.md, "Switching the morning jobs over"). The list, the order and
  // the times are src/lib/scheduled-jobs/daily-jobs.ts; these entries, JOB_SCHEDULES and the
  // docs/observability.md rows must match it exactly (tests/daily-jobs-split.test.ts).
  //
  // The Needs You digest keeps 06:36 (he reads it first thing); the rest follow in the fan-out's old
  // order, one to four minutes apart, on minutes no other entry in this map holds at that hour except
  // the every-2, every-5 and every-10 minute drains (adopted below), which hold most minutes of every
  // hour. Each is a single job's work behind answerNowThenFinish: the scheduler is answered 202 at once
  // and the heartbeat is the verdict, so the 30 s platform cut (see header) logs no false timeout.
  //
  // 🔴 ARMING. cron-autoarm.yml arms each NEW key on the merge that adds it, at about four API requests
  // a key, against the account's 100 a day. Thirty keys in one push is about 120, so the run stops at
  // the 429 on day 1 and `gh run rerun <run-id>` arms the rest on day 2; a bare dry run of this script
  // then lists no `daily-*` as MISSING. Only after that is the switch turned on.
  "daily-needs-you-daily-digest": {
    title: "Phoenix — morning job: Needs You daily digest",
    path: "/api/cron/daily/needs-you-daily-digest",
    // 06:36 Cairo, daily. Matches DAILY_JOBS and JOB_SCHEDULES exactly.
    schedule: { hours: [6], minutes: [36], mdays: [-1], months: [-1], wdays: [-1] },
    requestTimeout: 300,
  },
  "daily-birthday": {
    title: "Phoenix — morning job: Birthday notices",
    path: "/api/cron/daily/birthday",
    // 06:38 Cairo, daily. Matches DAILY_JOBS and JOB_SCHEDULES exactly.
    schedule: { hours: [6], minutes: [38], mdays: [-1], months: [-1], wdays: [-1] },
    requestTimeout: 300,
  },
  "daily-contract-renewals": {
    title: "Phoenix — morning job: Contract renewal notices",
    path: "/api/cron/daily/contract-renewals",
    // 06:40 Cairo, daily. Matches DAILY_JOBS and JOB_SCHEDULES exactly.
    schedule: { hours: [6], minutes: [40], mdays: [-1], months: [-1], wdays: [-1] },
    requestTimeout: 300,
  },
  "daily-holiday-confirmation": {
    title: "Phoenix — morning job: Holiday confirmation reminder",
    path: "/api/cron/daily/holiday-confirmation",
    // 06:42 Cairo, daily. Matches DAILY_JOBS and JOB_SCHEDULES exactly.
    schedule: { hours: [6], minutes: [42], mdays: [-1], months: [-1], wdays: [-1] },
    requestTimeout: 300,
  },
  "daily-vacation-sla": {
    title: "Phoenix — morning job: Vacation approval reminders",
    path: "/api/cron/daily/vacation-sla",
    // 06:44 Cairo, daily. Matches DAILY_JOBS and JOB_SCHEDULES exactly.
    schedule: { hours: [6], minutes: [44], mdays: [-1], months: [-1], wdays: [-1] },
    requestTimeout: 300,
  },
  "daily-marketing-sla": {
    title: "Phoenix — morning job: Marketing request approval reminders",
    path: "/api/cron/daily/marketing-sla",
    // 06:46 Cairo, daily. Matches DAILY_JOBS and JOB_SCHEDULES exactly.
    schedule: { hours: [6], minutes: [46], mdays: [-1], months: [-1], wdays: [-1] },
    requestTimeout: 300,
  },
  "daily-marketing-assignment-backfill": {
    title: "Phoenix — morning job: Marketing request approver backfill",
    path: "/api/cron/daily/marketing-assignment-backfill",
    // 06:48 Cairo, daily. Matches DAILY_JOBS and JOB_SCHEDULES exactly.
    schedule: { hours: [6], minutes: [48], mdays: [-1], months: [-1], wdays: [-1] },
    requestTimeout: 300,
  },
  "daily-recruitment-notifications": {
    title: "Phoenix — morning job: Recruitment daily notices",
    path: "/api/cron/daily/recruitment-notifications",
    // 06:52 Cairo, daily. Matches DAILY_JOBS and JOB_SCHEDULES exactly.
    schedule: { hours: [6], minutes: [52], mdays: [-1], months: [-1], wdays: [-1] },
    requestTimeout: 300,
  },
  "daily-telegram-digest": {
    title: "Phoenix — morning job: Telegram daily HR digest",
    path: "/api/cron/daily/telegram-digest",
    // 06:54 Cairo, daily. Matches DAILY_JOBS and JOB_SCHEDULES exactly.
    schedule: { hours: [6], minutes: [54], mdays: [-1], months: [-1], wdays: [-1] },
    requestTimeout: 300,
  },
  "daily-outstation-geocode-warmup": {
    title: "Phoenix — morning job: Outstation address look-up warm-up",
    path: "/api/cron/daily/outstation-geocode-warmup",
    // 06:56 Cairo, daily. Matches DAILY_JOBS and JOB_SCHEDULES exactly.
    schedule: { hours: [6], minutes: [56], mdays: [-1], months: [-1], wdays: [-1] },
    requestTimeout: 300,
  },
  "daily-excuse-sla": {
    title: "Phoenix — morning job: Excuse approval reminders",
    path: "/api/cron/daily/excuse-sla",
    // 06:57 Cairo, daily. Matches DAILY_JOBS and JOB_SCHEDULES exactly.
    schedule: { hours: [6], minutes: [57], mdays: [-1], months: [-1], wdays: [-1] },
    requestTimeout: 300,
  },
  "daily-outstation-sla": {
    title: "Phoenix — morning job: Outstation approval reminders",
    path: "/api/cron/daily/outstation-sla",
    // 06:58 Cairo, daily. Matches DAILY_JOBS and JOB_SCHEDULES exactly.
    schedule: { hours: [6], minutes: [58], mdays: [-1], months: [-1], wdays: [-1] },
    requestTimeout: 300,
  },
  "daily-outstation-departure-photo": {
    title: "Phoenix — morning job: Outstation departure photo reminders",
    path: "/api/cron/daily/outstation-departure-photo",
    // 07:02 Cairo, daily. Matches DAILY_JOBS and JOB_SCHEDULES exactly.
    schedule: { hours: [7], minutes: [2], mdays: [-1], months: [-1], wdays: [-1] },
    requestTimeout: 300,
  },
  "daily-resignation-sla": {
    title: "Phoenix — morning job: Resignation approval reminders",
    path: "/api/cron/daily/resignation-sla",
    // 07:04 Cairo, daily. Matches DAILY_JOBS and JOB_SCHEDULES exactly.
    schedule: { hours: [7], minutes: [4], mdays: [-1], months: [-1], wdays: [-1] },
    requestTimeout: 300,
  },
  "daily-weekly-plans-drift": {
    title: "Phoenix — morning job: Weekly plans drift check",
    path: "/api/cron/daily/weekly-plans-drift",
    // 07:06 Cairo, daily. Matches DAILY_JOBS and JOB_SCHEDULES exactly.
    schedule: { hours: [7], minutes: [6], mdays: [-1], months: [-1], wdays: [-1] },
    requestTimeout: 300,
  },
  "daily-excuse-drift": {
    title: "Phoenix — morning job: Excuse drift check",
    path: "/api/cron/daily/excuse-drift",
    // 07:08 Cairo, daily. Matches DAILY_JOBS and JOB_SCHEDULES exactly.
    schedule: { hours: [7], minutes: [8], mdays: [-1], months: [-1], wdays: [-1] },
    requestTimeout: 300,
  },
  "daily-rate-limit-prune": {
    title: "Phoenix — morning job: Rate-limit bucket clean-up",
    path: "/api/cron/daily/rate-limit-prune",
    // 07:09 Cairo, daily. Matches DAILY_JOBS and JOB_SCHEDULES exactly.
    schedule: { hours: [7], minutes: [9], mdays: [-1], months: [-1], wdays: [-1] },
    requestTimeout: 300,
  },
  "daily-error-events-prune": {
    title: "Phoenix — morning job: Error log clean-up",
    path: "/api/cron/daily/error-events-prune",
    // 07:10 Cairo, daily. Matches DAILY_JOBS and JOB_SCHEDULES exactly.
    schedule: { hours: [7], minutes: [10], mdays: [-1], months: [-1], wdays: [-1] },
    requestTimeout: 300,
  },
  "daily-notification-retention": {
    title: "Phoenix — morning job: Notification retention clean-up",
    path: "/api/cron/daily/notification-retention",
    // 07:12 Cairo, daily. Matches DAILY_JOBS and JOB_SCHEDULES exactly.
    schedule: { hours: [7], minutes: [12], mdays: [-1], months: [-1], wdays: [-1] },
    requestTimeout: 300,
  },
  "daily-activity-retention": {
    title: "Phoenix — morning job: Activity log retention clean-up",
    path: "/api/cron/daily/activity-retention",
    // 07:14 Cairo, daily. Matches DAILY_JOBS and JOB_SCHEDULES exactly.
    schedule: { hours: [7], minutes: [14], mdays: [-1], months: [-1], wdays: [-1] },
    requestTimeout: 300,
  },
  "daily-sos-monthly-report-check": {
    title: "Phoenix — morning job: Monthly sales report delivery check",
    path: "/api/cron/daily/sos-monthly-report-check",
    // 07:16 Cairo, daily. Matches DAILY_JOBS and JOB_SCHEDULES exactly.
    schedule: { hours: [7], minutes: [16], mdays: [-1], months: [-1], wdays: [-1] },
    requestTimeout: 300,
  },
  "daily-held-notification-reminder": {
    title: "Phoenix — morning job: Held notification reminder",
    path: "/api/cron/daily/held-notification-reminder",
    // 07:17 Cairo, daily. Matches DAILY_JOBS and JOB_SCHEDULES exactly.
    schedule: { hours: [7], minutes: [17], mdays: [-1], months: [-1], wdays: [-1] },
    requestTimeout: 300,
  },
  "daily-held-notification-expiry": {
    title: "Phoenix — morning job: Held notification expiry",
    path: "/api/cron/daily/held-notification-expiry",
    // 07:18 Cairo, daily. Matches DAILY_JOBS and JOB_SCHEDULES exactly.
    schedule: { hours: [7], minutes: [18], mdays: [-1], months: [-1], wdays: [-1] },
    requestTimeout: 300,
  },
  "daily-milestone-due": {
    title: "Phoenix — morning job: Service milestone and birthday card notices",
    path: "/api/cron/daily/milestone-due",
    // 07:22 Cairo, daily. Matches DAILY_JOBS and JOB_SCHEDULES exactly.
    schedule: { hours: [7], minutes: [22], mdays: [-1], months: [-1], wdays: [-1] },
    requestTimeout: 300,
  },
  "daily-inactive-user-digest": {
    title: "Phoenix — morning job: Inactive colleagues digest",
    path: "/api/cron/daily/inactive-user-digest",
    // 07:24 Cairo, daily. Matches DAILY_JOBS and JOB_SCHEDULES exactly.
    schedule: { hours: [7], minutes: [24], mdays: [-1], months: [-1], wdays: [-1] },
    requestTimeout: 300,
  },
  "daily-needs-you-weekly-email": {
    title: "Phoenix — morning job: Needs You weekly email (Sundays)",
    path: "/api/cron/daily/needs-you-weekly-email",
    // 07:25 Cairo, daily. Matches DAILY_JOBS and JOB_SCHEDULES exactly.
    schedule: { hours: [7], minutes: [25], mdays: [-1], months: [-1], wdays: [-1] },
    requestTimeout: 300,
  },
  "daily-dead-telegram-link-alert": {
    title: "Phoenix — morning job: Dead Telegram link alert",
    path: "/api/cron/daily/dead-telegram-link-alert",
    // 07:26 Cairo, daily. Matches DAILY_JOBS and JOB_SCHEDULES exactly.
    schedule: { hours: [7], minutes: [26], mdays: [-1], months: [-1], wdays: [-1] },
    requestTimeout: 300,
  },
  "daily-probation-milestone-emails": {
    title: "Phoenix — morning job: Probation Day 30, 60 and 75 emails",
    path: "/api/cron/daily/probation-milestone-emails",
    // 07:28 Cairo, daily. Matches DAILY_JOBS and JOB_SCHEDULES exactly.
    schedule: { hours: [7], minutes: [28], mdays: [-1], months: [-1], wdays: [-1] },
    requestTimeout: 300,
  },
  "daily-outstation-workload-restamp": {
    title: "Phoenix — morning job: Outstation workload refresh",
    path: "/api/cron/daily/outstation-workload-restamp",
    // 07:29 Cairo, daily. Matches DAILY_JOBS and JOB_SCHEDULES exactly.
    schedule: { hours: [7], minutes: [29], mdays: [-1], months: [-1], wdays: [-1] },
    requestTimeout: 300,
  },
  "daily-tablet-recording-retention": {
    title: "Phoenix — morning job: Tablet recording retention",
    path: "/api/cron/daily/tablet-recording-retention",
    // 07:32 Cairo, daily. Matches DAILY_JOBS and JOB_SCHEDULES exactly.
    schedule: { hours: [7], minutes: [32], mdays: [-1], months: [-1], wdays: [-1] },
    requestTimeout: 300,
  },
  "daily-marketing-functions-summary": {
    title: "Phoenix — morning job: Monthly Marketing Functions summary (the 1st) and mid-month reminders (the 15th)",
    path: "/api/cron/daily/marketing-functions-summary",
    // 07:34 Cairo, daily — it sends only on the 1st and the 15th and reports a skip on every other day. Matches
    // DAILY_JOBS and JOB_SCHEDULES exactly.
    schedule: { hours: [7], minutes: [34], mdays: [-1], months: [-1], wdays: [-1] },
    requestTimeout: 300,
  },
  "daily-starter-logins": {
    title: "Phoenix — morning job: New starters' logins, sent by Phoenix",
    path: "/api/cron/daily/starter-logins",
    // 07:36 Cairo, daily. Matches DAILY_JOBS and JOB_SCHEDULES exactly.
    schedule: { hours: [7], minutes: [36], mdays: [-1], months: [-1], wdays: [-1] },
    requestTimeout: 300,
  },
  "attendance-weekly-digest": {
    // The weekly attendance review's clock: brings every started review week up to date (sends nothing),
    // settles days left unanswered past their deadline to salary, applies settled answers to payroll,
    // then builds the HR Daily & Weekly Reports. Heartbeat `phoenix-attendance-weekly-digest`.
    // 🔴 MOVED HERE FROM GITHUB ACTIONS ON 10 DEC 2026. GitHub fired its `schedule:` 0.3 to 16.3 hours
    // late (59 runs measured), so the morning run arrived that evening or after midnight and the register
    // paged it stranded. The workflow's own header said to move it here once `api.cron-job.org` answered.
    title: "Phoenix — weekly attendance review clock",
    path: "/api/cron/attendance-weekly-digest",
    // 05:23 and 12:23 Cairo, matching JOB_SCHEDULES. The second run is the one that sees yesterday's
    // punches, which reach the fingerprint table late in the morning (owner, 2026-09-17).
    schedule: { hours: [5, 12], minutes: [23], mdays: [-1], months: [-1], wdays: [-1] },
    // The route answers 202 at once and finishes after the response; the scheduler hangs up at 30s.
    requestTimeout: 300,
  },
  // ── THE ROBOT SERVICE (audit REC-075) ─────────────────────────────────────────────────────────────
  "mailbox-robots": {
    base: ROBOT,
    // DECLARED ON since 14 Nov 2026, the day the robot service was created and answered healthy on the
    // website's revision. Job `8859323`: the auto-arm created it switched OFF on 13 Nov, and it arms
    // only a NEWLY ADDED row, so switching it on is `--job mailbox-robots --apply` by hand.
    // 🔴 THE WEBSITE'S PHOENIX_ROBOT_SERVICE_URL IS SET BEFORE THAT APPLY, NEVER AFTER. With this job
    // on and the variable unset, the 08:15 sweep on the website and this 08:20 run both drive the
    // mailboxes the same morning (docs/deployment.md, "The robot service"). Rollback is the reverse:
    // unset the variable, then put `enabled: false` back here and apply again.
    // Heartbeat: `phoenix-mailbox-robots` in JOB_SCHEDULES, in-house only. The two are switched
    // together (tests/mailbox-robot-service.test.ts): off here means out of JOB_SCHEDULES too.
    title: "Phoenix — Turbify mailbox robots (robot service)",
    path: "/api/cron/mailbox-robots",
    // 08:20 Cairo: five minutes after the mailbox-offboarding sweep (08:15) has brought the leavers'
    // register up to date, which is what the revocation robot reads.
    schedule: { hours: [8], minutes: [20], mdays: [-1], months: [-1], wdays: [-1] },
    // The route answers 202 at once and finishes after the response; the scheduler hangs up at 30s.
    requestTimeout: 300,
  },
  // THE ROBOT SERVICE SLEEPS BETWEEN ITS RUNS (owner, 31 Dec 2026, "Let it sleep"). Railway starts it on the next
  // request, which took 10 s when measured and may be answered 502. Two reads that do nothing, at 08:18 and 08:19,
  // mean the 08:20 run above always finds it up. It does no work, so it has no heartbeat of its own: the run's own
  // heartbeat is what goes red if the service could not be woken.
  "mailbox-robots-wake": {
    base: ROBOT,
    title: "Phoenix — wake the mailbox robots (robot service)",
    path: "/api/healthz",
    schedule: { hours: [8], minutes: [18, 19], mdays: [-1], months: [-1], wdays: [-1] },
    requestTimeout: 300,
  },
  // ── ADOPTED: live jobs made by hand, declared so the repository shows them. Report-only. ──────────
  // Ids, paths and schedules from docs/deployment.md ("Which cron-job.org jobs call the worker") and
  // docs/observability.md (the job table). `minutes` are written out the way the web UI stores a step.
  "process-notifications": {
    adopted: { jobId: 8200914 },
    base: WORKER,
    title: "Phoenix — notification outbox drain",
    path: "/api/notifications/process?limit=50",
    schedule: { hours: [-1], minutes: [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55], mdays: [-1], months: [-1], wdays: [-1] },
    requestTimeout: 300,
  },
  "inbound-intake": {
    adopted: { jobId: 8200920 },
    base: WORKER,
    // ON again since 25 Oct 2026 14:55 Cairo (owner). It was never switched off on purpose: its last run,
    // 22 Oct 03:24 Cairo, failed during the worker's dead-database-key outage, cron-job.org disabled
    // it, and the 23 Oct move back to Railway carried the off state over. 48 CVs sat unprocessed.
    title: "Phoenix — inbound CV intake",
    path: "/api/cron/inbound-intake",
    schedule: {
      hours: [-1],
      minutes: [0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24, 26, 28, 30, 32, 34, 36, 38, 40, 42, 44, 46, 48, 50, 52, 54, 56, 58],
      mdays: [-1],
      months: [-1],
      wdays: [-1],
    },
    requestTimeout: 300,
  },
  "recruitment-email-intake": {
    adopted: { jobId: 8200919 },
    base: WORKER,
    title: "Phoenix — recruitment email intake",
    path: "/api/cron/recruitment-email-intake",
    schedule: { hours: [-1], minutes: [4, 14, 24, 34, 44, 54], mdays: [-1], months: [-1], wdays: [-1] },
    requestTimeout: 300,
  },
  "background-jobs": {
    adopted: { jobId: 8200915 },
    title: "Phoenix — background jobs drain",
    // The live job's address carries `?limit=10` (read on cron-job.org in the 2026-11-18 Railway audit). Jobs are
    // matched on the exact URL, so without it every run reported this job MISSING while it ran each Friday.
    // The route caps the limit at 10 and defaults to 10, so the query changes nothing it does.
    path: "/api/cron/background-jobs?limit=10",
    // Fridays 03:00 Cairo (`0 3 * * 5`).
    schedule: { hours: [3], minutes: [0], mdays: [-1], months: [-1], wdays: [5] },
    requestTimeout: 300,
  },
};

export { JOBS, PROD, ROBOT, WORKER };

/**
 * What the script will do about one declaration, given the live job on its URL (or none). Pure, so
 * the adopted rule — never a write — is pinned without the API.
 *
 * @returns {{ status: "ok" | "missing" | "drift", drift: string[], write: "create" | "patch" | null }}
 */
export function planJobAction(spec, existing, { apply }) {
  const adopted = Boolean(spec.adopted);
  if (!existing) {
    return { drift: [], status: "missing", write: apply && !adopted ? "create" : null };
  }
  const drift = [];
  const wantEnabled = spec.enabled ?? true;
  if (Boolean(existing.enabled) !== wantEnabled) drift.push(wantEnabled ? "disabled" : "enabled, want disabled");
  if (!scheduleMatches(existing.schedule, spec.schedule)) {
    drift.push(`schedule is ${describeSchedule(existing.schedule ?? {})}, want ${describeSchedule(spec.schedule)}`);
  }
  if (drift.length === 0) return { drift, status: "ok", write: null };
  return { drift, status: "drift", write: apply && !adopted ? "patch" : null };
}

// ── credentials ───────────────────────────────────────────────────────────────────────────────

/** Read one key from the environment, falling back to .env.local. Never printed, never returned
 *  to a caller that logs. */
function readKey(name) {
  if (process.env[name]) return process.env[name].trim();
  const envPath = join(REPO_ROOT, ".env.local");
  if (!existsSync(envPath)) return null;
  for (const line of readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const m = new RegExp(`^\\s*${name}\\s*=\\s*(.*)$`).exec(line);
    if (m) return m[1].trim().replace(/^["']|["']$/g, "");
  }
  return null;
}

// ── API ───────────────────────────────────────────────────────────────────────────────────────

let requestCount = 0;

async function api(key, path, init = {}) {
  requestCount += 1;
  const response = await fetch(`${API}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${key}`,
      "content-type": "application/json",
      ...(init.headers ?? {}),
    },
  });
  const text = await response.text();
  if (response.status === 429) {
    throw new Error(
      "cron-job.org returned 429. The account allows 100 requests per DAY and it is spent — " +
        "every endpoint will refuse until it resets. Do not retry in a loop.",
    );
  }
  if (!response.ok) {
    throw new Error(`${init.method ?? "GET"} ${path} -> ${response.status} ${text.slice(0, 300)}`);
  }
  return text ? JSON.parse(text) : {};
}

/** Normalise a schedule for comparison: the API returns every field, including ones we never set. */
function scheduleMatches(live, desired) {
  if (!live) return false;
  if (String(live.timezone) !== TZ) return false;
  for (const field of ["hours", "minutes", "mdays", "months", "wdays"]) {
    const a = JSON.stringify(live[field] ?? []);
    const b = JSON.stringify(desired[field] ?? []);
    if (a !== b) return false;
  }
  return true;
}

function describeSchedule(schedule) {
  const pad = (n) => String(n).padStart(2, "0");
  const hours = schedule.hours?.includes(-1) ? "every hour" : schedule.hours?.map(pad).join(",");
  const minutes = schedule.minutes?.includes(-1) ? "every minute" : schedule.minutes?.map(pad).join(",");
  return `${hours}:${minutes} ${TZ}`;
}

/**
 * Confirm the bearer we are about to bake into a job is the one production accepts.
 *
 * Compared by LENGTH against a job that is firing successfully right now — never by value, and
 * nothing is printed but the two numbers. That is enough to catch the failure this guards against
 * (a stale or truncated local `CRON_SECRET` after a half-rotation across its two stores), and it
 * is the difference between finding out now and finding out from a job that has been quietly
 * 401ing at 03:20 for a fortnight.
 */
async function assertBearerCurrent(key, header) {
  const reference = await api(key, `/jobs/${REFERENCE_JOB_ID}`);
  const details = reference.jobDetails ?? reference.job ?? {};
  const live = details.extendedData?.headers?.Authorization;
  if (!live) {
    throw new Error(`Reference job ${REFERENCE_JOB_ID} carries no Authorization header — cannot verify the bearer.`);
  }
  if (String(live).length !== header.length) {
    throw new Error(
      `CRON_SECRET does not match production. The header would be ${header.length} chars; the job ` +
        `known to be authenticating carries ${String(live).length}. It lives in two stores, so a ` +
        `half-rotation leaves a stale local copy. Nothing was created.`,
    );
  }
  console.log(`bearer: length ${header.length} matches job ${REFERENCE_JOB_ID}, which is firing 200s\n`);
}

async function main() {
  const key = readKey("CRONJOB_API_KEY");
  if (!key) {
    console.error("CRONJOB_API_KEY is not set (environment or .env.local). Nothing done.");
    process.exitCode = 1;
    return;
  }
  const cronSecret = readKey("CRON_SECRET");
  if (!cronSecret) {
    console.error("CRON_SECRET is not set (environment or .env.local). Nothing done.");
    process.exitCode = 1;
    return;
  }
  const authHeader = `Bearer ${cronSecret}`;

  const wanted = Object.entries(JOBS).filter(([name]) => !JOB_FILTER || name === JOB_FILTER);
  if (wanted.length === 0) {
    console.error(`No declaration named "${JOB_FILTER}". Known: ${Object.keys(JOBS).join(", ")}`);
    process.exitCode = 1;
    return;
  }

  console.log(APPLY ? "APPLY — changes will be written\n" : "DRY RUN — nothing will be changed\n");

  // One list call covers every declaration, which is the cheapest way to answer "does it exist".
  const listed = await api(key, "/jobs");
  const live = Array.isArray(listed.jobs) ? listed.jobs : [];

  for (const [name, spec] of wanted) {
    const url = `${spec.base ?? PROD}${spec.path}`;
    // Matched on URL, never on title: a title is cosmetic and gets edited in the web UI, while the
    // URL is what actually determines which route runs. Two jobs on one URL is the duplicate this
    // avoids creating.
    const existing = live.find((job) => String(job.url ?? "").trim() === url);
    const plan = planJobAction(spec, existing, { apply: APPLY });
    const adoptedNote = spec.adopted ? ` [adopted job ${spec.adopted.jobId} — reported, never written]` : "";

    if (!existing) {
      console.log(`${name}: MISSING — no job on ${url}${adoptedNote}`);
      if (spec.adopted) continue;
      console.log(`  would create: ${describeSchedule(spec.schedule)}`);
      if (plan.write !== "create") continue;
      await assertBearerCurrent(key, authHeader);
      const created = await api(key, "/jobs", {
        body: JSON.stringify({
          job: {
            // A row declared `enabled: false` is created switched off whatever the flags say, so the
            // auto-arm on merge can create a job for a service that does not exist yet without it firing.
            enabled: !HOLD && spec.enabled !== false,
            // The bearer the route's assertCronAuthorized will check on every fire. Without it the
            // job runs perfectly and Phoenix answers 401 every night.
            extendedData: { headers: { Authorization: authHeader } },
            requestMethod: 0,
            requestTimeout: spec.requestTimeout,
            saveResponses: true,
            schedule: { ...spec.schedule, expiresAt: 0, timezone: TZ },
            title: spec.title,
            url,
          },
        }),
        method: "PUT",
      });
      const jobId = created.jobId ?? created.id;
      console.log(`  CREATED jobId=${jobId}`);
      // Read back rather than trusting the write. A job that reports created but sits disabled, or
      // on the wrong timezone, is indistinguishable from a healthy one until the night it does not
      // run — and by then nobody connects the two.
      const readBack = await api(key, `/jobs/${jobId}`);
      const j = readBack.jobDetails ?? readBack.job ?? {};
      const auth = j.extendedData?.headers?.Authorization;
      console.log(
        `  read back: enabled=${j.enabled} tz=${j.schedule?.timezone} ` +
          `at=${describeSchedule(j.schedule ?? {})} url=${j.url}`,
      );
      // Stated separately because a job missing ONLY its header looks completely healthy here and
      // in the web UI, and fails with a 401 nobody reads.
      console.log(`  auth header: ${auth ? `present, length ${String(auth).length}` : "MISSING — this job will 401"}`);
      if (HOLD) {
        console.log(`  HELD — created disabled, so it fires nothing yet. Re-run without --hold to arm it.`);
      }
      continue;
    }

    if (plan.status === "ok") {
      console.log(`${name}: OK — jobId=${existing.jobId} ${describeSchedule(existing.schedule ?? {})}${adoptedNote}`);
      continue;
    }

    console.log(`${name}: DRIFT — jobId=${existing.jobId}: ${plan.drift.join("; ")}${adoptedNote}`);
    if (plan.write !== "patch") continue;
    await api(key, `/jobs/${existing.jobId}`, {
      body: JSON.stringify({
        job: { enabled: spec.enabled ?? true, schedule: { ...spec.schedule, expiresAt: 0, timezone: TZ } },
      }),
      method: "PATCH",
    });
    console.log(`  PATCHED jobId=${existing.jobId}`);
  }

  console.log(`\n${requestCount} API request(s) used of the 100/day account budget.`);
}

// Runs only as a command, so the tests can import JOBS and planJobAction without calling the API.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(String(error?.message ?? error));
    process.exitCode = 1;
  });
}
