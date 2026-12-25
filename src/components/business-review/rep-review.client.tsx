"use client";

// Business Review — the MEDICAL REP's own page (owner, 2026-09-30: "med reps need a from scratch build to
// business review frontend tailored for them"; redrawn with the managers' page on 25 Dec 2026).
//
// It wears the same band, bars and lists as BusinessReviewPortal and is still NOT that component: a rep has no
// team, no districts and no line to consolidate, so nothing of that machinery reaches him.
//
// PHOENIX CRM GOLDEN RULE #1 — the rep's app is EASY, and it is BLIND (AGENTS.md §4). So this page:
//   - shows him ONLY his own scope: his areas, his products, his months, his own field activity;
//   - carries NO integrity signal of any kind — no mock-location flag, no "far from the place", no accuracy or
//     duplicate badge. Those live on the Super-Admin integrity board and nowhere a rep can see them;
//   - is one plain column to read down. Nothing to configure, nothing that reads as a checkpoint.
//
// EVERY NUMBER IS THE MONTHLY CLOSING'S OWN (the one sales+target truth, AGENTS.md §4). Achievement is
// sum(graded)/sum(target) across his areas (sumSlices) — never an average of per-area percentages, never
// sum(sales)/sum(target). The visit split (AM · PM · Pharmacies) is additive and so is summed; the customer
// counts are UNIONS, not sums (a doctor in two of his areas is one doctor), so they are only ever shown PER
// AREA, never added into a headline that would double him.

import { useId, useMemo, useState } from "react";
import { Download } from "lucide-react";

import { portalPanelClassName } from "@/components/employee-portal/portal-primitives";
import type { ConcentrationFacts } from "@/lib/business-review/concentration";
import { figureWindowLabel, hasFigures, type ReviewCoverage } from "@/lib/business-review/coverage";
import type { ReviewWindow } from "@/lib/business-review/period";
import { periodColumnLabel } from "@/lib/business-review/period-format";
import { sumSlices } from "@/lib/business-review/pack/slices";
import { KINDS_NOTE, namedCustomers, NO_NAME_NOTE } from "@/lib/business-review/portal-tallies";
import {
  emptyVisitCountSplit,
  formatVisitCountSplit,
  mergeVisitCountSplits,
  pharmacyTileFigure,
} from "@/lib/crm/visit-count-buckets";
import { cairoDate } from "@/lib/format/cairo-datetime";

import { ConcentrationPanels } from "./concentration.client";
import { ReviewBar } from "./review-bar.client";
import { HeroFigure, ReviewHero } from "./review-hero";
import {
  AchCell,
  achTone,
  barScale,
  CustomerMonths,
  EARNS_AT,
  egp,
  monthColumn,
  MonthColumns,
  num,
  numOrNA,
  shortOf,
  Split,
  splitOrNA,
  type ReviewAreaRow,
} from "./review-parts";

type Props = {
  /** His areas, already scoped to him and band-stamped server-side. */
  areas: ReviewAreaRow[];
  /** His line's incentive-included products, in catalogue order. */
  keyProducts: string[];
  /** Period keys in window order; render them with periodColumnLabel. */
  months: string[];
  /** Where his money came from — bricks, customers, channel. Null when not loaded. */
  concentration: ConcentrationFacts | null;
  coverage: ReviewCoverage;
  window: ReviewWindow;
  available: string[];
  mapGeneratedAt: string;
  visitsAvailable: boolean;
  /** His name and his line. */
  scopeLabel: string;
  /** The sections he chose himself, carried by the bar. Null when he chose none. */
  chosenMetrics?: readonly string[] | null;
  /** The export chooser (PDF / Excel / PowerPoint), rendered by the page at level "rep". */
  picker?: React.ReactNode;
};

function Block({ children, note, title }: { children: React.ReactNode; note?: string; title: string }) {
  return (
    <section className="border-t border-slate-200 px-4 py-6 first:border-t-0 lg:px-8 lg:py-7">
      <h2 className="text-lg font-black tracking-tight text-slate-900 lg:text-xl">{title}</h2>
      {note ? <p className="mt-1 max-w-[110ch] text-sm font-medium text-slate-600">{note}</p> : null}
      <div className="mt-5">{children}</div>
    </section>
  );
}

export function RepBusinessReview({
  areas,
  available,
  chosenMetrics = null,
  concentration,
  coverage,
  keyProducts,
  mapGeneratedAt,
  months,
  picker = null,
  scopeLabel,
  visitsAvailable,
  window: reviewWindow,
}: Props) {
  const [downloading, setDownloading] = useState(false);
  const downloadId = useId();
  const customersOk = hasFigures(coverage, "customers");

  // His headline and his months, summed the closing's way from the areas he was granted.
  const totals = useMemo(() => sumSlices(areas.map((a) => a.allProducts)), [areas]);
  const monthColumns = useMemo(
    () => months.map((month) => monthColumn(month, periodColumnLabel(month, months), sumSlices(areas.map((a) => a.byMonth[month])))),
    [areas, months],
  );

  // His products, each summed across his own areas — his mix, not the line's.
  const products = useMemo(
    () =>
      keyProducts
        .map((product) => ({ product, total: sumSlices(areas.map((a) => a.products?.[product])) }))
        .filter((row) => row.total.target > 0 || row.total.sales > 0)
        .sort((a, b) => b.total.sales - a.total.sales),
    [areas, keyProducts],
  );
  const productsOnTarget = products.filter((p) => (p.total.ach ?? 0) >= EARNS_AT).length;

  // The visit split and the per-month visit series are additive; both are safe to sum. Customer counts are
  // unions and stay PER AREA below.
  const visits = useMemo(() => {
    const total = areas.reduce((sum, a) => sum + a.visits, 0);
    // Merged by the golden-rule helper, so the share of Phoenix CRM visits travels with the sum.
    const split = areas.reduce((acc, a) => mergeVisitCountSplits(acc, a.visitSplit), emptyVisitCountSplit());
    const byMonth = months.map((m) => areas.reduce((sum, a) => sum + (a.visitsByMonth[m] ?? 0), 0));
    return { byMonth, split, total };
  }, [areas, months]);
  const pharmacyTile = pharmacyTileFigure(visits.split, { formatNumber: (value) => num(value) });

  const sortedAreas = useMemo(
    () => areas.slice().sort((a, b) => (b.allProducts.ach ?? -1) - (a.allProducts.ach ?? -1)),
    [areas],
  );
  const productScale = barScale(products.map((row) => row.total.ach));
  const areaScale = barScale(sortedAreas.map((row) => row.allProducts.ach));
  const windowText = figureWindowLabel(coverage);
  const unnamed =
    customersOk && months.length > 1 && areas.some((a) => months.some((m) => namedCustomers(a.customersByMonth[m], a.visitsByMonth[m]) == null));

  return (
    <div className="space-y-5">
      <div>
        <ReviewHero
          actions={
            picker ? (
              <button
                aria-controls={downloadId}
                aria-expanded={downloading}
                className="inline-flex min-h-11 items-center gap-2 border border-white/35 px-4 text-sm font-bold text-white transition hover:border-white hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-400 lg:text-base"
                onClick={() => setDownloading((is) => !is)}
                type="button"
              >
                <Download aria-hidden="true" className="h-4 w-4" />
                {downloading ? "Close download" : "Download"}
              </button>
            ) : null
          }
          months={monthColumns}
          scope={areas.length === 1 ? `${scopeLabel} · ${areas[0].area}` : `${scopeLabel} · my ${num(areas.length)} areas`}
          totals={totals}
          windowText={windowText}
        >
          <HeroFigure label={`Products ≥ ${EARNS_AT}%`} note={`of ${num(products.length)} products`} value={num(productsOnTarget)} />
          <HeroFigure label="My visits" note={visitsAvailable ? "all kinds together" : "no visit recorded"} value={numOrNA(visits.total, visitsAvailable)} />
          <HeroFigure label="AM" note="accounts" value={numOrNA(visits.split.am, visitsAvailable)} />
          <HeroFigure label="PM" note="doctors" value={numOrNA(visits.split.pm, visitsAvailable)} />
          <HeroFigure label="Pharmacies" note={visitsAvailable ? pharmacyTile.note : undefined} value={visitsAvailable ? pharmacyTile.value : "no data"} />
        </ReviewHero>
        {picker ? (
          <div className="border border-t-0 border-slate-200 bg-white" hidden={!downloading} id={downloadId}>
            {picker}
          </div>
        ) : null}
        <ReviewBar
          action="/employee-portals/business-review"
          available={available}
          from={reviewWindow.from}
          metrics={chosenMetrics}
          to={reviewWindow.to}
        />
      </div>

      {/* The rep's page stays plain (golden rule #1): the managers' note on settled incentives and the source
          gaps are noise to him. The one thing worth a line is when his figures stop short of the months he
          picked, because later sales have not landed yet. */}
      {coverage.figureWindow ? (
        <p className="border border-slate-200 bg-white px-4 py-3 text-sm font-semibold leading-relaxed text-slate-600 lg:px-8">
          These figures cover {windowText}. Later months are left out because their distributor sales have not arrived yet.
        </p>
      ) : null}

      <div className={portalPanelClassName}>
        <Block note="How each product I sell is doing against its own target, the largest first." title="My products">
          {products.length === 0 ? (
            <p className="text-sm font-semibold text-slate-600">No product carried a target or sales in these months.</p>
          ) : (
            <ul className="grid gap-x-14 gap-y-5 lg:grid-cols-2">
              {products.map((row) => (
                <li className="grid min-w-0 gap-1.5 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] sm:items-center sm:gap-4" key={row.product}>
                  <span className="min-w-0 break-words text-base font-black text-slate-900">{row.product}</span>
                  <span className="min-w-0">
                    <AchCell ach={row.total.ach} scale={productScale} tone={achTone(row.total.ach)} />
                    <span className="mt-1 block text-sm font-medium tabular-nums text-slate-600">
                      {egp(row.total.sales)}
                      {row.total.target > 0 ? ` of ${egp(row.total.target)}` : ", no target"}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Block>

        {/* With one area the band above already says all of this. */}
        {sortedAreas.length > 1 ? (
          <Block title="My areas">
            <ul className="divide-y divide-slate-200">
              {sortedAreas.map((row) => {
                const short = shortOf(row.allProducts);
                return (
                  <li className="grid min-w-0 gap-1.5 py-3.5 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)] sm:items-center sm:gap-6" key={row.area}>
                    <span className="min-w-0">
                      <span className="block break-words text-base font-black text-slate-900">{row.area}</span>
                      <span className="block text-sm font-medium text-slate-500">{row.region}</span>
                    </span>
                    <AchCell ach={row.allProducts.ach} scale={areaScale} tone={achTone(row.allProducts.ach)} />
                    <span className="text-sm font-semibold tabular-nums text-slate-700">
                      {egp(row.allProducts.sales)}
                      {row.allProducts.target > 0 ? ` of ${egp(row.allProducts.target)}` : ", no target"}
                      {short == null ? null : <span className="block font-medium text-slate-500">{egp(short)} short</span>}
                    </span>
                  </li>
                );
              })}
            </ul>
          </Block>
        ) : null}

        <Block
          note={`My own field work, never a check on me. A customer seen in two months counts once in the total. ${KINDS_NOTE}${unnamed ? ` ${NO_NAME_NOTE}` : ""}`}
          title="My field work"
        >
          {visitsAvailable ? (
            <div className="grid gap-8 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:gap-14">
              <div className="min-w-0">
                <h3 className="text-base font-black text-slate-900">Visits by month</h3>
                <div className="mt-3">
                  <MonthColumns
                    label="My visits by month"
                    months={months.map((month, index) => ({
                      fill: visits.byMonth[index] ?? 0,
                      full: null,
                      key: month,
                      label: periodColumnLabel(month, months),
                      tone: "mid",
                      top: num(visits.byMonth[index] ?? 0),
                    }))}
                    tall="h-32"
                  />
                </div>
                <p className="mt-4 text-sm font-semibold text-slate-600"><Split text={formatVisitCountSplit(visits.split)} /></p>
              </div>
              <div className="min-w-0">
                <h3 className="text-base font-black text-slate-900">Customers reached</h3>
                <ul className="mt-3 divide-y divide-slate-200">
                  {sortedAreas.map((row) => (
                    <li className="py-3 first:pt-0" key={row.area}>
                      <span className="flex items-baseline justify-between gap-4">
                        <span className="min-w-0 break-words text-base font-bold text-slate-900">{row.area}</span>
                        <span className="shrink-0 text-xl font-black tabular-nums text-slate-900">{numOrNA(row.customersTotal, customersOk)}</span>
                      </span>
                      <span className="mt-0.5 block text-sm font-medium text-slate-600"><Split text={splitOrNA(row, customersOk)} /></span>
                      {customersOk && months.length > 1 ? (
                        <CustomerMonths
                          label={(month) => periodColumnLabel(month, months)}
                          months={months}
                          of={(month) => namedCustomers(row.customersByMonth[month], row.visitsByMonth[month])}
                        />
                      ) : null}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          ) : (
            <p className="text-sm font-semibold text-slate-600">No field visits were recorded in these months.</p>
          )}
        </Block>

        {concentration ? (
          <section className="border-t border-slate-200">
            <ConcentrationPanels facts={concentration} sales={totals.sales} />
          </section>
        ) : null}
      </div>

      <p className="max-w-[110ch] px-1 text-sm font-medium leading-relaxed text-slate-600">
        Who holds which area was read on {cairoDate(mapGeneratedAt)}. The figures are the actuals for {windowText} and are not restated when a seat
        changes hands.
      </p>
    </div>
  );
}
