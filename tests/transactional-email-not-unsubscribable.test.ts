import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";

import {
  TRANSACTIONAL_EMAIL_TYPES,
  isRecipientPreferenceSuppression,
  isTransactionalEmailType,
} from "@/lib/email/transactional-types";

const sendSource = readFileSync(
  new URL("../src/lib/email/send-phoenix-email.ts", import.meta.url),
  "utf8",
);
const notificationEmailSource = readFileSync(
  new URL("../src/lib/notifications/email.ts", import.meta.url),
  "utf8",
);
const unsubscribeRouteSource = readFileSync(
  new URL("../app/api/email/unsubscribe/[token]/route.ts", import.meta.url),
  "utf8",
);

/**
 * One unsubscribe click used to lock an employee out of their own account.
 *
 * The unsubscribe endpoint refused to unsubscribe transactional types, and its landing page
 * promised "You will still receive account and security emails." But unsubscribing from ANY
 * other type wrote a durable row into email_suppressions, and loadSuppressedRecipients()
 * filtered every outgoing address against that table without regard for what was being sent.
 * So a click on a birthday or SLA email permanently blocked that person's password-reset and
 * account-setup links — while the page they clicked told them the opposite.
 *
 * A corporate mail-security link scanner issuing a plain GET was enough to trigger it, since
 * the GET is a state-changing write.
 */
export function runTransactionalEmailNotUnsubscribableTests() {
  // ── The rule, behaviourally ────────────────────────────────────────────────
  for (const type of ["password_reset", "user_created", "password_setup"]) {
    assert.equal(isTransactionalEmailType(type), true, `"${type}" is account recovery and must always be deliverable`);
  }
  assert.equal(isTransactionalEmailType("PASSWORD_RESET"), true, "type matching must be case-insensitive");
  assert.equal(isTransactionalEmailType("  password_reset  "), true, "type matching must tolerate whitespace");

  for (const type of ["birthday", "marketing_sla", "general", "resignation", ""]) {
    assert.equal(isTransactionalEmailType(type), false, `"${type}" is not transactional and stays unsubscribable`);
  }
  assert.equal(isTransactionalEmailType(null), false);
  assert.equal(isTransactionalEmailType(undefined), false);

  // Only a recipient's OWN preference is overridden. Provider signals are not.
  assert.equal(isRecipientPreferenceSuppression("unsubscribe"), true);
  for (const reason of ["hard_bounce", "complaint", "manual", "", null, undefined]) {
    assert.equal(
      isRecipientPreferenceSuppression(reason as string),
      false,
      `"${reason}" is not a recipient preference — it must keep suppressing even transactional mail`,
    );
  }

  // ── Since 10 Dec 2026 nothing withholds ANY email (owner: "never block any email under any
  // situation"), so the lock-out above cannot recur: the send path reads no block list, and the
  // unsubscribe route writes none and never claims an unsubscribe happened.
  assert.doesNotMatch(sendSource, /email_suppressions/, "the send path must never read the old block list");
  assert.doesNotMatch(unsubscribeRouteSource, /email_suppressions|addEmailSuppression/, "the unsubscribe route must never write a block");
  assert.doesNotMatch(unsubscribeRouteSource, /You have been unsubscribed/, "the unsubscribe page must never claim an unsubscribe that did not happen");

  // The notification layer still forwards the type (kept for callers and the outbox record).
  assert.match(
    notificationEmailSource,
    /notificationType: input\.notificationType,/,
    "notifications/email.ts must forward notificationType to sendPhoenixEmail",
  );

  assert.equal(TRANSACTIONAL_EMAIL_TYPES.size, 3, "transactional set is password_reset, user_created, password_setup");
}
