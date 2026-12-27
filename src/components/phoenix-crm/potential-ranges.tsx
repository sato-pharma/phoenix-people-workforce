"use client";

/**
 * Phoenix CRM — the Potential summary (the CEO, 27 Dec 2026): one product at a time, the medical reps down the side, the
 * ranges of prescriptions a month across the top, and in each cell how many customers the rep put there. A figure opens
 * those customers in a new tab.
 *
 * The reps stand under their district managers; pressing a range's heading puts them in one list instead, the most
 * customers in that range first. Every figure of the page is already here, so a product answers at once.
 *
 * Both shells paint a table's heading black, so its buttons take the heading's own pale colour and never a dark one.
 */

import { useMemo, useState, type ReactNode } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { ArrowDown } from "lucide-react";

import { countText, percentText, plural } from "@/components/phoenix-crm/format";
import { PotentialPanel, SmallLabel } from "@/components/phoenix-crm/potential-parts";
import { NewTabLink, RangeBar, RangeMark } from "@/components/phoenix-crm/potential-ranges-parts";
import { CrmCardsOnPhone, CrmEmpty, CrmPanel, CrmTable, crmTdClassName } from "@/components/phoenix-crm/ui";
import {
  chosenProduct,
  filledOf,
  POTENTIAL_RANGES,
  rangeCustomersHref,
  rangeSummaryHref,
  rangeTable,
  rangeText,
  repsByRange,
  type PotentialRange,
  type PotentialRangesPage,
  type RangeCounts,
  type RangeProduct,
  type RangeRep,
} from "@/lib/phoenix-crm/potential-ranges-rules";
import { cn } from "@/lib/utils";

type Whose = { name: string; team?: string; rep?: string };

/** The rep, one column a range, the total: a range added to the list brings its own column. */
const WIDTHS = ["28%", ...POTENTIAL_RANGES.map(() => "12.4%"), "10%"];
const CELL = "border-b border-slate-100 p-0 align-middle";
const HEAD = "border-b border-slate-200 bg-slate-50 px-3 py-2.5 align-middle font-black text-slate-800";
const PRESSED = "transition-colors hover:bg-orange-50 focus-visible:bg-orange-50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-orange-500";

function shareText(count: number, filled: number): string {
  return filled > 0 ? percentText((count / filled) * 100) : "—";
}

/** One figure: the count, and under it its share of the row, so a row is read as a shape before it is read as numbers. */
function RangeCell({ counts, href, range, size = "rep", whose }: { counts: RangeCounts; href: string; range: PotentialRange; size?: "rep" | "team" | "all"; whose: string }) {
  const count = counts[range];
  const filled = filledOf(counts);
  const figure = (
    <span className="grid min-w-0 gap-1.5">
      <span className={cn("leading-none tabular-nums", size === "all" ? "text-2xl" : size === "team" ? "text-sm" : "text-lg", count === 0 ? "font-semibold text-slate-400" : "font-black text-slate-950")}>{countText(count)}</span>
      {size === "team" ? null : (
        <span aria-hidden className="block h-1.5 bg-slate-100">
          {count > 0 ? <RangeMark className="block h-1.5 w-auto min-w-0.5" range={range} style={{ width: `${(count / filled) * 100}%` }} /> : null}
        </span>
      )}
    </span>
  );
  const box = cn("block min-w-0 px-3", size === "all" ? "py-4" : size === "team" ? "py-2.5" : "py-3");
  if (count === 0) return <span className={box}>{figure}</span>;
  return (
    <NewTabLink className={cn(box, PRESSED)} href={href} label={`${whose}: ${plural(count, "customer", "customers")} at ${rangeText(range)}, ${shareText(count, filled)}`}>
      {figure}
    </NewTabLink>
  );
}

function NotFilled({ rep }: { rep: RangeRep }) {
  const left = rep.customers - rep.filled;
  if (rep.filled === 0) return <span className="block text-xs font-semibold text-slate-500">Nothing filled yet</span>;
  return left > 0 ? <span className="block text-xs font-semibold text-slate-500">{`${countText(left)} of ${countText(rep.customers)} not filled yet`}</span> : null;
}

function ProductTabs({ onPick, product, products }: { onPick: (product: RangeProduct) => void; product: RangeProduct; products: ReadonlyArray<RangeProduct> }) {
  const lines = [...new Set(products.map((entry) => entry.lineName))];
  return (
    <CrmPanel>
      <div aria-label="Product" className="flex min-w-0 flex-wrap gap-x-8 gap-y-4 px-4 py-4 sm:px-5" role="tablist">
        {lines.map((line) => (
          <div className="grid min-w-0 content-start gap-2" key={line} role="presentation">
            {lines.length > 1 ? <SmallLabel>{line}</SmallLabel> : null}
            <div className="flex min-w-0 flex-wrap gap-1.5" role="presentation">
              {products
                .filter((entry) => entry.lineName === line)
                .map((entry) => {
                  const chosen = entry.family === product.family && entry.lineName === product.lineName;
                  return (
                    <button
                      aria-selected={chosen}
                      className={cn("min-h-11 border px-3 py-2 text-sm font-black transition-colors sm:px-4", chosen ? "border-orange-500 bg-orange-500 text-white" : "border-slate-200 bg-white text-slate-700 hover:border-orange-300 hover:bg-orange-50")}
                      key={entry.family}
                      onClick={() => onPick(entry)}
                      role="tab"
                      type="button"
                    >
                      {entry.family}
                    </button>
                  );
                })}
            </div>
          </div>
        ))}
      </div>
    </CrmPanel>
  );
}

export function PotentialRanges({ basePath, page }: { basePath: string; page: PotentialRangesPage }) {
  const pathname = usePathname();
  // Read from the address and never kept twice, so Back, a reload and a shared link all show the product they name.
  const product = chosenProduct(page.products, useSearchParams().get("product"));
  const [order, setOrder] = useState<PotentialRange | null>(null);
  const table = useMemo(() => (product ? rangeTable(page, product) : null), [page, product]);

  if (!product || !table) {
    return (
      <CrmPanel>
        <CrmEmpty title="No product here" />
      </CrmPanel>
    );
  }

  const linkOf = (range: PotentialRange, { rep, team }: Pick<Whose, "rep" | "team">) => rangeCustomersHref(basePath, { product: product.family, range, rep, team });
  const cells = (counts: RangeCounts, whose: Whose, size: "rep" | "team" | "all") =>
    POTENTIAL_RANGES.map(({ value }) => (
      <td className={cn(CELL, size === "team" && "bg-slate-50")} key={value}>
        <RangeCell counts={counts} href={linkOf(value, whose)} range={value} size={size} whose={whose.name} />
      </td>
    ));
  const groups = order ? [{ team: null, reps: repsByRange(table, order) }] : table.teams.map((team) => ({ team: table.teams.length > 1 ? team : null, reps: team.reps }));
  const allName = `All ${plural(table.reps, "rep", "reps")}`;
  const vacantText =
    table.vacant.filled > 0 ? `${plural(table.vacant.areas, "vacant area", "vacant areas")} with ${plural(table.vacant.filled, "filled customer", "filled customers")} ${table.vacant.areas === 1 ? "is" : "are"} not counted here.` : null;

  return (
    <div className="grid min-w-0 gap-4">
      {page.products.length > 1 ? (
        <ProductTabs
          onPick={(picked) => {
            setOrder(null);
            window.history.replaceState(null, "", rangeSummaryHref(pathname, picked.family));
          }}
          product={product}
          products={page.products}
        />
      ) : null}
      <PotentialPanel note="Customers by prescriptions a month. Press a number to see who they are." title={product.family}>
        {table.reps === 0 ? (
          <CrmEmpty message={vacantText ?? undefined} title="No rep here" />
        ) : (
          <div className="@container min-w-0">
            <CrmCardsOnPhone until="920">
              <PhoneRow counts={table.counts} name={allName} open={(range) => linkOf(range, {})} strong />
              {groups.map(({ reps, team }) => (
                <div className="divide-y divide-slate-100" key={team?.teamId ?? "all"}>
                  {team ? (
                    <div className="bg-slate-50 px-4 py-2.5 sm:px-5">
                      <p className="break-words text-sm font-black text-slate-800">{team.teamName}</p>
                      <p className="break-words text-xs font-semibold text-slate-500">{team.teamManager ?? "District manager seat vacant"}</p>
                    </div>
                  ) : null}
                  {reps.map((rep) => (
                    <PhoneRow counts={rep.counts} key={rep.seatId} name={rep.repName} note={rep.areaName} open={(range) => linkOf(range, { rep: rep.seatId })} under={<NotFilled rep={rep} />} />
                  ))}
                </div>
              ))}
            </CrmCardsOnPhone>
            <CrmTable className="[&_:is(td,th):first-child]:pl-5 [&_tbody_tr:last-child_td]:border-b-0" columns={WIDTHS} from="920">
              <thead>
                <tr>
                  <th className={HEAD} scope="col">
                    <span className="text-sm">Medical rep</span>
                  </th>
                  {POTENTIAL_RANGES.map(({ label, value }) => (
                    <th aria-sort={order === value ? "descending" : "none"} className="border-b border-slate-200 bg-slate-50 p-0 align-middle" key={value} scope="col">
                      <button
                        className={cn("flex min-h-12 w-full items-center gap-2 px-3 py-2.5 text-left text-sm font-black transition-colors hover:bg-white/10", order === value && "text-orange-400")}
                        onClick={() => setOrder(order === value ? null : value)}
                        title={order === value ? "Put the reps back under their districts" : `Most customers at ${label} first`}
                        type="button"
                      >
                        <RangeMark className="outline outline-white/50" range={value} />
                        <span className="min-w-0">{label}</span>
                        {order === value ? <ArrowDown aria-hidden className="h-3.5 w-3.5 shrink-0" /> : null}
                      </button>
                    </th>
                  ))}
                  <th className={HEAD} scope="col">
                    <span className="text-sm">Total</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td className={cn(CELL, "px-3 py-4")}>
                    <span className="block text-base font-black text-slate-950">{allName}</span>
                    <RangeBar className="mt-2 mr-4" counts={table.counts} label={`${product.family}: ${rangesSaid(table.counts)}`} />
                  </td>
                  {cells(table.counts, { name: allName }, "all")}
                  <td className={cn(CELL, "px-3 pr-5 text-right text-2xl font-black text-slate-950 tabular-nums")}>{countText(table.filled)}</td>
                </tr>
                {groups.map(({ reps, team }) => [
                  team ? (
                    <tr key={team.teamId}>
                      <td className={cn(CELL, "bg-slate-50 px-3 py-2.5")}>
                        <span className="block text-sm font-black text-slate-800">{team.teamName}</span>
                        <span className="block text-xs font-semibold text-slate-500">{team.teamManager ?? "District manager seat vacant"}</span>
                      </td>
                      {cells(team.counts, { name: team.teamName, team: team.teamId }, "team")}
                      <td className={cn(CELL, "bg-slate-50 px-3 pr-5 text-right text-sm font-black text-slate-950 tabular-nums")}>{countText(filledOf(team.counts))}</td>
                    </tr>
                  ) : null,
                  ...reps.map((rep) => (
                    <tr key={rep.seatId}>
                      <td className={cn(crmTdClassName, "align-middle")}>
                        <span className="block text-[0.9375rem] font-black leading-5 text-slate-950">{rep.repName}</span>
                        <span className="block text-xs font-semibold text-slate-500">{rep.areaName}</span>
                        <NotFilled rep={rep} />
                      </td>
                      {cells(rep.counts, { name: rep.repName, rep: rep.seatId }, "rep")}
                      <td className={cn(CELL, "px-3 pr-5 text-right text-lg tabular-nums", rep.filled === 0 ? "font-semibold text-slate-400" : "font-black text-slate-950")}>{countText(rep.filled)}</td>
                    </tr>
                  )),
                ])}
              </tbody>
            </CrmTable>
            {vacantText ? <p className="break-words border-t border-slate-200 bg-slate-50 px-4 py-2.5 text-xs font-semibold text-slate-600 sm:px-5">{vacantText}</p> : null}
          </div>
        )}
      </PotentialPanel>
    </div>
  );
}

function rangesSaid(counts: RangeCounts): string {
  return POTENTIAL_RANGES.map(({ label, value }) => `${label}: ${countText(counts[value])}`).join(", ");
}

/** The same row on a phone: the name, the total, and the five ranges side by side, each a full thumb wide. */
function PhoneRow({ counts, name, note, open, strong, under }: { counts: RangeCounts; name: string; note?: string; open: (range: PotentialRange) => string; strong?: boolean; under?: ReactNode }) {
  const filled = filledOf(counts);
  return (
    <article className={cn("min-w-0 px-4 py-4 sm:px-5", strong && "border-b border-slate-200")}>
      <div className="flex min-w-0 items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="break-words text-base font-black leading-5 text-slate-950">{name}</h3>
          {note ? <p className="mt-0.5 break-words text-xs font-semibold text-slate-500">{note}</p> : null}
          {under}
        </div>
        <p className="shrink-0 text-right">
          <span className="block text-xl font-black leading-6 text-slate-950 tabular-nums">{countText(filled)}</span>
          <span className="block text-xs font-semibold text-slate-500">filled</span>
        </p>
      </div>
      <RangeBar className="mt-3" counts={counts} label={`${name}: ${rangesSaid(counts)}`} />
      <ul className="mt-2 grid grid-cols-5 gap-1">
        {POTENTIAL_RANGES.map(({ label, value }) => {
          const count = counts[value];
          const body = (
            <>
              <span className={cn("text-lg leading-6 tabular-nums", count === 0 ? "font-semibold text-slate-400" : "font-black text-slate-950")}>{countText(count)}</span>
              <RangeMark className="mt-1 h-1.5 w-4" range={value} />
              <span className="mt-1 text-center text-xs font-semibold leading-4 text-slate-500">{label}</span>
            </>
          );
          const box = "flex h-full min-h-16 min-w-0 flex-col items-center px-0.5 py-1.5";
          return (
            <li className="min-w-0" key={value}>
              {count === 0 ? (
                <span className={box}>{body}</span>
              ) : (
                <NewTabLink className={cn(box, "border border-slate-200", PRESSED)} href={open(value)} label={`${name}: ${plural(count, "customer", "customers")} at ${rangeText(value)}`}>
                  {body}
                </NewTabLink>
              )}
            </li>
          );
        })}
      </ul>
    </article>
  );
}
