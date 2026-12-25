"use client";

import { useState } from "react";

import { WorkflowChart } from "@/components/workflow-control/workflow-chart";
import { APPROVAL_CHARTS } from "@/lib/approval-charts/routes";
import type { ApprovalChartId } from "@/lib/approval-charts/tabs";
import { cn } from "@/lib/utils";

/**
 * How one approval goes: a button for each kind of request, its chart, and beside it the short rules a chart cannot
 * draw. It reads no request and decides nothing.
 */
export function ApprovalRoutesPanel({ chart: id }: { chart: ApprovalChartId }) {
  const chart = APPROVAL_CHARTS[id];
  const [routeId, setRouteId] = useState(chart.routes[0].id);
  const route = chart.routes.find((entry) => entry.id === routeId) ?? chart.routes[0];

  return (
    <section className="@container min-w-0 border border-phx-line bg-white" data-approval-chart={id}>
      <div className="border-b border-phx-line px-4 py-3 sm:px-5">
        <h2 className="text-base font-black text-phx-ink">{chart.title}</h2>
      </div>
      {chart.routes.length > 1 ? (
        <div aria-label="Which request" className="flex flex-wrap gap-2 border-b border-phx-line px-4 py-3 sm:px-5" role="group">
          {chart.routes.map((entry) => (
            <button
              aria-pressed={entry.id === route.id}
              className={cn(
                "min-h-10 border px-3 py-1.5 text-left text-sm font-bold transition",
                entry.id === route.id
                  ? "border-phx-ink bg-phx-ink text-phx-surface"
                  : "border-phx-line-strong bg-white text-phx-ink-2 hover:border-phx-ink hover:text-phx-ink",
              )}
              key={entry.id}
              onClick={() => setRouteId(entry.id)}
              type="button"
            >
              {entry.label}
            </button>
          ))}
        </div>
      ) : null}
      <div className="grid gap-4 p-3 sm:p-5 @min-[760px]:grid-cols-[minmax(0,1fr)_minmax(0,20rem)]">
        <WorkflowChart key={route.id} name={`${chart.title}: ${route.label}`} steps={route.steps} />
        <div className="min-w-0">
          <h3 className="text-phx-xs font-black uppercase tracking-[0.10em] text-phx-ink-soft">Good to know</h3>
          <ul className="mt-2 divide-y divide-phx-line border-y border-phx-line">
            {route.notes.map((note) => (
              <li className="py-2.5 text-sm leading-6 text-phx-ink-2" key={note}>
                {note}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
