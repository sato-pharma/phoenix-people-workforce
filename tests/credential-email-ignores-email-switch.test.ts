import assert from "node:assert/strict";

import { outboundCalls, withPostgrestStandIn, type Row, type Seen, type StandIn } from "./support/postgrest-stand-in.ts";

import { requestPasswordResetCode } from "../src/lib/auth/password-setup.ts";
import { CREDENTIAL_EMAIL_KINDS } from "../src/lib/email/transactional-types.ts";
import { stoppedByEmailSwitch } from "../src/lib/notifications/email-switch.ts";
import { createSystemNotification } from "../src/lib/notifications/system.ts";

/**
 * AN ACCOUNT EMAIL IS SENT WHATEVER THE PERSON'S EMAIL SWITCH SAYS (owner, 6 Dec 2026: "Always send them").
 *
 * Anybody may switch email off in their notification settings. The email branch of
 * createSystemNotificationForRecipient skipped EVERY module on that switch, so a reset code, a
 * set-your-password link, a temporary password and the Phoenix Support identity code were skipped
 * too — while the reset page answers "a code has been sent" for every account. The person waited for
 * a code that was never sent and had no way to reset their own password.
 *
 * Measured on production before the change (6 Dec 2026, read-only): 2 of 198 preference rows have
 * email off, both active people; neither has asked for a reset code since, and 0 of the 214 account
 * emails ever recorded were skipped for the switch. Nobody was locked out; this closes the door.
 *
 * The rule is one pure function (stoppedByEmailSwitch) reading only the stamp the send site sets.
 * Section 1 pins the function; sections 2 to 4 EXECUTE the real send against the in-memory PostgREST
 * for a person whose switch is off, and read what was sent and what the delivery row says. Section 2
 * is the control that makes the rest mean something: it proves the stand-in's switch is really read
 * (a missing or unreadable preference row falls back to email ON, which would pass sections 3 and 4
 * for the wrong reason) and that every other email still obeys it.
 *
 * Nobody here has quiet hours: whether an account email waits for them is a separate rule.
 */

const REP = { email: "rep.seventy.eight@stand-in.invalid", hrId: "MR-78", login: "mr.seventy.eight", name: "Stand-in Rep" };
const PROVIDER_HOST = "api.resend.com";

/** Mail is switched on and addressed for real (no test redirect); the provider is the interceptor below. */
const MAIL_ON: Record<string, string> = {
  EMAIL_NOTIFICATIONS_ENABLED: "true",
  NOTIFICATION_EMAIL_FROM: "Phoenix Workforce <hr@stand-in.invalid>",
  PHOENIX_AUTH_SECRET: "stand-in-auth-secret-0123456789abcdef0123456789",
  PHOENIX_EMAIL_DELIVERY_MODE: "production",
  PHOENIX_EMAIL_FORCE_TESTING: "false",
  RESEND_API_KEY: "re_stand_in_never_sent",
};

function world(emailEnabled: boolean): Record<string, Row[]> {
  return {
    app_auth_users: [
      { auth_email: "phx-rep@auth.phoenix.local", email: null, force_password_reset: false, hr_id: REP.hrId, is_active: true, is_test_persona: false, login_id: REP.login, name: REP.name, role: "Medical Rep", session_version: 1 },
    ],
    employees: [{ employment_status: "active", full_name: REP.name, hr_id: REP.hrId, manager_hr_id: null, work_email: REP.email }],
    notification_preferences: [
      { email_enabled: emailEnabled, hr_id: REP.hrId, in_app_enabled: true, module_preferences: {}, preferred_channel: "email", push_enabled: true, quiet_hours_end: null, quiet_hours_start: null, telegram_enabled: false, user_id: REP.login },
    ],
  };
}

type Run<T> = { result: T | null; seen: Seen[]; standIn: StandIn; thrown: unknown };

/**
 * One call of a real function against the stand-in, for a person whose email switch is as given.
 * Nothing leaves the machine: the stand-in records every outbound call, and the mail provider's
 * answer alone is replaced by a 200 with a message id after the call has been recorded.
 */
async function withEmailSwitch<T>(emailEnabled: boolean, body: () => Promise<T>): Promise<Run<T>> {
  const standIn: StandIn = { tables: world(emailEnabled) };
  let result: T | null = null;
  let thrown: unknown = null;
  const quietLog = console.log;
  const quietError = console.error;
  const quietWarn = console.warn;
  console.log = () => undefined;
  console.error = () => undefined;
  console.warn = () => undefined;
  let seen: Seen[] = [];
  try {
    seen = await withPostgrestStandIn(
      standIn,
      async () => {
        const standInFetch = globalThis.fetch;
        globalThis.fetch = (async (target: RequestInfo | URL, init?: RequestInit) => {
          const answer = await standInFetch(target, init);
          const host = new URL(target instanceof Request ? target.url : String(target)).host;
          if (host === PROVIDER_HOST) {
            return new Response(JSON.stringify({ id: "stand-in-message" }), { headers: { "content-type": "application/json" }, status: 200 });
          }
          return answer;
        }) as typeof fetch;
        try {
          result = await body();
        } catch (error) {
          thrown = error;
        } finally {
          globalThis.fetch = standInFetch;
        }
      },
      { env: MAIL_ON },
    );
  } finally {
    console.log = quietLog;
    console.error = quietError;
    console.warn = quietWarn;
  }
  return { result, seen, standIn, thrown };
}

const providerCalls = (seen: Seen[]) => outboundCalls(seen).filter((call) => call.target === PROVIDER_HOST);
const rows = (standIn: StandIn, table: string) => standIn.tables[table] ?? [];
const emailDeliveries = (standIn: StandIn) => rows(standIn, "notification_deliveries").filter((row) => row.channel === "email");

/** An ordinary notice by email: no credential stamp, under a module that is not an account module. */
function ordinaryEmail(key: string) {
  return createSystemNotification({
    actorId: "system",
    channels: ["email"],
    email: { recipients: [REP.email], subject: "Stand-in notice", summary: "Stand-in notice.", title: "Stand-in notice" },
    eventType: "announcement",
    message: "Stand-in notice.",
    metadata: { idempotencyKey: `stand-in-email-switch-ordinary:${key}` },
    module: "system",
    recipientHrId: REP.hrId,
    title: "Stand-in notice",
  });
}

export async function runCredentialEmailIgnoresEmailSwitchTests(): Promise<void> {
  // Every check runs, and the failure names each one that broke.
  const failures: string[] = [];
  async function check(name: string, body: () => void | Promise<void>): Promise<void> {
    try {
      await body();
    } catch (error) {
      failures.push(`[${name}] ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  // ── 1. The rule itself: what the email switch stops ───────────────────────────────────────────────
  await check("rule: the switch stops every email but an account email", () => {
    for (const kind of CREDENTIAL_EMAIL_KINDS) {
      assert.equal(
        stoppedByEmailSwitch({ credentialEmail: kind, emailEnabled: false }),
        false,
        `HEADLINE: a ${kind} email is never stopped by the person's email switch — it is the only way back into an account they cannot open`,
      );
    }
    assert.deepEqual(
      [null, undefined, "", "not_a_credential_kind", true].map((credentialEmail) => stoppedByEmailSwitch({ credentialEmail, emailEnabled: false })),
      [true, true, true, true, true],
      "every other email obeys the switch: no stamp, an empty stamp and a made-up stamp are all stopped when the person switched email off",
    );
    assert.deepEqual(
      [null, "not_a_credential_kind", ...CREDENTIAL_EMAIL_KINDS].map((credentialEmail) => stoppedByEmailSwitch({ credentialEmail, emailEnabled: true })),
      [null, "not_a_credential_kind", ...CREDENTIAL_EMAIL_KINDS].map(() => false),
      "with email switched on the switch stops nothing",
    );
  });

  // ── 2. The control: the switch is really read, and every other email still obeys it ───────────────
  await check("switch off: an ordinary email is skipped (the control)", async () => {
    const { result, seen, standIn } = await withEmailSwitch(false, () => ordinaryEmail("off"));
    assert.deepEqual(
      {
        deliveries: result?.deliveries.map((delivery) => [delivery.channel, delivery.status, delivery.reason]),
        sent: providerCalls(seen).length,
        stored: emailDeliveries(standIn).map((row) => [row.status, row.last_error]),
      },
      {
        deliveries: [["email", "skipped", "Email notifications are disabled for this user."]],
        sent: 0,
        stored: [["skipped", "Email disabled by preference."]],
      },
      "control: this person's switch is off and is read — an ordinary email is skipped for it, and nothing reaches the mail provider",
    );
  });
  await check("switch on: the same ordinary email is sent (the control's other half)", async () => {
    const { result, seen } = await withEmailSwitch(true, () => ordinaryEmail("on"));
    assert.deepEqual(
      { deliveries: result?.deliveries.map((delivery) => [delivery.channel, delivery.status]), sent: providerCalls(seen).length },
      { deliveries: [["email", "sent"]], sent: 1 },
      "control: with the switch on the very same email is sent, so the skip above is the switch's doing and nothing else's",
    );
  });

  // ── 3. The real reset-code request, from a person who switched email off ──────────────────────────
  await check("switch off: the reset code is still emailed", async () => {
    const { seen, standIn, thrown } = await withEmailSwitch(false, () => requestPasswordResetCode({ identifier: REP.login }));
    assert.equal(thrown, null, `the reset-code request ran to its end on the stand-in (${thrown instanceof Error ? thrown.message : String(thrown)})`);
    assert.equal(rows(standIn, "password_reset_codes").length, 1, "the request reached the send: one code was minted for this person");
    assert.deepEqual(
      { sent: providerCalls(seen).length, stored: emailDeliveries(standIn).map((row) => [row.status, row.last_error ?? null]) },
      { sent: 1, stored: [["sent", null]] },
      "HEADLINE: a reset code asked for by a person who switched email off is emailed all the same — skipped, they wait on the reset page for a code that was never sent",
    );
  });

  // ── 4. Each account email, under a module that is not an account module ───────────────────────────
  for (const kind of CREDENTIAL_EMAIL_KINDS) {
    await check(`switch off: a ${kind} email is sent on its stamp alone`, async () => {
      const { result, seen, standIn } = await withEmailSwitch(false, () =>
        createSystemNotification({
          actorId: "system",
          channels: ["email"],
          email: {
            candidateEmail: REP.email,
            credentialEmail: kind,
            metrics: [{ label: "Stand-in detail", value: "stand-in value" }],
            recipientMode: "candidate",
            recipients: [REP.email],
            subject: "Stand-in account email",
            summary: "Stand-in account email.",
            title: "Stand-in account email",
          },
          eventType: "announcement",
          message: "Stand-in account email.",
          metadata: { idempotencyKey: `stand-in-email-switch-credential:${kind}` },
          module: "system",
          recipientHrId: REP.hrId,
          title: "Stand-in account email",
        }),
      );
      assert.deepEqual(
        {
          deliveries: result?.deliveries.map((delivery) => [delivery.channel, delivery.status]),
          sent: providerCalls(seen).length,
          stored: emailDeliveries(standIn).map((row) => [row.status, row.last_error ?? null]),
        },
        { deliveries: [["email", "sent"]], sent: 1, stored: [["sent", null]] },
        `HEADLINE: an email stamped ${kind} is sent to a person who switched email off, under a module whose every other email is skipped for them — the stamp decides, never the module`,
      );
    });
  }

  assert.equal(failures.length, 0, `${failures.length} check(s) failed:\n- ${failures.join("\n- ")}`);
}
