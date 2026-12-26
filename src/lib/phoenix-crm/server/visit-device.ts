/**
 * Refuses a visit sent from a computer (owner, 26 Dec 2026; the rule is `visit-device-rules.ts`). Asked by the two saves that
 * log one, `saveVisit` and `logManagerVisit`, before anything is read or written. A visit the Super Admin records for a missed
 * day and a photo from the Phoenix Camera come through neither, so neither is asked.
 *
 * A TEST account is never refused a visit (`entryChecksWaived`; owner, 13 Dec 2026).
 */

import { validationError } from "@/lib/http/api-errors";
import { requestUserAgent } from "@/lib/phoenix-crm/server/capture-provenance";
import { entryChecksWaived } from "@/lib/phoenix-crm/test-persona-rules";
import { COMPUTER_VISIT_REFUSED, isComputer } from "@/lib/phoenix-crm/visit-device-rules";

export async function assertLoggedFromPhoneOrTablet(viewer: { isTestPersona: boolean }, body: Record<string, unknown>): Promise<void> {
  if (entryChecksWaived(viewer)) return;
  const touchScreen = typeof body.touchScreen === "boolean" ? body.touchScreen : null;
  if (isComputer({ touchScreen, userAgent: await requestUserAgent() })) throw validationError(COMPUTER_VISIT_REFUSED);
}
