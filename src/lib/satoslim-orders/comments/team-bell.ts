import { createSystemNotificationForRecipients, type SystemNotificationResult } from "@/lib/notifications/system";
import { logError } from "@/lib/observability/log";

import { SATOSLIM_COMMENT_TEAM_HR_IDS } from "../access";

import { markTeamTold, untoldTeamComments } from "./store";

/**
 * The Phoenix bell for the comments a person must answer (owner, 23 Dec 2026: "Phoenix bell"). In-app only: no email, no
 * WhatsApp, no Telegram. One notice for everything that came, at most once an hour, and it says how many, never the
 * words: what a stranger wrote about their health stays on the page.
 *
 * Marked as told only once the bell holds the notice, and keyed on the newest comment, so a run that dies in between
 * tells again under the same notice instead of twice or never.
 *
 * 🔴 A BELL THAT STAYS SILENT IS SAID OUT LOUD. One failed try is a warning and the next run tries again; once somebody has
 * waited two hours with nobody told, it is an error, which the error log sends to the Super Admin.
 */

export const TEAM_BELL_EVERY_MS = 60 * 60 * 1000;
/** An hour's wait is the rule itself; past this, nobody was told because the bell fails. */
export const TEAM_BELL_SILENT_MS = 2 * 60 * 60 * 1000;
export const TEAM_BELL_EVENT = "satoslim_comments_waiting";
export const SATOSLIM_COMMENTS_TEAM_PATH = "/employee-portals/satoslim/comments";

export type TeamBellDeps = {
  untold: typeof untoldTeamComments;
  told: typeof markTeamTold;
  notify: (notice: { newestId: string; title: string; message: string }) => Promise<boolean>;
  alarm: (error: unknown) => void;
};

const onTheBell = (result: SystemNotificationResult): boolean => result.deliveries.some((delivery) => delivery.channel === "in_app" && (delivery.status === "sent" || delivery.reason === "Delivery already sent."));

const realDeps: TeamBellDeps = {
  alarm: (error) => logError("The Satoslim comments wait for a person and the Phoenix bell has told nobody for two hours", { error, labels: { event: "satoslim_comments_bell_silent" } }),
  notify: async ({ message, newestId, title }) =>
    onTheBell(
      await createSystemNotificationForRecipients(
        {
          actionUrl: SATOSLIM_COMMENTS_TEAM_PATH,
          actorId: "satoslim-comment-replies",
          category: "general",
          channels: ["in_app"],
          eventType: TEAM_BELL_EVENT,
          message,
          metadata: { idempotencyKey: `${TEAM_BELL_EVENT}:${newestId}` },
          module: "satoslim",
          priority: "normal",
          title,
        },
        [...SATOSLIM_COMMENT_TEAM_HR_IDS],
      ),
    ),
  told: markTeamTold,
  untold: untoldTeamComments,
};

/** True when a notice went. Throws when Phoenix could not read, tell or write it down; the next run tries again. */
export async function ringTeamBell(now: Date, overrides: Partial<TeamBellDeps> = {}): Promise<boolean> {
  const deps: TeamBellDeps = { ...realDeps, ...overrides };
  const { ids, lastToldAt, oldestAt } = await deps.untold(now);
  const newestId = ids[0];
  if (!newestId || now.getTime() - (Date.parse(lastToldAt ?? "") || 0) < TEAM_BELL_EVERY_MS) return false;
  const one = ids.length === 1;
  const notice = {
    message: `${one ? "One new comment" : `${ids.length} new comments`} under Satoslim's posts and ads ${one ? "waits" : "wait"} for a person: a health question, a complaint, a shop, or anything else Phoenix does not understand. Open the page, answer on Facebook or Instagram, then press Answered.`,
    newestId,
    title: one ? "A Satoslim comment is waiting for you" : `${ids.length} Satoslim comments are waiting for you`,
  };
  try {
    if (!(await deps.notify(notice))) throw new Error("The bell did not take the notice of the Satoslim comments.");
  } catch (error) {
    if (now.getTime() - Date.parse(oldestAt ?? "") > TEAM_BELL_SILENT_MS) deps.alarm(error);
    throw error;
  }
  await deps.told(ids, now.toISOString());
  return true;
}
