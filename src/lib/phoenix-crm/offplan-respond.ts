/**
 * Phoenix CRM — answering many off-plan visits at once (owner, 2026-12-22: "in off-plan visits, make me
 * able to multiple select and respond"). The twin of the list requests' bulk respond (bulk-respond.ts):
 * tick the visits, or select them all, then approve or refuse them together, across reps and days.
 *
 * Pure, so the Team tab and its test read the same rules. Nothing here decides anything: each chosen
 * visit goes through the ONE route its own Approve and Refuse use, one at a time, with the version it was
 * read at (`offPlanDecisionBody`), so the step, the approver check and the rep's notice are the
 * single-visit ones. One that cannot be answered is named, and the others stand.
 */

import { unplannedVisitStageOf, type UnplannedVisitStatus } from "@/lib/phoenix-crm/unplanned-rules";

export type OffPlanRespondFacts = {
  visitId: string;
  status: UnplannedVisitStatus;
  /** The viewer holds the step it waits at. */
  canDecide: boolean;
  /** The Administrator taking that step in its holder's place. */
  canOverride: boolean;
};

export type OffPlanResponse = "approve" | "refuse";

/** Offered from two visits up: for one, its own buttons are the same press. */
export const OFF_PLAN_RESPOND_FROM = 2;

/**
 * A visit the viewer can answer from its own row: waiting at the manager's step or SFE's, and his step
 * or his to take as the Administrator. A recorded visit still waiting for the Administrator has no stage
 * here (it is decided on the Visit Recording page), so it is never ticked.
 */
export function isOffPlanRespondable(visit: Pick<OffPlanRespondFacts, "status" | "canDecide" | "canOverride">): boolean {
  return unplannedVisitStageOf(visit.status) !== null && (visit.canDecide || visit.canOverride);
}

export function offPlanRespondTargets<T extends OffPlanRespondFacts>(visits: ReadonlyArray<T>): T[] {
  return visits.filter(isOffPlanRespondable);
}

/** What is still chosen after the list changed under it (a search, the step filter, the Rep picker, a reload). */
export function pruneOffPlanSelection(selected: ReadonlySet<string>, visits: ReadonlyArray<OffPlanRespondFacts>): Set<string> {
  return new Set(offPlanRespondTargets(visits).flatMap((visit) => (selected.has(visit.visitId) ? [visit.visitId] : [])));
}

/** Refuse needs the one note every chosen rep reads; Approve takes none. */
export function offPlanRespondNoteProblem(response: OffPlanResponse, note: string): string | null {
  return response === "refuse" && !note.trim() ? "Write a note for the reps explaining why." : null;
}

export type OffPlanRespondOutcome =
  /** `status` is where the visit stands now, as the route answered it. */
  | { customerName: string; repName: string; ok: true; status: UnplannedVisitStatus }
  | { customerName: string; repName: string; ok: false; why: string };

/**
 * What he is told when the run is over: how many went through and, by name, which did not and why. An
 * approval at the manager's step counts in nothing yet, so it reads as gone on to SFE.
 */
export function offPlanRespondNotice(
  response: OffPlanResponse,
  outcomes: ReadonlyArray<OffPlanRespondOutcome>,
): { tone: "info" | "warn" | "bad"; title: string; failures: string[] } {
  const total = outcomes.length;
  const passed = outcomes.flatMap((outcome) => (outcome.ok ? [outcome] : []));
  const failures = outcomes.flatMap((outcome) => (outcome.ok ? [] : [`${outcome.customerName} (${outcome.repName}): ${outcome.why}.`]));
  const visits = (count: number) => (count === 1 ? "off-plan visit" : "off-plan visits");
  if (total === 0) return { tone: "warn", title: "Nothing was chosen.", failures };
  if (passed.length === 0) return { tone: "bad", title: `None of the ${total} ${visits(total)} went through.`, failures };
  const verb = response === "approve" ? "Approved" : "Refused";
  const counted = passed.filter((outcome) => outcome.status === "approved").length;
  const sentOn = passed.filter((outcome) => outcome.status === "sfe_pending").length;
  const parts =
    response === "approve"
      ? [counted > 0 ? `${counted} ${counted === 1 ? "counts" : "count"} now` : null, sentOn > 0 ? `${sentOn} waiting for SFE` : null].filter(
          (part): part is string => part !== null,
        )
      : [];
  const tail = parts.length > 0 ? `: ${parts.join(" · ")}` : "";
  if (passed.length === total) return { tone: "info", title: `${verb} ${total} ${visits(total)}${tail}.`, failures };
  return { tone: "warn", title: `${verb} ${passed.length} of the ${total} ${visits(total)}${tail}.`, failures };
}
