"use client";

import { useState } from "react";

import { crmGet, messageOf } from "@/components/phoenix-crm/api";
import { BestOrderList } from "@/components/phoenix-crm/best-order-list";
import { CrmButton } from "@/components/phoenix-crm/ui";
import { MANAGER_BEST_ORDER_START_NOTE, type ManagerBestOrder } from "@/lib/phoenix-crm/best-order-rules";

/**
 * The "Best order" button on a manager's day (owner, 15 Dec 2026: "Both plans"). The AM half and the PM half are each
 * put into the shortest drive, apart — a suggestion, shown above the plan table and closed again with "Back to the
 * plan". It saves nothing and changes no record.
 *
 * The server answers an ORDER of the plan's customer keys (`c:<id>` / `m:<id>`) per half — never a point — through
 * the manager-day page's own gate; the names are the ones the page already holds.
 */

type Shown = { kind: "closed" } | { kind: "loading" } | { kind: "order"; order: ManagerBestOrder } | { kind: "failed"; message: string };

const NOT_WORKED_OUT = "The suggested order could not be worked out just now. The plan is unchanged.";

export function ManagerBestOrderButton({
  date,
  halves,
  seatId,
}: {
  date: string;
  /** The day's planned customers, by half, with the keys the route answers in. */
  halves: ReadonlyArray<{ half: "AM" | "PM"; customers: ReadonlyArray<{ key: string | null; name: string }> }>;
  seatId: string;
}) {
  const [shown, setShown] = useState<Shown>({ kind: "closed" });
  const names = new Map<string, string>();
  for (const half of halves) for (const customer of half.customers) if (customer.key) names.set(customer.key, customer.name);
  const nameOf = (key: string) => names.get(key) ?? null;

  async function press() {
    setShown({ kind: "loading" });
    try {
      const url = `/api/phoenix-crm/manager-day/best-order?seatId=${encodeURIComponent(seatId)}&date=${encodeURIComponent(date)}`;
      const order = await crmGet<ManagerBestOrder | null>(url, "bestOrder");
      setShown(order && order.halves.length > 0 ? { kind: "order", order } : { kind: "failed", message: NOT_WORKED_OUT });
    } catch (error) {
      setShown({ kind: "failed", message: messageOf(error) });
    }
  }

  if (shown.kind === "closed" || shown.kind === "loading") {
    return (
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <CrmButton busy={shown.kind === "loading"} onClick={() => void press()} size="sm">
          Best order
        </CrmButton>
      </div>
    );
  }

  return (
    <div className="mb-3 min-w-0 border border-slate-200 bg-white">
      <p className="border-b border-slate-200 bg-slate-50 px-3 py-1 text-phx-sm font-bold uppercase tracking-[0.08em] text-slate-500">
        Suggested order
      </p>
      {shown.kind === "failed" ? (
        <p className="break-words px-3 py-2 text-phx-sm font-semibold text-slate-700">{shown.message}</p>
      ) : (
        <>
          {shown.order.halves.map((half) => (
            <BestOrderList
              key={half.half}
              km={half.km}
              label={half.half}
              minutes={half.minutes}
              nameOf={nameOf}
              order={half.order}
              unplaced={half.unplaced}
            />
          ))}
          <p className="break-words border-t border-slate-200 px-3 pt-2 text-phx-xs font-semibold text-slate-600">{MANAGER_BEST_ORDER_START_NOTE}</p>
          <p className="break-words px-3 pb-2 text-phx-xs text-slate-500">Drive times: {shown.order.credit}</p>
        </>
      )}
      <div className="flex flex-wrap items-center gap-2 border-t border-slate-200 px-3 py-2">
        <CrmButton onClick={() => setShown({ kind: "closed" })} size="sm">
          Back to the plan
        </CrmButton>
      </div>
    </div>
  );
}
