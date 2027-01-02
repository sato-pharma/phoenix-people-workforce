// WHEN THE FINGERPRINT DEVICE LAST REACHED PHOENIX, and when its silence is worth a message (owner,
// 2 Jan 2027: "alert me on Telegram when the fingerprint stops"). Pure: no database, no sender.
//
// WHY A SECOND JUDGEMENT. The daily alarm (ingestion-health.ts) counts whole working days with no punch
// stored, so a fault at midnight was told a full day later. It cannot look sooner, because a quiet hour
// with no NEW punch is normal. The office computer, though, re-sends the device's whole buffer about
// every 15 minutes whether or not anybody punched, so the time of the last delivery says whether the
// device, its cable, that computer and the line are all alive. That is what is recorded and judged here.

import { cairoTimestamp } from "@/lib/observability/database-restart";

/** The row in `job_heartbeats` holding the last delivery. Listed in CONTACT_SLUGS: it is not a job. */
export const DEVICE_CONTACT_SLUG = "phoenix-attendance-device-contact";

/** Healthy gaps measured 28-30 Dec 2026 ran up to 46 minutes, so 60 would sit too close to one. */
export const DEVICE_SILENT_AFTER_MINUTES = 75;

/** Cairo hours watched. From 11:00, because the office computer is often switched on after 10:00. */
export const DEVICE_WATCH_FROM_HOUR = 11;
export const DEVICE_WATCH_UNTIL_HOUR = 18;

export const DEVICE_SILENT_TITLE = "The fingerprint has stopped reaching Phoenix";

export function isDeviceWatchHour(now: Date): boolean {
  const hour = Number(
    new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hourCycle: "h23", timeZone: "Africa/Cairo" }).format(now),
  );
  return hour >= DEVICE_WATCH_FROM_HOUR && hour < DEVICE_WATCH_UNTIL_HOUR;
}

/** Never silent when no delivery was ever recorded: installing the alarm must not fire it. */
export function isDeviceSilent(lastContactAt: string | null, now: Date): boolean {
  const last = lastContactAt ? Date.parse(lastContactAt) : Number.NaN;
  return Number.isFinite(last) && now.getTime() - last >= DEVICE_SILENT_AFTER_MINUTES * 60_000;
}

export function buildDeviceSilentMessage(lastContactAt: string): string {
  return [
    `The office computer last delivered the fingerprint device's punches on ${cairoTimestamp(lastContactAt)}.`,
    "",
    "Check these in order:",
    "1. The network cable of the fingerprint device: its light on the office router must be on.",
    "2. The office computer is switched on and connected.",
    "",
    "While the device has power it keeps the punches, and they arrive by themselves once it is back.",
  ].join("\n");
}
