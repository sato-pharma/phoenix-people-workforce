import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { linkTelegramConnection } from "../src/lib/notifications/settings.ts";
import {
  ORPHANED_DELIVERY_CLAIM_REASON,
  processDeferredDeliveryRetries,
  processPushDeliveryRetries,
  processTelegramDeliveryRetries,
} from "../src/lib/notifications/system.ts";
import { hashTelegramToken, telegramWebhookSecretToken } from "../src/lib/notifications/telegram.ts";
import { clearTelegramGovernanceCache } from "../src/lib/notifications/telegram-governance.ts";
import { stripComments } from "./support/comment-strip.ts";
import { outboundCalls, withPostgrestStandIn, writesTo, type Row, type Seen, type StandIn } from "./support/postgrest-stand-in.ts";
import { quietHoursAroundNow } from "./support/quiet-hours-window.ts";

/**
 * What a delivery row and a Telegram link say after the send — why this exists.
 *
 * Six defects found reading the notification module on 23 Dec 2026, each one a write whose outcome
 * nobody read or a check made once and never again:
 *  - quiet hours held a Telegram message or a phone alert for ONE hour, then the retry drain sent it
 *    inside the window (only the email drain asked again);
 *  - a retry that went out wrote `sent` and threw the answer away, so a write the database refused
 *    left the row open and the next drain sent the same message again;
 *  - the deferred-email drain closed any pending email row with no stored payload as `skipped`,
 *    the bare claim of an email being sent at that moment included;
 *  - one connect link opened from two chats at once connected both, and the last write won;
 *  - the switch that turns Telegram on was saved after the link, unread: connected, and silent;
 *  - a connect link opened in a group saved the GROUP as that person's Telegram.
 *
 * Everything below runs the real functions against the in-memory PostgREST. Nothing leaves the machine.
 */

const REP = { hrId: "MR-77", login: "mr.seventy.seven" };
const TELEGRAM_HOST = "api.telegram.org";
const HOUR_MS = 60 * 60 * 1000;
const EVENT_ID = "00000000-0000-4000-8000-0000000000aa";
const CONNECT_TOKEN = "stand-in-connect-link";
const WEBHOOK_SECRET = "stand-in-webhook-secret";

const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

/** A delivery row as the quiet-hours hold writes it: pending, its payload stored, due now. */
function heldRow(channel: "telegram" | "push", overrides: Row = {}): Row {
  const notice = { eventType: "closing_published", message: "CNS, November.", module: "sales", title: "Monthly Closing published" };
  return {
    attempts: 0,
    channel,
    created_at: minutesAgo(90),
    id: `00000000-0000-4000-8000-00000000000${channel === "telegram" ? 1 : 2}`,
    idempotency_key: `stand-in:${channel}:${REP.login}`,
    last_error: "Deferred by quiet hours.",
    max_attempts: 5,
    metadata: {
      quietHours: true,
      retry: true,
      ...(channel === "telegram" ? { telegram: { ...notice, chatId: "501" } } : { push: { ...notice, externalId: REP.hrId } }),
    },
    next_attempt_at: minutesAgo(30),
    notification_event_id: EVENT_ID,
    provider: channel,
    provider_message_id: null,
    recipient_address: null,
    recipient_hr_id: REP.hrId,
    recipient_user_id: REP.login,
    sent_at: null,
    status: "pending",
    updated_at: minutesAgo(90),
    ...overrides,
  };
}

function world(quiet: { end: string; start: string } | null, deliveries: Row[]): Record<string, Row[]> {
  return {
    notification_channel_settings: [{ channel: "telegram", enabled_globally: true }],
    notification_deliveries: deliveries,
    notification_preferences: [
      { email_enabled: true, hr_id: REP.hrId, in_app_enabled: true, module_preferences: {}, preferred_channel: "telegram", push_enabled: true, quiet_hours_end: quiet?.end ?? null, quiet_hours_start: quiet?.start ?? null, telegram_enabled: true, user_id: REP.login },
    ],
    telegram_connections: [{ created_at: minutesAgo(600), hr_id: REP.hrId, id: "00000000-0000-4000-8000-0000000000c1", status: "connected", telegram_chat_id: "501", user_id: REP.login }],
  };
}

/** Telegram takes the message: the answer a real send gets, from memory. */
const telegramDelivers: StandIn["outbound"] = (seen) => (seen.target === TELEGRAM_HOST ? { body: { ok: true, result: { message_id: 77 } }, status: 200 } : null);
const telegramCalls = (seen: Seen[]) => outboundCalls(seen).filter((call) => call.target === TELEGRAM_HOST);
const REFUSED = { body: { code: "XX000", message: "the write was refused" }, status: 400 };

async function onStandIn(standIn: StandIn, body: () => Promise<void>): Promise<Seen[]> {
  const saved = { error: console.error, log: console.log, warn: console.warn };
  console.error = () => undefined;
  console.log = () => undefined;
  console.warn = () => undefined;
  try {
    return await withPostgrestStandIn(standIn, body, {
      env: { NOTIFICATION_WEBHOOK_SECRET: WEBHOOK_SECRET, TELEGRAM_BOT_TOKEN: "stand-in-bot-token-never-sent" },
      resets: [clearTelegramGovernanceCache],
    });
  } finally {
    console.error = saved.error;
    console.log = saved.log;
    console.warn = saved.warn;
  }
}

const delivery = (standIn: StandIn, channel: string) => (standIn.tables.notification_deliveries ?? []).find((row) => row.channel === channel);

/** A row waiting on its connect link. */
function waitingConnection(): Row {
  return {
    connect_token_expires_at: new Date(Date.now() + HOUR_MS).toISOString(),
    connect_token_hash: hashTelegramToken(CONNECT_TOKEN),
    connect_token_used_at: null,
    created_at: minutesAgo(5),
    disabled_at: null,
    failure_reason: null,
    hr_id: REP.hrId,
    id: "00000000-0000-4000-8000-0000000000c2",
    linked_at: null,
    status: "pending",
    telegram_chat_id: null,
    telegram_username: null,
    updated_at: minutesAgo(5),
    user_id: REP.login,
  };
}

export async function runDeliveryRetryOutcomeTests(): Promise<void> {
  // ── 1. Quiet hours hold a Telegram message and a phone alert for the whole window ───────────────────
  {
    const standIn: StandIn = { outbound: telegramDelivers, tables: world(quietHoursAroundNow(), [heldRow("telegram"), heldRow("push")]) };
    const startedAt = Date.now();
    const seen = await onStandIn(standIn, async () => {
      await processTelegramDeliveryRetries();
      await processPushDeliveryRetries();
    });
    assert.equal(outboundCalls(seen).length, 0, "🔴 HEADLINE: inside the person's quiet hours the retry drains send nothing — no Telegram message, no phone alert");
    for (const channel of ["telegram", "push"]) {
      const row = delivery(standIn, channel);
      assert.equal(row?.status, "pending", `${channel}: the held row is still waiting`);
      assert.equal(row?.attempts, 0, `${channel}: waiting spends no attempt`);
      const next = Date.parse(String(row?.next_attempt_at));
      assert.ok(next >= startedAt + HOUR_MS - 5_000 && next <= Date.now() + HOUR_MS + 5_000, `${channel}: it is asked again in an hour, not on the next tick`);
    }
  }

  // The control: the same held message once the window is over goes out, once, and is recorded sent.
  {
    const standIn: StandIn = { outbound: telegramDelivers, tables: world(null, [heldRow("telegram")]) };
    const seen = await onStandIn(standIn, async () => {
      await processTelegramDeliveryRetries();
    });
    assert.equal(telegramCalls(seen).length, 1, "outside quiet hours the held message is sent");
    assert.equal(delivery(standIn, "telegram")?.status, "sent");
    assert.equal(delivery(standIn, "telegram")?.provider_message_id, "77");
  }

  // A row quiet hours never held (a send that failed) is not held by them on its retry either: only
  // `metadata.quietHours` rows wait, so a notice allowed through quiet hours still retries inside them.
  {
    const failed = heldRow("telegram", { metadata: { retry: true, telegram: { chatId: "501", eventType: "closing_published", message: "CNS, November.", module: "sales", title: "Monthly Closing published" } }, status: "failed" });
    const standIn: StandIn = { outbound: telegramDelivers, tables: world(quietHoursAroundNow(), [failed]) };
    const seen = await onStandIn(standIn, async () => {
      await processTelegramDeliveryRetries();
    });
    assert.equal(telegramCalls(seen).length, 1, "a failed send that was never held retries inside quiet hours as before");
  }

  // ── 2. A retry that went out is recorded sent even when the database refuses the first write ─────────
  {
    const standIn: StandIn = {
      failWrites: { notification_deliveries: (seen) => (seen.method === "PATCH" && (seen.body as Row | null)?.status === "sent" ? REFUSED : null) },
      outbound: telegramDelivers,
      tables: world(null, [heldRow("telegram")]),
    };
    const seen = await onStandIn(standIn, async () => {
      await processTelegramDeliveryRetries();
      await processTelegramDeliveryRetries();
    });
    assert.equal(delivery(standIn, "telegram")?.status, "sent", "🔴 HEADLINE: a message that went out is recorded sent although the first write was refused — left open, the next drain sends it again");
    assert.equal(telegramCalls(seen).length, 1, "and it is sent exactly once across two drains");
    const replays = writesTo(seen, "notification_deliveries").filter((entry) => entry.method === "POST");
    assert.equal(replays.length, 1, "the refused outcome is written again through the notification outbox");
    assert.equal(replays[0]?.params.get("on_conflict"), "idempotency_key", "as an upsert on the row's own key");
    assert.equal(delivery(standIn, "telegram")?.notification_event_id, EVENT_ID, "which keeps the row's own event");
  }

  // ── 3. An email in flight is never closed as skipped ───────────────────────────────────────────────
  {
    const bare = (id: string, touched: string): Row => ({ ...heldRow("telegram"), channel: "email", created_at: touched, id, idempotency_key: `stand-in:email:${id}`, last_error: null, metadata: {}, next_attempt_at: null, provider: "email", updated_at: touched });
    const inFlight = "00000000-0000-4000-8000-0000000000e1";
    const killed = "00000000-0000-4000-8000-0000000000e2";
    const standIn: StandIn = { tables: world(null, [bare(inFlight, minutesAgo(1)), bare(killed, minutesAgo(30))]) };
    await onStandIn(standIn, async () => {
      await processDeferredDeliveryRetries();
    });
    const byId = (id: string) => (standIn.tables.notification_deliveries ?? []).find((row) => row.id === id);
    assert.equal(byId(inFlight)?.status, "pending", "🔴 HEADLINE: the bare claim of an email being sent right now is left alone — closed, a sent email reads as skipped");
    assert.equal(byId(inFlight)?.last_error, null);
    assert.equal(byId(killed)?.status, "skipped", "a claim nobody touched for half an hour is closed");
    assert.equal(byId(killed)?.last_error, ORPHANED_DELIVERY_CLAIM_REASON);
  }

  // ── 4. One connect link connects one chat ──────────────────────────────────────────────────────────
  {
    const standIn: StandIn = { tables: { notification_preferences: [], telegram_connections: [waitingConnection()] } };
    let outcomes: PromiseSettledResult<unknown>[] = [];
    await onStandIn(standIn, async () => {
      outcomes = await Promise.allSettled([
        linkTelegramConnection({ chatId: "501", token: CONNECT_TOKEN }),
        linkTelegramConnection({ chatId: "999", token: CONNECT_TOKEN }),
      ]);
    });
    const connected = outcomes.map((outcome, index) => (outcome.status === "fulfilled" ? ["501", "999"][index] : null)).filter(Boolean);
    const refused = outcomes.filter((outcome): outcome is PromiseRejectedResult => outcome.status === "rejected");
    assert.equal(connected.length, 1, "🔴 HEADLINE: two STARTs carrying the same link at the same moment connect ONE chat");
    assert.match(String((refused[0]?.reason as Error | undefined)?.message), /already used/, "and the other is told the link was already used");
    const row = standIn.tables.telegram_connections?.[0];
    assert.equal(row?.status, "connected");
    assert.equal(row?.telegram_chat_id, connected[0], "the chat that was told it is connected is the chat that holds the notices");
    assert.equal(row?.connect_token_hash, null, "and the link is used up");
    assert.equal((standIn.tables.notification_preferences ?? []).find((preference) => preference.user_id === REP.login)?.telegram_enabled, true, "with the Telegram switch on");
  }

  // The switch could not be saved: nothing is reported as connected, and the link is still good.
  {
    const standIn: StandIn = { failWrites: { notification_preferences: REFUSED }, tables: { notification_preferences: [], telegram_connections: [waitingConnection()] } };
    let thrown: unknown = null;
    await onStandIn(standIn, async () => {
      try {
        await linkTelegramConnection({ chatId: "501", token: CONNECT_TOKEN });
      } catch (error) {
        thrown = error;
      }
    });
    assert.ok(thrown, "🔴 HEADLINE: a link whose Telegram switch could not be saved is not reported as connected — connected and switched off, every notice is skipped");
    const row = standIn.tables.telegram_connections?.[0];
    assert.equal(row?.status, "pending", "the connection is left waiting");
    assert.equal(row?.telegram_chat_id, null);
    assert.equal(row?.connect_token_used_at, null, "and the link is not used up, so Telegram's re-send of START tries it again");
  }

  // ── 5. A connect link opened in a group connects nobody ────────────────────────────────────────────
  {
    const { POST } = await import("../app/api/integrations/telegram/webhook/route.ts");
    const start = (message: Record<string, unknown>) =>
      new Request("https://phoenix.test/api/integrations/telegram/webhook", {
        body: JSON.stringify({ message }),
        headers: { "content-type": "application/json", "x-telegram-bot-api-secret-token": String(telegramWebhookSecretToken()) },
        method: "POST",
      });
    const inGroup: StandIn = { outbound: telegramDelivers, tables: { notification_preferences: [], telegram_connections: [waitingConnection()] } };
    let status = 0;
    const seen = await onStandIn(inGroup, async () => {
      status = (await POST(start({ chat: { id: -100123, type: "supergroup" }, from: { id: 42 }, text: `/start@PhoenixBot ${CONNECT_TOKEN}` }))).status;
    });
    assert.equal(status, 200, "Telegram is answered 200, so it does not send the update again");
    assert.equal(inGroup.tables.telegram_connections?.[0]?.status, "pending", "🔴 HEADLINE: a connect link opened in a group connects nobody — the group would receive that person's notices");
    assert.equal(inGroup.tables.telegram_connections?.[0]?.telegram_chat_id, null);
    assert.equal(writesTo(seen, "telegram_connections").length, 0, "nothing is written, and the link stays good for the person's own chat");
    assert.equal(telegramCalls(seen).length, 1, "and the chat is told to open the link privately");

    const ownChat: StandIn = { outbound: telegramDelivers, tables: { notification_preferences: [], telegram_connections: [waitingConnection()] } };
    await onStandIn(ownChat, async () => {
      status = (await POST(start({ chat: { id: 501, type: "private" }, from: { id: 501 }, text: `/start ${CONNECT_TOKEN}` }))).status;
    });
    assert.equal(status, 200);
    assert.equal(ownChat.tables.telegram_connections?.[0]?.status, "connected", "the same link in the person's own private chat connects as before");
    assert.equal(String(ownChat.tables.telegram_connections?.[0]?.telegram_chat_id), "501");
  }

  // ── 6. One failed Telegram notice sends its fallback once ──────────────────────────────────────────
  // The fallback sent at the failure and the flag stored for the retries are ONE value: stored as "not
  // attempted", the retries running out sent the same email, bell notice and phone alert a second time.
  {
    const system = stripComments(readFileSync(new URL("../src/lib/notifications/system.ts", import.meta.url), "utf8"));
    const from = system.indexOf("const fallsBackNow =");
    assert.ok(from > 0, "the transient-failure branch works the fallback out once");
    const branch = system.slice(from, from + 4000);
    assert.match(branch, /emailAttempted: emailAttempted \|\| fallsBackNow,/, "🔴 the retry payload records the fallback that is about to be sent");
    assert.match(branch, /if \(fallsBackNow\) \{\s*const fallback = await createSystemNotification\(/, "and the send is gated by that same value");
    assert.ok(branch.indexOf("emailAttempted: emailAttempted || fallsBackNow,") < branch.indexOf("if (fallsBackNow) {"), "stored before it is sent");
  }
}
