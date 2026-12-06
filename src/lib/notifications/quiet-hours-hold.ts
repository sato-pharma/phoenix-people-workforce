import { isCredentialEmailKind } from "@/lib/email/transactional-types";

/**
 * Does this delivery wait for the recipient's quiet hours to end?
 *
 * A held email is kept WHOLE on its delivery row (`notification_deliveries.metadata.emailInput`) so
 * `processDeferredDeliveryRetries` can send it later. For an ordinary notice that is the point. For a
 * credential email — a reset code, a set-your-password link, a temporary password, the Phoenix
 * Support identity code — it is wrong twice over: the credential would sit readable in that row for
 * hours, which the credential rule forbids for every record (`.claude/rules/notifications-delivery.md`),
 * and it would arrive after it had run out. So an email stamped `credentialEmail` never waits,
 * whatever its policy row says: the person, or an administrator for them, asked for it just now.
 *
 * The auth policy rows (`password_reset.*`, `password_setup.*`, `support_identity.*`) say the same
 * with `bypassQuietHours`; this is the half that holds when a future credential email is sent under
 * a module whose row does not.
 */
export function waitsForQuietHours(input: {
  bypassQuietHours: boolean;
  channel: string;
  credentialEmail: unknown;
  quietHoursActive: boolean;
}): boolean {
  if (!input.quietHoursActive || input.bypassQuietHours) return false;
  // The bell is never held: it makes no sound.
  if (input.channel === "in_app") return false;
  if (input.channel === "email" && isCredentialEmailKind(input.credentialEmail)) return false;
  return true;
}
