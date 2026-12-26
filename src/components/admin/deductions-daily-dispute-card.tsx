"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, Clock3 } from "lucide-react";

import { DisputeConversation } from "@/components/disputes/dispute-conversation";
import { DisputeDecisionPanel } from "@/components/disputes/dispute-decision-panel";
import { DisputeFacts } from "@/components/disputes/dispute-facts";
import { disputeWaitsOnReviewer } from "@/lib/dispute-center/state.ts";
import type { DisputeCase } from "@/lib/dispute-center/types.ts";
import { stableCurrencyFormatter } from "@/lib/format/stable-currency";
import { readFailureMessage } from "@/lib/http/connection-words";
import { replyMessage } from "@/lib/http/reply-words";
import { cn } from "@/lib/utils";

/**
 * A dispute on a RELEASED DAILY deduction, as one card of the Deduction Disputes inbox (owner, 2026-12-26:
 * "Why I can't find this dispute?"). The record, the conversation and the decision are the Dispute Center's
 * own components on the Dispute Center's own routes, so a decision made here is the decision made there:
 * accept withdraws the line and never charges the day, reject lets it stand. Only a Super Admin answers.
 */

const chipClassName = "inline-flex items-center border px-2 py-0.5 text-phx-xs font-black uppercase tracking-[0.08em]";

function money(value: number): string {
  return stableCurrencyFormatter("en-EG", {
    currency: "EGP",
    maximumFractionDigits: 2,
    minimumFractionDigits: 2,
    style: "currency",
  }).format(value);
}

function stateWords(dispute: DisputeCase): string {
  if (dispute.state === "reopen_requested") return "Asked to reopen";
  if (dispute.state === "needs_attention") return "Needs attention";
  if (dispute.state === "waiting_reviewer") return "Waiting for reply";
  if (dispute.state === "waiting_employee") return "Answered";
  return dispute.decision?.favoursEmployee ? "Accepted" : "Rejected";
}

export function DailyDisputeCard({
  canReply,
  listed,
  onChanged,
}: {
  canReply: boolean;
  /** The case as the list carries it; the whole record is read when the card opens. */
  listed: DisputeCase;
  onChanged: () => void | Promise<void>;
}) {
  const [full, setFull] = useState<DisputeCase | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/dispute-center/cases/daily/${encodeURIComponent(listed.ref)}`, { cache: "no-store" })
      .then(async (response) => {
        const payload = (await response.json().catch(() => ({}))) as { case?: DisputeCase; error?: unknown; message?: unknown };
        if (!response.ok || !payload.case) throw new Error(replyMessage(payload, "The full record could not be loaded."));
        return payload.case;
      })
      .then((loaded) => {
        if (cancelled) return;
        setError(null);
        setFull(loaded);
      })
      .catch((caught: unknown) => {
        if (!cancelled) setError(readFailureMessage(caught, "The full record could not be loaded."));
      });
    return () => {
      cancelled = true;
    };
  }, [listed.ref, version]);

  const dispute = full ?? listed;
  const waiting = disputeWaitsOnReviewer(dispute.state);
  const accepted = dispute.state === "decided" && dispute.decision?.favoursEmployee === true;

  async function changed() {
    setVersion((current) => current + 1);
    await onChanged();
  }

  return (
    <article className="@container border border-slate-200 bg-white shadow-sm">
      <header className="flex flex-col gap-3 border-b border-slate-200 bg-slate-50 px-4 py-3 @min-[560px]:flex-row @min-[560px]:items-start @min-[560px]:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="break-words text-base font-black text-slate-950">{dispute.employeeName}</h3>
            <span
              className={cn(
                chipClassName,
                waiting ? "border-amber-200 bg-amber-50 text-amber-700" : "border-emerald-200 bg-emerald-50 text-emerald-700",
              )}
            >
              {waiting ? <Clock3 aria-hidden className="mr-1 h-3 w-3" /> : <CheckCircle2 aria-hidden className="mr-1 h-3 w-3" />}
              {stateWords(dispute)}
            </span>
          </div>
          {dispute.dailyLine ? (
            <>
              <p className="mt-1 break-words text-sm font-bold text-slate-900">Daily deduction for {dispute.dailyLine.daysLabel}</p>
              <p className="mt-0.5 break-words text-xs font-semibold text-slate-600">{dispute.dailyLine.typeLabel}</p>
            </>
          ) : (
            <p className="mt-1 break-words text-sm font-semibold text-slate-700">{dispute.title}</p>
          )}
        </div>
        {dispute.dailyLine ? (
          <div className="text-left @min-[560px]:text-right">
            <p className="text-phx-xs font-black uppercase tracking-[0.12em] text-slate-500">Released during the month</p>
            <p className="text-xl font-black text-orange-600">{accepted ? "Not charged" : money(dispute.dailyLine.amount)}</p>
          </div>
        ) : null}
      </header>

      <div className="grid grid-cols-1 gap-4 p-4 @min-[900px]:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-3">
          {error ? (
            <p className="border border-rose-200 bg-rose-50 px-4 py-2 text-xs font-semibold text-rose-700" role="alert">
              {error}
            </p>
          ) : null}
          <DisputeFacts dispute={dispute} />
        </div>
        <div className="min-w-0 space-y-4">
          <DisputeConversation
            closedNote={canReply ? undefined : "You can read this dispute here. Only a Super Admin can reply."}
            dispute={{ ...dispute, canReply: canReply && dispute.canReply }}
            onSent={changed}
          />
          {canReply && dispute.viewer.isReviewer ? <DisputeDecisionPanel dispute={dispute} onDone={changed} /> : null}
        </div>
      </div>
    </article>
  );
}
