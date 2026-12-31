/**
 * The leavers' mailboxes that are due for deletion, named to the Super Admin the morning somebody falls due
 * and once a week while any is left (owner, 24 Dec 2026: "Make it a list", then 7 days after the reset
 * rather than 30, because only deleting the mailbox stops a phone that is already set up).
 *
 * 🔴 PHOENIX DELETES NONE OF THEM (owner, 23 Dec 2026: no automated deletion). The leavers' robot used to
 * plan a delete it could not carry out, so from 23 Jan 2027 it would have failed every morning and hidden a
 * real failure behind the same red heartbeat. He reads the names, deletes in Turbify and records it.
 *
 * Who is due is the robot's own rule (`decideRobotAction`, `due_for_deletion`), so an address that has gone
 * to a new hire since the reset is never on the list. It runs on the WEBSITE, from the list the robot service
 * posts every morning, for the reason missing-mailboxes.ts gives: a mailbox already gone is not named.
 */

import { getEmployeeDirectoryRows } from "@/lib/employees/employee-directory";
import { currentCairoDateOnlyIso } from "@/lib/i18n/format";
import { toRobotFacts } from "@/lib/mailbox-offboarding/robot/runner";
import { decideRobotAction, ROBOT_MIN_DAYS_BEFORE_DELETE, type RobotEmployeeFacts } from "@/lib/mailbox-offboarding/robot/safety";
import { getMailboxOffboardingDashboardData } from "@/lib/mailbox-offboarding/service";
import type { MailboxOffboardingTask } from "@/lib/mailbox-offboarding/types";
import { createSystemNotification } from "@/lib/notifications/system";
import { cairoIsoWeekKey } from "@/lib/observability/search-console-index-watch";
import { resolveSuperAdminRecipients } from "@/lib/private-calendar/notify-admin";

import { MAILBOX_LIST_URL } from "./mailbox-list";
import { MAILBOXES_PAGE, mailboxesInWords, type NamedMailbox } from "./missing-mailboxes";

type DueMailbox = NamedMailbox & { taskId: string };

/** Due by the robot's rule and still in Turbify, the longest-waiting first. */
export function mailboxesDueForDeletion(input: {
  addresses: readonly string[];
  directory: RobotEmployeeFacts[];
  tasks: readonly MailboxOffboardingTask[];
  todayIso: string;
}): DueMailbox[] {
  const inTurbify = new Set(input.addresses.map((address) => address.trim().toLowerCase()));
  const names = new Map(input.directory.map((person) => [person.hrId.toLowerCase(), person.displayName]));
  return input.tasks
    .filter((task) => {
      const decision = decideRobotAction({ directory: input.directory, enabled: true, task, todayIso: input.todayIso });
      return decision.action === null
        && decision.refusal === "due_for_deletion"
        && inTurbify.has(task.workEmail.trim().toLowerCase());
    })
    .sort((left, right) => String(left.passwordResetAt).localeCompare(String(right.passwordResetAt)))
    .map((task) => ({
      displayName: names.get(task.employeeHrId.toLowerCase()) ?? task.employeeName,
      taskId: task.id,
      workEmail: task.workEmail,
    }));
}

/** Sentences, not lines: Telegram sends a system notice as one block. */
export function dueForDeletionNotice(due: readonly NamedMailbox[]): { message: string; title: string } {
  const one = due.length === 1;
  return {
    message: [
      one
        ? `${mailboxesInWords(due)} has left, and the password was reset at least ${ROBOT_MIN_DAYS_BEFORE_DELETE} days ago.`
        : `These people have left, and their passwords were reset at least ${ROBOT_MIN_DAYS_BEFORE_DELETE} days ago: ${mailboxesInWords(due)}.`,
      `A phone or Outlook that was already set up can still get company email until the mailbox is deleted.`,
      `Phoenix deletes no mailbox. To delete ${one ? "it" : "one"}, open ${MAILBOX_LIST_URL}, search for the address, press More actions, then Delete. All its emails are deleted for good.`,
      `Then record it on Mailbox Revocation as "Mailbox deleted". To keep ${one ? "it" : "one"}, record "Left running deliberately".`,
      `This message comes when somebody new is due, and once a week while ${one ? "this one is" : "any are"} left.`,
    ].join("\n\n"),
    title: one ? `${due[0].displayName}'s mailbox is due for deletion` : `${due.length} leavers' mailboxes are due for deletion`,
  };
}

/**
 * Tell the Super Admin which leavers' mailboxes are due: the whole list, the morning somebody new falls due
 * and once per Cairo week while any is left.
 *
 * The key is the week and the last one to fall due, so deleting the others never brings the message again.
 */
export async function tellMailboxesDueForDeletion(addresses: readonly string[], now: Date = new Date()): Promise<number> {
  const [register, people] = await Promise.all([
    getMailboxOffboardingDashboardData(),
    getEmployeeDirectoryRows({ includeInactive: true }),
  ]);
  const due = mailboxesDueForDeletion({
    addresses,
    directory: toRobotFacts(people),
    tasks: register.tasks,
    todayIso: currentCairoDateOnlyIso(now),
  });
  if (due.length === 0) return 0;

  const recipients = await resolveSuperAdminRecipients();
  if (recipients.length === 0) {
    throw new Error(`${due.length} leaver mailbox(es) are due for deletion and there is nobody to tell: no active Super Admin was found.`);
  }
  const newest = due[due.length - 1].taskId;
  const { message, title } = dueForDeletionNotice(due);
  await Promise.all(
    recipients.map(({ hrId }) =>
      createSystemNotification({
        actionUrl: MAILBOXES_PAGE,
        actorId: "mailbox-watch",
        // Never email: operator-watch-channel-guard.ts holds the same rule when Telegram fails.
        channels: ["in_app", "telegram", "push"],
        eventType: "mailboxes_due_for_deletion",
        message,
        metadata: { idempotencyKey: `mailboxes-due-for-deletion:${cairoIsoWeekKey(now.getTime())}:${newest}:${hrId}` },
        module: "system",
        priority: "normal",
        recipientHrId: hrId,
        telegram: { ctaLabel: "Open Mailboxes", ctaUrl: MAILBOXES_PAGE },
        title,
      }),
    ),
  );
  return due.length;
}
