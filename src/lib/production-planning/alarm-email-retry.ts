import { isQueuedForRetry } from "@/lib/notifications/durable-email";
import type { FollowUpGate, ProductionAlarmFollowUp } from "@/lib/notifications/durable-email-follow-up";
import type { SendPhoenixEmailResult } from "@/lib/email/send-phoenix-email";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { PRODPLAN_TABLES } from "./service";

/**
 * THE TWO ALARM EMAILS SURVIVE A PROVIDER FAILURE (owner, 24 Dec 2026: "Fix the alerts").
 *
 * That morning the email provider did not answer at 06:11. The reorder email was lost for the day, and
 * the expiry check behind it never ran. Both emails now go through the durable outbox
 * (`notifications/durable-email.ts`): a send that fails is tried again after 5, 15, 60 and 240 minutes.
 *
 *  - The sweep that could not send still finishes, and says the email is WAITING, never that it went:
 *    `email_sent` stays false and the "last sent" date does not move.
 *  - BEFORE each retry the drain asks `checkProductionAlarmRetry`: an alarm he has switched off since,
 *    or one for an earlier day, is closed unsent. An unreadable settings row leaves it queued.
 *  - AFTER a late send, `completeProductionAlarmRetry` marks the day's rows and the "last sent" date,
 *    exactly as the sweep would have.
 */

type ProductionAlarm = ProductionAlarmFollowUp["alarm"];

const ALARMS = {
  expiry: { armed: "expiry_alarm_enabled", dryRun: "expiry_alarm_dry_run", events: PRODPLAN_TABLES.expiryEvents, lastSent: "expiry_last_sent_on" },
  reorder: { armed: "alarm_enabled", dryRun: "alarm_dry_run", events: PRODPLAN_TABLES.alarms, lastSent: "alarm_last_sent_on" },
} as const;

/** The outbox options of one alarm email: its key, what a late send still does, and the older copy it replaces. */
export function productionAlarmEmailOptions(alarm: ProductionAlarm, evaluatedOn: string) {
  return {
    dedupeKey: `production-planning-alarm:${alarm}:${evaluatedOn}`,
    followUp: { alarm, evaluatedOn, kind: "production_alarm" } satisfies ProductionAlarmFollowUp,
    supersedeKey: `production-planning-alarm:${alarm}`,
  };
}

export type ProductionAlarmEmailOutcome = { state: "sent" } | { reason: string; state: "queued" | "skipped" };

/** What one alarm email came to. A failure the outbox did not take is still thrown. */
export async function productionAlarmEmailOutcome(sending: Promise<SendPhoenixEmailResult>): Promise<ProductionAlarmEmailOutcome> {
  try {
    const sent = await sending;
    if (!sent.skipped) return { state: "sent" };
    const reason = sent.reason || "The email was not sent.";
    return { reason, state: isQueuedForRetry(reason) ? "queued" : "skipped" };
  } catch (error) {
    if (!isQueuedForRetry(error)) throw error;
    return { reason: (error as Error).message, state: "queued" };
  }
}

function cairoDay(now: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(now);
}

/** Before the outbox tries again: is this still today's alarm, and is it still switched on? */
export async function checkProductionAlarmRetry(followUp: ProductionAlarmFollowUp, now: Date = new Date()): Promise<FollowUpGate> {
  if (followUp.evaluatedOn !== cairoDay(now)) {
    return { decision: "skip", reason: "This alert was for an earlier day, so it was not sent. A new one is worked out every morning." };
  }
  const { armed, dryRun } = ALARMS[followUp.alarm];
  const { data, error } = await getSupabaseAdmin()
    .from(PRODPLAN_TABLES.settings)
    .select("alarm_enabled,alarm_dry_run,expiry_alarm_enabled,expiry_alarm_dry_run")
    .eq("id", 1)
    .maybeSingle();
  // A failed read throws, and the outbox keeps the email queued: a switch is never guessed.
  if (error) throw error;
  if (!data || data[armed] !== true || data[dryRun] !== false) {
    return { decision: "skip", reason: "This alert was switched off after its first try failed, so it was not sent." };
  }
  return { decision: "proceed" };
}

/** After a late send: the day's rows and the "last sent" date say so, as the sweep would have written. */
export async function completeProductionAlarmRetry(followUp: ProductionAlarmFollowUp): Promise<void> {
  const db = getSupabaseAdmin();
  const { events, lastSent } = ALARMS[followUp.alarm];
  const [marked, stamped] = await Promise.all([
    db.from(events).update({ email_sent: true }).eq("evaluated_on", followUp.evaluatedOn).eq("dry_run", false),
    db.from(PRODPLAN_TABLES.settings).update({ [lastSent]: followUp.evaluatedOn }).eq("id", 1),
  ]);
  if (marked.error) throw marked.error;
  if (stamped.error) throw stamped.error;
}
