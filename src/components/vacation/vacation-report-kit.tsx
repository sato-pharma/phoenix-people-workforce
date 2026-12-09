// Vacation Report — the chrome the page is built from.
//
// The owner, 9 Dec 2026, on the production Vacation Report: "from scratch premium polish, the page is
// awful". Before it the page drew every box by hand (a hairline, white, one faint shadow), tinted its
// counters five different colours and ran a gradient through every bar. This file is the one spelling
// of each surface the report uses, and every one is built from the house tokens:
//   • a panel's dark band is `adminPanelHeaderClassName`, its lift `adminPanelDepthClassName`;
//   • the counters are `AdminStatCard` in its compact size, white, the colour kept to the icon;
//   • a tray (tabs, filters, the add form) is recessed, a card inside a panel takes the soft lift;
//   • bars are FLAT colour: no gradient, no glow;
//   • corners are square everywhere (the square-edge golden rule), so nothing here names a radius;
//   • text wraps, never truncates, and no grid here can push the page sideways.
//
// Only the look lives here. Every figure, label and rule stays in `vacation-report.tsx` and in
// `src/lib/vacation`: this file is handed words and numbers and decides nothing.

import type { ReactNode } from "react";

import {
  adminChipDepthClassName,
  adminControlDepthClassName,
  adminPanelDepthClassName,
  adminPanelHeaderClassName,
  adminRecessedDepthClassName,
  adminSoftDepthClassName,
} from "@/components/admin/admin-design-tokens";
import { AdminStatCard } from "@/components/admin/admin-design-system";
import { cn } from "@/lib/utils";

/* ── Surfaces ─────────────────────────────────────────────────────────── */

/** A box that sits on the page: hairline, white, the two-layer panel lift. */
export const reportPanelSurfaceClassName = `min-w-0 border border-slate-200 bg-white ${adminPanelDepthClassName}`;

/** A card inside a panel: the same shape, shallower, so it does not compete with the panel. */
export const reportCardSurfaceClassName = `min-w-0 border border-slate-200 bg-white ${adminSoftDepthClassName}`;

/** The dark band a panel and the request drawer open with. Printed, a panel turns it white (see ReportPanel). */
export const reportBandClassName = `text-white ${adminPanelHeaderClassName}`;

/** A tray below the page: the tab strip, the filter bar, the add form. */
export const reportTraySurfaceClassName = `border border-slate-200 bg-slate-50/80 ${adminRecessedDepthClassName}`;

/** The lifted segment of the tab tray, and the chip beside its label. */
export const reportTabSelectedClassName = `bg-white text-slate-950 ${adminChipDepthClassName}`;

/* ── Controls ─────────────────────────────────────────────────────────── */

const focusRing = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400 focus-visible:ring-offset-1";

/** A quiet action on a panel's dark band (CSV, Print). 36px on a phone, where it is a thumb target. */
export const reportBandActionClassName = `inline-flex min-h-9 items-center gap-1.5 border border-white/20 bg-white/10 px-2.5 text-phx-xs font-bold text-slate-100 transition hover:border-orange-300/60 hover:bg-white/[0.16] hover:text-white sm:min-h-8 print:hidden ${focusRing}`;

/** The one export that is not the plain CSV: the same control with the accent on its edge and ink. */
export const reportBandAccentActionClassName = `inline-flex min-h-9 items-center gap-1.5 border border-orange-400/50 bg-orange-500/15 px-2.5 text-phx-xs font-bold text-orange-100 transition hover:bg-orange-500/25 hover:text-white sm:min-h-8 print:hidden ${focusRing}`;

/** A small action on white: a row's Timeline button, a date preset. */
export const reportQuietActionClassName = `inline-flex items-center gap-1 border border-slate-200 bg-white px-2 py-1 text-phx-2xs font-bold text-slate-600 transition hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900 ${adminControlDepthClassName} ${focusRing}`;

/** The link that takes a request to Leave Approvals, where it is decided. */
export const reportDecideLinkClassName = `inline-flex items-center gap-1 border border-orange-300 bg-white px-2 py-1 text-phx-2xs font-bold text-orange-700 transition hover:bg-orange-50 ${adminControlDepthClassName} ${focusRing}`;

/** A filled orange control's lift, dropped when the control is disabled so a greyed button stops floating. */
export const reportFilledControlDepthClassName = `${adminControlDepthClassName} disabled:shadow-none`;

/* ── Table ────────────────────────────────────────────────────────────── */

export const reportTableHeadClassName = "border-b border-slate-200 bg-slate-50 text-phx-2xs font-bold uppercase tracking-[0.10em] text-slate-500";
export const reportTableHeadCellClassName = "border-b border-r border-slate-100 px-4 py-2.5";
export const reportTableCellClassName = "border-r border-slate-100 px-4 py-3";
/** The same cells one step tighter, for the eight-column requests table. */
export const reportTableDenseHeadCellClassName = "border-b border-r border-slate-100 px-3 py-2.5";
export const reportTableDenseCellClassName = "border-r border-slate-100 px-3 py-3";
export const reportTableRowClassName = "bg-white align-top transition-colors hover:bg-slate-50/80";

/* ── Panel ────────────────────────────────────────────────────────────── */

/**
 * A page-level panel: a dark band naming what it holds, then its body on white. `count` prints beside
 * the title as a chip, `actions` sit on the band's right and wrap under the title on a narrow screen.
 * Printed, the band is white with dark ink, so a printed report carries no black bar. The band is a
 * plain div, never a <header>: the page print stylesheet hides every header element, and a panel
 * would print with no title.
 */
export function ReportPanel({
  actions,
  bodyClassName,
  children,
  className,
  count,
  description,
  icon,
  title,
}: {
  actions?: ReactNode;
  bodyClassName?: string;
  children: ReactNode;
  className?: string;
  count?: ReactNode;
  description?: ReactNode;
  icon?: ReactNode;
  title: ReactNode;
}) {
  return (
    <section className={cn(reportPanelSurfaceClassName, className)}>
      <div
        className={cn(
          "flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3 sm:px-5",
          reportBandClassName,
          "print:border-slate-300 print:bg-white print:bg-none print:text-slate-900",
        )}
      >
        <div className="min-w-0 grow basis-64">
          <div className="flex flex-wrap items-center gap-2">
            {icon ? <span aria-hidden="true" className="text-orange-300 print:text-slate-500">{icon}</span> : null}
            <h2 className="break-words text-sm font-black uppercase tracking-[0.12em] text-white print:text-slate-900">{title}</h2>
            {count !== undefined && count !== null ? (
              <span className="border border-orange-400/40 bg-orange-500/15 px-1.5 py-0.5 text-phx-xs font-black tabular-nums text-orange-100 print:border-slate-300 print:bg-white print:text-slate-700">
                {count}
              </span>
            ) : null}
          </div>
          {description ? <p className="mt-1 break-words text-xs leading-5 text-slate-300 print:text-slate-600">{description}</p> : null}
        </div>
        {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
      </div>
      <div className={cn("min-w-0", bodyClassName)}>{children}</div>
    </section>
  );
}

/* ── Counters ─────────────────────────────────────────────────────────── */

export type ReportKpi = {
  description: string;
  icon: ReactNode;
  label: string;
  tone: "orange" | "blue" | "emerald" | "violet" | "rose";
  value: ReactNode;
};

/**
 * Five counters sit on a six-track grid from a tablet up, so the row of three and the row of two both
 * fill the width (three cells of two tracks, then two cells of three) and no empty cell is left showing.
 */
const KPI_WIDE_COLUMNS: Record<number, string> = {
  3: "lg:grid-cols-3",
  4: "lg:grid-cols-4",
  5: "md:grid-cols-6 xl:grid-cols-5",
};

/**
 * The room one counter takes. Two across on a phone, where the last of an odd number takes the full
 * row; the grid stretches the card inside to the cell's height, so a row of counters ends level.
 */
function reportKpiCellClassName(count: number, index: number) {
  const isLast = index === count - 1;
  if (count === 5) {
    if (index < 3) return "grid min-w-0 md:col-span-2 xl:col-span-1";
    return isLast ? "grid min-w-0 col-span-2 md:col-span-3 xl:col-span-1" : "grid min-w-0 md:col-span-3 xl:col-span-1";
  }
  if (count === 3 && isLast) return "grid min-w-0 col-span-2 lg:col-span-1";
  return "grid min-w-0";
}

/** A row of counters: two across on a phone, the whole row on one line on a wide screen. */
export function ReportKpiStrip({ items }: { items: readonly ReportKpi[] }) {
  if (items.length === 0) return null;
  return (
    <div className={cn("grid grid-cols-2 gap-3", KPI_WIDE_COLUMNS[items.length] ?? "md:grid-cols-3 xl:grid-cols-4")}>
      {items.map((item, index) => (
        <div className={reportKpiCellClassName(items.length, index)} key={item.label}>
          <AdminStatCard
            description={item.description}
            icon={item.icon}
            label={item.label}
            size="compact"
            tone={item.tone}
            value={item.value}
          />
        </div>
      ))}
    </div>
  );
}

/** The counters' place while the report has no data yet: the same boxes, empty. */
export function ReportKpiSkeleton({ count }: { count: number }) {
  return (
    <div className={cn("grid grid-cols-2 gap-3", KPI_WIDE_COLUMNS[count] ?? "md:grid-cols-3 xl:grid-cols-4")}>
      {Array.from({ length: count }, (_, index) => (
        <div className={reportKpiCellClassName(count, index)} key={index}>
          <div className={cn("animate-pulse p-4", reportCardSurfaceClassName)}>
            <div className="h-2.5 w-16 bg-slate-200" />
            <div className="mt-3 h-6 w-12 bg-slate-200" />
            <div className="mt-3 h-2 w-28 bg-slate-100" />
          </div>
        </div>
      ))}
    </div>
  );
}

/* ── A strip of plain figures (the HR operating view) ─────────────────── */

export type ReportFigure = {
  /** Unique within the strip. */
  key: string;
  label: string;
  note: ReactNode;
  value: ReactNode;
  /** Ink for the value; a breach reads rose, everything else slate. */
  valueClassName?: string;
};

/**
 * Figures side by side in ONE box, a hairline between them: one strip, not four loose cards. Two across
 * on a phone, where the last of an odd number takes the full row so no empty cell is left showing.
 */
export function ReportFigureStrip({ figures }: { figures: readonly ReportFigure[] }) {
  if (figures.length === 0) return null;
  return (
    <dl
      className={cn(
        "grid grid-cols-2 gap-px border border-slate-200 bg-slate-200",
        figures.length >= 4 ? "lg:grid-cols-4" : "lg:grid-cols-3",
        adminPanelDepthClassName,
      )}
    >
      {figures.map((figure, index) => (
        <div
          className={cn(
            "min-w-0 bg-white px-4 py-3",
            figures.length % 2 === 1 && index === figures.length - 1 ? "col-span-2 lg:col-span-1" : null,
          )}
          key={figure.key}
        >
          <dt className="text-phx-2xs font-bold uppercase tracking-[0.12em] text-slate-500">{figure.label}</dt>
          <dd className={cn("mt-1 break-words text-xl font-black tabular-nums text-slate-900", figure.valueClassName)}>{figure.value}</dd>
          <dd className="mt-0.5 break-words text-phx-xs font-semibold text-slate-500">{figure.note}</dd>
        </div>
      ))}
    </dl>
  );
}

/* ── Bars ─────────────────────────────────────────────────────────────── */

export type ReportBarTone = "emerald" | "amber" | "rose" | "slate";

const BAR_FILL: Record<ReportBarTone, string> = {
  amber: "bg-amber-400",
  emerald: "bg-emerald-500",
  rose: "bg-rose-500",
  slate: "bg-slate-400",
};

const BAR_INK: Record<ReportBarTone, string> = {
  amber: "text-amber-700",
  emerald: "text-emerald-700",
  rose: "text-rose-700",
  slate: "text-slate-600",
};

export type ReportBarSegment = {
  /** What a pointer reads over the segment. */
  hint: string;
  /** Unique within the bar. */
  key: string;
  /** The words under the bar, figure included. */
  legend: string;
  tone: ReportBarTone;
  value: number;
};

/**
 * A share-of-total bar in flat colour with its legend under it. The widths are each segment's share of
 * `total`, which the page passes: for eligibility it is the active headcount, not the segments' sum.
 */
export function ReportSegmentBar({
  segments,
  title,
  total,
  totalLabel,
}: {
  segments: readonly ReportBarSegment[];
  title: string;
  total: number;
  totalLabel: string;
}) {
  if (total === 0) return null;
  return (
    <div className={cn("p-4", reportPanelSurfaceClassName)}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
        <p className="text-phx-xs font-bold uppercase tracking-[0.12em] text-slate-600">{title}</p>
        <p className="text-phx-xs font-bold tabular-nums text-slate-500">{totalLabel}</p>
      </div>
      <div className="mt-3 flex h-2.5 w-full overflow-hidden bg-slate-100">
        {segments.map((segment) =>
          segment.value > 0 ? (
            <div
              className={cn("h-full border-r border-white last:border-r-0", BAR_FILL[segment.tone])}
              key={segment.key}
              style={{ width: `${(segment.value / total) * 100}%` }}
              title={segment.hint}
            />
          ) : null,
        )}
      </div>
      <div className="mt-2.5 flex flex-wrap gap-x-5 gap-y-1 text-phx-2xs font-bold uppercase tracking-[0.08em]">
        {segments.map((segment) => (
          <span className="flex items-center gap-1.5" key={segment.key}>
            <span aria-hidden="true" className={cn("inline-block h-2 w-2", BAR_FILL[segment.tone])} />
            <span className={BAR_INK[segment.tone]}>{segment.legend}</span>
          </span>
        ))}
      </div>
    </div>
  );
}

/** Which colour a used-leave meter takes: by how much of the entitlement is still unused. */
export function reportMeterTone(entitlementDays: number, usedDays: number): ReportBarTone {
  if (entitlementDays <= 0) return "slate";
  const remainPct = 100 - Math.min((usedDays / entitlementDays) * 100, 100);
  if (remainPct >= 60) return "emerald";
  if (remainPct >= 30) return "amber";
  return "rose";
}

export const reportMeterInkClassName = BAR_INK;
export const reportMeterFillClassName = BAR_FILL;

/** How much of an entitlement is used, as one flat bar. Decoration beside the words, never instead of them. */
export function ReportUsedMeter({
  className,
  entitlementDays,
  usedDays,
}: {
  className?: string;
  entitlementDays: number;
  usedDays: number;
}) {
  const usedPct = entitlementDays > 0 ? Math.min((usedDays / entitlementDays) * 100, 100) : 0;
  return (
    <div aria-hidden="true" className={cn("h-1.5 w-full overflow-hidden bg-slate-100", className)}>
      <div className={cn("h-full", BAR_FILL[reportMeterTone(entitlementDays, usedDays)])} style={{ width: `${usedPct}%` }} />
    </div>
  );
}

/* ── Small parts ──────────────────────────────────────────────────────── */

/** A label over a value, the unit a card is made of. */
export function ReportFact({
  children,
  className,
  label,
}: {
  children: ReactNode;
  className?: string;
  label: string;
}) {
  return (
    <div className={cn("min-w-0", className)}>
      <p className="text-phx-2xs font-bold uppercase tracking-[0.08em] text-slate-400">{label}</p>
      <div className="mt-0.5 break-words text-phx-sm font-semibold text-slate-700">{children}</div>
    </div>
  );
}

/** A section inside the request drawer: its small heading, then whatever it holds. */
export function ReportDrawerSection({
  children,
  title,
  tone = "plain",
}: {
  children: ReactNode;
  title: ReactNode;
  tone?: "plain" | "warning";
}) {
  return (
    <section
      className={cn(
        "min-w-0 border p-3.5",
        tone === "warning" ? "border-amber-200 bg-amber-50" : cn("border-slate-200 bg-white", adminSoftDepthClassName),
      )}
    >
      <p className={cn("text-phx-xs font-bold uppercase tracking-[0.12em]", tone === "warning" ? "text-amber-700" : "text-slate-500")}>
        {title}
      </p>
      {children}
    </section>
  );
}

/** Nothing to show, said in words inside the panel it belongs to. */
export function ReportEmptyState({ children, icon }: { children: ReactNode; icon?: ReactNode }) {
  return (
    <div className="px-4 py-10 text-center">
      {icon ? (
        <div className={cn("mx-auto flex h-11 w-11 items-center justify-center border border-slate-200 bg-slate-50 text-slate-400", adminChipDepthClassName)}>
          {icon}
        </div>
      ) : null}
      <p className={cn("text-phx-md font-semibold text-slate-500", icon ? "mt-3" : null)}>{children}</p>
    </div>
  );
}
