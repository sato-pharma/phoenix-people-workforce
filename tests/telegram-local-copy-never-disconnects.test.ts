import assert from "node:assert/strict";

import { createSystemNotification, processTelegramDeliveryRetries } from "../src/lib/notifications/system.ts";
import { speaksForTheLiveTelegramBot } from "../src/lib/notifications/telegram-delivery-errors.ts";
import { clearTelegramGovernanceCache } from "../src/lib/notifications/telegram-governance.ts";
import { outboundCalls, withPostgrestStandIn, type Row, type Seen, type StandIn } from "./support/postgrest-stand-in.ts";

/**
 * A local copy of Phoenix never disconnects anybody's Telegram.
 *
 * Read on 23 Dec 2026: 18 reps whose Telegram worked had been marked `failed` in production. Each time a decision had
 * been made on a local copy, whose settings hold the TEST bot beside production's database: Telegram told the test bot
 * "chat not found", the sender took that as permanent, and every later message was skipped as "not connected". The same
 * chats took the live bot's messages minutes before and after.
 *
 * Runs the real sender and the real retry drain against the in-memory PostgREST. Nothing leaves the machine.
 *   1. off Railway, "chat not found" leaves the connection alone and the message waits, due now, with no second copy;
 *   2. the live server's next drain sends that same message;
 *   3. on Railway the answer still counts: the connection is flagged, as before.
 */

const REP = { hrId: "MR-77", login: "MR-77" };
const TELEGRAM_HOST = "api.telegram.org";

const world = (): Record<string, Row[]> => ({
  app_auth_users: [{ hr_id: REP.hrId, is_active: true, login_id: REP.login }],
  employees: [{ employment_status: "active", full_name: "Stand In", hr_id: REP.hrId }],
  notification_channel_settings: [{ channel: "telegram", enabled_globally: true }],
  notification_deliveries: [],
  notification_events: [],
  notification_preferences: [
    { email_enabled: true, hr_id: REP.hrId, in_app_enabled: true, module_preferences: {}, preferred_channel: "telegram", push_enabled: false, quiet_hours_end: null, quiet_hours_start: null, telegram_enabled: true, user_id: REP.login },
  ],
  telegram_connections: [{ created_at: "2026-11-01T08:00:00Z", hr_id: REP.hrId, id: "00000000-0000-4000-8000-0000000000c1", status: "connected", telegram_chat_id: "501", user_id: REP.login }],
});

const chatNotFound: StandIn["outbound"] = (seen) =>
  seen.target === TELEGRAM_HOST ? { body: { description: "Bad Request: chat not found", ok: false }, status: 400 } : null;
const delivers: StandIn["outbound"] = (seen) => (seen.target === TELEGRAM_HOST ? { body: { ok: true, result: { message_id: 77 } }, status: 200 } : null);

async function quietly(standIn: StandIn, railway: string, body: () => Promise<unknown>): Promise<Seen[]> {
  const saved = { error: console.error, log: console.log, warn: console.warn };
  console.error = console.log = console.warn = () => undefined;
  try {
    return await withPostgrestStandIn(standIn, async () => void (await body()), {
      env: { RAILWAY_ENVIRONMENT_NAME: railway, TELEGRAM_BOT_TOKEN: "stand-in-bot-token-never-sent" },
      resets: [clearTelegramGovernanceCache],
    });
  } finally {
    Object.assign(console, saved);
  }
}

const notify = () =>
  createSystemNotification({
    channels: ["telegram"],
    eventType: "validation_not_confirmed",
    message: "It is back under To validate.",
    module: "phoenix_crm",
    recipientHrId: REP.hrId,
    recipientUserId: REP.login,
    title: "Validate again: stand-in",
  });

const telegramRow = (standIn: StandIn) => standIn.tables.notification_deliveries.find((row) => row.channel === "telegram");

export async function runTelegramLocalCopyNeverDisconnectsTests(): Promise<void> {
  assert.equal(speaksForTheLiveTelegramBot({}), false, "a local copy does not");
  assert.equal(speaksForTheLiveTelegramBot({ RAILWAY_ENVIRONMENT_NAME: " " }), false, "a blank name is no server");
  assert.equal(speaksForTheLiveTelegramBot({ RAILWAY_ENVIRONMENT_NAME: "production" }), true, "the live server does");

  // 1. The local copy.
  const standIn: StandIn = { outbound: chatNotFound, tables: world() };
  const local = await quietly(standIn, "", notify);
  assert.equal(outboundCalls(local).filter((call) => call.target === TELEGRAM_HOST).length, 1, "the test bot was asked, once");
  assert.equal(standIn.tables.telegram_connections[0].status, "connected", "🔴 HEADLINE: the person's live connection is left alone");
  assert.equal(telegramRow(standIn)?.status, "failed", "the message is open for the retry");
  assert.ok(Date.parse(String(telegramRow(standIn)?.next_attempt_at)) <= Date.now(), "and due at once");
  assert.equal(standIn.tables.notification_events.length, 1, "no second copy is raised: the message itself is on its way");

  // 2. The live server's drain. The table fills these two itself (attempts 0, max_attempts 5); the stand-in does not.
  Object.assign(telegramRow(standIn) ?? {}, { attempts: 0, max_attempts: 5 });
  standIn.outbound = delivers;
  await quietly(standIn, "production", () => processTelegramDeliveryRetries());
  assert.equal(telegramRow(standIn)?.status, "sent", "🔴 the live server sends it");

  // 3. The live server's own "chat not found" still counts.
  const live: StandIn = { outbound: chatNotFound, tables: world() };
  await quietly(live, "production", notify);
  assert.equal(live.tables.telegram_connections[0].status, "failed", "a chat the live bot cannot find is flagged for reconnecting, as before");
  assert.equal(telegramRow(live)?.status, "skipped", "and its message is closed");
}
