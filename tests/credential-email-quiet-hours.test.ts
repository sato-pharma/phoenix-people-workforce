import assert from "node:assert/strict";

import { outboundCalls, withPostgrestStandIn, type Row, type Seen, type StandIn } from "./support/postgrest-stand-in.ts";
import { quietHoursAroundNow } from "./support/quiet-hours-window.ts";

import { requestPasswordResetCode } from "@/lib/auth/password-setup.ts";
import { CREDENTIAL_EMAIL_KINDS } from "@/lib/email/transactional-types.ts";
import { NOTIFICATION_TYPES } from "@/lib/notifications/notification-types.ts";
import { resolveNotificationPolicy } from "@/lib/notifications/policy.ts";
import { waitsForQuietHours } from "@/lib/notifications/quiet-hours-hold.ts";
import { createSystemNotification } from "@/lib/notifications/system.ts";

/**
 * A CREDENTIAL EMAIL IS NEVER HELD FOR QUIET HOURS (6 Dec 2026).
 *
 * A person may set quiet hours on their notifications. Inside that window every channel but the bell
 * waits, and a held EMAIL is kept whole on its delivery row (notification_deliveries.metadata.emailInput)
 * for processDeferredDeliveryRetries to send when the window ends. The password policy rows did not
 * bypass quiet hours, so a reset code asked for at night by somebody with quiet hours set would have
 * (a) arrived in the morning, hours after its 15 minutes ran out, and (b) sat readable in that row all
 * night — the one thing the credential rule forbids for every record.
 *
 * Measured on production before the change (6 Dec 2026): 2 of 198 preference rows have quiet hours,
 * 237 deliveries were ever held (all Telegram or push), and 0 of 249,775 delivery rows hold an
 * emailInput. Nothing was exposed; this closes the door before somebody walks through it.
 *
 * Two halves, each pinned by its own section, because each covers for the other in a whole-path run:
 *  - the POLICY rows of the account modules bypass quiet hours (section 2 executes the resolver);
 *  - whatever a policy row says, an email stamped `credentialEmail` never waits (sections 1 and 4).
 * Sections 3 and 4 EXECUTE the real send against the in-memory PostgREST, inside a quiet-hours window
 * that is live right now, and read what the database holds afterwards.
 */

const REP = { email: "rep.seventy.seven@stand-in.invalid", hrId: "MR-77", login: "mr.seventy.seven", name: "Stand-in Rep" };
const PROVIDER_HOST = "api.resend.com";
/** A stand-in temporary password in the real one's shape: what must never be found in a stored row. */
const SECRET = "Phx-Zq7mK2-Vx9pL4-Rt6nB8"; // gitleaks:allow — an invented stand-in, see the line above

/** Mail is switched on and addressed for real (no test redirect); the provider is the interceptor below. */
const MAIL_ON: Record<string, string> = {
  EMAIL_NOTIFICATIONS_ENABLED: "true",
  NOTIFICATION_EMAIL_FROM: "Phoenix Workforce <hr@stand-in.invalid>",
  PHOENIX_AUTH_SECRET: "stand-in-auth-secret-0123456789abcdef0123456789",
  PHOENIX_EMAIL_DELIVERY_MODE: "production",
  PHOENIX_EMAIL_FORCE_TESTING: "false",
  RESEND_API_KEY: "re_stand_in_never_sent",
};

function world(quiet: { end: string; start: string }): Record<string, Row[]> {
  return {
    app_auth_users: [
      { auth_email: "phx-rep@auth.phoenix.local", email: null, force_password_reset: false, hr_id: REP.hrId, is_active: true, is_test_persona: false, login_id: REP.login, name: REP.name, role: "Medical Rep", session_version: 1 },
    ],
    employees: [{ employment_status: "active", full_name: REP.name, hr_id: REP.hrId, manager_hr_id: null, work_email: REP.email }],
    notification_preferences: [
      { email_enabled: true, hr_id: REP.hrId, in_app_enabled: true, module_preferences: {}, preferred_channel: "email", push_enabled: true, quiet_hours_end: quiet.end, quiet_hours_start: quiet.start, telegram_enabled: false, user_id: REP.login },
    ],
  };
}

type Run<T> = { result: T | null; seen: Seen[]; standIn: StandIn; thrown: unknown };

/**
 * One call of a real function against the stand-in, inside the rep's quiet hours. Nothing leaves the
 * machine: the stand-in records every outbound call, and the mail provider's answer alone is replaced
 * by a 200 with a message id after the call has been recorded.
 */
async function insideQuietHours<T>(quiet: { end: string; start: string }, body: () => Promise<T>): Promise<Run<T>> {
  const standIn: StandIn = { tables: world(quiet) };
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
/** Every row every table holds once the call is over, as one text: what a reader of the database could see. */
const everythingStored = (standIn: StandIn) => JSON.stringify(standIn.tables);
const emailDeliveries = (standIn: StandIn) => rows(standIn, "notification_deliveries").filter((row) => row.channel === "email");
const heldWhole = (standIn: StandIn) => emailDeliveries(standIn).filter((row) => Boolean((row.metadata as Record<string, unknown> | null)?.emailInput));

export async function runCredentialEmailQuietHoursTests(): Promise<void> {
  // Every check runs, and the failure names each one that broke.
  const failures: string[] = [];
  async function check(name: string, body: () => void | Promise<void>): Promise<void> {
    try {
      await body();
    } catch (error) {
      failures.push(`[${name}] ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  // ── 1. The rule itself: who waits for quiet hours ─────────────────────────────────────────────────
  await check("rule: an ordinary notice waits", () => {
    const held = { bypassQuietHours: false, credentialEmail: null, quietHoursActive: true };
    assert.deepEqual(
      ["email", "telegram", "push", "in_app"].map((channel) => waitsForQuietHours({ ...held, channel })),
      [true, true, true, false],
      "inside quiet hours an ordinary email, Telegram message and push wait; the bell never does",
    );
    assert.equal(waitsForQuietHours({ ...held, channel: "email", quietHoursActive: false }), false, "outside quiet hours nothing waits");
    assert.equal(waitsForQuietHours({ ...held, bypassQuietHours: true, channel: "email" }), false, "a policy row that bypasses quiet hours is obeyed");
  });
  await check("rule: a credential email never waits", () => {
    for (const kind of CREDENTIAL_EMAIL_KINDS) {
      assert.equal(
        waitsForQuietHours({ bypassQuietHours: false, channel: "email", credentialEmail: kind, quietHoursActive: true }),
        false,
        `HEADLINE: a ${kind} email is never held for quiet hours, even under a policy row that does not bypass them — held, it is kept whole on its delivery row`,
      );
    }
    assert.equal(
      waitsForQuietHours({ bypassQuietHours: false, channel: "email", credentialEmail: "not_a_credential_kind", quietHoursActive: true }),
      true,
      "only the real credential stamps are exempt: a made-up stamp does not carry an ordinary email past quiet hours",
    );
    assert.equal(
      waitsForQuietHours({ bypassQuietHours: false, channel: "telegram", credentialEmail: "password_reset_code", quietHoursActive: true }),
      true,
      "the exemption is the email's alone: a credential is never sent on Telegram, so there is nothing to hurry there",
    );
  });

  // ── 2. The policy rows of the account modules bypass quiet hours ──────────────────────────────────
  await check("policy: every account email bypasses quiet hours", () => {
    const accountTypes = NOTIFICATION_TYPES.filter((entry) => entry.module === "password_reset" || entry.module === "password_setup");
    assert.deepEqual(
      accountTypes.map((entry) => `${entry.module}.${entry.eventType}`).sort(),
      [
        "password_reset.password_reset_code_created",
        "password_reset.password_reset_link_created",
        "password_reset.temporary_password_sent",
        "password_setup.account_credentials_sent",
        "password_setup.password_setup_link_created",
      ],
      "the five account emails: the reset code, the reset link, the temporary password, a new account's sign-in details and its setup link",
    );
    for (const entry of accountTypes) {
      assert.equal(
        resolveNotificationPolicy({ eventType: entry.eventType, module: entry.module }).bypassQuietHours,
        true,
        `HEADLINE: ${entry.module}.${entry.eventType} bypasses quiet hours — a reset code held until the morning arrives after its 15 minutes ran out`,
      );
    }
    assert.equal(
      resolveNotificationPolicy({ eventType: "a_future_account_email", module: "password_reset" }).bypassQuietHours,
      true,
      "the bypass sits on the module's own row, so an account email added later has it from its first send",
    );
  });

  const quiet = quietHoursAroundNow();

  // ── 3. The real reset-code send, inside the person's quiet hours ──────────────────────────────────
  await check("quiet hours: an ordinary email is held whole (the control)", async () => {
    const { result, seen, standIn } = await insideQuietHours(quiet, () =>
      createSystemNotification({
        actorId: "system",
        channels: ["email"],
        email: { recipients: [REP.email], subject: "Stand-in control", summary: "Stand-in control.", title: "Stand-in control" },
        eventType: "announcement",
        message: "Stand-in control.",
        metadata: { idempotencyKey: `stand-in-quiet-hours-control:${quiet.start}` },
        module: "system",
        recipientHrId: REP.hrId,
        title: "Stand-in control",
      }),
    );
    assert.deepEqual(
      { deliveries: result?.deliveries.map((delivery) => [delivery.channel, delivery.status]), heldWhole: heldWhole(standIn).length, sent: providerCalls(seen).length },
      { deliveries: [["email", "pending"]], heldWhole: 1, sent: 0 },
      "control: the window is live for this person right now — an ordinary email is held, and its whole payload sits on the delivery row",
    );
  });

  await check("quiet hours: the reset code is sent now", async () => {
    const { seen, standIn, thrown } = await insideQuietHours(quiet, () => requestPasswordResetCode({ identifier: REP.login }));
    assert.equal(thrown, null, `the reset-code request ran to its end on the stand-in (${thrown instanceof Error ? thrown.message : String(thrown)})`);
    assert.equal(rows(standIn, "password_reset_codes").length, 1, "the request reached the send: one code was minted for this person");
    assert.deepEqual(
      { heldWhole: heldWhole(standIn).length, sent: providerCalls(seen).length, statuses: emailDeliveries(standIn).map((row) => row.status) },
      { heldWhole: 0, sent: 1, statuses: ["sent"] },
      "HEADLINE: a reset code asked for inside the person's quiet hours is emailed at once, and no delivery row keeps the email",
    );
  });

  // ── 4. A credential email under a module whose policy row does NOT bypass quiet hours ─────────────
  await check("quiet hours: a credential email under any module is sent now and kept nowhere", async () => {
    assert.equal(
      resolveNotificationPolicy({ eventType: "announcement", module: "system" }).bypassQuietHours,
      false,
      "control: system.announcement does not bypass quiet hours, so only the credential stamp can carry this email through",
    );
    const { result, seen, standIn } = await insideQuietHours(quiet, () =>
      createSystemNotification({
        actorId: "system",
        channels: ["email"],
        email: {
          candidateEmail: REP.email,
          credentialEmail: "temporary_password",
          metrics: [{ label: "Temporary password", value: SECRET }],
          recipientMode: "candidate",
          recipients: [REP.email],
          subject: "Stand-in credential",
          summary: "Stand-in credential.",
          title: "Stand-in credential",
        },
        eventType: "announcement",
        message: "Stand-in credential.",
        metadata: { idempotencyKey: `stand-in-quiet-hours-credential:${quiet.start}` },
        module: "system",
        recipientHrId: REP.hrId,
        title: "Stand-in credential",
      }),
    );
    assert.deepEqual(
      {
        deliveries: result?.deliveries.map((delivery) => [delivery.channel, delivery.status]),
        heldWhole: heldWhole(standIn).length,
        secretStored: everythingStored(standIn).includes(SECRET),
        sent: providerCalls(seen).length,
      },
      { deliveries: [["email", "sent"]], heldWhole: 0, secretStored: false, sent: 1 },
      "HEADLINE: an email stamped as a credential is sent now under a module that holds everything else, and no stored row holds the credential",
    );
  });

  assert.equal(failures.length, 0, `${failures.length} check(s) failed:\n- ${failures.join("\n- ")}`);
}
