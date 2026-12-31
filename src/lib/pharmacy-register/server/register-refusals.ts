/**
 * What the Super Admin reads when a press on the pharmacy register is refused: whether a pair is one pharmacy, and taking a
 * code off a pharmacy it does not belong to (owner, 24 Dec 2026).
 */

import { isForbiddenError } from "@/lib/auth/server";
import { clientSafeErrorMessage, errorMessageOf } from "@/lib/http/api-errors";

/** What the database refuses, in words. Anything else is a fault and is logged as one. */
const REFUSALS: Readonly<Record<string, string>> = {
  pharmacy_register_question_already_answered: "This pair was already answered. Refresh the list.",
  pharmacy_register_question_not_found: "This pair is no longer on the list. Refresh it.",
  pharmacy_register_two_codes_of_one_distributor: "The two sides have different codes at one distributor, so they cannot be one pharmacy. Take the wrong code off on the Pharmacies tab first.",
  pharmacy_register_said_to_be_two: "You already said two of these codes are two pharmacies, so the two sides cannot be joined.",
  pharmacy_register_code_not_found: "This code is no longer on the pharmacy. Refresh the list.",
  pharmacy_register_own_code: "This is the pharmacy's own Sato code, so it stays.",
  pharmacy_register_last_code: "This is the pharmacy's only code, so it stays.",
};

export function registerRefusal(error: unknown): Response {
  if (isForbiddenError(error)) {
    return Response.json({ error: "Only the system administrator can change which codes are one pharmacy." }, { status: 403 });
  }
  const refusal = Object.entries(REFUSALS).find(([code]) => errorMessageOf(error).includes(code));
  if (refusal) return Response.json({ error: refusal[1] }, { status: 409 });
  return Response.json({ error: clientSafeErrorMessage(error, "The answer could not be saved.") }, { status: 500 });
}
