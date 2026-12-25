"use client";

import { useState, type ReactNode } from "react";

import { APPROVAL_CHART_TAB, type ApprovalChartId } from "@/lib/approval-charts/tabs";
import { cn } from "@/lib/utils";

import { ApprovalRoutes } from "./approval-routes";

/**
 * Two tabs for a page that had none: the page's own work, and the chart of how its approvals go. The work stays
 * mounted behind the chart, so what somebody typed or opened is still there on the way back.
 */
export function ApprovalTabs({
  chart,
  children,
  className,
  label,
}: {
  chart: ApprovalChartId;
  children: ReactNode;
  /** The spacing the page's own work had before it stood in a tab. */
  className?: string;
  label: string;
}) {
  const [open, setOpen] = useState<"chart" | "work">("work");
  return (
    <div className="min-w-0 space-y-5">
      <div aria-label={`${label} and how it is approved`} className="flex flex-wrap border-b border-phx-line" role="tablist">
        {(["work", "chart"] as const).map((key) => (
          <button
            aria-selected={open === key}
            className={cn(
              "-mb-px min-h-11 border-b-2 px-4 py-2 text-left text-sm transition-colors",
              open === key ? "border-phx-accent font-black text-phx-ink" : "border-transparent font-bold text-phx-ink-soft hover:text-phx-ink",
            )}
            key={key}
            onClick={() => setOpen(key)}
            role="tab"
            type="button"
          >
            {key === "work" ? label : APPROVAL_CHART_TAB[chart]}
          </button>
        ))}
      </div>
      <div className={open === "work" ? cn("min-w-0", className) : "hidden"}>{children}</div>
      {open === "chart" ? <ApprovalRoutes chart={chart} /> : null}
    </div>
  );
}
