"use client";

/**
 * The customer potential on an approval window (owner, 18 Dec 2026: "the customer potential must appear in the
 * approvers window … the full customer potential for this customer, his pharmacies, his achievement in every
 * pharmacy"). Shown on the marketing request's approver detail and on the direct order's detail, to every rung that
 * reads them; never to the person who raised the request (the route refuses, and this panel then draws nothing).
 *
 * The heavy read (the Potential vs sales engine) waits until the panel is near the screen and goes through the
 * approval panels' shared queue, so the window itself never waits for it. The figures and their words are Potential vs sales' own — `CustomerBlock` draws them.
 */

import { useEffect, useState } from "react";

import { readMarketingPanel } from "@/components/marketing-requests/marketing-panel-reads";
import { CustomerBlock } from "@/components/phoenix-crm/potential-sales-view";
import { LoadingSpinner } from "@/components/ui/loading-state";
import { useNearViewport } from "@/hooks/use-near-viewport";
import { adminPanelHeaderClassName } from "@/components/admin/admin-design-tokens";
import type { ApprovalPotentialPanel } from "@/lib/phoenix-crm/approval-potential-rules";

type Load = { state: "loading" } | { state: "shown"; panel: ApprovalPotentialPanel } | { state: "hidden" } | { state: "failed"; message: string };

export function CustomerPotentialApprovalPanel({ className = "", endpoint }: { className?: string; endpoint: string }) {
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [nearRef, isNear] = useNearViewport<HTMLDivElement>();

  useEffect(() => {
    if (!isNear) return;
    let cancelled = false;
    void (async () => {
      try {
        // Through the approval panels' one door: near the screen only, three at once page-wide, an answer reused a
        // few minutes in this tab (marketing-panel-reads.ts, the 30 Nov slowdown).
        const response = await readMarketingPanel(endpoint);
        const payload = response.payload as (ApprovalPotentialPanel & { message?: unknown }) | null;
        if (cancelled) return;
        // Not this viewer's to see (the requester himself): draw nothing at all.
        if (response.status === 403) setLoad({ state: "hidden" });
        else if (!response.ok || !payload) setLoad({ state: "failed", message: typeof payload?.message === "string" ? payload.message : "The customer potential could not be read." });
        else setLoad({ state: "shown", panel: payload });
      } catch {
        if (!cancelled) setLoad({ state: "failed", message: "The customer potential could not be read." });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [endpoint, isNear]);

  if (load.state === "hidden") return null;

  return (
    <section className={`min-w-0 border border-slate-200 bg-white ${className}`} data-approval-potential="" ref={nearRef}>
      <div className={`flex min-w-0 items-center gap-3 px-4 py-2.5 ${adminPanelHeaderClassName}`}>
        <span aria-hidden className="h-5 w-1 shrink-0 bg-orange-500" />
        <div className="min-w-0">
          <h3 className="break-words text-sm font-black uppercase tracking-[0.1em] text-white">Customer potential</h3>
          {load.state === "shown" && load.panel.halfLabel ? <p className="mt-0.5 break-words text-xs font-semibold text-slate-300">{load.panel.halfLabel}</p> : null}
        </div>
      </div>
      {load.state === "loading" ? (
        <p className="flex items-center gap-2 px-4 py-3 text-phx-xs font-medium text-slate-500">
          <LoadingSpinner /> Reading the customer potential…
        </p>
      ) : load.state === "failed" ? (
        <p className="border-t border-amber-200 bg-amber-50 px-4 py-2.5 text-phx-xs font-bold text-amber-900">{load.message} The rest of this window is still accurate.</p>
      ) : (
        <PanelBody panel={load.panel} />
      )}
    </section>
  );
}

function PanelBody({ panel }: { panel: ApprovalPotentialPanel }) {
  return (
    <div className="min-w-0">
      <p className="break-words px-4 pt-3 text-xs font-semibold text-slate-600">{panel.intro}</p>
      {panel.empty ? (
        <p className="mx-4 my-3 break-words border border-slate-200 bg-slate-50 px-3 py-2.5 text-phx-sm font-bold text-slate-700">{panel.empty}</p>
      ) : (
        <div className="mt-3 grid min-w-0 gap-4">
          {panel.customers.map((entry) => {
            const marked = new Set(entry.onRequest);
            return (
              <CustomerBlock
                customer={entry.customer}
                key={entry.customer.customerId}
                pharmacyBadge={(key) => (marked.has(key) ? panel.badge : null)}
                showLine
                why={entry.why}
              />
            );
          })}
        </div>
      )}
      <p className="break-words border-t border-slate-100 px-4 py-2.5 text-xs font-medium text-slate-500">{panel.targetRule}</p>
    </div>
  );
}
