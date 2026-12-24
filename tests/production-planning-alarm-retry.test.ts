import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { RetryableEmailError } from "@/lib/email/email-errors.ts";
import { runDurableEmail, openDurableEmailRow } from "@/lib/notifications/durable-email.ts";
import { completeDurableEmailFollowUp, checkDurableEmailFollowUp } from "@/lib/notifications/durable-email-follow-up.ts";
import {
  claimNotificationOutboxRow,
  deliverDirectEmailOutboxRow,
  retryDirectEmailOutboxRow,
  type NotificationOutboxRow,
} from "@/lib/notifications/email.ts";
import {
  plannerAlarmRetryVerdict,
  runBothPlannerAlarms,
  sendPlannerAlarmEmail,
  type PlannerAlarm,
} from "@/lib/production-planning/alarm-email.ts";

import { stripComments } from "./support/comment-strip.ts";
import { withPostgrestStandIn, type StandIn } from "./support/postgrest-stand-in.ts";

/**
 * ONE PROVIDER TIMEOUT NEVER LOSES THE DAY'S STOCK ALARM (24 Dec 2026).
 *
 * At 06:11 that morning Brevo did not answer in time. The reorder email was gone for the day, and the
 * error took the expiry sweep with it. These cases run the REAL outbox code against the in-memory
 * database, with a provider that times out first and answers second. Nothing leaves the machine.
 */

const TIMEOUT = "brevo: Brevo request failed: The operation was aborted due to timeout";
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(new Date());

type Senders = Parameters<typeof deliverDirectEmailOutboxRow>[1];

function templatedSender(answer: () => Promise<unknown>, seen: unknown[]): Senders {
  return {
    sendPhoenixEmail: async () => {
      throw new Error("the plain sender must not be reached");
    },
    sendTemplatedEmail: async (input: unknown) => {
      seen.push(input);
      return answer();
    },
  } as unknown as Senders;
}

function database(alarm: PlannerAlarm): { standIn: StandIn; events: string } {
  const events = alarm === "reorder" ? "prodplan_alarm_events" : "prodplan_expiry_events";
  return {
    events,
    standIn: {
      tables: {
        notification_outbox: [],
        [events]: [
          { dry_run: false, email_sent: false, evaluated_on: today, id: "real" },
          { dry_run: true, email_sent: false, evaluated_on: today, id: "dry" },
          { dry_run: false, email_sent: false, evaluated_on: "2026-01-01", id: "older" },
        ],
        prodplan_settings: [
          {
            alarm_dry_run: false,
            alarm_enabled: true,
            alarm_last_sent_on: "2026-01-01",
            expiry_alarm_dry_run: false,
            expiry_alarm_enabled: true,
            expiry_last_sent_on: "2026-01-01",
            id: 1,
          },
        ],
      },
    },
  };
}

const input = (alarm: PlannerAlarm) => ({
  context: { detailsTable: "<table></table>", subject: "Materials" },
  idempotencyKey: `prodplan-${alarm}:${today}:4:0.5`,
  origin: { eventType: `production_${alarm}_alarm`, module: "production_planning" },
  templateKey: `production_planning_${alarm}` as const,
});

async function testATimeoutIsRetriedAndTheRecordCatchesUp(alarm: PlannerAlarm) {
  const { events, standIn } = database(alarm);
  await withPostgrestStandIn(standIn, async () => {
    const morning: unknown[] = [];
    const outcome = await sendPlannerAlarmEmail(input(alarm), { alarm, evaluatedOn: today }, (message, options) =>
      runDurableEmail(message, options, {
        deliver: (row) =>
          deliverDirectEmailOutboxRow(row, templatedSender(async () => { throw new RetryableEmailError(TIMEOUT); }, morning)),
        open: openDurableEmailRow,
        sendDirect: async () => { throw new Error("the direct fallback must not run while the outbox can be written"); },
      }),
    );
    assert.deepEqual(
      outcome,
      { queued: true, reason: `Queued for retry: ${TIMEOUT}`, sent: false },
      `${alarm}: a timeout is an answer the sweep can carry on from, never a throw`,
    );
    assert.equal(morning.length, 1);

    const outbox = standIn.tables.notification_outbox!;
    assert.equal(outbox.length, 1, `${alarm}: the email is waiting, not lost`);
    assert.equal(outbox[0]!.status, "failed");
    assert.ok(Date.parse(String(outbox[0]!.next_attempt_at)) > Date.now(), "with a time to be tried again");
    const rowOf = (id: string) => standIn.tables[events]!.find((row) => row.id === id)!;
    assert.equal(rowOf("real").email_sent, false, "nothing says sent while it is not");

    // Five minutes later the queue tries again, with the real check and the real bookkeeping.
    const claimed = await claimNotificationOutboxRow(String(outbox[0]!.id));
    assert.ok(claimed);
    const later: unknown[] = [];
    const delivery = await retryDirectEmailOutboxRow(claimed as NotificationOutboxRow, {
      check: checkDurableEmailFollowUp,
      complete: completeDurableEmailFollowUp,
      deliver: (row) => deliverDirectEmailOutboxRow(row, templatedSender(async () => ({ id: "msg-1", skipped: false }), later)),
    });
    assert.equal(delivery.outcome, "sent", `${alarm}: the second try goes`);
    assert.deepEqual(later, morning, "the very same email, to the same people");
    assert.equal(outbox[0]!.status, "sent");
    assert.equal(rowOf("real").email_sent, true, "the morning's rows now say sent");
    assert.equal(rowOf("dry").email_sent, false, "a dry-run row is never marked");
    assert.equal(rowOf("older").email_sent, false, "nor another day's");
    const settings = standIn.tables.prodplan_settings![0]!;
    assert.equal(settings[alarm === "reorder" ? "alarm_last_sent_on" : "expiry_last_sent_on"], today);
    assert.equal(settings[alarm === "reorder" ? "expiry_last_sent_on" : "alarm_last_sent_on"], "2026-01-01", "the other alarm's date is untouched");
  });
}

async function testASwitchedOffAlarmIsNotSentLate() {
  for (const off of [{ alarm_enabled: false }, { alarm_dry_run: true }]) {
    const { standIn } = database("reorder");
    Object.assign(standIn.tables.prodplan_settings![0]!, off);
    await withPostgrestStandIn(standIn, async () => {
      const gate = await checkDurableEmailFollowUp({ alarm: "reorder", evaluatedOn: today, kind: "planner_alarm" });
      assert.equal(gate.decision, "skip", `switched off since (${JSON.stringify(off)}): the waiting copy is closed unsent`);
      const other = await checkDurableEmailFollowUp({ alarm: "expiry", evaluatedOn: today, kind: "planner_alarm" });
      assert.equal(other.decision, "proceed", "the expiry alarm has its own switches");
    });
  }

  const { standIn } = database("reorder");
  standIn.failReads = { prodplan_settings: { body: { message: "down" }, status: 500 } };
  await withPostgrestStandIn(standIn, async () => {
    const gate = await checkDurableEmailFollowUp({ alarm: "reorder", evaluatedOn: today, kind: "planner_alarm" });
    assert.equal(gate.decision, "later", "switches that cannot be read leave it queued, never sent on a guess");
  });
}

export async function runProductionPlanningAlarmRetryTests() {
  await testATimeoutIsRetriedAndTheRecordCatchesUp("reorder");
  await testATimeoutIsRetriedAndTheRecordCatchesUp("expiry");
  await testASwitchedOffAlarmIsNotSentLate();

  assert.equal(plannerAlarmRetryVerdict({ armed: true, today: "2026-12-24" }, { evaluatedOn: "2026-12-24" }).decision, "proceed");
  assert.equal(
    plannerAlarmRetryVerdict({ armed: true, today: "2026-12-25" }, { evaluatedOn: "2026-12-24" }).decision,
    "skip",
    "yesterday's stock figures are never sent today",
  );

  // A refusal that will not change keeps its own reason; a fault that is not a provider's still throws.
  const refused = await sendPlannerAlarmEmail(input("reorder"), { alarm: "reorder", evaluatedOn: today }, async () => ({
    reason: "Template is inactive.",
    skipped: true,
  }));
  assert.deepEqual(refused, { queued: false, reason: "Template is inactive.", sent: false });
  await assert.rejects(
    sendPlannerAlarmEmail(input("reorder"), { alarm: "reorder", evaluatedOn: today }, async () => { throw new Error("a bug"); }),
    /a bug/,
  );

  // Neither alarm can silence the other.
  const ran: string[] = [];
  const run = await runBothPlannerAlarms({
    expiry: async () => { ran.push("expiry"); return "checked"; },
    reorder: async () => { ran.push("reorder"); throw new Error("reorder broke"); },
  });
  assert.deepEqual(ran, ["reorder", "expiry"], "a failed reorder alarm still lets the expiry alarm run");
  assert.equal(run.reorder.ok, false);
  assert.deepEqual(run.expiry, { ok: true, result: "checked" });

  const route = stripComments(readFileSync("app/api/cron/production-planning-reorder/route.ts", "utf8"));
  assert.match(route, /await runBothPlannerAlarms\(\{/, "the scheduled route runs both through that");
  for (const sweep of ["reorder", "expiry"]) {
    const code = stripComments(readFileSync(`src/lib/production-planning/${sweep}-sweep.ts`, "utf8"));
    assert.doesNotMatch(code, /sendTemplatedEmail\(/, `the ${sweep} email never goes round the outbox`);
  }
}
