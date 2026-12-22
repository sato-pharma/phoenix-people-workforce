"use client";

/**
 * Phoenix CRM — "Answer several at once" on the Team tab's off-plan visits (owner, 2026-12-22: "in
 * off-plan visits, make me able to multiple select and respond"). The same bar the list requests carry:
 * tick visits across reps and days, or select them all, then approve or refuse them together.
 *
 * It decides nothing of its own: each chosen visit is posted through the one per-visit decision its row
 * uses (`postOffPlanDecision`), one at a time. It stands above both halves of the section, because the
 * Administrator holds no step, so every visit he answers sits under "Waiting for somebody else".
 */

import { useState } from "react";

import { errorCodeOf, messageOf } from "@/components/phoenix-crm/api";
import { countText } from "@/components/phoenix-crm/format";
import { CrmBlock, CrmButton, CrmCheck, CrmField, CrmNote, crmTextareaClassName, type NoteTone } from "@/components/phoenix-crm/ui";
import { postOffPlanDecision } from "@/components/phoenix-crm/unplanned-visit-card";
import { approveAllFailureText } from "@/lib/phoenix-crm/offplan-day";
import {
  OFF_PLAN_RESPOND_FROM,
  offPlanRespondNoteProblem,
  offPlanRespondNotice,
  offPlanRespondTargets,
  pruneOffPlanSelection,
  type OffPlanRespondOutcome,
  type OffPlanResponse,
} from "@/lib/phoenix-crm/offplan-respond";
import { UNPLANNED_DECISION_NOTE_MAX } from "@/lib/phoenix-crm/unplanned-rules";
import type { TeamUnplannedVisit } from "@/lib/phoenix-crm/view-types";

type BulkResult = { tone: NoteTone; title: string; failures: string[] };

/** The visits ticked, and the run over them. One per section; `visits` are the ones its filters leave. */
export function useOffPlanBulk(visits: ReadonlyArray<TeamUnplannedVisit>, onDone: () => void) {
  // Read through `pruneOffPlanSelection`, so a tick on a visit that left the list is never acted on.
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set());
  const [confirming, setConfirming] = useState<OffPlanResponse | null>(null);
  const [note, setNote] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [result, setResult] = useState<BulkResult | null>(null);
  // The run's size and how many are finished, while it runs; null when it is not running.
  const [run, setRun] = useState<{ done: number; total: number } | null>(null);

  const targets = offPlanRespondTargets(visits);
  const offered = targets.length >= OFF_PLAN_RESPOND_FROM;
  const chosen = pruneOffPlanSelection(selected, visits);
  const targetIds = new Set(targets.map((visit) => visit.visitId));

  function choose(next: ReadonlySet<string>) {
    setSelected(next);
    setConfirming(null);
    setResult(null);
  }

  async function respond(response: OffPlanResponse) {
    const wrong = offPlanRespondNoteProblem(response, note);
    if (wrong) {
      setProblem(wrong);
      return;
    }
    const sent = response === "refuse" ? note.trim() : null;
    const batch = targets.filter((visit) => chosen.has(visit.visitId));
    setConfirming(null);
    setProblem(null);
    setRun({ done: 0, total: batch.length });
    const outcomes: OffPlanRespondOutcome[] = [];
    // One at a time, the longest waiting first: a refusal of one is named while the rest go on.
    for (const visit of batch) {
      const named = { customerName: visit.customerName, repName: visit.repName };
      try {
        const saved = await postOffPlanDecision(visit, response, sent);
        outcomes.push({ ...named, ok: true, status: saved.status });
      } catch (error) {
        outcomes.push({ ...named, ok: false, why: approveAllFailureText(errorCodeOf(error), messageOf(error)).replace(/\.$/, "") });
      }
      setRun({ done: outcomes.length, total: batch.length });
    }
    setRun(null);
    setSelected(new Set());
    setNote("");
    setResult(offPlanRespondNotice(response, outcomes));
    onDone();
  }

  return {
    chosen,
    confirming,
    note,
    offered,
    problem,
    respond,
    result,
    run,
    targets,
    chooseAll: (next: boolean) => choose(next ? targetIds : new Set()),
    openConfirm: (response: OffPlanResponse | null) => {
      setConfirming(response);
      setProblem(null);
      setResult(null);
    },
    /** The tick box of one visit; absent on a visit this viewer cannot answer. */
    selectionOf: (visitId: string): OffPlanSelection | undefined =>
      offered && targetIds.has(visitId)
        ? {
            checked: chosen.has(visitId),
            onChange: (next) => {
              const copy = new Set(chosen);
              if (next) copy.add(visitId);
              else copy.delete(visitId);
              choose(copy);
            },
          }
        : undefined,
    writeNote: (next: string) => {
      setNote(next);
      setProblem(null);
    },
  };
}

export type OffPlanSelection = { checked: boolean; onChange: (next: boolean) => void };

/** What the last run did. Shown even when it emptied the list. */
function OffPlanBulkResult({ result }: { result: BulkResult }) {
  return (
    <CrmNote title={result.title} tone={result.tone}>
      {result.failures.length > 0 ? (
        <span className="grid gap-0.5">
          <span className="block">Not saved:</span>
          {result.failures.map((line, index) => (
            <span className="block" dir="auto" key={index}>
              {line}
            </span>
          ))}
        </span>
      ) : null}
    </CrmNote>
  );
}

export function OffPlanBulkBar({ bulk, idPrefix }: { bulk: ReturnType<typeof useOffPlanBulk>; idPrefix: string }) {
  const { chosen, confirming, offered, result, run, targets } = bulk;
  if (!offered && !result && !run) return null;

  const count = countText(chosen.size);
  const visits = chosen.size === 1 ? "off-plan visit" : "off-plan visits";
  const noteId = `${idPrefix}-offplan-bulk-note`;

  return (
    <CrmBlock className="border-t border-slate-100" title="Answer several at once">
      <div className="grid min-w-0 gap-3">
        {result ? <OffPlanBulkResult result={result} /> : null}
        {offered ? (
          <>
            <p className="break-words text-sm font-medium leading-6 text-slate-600">
              Tick the visits to answer, or select them all, then approve or refuse them together. Each one is saved on its own, exactly as its own
              buttons do, and its rep is told.
            </p>
            <CrmCheck checked={chosen.size === targets.length} disabled={run !== null} onChange={bulk.chooseAll}>
              {`Select all ${countText(targets.length)} off-plan visits you can answer`}
            </CrmCheck>
          </>
        ) : null}
        {run ? (
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <CrmButton busy disabled>
              {`Saving ${countText(Math.min(run.done + 1, run.total))} of ${countText(run.total)}`}
            </CrmButton>
          </div>
        ) : offered && chosen.size > 0 ? (
          confirming ? (
            <div className="grid min-w-0 gap-2 border border-orange-200 bg-orange-50/40 px-3.5 py-3">
              <p className="break-words text-sm font-black text-slate-950">{`${confirming === "approve" ? "Approve" : "Refuse"} ${count} ${visits}?`}</p>
              <p className="break-words text-sm font-medium leading-6 text-slate-600">
                {confirming === "approve"
                  ? "Each one is approved as your decision. One at the manager’s step goes on to SFE; one at SFE’s step counts from then."
                  : "Each one is refused with the note below, which every rep reads, and counts in nothing."}{" "}
                One that cannot be saved is named, and the others stand.
              </p>
              {confirming === "refuse" ? (
                <CrmField hint="Needed to refuse. Every rep reads it." htmlFor={noteId} label="Note for the reps">
                  <textarea
                    className={crmTextareaClassName}
                    id={noteId}
                    maxLength={UNPLANNED_DECISION_NOTE_MAX}
                    onChange={(event) => bulk.writeNote(event.target.value)}
                    rows={2}
                    value={bulk.note}
                  />
                </CrmField>
              ) : null}
              {bulk.problem ? <CrmNote tone="bad">{bulk.problem}</CrmNote> : null}
              <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
                <CrmButton onClick={() => void bulk.respond(confirming)} variant={confirming === "approve" ? "success" : "danger"}>
                  {`${confirming === "approve" ? "Approve" : "Refuse"} ${count}`}
                </CrmButton>
                <CrmButton onClick={() => bulk.openConfirm(null)}>Not yet</CrmButton>
              </div>
            </div>
          ) : (
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <CrmButton onClick={() => bulk.openConfirm("approve")} variant="success">
                {`Approve ${count}`}
              </CrmButton>
              <CrmButton onClick={() => bulk.openConfirm("refuse")} variant="danger">
                {`Refuse ${count}`}
              </CrmButton>
              <CrmButton onClick={() => bulk.chooseAll(false)} size="sm" variant="ghost">
                Clear selection
              </CrmButton>
            </div>
          )
        ) : null}
      </div>
    </CrmBlock>
  );
}
