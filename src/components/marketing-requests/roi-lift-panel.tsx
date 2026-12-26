"use client";

// Marketing ROI Report — the "Extra sales" tab. The figures and their meaning are roi-lift.ts; this only
// draws them: the answer in one sentence, then one line per pay month.

import * as React from "react";

import { adminInsetPanelClassName, adminPanelClassName } from "@/components/admin/admin-design-tokens";
import {
  PortalDesktopTable,
  PortalRecordCard,
  PortalRecordFields,
  PortalResponsiveDataList,
} from "@/components/employee-portal/portal-primitives";
import { LoadingSpinner } from "@/components/ui/loading-state";
import { readFailureMessage } from "@/lib/http/connection-words";
import { LIFT_WINDOW_MONTHS, salesLiftSentence, type SalesLift, type SalesLiftRow } from "@/lib/marketing-requests/roi-lift";
import { periodProseLabel } from "@/lib/sales/periods";
import { cn } from "@/lib/utils";

const formatter = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const money = (value: number) => formatter.format(Math.round(value));
const signed = (value: number) => (Math.round(value) > 0 ? `+${money(value)}` : money(value));

function monthsNote(row: SalesLiftRow): string {
  return row.months >= LIFT_WINDOW_MONTHS ? `${row.months} months compared` : `${row.months} of ${LIFT_WINDOW_MONTHS} months so far`;
}

function extraTone(value: number): string {
  return Math.round(value) < 0 ? "text-rose-700" : "text-emerald-700";
}

export function MarketingSalesLiftPanel() {
  const [lift, setLift] = React.useState<SalesLift | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    const controller = new AbortController();
    fetch("/api/marketing-requests/roi-business-report?groupBy=lift", { signal: controller.signal })
      .then(async (response) => {
        const payload = (await response.json().catch(() => null)) as (SalesLift & { message?: string }) | null;
        if (!response.ok || !payload) throw new Error(payload?.message ?? "The extra sales could not be read.");
        setLift(payload);
      })
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) setError(readFailureMessage(reason, "The extra sales could not be read."));
      });
    return () => controller.abort();
  }, []);

  if (error) {
    return <p className="border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-phx-md font-semibold text-amber-800">{error}</p>;
  }
  if (!lift) {
    return (
      <div className="flex items-center gap-2 px-4 py-8 text-phx-md font-medium text-phx-ink-soft">
        <LoadingSpinner /> Comparing the pharmacies…
      </div>
    );
  }

  const { total } = lift;
  return (
    <div className="space-y-4">
      <section className={`${adminPanelClassName} px-4 py-4`}>
        <h3 className="text-phx-lg font-black text-phx-ink">{salesLiftSentence(lift, money)}</h3>
        {total.requests > 0 ? (
          <p className="mt-1 text-phx-sm font-medium text-phx-ink-soft">
            {total.requests} paid requests cost EGP {money(total.cost)}. Published sales are counted to {periodProseLabel(lift.lastPeriod)}.{" "}
            In {lift.pairs - lift.pairsWithSales} of {lift.pairs} cases the pharmacy bought none of the promoted product, before or after.
          </p>
        ) : null}
      </section>

      {lift.rows.length > 0 ? (
        <section className={adminPanelClassName}>
          <PortalResponsiveDataList
            empty={null}
            getKey={(row) => row.payMonth}
            items={lift.rows}
            renderCard={(row) => (
              <PortalRecordCard accent="slate" title={`Paid in ${periodProseLabel(row.payMonth)}`}>
                <PortalRecordFields
                  fields={[
                    { label: "Requests", value: row.requests },
                    { label: "Cost", value: money(row.cost) },
                    { label: "Sold before", value: money(row.before) },
                    { label: "Sold after", value: money(row.after) },
                    { label: "Similar pharmacies", value: money(row.expected) },
                    { label: "Extra sales", value: signed(row.extra) },
                    { label: "Compared", value: monthsNote(row) },
                  ]}
                />
              </PortalRecordCard>
            )}
            renderTable={() => (
              <PortalDesktopTable
                className="text-phx-sm"
                cols={
                  <colgroup>
                    <col className="w-[25%]" />
                    <col className="w-[15%]" />
                    <col className="w-[15%]" />
                    <col className="w-[15%]" />
                    <col className="w-[15%]" />
                    <col className="w-[15%]" />
                  </colgroup>
                }
              >
                <thead className="bg-phx-paper text-phx-sm font-bold text-phx-ink-soft">
                  <tr>
                    <th className="px-3 py-2">Paid in</th>
                    <th className="px-3 py-2 text-right">Cost</th>
                    <th className="px-3 py-2 text-right">Sold before</th>
                    <th className="px-3 py-2 text-right">Sold after</th>
                    <th className="px-3 py-2 text-right">Similar pharmacies</th>
                    <th className="px-3 py-2 text-right">Extra sales</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-phx-paper-2">
                  {lift.rows.map((row) => (
                    <tr key={row.payMonth}>
                      <td className="px-3 py-2 align-top">
                        <p className="font-bold text-phx-ink">{periodProseLabel(row.payMonth)}</p>
                        <p className="text-phx-ink-soft">
                          {row.requests} requests · {monthsNote(row)}
                        </p>
                      </td>
                      <td className="px-3 py-2 text-right align-top text-phx-ink-2">{money(row.cost)}</td>
                      <td className="px-3 py-2 text-right align-top text-phx-ink-2">{money(row.before)}</td>
                      <td className="px-3 py-2 text-right align-top text-phx-ink-2">{money(row.after)}</td>
                      <td className="px-3 py-2 text-right align-top text-phx-ink-2">{money(row.expected)}</td>
                      <td className={cn("px-3 py-2 text-right align-top font-bold", extraTone(row.extra))}>{signed(row.extra)}</td>
                    </tr>
                  ))}
                  <tr className="bg-phx-paper font-black text-phx-ink">
                    <td className="px-3 py-2">All {total.requests} requests</td>
                    <td className="px-3 py-2 text-right">{money(total.cost)}</td>
                    <td className="px-3 py-2 text-right">{money(total.before)}</td>
                    <td className="px-3 py-2 text-right">{money(total.after)}</td>
                    <td className="px-3 py-2 text-right">{money(total.expected)}</td>
                    <td className={cn("px-3 py-2 text-right", extraTone(total.extra))}>{signed(total.extra)}</td>
                  </tr>
                </tbody>
              </PortalDesktopTable>
            )}
          />
        </section>
      ) : null}

      <p className={`${adminInsetPanelClassName} px-3.5 py-2.5 text-phx-sm font-medium text-phx-ink-soft`}>
        All figures are EGP, at the same factory price before and after. &ldquo;Similar pharmacies&rdquo; is what the paid pharmacies would have sold had they
        moved like the other pharmacies in their area over the same months. Direct orders are not counted. One large pharmacy can move a
        month, so read it as a direction until three months are in. It changes no ROI result.
      </p>
    </div>
  );
}
