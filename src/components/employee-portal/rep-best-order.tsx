"use client";

import { useState, type ComponentType, type ReactNode } from "react";

import { CrmButton } from "@/components/phoenix-crm/crm-button";
import type { RepBestOrder } from "@/lib/phoenix-crm/best-order-rules";

/**
 * The rep's "Best order" button, on his own day (owner, 15 Dec 2026: "a 'best order' button on the rep's own day plan
 * that sorts his planned visits into the shortest drive — a suggestion he can take or leave, never a check on him").
 *
 * 🔴 GOLDEN RULE #1 — the owner's pick is his word for ONE optional button, and nothing more:
 *   · it runs only when he presses it, saves nothing and changes no record — "Back to my plan" is his plan, untouched;
 *   · it never asks the phone where he is: the drive starts at his first visit, and the press sends nothing but itself;
 *   · the answer is the suggested order and the drive time, and no other word about him.
 * The server answers an ORDER of his customer ids; the names are the ones his panel already holds.
 *
 * 🔴 THE PRESS DOWNLOADS WHAT IT SHOWS (owner, 19 Dec 2026: "shrink the Today tab for weak signal"). This file is
 * all his landing page carries: the plan he already sees and one button. The order list, the request helper and the
 * drive-time words are `rep-best-order-view.tsx`, fetched on the press, so a rep who never presses never downloads
 * them. A press with no signal to fetch them says so, and his plan stays on screen.
 */

type View = typeof import("@/components/employee-portal/rep-best-order-view");

type Shown =
  | { kind: "plan" }
  | { kind: "loading" }
  | { kind: "order"; order: RepBestOrder; View: ComponentType<{ nameOf: (id: string) => string | null; order: RepBestOrder }> }
  | { kind: "failed"; message: string };

const NO_SIGNAL = "The suggested order could not be worked out just now. Your plan is unchanged.";

export function RepBestOrderSwitch({ children, stops }: { children: ReactNode; stops: ReadonlyArray<{ customerId: string; name: string }> }) {
  const [shown, setShown] = useState<Shown>({ kind: "plan" });
  const names = new Map(stops.map((stop) => [stop.customerId, stop.name]));
  const nameOf = (id: string) => names.get(id) ?? null;

  async function press() {
    setShown({ kind: "loading" });
    let view: View;
    try {
      view = await import("@/components/employee-portal/rep-best-order-view");
    } catch {
      setShown({ kind: "failed", message: NO_SIGNAL });
      return;
    }
    const answer = await view.fetchRepBestOrder();
    setShown(answer.kind === "order" ? { kind: "order", order: answer.order, View: view.RepBestOrderView } : answer);
  }

  if (shown.kind === "plan" || shown.kind === "loading") {
    return (
      <>
        {children}
        <div className="flex flex-wrap items-center gap-2 border-t border-slate-200 bg-white px-3 py-2">
          <CrmButton busy={shown.kind === "loading"} onClick={() => void press()} size="sm">
            Best order
          </CrmButton>
        </div>
      </>
    );
  }

  return (
    <div className="min-w-0">
      <p className="border-b border-slate-200 bg-slate-50 px-3 py-1 text-phx-sm font-bold uppercase tracking-[0.08em] text-slate-500">
        Suggested order
      </p>
      {shown.kind === "failed" ? (
        <p className="break-words px-3 py-2 text-phx-sm font-semibold text-slate-700">{shown.message}</p>
      ) : (
        <shown.View nameOf={nameOf} order={shown.order} />
      )}
      <div className="flex flex-wrap items-center gap-2 border-t border-slate-200 bg-white px-3 py-2">
        <CrmButton onClick={() => setShown({ kind: "plan" })} size="sm">
          Back to my plan
        </CrmButton>
      </div>
    </div>
  );
}
