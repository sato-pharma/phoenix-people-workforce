import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { requestPasswordResetCode, sendPasswordSetupLink } from "../src/lib/auth/password-setup.ts";
import { isNonDeliverableEmail, pickDeliverableEmail } from "../src/lib/email/email-safety.ts";

import { withPostgrestStandIn, type Row, type StandIn } from "./support/postgrest-stand-in.ts";

/**
 * Password setup/reset links must be addressed from the EMPLOYEE's real mailbox, never from the
 * synthetic Supabase-auth login key.
 *
 * Production incident (2026-07-30): sendPasswordSetupLink gated the email send on
 * `app_auth_users.email` alone. That column is an optional override set for 2 of 112 active users;
 * the real address lives on `employees.work_email` (109 set). Result: 107 active users were refused
 * with "does not have an email address" while their @satopharma.com mailbox was on file the whole
 * time, and every bulk password reset had to fall back to copy-the-link-by-hand.
 *
 * The near-miss worth pinning: `app_auth_users.auth_email` IS populated for all of them, so an
 * obvious-looking "just fall back to auth_email" fix would have made every run report success while
 * mailing password links to phx-<hex>@auth.phoenix.local — a non-routable address that hard-bounces
 * and damages sending-domain reputation. Silent success is worse than the loud failure it replaced.
 *
 * And the record is the ONLY place it is read (31 Dec 2026). `app_auth_users.email` is a copy taken when the account was
 * made; correcting the address on the employee's record never touched it, so five current people had one
 * that no record holds. The send guard turned a reset code for such a person to the shared HR mailbox. The
 * cases below run the real functions for a person whose two addresses differ and read who was written to.
 */
const PERSON = { hrId: "MR-79", login: "mr.seventy.nine", name: "Stand-in Person" };
const ON_RECORD = "right.name@stand-in.invalid";
const OLD_COPY = "wrong.name@stand-in.invalid";

/** Runs one real send against the in-memory database and answers who the mail provider was asked to write to. */
async function addressedTo(
  addresses: { login: string | null; record: string | null },
  send: () => Promise<unknown>,
): Promise<{ codes: unknown[]; refused: string | null; signedOut: boolean; to: string[] }> {
  const person: Row = { auth_email: "phx-79@auth.phoenix.local", email: addresses.login, force_password_reset: false, hr_id: PERSON.hrId, is_active: true, is_test_persona: false, login_id: PERSON.login, name: PERSON.name, role: "Medical Rep", session_version: 1 };
  const standIn: StandIn = {
    tables: {
      app_auth_users: [person],
      employees: [{ employment_status: "active", full_name: PERSON.name, hr_id: PERSON.hrId, manager_hr_id: null, work_email: addresses.record }],
    },
  };
  const to: string[] = [];
  let refused: string | null = null;
  const spoken = { error: console.error, log: console.log, warn: console.warn };
  console.error = console.log = console.warn = () => undefined;
  try {
    await withPostgrestStandIn(
      standIn,
      async () => {
        const standInFetch = globalThis.fetch;
        globalThis.fetch = (async (target: RequestInfo | URL, init?: RequestInit) => {
          const host = new URL(target instanceof Request ? target.url : String(target)).host;
          if (host !== "api.resend.com") return standInFetch(target, init);
          to.push(...[(JSON.parse(String(init?.body)) as { to: string | string[] }).to].flat());
          return new Response(JSON.stringify({ id: "stand-in-message" }), { headers: { "content-type": "application/json" }, status: 200 });
        }) as typeof fetch;
        try {
          await send();
        } catch (error) {
          refused = error instanceof Error ? error.message : String(error);
        } finally {
          globalThis.fetch = standInFetch;
        }
      },
      {
        env: {
          EMAIL_NOTIFICATIONS_ENABLED: "true",
          NOTIFICATION_EMAIL_FROM: "Phoenix Workforce <hr@stand-in.invalid>",
          PHOENIX_AUTH_SECRET: "stand-in stand-in stand-in stand-in stand-in",
          PHOENIX_EMAIL_DELIVERY_MODE: "production",
          PHOENIX_EMAIL_FORCE_TESTING: "false",
          RESEND_API_KEY: "never sent",
        },
      },
    );
  } finally {
    Object.assign(console, spoken);
  }
  return {
    codes: (standIn.tables.password_reset_codes ?? []).map((row) => row.sent_to_email),
    refused,
    signedOut: standIn.tables.app_auth_users[0].session_version !== 1,
    to,
  };
}

async function runWhichAddressCases(): Promise<void> {
  const code = () => requestPasswordResetCode({ identifier: PERSON.login });
  const adminEmail = () => sendPasswordSetupLink({ actorLoginId: "stand-in-admin", deliveryMode: "email", loginId: PERSON.login });

  // One at a time: every run swaps the one global fetch.
  assert.deepEqual(
    await addressedTo({ login: OLD_COPY, record: ON_RECORD }, code),
    { codes: [ON_RECORD], refused: null, signedOut: false, to: [ON_RECORD] },
    "HEADLINE: a reset code goes to the work email on the person's record, never to the older copy kept on their login",
  );
  assert.deepEqual(
    await addressedTo({ login: OLD_COPY, record: null }, code),
    { codes: [], refused: null, signedOut: false, to: [] },
    "owner, 7 Oct 2026: with no work email on the record no code is made or sent; no other column is a fallback",
  );
  assert.deepEqual(
    (await addressedTo({ login: OLD_COPY, record: ON_RECORD }, adminEmail)).to, [ON_RECORD],
    "an admin's password email goes to the address on the record too",
  );
  const noMailbox = await addressedTo({ login: OLD_COPY, record: null }, adminEmail);
  assert.match(noMailbox.refused ?? "", /has no work email on the employee record/, "an employee with no work email is refused in words");
  assert.deepEqual([noMailbox.signedOut, noMailbox.to], [false, []], "before their password is replaced or anything is sent");
}

export async function runPasswordSetupEmailResolutionTests(): Promise<void> {
  // ── The synthetic auth identity is never deliverable ──────────────────────────────────
  assert.equal(
    isNonDeliverableEmail("phx-41392d39@auth.phoenix.local"),
    true,
    "the Supabase-auth login key is a login identifier, not a mailbox — it must never be emailed",
  );
  assert.equal(
    pickDeliverableEmail(null, "phx-41392d39@auth.phoenix.local"),
    null,
    "a synthetic auth address must not be selected even when it is the only candidate present",
  );
  assert.equal(
    pickDeliverableEmail(null, "omar.gawish@satopharma.com"),
    "omar.gawish@satopharma.com",
    "a real work mailbox is selected when the override column is empty — the 107-user case",
  );
  assert.equal(
    pickDeliverableEmail("first@satopharma.com", "second@satopharma.com"),
    "first@satopharma.com",
    "the first real address given is the one picked, so the caller's order decides",
  );

  // ── The sender actually uses that resolution ──────────────────────────────────────────
  const source = readFileSync("src/lib/auth/password-setup.ts", "utf8");

  assert.match(
    source,
    /pickDeliverableEmail/,
    "password-setup must resolve recipients through pickDeliverableEmail, not a raw column read",
  );
  assert.match(
    source,
    /from\("employees"\)[\s\S]{0,160}work_email/,
    "password-setup must fall back to employees.work_email — app_auth_users.email is set for almost nobody",
  );
  assert.doesNotMatch(
    source,
    /pickDeliverableEmail\([^)]*auth_email/,
    "auth_email must never be offered as a delivery candidate: it is phx-<hex>@auth.phoenix.local and would hard-bounce",
  );

  // The send path must address the RESOLVED mailbox. Reverting any of these to `user.email` silently
  // reintroduces the bug — recipients would be empty, and the success message would interpolate
  // undefined into "link sent to ...".
  for (const field of ["candidateEmail", "recipients", "sent_to_email", "sentTo"]) {
    assert.doesNotMatch(
      source,
      new RegExp(`${field}:[^,\\n]*user\\.email`),
      `${field} must use the resolved deliverable address, not the raw app_auth_users.email column`,
    );
  }
  assert.match(
    source,
    /link sent to \$\{deliverableEmail\}/,
    "the success message must report the address actually used, otherwise it prints undefined",
  );

  await runWhichAddressCases();
}
