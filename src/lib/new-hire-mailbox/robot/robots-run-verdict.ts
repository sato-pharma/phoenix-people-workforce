/**
 * What the daily mailbox-robots run tells its own heartbeat, `phoenix-mailbox-robots`.
 *
 * WHY THIS EXISTS (deep audit, 4 Dec 2026). The new-hire robot could not sign in to Turbify on 23
 * mornings in a row, from 12 Nov to 4 Dec, and the heartbeat recorded `success` on every one of them.
 * Each robot pass "never throws" on purpose: it was written to ride the leaver sweep, whose own switch
 * answers a different question ("is a leaver holding a live mailbox?") and must not go red because a
 * robot could not sign in. Since 14 Nov the two passes run on their OWN route with their OWN
 * heartbeat, and that route kept the old reasoning: it pinged `success` whenever the passes returned,
 * which they always do. So the one switch that exists to say "the robots failed" could never say it,
 * the stranded/failing alarm never fired, and the new-error Telegram (once per new error) was the
 * only notice anyone ever got, on 12 Nov.
 *
 * A pass FAILED, for this heartbeat, when it was switched on and:
 *   - could not run at all (`error`: the sign-in was refused, the driver could not be built), or
 *   - refused the whole run before touching anything (`blocked`), or
 *   - had a mailbox fail in the console (`failed > 0`).
 * So did the mailbox watch (24 Dec 2026) when it could not read the whole list or could not reach the
 * website: silence from it must only ever mean that every current employee has a mailbox.
 * A switched-off pass, a dry run's plan, a gate's refusal for a person to read (`refused`), a
 * deferral, a mailbox the console showed ALREADY EXISTS (`existing` — counted apart from `failed`
 * since 4 Dec 2026, when eleven of them turned this heartbeat red on its first honest run) and a
 * half-finished mailbox (`partial` — the console shows it made but its invitation could not be proved
 * or written down; each is logged at ERROR as `new_hire_robot_partial`, and the next run finds it
 * Pending and either writes the invitation down, sends it, or counts it `failed`) are NOT failures.
 */

import type { RobotSweepReport } from "@/lib/mailbox-offboarding/robot/sweep-hook";
import type { MailboxWatchReport } from "@/lib/turbify/mailbox-watch-pass";

import type { JoinerSweepReport } from "./sweep-hook";

/** Each pass's reason is cut here, so the heartbeat detail and its alert stay readable. */
export const ROBOT_FAILURE_DETAIL_CHARS = 700;

function clip(text: string): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > ROBOT_FAILURE_DETAIL_CHARS ? `${flat.slice(0, ROBOT_FAILURE_DETAIL_CHARS - 1)}…` : flat;
}

/**
 * Null when the run did its job; otherwise one line naming each pass that failed and why, for
 * `pingDeadMansSwitch(..., "fail", detail)`.
 */
export function mailboxRobotsRunFailure(
  robot: RobotSweepReport,
  joiner: JoinerSweepReport,
  watch?: MailboxWatchReport,
): string | null {
  const failures: string[] = [];

  if (robot.enabled) {
    if (robot.error) failures.push(`The leaver mailbox robot could not run: ${clip(robot.error)}`);
    else if ((robot.result?.failed ?? 0) > 0) {
      failures.push(`The leaver mailbox robot failed on ${robot.result?.failed} mailbox(es) in the Turbify console.`);
    }
  }

  if (joiner.enabled) {
    if (joiner.error) failures.push(`The new-hire mailbox robot could not run: ${clip(joiner.error)}`);
    else if (joiner.result?.blocked) failures.push(`The new-hire mailbox robot refused the whole run: ${clip(joiner.result.blocked)}`);
    else if ((joiner.result?.failed ?? 0) > 0) {
      failures.push(`The new-hire mailbox robot failed on ${joiner.result?.failed} mailbox(es) in the Turbify console.`);
    }
  }

  if (watch?.enabled && watch.error) failures.push(`The mailbox watch could not run: ${clip(watch.error)}`);

  return failures.length > 0 ? failures.join(" | ") : null;
}
