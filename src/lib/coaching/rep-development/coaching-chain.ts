// THE FIELD COACHING REPORT'S ACKNOWLEDGEMENTS, IN ORDER (owner, 13 Dec 2026, Salma Labib's voice note:
// "he submits it, the rep acknowledges it, I acknowledge it, and the second line acknowledges it — it
// passes by all of us"):
//
//   1. the District Manager submits it (shares it with the rep)
//   2. the Medical Rep reads it, comments and acknowledges
//   3. the Training Manager acknowledges — she follows the agreed actions
//   4. the second line acknowledges — the District Manager's own manager (his Regional Manager, or the
//      National Sales Manager where there is none), who follows them with the District Manager
//
// Each step waits for the one before it. The Super Admin may act in place of steps 3 and 4. A planned
// day that did not take place (`notHeld`) carries a reason, no scores, and no acknowledgement at all.
//
// PURE: no database, no session. Pinned by tests/rep-development-plan-gate.test.ts.

import { hrIdsMatch } from "@/lib/hr-id";

export type CoachingChainFacts = {
  shared: boolean;
  notHeld: boolean;
  repAcknowledged: boolean;
  trainingManagerAcknowledged: boolean;
  secondLineAcknowledged: boolean;
};

export type CoachingChainStatus = "draft" | "shared" | "waitingForTrainingManager" | "waitingForSecondLine" | "completed" | "notHeld";

export function fieldCoachingChainStatus(facts: CoachingChainFacts): CoachingChainStatus {
  if (facts.notHeld) return "notHeld";
  if (facts.secondLineAcknowledged) return "completed";
  if (facts.trainingManagerAcknowledged) return "waitingForSecondLine";
  if (facts.repAcknowledged) return "waitingForTrainingManager";
  return facts.shared ? "shared" : "draft";
}

/** Step 3: the Training Manager (or the Super Admin in her place), once the rep has acknowledged. */
export function mayTrainingManagerAcknowledge(facts: CoachingChainFacts, viewer: { role: string }): boolean {
  if (viewer.role !== "Training Manager" && viewer.role !== "Super Admin") return false;
  return !facts.notHeld && facts.shared && facts.repAcknowledged && !facts.trainingManagerAcknowledged;
}

/**
 * Is this viewer the report's second line? The District Manager's own manager on the directory today —
 * so a Regional Manager who takes the district over acknowledges what is waiting — or the Super Admin.
 * Never the District Manager who wrote it.
 */
export function isCoachingSecondLine(viewer: { role: string; hrId: string | null | undefined }, input: { coachHrId: string; coachManagerHrId: string | null }): boolean {
  if (viewer.role === "Super Admin") return true;
  if (!viewer.hrId || hrIdsMatch(viewer.hrId, input.coachHrId)) return false;
  return Boolean(input.coachManagerHrId && hrIdsMatch(viewer.hrId, input.coachManagerHrId));
}

/** Step 4: the second line, once the Training Manager has acknowledged. */
export function maySecondLineAcknowledge(facts: CoachingChainFacts, isSecondLine: boolean): boolean {
  return isSecondLine && !facts.notHeld && facts.trainingManagerAcknowledged && !facts.secondLineAcknowledged;
}

/** The fewest words a planned day that did not take place is explained in. */
export const NOT_HELD_REASON_MIN = 10;
export const NOT_HELD_REASON_MAX = 1000;
