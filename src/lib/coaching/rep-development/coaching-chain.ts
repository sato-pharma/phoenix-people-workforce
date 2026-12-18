// THE FIELD COACHING REPORT'S ACKNOWLEDGEMENTS, IN ORDER (owner, 13 Dec 2026, Salma Labib's voice note:
// "he submits it, the rep acknowledges it, I acknowledge it, and the second line acknowledges it — it
// passes by all of us"):
//
//   1. the District Manager submits it (shares it with the rep)
//   2. the Medical Rep reads it, comments and acknowledges
//   3. the Training Manager acknowledges — she follows the agreed actions. From the share until then
//      the Training Manager may write an action for the next visit under each skill (mayWriteTrainingManagerActions)
//   4. the second line acknowledges — the District Manager's own manager (his Regional Manager, or the
//      National Sales Manager where there is none), who follows them with the District Manager
//
// Each step waits for the one before it. The Super Admin may act in place of steps 3 and 4. A planned
// day that did not take place (`notHeld`) carries a reason, no scores, and no acknowledgement at all.
//
// PURE: no database, no session. Pinned by tests/rep-development-plan-gate.test.ts.

import { priorityAreaLines } from "@/lib/coaching/rep-development/calculations";
import { fieldCoachingSections } from "@/lib/coaching/rep-development/vocabulary";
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
 * The Training Manager (or the Super Admin in that place) writes an action under each skill from the
 * moment the report is shared, without waiting for the rep's acknowledgement: a rep who never gives
 * it would go without the guidance. The Training Manager's own acknowledgement closes the actions,
 * so nothing changes under that signature or the second line's after it.
 */
export function mayWriteTrainingManagerActions(facts: CoachingChainFacts, viewer: { role: string }): boolean {
  if (viewer.role !== "Training Manager" && viewer.role !== "Super Admin") return false;
  return !facts.notHeld && facts.shared && !facts.trainingManagerAcknowledged;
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

// ─── Step 1: what a report holds before the District Manager may share it ─────
// (owner, 13 Dec 2026, part A — Salma Labib: the report is a coaching tool, never a form filled in to
// unblock a weekly plan.) Sharing is what clears his plan, so sharing is where the report must be
// whole: every skill rated 1 to 4 or marked N/O on purpose, a low score explained, the strengths, one
// to three priorities, at least one complete agreed action, the next visit, and every action agreed
// at the last visit marked. A draft saves free of all of it. A report ALREADY shared keeps the older,
// lighter rule (`coachingReportLacksAScore`), so nothing shared before this rule is locked out of a fix.

export type CoachingShareProblem = {
  /** The wizard step it is fixed on: 1 the visit, 2 the skills, 3 the plan. */
  step: 1 | 2 | 3;
  message: string;
};

export type CoachingShareInput = {
  scores: Readonly<Record<string, number>>;
  notObserved: readonly string[];
  observations: Readonly<Record<string, string>>;
  keyStrengths: string;
  priorityAreas: string;
  actionPlan: ReadonlyArray<Readonly<Record<string, string>>>;
  visitDate: string;
  nextVisitDate: string | null;
  /** The previous visit's agreed actions with the mark each was given ("" while unmarked). */
  followUp: ReadonlyArray<{ outcome: string }>;
};

/** At most this many priority development areas: the paper's "max. 2–3". */
export const PRIORITY_AREAS_MAX = 3;

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

/** Everything still missing before a report may be shared, in the wizard's order. Empty when it may. */
export function coachingReportShareProblems(input: CoachingShareInput): CoachingShareProblem[] {
  const problems: CoachingShareProblem[] = [];

  const unmarked = input.followUp.filter((item) => !item.outcome).length;
  if (unmarked > 0) {
    problems.push({
      message: `Agreed last visit: mark how ${plural(unmarked, "action", "actions")} went.`,
      step: 1,
    });
  }

  const skipped = new Set(input.notObserved);
  let rated = 0;
  for (const section of fieldCoachingSections) {
    const scores = section.skills.map((skill) => input.scores[skill.key]);
    const open = section.skills.filter((skill, index) => typeof scores[index] !== "number" && !skipped.has(skill.key)).length;
    rated += scores.filter((score) => typeof score === "number").length;
    if (open > 0) {
      problems.push({
        message: `${section.name}: ${plural(open, "skill is", "skills are")} not rated. Rate each 1 to 4, or mark it N/O.`,
        step: 2,
      });
    }
    const low = scores.some((score) => typeof score === "number" && score <= 2);
    if (low && !(input.observations[section.key] ?? "").trim()) {
      problems.push({
        message: `${section.name}: a skill is rated 1 or 2. Write what you observed in this section's comments.`,
        step: 2,
      });
    }
  }
  if (rated === 0) {
    problems.push({ message: "Rate at least one skill. A visit with every skill on N/O gives the rep nothing to work on.", step: 2 });
  }

  if (!input.keyStrengths.trim()) problems.push({ message: "Write the key strengths you observed.", step: 3 });
  const priorities = priorityAreaLines(input.priorityAreas).length;
  if (priorities === 0) {
    problems.push({ message: "Write 1 to 3 priority development areas, one per line.", step: 3 });
  } else if (priorities > PRIORITY_AREAS_MAX) {
    problems.push({ message: `Keep the priority development areas to ${PRIORITY_AREAS_MAX}, one per line. There are ${priorities}.`, step: 3 });
  }

  const filled = input.actionPlan.filter((row) => Object.values(row).some((value) => (value ?? "").trim()));
  if (filled.length === 0) {
    problems.push({ message: "Agree at least one action: the development area, the agreed action and its deadline.", step: 3 });
  }
  filled.forEach((row, index) => {
    const missing = [
      (row.area ?? "").trim() ? null : "the development area",
      (row.action ?? "").trim() ? null : "the agreed action",
      (row.deadline ?? "").trim() ? null : "the deadline",
    ].filter((part): part is string => part !== null);
    if (missing.length > 0) {
      problems.push({ message: `Action ${index + 1}: write ${missing.join(", ").replace(/, ([^,]*)$/, " and $1")}.`, step: 3 });
    } else if ((row.deadline ?? "") < input.visitDate) {
      problems.push({ message: `Action ${index + 1}: the deadline is before the visit. Choose a day on or after it.`, step: 3 });
    }
  });

  if (!input.nextVisitDate) {
    problems.push({ message: "Set the next coaching visit.", step: 3 });
  } else if (input.nextVisitDate <= input.visitDate) {
    problems.push({ message: "The next coaching visit must come after this visit.", step: 3 });
  }
  return problems;
}

/** The fewest words a planned day that did not take place is explained in. */
export const NOT_HELD_REASON_MIN = 10;
export const NOT_HELD_REASON_MAX = 1000;
