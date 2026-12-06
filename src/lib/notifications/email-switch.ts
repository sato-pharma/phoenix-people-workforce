import { isCredentialEmailKind } from "@/lib/email/transactional-types";

/**
 * Does this person's own email switch stop this email?
 *
 * Anybody may switch email off in their notification settings (`notification_preferences.email_enabled`),
 * and every notice obeys that — except an account email: the reset code, the set-your-password link,
 * the temporary password and the Phoenix Support identity code. The person, or an administrator for
 * them, asked for it just now, it goes only to their own work address, and it is the only way back
 * into an account they cannot open. The reset page answers "a code has been sent" for every account,
 * so a code skipped for the switch left the person waiting for one that was never sent, with no way
 * to reset their own password (owner, 6 Dec 2026: "Always send them").
 *
 * Only the stamp the send site sets (`credentialEmail`) is read — never the module, the subject or
 * the template — so no other email slips past the switch, and an account email added later is
 * covered from its first send by carrying the stamp.
 */
export function stoppedByEmailSwitch(input: { credentialEmail: unknown; emailEnabled: boolean }): boolean {
  if (input.emailEnabled) return false;
  return !isCredentialEmailKind(input.credentialEmail);
}
