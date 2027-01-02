import {
  DAILY_FAN_OUT_SLUG,
  DAILY_JOB_GRACE_SECONDS,
  DAILY_JOBS,
  dailyJobCronExpression,
  dailyJobHeartbeatSlug,
  dailyJobsSplitIsOn,
} from "@/lib/scheduled-jobs/daily-jobs";

/**
 * Every scheduled job this system expects to hear from, and how late it may be before that
 * silence means something.
 *
 * WHY THIS IS DUPLICATED FROM THE DOC TABLE, AND WHY THAT IS SAFE.
 * `docs/observability.md` holds the same rows and is the source of truth for
 * `scripts/healthchecks-sync.mjs`, which pushes schedules to Healthchecks.io. That table cannot be
 * the runtime source as well: this module runs inside the deployed Next.js server, and a Next
 * standalone build traces imported FILES — it does not copy `docs/`. Reading the markdown at
 * runtime would work locally, pass every test, and then throw on Railway.
 *
 * So the declarations live here in TypeScript, and `tests/job-heartbeat-register.test.ts` asserts
 * — in the required CI `validate` job — that this list and the doc table agree slug for slug,
 * schedule for schedule, grace for grace. There is one truth; it is simply checked rather than
 * shared. A row added to one and not the other turns the PR red.
 *
 * GRACE IS "HOW LATE IS STILL NORMAL", NOT "HOW LONG THE JOB TAKES". It absorbs a scheduler that
 * fires a few minutes late, a queue that backs up, a container that restarts. Set it too tight and
 * the register cries wolf; set it too loose and a dead job stays quiet for hours. The values here
 * are the ones already proven on Healthchecks, unchanged.
 */

export type JobScheduleDeclaration = {
  /** The dead-man's-switch slug — identical to the Healthchecks slug for the same job. */
  slug: string;
  /**
   * `cron` jobs fire on a 5-field Africa/Cairo expression. `simple` jobs are pinged by the
   * in-process poller on a plain interval and have no expression to give.
   */
  kind: "cron" | "simple";
  /** Present on `cron` declarations only. Africa/Cairo, always — see the timezone note below. */
  schedule?: string;
  /** Present on `simple` declarations only. Seconds between expected pings. */
  periodSeconds?: number;
  /** How late a ping may be, in seconds, before the job counts as stranded. */
  graceSeconds: number;
  /**
   * When this system started watching this job, as an ISO instant — set ONLY on a declaration that
   * was RESTORED after being stood down, never on a new one.
   *
   * 🔴 WHY IT EXISTS, AND THE ALARM IT ENDS. The heartbeat row outlives the declaration: taking a
   * slug out of this list stops it being judged but leaves its `job_heartbeats` row, whose
   * `first_seen_at` still points at the ORIGINAL declaration. Put the slug back and the sweep judges
   * the restored job against the fires in between — fires that had no cron job behind them and that
   * it can never have reported — so `hadAChanceToRun` is true, there is no success, and it reads as
   * STRANDED on the first sweep after the restore: an alarm to every Super Admin every 15 minutes
   * about a job that is scheduled correctly and has simply not come round yet.
   *
   * Not hypothetical. `phoenix-crm-daily-digest` was built on 2026-09-26, stood down the next evening
   * before a single message had been sent, and restored at 00:42 Cairo on 2026-09-28. Its row still
   * read 2026-09-26, so the 06:55 of the 27th — a morning on which no cron job existed — counted
   * against it, and the strand alarm ran from 08:55 that morning until the row was re-armed by hand.
   *
   * The floor is a FIXED instant, deliberately: it moves the baseline once, to a date a human wrote
   * down, so it can never widen into a rolling window that hides a job which has genuinely never
   * worked. A value that cannot be parsed, or one in the future, is reported as MISDECLARED rather
   * than quietly ignored — either would otherwise blind the sweep for this job for good.
   */
  watchingSince?: string;
};

/**
 * TIMEZONE. Every expression here is Africa/Cairo local, because cron-job.org — which fires almost
 * all of them — is configured in Africa/Cairo. Evaluating one as UTC puts its expected-fire window
 * two to three hours off the real one and shifts it again at every Egyptian DST change, so a
 * perfectly healthy job reads as stranded.
 */
export const JOB_SCHEDULE_TIMEZONE = "Africa/Cairo" as const;

const MINUTE = 60;
const HOUR = 60 * MINUTE;

/**
 * THE MORNING JOBS, DECLARED BY WHERE THEY RUN TODAY (owner, 13 Nov 2026 — enterprise audit F-HR-012 /
 * REC-049, shipped behind the `PHOENIX_DAILY_JOBS_SPLIT` switch).
 *
 * Switch OFF (what ships): the old 06:36 fan-out still runs all thirty jobs at once, so ONE slug,
 * `phoenix-notify-daily`, is declared, exactly as before.
 *
 * Switch ON: each job runs from its own cron-job.org entry, so each is declared from the one list of
 * them (src/lib/scheduled-jobs/daily-jobs.ts): its own slug `phoenix-daily-<job>`, its own Cairo
 * minute between 06:36 and 07:32, and the hour of grace the bundle had. 🔴 Each must match its
 * scripts/cronjob-sync.mjs entry and its docs/observability.md row exactly.
 *
 * 🔴 WHY THE PER-JOB SLUGS ARE NOT DECLARED (OR PINGED) WHILE THE SWITCH IS OFF. The sweep counts a
 * job as on time only when it succeeded at or after ITS OWN fire minute. If the fan-out reported for
 * every job at 06:37, the job due at 07:32 would read as stranded every morning the moment its
 * declaration went live, page every Super Admin and be re-fired — a second run of a morning job. So
 * while the switch is off the per-job slugs have no declaration and no heartbeat row. At the switch
 * they have no row, read as "awaiting first run" (never an alert), and the sweep starts watching each
 * one from the moment it creates its row. NO watchingSince on them: that field is only for a RESTORED
 * declaration, and a value in the future counts as misdeclared, which alerts.
 */
export function dailyJobSchedulesFor(splitOn: boolean): JobScheduleDeclaration[] {
  if (!splitOn) {
    return [{ slug: DAILY_FAN_OUT_SLUG, kind: "cron", schedule: "36 6 * * *", graceSeconds: DAILY_JOB_GRACE_SECONDS }];
  }
  return DAILY_JOBS.map(
    (job): JobScheduleDeclaration => ({
      slug: dailyJobHeartbeatSlug(job.key),
      kind: "cron",
      schedule: dailyJobCronExpression(job),
      graceSeconds: DAILY_JOB_GRACE_SECONDS,
    }),
  );
}

const OTHER_JOB_SCHEDULES: readonly JobScheduleDeclaration[] = [
  // The production planner's two sweeps, on minutes nothing else in the account uses (06:07 and
  // 06:11), so a missed heartbeat names one job. Both are gated by their own pair of settings
  // switches and do nothing until the owner arms them — but the SWEEP still has to run, which is
  // what these watch: silence here means the job stopped, not that it was switched off.
  { slug: "phoenix-production-planning-fx", kind: "cron", schedule: "7 6 * * *", graceSeconds: 2 * HOUR },
  { slug: "phoenix-production-planning-reorder", kind: "cron", schedule: "11 6 * * *", graceSeconds: 2 * HOUR },
  { slug: "phoenix-marketing-field-capture-nudge", kind: "cron", schedule: "50 6 * * *", graceSeconds: 1 * HOUR },
  { slug: "phoenix-marketing-list-check", kind: "cron", schedule: "37 * * * *", graceSeconds: 1 * HOUR },
  { slug: "phoenix-marketing-invoice-overdue-nudge", kind: "cron", schedule: "5 7 * * *", graceSeconds: 1 * HOUR },
  { slug: "phoenix-distributor-upload-overdue-nudge", kind: "cron", schedule: "20 7 * * *", graceSeconds: 1 * HOUR },
  // Every quarter hour, not daily, and that is the point. A held mapping change means the map is
  // refusing that write until somebody decides, so the gap between the hold and the message is a
  // window in which an import quietly under-applies. The sweep is one indexed query that usually
  // returns nothing, so the cost of running it 96 times a day is far below the cost of a held
  // change nobody hears about until tomorrow. Grace is an hour: a couple of missed runs are not
  // worth waking anyone for, a whole hour of silence is.
  // On :05 rather than the :00 quarters, because job-heartbeat-sweep already holds those and a red
  // execution should name one job unambiguously. This expression must match the cron-job.org
  // declaration in scripts/cronjob-sync.mjs exactly, or the heartbeat assessment judges a job that
  // is firing perfectly well to be late.
  { slug: "phoenix-mapping-guard-notify", kind: "cron", schedule: "5,20,35,50 * * * *", graceSeconds: 1 * HOUR },
  // Every ten minutes, on :03 — the one-hour reminder before an interview has a ten-minute window to
  // land in, so a slower clock would skip interviews. Off every other job's minutes so a red execution
  // names one job. Must match scripts/cronjob-sync.mjs exactly.
  { slug: "phoenix-interview-reminders", kind: "cron", schedule: "3,13,23,33,43,53 * * * *", graceSeconds: 1 * HOUR },
  // Hourly on :27 (owner, 2026-10-16: "I don't want manual work in the recruitment"): opens a
  // requisition for every empty seat and closes as Filled the ones whose seat is filled. On :27,
  // a minute no other job holds. Must match scripts/cronjob-sync.mjs exactly, and lands in the SAME
  // sitting as its cron job. NO watchingSince: a new declaration, never a restored one.
  { slug: "phoenix-recruitment-requisition-autopilot", kind: "cron", schedule: "27 * * * *", graceSeconds: 2 * HOUR },
  // Hourly on :09 (enterprise audit 2026-11-13, REC-027): the hire hand-off reconciler retries the
  // follow-up steps a hiring door left failed. Silent when clean. On :09, a minute no other hourly
  // job holds. Must match scripts/cronjob-sync.mjs. NO watchingSince: a new declaration.
  { slug: "phoenix-hire-handoff-reconcile", kind: "cron", schedule: "9 * * * *", graceSeconds: 2 * HOUR },
  // Hourly on :41 (owner, 2026-10-16: a manager's CV folder keeps notifying until its CV is opened).
  // The route sends only between 08:00 and 21:59 Cairo and still pings its heartbeat at night, so the
  // check stays a straight hourly one. On :41, a minute no other job holds. Must match
  // scripts/cronjob-sync.mjs exactly, and lands in the SAME sitting as its cron job. NO watchingSince:
  // a new declaration, never a restored one.
  { slug: "phoenix-recruitment-manager-cv-reminders", kind: "cron", schedule: "41 * * * *", graceSeconds: 2 * HOUR },
  // 03:29 Cairo, daily (owner, 2026-10-20: rejections leave the tabs for the archive after 30 days —
  // never deleted, still searchable, one click back). A minute no other job holds. Must match
  // scripts/cronjob-sync.mjs exactly. NO watchingSince: a new declaration.
  { slug: "phoenix-recruitment-archive-rejections", kind: "cron", schedule: "29 3 * * *", graceSeconds: 2 * HOUR },
  // Every 30 minutes on :01 and :31 (owner, 2026-10-20: the in-window WhatsApp re-ask "stays off
  // until you switch it on"). The route returns at once while ats_recruitment_settings says off, and
  // still pings its heartbeat, so the check stays a straight half-hourly one. :01 and :31 are odd
  // minutes no other job holds (*/2 takes every even one). Must match scripts/cronjob-sync.mjs
  // exactly, and lands in the SAME sitting as its cron job. NO watchingSince: a new declaration.
  { slug: "phoenix-recruitment-whatsapp-reask", kind: "cron", schedule: "1,31 * * * *", graceSeconds: 1 * HOUR },
  // Five ticks at 10:xx Cairo, every day (owner, 3 Nov 2026: the WhatsApp reminder to a slow approver). The route sends
  // nothing on a Friday or Saturday and nothing until its three locks open, and still pings, so the check stays a straight
  // daily one. Must match scripts/cronjob-sync.mjs exactly, and lands in the SAME sitting as its cron job.
  { slug: "phoenix-approval-whatsapp-reminders", kind: "cron", schedule: "9,11,17,29,47 10 * * *", graceSeconds: 2 * HOUR },
  // 02:47 Cairo nightly (owner, 2026-11-03): the Sales -> Marketing pharmacy-code sync, until now run only
  // by hand. A minute no other job holds. Must match scripts/cronjob-sync.mjs exactly, in the SAME sitting.
  // NO watchingSince: a new declaration.
  { slug: "phoenix-marketing-pharmacy-code-sync", kind: "cron", schedule: "47 2 * * *", graceSeconds: 2 * HOUR },
  // 03:17 Cairo, every night, on the worker (owner, 24 Dec 2026: the pharmacy register). A minute no other job holds.
  // NO watchingSince: a new declaration.
  { slug: "phoenix-pharmacy-register", kind: "cron", schedule: "17 3 * * *", graceSeconds: 2 * HOUR },
  // 10:57 Cairo, every day (owner, 2026-11-03: the nightly code backup, read from Drive). Under the period.
  { slug: "phoenix-code-backup-verify", kind: "cron", schedule: "57 10 * * *", graceSeconds: 2 * HOUR },
  // The same 10:57 call (integration audit, 13 Nov 2026): /api/cron/code-backup-verify reads the database
  // backup's folder too and reports it under this slug, so each backup has its own alarm and its own
  // detail. It has no scheduler job of its own: the code backup's fires both. NO watchingSince: a new declaration.
  { slug: "phoenix-db-backup-verify", kind: "cron", schedule: "57 10 * * *", graceSeconds: 2 * HOUR },
  // 10:37 Cairo, every day including Friday (owner, 2026-11-03: the HR handset's 14-day reminder). Under
  // seven days it says nothing and still reports, so a quiet run is correct. A minute no other job holds.
  // Must match scripts/cronjob-sync.mjs exactly, in the SAME sitting. NO watchingSince: a new declaration.
  { slug: "phoenix-whatsapp-handset-reminder", kind: "cron", schedule: "37 10 * * *", graceSeconds: 2 * HOUR },
  // Hourly on :21 (owner, 2026-11-03): when each check on GitHub last succeeded. The grace is under the
  // hour, so one missed fire stays quiet only if the next one lands. Must match scripts/cronjob-sync.mjs
  // exactly, in the SAME sitting. NO watchingSince: a new declaration.
  { slug: "phoenix-github-workflow-watch", kind: "cron", schedule: "21 * * * *", graceSeconds: 30 * MINUTE },
  // Hourly: has a tablet held by a rep gone quiet. Reads the Headwind device list only (owner, 2026-11-03).
  // Armed on merge by cron-autoarm.yml, in-house only. NO watchingSince: a new declaration.
  { slug: "phoenix-tablet-fleet-watch", kind: "cron", schedule: "11 * * * *", graceSeconds: 30 * MINUTE },
  // Hourly on :23, ON THE WORKER (owner, 14 Dec 2026): copies the evidence files Cloudflare R2 lacks. A run
  // takes up to five minutes. Must match scripts/cronjob-sync.mjs exactly. NO watchingSince: a new declaration.
  { slug: "phoenix-evidence-offsite-copy", kind: "cron", schedule: "23 * * * *", graceSeconds: 30 * MINUTE },
  // Hourly on :51 (owner, 6 Dec 2026): the Phoenix Support digest. Each fire decides by Cairo's clock
  // whether this is one of the hours the Super Admin set, or the hour the night ends; every other hour it
  // does nothing and still reports, so a stopped job and a quiet hour never look alike. Must match
  // scripts/cronjob-sync.mjs exactly, and lands in the SAME sitting as its cron job. NO watchingSince:
  // a new declaration, never a restored one.
  { slug: "phoenix-support-digest", kind: "cron", schedule: "51 * * * *", graceSeconds: 30 * MINUTE },
  // Five times an hour (owner, 6 Dec 2026 — Phoenix Support Phase 3): the watch behind everything the
  // support bot starts itself. Every fire looks for a screen failing for several people and proposes an
  // outage notice to the Super Admin; the first fire of each Cairo hour also does the reminders, the new
  // joiner's guide pages and, on its day, the weekly report. A fire with nothing to do still reports.
  // Must match scripts/cronjob-sync.mjs exactly, and lands in the SAME sitting as its cron job. NO
  // watchingSince: a new declaration, never a restored one.
  { slug: "phoenix-support-watch", kind: "cron", schedule: "7,17,29,47 * * * *", graceSeconds: 1 * HOUR },
  // 06:55 Cairo, every day — before the field day starts, and on :55 so a red execution names one
  // job. Daily rather than field-days-only: the job runs on a Friday too and simply finds the
  // Thursday before, which is what keeps its heartbeat a straight daily one. Must match
  // scripts/cronjob-sync.mjs exactly, or the heartbeat judges a job that fires perfectly to be late.
  // 🔴 RESTORED 2026-09-28 — the owner asked for the digest back, in his own words: "i want it in
  // app or telegram only". He had stood it down the evening before ("donot create this digest i
  // donot want it") and nothing had ever been sent, so there is nothing in the field to undo.
  // The channel condition he attached was already how it was built: `deliver` asks for
  // ["in_app", "telegram"] and the module guard strips email whatever any caller asks for.
  //
  // 🔴 THIS LINE AND THE CRON JOB LAND IN THE SAME SITTING, NEVER ONE WITHOUT THE OTHER. A
  // declaration with no job behind it is read by the heartbeat sweep as a job that has STOPPED:
  // once one 06:55 passes, `hadAChanceToRun` is true, it has never reported a success, and it goes
  // STRANDED — an in-app, Telegram and push alarm to every Super Admin, every sweep, for ever,
  // about a job nobody created. Merging this without running the cron-job.org sync IS that alarm.
  //
  // `watchingSince` is the restore instant, and it is what stops the SAME alarm arriving for the
  // stand-down window: the row survived it still reading 2026-09-26, so the 06:55 of the 27th — a
  // morning with no cron job behind it — counted against this job until the baseline was re-armed.
  // Read the field's own note before changing or removing this date.
  {
    slug: "phoenix-crm-daily-digest",
    kind: "cron",
    schedule: "55 6 * * *",
    graceSeconds: 2 * HOUR,
    watchingSince: "2026-09-27T21:42:07Z",
  },
  { slug: "phoenix-crm-integrity-sweep", kind: "cron", schedule: "35 3 * * *", graceSeconds: 3 * HOUR },
  // 12:57 and 17:57 Cairo, every day (owner, 2026-10-02): the "your coming week is not sent" reminder.
  // Daily rather than due-days-only, so the heartbeat stays a plain daily one — on a day with nothing
  // due it reads nothing and sends nothing. On :57 so a red execution names one job. Must match
  // scripts/cronjob-sync.mjs exactly, and lands in the SAME sitting as its cron job (see the digest's note above).
  { slug: "phoenix-crm-plan-reminder", kind: "cron", schedule: "57 12,17 * * *", graceSeconds: 2 * HOUR },
  // 09:57 Cairo, every day (owner, 2026-10-02): the nudge to a district manager or the SFE Manager with
  // a list request, an off-plan visit or a request to edit a week waiting on him for more than a day.
  // A morning with nothing overdue sends nothing and still reports. On :57 at 9, a minute no other job
  // holds. Must match scripts/cronjob-sync.mjs exactly, and lands in the SAME sitting as its cron job.
  { slug: "phoenix-crm-approval-nudge", kind: "cron", schedule: "57 9 * * *", graceSeconds: 2 * HOUR },
  // Hourly on :49 (owner, 2026-10-05): the batched routine-visit rollup to the NSM and the SFE
  // Managers. On :49, an odd minute no other hourly job holds. Must match scripts/cronjob-sync.mjs
  // exactly, and lands in the SAME sitting as its cron job (see the digest's note above).
  // 04:17 Cairo nightly (owner, 2026-10-05): Phoenix Ranks rebuilds every window holding yesterday.
  // Must match scripts/cronjob-sync.mjs exactly, and lands in the SAME sitting as its cron job.
  { slug: "phoenix-rep-ranks", kind: "cron", schedule: "17 4 * * *", graceSeconds: 3 * HOUR },
  // 08:33 Cairo, every morning (owner, 28 Dec 2026): the days the Daily Deductions checks list and HR has not decided,
  // worked out once for Fino. Must match scripts/cronjob-sync.mjs exactly.
  { slug: "phoenix-deductions-found-days", kind: "cron", schedule: "33 8 * * *", graceSeconds: 2 * HOUR },
  { slug: "phoenix-crm-visit-rollup", kind: "cron", schedule: "49 * * * *", graceSeconds: 1 * HOUR },
  // 07:00 Cairo on Thursday (owner, 2026-10-07): the weekly visit-fraud scan, reporting the completed
  // Sat–Wed working week to the Super Admin and the SFE Managers. Weekly, so the heartbeat judges one
  // fire a week — on :00 of an hour no other job holds, and on wday 4 (Thursday) so a red execution
  // names one job. Must match scripts/cronjob-sync.mjs exactly, and lands in the SAME sitting as its
  // cron job (see the digest's note above). NO watchingSince: this is a NEW declaration, never a
  // restored one, so there is no stand-down window to exempt — only a restored job carries that date.
  { slug: "phoenix-crm-fraud-scan", kind: "cron", schedule: "0 7 * * 4", graceSeconds: 2 * HOUR },
  // 08:09 Cairo on Saturday (owner, 2026-10-08): the employee's own unexplained-day notice for the
  // completed Sat-Thu week. Weekly, so the heartbeat judges one fire a week. A week with no gap sends
  // nothing, which is why the switch matters here more than usual: silence is the EXPECTED outcome of a
  // healthy week, so without a heartbeat a stopped job and a clean week read identically. Must match
  // scripts/cronjob-sync.mjs exactly. NO watchingSince: this is a NEW declaration, never a restored
  // one, so there is no stand-down window to exempt.
  { slug: "private-calendar-gap-notice", kind: "cron", schedule: "9 8 * * 6", graceSeconds: 2 * HOUR },
  // 09:37 Cairo on Saturday (owner, 9 Dec 2026): Rep Development's weekly list of the steps waiting on
  // each District Manager and on the HR / L&D signature. Weekly, so the heartbeat judges one fire a
  // week. A week with nothing waiting, or with the list switched off in its Settings tab, sends
  // nothing and still reports, so a stopped job and a quiet week never read alike. Must match
  // scripts/cronjob-sync.mjs exactly, and lands in the SAME sitting as its cron job.
  { slug: "rep-development-weekly-list", kind: "cron", schedule: "37 9 * * 6", graceSeconds: 2 * HOUR },
  // 09:41 Cairo on Sunday (owner, 15 Dec 2026): is every open job on the satopharma.com careers page on
  // Google. Weekly, so the heartbeat judges one fire a week. A week with every page listed, or with no
  // Google key set, tells nobody and still reports, so a stopped job and a quiet week never read alike.
  // Must match scripts/cronjob-sync.mjs exactly, in the SAME sitting. NO watchingSince: a new declaration.
  { slug: "phoenix-search-console-index-watch", kind: "cron", schedule: "41 9 * * 0", graceSeconds: 2 * HOUR },
  // 08:53 Cairo on Sunday (owner, 22 Dec 2026): the week's read of ClinicalTrials.gov for the Clinical Trials
  // screen. A red means a product could not be read, so its trials are a week old. Matches
  // scripts/cronjob-sync.mjs exactly.
  { slug: "phoenix-clinical-trials-refresh", kind: "cron", schedule: "53 8 * * 0", graceSeconds: 2 * HOUR },
  // 08:10 and 16:10 Cairo (owner, 24 Dec 2026): the Drug Authority's notices and the medicine news, for Market Watch.
  // A red means one of the two could not be read; the next run goes on from where this one stopped. Matches
  // scripts/cronjob-sync.mjs exactly.
  { slug: "phoenix-market-watch", kind: "cron", schedule: "10 8,16 * * *", graceSeconds: 2 * HOUR },
  // 09:13 Cairo daily (owner, 23 Dec 2026): what petrol costs, for the per-km rate on Outstation Policy. A red
  // means no price both pages agree on for three days, or a new price nobody was told of. Matches
  // scripts/cronjob-sync.mjs exactly.
  { slug: "phoenix-fuel-price-watch", kind: "cron", schedule: "13 9 * * *", graceSeconds: 2 * HOUR },
  // 09:29 Cairo on Sunday (owner, 26 Dec 2026): has anybody registered a web address spelled almost like
  // satopharma.com, and when does satopharma.com itself run out. A red means the name services or the registry did
  // not answer, so the week was not looked at. Matches scripts/cronjob-sync.mjs exactly.
  { slug: "phoenix-lookalike-domains", kind: "cron", schedule: "29 9 * * 0", graceSeconds: 2 * HOUR },
  { slug: "phoenix-retention-risk-sweep", kind: "cron", schedule: "40 7 * * *", graceSeconds: 1 * HOUR },
  // Day 25 only. The pre-payroll half of the same feature: Part 1 pays at the start of the month,
  // so the 25th leaves several working days to check on someone before any money moves. The other
  // half fires from the payroll wizard itself when Part 1 is confirmed (see confirmPart1).
  { slug: "phoenix-retention-risk-pre-payroll", kind: "cron", schedule: "45 7 25 * *", graceSeconds: 2 * HOUR },
  { slug: "phoenix-mailbox-offboarding-sweep", kind: "cron", schedule: "15 8 * * *", graceSeconds: 1 * HOUR },
  // The two Turbify mailbox robots on the robot service (audit REC-075), five minutes after the sweep
  // above. Declared on 14 Nov 2026, in the change that armed its cron-job.org job: a declared job that
  // cannot report is paged as stranded, so it was left out until the service existed. In-house only.
  { slug: "phoenix-mailbox-robots", kind: "cron", schedule: "20 8 * * *", graceSeconds: 1 * HOUR },
  { slug: "phoenix-process-notifications", kind: "cron", schedule: "*/5 * * * *", graceSeconds: 10 * MINUTE },
  { slug: "phoenix-background-jobs", kind: "cron", schedule: "0 3 * * 5", graceSeconds: 2 * HOUR },
  { slug: "phoenix-inbound-intake", kind: "cron", schedule: "*/2 * * * *", graceSeconds: 10 * MINUTE },
  // 🔴 20 MINUTES, NOT 10 — TWO MISSED FIRES, BECAUSE AT 10 ONE WAS ENOUGH TO ALARM. Measured
  // 2026-10-15 over this check's whole history: 24 outages, and 12 of them lasted 9.8-10.0 minutes,
  // which is the signature of recovering on the very NEXT scheduled fire. A grace equal to the
  // interval makes a single skipped run a page, and this job skipping one run costs nothing — the
  // next one reads the same mailbox. Widening to 20 would have silenced 11 of the 11 alerts in the
  // last 30 days and still caught both real outages (40 minutes and 8 hours). Never put it back to
  // one interval; see the grace note in this file's header.
  { slug: "phoenix-recruitment-email-intake", kind: "cron", schedule: "4-59/10 * * * *", graceSeconds: 20 * MINUTE },
  // Every 30 minutes at :09 and :39 (10 Dec 2026): starts deploy-drift-check.yml on GitHub, whose own
  // schedule GitHub honoured 53 times in 20 days. One hour of grace, so one skipped fire stays quiet.
  // Must match scripts/cronjob-sync.mjs exactly. In-house only. NO watchingSince: a new declaration.
  { slug: "phoenix-run-deploy-drift-check", kind: "cron", schedule: "9,39 * * * *", graceSeconds: 1 * HOUR },
  { slug: "phoenix-run-synthetic-journeys", kind: "cron", schedule: "17 5,8,11,14,17,20 * * *", graceSeconds: 2 * HOUR },
  { slug: "phoenix-direct-orders-rotate-sheet-token", kind: "cron", schedule: "23 3 * * 5", graceSeconds: 2 * HOUR },
  { slug: "phoenix-marketing-requests-rotate-sheet-token", kind: "cron", schedule: "43 3 * * 5", graceSeconds: 2 * HOUR },
  { slug: "phoenix-cv-lifecycle-rotate-sheet-token", kind: "cron", schedule: "3 4 * * 5", graceSeconds: 2 * HOUR },
  { slug: "phoenix-brevo-keepalive", kind: "cron", schedule: "9 4 1 * *", graceSeconds: 12 * HOUR },
  { slug: "phoenix-direct-orders-expire-held", kind: "cron", schedule: "17 2 * * *", graceSeconds: 2 * HOUR },
  { slug: "phoenix-direct-orders-probation", kind: "cron", schedule: "27 2 * * *", graceSeconds: 2 * HOUR },
  { slug: "phoenix-db-health-snapshot", kind: "cron", schedule: "17 */6 * * *", graceSeconds: 2 * HOUR },
  { slug: "phoenix-territory-restamp", kind: "cron", schedule: "20 3 * * *", graceSeconds: 2 * HOUR },
  // Every twenty minutes, on :19/:39/:59 — three minutes no other job in the account holds, so a red
  // execution names one job. Frequent BECAUSE a brick move applies to the mapping immediately and to
  // the TOTALS only once its queued sales files are rebuilt: the gap between the two is a window in
  // which every screen shows pre-move figures with nothing saying so. The قوص and أبنود moves of
  // 2026-10-12 sat in that window for a full day. At rest it is one indexed count, so the cost of
  // firing 72 times a day is far below the cost of a move nobody notices has half-landed.
  // Grace is an hour: a couple of missed fires are not worth waking anyone for, an hour of silence is.
  // Must match scripts/cronjob-sync.mjs exactly, or the heartbeat judges a job that fires perfectly
  // well to be late. NO watchingSince: this is a NEW declaration, never a restored one, so there is
  // no stand-down window to exempt — only a restored job carries that date.
  { slug: "phoenix-brick-move-drain", kind: "cron", schedule: "19,39,59 * * * *", graceSeconds: 1 * HOUR },
  // Satoslim online orders (owner, 6 Dec 2026): every two minutes (an even minute, so never 09:57, the
  // approval nudge's minute), because Easy Orders has no "list orders" call and
  // allows 40 requests a minute — each run reads at most 30 order numbers (new orders, then the history
  // backwards), and the buyer's WhatsApp confirmation rides the same run. Grace 30 minutes: a few missed
  // minutes only delay; half an hour of silence means new orders are not arriving. NEW declaration.
  { slug: "phoenix-satoslim-orders-sync", kind: "cron", schedule: "*/2 * * * *", graceSeconds: 30 * 60 },
  // The Satoslim daily email (owner, 6 Dec 2026: "09:00, yesterday's orders"; 10 Dec 2026: "sent at 8:30 a.m.").
  { slug: "phoenix-satoslim-daily-report", kind: "cron", schedule: "30 8 * * *", graceSeconds: 2 * HOUR },
  // The daily reminder to upload the Satoslim returns (owner, 22 Dec 2026: every day at 11 AM). In-house only. NEW declaration.
  { slug: "phoenix-satoslim-returns-reminder", kind: "cron", schedule: "0 11 * * *", graceSeconds: 2 * HOUR },
  // The training reminders of the first month (owner, 27 Dec 2026): 10:06, 14:06 and 18:06, every day. In-house only. NEW declaration.
  { slug: "phoenix-training-reminders", kind: "cron", schedule: "6 10,14,18 * * *", graceSeconds: 2 * HOUR },
  // Satoslim on Meta — the hourly "Meta account health" read (owner, 7 Dec 2026): each ad account's status, the ads
  // Meta rejected and the follower counts, with a Telegram to the Super Admin only when something changed. Every
  // hour at :57 except 09:57, which the approval nudge holds alone. Grace three hours: one missed hour only delays
  // an alert; three means the watch has stopped. In-house only. NEW declaration.
  { slug: "phoenix-satoslim-meta-health", kind: "cron", schedule: "57 0-8,10-23 * * *", graceSeconds: 3 * HOUR },
  // Satoslim's ads — the hourly read of what each Meta and TikTok campaign spent (owner, 22 Dec 2026), for the cost of each confirmed
  // order on the dashboard. Each run reads the last ten days again, so a missed hour loses nothing; grace three hours,
  // the age at which the dashboard itself calls the reading old. In-house only. NEW declaration.
  { slug: "phoenix-satoslim-ad-spend", kind: "cron", schedule: "25 * * * *", graceSeconds: 3 * HOUR },
  // The Satoslim reorder reminder (owner, 31 Dec 2026): hourly at :52, 10:52 to 20:52 Cairo, because nobody is messaged at
  // night. Off by default: a run with the switch off sends nothing and is green. Grace three hours: a buyer is due for five
  // days, so a missed hour loses nobody. In-house only. NEW declaration.
  { slug: "phoenix-satoslim-reorder-reminder", kind: "cron", schedule: "52 10-20 * * *", graceSeconds: 3 * HOUR },
  // The private replies to Satoslim's Facebook and Instagram comments (owner, 22 Dec 2026): every five minutes, on
  // minutes ending 3 and 8, so never 09:57. Off by default: a run with the switch off reads nothing and is green.
  // Must match scripts/cronjob-sync.mjs exactly. In-house only. NEW declaration.
  { slug: "phoenix-satoslim-comment-replies", kind: "cron", schedule: "3,8,13,18,23,28,33,38,43,48,53,58 * * * *", graceSeconds: 1 * HOUR },
  { slug: "phoenix-reconciliation-check", kind: "cron", schedule: "40 4 * * *", graceSeconds: 2 * HOUR },
  // The weekly attendance review's clock (REC-049, 19 Nov 2026). On cron-job.org since 10 Dec 2026
  // (scripts/cronjob-sync.mjs `attendance-weekly-digest`, Africa/Cairo, so no summer shift): until then a
  // GitHub Actions `schedule:` fired it 0.3 to 16.3 hours late, and the three hours of grace it was given
  // here still paged it stranded. One hour now, like the other cron-job.org jobs. In-house only.
  { slug: "phoenix-attendance-weekly-digest", kind: "cron", schedule: "23 5,12 * * *", graceSeconds: 1 * HOUR },
  // The nightly System Audit sweep (src/lib/system-audit/sweep.ts): every detector one at a time, the
  // verifier, then the one daily message. 04:57 Cairo, seventeen minutes after the integrity checks
  // above have written their findings, on a minute nothing else in the account holds. Must match
  // scripts/cronjob-sync.mjs exactly. In-house only — the Healthchecks project has no slot left.
  { slug: "phoenix-system-audit-sweep", kind: "cron", schedule: "57 4 * * *", graceSeconds: 2 * HOUR },
  { slug: "phoenix-expense-claims-refresh", kind: "cron", schedule: "51 * * * *", graceSeconds: 1 * HOUR },
  { slug: "phoenix-recruitment-cv-digest", kind: "cron", schedule: "47 0,6,12,18 * * *", graceSeconds: 1 * HOUR },
  // 🔴 PINGED FROM INSIDE THE DATABASE, NOT BY CRON-JOB.ORG. The pg_cron job
  // `crm-agent-crm-ids-reconcile` is the only thing keeping the departed-agent CRM id cache current,
  // and the door never falls back to the live read, so a stopped job froze the cache silently.
  // `crm_agent_crm_ids_reconcile_run()` records success after each run
  // (20261023220000_crm_agent_crm_ids_reconcile_heartbeat.sql). Hourly at minute 7 since the 2026-10-25
  // load audit (20261026000000): every 15 minutes it was the second-heaviest statement on the database.
  // The grace is two hours so an on-time run never reads late. pg_cron fires in UTC; Cairo's whole-hour
  // offset leaves minute 7 the same instant. NO watchingSince: a new declaration.
  { slug: "phoenix-crm-agent-crm-ids-reconcile", kind: "cron", schedule: "7 * * * *", graceSeconds: 2 * HOUR },
  // The other six pg_cron jobs, wired the same way by 20261023223000_pg_cron_jobs_report_heartbeats.sql
  // (owner's "Watch all six", 2026-10-23). Each `_run()` wrapper records success after the unchanged
  // function; the recovery snapshot's records FAIL when take_snapshots() reports a table it could not
  // capture, because that function catches per table and pg_cron reads `succeeded` regardless.
  // 🔴 `phoenix-data-retention` fires at 01:40 UTC — 03:40 Cairo in winter, 04:40 in summer — so it
  // is declared at the EARLIER time: the summer run then lands an hour inside the 2h grace, where the
  // later time would read every winter run as an hour too early and the job as stranded.
  // The rep entry-days reconcile fires every five minutes; 30 minutes is about six missed fires.
  // NO watchingSince on any: all new declarations.
  { slug: "phoenix-crm-person-by-hr-key-reconcile", kind: "cron", schedule: "*/15 * * * *", graceSeconds: 1 * HOUR },
  { slug: "phoenix-crm-contact-truth-reconcile", kind: "cron", schedule: "*/15 * * * *", graceSeconds: 1 * HOUR },
  { slug: "phoenix-crm-rep-entry-days-reconcile", kind: "cron", schedule: "*/5 * * * *", graceSeconds: 30 * MINUTE },
  { slug: "phoenix-data-retention", kind: "cron", schedule: "40 3 * * *", graceSeconds: 2 * HOUR },
  { slug: "phoenix-marketing-roi-refresh", kind: "cron", schedule: "20 * * * *", graceSeconds: 1 * HOUR },
  { slug: "phoenix-recovery-snapshot", kind: "cron", schedule: "5 * * * *", graceSeconds: 1 * HOUR },
  // The nightly ANALYZE of every table that holds data with no column statistics
  // (20261025230153_analyze_tables_with_no_statistics_nightly.sql). 02:20 UTC, declared at the
  // EARLIER Cairo reading for the same reason as the retention job. NO watchingSince: new.
  { slug: "phoenix-analyze-tables-without-statistics", kind: "cron", schedule: "20 4 * * *", graceSeconds: 2 * HOUR },
  // The index advisor's capture (20261215132258_index_advice_runs_on_its_own_connection.sql): pg_cron at 04:33,
  // 10:33, 16:33 and 22:33 UTC, declared at the EARLIER Cairo reading like the two above. It runs inside the
  // database because the advisor's `deallocate all` breaks any pooled connection it is called through.
  // NO watchingSince: new.
  { slug: "phoenix-index-advice", kind: "cron", schedule: "33 0,6,12,18 * * *", graceSeconds: 2 * HOUR },
  // Gives every new snapshot table a primary key, so the advisor's list stays empty
  // (20270102013750_advisor_every_table_has_a_key.sql). pg_cron, every hour at :40. NO watchingSince: new.
  { slug: "phoenix-snapshot-keys", kind: "cron", schedule: "40 * * * *", graceSeconds: 2 * HOUR },
  // The sweeper itself. Declared like any other job so it holds a row and verifies itself on every
  // run. It cannot report its OWN silence — see the migration header and docs/observability.md.
  { slug: "phoenix-job-heartbeat-sweep", kind: "cron", schedule: "*/15 * * * *", graceSeconds: 30 * MINUTE },
  // Every 10 minutes from a CLOUDFLARE WORKER, not cron-job.org (owner, 15 Dec 2026): the standby tick that
  // starts the sweep above when cron-job.org has missed it (src/lib/observability/standby-scheduler.ts,
  // cloudflare/standby-scheduler/). Its row going stale means the Worker stopped. NO watchingSince: new.
  { slug: "phoenix-cloudflare-standby", kind: "cron", schedule: "*/10 * * * *", graceSeconds: 30 * MINUTE },
];

/** Every declaration for one position of the morning-jobs switch. Pure, so tests can read both. */
export function jobSchedulesFor(splitOn: boolean): readonly JobScheduleDeclaration[] {
  return [...dailyJobSchedulesFor(splitOn), ...OTHER_JOB_SCHEDULES];
}

/**
 * The declarations this server judges by. Read once at start-up: Railway restarts the service when
 * `PHOENIX_DAILY_JOBS_SPLIT` changes, so the routes and these declarations always agree.
 */
export const JOB_SCHEDULES: readonly JobScheduleDeclaration[] = jobSchedulesFor(dailyJobsSplitIsOn());

/**
 * Rows of `job_heartbeats` that hold when something outside Phoenix was last heard from, not when a job ran.
 * They have no schedule, so the sweep neither judges them nor reports them as a retired job.
 * The fingerprint device: src/lib/attendance/device-contact.ts.
 */
export const CONTACT_SLUGS: ReadonlySet<string> = new Set(["phoenix-attendance-device-contact"]);

export const JOB_HEARTBEAT_SWEEP_SLUG = "phoenix-job-heartbeat-sweep" as const;

/**
 * The jobs that hold a Healthchecks.io check, and the ONLY jobs that ping it. Every other declared job
 * is watched in-house alone (the register above, swept every 15 minutes).
 *
 * 🔴 WHY A LIST, AND NOT "EVERY JOB PINGS WITH ?create=1 AND HEALTHCHECKS SORTS IT OUT". Until 12 Nov
 * 2026 all 42 wired jobs pinged, and the 15 with no check were refused with a 404 on every run - about
 * 1,000 refusals a day that were expected, so nobody read them. On 9 Nov 2026 at about 18:00 Cairo the
 * Healthchecks account itself stopped answering (both its keys refused) and every job's pings turned
 * into the same 404: three days, 1,822 refusals on the 12th alone, indistinguishable from the normal
 * noise. With only these slugs pinging, a refusal is never expected, so one is worth reading.
 *
 * A new account holds 20 checks on the free plan, and the owner has ruled out raising it (2026-09-08),
 * so this list is capped at 20 and chosen, not first-come: the fast "is Phoenix alive" signals
 * (`phoenix-inbound-intake`, `phoenix-process-notifications`), the sweep that watches every other job,
 * and the jobs whose silence costs money or data. It must equal the rows of docs/observability.md that
 * are NOT marked `in-house only` - `tests/job-heartbeat-register.test.ts` holds the two together.
 */
export function healthchecksCheckedSlugsFor(splitOn: boolean): ReadonlySet<string> {
  return new Set([
    // Switch OFF: the 06:36 fan-out holds the check, as before. Switch ON: the 06:36 Needs You digest
    // takes it over — the same minute and the same hour of grace, so the check is handed over by
    // RENAMING it to the digest's slug at the switch, never by creating one (docs/deployment.md,
    // "Switching the morning jobs over"). The other twenty-nine morning jobs are in-house only.
    splitOn ? dailyJobHeartbeatSlug("needs-you-daily-digest") : DAILY_FAN_OUT_SLUG,
    ...OTHER_HEALTHCHECKS_CHECKED_SLUGS,
  ]);
}

const OTHER_HEALTHCHECKS_CHECKED_SLUGS: readonly string[] = [
  "phoenix-marketing-field-capture-nudge",
  "phoenix-marketing-list-check",
  "phoenix-marketing-invoice-overdue-nudge",
  "phoenix-distributor-upload-overdue-nudge",
  "phoenix-mapping-guard-notify",
  "phoenix-mailbox-offboarding-sweep",
  "phoenix-process-notifications",
  "phoenix-inbound-intake",
  "phoenix-recruitment-email-intake",
  "phoenix-run-synthetic-journeys",
  "phoenix-direct-orders-expire-held",
  "phoenix-direct-orders-probation",
  "phoenix-db-health-snapshot",
  "phoenix-territory-restamp",
  "phoenix-brick-move-drain",
  "phoenix-reconciliation-check",
  "phoenix-expense-claims-refresh",
  "phoenix-recruitment-cv-digest",
  JOB_HEARTBEAT_SWEEP_SLUG,
];

export const HEALTHCHECKS_CHECKED_SLUGS: ReadonlySet<string> = healthchecksCheckedSlugsFor(dailyJobsSplitIsOn());

/** Declared slugs, for the sweeper's bootstrap and for the doc-parity test. */
export function declaredJobSlugs(): string[] {
  return JOB_SCHEDULES.map((declaration) => declaration.slug);
}

export function findJobSchedule(slug: string): JobScheduleDeclaration | undefined {
  return JOB_SCHEDULES.find((declaration) => declaration.slug === slug);
}
