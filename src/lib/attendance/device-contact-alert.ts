// The sending half of the same-day fingerprint alarm. The judgement and the words are in
// device-contact.ts; the daily alarm it stands beside is ingestion-health.ts.
//
// Same audience and same admin switch as the daily alarm (`attendance_ingestion_alert`), Telegram alone,
// on module "system" (the module Telegram is switched on for), once per person per Cairo day, and never
// email: the event is listed in operator-watch-channel-guard.ts.

import {
  buildDeviceSilentMessage,
  DEVICE_CONTACT_SLUG,
  DEVICE_SILENT_TITLE,
  isDeviceSilent,
  isDeviceWatchHour,
} from "@/lib/attendance/device-contact";
import { buildAttendanceCalendarContext, cairoTodayIso, classifyAttendanceDay } from "@/lib/attendance/working-days";
import { resolveNotificationPersonRecipients, resolveNotificationRoleEnabled } from "@/lib/notifications/role-recipients";
import { createSystemNotification } from "@/lib/notifications/system";
import { recordJobHeartbeat } from "@/lib/observability/job-heartbeat";
import { logError } from "@/lib/observability/log";
import { getSupabaseAdmin } from "@/lib/supabase/server";

const AUDIENCE_KEY = "attendance_ingestion_alert" as const;
const EVENT_TYPE = "attendance_device_silent";
const SCREEN_URL = "/attendance/device-user-mapping";

/** Called once a delivery from the office computer has been stored. Best effort: it never throws. */
export function recordDeviceContact(): Promise<void> {
  return recordJobHeartbeat(DEVICE_CONTACT_SLUG, "success", "The office computer delivered the fingerprint device's punches.");
}

export type DeviceContactAlertResult = { delivered: number; silent: boolean; error?: string };

/** Rides the five-minute notification pass. Never throws: that pass must not be stopped by it. */
export async function runDeviceContactAlert(now: Date = new Date()): Promise<DeviceContactAlertResult> {
  try {
    if (!isDeviceWatchHour(now)) return { delivered: 0, silent: false };

    const { data, error } = await getSupabaseAdmin()
      .from("job_heartbeats")
      .select("last_success_at")
      .eq("slug", DEVICE_CONTACT_SLUG)
      .maybeSingle();
    if (error) throw new Error(`Fingerprint device contact lookup failed: ${error.message}`);
    const lastContactAt = (data as { last_success_at: string | null } | null)?.last_success_at ?? null;
    if (!lastContactAt || !isDeviceSilent(lastContactAt, now)) return { delivered: 0, silent: false };

    const todayIso = cairoTodayIso();
    const context = await buildAttendanceCalendarContext({ dateFromIso: todayIso, dateToIso: todayIso });
    if (!classifyAttendanceDay({ context, dateIso: todayIso }).isExpectedWorkingDay) return { delivered: 0, silent: false };

    if (!(await resolveNotificationRoleEnabled(AUDIENCE_KEY))) return { delivered: 0, silent: true };
    const { recipients } = await resolveNotificationPersonRecipients(AUDIENCE_KEY, "Fingerprint device alarm recipients");

    let delivered = 0;
    await Promise.all(
      recipients.map(async (recipient) => {
        const result = await createSystemNotification({
          actionUrl: SCREEN_URL,
          actorId: "attendance-device-contact-alert",
          channels: ["telegram"],
          eventType: EVENT_TYPE,
          message: buildDeviceSilentMessage(lastContactAt),
          metadata: { idempotencyKey: `attendance-device-silent:${todayIso}:${recipient.hrId}`, lastContactAt },
          module: "system",
          priority: "high",
          recipientHrId: recipient.hrId,
          recipientUserId: recipient.userId,
          telegram: { ctaLabel: "Open Device User Mapping", ctaUrl: SCREEN_URL },
          title: DEVICE_SILENT_TITLE,
        });
        if (result.deliveries.some((delivery) => delivery.status === "sent" || delivery.status === "pending")) delivered += 1;
      }),
    );
    return { delivered, silent: true };
  } catch (error) {
    logError("The same-day fingerprint alarm could not run", {
      error,
      labels: { event: "attendance_device_contact_alert_failed" },
    });
    return { delivered: 0, silent: false, error: "The same-day fingerprint alarm could not run." };
  }
}
