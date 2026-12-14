"use client";

import { useState, type ReactNode } from "react";

import { crmGet, messageOf } from "@/components/phoenix-crm/api";
import { BestOrderList } from "@/components/phoenix-crm/best-order-list";
import { CrmButton } from "@/components/phoenix-crm/ui";
import { REP_BEST_ORDER_START_NOTE, type RepBestOrder } from "@/lib/phoenix-crm/best-order-rules";
import type { PhoenixCrmListType } from "@/lib/phoenix-crm/types";

/**
 * The rep's "Best order" button, on his own day (owner, 15 Dec 2026: "a 'best order' button on the rep's own day plan
 * that sorts his planned visits into the shortest drive — a suggestion he can take or leave, never a check on him").
 *
 * 🔴 GOLDEN RULE #1 — the owner's pick is his word for ONE optional button, and nothing more:
 *   · it runs only when he presses it, saves nothing and changes no record — "Back to my plan" is his plan, untouched;
 *   · it never asks the phone where he is: the drive starts at his first visit, and the press sends nothing but itself;
 *   · the answer is the suggested order and the drive time, and no other word about him.
 * The server answers an ORDER of his customer ids; the names are the ones his panel already holds.
 */

const LIST_LABEL: Record<PhoenixCrmListType, string> = { AM: "AM", PM: "PM", Pharmacy: "Pharmacies" };

type Shown = { kind: "plan" } | { kind: "loading" } | { kind: "order"; order: RepBestOrder } | { kind: "failed"; message: string };

const NOT_WORKED_OUT = "The suggested order could not be worked out just now. Your plan is unchanged.";

export function RepBestOrderSwitch({ children, stops }: { children: ReactNode; stops: ReadonlyArray<{ customerId: string; name: string }> }) {
  const [shown, setShown] = useState<Shown>({ kind: "plan" });
  const names = new Map(stops.map((stop) => [stop.customerId, stop.name]));
  const nameOf = (id: string) => names.get(id) ?? null;

  async function press() {
    setShown({ kind: "loading" });
    try {
      const order = await crmGet<RepBestOrder | null>("/api/phoenix-crm/today/best-order", "bestOrder");
      setShown(order && order.lists.length > 0 ? { kind: "order", order } : { kind: "failed", message: NOT_WORKED_OUT });
    } catch (error) {
      setShown({ kind: "failed", message: messageOf(error) });
    }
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
        <>
          {shown.order.lists.map((list) => (
            <BestOrderList
              done={list.done}
              key={list.listType}
              km={list.km}
              label={LIST_LABEL[list.listType]}
              minutes={list.minutes}
              nameOf={nameOf}
              order={list.order}
              unplaced={list.unplaced}
            />
          ))}
          <p className="break-words border-t border-slate-200 px-3 pt-2 text-phx-xs font-semibold text-slate-600">{REP_BEST_ORDER_START_NOTE}</p>
          <p className="break-words px-3 pb-2 text-phx-xs text-slate-500">Drive times: {shown.order.credit}</p>
        </>
      )}
      <div className="flex flex-wrap items-center gap-2 border-t border-slate-200 bg-white px-3 py-2">
        <CrmButton onClick={() => setShown({ kind: "plan" })} size="sm">
          Back to my plan
        </CrmButton>
      </div>
    </div>
  );
}
