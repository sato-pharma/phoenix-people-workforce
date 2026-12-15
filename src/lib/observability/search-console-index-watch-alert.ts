import { writeAuditLog } from "@/lib/admin/audit";
import { logError } from "@/lib/observability/log";
import {
  buildSearchConsoleMessage,
  cairoIsoWeekKey,
  type SearchConsoleVerdict,
} from "@/lib/observability/search-console-index-watch";
import { resolveNotificationPersonRecipients } from "@/lib/notifications/role-recipients";
import { createSystemNotification } from "@/lib/notifications/system";

/**
 * Tells a person, in-app + Telegram + push, that careers pages are missing from Google, or that Search
 * Console has not let Phoenix in yet.
 *
 * The same audience and the same no-email reasoning as github-workflow-watch-alert.ts and
 * job-heartbeat-alert.ts. The other verdicts tell nobody from here: healthy and not set up have nothing
 * to say, and a check that could not see is the heartbeat sweep's to carry.
 */

const AUDIENCE_KEY = "weekly_system_health_digest" as const;
const EVENT_TYPE = "search_console_not_indexed";
const ACTOR = "search-console-index-watch";

export type SearchConsoleAlertResult = {
  delivered: number;
  reason?: string;
  skipped: boolean;
};

/** True for the verdicts that carry a notice of their own. */
export function searchConsoleVerdictNeedsAlert(verdict: SearchConsoleVerdict): boolean {
  return verdict.state === "not_indexed" || verdict.state === "not_authorised";
}

/**
 * Best-effort, never throws. Keyed per Cairo ISO week and per set of pages, so a second fire in the same
 * week tells nobody twice while a page newly missing that week still gets through.
 */
export async function notifySearchConsoleIndex(verdict: SearchConsoleVerdict): Promise<SearchConsoleAlertResult> {
  try {
    if (!searchConsoleVerdictNeedsAlert(verdict)) {
      return { delivered: 0, reason: "nothing to report", skipped: true };
    }
    const urls = verdict.state === "not_indexed" ? verdict.pages.map((page) => page.url).sort() : [];
    const { recipients, warnings } = await resolveNotificationPersonRecipients(AUDIENCE_KEY, "Search Console index watch recipients");
    if (recipients.length === 0) {
      await writeAuditLog({
        actorLoginId: ACTOR,
        entityId: "observability.search_console_not_indexed",
        entityType: "notification",
        newValues: { failClosed: true, state: verdict.state, urls, warnings },
        summary: "Search Console index alert skipped: no active recipient resolved for the configured audience.",
      });
      return { delivered: 0, reason: "no recipients", skipped: true };
    }

    const title =
      verdict.state === "not_indexed"
        ? verdict.pages.length === 1
          ? "A careers page is not on Google"
          : `${verdict.pages.length} careers pages are not on Google`
        : "Search Console needs one click before Phoenix can check the careers pages";
    const setKey = verdict.state === "not_authorised" ? `not-authorised-${verdict.status}` : urls.join(",");
    const idempotencyBase = `search-console-not-indexed:${cairoIsoWeekKey(Date.now())}:${setKey}`;
    const message = buildSearchConsoleMessage(verdict);

    await Promise.all(
      recipients.map((recipient) =>
        createSystemNotification({
          actionUrl: "/admin/integrations",
          actorId: ACTOR,
          // No email, see job-heartbeat-alert.ts.
          channels: ["in_app", "telegram", "push"],
          eventType: EVENT_TYPE,
          message,
          metadata: { idempotencyKey: `${idempotencyBase}:${recipient.hrId}`, state: verdict.state, urls },
          // `system` is the module enabled for Telegram; an unknown module string fails closed.
          module: "system",
          priority: "high",
          recipientHrId: recipient.hrId,
          recipientUserId: recipient.userId,
          // Phoenix's own page; the Search Console address is in the message itself.
          telegram: { ctaLabel: "Open Integrations", ctaUrl: "/admin/integrations" },
          title,
        }),
      ),
    );
    return { delivered: recipients.length, skipped: false };
  } catch (error) {
    logError("Search Console index alert failed to dispatch", {
      error,
      labels: { event: "search_console_not_indexed_alert_failed" },
    });
    return { delivered: 0, reason: error instanceof Error ? error.message : "unknown error", skipped: true };
  }
}
