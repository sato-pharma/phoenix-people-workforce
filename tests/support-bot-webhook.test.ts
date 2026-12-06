import assert from "node:assert/strict";
import { createHash } from "node:crypto";

import { supportWebhookVerdict } from "../src/lib/support-bot/webhook-auth.ts";

const { POST } = await import("../app/api/integrations/telegram-support/webhook/route.ts");

// ─────────────────────────────────────────────────────────────────────────────
// THE PHOENIX SUPPORT WEBHOOK FAILS CLOSED, AND IT IS NOT THE NOTIFICATION BOT'S.
//
// Phoenix Support is a SEPARATE Telegram bot (owner, 5 Dec 2026: "I want a separate Telegram channel
// rather than the notification channel"). Its webhook answers an update only when this bot's own key is
// set, a secret exists, and Telegram's header carries exactly that secret:
//   • no key  → 500 in every environment, development included (a local server reads production);
//   • a key but no header, or a wrong one → 403;
//   • the notification bot's key configures nothing here, and its secret opens nothing here.
// A refused update reaches nothing: `fetch` throws if anything tries to leave, and no call is made.
// ─────────────────────────────────────────────────────────────────────────────

const ENV_NAMES = ["NODE_ENV", "NOTIFICATION_WEBHOOK_SECRET", "TELEGRAM_BOT_TOKEN", "TELEGRAM_SUPPORT_BOT_TOKEN", "TELEGRAM_SUPPORT_WEBHOOK_SECRET"] as const;
type EnvName = (typeof ENV_NAMES)[number];

const SUPPORT_KEY = "test-only-support-bot-key";
const SUPPORT_SECRET = "test-only-support-webhook-secret";
const NOTIFICATION_SECRET = "test-only-notification-webhook-secret";

async function withEnv(values: Partial<Record<EnvName, string>>, run: (calls: string[]) => Promise<void>) {
  const env = process.env as Record<string, string | undefined>;
  const saved = Object.fromEntries(ENV_NAMES.map((name) => [name, env[name]]));
  const savedFetch = globalThis.fetch;
  const calls: string[] = [];
  for (const name of ENV_NAMES) {
    if (values[name] === undefined) delete env[name];
    else env[name] = values[name];
  }
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    calls.push(String(input instanceof Request ? input.url : input));
    throw new Error("no network in this test");
  }) as typeof fetch;
  try {
    await run(calls);
  } finally {
    globalThis.fetch = savedFetch;
    for (const name of ENV_NAMES) {
      if (saved[name] === undefined) delete env[name];
      else env[name] = saved[name];
    }
  }
}

function update(headers: Record<string, string> = {}): Request {
  return new Request("http://localhost:3000/api/integrations/telegram-support/webhook", {
    body: JSON.stringify({ message: { chat: { id: 1, type: "private" }, from: { id: 1 }, text: "hello" }, update_id: 1 }),
    headers: { "content-type": "application/json", ...headers },
    method: "POST",
  });
}

async function answer(response: Response) {
  const body = (await response.json()) as { error?: string };
  return { error: body.error, status: response.status };
}

const NOT_CONFIGURED = { error: "support_bot_not_configured", status: 500 };
const FORBIDDEN = { error: "support_bot_forbidden", status: 403 };

export async function runSupportBotWebhookTests(): Promise<void> {
  // 1. No key for THIS bot: refused everywhere — even with a secret, even with the header that secret
  //    would expect, and even while the notification bot is fully configured.
  for (const nodeEnv of ["development", "test", "production"]) {
    await withEnv(
      { NODE_ENV: nodeEnv, NOTIFICATION_WEBHOOK_SECRET: NOTIFICATION_SECRET, TELEGRAM_BOT_TOKEN: "test-only-notification-bot-key", TELEGRAM_SUPPORT_WEBHOOK_SECRET: SUPPORT_SECRET },
      async (calls) => {
        assert.deepEqual(await answer(await POST(update())), NOT_CONFIGURED, `🔴 with no support-bot key an update is refused (NODE_ENV=${nodeEnv})`);
        assert.deepEqual(
          await answer(await POST(update({ "x-telegram-bot-api-secret-token": SUPPORT_SECRET }))),
          NOT_CONFIGURED,
          `🔴 the notification bot's key never stands in for the support bot's (NODE_ENV=${nodeEnv})`,
        );
        assert.equal(calls.length, 0, "a refused update reaches nothing");
      },
    );
  }

  // 2. A key but no secret of any kind: still not configured — never "open because nothing is set".
  await withEnv({ NODE_ENV: "development", TELEGRAM_SUPPORT_BOT_TOKEN: SUPPORT_KEY }, async (calls) => {
    assert.deepEqual(await answer(await POST(update())), NOT_CONFIGURED, "🔴 a key with no secret refuses every update");
    assert.equal(calls.length, 0, "a refused update reaches nothing");
  });

  // 3. Key and secret: no header and a wrong header are both refused.
  await withEnv({ NODE_ENV: "development", TELEGRAM_SUPPORT_BOT_TOKEN: SUPPORT_KEY, TELEGRAM_SUPPORT_WEBHOOK_SECRET: SUPPORT_SECRET }, async (calls) => {
    assert.deepEqual(await answer(await POST(update())), FORBIDDEN, "🔴 no header, no update");
    assert.deepEqual(await answer(await POST(update({ "x-telegram-bot-api-secret-token": "wrong" }))), FORBIDDEN, "🔴 a wrong header, no update");
    assert.equal(calls.length, 0, "a refused update reaches nothing");
    // The same check does say yes to the right header, so the refusals above are not "always no".
    assert.equal(supportWebhookVerdict(SUPPORT_SECRET), "accepted", "the right header is accepted");
    assert.equal(supportWebhookVerdict(`${SUPPORT_SECRET}x`), "refused", "one extra character is refused");
  });

  // 4. With only the shared notification secret, this bot's secret is DERIVED from it under its own
  //    label: the notification bot's own secret, sent here, opens nothing.
  await withEnv({ NODE_ENV: "production", NOTIFICATION_WEBHOOK_SECRET: NOTIFICATION_SECRET, TELEGRAM_SUPPORT_BOT_TOKEN: SUPPORT_KEY }, async (calls) => {
    assert.deepEqual(
      await answer(await POST(update({ "x-telegram-bot-api-secret-token": NOTIFICATION_SECRET }))),
      FORBIDDEN,
      "🔴 the notification bot's secret does not open the support bot's webhook",
    );
    assert.equal(calls.length, 0, "a refused update reaches nothing");
    const derived = createHash("sha256").update(`phoenix-support-bot-webhook:${NOTIFICATION_SECRET}`).digest("hex");
    assert.notEqual(derived, NOTIFICATION_SECRET);
    assert.equal(supportWebhookVerdict(derived), "accepted", "the derived secret is the one Telegram is given for this bot");
    assert.equal(supportWebhookVerdict(NOTIFICATION_SECRET), "refused");
    assert.equal(supportWebhookVerdict(null), "refused");
  });
}
