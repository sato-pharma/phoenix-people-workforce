/**
 * Phoenix CRM — the visit types of Add visit and their labels, in a file of their own so the Visits tab can
 * name a step without downloading the visit form (`visit-flow-screens.ts` says why). `visit-log-form.tsx`
 * re-exports both, so every reader of the form's own names is unchanged.
 */

import type { VisitFormView } from "@/lib/phoenix-crm/view-types";

/**
 * The kind of visit he chose on the first steps. The server re-decides it from the plan's own history
 * — and files a pharmacy as planned whatever the plan says, because a pharmacy is never planned, never
 * off plan and never approved (owner, 2026-10-02/03, pharmacy-call-rules.ts).
 */
export type LogVisitType = "planned" | "out_of_plan" | "out_of_list" | "pharmacy";

/** The visit type as he reads it. */
export function logVisitTypeLabel(visitType: LogVisitType): string {
  if (visitType === "planned") return "Planned visit";
  if (visitType === "out_of_plan") return "Out of plan";
  if (visitType === "pharmacy") return "Pharmacy visit";
  return "Out of list";
}

/** Who approves an off-plan visit, as one sentence: his manager first, then SFE. */
export function decidersText(form: Pick<VisitFormView, "managers">): string {
  return form.managers[0] ? `${form.managers[0].name} decides it first, then SFE.` : "SFE decides it.";
}
