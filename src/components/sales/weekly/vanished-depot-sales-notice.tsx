"use client";

import { AlertTriangle, ChevronDown, ChevronUp } from "lucide-react";
import { useState } from "react";

import { weeklyDistributorLabel } from "@/lib/sales/weekly/display-labels";
import type { VanishedDepotSale } from "@/lib/sales/weekly/vanished-depot-sales";

// Sales that left a distributor's later sheets of the same month (vanished-depot-sales.ts). The figures on
// the page still hold them, so this says how much and where, and changes nothing. The total is a VALUE:
// units of different products are never added, so units stand only on each product's own line.

const money = (value: number) => `EGP ${value.toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
const units = (value: number) => value.toLocaleString("en-US", { maximumFractionDigits: 0 });
const unitCount = (value: number) => `${units(value)} ${Math.abs(value) === 1 ? "unit" : "units"}`;
const week = (value: number | null) => (value == null ? "an earlier week" : `week ${value}`);

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const monthName = (cycleMonth: string) => {
  const [year, month] = cycleMonth.split("-");
  return `${MONTHS[Number(month) - 1] ?? month} ${year}`;
};

export function VanishedDepotSalesNotice({ rows }: { rows: readonly VanishedDepotSale[] }) {
  const [open, setOpen] = useState(false);
  if (rows.length === 0) return null;
  const total = rows.reduce((sum, row) => sum + row.salesValue, 0);
  return (
    <section className="border border-amber-300 bg-amber-50 text-amber-950 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3 p-3">
        <div className="flex min-w-0 flex-1 basis-72 items-start gap-2">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
          <div className="min-w-0">
            <h2 className="break-words text-sm font-black">{`${money(total)} may be counted twice`}</h2>
            <p className="mt-0.5 break-words text-sm font-medium">
              {rows.length === 1 ? "One depot sale was" : `${units(rows.length)} depot sales were`} on an earlier week&apos;s sheet and left off the
              distributor&apos;s later sheets of the same month. That usually means the distributor moved the sales to another depot,
              and both depots are counted here. Check them against the distributor&apos;s last sheet of the month.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          aria-expanded={open}
          className="flex shrink-0 items-center gap-1.5 border border-amber-400 bg-white px-3 py-2 text-sm font-black text-amber-900 hover:bg-amber-100"
        >
          {open ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          {open ? "Hide the list" : "Show the list"}
        </button>
      </div>
      {open ? (
        <div className="border-t border-amber-300 bg-white">
          <table className="hidden w-full table-fixed text-sm md:table">
            <colgroup>
              <col style={{ width: "32%" }} />
              <col style={{ width: "24%" }} />
              <col style={{ width: "24%" }} />
              <col style={{ width: "20%" }} />
            </colgroup>
            <thead className="bg-[#020617] text-left text-phx-xs font-black uppercase tracking-wide text-white">
              <tr>
                <th className="px-3 py-2">Depot</th>
                <th className="px-2 py-2">Product</th>
                <th className="px-2 py-2">Sheets</th>
                <th className="px-3 py-2 text-right">Still counted</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row, index) => (
                <tr key={`${rowKey(row)}|${index}`} className="border-t border-phx-line align-top">
                  <td className="break-words px-3 py-2 font-semibold text-phx-ink">
                    <span dir="auto">{row.branchName}</span>
                    <span className="block text-xs font-medium text-phx-ink-soft">{distributor(row)}</span>
                  </td>
                  <td className="break-words px-2 py-2 text-phx-ink-2">{row.productName}</td>
                  <td className="break-words px-2 py-2 text-phx-ink-2">
                    {monthName(row.cycleMonth)}
                    <span className="block text-xs text-phx-ink-soft">{sheets(row)}</span>
                  </td>
                  <td className="break-words px-3 py-2 text-right font-bold tabular-nums text-phx-ink">
                    {money(row.salesValue)}
                    <span className="block text-xs font-medium text-phx-ink-soft">{unitCount(row.salesUnits)}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <ul className="divide-y divide-phx-line md:hidden">
            {rows.map((row, index) => (
              <li key={`${rowKey(row)}|${index}`} className="p-3 text-sm">
                <p className="break-words font-black text-phx-ink"><span dir="auto">{row.branchName}</span></p>
                <p className="break-words text-xs font-medium text-phx-ink-soft">{distributor(row)}</p>
                <p className="mt-1 break-words font-semibold text-phx-ink-2">{row.productName}</p>
                <p className="mt-1 break-words font-bold tabular-nums text-phx-ink">{`${money(row.salesValue)} for ${unitCount(row.salesUnits)}`}</p>
                <p className="break-words text-xs text-phx-ink-soft">{`${monthName(row.cycleMonth)}. ${sheets(row)}`}</p>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}

const rowKey = (row: VanishedDepotSale) => `${row.cycleMonth}|${row.distributorCode}|${row.branchName}|${row.productCode}`;
const distributor = (row: VanishedDepotSale) => weeklyDistributorLabel(row.distributorName, row.distributorCode);
const sheets = (row: VanishedDepotSale) => `Last on ${week(row.lastSeenWeekNumber)}, not on ${week(row.lastSheetWeekNumber)}`;
