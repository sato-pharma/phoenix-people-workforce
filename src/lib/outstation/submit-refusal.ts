import { OutstationPhotoRefusedError } from "@/lib/outstation/blank-frame";
import { OutstationDuplicateClaimError } from "@/lib/outstation/duplicate-claim-error";
import { TrainTicketRefusedError } from "@/lib/outstation/ticket-scan";
import { NoTicketFareUnavailableError } from "@/lib/outstation/train-fare";
import { isWorkflowRegistryTransitionError } from "@/lib/workflow-registry/service";

/**
 * A refusal at Submit Expense is any 4xx but 403: one of the claim rules answered, nothing broke.
 * A 403 is a sign-in or permission matter and stays silent, as it always has.
 *
 * WHY (10 Dec 2026): every refusal was logged as an ERROR named "Outstation submit failed" with no
 * person on it, so the System Audit board read sixteen rule answers in ten days as sixteen crashes
 * and could not say who had been refused. The submit route now logs a refusal as a WARNING and an
 * audit row, and keeps ERROR for a real failure (5xx).
 */
export function isOutstationSubmitRefusal(status: number) {
  return status >= 400 && status < 500 && status !== 403;
}

/** Which rule refused, in one word the audit row and the log line can be grouped by. */
export function submitRefusalReason(error: unknown): string {
  if (error instanceof OutstationPhotoRefusedError) {
    return error.reason === "odometer" ? "odometer_unreadable" : "blank_photo";
  }
  if (error instanceof TrainTicketRefusedError) return "train_ticket_refused";
  if (error instanceof NoTicketFareUnavailableError) return "train_fare_unavailable";
  if (error instanceof OutstationDuplicateClaimError) return "duplicate_claim";
  if (isWorkflowRegistryTransitionError(error)) return "workflow_transition";
  return "rule_refused";
}
