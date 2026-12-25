import assert from "node:assert/strict";

import { DELETE, PATCH } from "../app/api/attendance/exceptions/[id]/route.ts";
import { POST } from "../app/api/attendance/exceptions/route.ts";
import { clearTelegramGovernanceCache } from "../src/lib/notifications/telegram-governance.ts";
import { withPostgrestStandIn, type Row, type StandIn } from "./support/postgrest-stand-in.ts";

/**
 * "Dispute this day" is no longer silent (owner, 25 Dec 2026: "Fix silent disputes").
 *
 * Presses the real buttons: the portal's Send, HR's Approve and Reject. The real sender runs behind them, against the
 * in-memory database. Every person is made up and nothing leaves the machine.
 */

const HR = { hrId: "B-10", role: "Super Admin" };
const SECOND_HR = { hrId: "B-11", role: "Super Admin" };
const REP = { hrId: "MR-77", role: "Medical Rep" };
const DAY = "2026-12-20";
const REASON = "I was at the hospital with my son";
const TELEGRAM = "api.telegram.org";

const person = (hr_id: string, full_name: string, role: string): Row => ({ employment_status: "active", full_name, hr_id, job_title: role, work_email: `${hr_id.toLowerCase()}@satopharma.com` });
const login = (who: { hrId: string; role: string }): Row => ({ auth_email: `${who.hrId.toLowerCase()}@satopharma.com`, hr_id: who.hrId, is_active: true, login_id: who.hrId, role: who.role });
const channels = (hr_id: string): Row => ({
  email_enabled: true, hr_id, in_app_enabled: true, module_preferences: {}, preferred_channel: "telegram", push_enabled: true,
  quiet_hours_end: null, quiet_hours_start: null, telegram_enabled: true, user_id: hr_id,
});
const connection = (hr_id: string, chat: string): Row => ({ created_at: "2026-11-01T08:00:00Z", hr_id, id: `00000000-0000-4000-8000-0000000000${chat}`, status: "connected", telegram_chat_id: chat, user_id: hr_id });

function office(exceptions: Row[] = []): StandIn {
  return {
    outbound: (seen) => (seen.target === TELEGRAM ? { body: { ok: true, result: { message_id: 7 } }, status: 200 } : null),
    tables: {
      app_auth_users: [login(HR), login(SECOND_HR), login(REP), { ...login({ hrId: "B-12", role: "Super Admin" }), is_active: false }],
      attendance_exceptions: exceptions,
      audit_logs: [],
      employees: [person("B-10", "Hana Reviewer", "HR Manager"), person("B-11", "Second Reviewer", "HR Manager"), person("MR-77", "Rami Rep", "Medical Representative")],
      notification_channel_settings: [{ channel: "telegram", enabled_globally: true }],
      notification_deliveries: [],
      notification_events: [],
      notification_outbox: [],
      notification_preferences: [channels("B-10"), channels("B-11"), channels("MR-77")],
      telegram_connections: [connection("B-10", "51"), connection("B-11", "52"), connection("MR-77", "53")],
    },
  };
}

const waiting = (change: Row = {}): Row => ({
  created_at: "2026-12-21T08:00:00+00:00", employee_hr_id: "MR-77", exception_date: DAY, id: 5, notes: null, reason: REASON,
  requested_by: "MR-77", reviewed_at: null, reviewed_by: null, status: "pending", updated_at: "2026-12-21T08:00:00+00:00", ...change,
});

const said = (event?: Row) => JSON.stringify(event ?? {});

type Who = typeof HR;
const ask = (who: Who, method: string, body?: unknown) =>
  new Request("http://localhost:3000/api/attendance/exceptions", {
    body: body === undefined ? undefined : JSON.stringify(body),
    headers: { "content-type": "application/json", host: "localhost:3000", origin: "http://localhost:3000", "x-phoenix-hr-id": who.hrId, "x-phoenix-role": who.role },
    method,
  });
const dispute = async (who: Who = REP, reason = REASON) => (await POST(ask(who, "POST", { employeeHrId: "MR-77", exceptionDate: DAY, reason }))).status;
const five = { params: Promise.resolve({ id: "5" }) };
const decide = async (decision: "approved" | "rejected", who: Who = HR, notes?: string) => (await PATCH(ask(who, "PATCH", { decision, notes }), five)).status;

/** Runs the presses on the live server's settings, quietly, and gives back who was told what. */
async function pressed(standIn: StandIn, presses: () => Promise<void>) {
  const saved = { error: console.error, log: console.log, warn: console.warn };
  const errors: string[] = [];
  console.error = (...lines: unknown[]) => void errors.push(lines.map(String).join(" "));
  console.log = console.warn = () => undefined;
  try {
    await withPostgrestStandIn(standIn, presses, {
      env: { NODE_ENV: "development", PHOENIX_ENABLE_DEV_AUTH_HEADERS: "true", RAILWAY_ENVIRONMENT_NAME: "production", TELEGRAM_BOT_TOKEN: "stand-in-bot-token-never-sent" },
      resets: [clearTelegramGovernanceCache],
    });
  } finally {
    Object.assign(console, saved);
  }
  const events = standIn.tables.notification_events!;
  const deliveries = standIn.tables.notification_deliveries!;
  // The rule under every case: inside Phoenix and on Telegram, never an email, sent or queued.
  assert.deepEqual(standIn.tables.notification_outbox, [], "no email is queued");
  assert.deepEqual(deliveries.filter((row) => row.channel === "email"), [], "no email is sent");
  return {
    errors,
    events,
    sent: (channel: string) => deliveries.filter((row) => row.channel === channel && row.status === "sent").length,
    told: events.map((event) => `${String(event.employee_hr_id)} ${String(event.event_type)}`).sort(),
  };
}

export async function runAttendanceExceptionNoticesTests(): Promise<void> {
  // 1. The employee disputes a day: everyone who can decide it is told, by name, on both channels.
  const filed = await pressed(office([]), async () => {
    assert.equal(await dispute(), 200);
    assert.equal(await dispute(), 200, "the same press again");
  });
  assert.deepEqual(filed.told, ["B-10 attendance_day_disputed", "B-11 attendance_day_disputed"], "🔴 HEADLINE: HR is told, once each, and an account switched off is not");
  assert.deepEqual([filed.sent("in_app"), filed.sent("telegram")], [2, 2], "on the bell and on Telegram");
  const notice = said(filed.events[0]);
  assert.match(notice, /Rami Rep disputed Sunday 20 December/, "the person by name and the day in words");
  assert.match(notice, /"action_url":"\/attendance\/exceptions"/, "and it opens the page where it is decided");
  assert.doesNotMatch(notice, /hospital with my son/, "the reason stays on the page, not on a lock screen");

  // 2. HR decides: the employee is told the answer, once, however often the same button is pressed.
  const accepted = await pressed(office([waiting()]), async () => {
    assert.equal(await decide("approved", HR, "Seen the hospital paper"), 200);
    assert.equal(await decide("approved"), 200, "the same press again");
  });
  assert.deepEqual(accepted.told, ["MR-77 attendance_day_dispute_decided"], "🔴 HEADLINE: the employee is told the answer, once");
  assert.deepEqual([accepted.sent("in_app"), accepted.sent("telegram")], [1, 1], "on the bell and on Telegram");
  const answer = said(accepted.events[0]);
  assert.match(answer, /HR accepted your dispute for Sunday 20 December\. The day is now excused\./);
  assert.match(answer, /"action_url":"\/employee-portals\/attendance"/, "and it opens their own attendance");
  assert.doesNotMatch(answer, /hospital/, "neither the reason nor HR's note is repeated");

  const refused = await pressed(office([waiting()]), async () => {
    assert.equal(await decide("rejected"), 200);
    assert.equal(await decide("approved"), 200, "HR changes its mind");
  });
  assert.deepEqual(refused.events.map((event) => /did not accept|HR accepted/.exec(said(event))?.[0]), ["did not accept", "HR accepted"], "each answer is told");
  const explained = await pressed(office([waiting()]), async () => assert.equal(await decide("rejected", HR, "Bring the signed form"), 200));
  assert.match(said(explained.events[0]), /stays as it was recorded\. HR left you a note on your attendance page\./, "a refusal with a note says where to read it");
  assert.doesNotMatch(said(explained.events[0]), /signed form/, "and never carries the note itself");
  assert.doesNotMatch(said(refused.events[0]), /left you a note/, "with no note, none is promised");
  const removed = await pressed(office([waiting()]), async () => assert.equal((await DELETE(ask(HR, "DELETE"), five)).status, 200));
  assert.match(said(removed.events[0]), /did not accept/, "removing it is refusing it");
  assert.equal(removed.events.length, 1);
  await pressed(office([]), async () => assert.equal((await DELETE(ask(HR, "DELETE"), five)).status, 200, "removing what is not there still answers as before"));

  // 3. The same day disputed again after a decision is a new dispute, with a new answer.
  const again = await pressed(office([waiting()]), async () => {
    await decide("rejected");
    assert.equal(await dispute(REP, "Here is the hospital paper"), 200);
    await decide("rejected");
  });
  assert.deepEqual(
    again.told,
    ["B-10 attendance_day_disputed", "B-11 attendance_day_disputed", "MR-77 attendance_day_dispute_decided", "MR-77 attendance_day_dispute_decided"],
    "HR is told of the second dispute and the employee of the second answer",
  );

  // 4. HR adds one itself: the other decider is told, never the one who pressed, and no answer goes to someone who asked nothing.
  const added = await pressed(office([]), async () => assert.equal(await dispute(HR), 200));
  assert.deepEqual(added.told, ["B-11 attendance_day_disputed"], "nobody is told of their own press");
  assert.match(said(added.events[0]), /An exception for Rami Rep on Sunday 20 December was added/, "and it does not say the employee disputed it");
  const ownAnswer = await pressed(office([waiting({ requested_by: "B-10" })]), async () => assert.equal(await decide("approved"), 200));
  assert.deepEqual(ownAnswer.told, [], "a day the employee did not dispute is an answer to nobody");
  const own = await pressed(office([waiting({ employee_hr_id: "B-10", requested_by: "B-10" })]), async () => assert.equal(await decide("approved"), 200));
  assert.deepEqual(own.told, [], "nor is a day somebody decided for themselves");

  // 5. Telegram refuses, for good or for now. Every other notice then goes out again as an email; these two never do.
  for (const [body, status, why] of [["Bad Request: chat not found", 400, "a chat that is gone"], ["Internal Server Error", 500, "Telegram is down"]] as const) {
    const standIn = office([waiting()]);
    standIn.outbound = (seen) => (seen.target === TELEGRAM ? { body: { description: body, ok: false }, status } : null);
    const failed = await pressed(standIn, async () => {
      assert.equal(await decide("rejected"), 200);
      assert.equal(await dispute(), 200);
    });
    assert.equal(failed.sent("telegram"), 0, why);
    assert.equal(failed.sent("in_app"), 3, `${why}: the bell has all three, and no second copy`);
  }

  // 6. A notice that cannot be written never undoes the press, and a decision whose "before" cannot be read is still told.
  const unwritable = office([waiting()]);
  unwritable.failWrites = { notification_events: { body: { code: "57014", message: "canceling statement due to statement timeout" }, status: 500 } };
  const lost = await pressed(unwritable, async () => {
    assert.equal(await decide("approved"), 200, "the decision is saved");
    assert.equal(await dispute(), 200, "and so is a dispute");
  });
  assert.equal(unwritable.tables.attendance_exceptions![0]!.status, "pending");
  assert.ok(["answer to the employee failed", "notice to HR failed"].every((line) => lost.errors.some((error) => error.includes(line))), "and each loss is in the error log");
  const unread = office([waiting()]);
  unread.failReads = { attendance_exceptions: (seen) => (seen.params.get("select") === "status,reviewed_at" ? { body: { code: "57014", message: "timeout" }, status: 500 } : null) };
  const blind = await pressed(unread, async () => assert.equal(await decide("approved"), 200));
  assert.deepEqual(blind.told, ["MR-77 attendance_day_dispute_decided"]);
}
