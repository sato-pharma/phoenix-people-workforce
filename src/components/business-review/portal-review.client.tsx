"use client";

/**
 * Business Review — the employee-portal view, at every scope breadth. Rebuilt from scratch on 25 Dec 2026
 * (owner: "the page must be destroyed rebuilt from scratch").
 *
 * THE SHAPE, top to bottom:
 *   1. the answer — how much of the target was reached, what is missing, each month, and the counts;
 *   2. one line that says which months and which territory, with one "Show";
 *   3. what is missing from the figures, only when something is;
 *   4. the review itself, one question a tab: districts and areas, products, field work, where it sold.
 *
 * Deliberately NOT the admin dashboard, for two reasons:
 *
 *  1. The admin dashboard's KPI row reads `ds.line.*` — the whole line's sales, target, marketing and visits.
 *     Rendering it for a District Manager would show them their entire line. Every figure here is summed from
 *     the rows the viewer was actually granted, so there is no line-level number on the page that could leak.
 *  2. The portal has a standing design rule that a data table must never horizontal-scroll. Every table below
 *     is desktop-only with a stacked-card fallback, via PortalResponsiveDataList.
 */

import { useId, useMemo, useRef, useState } from "react";
import { AlertTriangle, Download, Info } from "lucide-react";

import { portalPanelClassName } from "@/components/employee-portal/portal-primitives";
import { Switch } from "@/components/ui/switch";
import type { ConcentrationFacts } from "@/lib/business-review/concentration";
import { describePeriods, figureWindowLabel, hasFigures, type ReviewCoverage } from "@/lib/business-review/coverage";
import { isResignedStatus } from "@/lib/business-review/employment-status";
import type { ReviewMetricId } from "@/lib/business-review/pack/metrics";
import type { ReviewWindow } from "@/lib/business-review/period";
import { periodColumnLabel } from "@/lib/business-review/period-format";
import { sumSlices } from "@/lib/business-review/pack/slices";
import {
  districtCardsRemainder,
  districtCardsRemainderText,
  earnerTally,
  earnerTallyNote,
} from "@/lib/business-review/portal-tallies";
import type { ReviewPersonRow } from "@/lib/business-review/sources/roles";
import type { CompanyLineRow, ProductRow } from "@/lib/business-review/types";
import { cairoDate } from "@/lib/format/cairo-datetime";
import { cn } from "@/lib/utils";

import { ConcentrationPanels } from "./concentration.client";
import { HardEmptyWindow } from "./coverage.client";
import { FieldBoard } from "./field-board.client";
import { ProductBoard } from "./product-board.client";
import { ReviewBar, type ReviewTerritory } from "./review-bar.client";
import { HeroFigure, ReviewHero } from "./review-hero";
import { egp, egpOrNA, monthColumn, num, type ReviewAreaRow, type ReviewDmRow } from "./review-parts";
import { TeamBoard, type TeamView } from "./team-board.client";

const PAGE_PATH = "/employee-portals/business-review";

type Props = {
  /**
   * Where this scope's money came from. NULL when the customer-grain read was not performed — the tab is then
   * not offered at all, because a panel of zeros would say this district sold through no bricks.
   */
  concentration?: ConcentrationFacts | null;
  /** This scope's own people. Empty unless the caller scoped and passed them. */
  people?: ReviewPersonRow[];
  /**
   * The metrics this review is showing. Empty means the caller did not choose, and everything it would gate
   * renders — a page that hid itself because nobody passed a selection would look broken.
   */
  metrics?: readonly ReviewMetricId[];
  /** The sections the viewer chose himself, carried by the bar. Null when he chose none. */
  chosenMetrics?: readonly string[] | null;
  /** The download chooser, rendered by the page so this component needs no router. */
  picker?: React.ReactNode;
  /** What the territory controls may offer and what is applied. */
  territory?: ReviewTerritory | null;
  scopeLabel: string;
  months: string[];
  /** Already scoped to this viewer, before any ranking or truncation (PR #1487). */
  areas: ReviewAreaRow[];
  dms: ReviewDmRow[];
  /** The incentive's products, for a scope that carries no product table of its own. */
  keyProducts: string[];
  /** Per-line product tables. Empty for a viewer scoped to his own seats. */
  productTables: { id: string; label: string; products: ProductRow[] }[];
  /** Cross-line comparison. Company breadth only. */
  lineRows: CompanyLineRow[];
  thresholds: { repFailBelow: number; dsmFailBelow: number };
  /** Rebuilt from canonical SoS — see canonical.ts's REVIEW_SOURCE_NOTICE. Shown on every scope breadth;
   *  H1 incentives were paid against the retired sales engine and are closed. */
  restatementNotice: string;
  mapGeneratedAt: string;
  /** Fallback when a DM row carries no own flag (single-line scopes). */
  visitsAvailable: boolean;
  /**
   * Committed marketing and claimed outstation for THIS VIEWER'S SCOPE, computed server-side.
   *
   * Passed rather than re-derived. This summed the district rows on screen until 2026-09-26, and
   * `getReviewCompanyDms` drops every seat with no target — so spend belonging to anyone who reaches no
   * district seat vanished from it: 29,692 EGP of outstation and 11,900 EGP of marketing for Jul–Sep 2026.
   */
  spend: { marketing: number; outstation: number };
  /** The window every figure answers, and what the sources actually hold for it. */
  window: ReviewWindow;
  coverage: ReviewCoverage;
  /** Months the filter may offer, discovered from the data. */
  available: string[];
};

type TabId = "team" | "products" | "field" | "sources";

export function BusinessReviewPortal({
  areas,
  available,
  chosenMetrics = null,
  concentration = null,
  coverage,
  dms,
  keyProducts,
  lineRows,
  mapGeneratedAt,
  metrics = [],
  months,
  people = [],
  picker = null,
  productTables,
  restatementNotice,
  scopeLabel,
  spend,
  territory = null,
  thresholds,
  visitsAvailable,
  window: reviewWindow,
}: Props) {
  const [tab, setTab] = useState<TabId>("team");
  const [view, setView] = useState<TeamView>(dms.length > 1 ? "districts" : "areas");
  const [excludeVacant, setExcludeVacant] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const board = useRef<HTMLDivElement>(null);
  const downloadId = useId();
  // A metric renders when it was CHOSEN, or when nobody chose at all.
  const chosen = new Set(metrics);
  const shows = (id: ReviewMetricId) => chosen.size === 0 || chosen.has(id);
  // Coverage decides whether a figure may be a number at all. Read it BEFORE the figure.
  const customersOk = hasFigures(coverage, "customers");
  const marketingOk = hasFigures(coverage, "marketing");
  const outstationOk = hasFigures(coverage, "outstation");

  // Achievement is ALWAYS computed on every granted area — the switch only hides rows from the lists, it never
  // changes a percentage. It is sum(graded)/sum(target): never an average of the per-area percentages, and
  // never sum(sales)/sum(target) — sales on a product with no target would lift the numerator against a
  // denominator they never entered, which is how the admin headline once read 130.73% for a 50.67% window.
  //
  // Summing the areas is EXACT, not an approximation: each area's `graded` is taken against its own LINE's
  // targeted months (the owner's ruling of 2026-09-26; BuildContext.gradedPeriods in canonical.ts), so these
  // rows add up to the line they came from and this agrees with the admin page's headline.
  const totals = useMemo(() => {
    const sales = areas.reduce((sum, a) => sum + a.allProducts.sales, 0);
    const target = areas.reduce((sum, a) => sum + a.allProducts.target, 0);
    const graded = areas.reduce((sum, a) => sum + a.allProducts.graded, 0);
    return { ach: target > 0 ? (100 * graded) / target : null, graded, sales, target };
  }, [areas]);
  const monthColumns = useMemo(
    () => months.map((month) => monthColumn(month, periodColumnLabel(month, months), sumSlices(areas.map((a) => a.byMonth[month])))),
    [areas, months],
  );

  const graded = useMemo(() => areas.filter((a) => a.hasTarget && a.allProducts.ach != null), [areas]);
  // Earners over the STAFFED areas with a target — a vacant area is graded but never earns (earnerTally).
  const earners = useMemo(() => earnerTally(areas), [areas]);
  const vacantAreas = useMemo(() => areas.filter((a) => a.vacant), [areas]);
  // "Hide vacant and resigned" drops a leaver from the people lists the way the admin review does. Rows only:
  // every figure above is summed from the unfiltered areas, so no number moves.
  const visiblePeople = useMemo(
    () => (excludeVacant ? people.filter((p) => !isResignedStatus(p.employmentStatus)) : people),
    [people, excludeVacant],
  );
  // A vacant area is a coverage gap, never a rep who underperformed.
  const failAreas = useMemo(
    () =>
      graded
        .filter((a) => !a.vacant && (a.allProducts.ach ?? 0) < thresholds.repFailBelow)
        .sort((a, b) => (a.allProducts.ach ?? 0) - (b.allProducts.ach ?? 0)),
    [graded, thresholds.repFailBelow],
  );
  const visibleAreas = useMemo(
    () =>
      (excludeVacant ? areas.filter((a) => !a.vacant) : areas)
        .slice()
        .sort((a, b) => (b.allProducts.ach ?? -1) - (a.allProducts.ach ?? -1)),
    [areas, excludeVacant],
  );
  const visibleDms = useMemo(
    () =>
      (excludeVacant ? dms.filter((d) => !d.vacant) : dms)
        .filter((d) => d.allProducts.target > 0)
        .slice()
        .sort((a, b) => (b.allProducts.ach ?? -1) - (a.allProducts.ach ?? -1)),
    [dms, excludeVacant],
  );
  const failDms = useMemo(
    () =>
      visibleDms
        .filter((d) => !d.vacant && (d.allProducts.ach ?? 0) < thresholds.dsmFailBelow)
        .slice()
        .sort((a, b) => (a.allProducts.ach ?? 0) - (b.allProducts.ach ?? 0)),
    [visibleDms, thresholds.dsmFailBelow],
  );
  // What the district rows leave out of the header's sales, said under them (districtCardsRemainder).
  const dmCardsNote = useMemo(
    () => districtCardsRemainderText(districtCardsRemainder(dms, visibleDms, totals.sales), egp),
    [dms, visibleDms, totals.sales],
  );

  const visitsOf = (row: ReviewDmRow) => row.visitsAvailable ?? visitsAvailable;
  const windowText = figureWindowLabel(coverage);
  const scope = `${scopeLabel} · ${num(areas.length)} area${areas.length === 1 ? "" : "s"}`;

  // A month with no request or claim is named beside the figure it leaves short, never under a general warning.
  const spendNote = (source: "marketing" | "outstation", word: string) => {
    const gaps = coverage.sources.find((entry) => entry.source === source)?.periodsWithoutData ?? [];
    return gaps.length > 0 ? `${word}; nothing recorded for ${describePeriods(gaps)}` : `${word} in this scope`;
  };

  // A count in the band opens the list it counts.
  const openList = (next: TeamView) => {
    setTab("team");
    setView(next);
    board.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  const onExcludeVacant = (on: boolean) => {
    setExcludeVacant(on);
    if (on && view === "vacant") setView(dms.length > 1 ? "districts" : "areas");
  };

  const bar = (
    <ReviewBar action={PAGE_PATH} available={available} from={reviewWindow.from} metrics={chosenMetrics} territory={territory} to={reviewWindow.to} />
  );

  // A window with no sales renders NO tables — a page of zeros in a viewer's own scope reads as a personal
  // failure rather than as missing data.
  if (coverage.empty) {
    return (
      <div className="space-y-4">
        <div>
          <ReviewHero months={[]} scope={scope} totals={{ ach: null, graded: 0, sales: 0, target: 0 }} windowText={coverage.window.label} />
          {bar}
        </div>
        <HardEmptyWindow available={available} coverage={coverage} />
      </div>
    );
  }

  const tabs: { id: TabId; label: string }[] = [
    { id: "team", label: dms.length > 1 ? "Districts" : "Areas" },
    { id: "products", label: "Products" },
    { id: "field", label: "Field work" },
    ...(concentration ? [{ id: "sources" as const, label: "Sales sources" }] : []),
  ];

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
          scope={scope}
          totals={totals}
          windowText={windowText}
        >
          <HeroFigure label="Earners ≥ 90%" note={earnerTallyNote(earners, num)} onOpen={() => openList("earning")} value={num(earners.earners)} />
          <HeroFigure
            label={`Areas below ${thresholds.repFailBelow}%`}
            note="vacant areas excluded"
            onOpen={() => openList("below")}
            value={num(failAreas.length)}
          />
          <HeroFigure
            label="Vacant areas"
            note={`of ${num(areas.length)} areas · a coverage gap, not a failure`}
            onOpen={excludeVacant ? undefined : () => openList("vacant")}
            value={num(vacantAreas.length)}
          />
          <HeroFigure label="Marketing" note={marketingOk ? spendNote("marketing", "committed") : "no request in these months"} value={egpOrNA(spend.marketing, marketingOk)} />
          <HeroFigure label="Outstation" note={outstationOk ? spendNote("outstation", "claimed") : "no claim in these months"} value={egpOrNA(spend.outstation, outstationOk)} />
        </ReviewHero>
        {picker ? (
          <div className="border border-t-0 border-slate-200 bg-white" hidden={!downloading} id={downloadId}>
            {picker}
          </div>
        ) : null}
        {bar}
      </div>

      <MissingFromTheFigures coverage={coverage} />

      <div className={cn(portalPanelClassName, "scroll-mt-24")} ref={board}>
        <div className="flex flex-col gap-x-6 gap-y-3 border-b border-slate-200 px-4 pt-3 lg:flex-row lg:items-end lg:justify-between lg:px-8 lg:pt-4">
          <div aria-label="Business Review" className="flex flex-wrap gap-x-4 gap-y-1 lg:gap-x-8" role="tablist">
            {tabs.map((entry) => (
              <button
                aria-selected={tab === entry.id}
                className={cn(
                  "-mb-px min-h-11 border-b-[3px] text-sm font-black transition min-[400px]:text-base focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-600 lg:text-lg",
                  tab === entry.id ? "border-orange-500 text-slate-900" : "border-transparent text-slate-500 hover:text-slate-900",
                )}
                key={entry.id}
                onClick={() => setTab(entry.id)}
                role="tab"
                type="button"
              >
                {entry.label}
              </button>
            ))}
          </div>
          <span className="flex items-center gap-2.5 pb-3">
            <Switch checked={excludeVacant} label="Hide vacant and resigned" onChange={onExcludeVacant} />
            <span className="text-sm font-bold text-slate-700">Hide vacant and resigned</span>
          </span>
        </div>

        {tab === "team" ? (
          <>
            <TeamBoard
              areas={areas}
              customersOk={customersOk}
              excludeVacant={excludeVacant}
              failAreas={failAreas}
              failDms={failDms}
              lineRows={lineRows}
              marketingOk={marketingOk}
              months={months}
              onView={setView}
              outstationOk={outstationOk}
              thresholds={thresholds}
              vacantAreas={vacantAreas}
              view={view}
              visibleAreas={visibleAreas}
              visibleDms={visibleDms}
              visitsOf={visitsOf}
            />
            {view === "districts" && dmCardsNote ? <p className="px-4 py-4 text-sm font-medium text-slate-600 lg:px-8">{dmCardsNote}</p> : null}
          </>
        ) : null}
        {tab === "products" ? (
          <ProductBoard
            allAreas={areas}
            areas={visibleAreas}
            dms={visibleDms}
            failBelow={thresholds.repFailBelow}
            keyProducts={keyProducts}
            tables={productTables}
          />
        ) : null}
        {tab === "field" ? (
          <FieldBoard
            areas={visibleAreas}
            customersOk={customersOk}
            dms={visibleDms}
            lineRows={lineRows}
            months={months}
            people={visiblePeople}
            shows={shows}
            visitsOf={visitsOf}
          />
        ) : null}
        {tab === "sources" && concentration ? <ConcentrationPanels facts={concentration} sales={totals.sales} /> : null}
      </div>

      <footer className="space-y-2 px-1 text-sm font-medium leading-relaxed text-slate-600">
        <p className="max-w-[110ch]">{restatementNotice}</p>
        <p className="max-w-[110ch]">
          Who holds which area was read on {cairoDate(mapGeneratedAt)}. The figures are the actuals for {windowText} and are not restated when a
          seat changes hands, so an area shown as vacant may have an occupant today.
        </p>
      </footer>
    </div>
  );
}

/**
 * What the figures do not hold, named by source and month, and only when something is missing. Marketing and
 * outstation say their own gap beside their own figure in the band.
 *
 * A window that stops short of the one asked for governs every number on the page, so it is said first and in
 * amber. A single source with a gap touches one figure, so it is a plain line.
 */
function MissingFromTheFigures({ coverage }: { coverage: ReviewCoverage }) {
  const flagged = coverage.sources.filter(
    (entry) => entry.status !== "complete" && !(entry.source === "marketing" || entry.source === "outstation"),
  );
  if (flagged.length === 0 && !coverage.adjustment && !coverage.figureWindow) return null;
  const governs = Boolean(coverage.adjustment || coverage.figureWindow);
  const Icon = governs ? AlertTriangle : Info;
  return (
    <div className={cn("flex items-start gap-3 border px-4 py-3 lg:px-8", governs ? "border-amber-300 bg-amber-50" : "border-slate-200 bg-white")}>
      <Icon aria-hidden="true" className={cn("mt-0.5 h-5 w-5 shrink-0", governs ? "text-amber-700" : "text-slate-500")} />
      <div className={cn("min-w-0 space-y-1 text-sm font-medium leading-relaxed", governs ? "text-amber-950" : "text-slate-700")}>
        {coverage.figureWindow ? (
          <p className="font-bold">
            Every figure covers {coverage.figureWindow.label}, not the whole of {coverage.window.label}: sales, spend and field work all stop at the
            same month.
          </p>
        ) : null}
        {coverage.adjustment ? (
          <p className="font-bold">
            The months you asked for were adjusted: {coverage.adjustment}. Showing {coverage.window.label}.
          </p>
        ) : null}
        {flagged.map((source) => (
          <p key={source.source}>
            <b className="font-bold">{source.label}:</b> {source.note}
          </p>
        ))}
      </div>
    </div>
  );
}
