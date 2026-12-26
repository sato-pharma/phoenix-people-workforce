"use client";

import { AlertTriangle } from "lucide-react";

import type { DisputeCase } from "@/lib/dispute-center/types.ts";

// What the module's own records show about a case: the same block in the Dispute Center and on the
// Deduction Disputes page, so the two never tell a reader different facts about one dispute.
export function DisputeFacts({ dispute }: { dispute: DisputeCase }) {
  if (dispute.facts.length === 0 && !dispute.factsIncomplete) return null;
  return (
    <section className="@container border border-slate-200 bg-white">
      <h3 className="border-b border-slate-200 bg-slate-50 px-4 py-2 text-phx-xs font-black uppercase tracking-wide text-slate-600">
        What the records show
      </h3>
      <dl className="divide-y divide-slate-100">
        {dispute.facts.map((fact) => (
          <div
            className="grid grid-cols-1 gap-0.5 px-4 py-2 @min-[480px]:grid-cols-[minmax(8rem,14rem)_minmax(0,1fr)] @min-[480px]:gap-3"
            key={`${fact.label}-${fact.value}`}
          >
            <dt className="text-phx-xs font-black uppercase tracking-wide text-slate-500">{fact.label}</dt>
            <dd
              className={`min-w-0 break-words text-sm ${
                fact.tone === "danger"
                  ? "font-bold text-rose-700"
                  : fact.tone === "warning"
                    ? "font-bold text-amber-700"
                    : fact.tone === "success"
                      ? "font-bold text-emerald-700"
                      : "text-slate-800"
              }`}
            >
              {fact.value}
            </dd>
          </div>
        ))}
      </dl>
      {dispute.factsIncomplete ? (
        <p className="flex items-start gap-2 border-t border-slate-200 bg-amber-50 px-4 py-2 text-xs font-bold text-amber-800">
          <AlertTriangle aria-hidden className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          Part of the record could not be read. Treat anything missing here as unknown, not as nothing.
        </p>
      ) : null}
    </section>
  );
}
