// Sends the long-freeze Telegram (owner, 31 Dec 2026: "Add the alert"). When and in what words: long-freeze.ts.
//
// Telegram only, never email, to the technical-health audience, as the new-error message is (new-error-alert.ts):
// retargeted or silenced from /admin/notification-recipients, and operator-watch-channel-guard.ts stops the
// failed-Telegram fallback from turning it into an email. Production only, by APP_ENV: staging builds as production too.

import { resolveNotificationPersonRecipients } from "@/lib/notifications/role-recipients";
import { createSystemNotification } from "@/lib/notifications/system";
import { logWarning } from "@/lib/observability/log";
import { longFreezeText, type LongFreeze } from "@/lib/observability/long-freeze";

const AUDIENCE_KEY = "weekly_system_health_digest" as const;
const ACTOR = "freeze-watch";

/** Never throws. False only when it should be tried again: the recipients or the sending could not be reached. */
export async function sendLongFreezes(freezes: LongFreeze[]): Promise<boolean> {
  try {
    if (String(process.env.APP_ENV ?? "").trim().toLowerCase() !== "production") return true;
    const { recipients, warnings } = await resolveNotificationPersonRecipients(AUDIENCE_KEY, "Long freeze alert recipients");
    const reachable = recipients.filter((recipient) => recipient.hasTelegram !== false);
    if (reachable.length === 0) return warnings.length === 0;

    const { message, title } = longFreezeText(freezes);
    await Promise.all(
      reachable.map((recipient) =>
        createSystemNotification({
          actorId: ACTOR,
          channels: ["telegram"],
          eventType: "page_server_froze",
          message,
          metadata: { idempotencyKey: `page-server-froze:${new Date(freezes[0].at).toISOString()}:${recipient.hrId}` },
          // "system" is the module enabled for Telegram; an unknown module fails closed and drops the alarm.
          module: "system",
          priority: "high",
          recipientHrId: recipient.hrId,
          recipientUserId: recipient.userId,
          title,
        }),
      ),
    );
    return true;
  } catch (error) {
    logWarning("The long-freeze message failed; its freezes go with the next one", { error, labels: { event: "long_freeze_alert_failed" } });
    return false;
  }
}
