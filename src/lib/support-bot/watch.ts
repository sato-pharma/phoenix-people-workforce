// Phoenix Support — the watch: the one job behind everything the bot starts itself (Phase 3).
//
// It fires four times an hour (:07, :17, :29 and :47 — minutes no other around-the-clock job
// holds) and does three things, each of which decides for itself whether there is anything to do:
//   1. EVERY fire — looks at the app's error table for a screen that is failing for several people, and
//      runs out the outage proposals and notices that are overdue (outage.ts). It only ever PROPOSES to the
//      owner; nothing reaches an employee without his tap.
//   2. ONCE in each Cairo hour — looks at the people whose own hour this is for a returned request to
//      remind them of, or a new joiner's guide page to send (outreach.ts).
//   3. ONCE a week — the weekly report, on its day and hour (report.ts).
//   4. EVERY fire — wipes the values kept on a correction no undo can need any more (Phase 4, fix-store.ts):
//      a refused or undone one, and an approved one whose 24 hours have passed.
//   5. EVERY fire — offers again the replies Telegram did not take, for an hour after each was first sent
//      (resend.ts; owner, 8 Dec 2026: "make Phoenix Support send a lost reply again later"). It runs before
//      the hour is claimed, so a lost reply waits for the next fire and never for the next hour.
//   6. EVERY fire — offers again the messages the bot STARTED ITSELF that Telegram did not take: a reminder,
//      a new joiner's page, an outage notice and "it works again" (resend-outreach.ts; owner, 8 Dec 2026:
//      "make Phoenix Support send its own lost messages again too"). It runs right after the lost replies
//      and shares their limit of three failures a fire, so a Telegram still unwell is not asked twice over.
//   7. EVERY fire — the one announcement that tells every employee the bot exists (owner, 9 Dec 2026:
//      "Release the announcement"; announcement-live.ts). Off until the owner approved its exact text; then a
//      few people a fire, in working hours, each once, until everyone has it.
// The hour is claimed in `watch_state` BEFORE its work starts, so a second fire in the same hour, or two
// fires that overlap, do the hourly work once. Each part fails on its own: an outage look that throws does
// not cost the hour its reminders, and the route reports which part failed.
//
// The hourly digest (`phoenix-support-digest`) is a different job and is not touched by this one.

import { cairoHourMinute } from "@/lib/crm/dates";
import { currentCairoDateOnlyIso } from "@/lib/i18n/format";
import { logError } from "@/lib/observability/log";
import { runSupportAnnouncement, type SupportAnnouncementResult } from "@/lib/support-bot/announcement-live";
import { wipeDueSupportFixValues } from "@/lib/support-bot/fix-store";
import { supportLoggable } from "@/lib/support-bot/loggable";
import { liveSupportOutagePorts, runSupportOutageWatch, type SupportOutageWatchResult } from "@/lib/support-bot/outage";
import { runSupportOutreach, type SupportOutreachResult } from "@/lib/support-bot/outreach";
import { readSupportSetting, writeSupportSetting } from "@/lib/support-bot/owner-store";
import { runSupportWeeklyReport, type SupportReportResult } from "@/lib/support-bot/report";
import { runSupportResend, type SupportResendResult } from "@/lib/support-bot/resend";
import { runSupportOwnResend, type SupportOwnResendResult } from "@/lib/support-bot/resend-outreach";

export const SUPPORT_WATCH_JOB_SLUG = "phoenix-support-watch";
/** The row of `support_bot_settings` that remembers the last Cairo hour the hourly work was done for. */
export const SUPPORT_WATCH_STATE_SETTING = "watch_state";

export type SupportWatchResult = {
  /** The announcement this fire. Null when that part failed. */
  announcement: SupportAnnouncementResult | null;
  dryRun: boolean;
  /** The parts that failed this fire, by name. Empty when all of them ran. */
  failed: string[];
  /** How many corrections had their kept values wiped this fire. Null when that part failed; 0 on a dry run. */
  fixesWiped: number | null;
  /** Null when this fire was not the first of its hour. */
  hourly: { outreach: SupportOutreachResult | null; report: SupportReportResult | null } | null;
  outages: SupportOutageWatchResult | null;
  /** The lost replies offered again this fire. Null when that part failed. */
  resend: SupportResendResult | null;
  /** The bot's own lost messages offered again this fire. Null when that part failed. */
  resendOwn: SupportOwnResendResult | null;
};

/** "2026-12-06T14": one Cairo hour. Pure. */
export function supportWatchHourStamp(now: Date): string {
  return `${currentCairoDateOnlyIso(now)}T${String(cairoHourMinute(now).hour).padStart(2, "0")}`;
}

async function part<T>(name: string, failed: string[], run: () => Promise<T>): Promise<T | null> {
  try {
    return await run();
  } catch (error) {
    failed.push(name);
    logError(`The Phoenix Support watch could not finish its ${name} part.`, { error: supportLoggable(error), labels: { event: "support_bot_watch_part_failed", part: name } });
    return null;
  }
}

export async function runSupportWatch(options: { dryRun?: boolean; now?: Date } = {}): Promise<SupportWatchResult> {
  const dryRun = options.dryRun === true;
  const now = options.now ?? new Date();
  const result: SupportWatchResult = { announcement: null, dryRun, failed: [], fixesWiped: null, hourly: null, outages: null, resend: null, resendOwn: null };

  result.outages = await part("outage", result.failed, () => runSupportOutageWatch({ dryRun, now }, liveSupportOutagePorts()));
  result.fixesWiped = await part("fixes", result.failed, async () => (dryRun ? 0 : wipeDueSupportFixValues(now)));
  result.resend = await part("resend", result.failed, () => runSupportResend({ dryRun, now }));
  // What Telegram did not take a moment ago counts against these too: one limit for the fire.
  result.resendOwn = await part("resend-own", result.failed, () => runSupportOwnResend({ dryRun, failedAlready: result.resend?.stillOwed ?? 0, now }));
  result.announcement = await part("announcement", result.failed, () => runSupportAnnouncement({ dryRun, now }));

  const stamp = supportWatchHourStamp(now);
  const firstOfHour = await part("hour", result.failed, async () => {
    const state = await readSupportSetting(SUPPORT_WATCH_STATE_SETTING);
    const lastHour = state && typeof state === "object" && !Array.isArray(state) ? (state as Record<string, unknown>).lastHour : null;
    if (lastHour === stamp) return false;
    // Claimed BEFORE the work: a fire that overlaps this one must find the hour taken.
    if (!dryRun) await writeSupportSetting(SUPPORT_WATCH_STATE_SETTING, { lastHour: stamp });
    return true;
  });
  if (firstOfHour !== true) return result;

  result.hourly = {
    outreach: await part("outreach", result.failed, () => runSupportOutreach({ dryRun, now })),
    report: await part("report", result.failed, () => runSupportWeeklyReport({ dryRun, now })),
  };
  return result;
}
