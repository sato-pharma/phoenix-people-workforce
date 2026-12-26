import type { VacationEvidenceReviewStatus, VacationEvidenceType } from "@/lib/vacation/types";

/**
 * What is left for HR once the document is accepted: "acknowledge" (HR's own button is open now),
 * "after_managers" (a compensatory leave its managers have not finished), or null (HR has nothing left).
 */
export type EvidenceNextStep = "acknowledge" | "after_managers" | null;

/**
 * The line under the evidence buttons that says the press was taken, and what it did NOT do.
 *
 * WHY (owner, 26 Dec 2026: "keep two presses, but at least when I accept the sick notes, something
 * tells that I accept it"). Accepting a sick note never approved the leave, and the page answered with
 * one changed word: VAC-1008's note was accepted twice on 20 December and again on the 26th, while the
 * leave waited on "Acknowledge as HR" with every manager's approval on it.
 */
export function evidenceReviewNotice(input: {
  evidenceType: VacationEvidenceType;
  nextStep: EvidenceNextStep;
  status: VacationEvidenceReviewStatus;
}): { text: string; tone: "accepted" | "attention" } | null {
  const document = input.evidenceType === "sick" ? "Sick note" : "Event document";
  if (input.status === "pending") return null;
  if (input.status === "rejected") {
    return {
      text: `${document} rejected.${input.nextStep ? " The leave itself is still open: reject it or return it to the employee." : ""}`,
      tone: "attention",
    };
  }
  if (input.status === "needs_follow_up") return { text: `${document} marked as needing follow-up.`, tone: "attention" };
  if (input.nextStep === "acknowledge") {
    return { text: `${document} accepted. The leave is not approved yet: press “Acknowledge as HR” to approve it.`, tone: "accepted" };
  }
  if (input.nextStep === "after_managers") {
    return { text: `${document} accepted. The leave is not approved yet: “Acknowledge as HR” opens when the managers have approved.`, tone: "accepted" };
  }
  return { text: `${document} accepted.`, tone: "accepted" };
}
