"use client";

// Business Review on the portal — districts and areas, in ONE table.
//
// It replaces five: the line comparison, the district league, the areas list, the two "under the threshold"
// lists and the vacant list all printed the same rows with the same columns, on three tabs. Here a district
// opens to its own areas, an area opens to its months and products, and the lists that were tabs are views of
// the same table.
//
// 🔒 ACHIEVEMENT, BAND AND PAYOUT STAY THREE SEPARATE COLUMNS — owner decision, 2026-09-26 ("no leave
// separated"). Never merge them, and do not re-propose it.
//
// 🔴 NOTHING IS HIDDEN WITHOUT A COUNT. The table opens on the districts, because 49 or 144 area rows at once
// is the page nobody could read (owner, 2026-09-26: "collapse the areas table by default"); every district
// says how many areas it holds, and "All areas" lists every one of them, whole.
//
// 🔴 AN AREA SITS UNDER THE DISTRICT IT IS IN NOW, AND THE DISTRICT'S FIGURE IS WHAT WAS SOLD WHILE THE AREA
// WAS IN IT. Pedia's Upper Egypt split and Sharkia's move happened inside a Jul – Nov window, so the two can
// differ by a million pounds. The opened district says so in words instead of letting a reader find it.

import { Fragment, useMemo, useState, type ReactNode } from "react";
import { ChevronRight } from "lucide-react";

import { PortalDesktopTable, PortalResponsiveDataList } from "@/components/employee-portal/portal-primitives";
import { rowDetailToggleProps, TableRowDetail } from "@/components/ui/table-row-detail";
import { periodColumnLabel } from "@/lib/business-review/period-format";
import type { CompanyLineRow } from "@/lib/business-review/types";
import { cn } from "@/lib/utils";

import {
  AchCell,
  AchList,
  achTone,
  Band,
  barScale,
  EARNS_AT,
  egp,
  Facts,
  monthColumn,
  MonthColumns,
  num,
  numOrNA,
  pct,
  shortOf,
  Split,
  splitOrNA,
  Tag,
  TD,
  TDR,
  TH,
  ViewChoice,
  type ReviewAreaRow,
  type ReviewDmRow,
} from "./review-parts";

export type TeamView = "districts" | "areas" | "earning" | "below" | "vacant";

type Row =
  | { kind: "heading"; key: string; label: string }
  | { kind: "line"; key: string; line: CompanyLineRow }
  | { kind: "district"; key: string; dm: ReviewDmRow }
  | { kind: "area"; key: string; area: ReviewAreaRow; nested: boolean };

type Props = {
  /** Every area in scope — what the figures above are summed from. */
  areas: readonly ReviewAreaRow[];
  visibleAreas: readonly ReviewAreaRow[];
  visibleDms: readonly ReviewDmRow[];
  failAreas: readonly ReviewAreaRow[];
  failDms: readonly ReviewDmRow[];
  vacantAreas: readonly ReviewAreaRow[];
  excludeVacant: boolean;
  lineRows: readonly CompanyLineRow[];
  months: readonly string[];
  onView: (view: TeamView) => void;
  thresholds: { repFailBelow: number; dsmFailBelow: number };
  view: TeamView;
  visitsOf: (row: ReviewDmRow) => boolean;
  marketingOk: boolean;
  outstationOk: boolean;
  customersOk: boolean;
};

const areaKey = (row: ReviewAreaRow) => `a:${row.line ?? ""}:${row.areaCode ?? row.area}`;
const dmKey = (row: ReviewDmRow) => `d:${row.line ?? ""}:${row.dmSeatId ?? row.dm}`;
/** Letters, digits and dashes only: a key names the panel its row opens. */
const panelId = (key: string) => `review-${key.replace(/[^A-Za-z0-9]+/g, "-")}`;
const holds = (dm: ReviewDmRow, area: ReviewAreaRow) =>
  (area.line ?? "") === (dm.line ?? "") && (area.dmSeatId ?? "") === (dm.dmSeatId ?? "");
/** Money under a heading that names the currency: "EGP" in every cell broke eight-digit figures on a tablet. */
const amount = (value: number) => num(Math.round(value));
const plural = (n: number, one: string) => `${num(n)} ${one}${n === 1 ? "" : "s"}`;

export function TeamBoard({
  areas,
  customersOk,
  excludeVacant,
  failAreas,
  failDms,
  lineRows,
  marketingOk,
  months,
  onView,
  outstationOk,
  thresholds,
  vacantAreas,
  view,
  visibleAreas,
  visibleDms,
  visitsOf,
}: Props) {
  const [opened, setOpened] = useState<ReadonlySet<string>>(() => new Set());
  const toggle = (key: string) =>
    setOpened((current) => {
      const next = new Set(current);
      if (!next.delete(key)) next.add(key);
      return next;
    });

  const severalLines = lineRows.length > 1;
  const earning = useMemo(
    () => visibleAreas.filter((a) => a.hasTarget && !a.vacant && (a.allProducts.ach ?? 0) >= EARNS_AT),
    [visibleAreas],
  );

  const rows = useMemo<Row[]>(() => {
    const district = (dm: ReviewDmRow): Row[] => {
      const key = dmKey(dm);
      const own = opened.has(key) ? visibleAreas.filter((area) => holds(dm, area)) : [];
      return [{ dm, key, kind: "district" }, ...own.map((area): Row => ({ area, key: areaKey(area), kind: "area", nested: true }))];
    };
    const flat = (list: readonly ReviewAreaRow[]) => list.map((area): Row => ({ area, key: areaKey(area), kind: "area", nested: false }));
    if (view === "areas") return flat(visibleAreas);
    if (view === "earning") return flat(earning);
    if (view === "vacant") return flat(vacantAreas);
    if (view === "below") {
      return [
        ...(failDms.length > 0
          ? [{ key: "h:districts", kind: "heading" as const, label: `Districts under ${thresholds.dsmFailBelow}%, lowest first` }, ...failDms.flatMap(district)]
          : []),
        ...(failAreas.length > 0
          ? [{ key: "h:areas", kind: "heading" as const, label: `Areas under ${thresholds.repFailBelow}%, lowest first` }, ...flat(failAreas)]
          : []),
      ];
    }
    if (!severalLines) return visibleDms.flatMap(district);
    return lineRows.flatMap((line) => [
      { key: `l:${line.id}`, kind: "line" as const, line },
      ...visibleDms.filter((dm) => dm.line === line.label).flatMap(district),
    ]);
  }, [earning, failAreas, failDms, lineRows, opened, severalLines, thresholds, vacantAreas, view, visibleAreas, visibleDms]);

  // One length for the whole table, so a bar in one row can be read against a bar in any other.
  const scale = useMemo(
    () => barScale([...visibleDms.map((d) => d.allProducts.ach), ...visibleAreas.map((a) => a.allProducts.ach), ...lineRows.map((l) => l.allProducts.ach)]),
    [lineRows, visibleAreas, visibleDms],
  );

  const choices: { id: TeamView; label: string; count: number }[] = [
    ...(visibleDms.length > 1 ? [{ count: visibleDms.length, id: "districts" as const, label: "Districts" }] : []),
    { count: visibleAreas.length, id: "areas", label: visibleDms.length > 1 ? "All areas" : "My areas" },
    ...(excludeVacant ? [] : [{ count: vacantAreas.length, id: "vacant" as const, label: "Vacant" }]),
    { count: earning.length, id: "earning", label: `Earning ${EARNS_AT}%+` },
    { count: failDms.length + failAreas.length, id: "below", label: "Below threshold" },
  ];

  const nothing: Record<TeamView, string> = {
    areas: "No area is in this scope.",
    below: `No district is under ${thresholds.dsmFailBelow}% and no staffed area is under ${thresholds.repFailBelow}%.`,
    districts: "No district in this scope carries a target.",
    earning: `No staffed area has reached ${EARNS_AT}% yet.`,
    vacant: "Every area in your scope is occupied.",
  };

  const districtPanel = (dm: ReviewDmRow) => {
    const now = areas.filter((area) => holds(dm, area));
    const sold = now.reduce((sum, area) => sum + area.allProducts.sales, 0);
    const moved = Math.abs(sold - dm.allProducts.sales) >= 1;
    const products = Object.entries(dm.productAch).filter(([, ach]) => ach != null);
    return (
      <div className="space-y-5">
        <Facts
          items={[
            { label: "Visits a month", value: numOrNA(dm.visitsAvgPerMonth, visitsOf(dm)) },
            { label: "Customers reached", value: numOrNA(dm.customersTotal, visitsOf(dm)) },
            { label: "AM · PM · Pharmacies", value: <Split text={splitOrNA(dm, visitsOf(dm))} /> },
            { label: "Double Visits", value: numOrNA(dm.doubleVisits, visitsOf(dm)) },
            { label: "Marketing", value: marketingOk ? egp(dm.marketingCost) : "no data" },
            { label: "Outstation", value: outstationOk ? egp(dm.outstationCost) : "no data" },
          ]}
        />
        <div className={cn("grid gap-6", products.length > 0 && "lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:gap-10")}>
          <MonthColumns
            tall="h-28"
            label={`${dm.dm}, month by month`}
            months={months.map((month) => {
              const ach = dm.achByMonth[month] ?? null;
              return {
                fill: ach ?? 0,
                full: ach == null ? null : 100,
                key: month,
                label: periodColumnLabel(month, months),
                tone: achTone(ach, { failBelow: thresholds.dsmFailBelow, vacant: dm.vacant }),
                top: ach == null ? "no target" : pct(ach),
              };
            })}
          />
          {products.length > 0 ? (
            <AchList
              items={products
                .sort(([, a], [, b]) => (b ?? 0) - (a ?? 0))
                .map(([product, ach]) => ({ ach, key: product, label: product, tone: achTone(ach, { failBelow: thresholds.repFailBelow }) }))}
              wide
            />
          ) : null}
        </div>
        {moved ? (
          <p className="max-w-[110ch] text-sm font-semibold text-slate-600">
            {now.length === 0
              ? `The areas this district held in these months sit in other districts now. ${egp(dm.allProducts.sales)} is what they sold while they were here.`
              : `The areas below sit in this district now. They add up to ${egp(sold)}, not ${egp(dm.allProducts.sales)}, because an area changed district inside these months.`}
          </p>
        ) : null}
      </div>
    );
  };

  const areaPanel = (area: ReviewAreaRow) => {
    const products = Object.entries(area.products ?? {}).filter(([, slice]) => slice.target > 0 || slice.sales !== 0);
    const options = { failBelow: thresholds.repFailBelow, vacant: area.vacant };
    return (
      <div className="space-y-5">
        <div className={cn("grid gap-6", products.length > 0 && "lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:gap-10")}>
          <MonthColumns
            tall="h-28"
            label={`${area.area}, month by month`}
            months={months.map((month) =>
              monthColumn(month, periodColumnLabel(month, months), area.byMonth[month] ?? { ach: null, graded: 0, sales: 0, target: 0 }, options),
            )}
          />
          {products.length > 0 ? (
            <AchList
              items={products
                .sort(([, a], [, b]) => b.sales - a.sales)
                .map(([product, slice]) => ({
                  ach: slice.ach,
                  key: product,
                  label: product,
                  note: slice.target > 0 ? `${egp(slice.sales)} of ${egp(slice.target)}` : `${egp(slice.sales)}, no target`,
                  tone: achTone(slice.ach, { failBelow: thresholds.repFailBelow }),
                }))}
              wide
            />
          ) : null}
        </div>
        <Facts
          items={[
            { label: "Region", value: area.region },
            { label: "Visits", value: numOrNA(area.visits, customersOk) },
            { label: "Customers reached", value: numOrNA(area.customersTotal, customersOk) },
            { label: "AM · PM · Pharmacies", value: <Split text={splitOrNA(area, customersOk)} /> },
          ]}
        />
      </div>
    );
  };

  const describe = (row: Exclude<Row, { kind: "heading" }>) => {
    if (row.kind === "line") {
      const { line } = row;
      return {
        band: null,
        failBelow: thresholds.dsmFailBelow,
        name: line.label,
        note: `${plural(line.areas, "area")}, ${num(line.areasVacant)} vacant, ${num(line.earners)} earning${marketingOk ? ` · marketing ${egp(line.marketingCost)}` : ""}`,
        payout: null,
        slice: line.allProducts,
        tags: null,
        vacant: false,
      };
    }
    if (row.kind === "district") {
      const { dm } = row;
      const count = visibleAreas.filter((area) => holds(dm, area)).length;
      return {
        band: dm.band,
        failBelow: thresholds.dsmFailBelow,
        name: dm.dm,
        note: [count > 0 ? plural(count, "area") : "no area now", dm.region].join(" · "),
        payout: dm.payoutPct,
        slice: dm.allProducts,
        tags: dm.vacant ? <Tag>Vacant</Tag> : null,
        vacant: dm.vacant,
      };
    }
    const { area, nested } = row;
    return {
      band: area.vacant ? null : area.band,
      failBelow: thresholds.repFailBelow,
      name: area.area,
      // Under his own district, or with one district on the page, the manager's name would only repeat itself.
      note: nested ? null : [severalLines ? area.line : null, visibleDms.length > 1 ? area.dm : area.region].filter(Boolean).join(" · "),
      payout: area.vacant ? null : area.payoutPct,
      slice: area.allProducts,
      tags: (
        <>
          {area.vacant ? <Tag>Vacant</Tag> : null}
          {area.hasReturns ? <Tag tone="rose">Returns</Tag> : null}
          {!area.hasTarget && area.ungradeable ? <Tag>No target</Tag> : null}
        </>
      ),
      vacant: area.vacant,
    };
  };

  const nameOf = (row: Exclude<Row, { kind: "heading" }>, say: ReturnType<typeof describe>, stretch: boolean) => {
    const words = (
      <span className="min-w-0">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className={cn("min-w-0 break-words", row.kind === "area" ? "font-bold" : "font-black", row.kind === "line" && "text-lg")}>{say.name}</span>
          {say.tags}
        </span>
        {say.note ? <span className="mt-0.5 block text-sm font-medium text-slate-500">{say.note}</span> : null}
      </span>
    );
    if (row.kind === "line") return words;
    const open = opened.has(row.key);
    return (
      <button
        {...rowDetailToggleProps(panelId(row.key), open)}
        className={cn(
          "flex w-full min-w-0 items-start gap-2 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-600",
          stretch && "after:absolute after:inset-0",
        )}
        onClick={() => toggle(row.key)}
        type="button"
      >
        <ChevronRight aria-hidden="true" className={cn("mt-0.5 h-5 w-5 shrink-0 text-slate-500 transition-transform", open && "rotate-90")} />
        {words}
      </button>
    );
  };

  const payoutText = (payout: number | null) => (payout == null || payout <= 0 ? "—" : `${payout.toFixed(0)}%`);
  const shortText = (slice: ReviewAreaRow["allProducts"], money: (value: number) => string) => {
    const short = shortOf(slice);
    if (short != null) return money(short);
    return slice.target > 0 ? "reached" : "—";
  };

  const panelOf = (row: Row): ReactNode => {
    if (row.kind === "district") return districtPanel(row.dm);
    return row.kind === "area" ? areaPanel(row.area) : null;
  };

  return (
    <div>
      <div className="border-b border-slate-200 px-4 py-4 lg:px-8">
        <ViewChoice choices={choices} label="Which rows to list" onChange={onView} value={view} />
      </div>
      <PortalResponsiveDataList
        breakpoint="lg"
        empty={<p className="px-4 py-10 text-center text-base font-semibold text-slate-600 lg:px-8">{nothing[view]}</p>}
        getKey={(row) => row.key}
        items={rows}
        renderCard={(row) => {
          if (row.kind === "heading") return <h3 className="bg-slate-50 px-4 py-2.5 text-sm font-black text-slate-900">{row.label}</h3>;
          const say = describe(row);
          const open = opened.has(row.key);
          return (
            <div className={cn("px-4 py-3.5", row.kind === "line" && "bg-slate-100", row.kind === "area" && row.nested && "bg-slate-50 pl-8")}>
              {nameOf(row, say, false)}
              <div className={cn("mt-2.5", row.kind !== "line" && "pl-7")}>
                <AchCell ach={say.slice.ach} scale={scale} tone={achTone(say.slice.ach, say)} />
                <p className="mt-1.5 break-words text-sm font-semibold tabular-nums text-slate-700">
                  {egp(say.slice.sales)}
                  <span className="text-slate-500">{say.slice.target > 0 ? ` of ${egp(say.slice.target)}` : ", no target"}</span>
                </p>
                {row.kind === "line" ? null : (
                  <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm font-semibold text-slate-500">
                    {say.band ? <Band band={say.band} /> : null}
                    <span>Payout {payoutText(say.payout)}</span>
                    {shortOf(say.slice) == null ? null : <span>{shortText(say.slice, egp)} short</span>}
                  </p>
                )}
              </div>
              {open ? (
                <div className="mt-4 border-t border-slate-200 pt-4" id={panelId(row.key)}>
                  {panelOf(row)}
                </div>
              ) : null}
            </div>
          );
        }}
        renderTable={() => (
          <PortalDesktopTable
            breakpoint="lg"
            cols={
              <colgroup>
                <col className="w-[26%]" />
                <col className="w-[23%]" />
                <col className="w-[9%]" />
                <col className="w-[9%]" />
                <col className="w-[11%]" />
                <col className="w-[11%]" />
                <col className="w-[11%]" />
              </colgroup>
            }
          >
            <thead>
              <tr>
                <th className={TH}>{view === "districts" || view === "below" ? "District and area" : "Area"}</th>
                <th className={TH}>Achievement</th>
                <th className={TH}>Band</th>
                <th className={TH}>Payout</th>
                <th className={TH}>Sales, EGP</th>
                <th className={TH}>Target, EGP</th>
                <th className={TH}>Short of target, EGP</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                if (row.kind === "heading") {
                  return (
                    <tr key={row.key}>
                      <th className="bg-slate-50 px-3 py-2.5 text-left text-base font-black text-slate-900" colSpan={7} scope="colgroup">
                        {row.label}
                      </th>
                    </tr>
                  );
                }
                const say = describe(row);
                const open = opened.has(row.key);
                return (
                  <Fragment key={row.key}>
                    <tr className={cn("relative", row.kind === "line" && "bg-slate-100", row.kind === "area" && row.nested && "bg-slate-50")}>
                      <td className={cn(TD, row.kind === "area" && row.nested && "pl-9")}>{nameOf(row, say, true)}</td>
                      <td className={TD}>
                        <AchCell ach={say.slice.ach} scale={scale} tone={achTone(say.slice.ach, say)} />
                      </td>
                      <td className={cn(TD, "text-center")}>{say.band ? <Band band={say.band} /> : <span className="text-slate-500">—</span>}</td>
                      <td className={cn(TDR, "font-black")}>{payoutText(say.payout)}</td>
                      <td className={TDR}>{amount(say.slice.sales)}</td>
                      <td className={cn(TDR, "text-slate-600")}>{say.slice.target > 0 ? amount(say.slice.target) : "—"}</td>
                      <td className={cn(TDR, "text-slate-600")}>{shortText(say.slice, amount)}</td>
                    </tr>
                    {open ? (
                      <TableRowDetail className="px-10 pb-6 pt-3" colSpan={7} id={panelId(row.key)}>
                        {panelOf(row)}
                      </TableRowDetail>
                    ) : null}
                  </Fragment>
                );
              })}
            </tbody>
          </PortalDesktopTable>
        )}
      />
    </div>
  );
}
