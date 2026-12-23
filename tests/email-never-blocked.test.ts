import assert from "node:assert/strict";

import { parseBrevoWebhookEvent, recordBrevoWebhookEvent } from "../src/lib/email/brevo-webhook-events.ts";
import { parseResendWebhookEvent, recordResendWebhookEvent } from "../src/lib/email/resend-webhook-events.ts";
import { createUnsubscribeToken } from "../src/lib/email/unsubscribe-token.ts";

const { POST: brevoWebhookPost } = await import("../app/api/webhooks/brevo/route.ts");
const { GET: unsubscribeGet, POST: unsubscribePost } = await import("../app/api/email/unsubscribe/[token]/route.ts");

// ─────────────────────────────────────────────────────────────────────────────
// PHOENIX NEVER BLOCKS AN EMAIL ADDRESS (owner, 10 Dec 2026: "never block any email under any
// situation").
//
// On 9 Dec 2026 Yahoo refused ONE job offer for its content and three live work mailboxes were
// blocked for good, the HR Manager's included; they got no email and could not reset a password.
// Now a bounce, a block, a spam report or an unsubscribe is RECORDED and nothing else: no path
// writes email_suppressions, the Brevo event log is never asked to confirm one, and the unsubscribe
// link says plainly that work email cannot be unsubscribed. The send path's half — a recipient on
// that list still gets the email — is executed in tests/support-bot-identity-email.test.ts, case 9.
//
// No network: Supabase's REST API is a stubbed `fetch`, and any other host fails the test.
// ─────────────────────────────────────────────────────────────────────────────

const SUPABASE_URL = "http://email-never-blocked-test.invalid";
const ENV_NAMES = ["NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "BREVO_API_KEY", "BREVO_WEBHOOK_SECRET", "PHOENIX_AUTH_SECRET"] as const;
const WEBHOOK_SECRET = "test-only-brevo-webhook-secret";
const ADDRESS = "someone@example.test";

type Seen = { deliveryRows: number; blockWrites: number; failDeliveryWrites: boolean; otherHosts: string[] };

async function withStubs(run: (seen: Seen) => Promise<void>) {
  const seen: Seen = { blockWrites: 0, deliveryRows: 0, failDeliveryWrites: false, otherHosts: [] };
  const env = process.env as Record<string, string | undefined>;
  const saved = Object.fromEntries(ENV_NAMES.map((name) => [name, env[name]]));
  const savedFetch = globalThis.fetch;
  env.NEXT_PUBLIC_SUPABASE_URL = SUPABASE_URL;
  env.SUPABASE_SERVICE_ROLE_KEY = "test-only-not-a-key";
  env.BREVO_API_KEY = "test-only-brevo-key";
  env.BREVO_WEBHOOK_SECRET = WEBHOOK_SECRET;
  env.PHOENIX_AUTH_SECRET = env.PHOENIX_AUTH_SECRET || "test-only-auth-secret-for-unsubscribe-tokens";
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = new URL(String(input instanceof Request ? input.url : input));
    if (url.origin === SUPABASE_URL) {
      if (url.pathname.endsWith("/email_delivery_events")) {
        // A write the database refuses, for case 3b: a plain 400, which is never read as a duplicate.
        if (seen.failDeliveryWrites) {
          return new Response(JSON.stringify({ code: "22P02", message: "the write was refused" }), { headers: { "content-type": "application/json" }, status: 400 });
        }
        seen.deliveryRows += 1;
      } else if (url.pathname.endsWith("/email_suppressions")) seen.blockWrites += 1;
      else throw new Error(`unexpected table ${url.pathname}`);
      return new Response(null, { status: 201 });
    }
    seen.otherHosts.push(`${url.origin}${url.pathname}`);
    throw new Error(`unexpected fetch ${url.origin}${url.pathname}`);
  }) as typeof fetch;
  try {
    await run(seen);
  } finally {
    globalThis.fetch = savedFetch;
    for (const name of ENV_NAMES) {
      if (saved[name] === undefined) delete env[name];
      else env[name] = saved[name];
    }
  }
}

export async function runEmailNeverBlockedTests(): Promise<void> {
  // ── 1. Resend: every bounce shape and a complaint are recorded, never a block ────────────────
  const resendEvents: Array<[string, Record<string, unknown>]> = [
    ["the 9 Dec content refusal", { type: "email.bounced", data: { bounce: { type: "Transient", subType: "ContentRejected" } } }],
    ["a mailbox that does not exist", { type: "email.bounced", data: { bounce: { type: "Permanent", subType: "General", diagnosticCode: ["smtp; 552 1 Requested mail action aborted, mailbox not found"] } } }],
    ["a disabled mailbox", { type: "email.bounced", data: { bounce: { type: "Permanent", subType: "General" } } }],
    ["a spam complaint", { type: "email.complained", data: {} }],
  ];
  for (const [label, event] of resendEvents) {
    await withStubs(async (seen) => {
      const payload = { ...event, data: { email_id: "R-1", to: [ADDRESS], ...(event.data as object) } };
      assert.deepEqual(await recordResendWebhookEvent(parseResendWebhookEvent(payload as never, `evt-${label}`)), { duplicate: false });
      assert.equal(seen.deliveryRows, 1, `Resend, ${label}: the event is recorded`);
      assert.equal(seen.blockWrites, 0, `🔴 Resend, ${label}: the address is never blocked`);
    });
  }

  // ── 2. Brevo: every event that used to block is recorded, Brevo is never asked ───────────────
  for (const event of ["hard_bounce", "soft_bounce", "blocked", "invalid_email", "spam", "unsubscribed"]) {
    await withStubs(async (seen) => {
      const row = parseBrevoWebhookEvent({ email: ADDRESS, event, "message-id": "<m-1@smtp-relay.mailin.fr>", ts_event: 1_800_000_000 });
      assert.deepEqual(await recordBrevoWebhookEvent(row), { duplicate: false });
      assert.equal(seen.deliveryRows, 1, `Brevo ${event}: the event is recorded`);
      assert.equal(seen.blockWrites, 0, `🔴 Brevo ${event}: the address is never blocked`);
      assert.deepEqual(seen.otherHosts, [], `Brevo ${event}: Brevo's event log is never asked`);
    });
  }

  // ── 3. The Brevo route end to end: answered 200, recorded, no block ──────────────────────────
  await withStubs(async (seen) => {
    const response = await brevoWebhookPost(
      new Request("https://phoenix-hr.satopharma.com/api/webhooks/brevo", {
        body: JSON.stringify({ email: ADDRESS, event: "spam", "message-id": "<m-2@smtp-relay.mailin.fr>", ts_event: 1_800_000_000 }),
        headers: { authorization: `Bearer ${WEBHOOK_SECRET}`, "content-type": "application/json" },
        method: "POST",
      }),
    );
    assert.equal(response.status, 200, "Brevo is answered 200, so it does not retry or give up on the webhook");
    assert.deepEqual(await response.json(), { duplicates: 0, ok: true, recorded: 1 });
    assert.equal(seen.blockWrites, 0, "🔴 a spam report through the route blocks nobody");
  });

  // ── 3b. An event the database refuses: logged, and Brevo is STILL answered 200 ───────────────
  // Brevo drops a webhook on any 5xx (.claude/rules/notifications.md), so one event that could not be
  // written must never cost every later one. Until 23 Dec 2026 this answered 503.
  await withStubs(async (seen) => {
    seen.failDeliveryWrites = true;
    const savedLog = console.log;
    const savedError = console.error;
    console.log = () => {};
    console.error = () => {};
    try {
      const response = await brevoWebhookPost(
        new Request("https://phoenix-hr.satopharma.com/api/webhooks/brevo", {
          body: JSON.stringify({ email: ADDRESS, event: "delivered", "message-id": "<m-3@smtp-relay.mailin.fr>", ts_event: 1_800_000_000 }),
          headers: { authorization: `Bearer ${WEBHOOK_SECRET}`, "content-type": "application/json" },
          method: "POST",
        }),
      );
      assert.equal(response.status, 200, "🔴 an event that could not be written is never answered 5xx");
      assert.deepEqual(await response.json(), { duplicates: 0, ok: false, recorded: 0 }, "and the answer says it was not recorded");
      assert.equal(seen.deliveryRows, 0);
    } finally {
      console.log = savedLog;
      console.error = savedError;
    }
  });

  // ── 4. The unsubscribe link of an older email: honest page, no block ─────────────────────────
  await withStubs(async (seen) => {
    const token = createUnsubscribeToken(ADDRESS, "birthday");
    const context = { params: Promise.resolve({ token }) };
    const page = await unsubscribeGet(new Request(`https://phoenix-hr.satopharma.com/api/email/unsubscribe/${token}`), context);
    assert.equal(page.status, 200);
    const html = await page.text();
    assert.match(html, /cannot be unsubscribed\. You will keep receiving them\./, "the page says the truth: nothing was switched off");
    assert.doesNotMatch(html, /You have been unsubscribed/, "🔴 the page never claims an unsubscribe that did not happen");
    const oneClick = await unsubscribePost(new Request(`https://phoenix-hr.satopharma.com/api/email/unsubscribe/${token}`, { method: "POST" }), {
      params: Promise.resolve({ token }),
    });
    assert.equal(oneClick.status, 400, "a mail app's one-click POST is refused, not pretended");
    assert.equal(seen.blockWrites, 0, "🔴 neither click blocks the address");
  });
}
