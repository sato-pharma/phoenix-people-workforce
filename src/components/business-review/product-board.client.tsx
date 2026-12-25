"use client";

// Business Review on the portal — products. Pick one on the left, and the right says where it sells.
//
// CNS carries fifteen products. The old page printed them as fifteen columns beside the areas, about ten
// pixels each, so every name fell one letter per line; and again as fifteen boxes on each of eight district
// cards. One product at a time, ranked, is the question a line manager actually asks.
//
// Every figure is the engine's own: a district's percentage is `productAch`, a family's is `familyAch`, an
// area's is its product slice. Where a viewer holds districts and was handed no product table, the total is
// added up from his own areas (sumSlices), never taken from the whole line.

import { useMemo, useState } from "react";
import { ChevronRight } from "lucide-react";

import { sumSlices } from "@/lib/business-review/portal-tallies";
import type { ProductRow, Slice } from "@/lib/business-review/types";
import { cn } from "@/lib/utils";

import {
  AchBar,
  AchCell,
  AchFigure,
  achTone,
  barScale,
  egp,
  num,
  shortOf,
  ViewChoice,
  type ReviewAreaRow,
  type ReviewDmRow,
} from "./review-parts";

type Item = {
  key: string;
  label: string;
  note: string | null;
  total: Slice;
  /** False for a product the incentive leaves out: the engine carries no district or area split for it. */
  split: boolean;
  ofDm: (dm: ReviewDmRow) => number | null;
  ofArea: (area: ReviewAreaRow) => Slice | undefined;
};

/** Up to this many products fit side by side. */
const FEW = 4;

type Catalogue = { id: string; label: string; products: readonly ProductRow[] };

const byAch = <T,>(ach: (row: T) => number | null | undefined) => (a: T, b: T) => (ach(b) ?? -1) - (ach(a) ?? -1);

/** One product: its districts, then its areas, best first. */
function WhereItSells({ areas, dms, failBelow, item, wide = false }: {
  areas: readonly ReviewAreaRow[];
  dms: readonly ReviewDmRow[];
  failBelow: number;
  item: Item;
  /** The whole width of the page: districts and areas stand side by side. */
  wide?: boolean;
}) {
  const districts = dms.map((dm) => ({ ach: item.ofDm(dm), dm })).filter((row) => row.ach != null).sort(byAch((row) => row.ach));
  const places = areas
    .map((area) => ({ area, slice: item.ofArea(area) }))
    .filter((row): row is { area: ReviewAreaRow; slice: Slice } => row.slice != null && (row.slice.target > 0 || row.slice.sales !== 0))
    .sort(byAch((row) => row.slice.ach));
  const scale = barScale([...districts.map((row) => row.ach), ...places.map((row) => row.slice.ach)]);
  if (!item.split) {
    return (
      <p className="max-w-prose text-base font-semibold text-slate-600">
        {item.label} is not in the incentive, so the review keeps its total and does not split it by district or area.
      </p>
    );
  }
  return (
    <div className={wide && districts.length > 1 ? "grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-14" : "space-y-7"}>
      {districts.length > 1 ? (
        <section>
          <h4 className="text-base font-black text-slate-900">By district</h4>
          <ul className="mt-3 space-y-3">
            {districts.map(({ ach, dm }) => (
              <li className="grid min-w-0 gap-1 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] sm:items-center sm:gap-4" key={`${dm.line ?? ""}:${dm.dmSeatId ?? dm.dm}`}>
                <span className="min-w-0 break-words text-sm font-semibold text-slate-800 lg:text-base">{dm.dm}</span>
                <AchCell ach={ach} scale={scale} tone={achTone(ach, { failBelow, vacant: dm.vacant })} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {places.length > 0 ? (
        <section>
          <h4 className="text-base font-black text-slate-900">
            By area <span className="font-semibold tabular-nums text-slate-500">{num(places.length)}</span>
          </h4>
          <ul className={cn("mt-3 grid gap-x-8 gap-y-3 sm:grid-cols-2", wide && districts.length <= 1 && "xl:grid-cols-3")}>
            {places.map(({ area, slice }) => (
              <li className="min-w-0" key={`${area.line ?? ""}:${area.areaCode ?? area.area}`}>
                <span className="flex items-baseline justify-between gap-3">
                  <span className="min-w-0 break-words text-sm font-semibold text-slate-800">
                    {area.area}
                    {area.vacant ? <span className="font-medium text-slate-500">, vacant</span> : null}
                  </span>
                  <AchFigure ach={slice.ach} className="text-sm" tone={achTone(slice.ach, { failBelow, vacant: area.vacant })} />
                </span>
                <span className="mt-1.5 block">
                  <AchBar ach={slice.ach} scale={scale} tone={achTone(slice.ach, { failBelow, vacant: area.vacant })} />
                </span>
                <span className="mt-1 block text-xs font-medium tabular-nums text-slate-500 lg:text-sm">
                  {egp(slice.sales)}
                  {slice.target > 0 ? ` of ${egp(slice.target)}` : ", no target"}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

export function ProductBoard({
  allAreas,
  areas,
  dms,
  failBelow,
  keyProducts,
  tables,
}: {
  /** Every area in scope: what a total is added up from, whatever the lists are hiding. */
  allAreas: readonly ReviewAreaRow[];
  /** The areas the lists show. */
  areas: readonly ReviewAreaRow[];
  dms: readonly ReviewDmRow[];
  failBelow: number;
  /** The incentive's products, for a viewer whose scope carries no product table of its own. */
  keyProducts: readonly string[];
  tables: readonly Catalogue[];
}) {
  const [tableId, setTableId] = useState(tables[0]?.id ?? "");
  const [grain, setGrain] = useState<"product" | "family">("product");
  const [picked, setPicked] = useState<string | null>(null);

  const table = tables.find((entry) => entry.id === tableId) ?? tables[0];
  const ofLine = <T extends { line?: string }>(rows: readonly T[]) => (tables.length > 1 && table ? rows.filter((row) => row.line === table.label) : rows);
  const lineAreas = ofLine(areas);
  const lineDms = ofLine(dms);

  const products = useMemo<Item[]>(() => {
    const item = (product: string, note: string | null, total: Slice, split: boolean): Item => ({
      key: product,
      label: product,
      note,
      ofArea: (area) => area.products?.[product],
      ofDm: (dm) => dm.productAch?.[product] ?? null,
      split,
      total,
    });
    if (table) {
      return table.products
        .map((row) => item(row.product, row.include ? (row.family === row.product ? null : row.family) : "not in the incentive", row.total, row.include))
        .sort((a, b) => Number(b.split) - Number(a.split) || b.total.sales - a.total.sales);
    }
    // A narrowed view across two lines has no one catalogue, so the products are the ones its areas carry.
    const names = keyProducts.length > 0 ? keyProducts : [...new Set(allAreas.flatMap((area) => Object.keys(area.products ?? {})))];
    return names
      .map((product) => item(product, null, sumSlices(allAreas.map((area) => area.products?.[product])), true))
      .filter((row) => row.total.target > 0 || row.total.sales !== 0)
      .sort((a, b) => b.total.sales - a.total.sales);
  }, [allAreas, keyProducts, table]);

  // A family is worth showing only when it groups something; otherwise it would relabel the product list.
  // It adds up the incentive's products alone, so an excluded product can never lift a family.
  const families = useMemo<Item[]>(() => {
    const groups = new Map<string, ProductRow[]>();
    for (const row of table?.products ?? []) if (row.include) groups.set(row.family, [...(groups.get(row.family) ?? []), row]);
    const included = [...groups.values()].reduce((sum, rows) => sum + rows.length, 0);
    if (groups.size < 2 || groups.size >= included) return [];
    return [...groups]
      .map(([family, rows]): Item => ({
        key: `family:${family}`,
        label: family,
        note: rows.length === 1 ? "1 product" : `${rows.length} products`,
        ofArea: (area) => sumSlices(rows.map((row) => area.products?.[row.product])),
        ofDm: (dm) => dm.familyAch?.[family] ?? null,
        split: true,
        total: sumSlices(rows.map((row) => row.total)),
      }))
      .sort((a, b) => b.total.sales - a.total.sales);
  }, [table]);

  const items = grain === "family" && families.length > 0 ? families : products;
  const current = items.find((item) => item.key === picked) ?? items[0];
  const scale = barScale(items.map((item) => item.total.ach));
  // A few products stand across the page with their detail under them; many stand down its left side.
  const few = items.length <= FEW;

  if (!current) {
    return <p className="px-4 py-10 text-center text-base font-semibold text-slate-600">No product carried a target or sales in these months.</p>;
  }

  return (
    <div>
      {tables.length > 1 || families.length > 0 ? (
        <div className="flex flex-wrap gap-x-8 gap-y-3 border-b border-slate-200 px-4 py-4 lg:px-8">
          {tables.length > 1 ? (
            <ViewChoice
              choices={tables.map((entry) => ({ id: entry.id, label: entry.label }))}
              label="Which line"
              onChange={(id) => {
                setTableId(id);
                setPicked(null);
              }}
              value={table?.id ?? ""}
            />
          ) : null}
          {families.length > 0 ? (
            <ViewChoice
              choices={[
                { count: products.length, id: "product", label: "Products" },
                { count: families.length, id: "family", label: "Families" },
              ]}
              label="Products or families"
              onChange={(id) => {
                setGrain(id);
                setPicked(null);
              }}
              value={grain}
            />
          ) : null}
        </div>
      ) : null}
      <div className={few ? undefined : "lg:grid lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]"}>
        <ul
          className={cn("divide-y divide-slate-200", few ? "lg:grid lg:divide-x lg:divide-y-0 lg:border-b lg:border-slate-200" : "lg:border-r lg:border-slate-200")}
          style={few ? { gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` } : undefined}
        >
          {items.map((item) => {
            const on = item.key === current.key;
            const short = shortOf(item.total);
            return (
              <li className={cn(on && "bg-orange-50")} key={item.key}>
                <button
                  aria-pressed={on}
                  className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)_1.25rem] items-center gap-3 px-4 py-3.5 text-left transition hover:bg-slate-50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-orange-600 aria-pressed:hover:bg-orange-50 lg:px-8"
                  onClick={() => setPicked(item.key)}
                  type="button"
                >
                  <span className={cn("grid min-w-0 gap-1.5", !few && "sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] sm:items-center sm:gap-4")}>
                    <span className="min-w-0">
                      <span className="block break-words text-base font-black text-slate-900">{item.label}</span>
                      {item.note ? <span className="block text-sm font-medium text-slate-500">{item.note}</span> : null}
                    </span>
                    <span className="min-w-0">
                      <AchCell ach={item.total.ach} scale={scale} tone={achTone(item.total.ach, { failBelow })} />
                      <span className="mt-1 block break-words text-sm font-medium tabular-nums text-slate-600">
                        {egp(item.total.sales)}
                        {item.total.target > 0 ? ` of ${egp(item.total.target)}` : ", no target"}
                        {short == null && item.total.target > 0 ? ", reached" : ""}
                      </span>
                    </span>
                  </span>
                  <ChevronRight aria-hidden="true" className={cn("h-5 w-5 transition-transform", on ? "rotate-90 text-orange-700" : "text-slate-500", on && !few && "lg:rotate-0")} />
                </button>
                {on ? (
                  <div className="bg-white px-4 py-5 lg:hidden">
                    <WhereItSells areas={lineAreas} dms={lineDms} failBelow={failBelow} item={item} />
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
        <div className="hidden px-8 py-6 lg:block">
          <h3 className="mb-5 text-xl font-black tracking-tight text-slate-900">{current.label}</h3>
          <WhereItSells areas={lineAreas} dms={lineDms} failBelow={failBelow} item={current} wide={few} />
        </div>
      </div>
    </div>
  );
}
