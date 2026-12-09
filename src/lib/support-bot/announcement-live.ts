// Phoenix Support — the announcement's sender (rules and words: announcement.ts).
//
// Server only. Run by the Phoenix Support watch on every fire. In order, and each step stops the fire:
//   1. the switch row is read; anything but the released shape for THIS text sends nothing and reads nothing
//      else (the switch is off for every fire until the owner approves the text);
//   2. outside the bot's working hours (09:00 to 17:00 Cairo, never a Friday) it waits;
//   3. the audience is read live — every active login that is not a test account, with an employment that has
//      not ended — and an audience larger than the ceiling he approved is refused whole;
//   4. the people who already have it are read from their notifications, and the next few are sent it, one
//      person per notification, through the app's one notification door (`createSystemNotification`).
// When nobody is left the row is stamped `finishedAt`, so the fires after it read the switch and stop.
//
// The notification carries its own key per person and text, so two fires that overlap, or a release of the
// same text again, reach nobody twice: the delivery claim refuses the second send on every channel.

import { isTerminalEmploymentStatus } from "@/lib/auth/session-lifecycle";
import { cairoDayOfWeek, cairoHourMinute } from "@/lib/crm/dates";
import { canonicalHrIdKey } from "@/lib/hr-id";
import { createSystemNotification, type CreateSystemNotificationInput } from "@/lib/notifications/system";
import { logError } from "@/lib/observability/log";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import {
  SUPPORT_ANNOUNCEMENT,
  SUPPORT_ANNOUNCEMENT_CHANNELS,
  SUPPORT_ANNOUNCEMENT_EVENT_TYPE,
  SUPPORT_ANNOUNCEMENT_FAILURES_PER_FIRE,
  SUPPORT_ANNOUNCEMENT_MODULE,
  SUPPORT_ANNOUNCEMENT_PER_FIRE,
  SUPPORT_ANNOUNCEMENT_SETTING,
  SUPPORT_PORTAL_PAGE,
  readSupportAnnouncementSwitch,
  supportAnnouncementFingerprint,
  supportAnnouncementHrIdFromKey,
  supportAnnouncementKey,
  supportAnnouncementKeyPrefix,
  supportAnnouncementNext,
} from "@/lib/support-bot/announcement";
import { supportLoggable } from "@/lib/support-bot/loggable";
import { readSupportSetting, writeSupportSetting } from "@/lib/support-bot/owner-store";
import { supportOutreachAllowedAt } from "@/lib/support-bot/rules";

export type SupportAnnouncementResult = {
  /** People the announcement is for, read live. Null when it was not read. */
  audience: number | null;
  /** People who already had it before this fire. Null when it was not read. */
  already: number | null;
  dryRun: boolean;
  failed: number;
  finished: boolean;
  /** Why nothing (more) was sent this fire, in plain words. Null when people were sent it. */
  note: string | null;
  sent: number;
  /** People chosen this fire (on a dry run: the people who would have been sent it). */
  chosen: number;
};

export type SupportAnnouncementPorts = {
  /** The HR ids of the people it is for. */
  loadAudience: () => Promise<string[]>;
  /** The keys of the notifications already made for this text. */
  loadDoneKeys: (prefix: string) => Promise<string[]>;
  readSwitch: () => Promise<unknown>;
  /** Sends it to one person under their key. True when it is stored for them and not every channel failed. */
  send: (hrId: string, key: string) => Promise<boolean>;
  /** Stamps the switch row finished. */
  stampFinished: (row: unknown, at: string) => Promise<void>;
};

const SWITCH_NOTES: Record<string, string> = {
  different_text: "The saved approval names a different text, so nothing is sent.",
  finished: "Everyone has it.",
  no_ceiling: "The saved approval names no number of people, so nothing is sent.",
  not_released: "Not released.",
};

export async function runSupportAnnouncement(
  options: { dryRun?: boolean; now?: Date } = {},
  ports: SupportAnnouncementPorts = liveSupportAnnouncementPorts(),
): Promise<SupportAnnouncementResult> {
  const dryRun = options.dryRun === true;
  const now = options.now ?? new Date();
  const result: SupportAnnouncementResult = { already: null, audience: null, chosen: 0, dryRun, failed: 0, finished: false, note: null, sent: 0 };
  const fingerprint = supportAnnouncementFingerprint();

  const row = await ports.readSwitch();
  const switchState = readSupportAnnouncementSwitch(row, fingerprint);
  if (!switchState.on) return { ...result, finished: switchState.reason === "finished", note: SWITCH_NOTES[switchState.reason] ?? "Not released." };

  if (!supportOutreachAllowedAt(cairoHourMinute(now).hour, cairoDayOfWeek(now))) return { ...result, note: "Waiting for the bot's working hours." };

  const audience = await ports.loadAudience();
  result.audience = audience.length;
  if (audience.length > switchState.maxPeople) {
    logError("The Phoenix Support announcement found more people than were approved, so it sent nothing.", {
      labels: { approved: String(switchState.maxPeople), event: "support_bot_announcement_over_ceiling", found: String(audience.length) },
    });
    return { ...result, note: `${audience.length} people found, more than the ${switchState.maxPeople} approved: nothing is sent.` };
  }

  const done = (await ports.loadDoneKeys(supportAnnouncementKeyPrefix(fingerprint)))
    .map((key) => supportAnnouncementHrIdFromKey(key, fingerprint))
    .filter((hrId): hrId is string => Boolean(hrId));
  const doneKeys = new Set(done.map((hrId) => canonicalHrIdKey(hrId)));
  result.already = audience.filter((hrId) => doneKeys.has(canonicalHrIdKey(hrId))).length;
  const next = supportAnnouncementNext({ audience: audience.filter((hrId) => !doneKeys.has(canonicalHrIdKey(hrId))), done, limit: SUPPORT_ANNOUNCEMENT_PER_FIRE });
  result.chosen = next.length;

  if (next.length === 0) {
    if (!dryRun) await ports.stampFinished(row, now.toISOString());
    return { ...result, finished: true, note: "Everyone has it." };
  }
  if (dryRun) return { ...result, note: "Dry run: nobody was sent it." };

  for (const hrId of next) {
    if (result.failed >= SUPPORT_ANNOUNCEMENT_FAILURES_PER_FIRE) break;
    try {
      if (await ports.send(hrId, supportAnnouncementKey(fingerprint, hrId))) result.sent += 1;
      else result.failed += 1;
    } catch (error) {
      result.failed += 1;
      logError("The Phoenix Support announcement could not be sent to one person.", { error: supportLoggable(error), labels: { event: "support_bot_announcement_send_failed" } });
    }
  }
  if (result.failed >= SUPPORT_ANNOUNCEMENT_FAILURES_PER_FIRE) result.note = "Stopped after repeated failures; the next fire tries again.";
  return result;
}

// ── The live ports ──

type Row = Record<string, unknown>;

function throwIfError(error: unknown): void {
  if (error) throw error;
}

/** Every active login that is not a test account, with an employee record whose employment has not ended. */
async function loadAnnouncementAudience(): Promise<string[]> {
  const db = getSupabaseAdmin();
  const logins = await db.from("app_auth_users").select("hr_id,is_test_persona").eq("is_active", true).not("hr_id", "is", null).limit(5000);
  throwIfError(logins.error);
  const loginHrIds = ((logins.data ?? []) as Row[])
    .filter((row) => row.is_test_persona !== true)
    .map((row) => String(row.hr_id ?? "").trim())
    .filter(Boolean);
  if (loginHrIds.length === 0) return [];
  const employees = await db.from("employees").select("hr_id,employment_status").limit(10000);
  throwIfError(employees.error);
  const working = new Set(
    ((employees.data ?? []) as Row[])
      .filter((row) => !isTerminalEmploymentStatus(typeof row.employment_status === "string" ? row.employment_status : null))
      .map((row) => canonicalHrIdKey(String(row.hr_id ?? "")))
      .filter(Boolean),
  );
  const seen = new Set<string>();
  const audience: string[] = [];
  for (const hrId of loginHrIds) {
    const key = canonicalHrIdKey(hrId);
    if (!key || !working.has(key) || seen.has(key)) continue;
    seen.add(key);
    audience.push(hrId);
  }
  return audience;
}

/** LIKE reads `%` and `_` as wildcards, and this prefix holds underscores. */
function likePrefix(prefix: string): string {
  return `${prefix.replace(/[\\%_]/g, (character) => `\\${character}`)}%`;
}

async function loadAnnouncementDoneKeys(prefix: string): Promise<string[]> {
  const { data, error } = await getSupabaseAdmin().from("notification_events").select("event_key").like("event_key", likePrefix(prefix)).limit(5000);
  throwIfError(error);
  return ((data ?? []) as Row[]).map((row) => String(row.event_key ?? "")).filter(Boolean);
}

/** The one notification a person is sent: to them alone, on his four channels, under their own key. */
export function supportAnnouncementNotification(hrId: string, key: string): CreateSystemNotificationInput {
  return {
    actionUrl: SUPPORT_PORTAL_PAGE,
    category: "system",
    channels: [...SUPPORT_ANNOUNCEMENT_CHANNELS],
    // To the person alone: never the shared HR inbox, and with no address of their own the email is skipped.
    email: { ctaLabel: "Open Phoenix Support", includeHrInbox: false },
    eventType: SUPPORT_ANNOUNCEMENT_EVENT_TYPE,
    message: SUPPORT_ANNOUNCEMENT.message,
    metadata: { idempotencyKey: key, source: "phoenix_support_announcement" },
    module: SUPPORT_ANNOUNCEMENT_MODULE,
    priority: "normal",
    recipientHrId: hrId,
    telegram: { ctaLabel: "Open Phoenix Support", ctaUrl: SUPPORT_PORTAL_PAGE },
    title: SUPPORT_ANNOUNCEMENT.title,
  };
}

async function sendAnnouncement(hrId: string, key: string): Promise<boolean> {
  const result = await createSystemNotification(supportAnnouncementNotification(hrId, key));
  // Stored for them (so never chosen again) and not refused on every channel it was asked on.
  return Boolean(result.eventId) && result.deliveries.some((delivery) => delivery.status !== "failed");
}

async function stampAnnouncementFinished(row: unknown, at: string): Promise<void> {
  const base = row && typeof row === "object" && !Array.isArray(row) ? (row as Row) : {};
  await writeSupportSetting(SUPPORT_ANNOUNCEMENT_SETTING, { ...base, finishedAt: at });
}

export function liveSupportAnnouncementPorts(): SupportAnnouncementPorts {
  return {
    loadAudience: loadAnnouncementAudience,
    loadDoneKeys: loadAnnouncementDoneKeys,
    readSwitch: () => readSupportSetting(SUPPORT_ANNOUNCEMENT_SETTING),
    send: sendAnnouncement,
    stampFinished: stampAnnouncementFinished,
  };
}
