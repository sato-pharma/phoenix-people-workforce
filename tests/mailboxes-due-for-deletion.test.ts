import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

import type { TurbifyConsoleDriver } from "../src/lib/mailbox-offboarding/robot/driver.ts";
import { runTurbifyRevocationRobot } from "../src/lib/mailbox-offboarding/robot/runner.ts";
import { ROBOT_ACTOR } from "../src/lib/mailbox-offboarding/robot/safety.ts";
import { mailboxRobotsRunFailure } from "../src/lib/new-hire-mailbox/robot/robots-run-verdict.ts";
import { telegramNotificationText } from "../src/lib/notifications/telegram.ts";
import { dueForDeletionNotice, tellMailboxesDueForDeletion } from "../src/lib/turbify/mailboxes-due-for-deletion.ts";
import { stripComments } from "./support/comment-strip.ts";
import { withPostgrestStandIn, type Row, type StandIn } from "./support/postgrest-stand-in.ts";

// Every person here is made up. Nothing leaves the machine.

const NOW = new Date("2027-01-25T06:21:00Z");
const TODAY = "2027-01-25";
const address = (hrId: string) => `${hrId.toLowerCase()}@satopharma.com`;

const leaver = (hr_id: string, change: Row = {}): Row => ({
  employment_status: "resigned",
  full_name: `Leaver ${hr_id}`,
  hire_date: "2020-01-01",
  hr_id,
  last_working_date: "2026-12-08",
  work_email: address(hr_id),
  ...change,
});

/** Reset by the robot on 18 Jan 2027, so exactly 7 days before NOW. */
const mailbox = (hrId: string, change: Row = {}): Row => ({
  app_passwords_cleared_at: null,
  app_passwords_cleared_by: null,
  disposition: null,
  disposition_at: null,
  disposition_by: null,
  employee_hr_id: hrId,
  employee_name: `Leaver ${hrId}`,
  forwarding_expires_on: null,
  forwarding_to: null,
  id: `task-${hrId}`,
  job_title: "Medical Representative",
  last_working_date: "2026-12-08",
  note: null,
  opened_at: "2026-12-17T03:28:04Z",
  opened_by: "system:resignation",
  password_reset_at: "2027-01-18T08:45:00Z",
  password_reset_by: ROBOT_ACTOR,
  reason: null,
  revoked_at: null,
  source: "resignation",
  status: "in_progress",
  work_email: address(hrId),
  ...change,
});

const database = (employees: Row[], tasks: Row[], admin = true): StandIn => ({
  tables: {
    app_auth_users: admin ? [{ auth_email: "admin@example.com", hr_id: "B-10", is_active: true, role: "Super Admin" }] : [],
    employees,
    mailbox_offboarding_tasks: tasks,
    notification_deliveries: [],
    notification_events: [],
  },
});

/** 1. WHO IS NAMED: due by the robot's own rule and still in Turbify. On the day, then weekly, on Telegram, never by email. */
export async function runMailboxesDueForDeletionTests() {
  const employees = [
    leaver("L-1", { nickname: "Lina One" }),
    leaver("L-2"),
    leaver("L-3"),
    leaver("L-4"),
    leaver("L-5"),
    leaver("L-6"),
    leaver("L-7", { work_email: null }),
    leaver("N-1", { employment_status: "active", last_working_date: null, work_email: address("L-7") }),
  ];
  const standIn = database(employees, [
    mailbox("L-1"),
    mailbox("L-2", { password_reset_at: "2027-01-12T08:45:00Z" }),
    mailbox("L-3", { password_reset_at: "2027-01-20T08:45:00Z" }), // due on 27 Jan
    mailbox("L-4", { password_reset_by: "B-10" }),
    mailbox("L-5", { disposition: "retained" }),
    mailbox("L-6"), // already gone from Turbify
    mailbox("L-7"), // the address is a new hire's now
  ]);
  const inTurbify = ["L-1", "L-2", "L-3", "L-4", "L-5", "L-7"].map((hrId) => address(hrId).toUpperCase());
  const told = () => standIn.tables.notification_events!.map((row) => row.subject);

  await withPostgrestStandIn(standIn, async (seen) => {
    assert.equal(await tellMailboxesDueForDeletion(inTurbify, NOW), 2);
    assert.deepEqual(told(), ["2 leavers' mailboxes are due for deletion"]);
    const body = JSON.stringify(standIn.tables.notification_events![0]);
    assert.match(body, /days ago: Leaver L-2 \(l-2@satopharma\.com\), Lina One \(l-1@satopharma\.com\)\./, "both by the name we use, the longest-waiting first");

    assert.equal(await tellMailboxesDueForDeletion(inTurbify, new Date("2027-01-26T06:21:00Z")), 2);
    assert.equal(told().length, 1, "the next morning says nothing new");
    assert.equal(await tellMailboxesDueForDeletion(inTurbify, new Date("2027-01-27T06:21:00Z")), 3);
    assert.deepEqual(told().slice(1), ["3 leavers' mailboxes are due for deletion"], "told the morning somebody new falls due, not the week after");
    const withoutL2 = inTurbify.filter((one) => one !== address("L-2").toUpperCase());
    assert.equal(await tellMailboxesDueForDeletion(withoutL2, new Date("2027-01-28T06:21:00Z")), 2);
    assert.equal(told().length, 2, "deleting one brings no new message");
    assert.equal(await tellMailboxesDueForDeletion(withoutL2, new Date("2027-02-01T06:21:00Z")), 2);
    assert.equal(told().length, 3, "again the week after, while any are left");

    assert.equal(await tellMailboxesDueForDeletion(["somebody.else@satopharma.com"], new Date("2027-02-08T06:21:00Z")), 0);
    assert.equal(told().length, 3, "all gone from Turbify: nobody is told");

    const written = new Set(seen.filter((entry) => entry.kind === "write").map((entry) => entry.table));
    assert.ok(!written.has("mailbox_offboarding_tasks") && !written.has("notification_outbox"), `the register is not touched and no email is queued: ${[...written].join()}`);
  });
  const [notice] = standIn.tables.notification_events!;
  assert.deepEqual([notice!.employee_hr_id, notice!.event_type, notice!.module], ["B-10", "mailboxes_due_for_deletion", "system"]);
  const channels = standIn.tables.notification_deliveries!.map((row) => row.channel);
  assert.ok(channels.includes("telegram") && !channels.includes("email"), `Telegram and never email: ${channels.join()}`);

  await withPostgrestStandIn(database([leaver("L-1")], [mailbox("L-1")], false), async () => {
    await assert.rejects(tellMailboxesDueForDeletion([address("L-1")], NOW), /nobody to tell/);
  });

  // Read as Telegram sends it: one block, cut without a word at its own limit.
  const sent = (count: number, displayName: string, workEmail: string) =>
    telegramNotificationText(dueForDeletionNotice(Array.from({ length: count }, () => ({ displayName, workEmail }))));
  assert.equal(
    sent(1, "Lina One", "l-1@satopharma.com"),
    "Lina One's mailbox is due for deletion\n\n"
      + "Lina One (l-1@satopharma.com) has left, and the password was reset at least 7 days ago. "
      + "A phone or Outlook that was already set up can still get company email until the mailbox is deleted. "
      + "Phoenix deletes no mailbox. To delete it, open https://ecp.turbify.com/satopharma.com, search for the address, press More actions, then Delete. All its emails are deleted for good. "
      + 'Then record it on Mailbox Revocation as "Mailbox deleted". To keep it, record "Left running deliberately". '
      + "This message comes when somebody new is due, and once a week while this one is left.",
  );
  assert.match(
    sent(34, "A Leaver With Four Very Long Names", "a.leaver.with.a.very.long.address@satopharma.com"),
    /^34 leavers' mailboxes [\s\S]* and 14 more\. .*while any are left\.$/,
    "however many are due, the end of the message still arrives",
  );
}

/**
 * 2. THE ROBOT LEAVES THEM ALONE. It used to plan a delete it could not carry out, so every due mailbox was a
 * failure each morning and the robots' heartbeat went red over it.
 */
export async function runRobotLeavesDueMailboxesAloneTests() {
  const calls: string[] = [];
  const driver: TurbifyConsoleDriver = {
    close: async () => void calls.push("close"),
    resetPassword: async (one) => (calls.push(`reset ${one}`), "done"),
    signIn: async () => void calls.push("sign in"),
  };
  await withPostgrestStandIn(database([leaver("L-1"), leaver("L-2")], [mailbox("L-1"), mailbox("L-2")]), async (seen) => {
    const result = await runTurbifyRevocationRobot({ driver, enabled: true, todayIso: TODAY });
    assert.deepEqual(
      { due: result.dueForDeletion, failed: result.failed, outcomes: result.outcomes, refused: result.refused },
      { due: 2, failed: 0, outcomes: [], refused: 0 },
      "counted, and neither a failure nor a refusal",
    );
    assert.deepEqual(calls, [], "it does not even sign in for them");
    assert.equal(seen.filter((entry) => entry.kind === "write").length, 0);

    const off = { dryRun: true, enabled: false, error: null, ran: false, result: null };
    assert.equal(mailboxRobotsRunFailure({ dryRun: false, enabled: true, error: null, ran: true, result }, off as never), null, "the heartbeat stays green");
  });

  // Owner, 23 Dec 2026: no automated deletion. Nothing in the robot can delete a mailbox or record one as deleted.
  const folder = new URL("../src/lib/mailbox-offboarding/robot/", import.meta.url);
  const files = readdirSync(folder).filter((name) => name.endsWith(".ts"));
  assert.ok(files.includes("runner.ts") && files.includes("turbify-console.ts"), files.join());
  for (const name of files) {
    const code = stripComments(readFileSync(new URL(name, folder), "utf8"));
    assert.doesNotMatch(code, /deleteMailbox|deleteUser|disposition: "deleted"/, `${name} holds no way to delete a mailbox`);
  }
}
