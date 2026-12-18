"use client";

/**
 * What "Best order" shows once pressed, and the read behind it — downloaded only when the rep presses the button
 * (`rep-best-order.tsx`). Owner, 19 Dec 2026: "shrink the Today tab for weak signal". The press is optional and most
 * days never happens, so the order list, the request helper and the drive-time words no longer ride on every
 * landing page a rep opens.
 */

import { crmGet, messageOf } from "@/components/phoenix-crm/api";
import { BestOrderList } from "@/components/phoenix-crm/best-order-list";
import { REP_BEST_ORDER_START_NOTE, type RepBestOrder } from "@/lib/phoenix-crm/best-order-rules";
import type { PhoenixCrmListType } from "@/lib/phoenix-crm/types";

const LIST_LABEL: Record<PhoenixCrmListType, string> = { AM: "AM", PM: "PM", Pharmacy: "Pharmacies" };

export const NOT_WORKED_OUT = "The suggested order could not be worked out just now. Your plan is unchanged.";

export type RepBestOrderAnswer = { kind: "order"; order: RepBestOrder } | { kind: "failed"; message: string };

/** Asks for today's suggested order. Never throws: a refusal or a lost signal is a message, and the plan stays his. */
export async function fetchRepBestOrder(): Promise<RepBestOrderAnswer> {
  try {
    const order = await crmGet<RepBestOrder | null>("/api/phoenix-crm/today/best-order", "bestOrder");
    return order && order.lists.length > 0 ? { kind: "order", order } : { kind: "failed", message: NOT_WORKED_OUT };
  } catch (error) {
    return { kind: "failed", message: messageOf(error) };
  }
}

export function RepBestOrderView({ nameOf, order }: { nameOf: (id: string) => string | null; order: RepBestOrder }) {
  return (
    <>
      {order.lists.map((list) => (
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
      <p className="break-words px-3 pb-2 text-phx-xs text-slate-500">Drive times: {order.credit}</p>
    </>
  );
}
