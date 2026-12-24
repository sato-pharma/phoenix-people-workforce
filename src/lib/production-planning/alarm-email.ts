/**
 * Production Planner — how its two alarm emails are sent, and what a late one still has to do.
 *
 * Until 24 Dec 2026 both sweeps called the email provider directly. That morning Brevo did not answer
 * within its time limit, the reorder email was gone for the day, and the error took the expiry sweep
 * with it. Both emails now go through the durable outbox (`sendDurableEmail`): the row is written
 * first, the email is sent at once as before, and one the provider did not take is tried again after
 * 5, 15, 60 and 240 minutes. One that uses every try shows on the Needs You board.
 *
 * WHO receives them, and the four switches that arm them, are unchanged: the outbox stores the
 * sender's own input and hands it back to the same sender.
 */
import type { SendTemplatedEmailInput } from "@/lib/email-templates/service";
import { isQueuedForRetry, sendDurableEmail } from "@/lib/notifications/durable-email";
import type { FollowUpGate, PlannerAlarmFollowUp } from "@/lib/notifications/durable-email-follow-up";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { resolveAlarmArming } from "./alarm";
import { resolveExpiryArming } from "./expiry";
import { PRODPLAN_TABLES } from "./service";

export type PlannerAlarm = PlannerAlarmFollowUp["alarm"];

export type PlannerAlarmEmailOutcome =
  | { readonly sent: true }
  /** `queued` = the provider did not take it and the outbox will try again; otherwise it was refused for good. */
  | { readonly sent: false; readonly queued: boolean; readonly reason: string };

function todayCairo(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(new Date());
}

/** Sends one morning's alarm through the outbox. A provider failure is an answer here, never a throw. */
export async function sendPlannerAlarmEmail(
  input: SendTemplatedEmailInput & { idempotencyKey: string },
  followUp: Omit<PlannerAlarmFollowUp, "kind">,
  send: typeof sendDurableEmail = sendDurableEmail,
): Promise<PlannerAlarmEmailOutcome> {
  try {
    const result = await send(
      { input, sender: "templated" },
      {
        dedupeKey: input.idempotencyKey,
        followUp: { ...followUp, kind: "planner_alarm" },
        // A newer run's figures replace a copy that is still waiting, so nobody reads two of them.
        supersedeKey: `planner_alarm:${followUp.alarm}`,
      },
    );
    if (!result.skipped) return { sent: true };
    return { queued: isQueuedForRetry(result.reason), reason: result.reason || "The email was not sent.", sent: false };
  } catch (error) {
    if (!isQueuedForRetry(error)) throw error;
    return { queued: true, reason: (error as Error).message, sent: false };
  }
}

/** The rule, pure: is a waiting alarm still the one to send? */
export function plannerAlarmRetryVerdict(
  state: { readonly armed: boolean; readonly today: string },
  followUp: Pick<PlannerAlarmFollowUp, "evaluatedOn">,
): FollowUpGate {
  if (!state.armed) return { decision: "skip", reason: "The alarm was switched off after this email failed, so it was not sent." };
  if (followUp.evaluatedOn !== state.today) {
    return { decision: "skip", reason: `These are the stock figures of ${followUp.evaluatedOn}; a later morning's alarm replaces them, so it was not sent.` };
  }
  return { decision: "proceed" };
}

export async function checkPlannerAlarmRetry(followUp: PlannerAlarmFollowUp): Promise<FollowUpGate> {
  const { data, error } = await getSupabaseAdmin()
    .from(PRODPLAN_TABLES.settings)
    .select("alarm_enabled, alarm_dry_run, expiry_alarm_enabled, expiry_alarm_dry_run")
    .eq("id", 1)
    .maybeSingle();
  // A read that fails throws, and the caller leaves the email queued.
  if (error) throw error;
  const arming = followUp.alarm === "reorder" ? resolveAlarmArming(data) : resolveExpiryArming(data);
  return plannerAlarmRetryVerdict({ armed: arming.enabled && !arming.dryRun, today: todayCairo() }, followUp);
}

/** After a late send: the rows and the settings say "sent", exactly as the sweep would have written. */
export async function completePlannerAlarmRetry(followUp: PlannerAlarmFollowUp): Promise<void> {
  const db = getSupabaseAdmin();
  const reorder = followUp.alarm === "reorder";
  const marked = await db
    .from(reorder ? PRODPLAN_TABLES.alarms : PRODPLAN_TABLES.expiryEvents)
    .update({ email_sent: true })
    .eq("evaluated_on", followUp.evaluatedOn)
    .eq("dry_run", false);
  const stamped = await db
    .from(PRODPLAN_TABLES.settings)
    .update(reorder ? { alarm_last_sent_on: followUp.evaluatedOn } : { expiry_last_sent_on: followUp.evaluatedOn })
    .eq("id", 1);
  if (marked.error) throw marked.error;
  if (stamped.error) throw stamped.error;
}

type AlarmRun<T> = { readonly ok: true; readonly result: T } | { readonly error: unknown; readonly ok: false };

async function settle<T>(run: () => Promise<T>): Promise<AlarmRun<T>> {
  try {
    return { ok: true, result: await run() };
  } catch (error) {
    return { error, ok: false };
  }
}

/** Both alarms, one after the other: whatever happens to the reorder one, the expiry one still runs. */
export async function runBothPlannerAlarms<R, E>(sweeps: {
  readonly reorder: () => Promise<R>;
  readonly expiry: () => Promise<E>;
}): Promise<{ readonly reorder: AlarmRun<R>; readonly expiry: AlarmRun<E> }> {
  const reorder = await settle(sweeps.reorder);
  const expiry = await settle(sweeps.expiry);
  return { expiry, reorder };
}
