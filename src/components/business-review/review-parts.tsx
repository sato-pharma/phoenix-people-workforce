"use client";

// Business Review on the portal — the parts every tab is drawn from (rebuilt from scratch, 25 Dec 2026).
//
// ONE MEANING PER COLOUR. Green is an area that earns (90% and over), red is one under this level's
// threshold, grey is a vacant seat, and everything between is the house orange. The three words are the
// three counts in the answer band, so a colour in a table always points at a number the reader has seen.

import { Fragment, type ReactNode } from "react";

import { stableCurrencyFormatter } from "@/lib/format/stable-currency";
import type { AreaSummary, DmSummary, Slice } from "@/lib/business-review/types";
import { formatVisitCountSplit, type VisitCountSplit } from "@/lib/crm/visit-count-buckets";
import { cn } from "@/lib/utils";

/** An area starts to earn at 90% of its target. */
export const EARNS_AT = 90;

export type ReviewAreaRow = AreaSummary & { payoutPct: number; band: string; line?: string };
export type ReviewDmRow = DmSummary & {
  payoutPct: number;
  band: string;
  line?: string;
  visitsAvailable?: boolean;
  keyProducts?: string[];
  families?: string[];
};

/* ---------- words for a figure ---------- */

export const egp = (n: number) =>
  stableCurrencyFormatter("en-US", { currency: "EGP", maximumFractionDigits: 0, style: "currency" }).format(
    Number.isFinite(n) ? n : 0,
  );
/** A figure under a month's column, where the whole amount cannot stand: 1.24M, 912K. */
export const egpBrief = (n: number) => {
  const value = Number.isFinite(n) ? n : 0;
  const size = Math.abs(value);
  if (size >= 1_000_000) return `${(value / 1_000_000).toFixed(size >= 10_000_000 ? 1 : 2)}M`;
  if (size >= 1_000) return `${Math.round(value / 1_000)}K`;
  return Math.round(value).toLocaleString("en-US");
};
export const pct = (n: number | null | undefined) => (n == null ? "—" : `${n.toFixed(1)}%`);
export const num = (n: number | null | undefined) => (n != null && Number.isFinite(n) ? n.toLocaleString("en-US") : "0");
/** "no data", never a misleading 0, when the source holds no rows for this window. */
export const numOrNA = (n: number | null | undefined, available: boolean) => (available ? num(n) : "no data");
export const egpOrNA = (n: number, available: boolean) => (available ? egp(n) : "no data");

/** AM · PM · Pharmacies, the house wording — middle dot, never a slash (owner golden rule). A pharmacy is
 *  never counted among the PM doctors, so only the PM figure may be called doctors. Judged by the visits
 *  the customers were counted from (visit-count-buckets.ts). */
type CustomerCounts = {
  customersAm: number;
  customersPm: number;
  customersPharmacy: number;
  visitSplit?: VisitCountSplit;
  customerVisitSplit?: VisitCountSplit;
};
const splitOf = (row: CustomerCounts) =>
  formatVisitCountSplit(
    { am: row.customersAm, pm: row.customersPm, pharmacies: row.customersPharmacy },
    { fromVisits: row.customerVisitSplit ?? row.visitSplit },
  );
export const splitOrNA = (row: CustomerCounts, available: boolean) => (available ? splitOf(row) : "no data");

/** What is missing to reach the target. Null when nothing is: no target, or the target was reached. */
export const shortOf = (slice: Slice) => (slice.target > 0 && slice.target > slice.graded ? slice.target - slice.graded : null);

/* ---------- achievement, drawn ---------- */

export type AchTone = "earning" | "low" | "mid" | "vacant" | "none";

export function achTone(ach: number | null | undefined, { failBelow = 0, vacant = false } = {}): AchTone {
  if (ach == null) return "none";
  if (vacant) return "vacant";
  if (ach >= EARNS_AT) return "earning";
  return ach < failBelow ? "low" : "mid";
}

const TONE_TEXT: Record<AchTone, string> = {
  earning: "text-emerald-700",
  low: "text-rose-700",
  mid: "text-slate-900",
  none: "text-slate-500",
  vacant: "text-slate-500",
};
const TONE_FILL: Record<AchTone, string> = {
  earning: "bg-emerald-600",
  low: "bg-rose-600",
  mid: "bg-orange-500",
  none: "bg-transparent",
  vacant: "bg-slate-400",
};

/**
 * The length every bar of one list is measured against: 100% of target, or the best row when it went over, and
 * never past 125%. One small area at 202% would otherwise shrink every other bar to half its width; past the
 * end a bar is full and its figure says the rest.
 */
export const barScale = (values: readonly (number | null | undefined)[]) =>
  Math.min(125, Math.max(100, ...values.map((value) => value ?? 0)));

/** A bar of the target, with a mark where earning starts. */
export function AchBar({ ach, scale = 100, tone }: { ach: number | null | undefined; scale?: number; tone: AchTone }) {
  const width = ach == null ? 0 : Math.min(100, Math.max(0, (100 * ach) / scale));
  return (
    <span aria-hidden="true" className="relative block h-2.5 w-full bg-slate-100">
      <span className={cn("absolute inset-y-0 left-0", TONE_FILL[tone])} style={{ width: `${width}%` }} />
      <span className="absolute -inset-y-1 w-px bg-slate-400" style={{ left: `${(100 * EARNS_AT) / scale}%` }} />
    </span>
  );
}

export function AchFigure({ ach, className, tone }: { ach: number | null | undefined; className?: string; tone: AchTone }) {
  return <span className={cn("font-black tabular-nums", TONE_TEXT[tone], className)}>{pct(ach)}</span>;
}

/** The figure and its bar side by side: the one way this page shows an achievement in a list. */
export function AchCell({ ach, scale, tone }: { ach: number | null | undefined; scale?: number; tone: AchTone }) {
  return (
    <span className="grid grid-cols-[4.25rem_minmax(0,1fr)] items-center gap-3">
      <AchFigure ach={ach} className="text-base" tone={tone} />
      <AchBar ach={ach} scale={scale} tone={tone} />
    </span>
  );
}

const BAND_STYLE: Record<string, string> = {
  elite: "border-emerald-200 bg-emerald-50 text-emerald-800",
  "not-eligible": "border-slate-200 bg-slate-50 text-slate-600",
  "on-target": "border-emerald-200 bg-emerald-50 text-emerald-800",
  "over-achiever": "border-emerald-200 bg-emerald-50 text-emerald-800",
  threshold: "border-emerald-200 bg-emerald-50 text-emerald-800",
};
const BAND_TEXT: Record<string, string> = {
  elite: "Elite 150%+",
  "not-eligible": "Below 90%",
  "on-target": "On target",
  "over-achiever": "120–150%",
  threshold: "90–100%",
};
export function Band({ band }: { band: string }) {
  return (
    <span
      className={cn(
        "inline-flex whitespace-nowrap border px-2 py-0.5 text-xs font-bold",
        BAND_STYLE[band] ?? BAND_STYLE["not-eligible"],
      )}
    >
      {BAND_TEXT[band] ?? band}
    </span>
  );
}

export function Tag({ children, tone = "slate" }: { children: ReactNode; tone?: "slate" | "rose" }) {
  return (
    <span
      className={cn(
        "inline-flex whitespace-nowrap border px-1.5 py-0.5 text-xs font-bold",
        tone === "rose" ? "border-rose-200 bg-rose-50 text-rose-700" : "border-slate-200 bg-slate-50 text-slate-600",
      )}
    >
      {children}
    </span>
  );
}

/* ---------- months ---------- */

export type MonthColumn = {
  key: string;
  label: string;
  /** What was reached, and what 100% stands at. `full` is null when the month carried no target. */
  fill: number;
  full: number | null;
  top: string;
  sub?: string;
  title?: string;
  tone: AchTone;
};

/** One month's slice as a column: the frame is that month's target, the fill is what was sold. */
export function monthColumn(key: string, label: string, slice: Slice, options?: { failBelow?: number; vacant?: boolean }): MonthColumn {
  return {
    fill: slice.sales,
    full: slice.target > 0 ? slice.target : null,
    key,
    label,
    sub: egpBrief(slice.sales),
    title: slice.target > 0 ? `${label}: ${egp(slice.sales)} of ${egp(slice.target)}` : `${label}: ${egp(slice.sales)}, no target`,
    tone: achTone(slice.ach, options),
    top: slice.target > 0 ? pct(slice.ach) : "no target",
  };
}

/** On the dark band the brand's own orange, the one its top edge is drawn in. */
const NIGHT_FILL: Record<AchTone, string> = {
  earning: "bg-emerald-500",
  low: "bg-[#f97316]",
  mid: "bg-[#f97316]",
  none: "bg-white/35",
  vacant: "bg-[#f97316]",
};

/**
 * The months side by side, each one a frame as tall as its target with what was sold standing in it. `night`
 * is the dark answer band; without it, a row's opened panel.
 */
export function MonthColumns({
  label,
  months,
  night = false,
  tall,
}: {
  label: string;
  months: readonly MonthColumn[];
  night?: boolean;
  /** The columns' height with the percentage over the highest one, as classes: "h-32 lg:h-40". */
  tall: string;
}) {
  const top = Math.max(1, ...months.map((month) => Math.max(month.fill, month.full ?? 0)));
  const rise = (value: number) => `${Math.round((10_000 * Math.max(0, value)) / top) / 100}%`;
  return (
    <ol aria-label={label} className="grid gap-x-2 sm:gap-x-3" style={{ gridTemplateColumns: `repeat(${months.length}, minmax(0, 1fr))` }}>
      {months.map((month) => (
        <li className="min-w-0 text-center" key={month.key} title={month.title}>
          {/* The percentage stands on its own column, and the target is drawn over the fill, so a month that
              went past its target still shows where the target was. */}
          <span className={cn("relative mx-auto block w-full max-w-20 pt-7", tall)}>
            <span className="relative block h-full">
            <span
              aria-hidden="true"
              className={cn("absolute inset-x-0 bottom-0", night ? NIGHT_FILL[month.tone] : TONE_FILL[month.full == null ? "vacant" : month.tone])}
              style={{ height: rise(month.fill) }}
            />
            {month.full != null ? (
              <span
                aria-hidden="true"
                className={cn("absolute inset-x-0 bottom-0 border", night ? "border-current text-white/60" : "border-slate-500")}
                style={{ height: rise(month.full) }}
              />
            ) : null}
            <span
              className={cn(
                "absolute left-1/2 -translate-x-1/2 whitespace-nowrap pb-1 font-black tabular-nums leading-tight",
                night ? "text-sm text-white lg:text-lg" : "text-sm text-slate-900",
                month.full == null && "font-bold",
              )}
              style={{ bottom: rise(Math.max(month.fill, month.full ?? 0)) }}
            >
              {month.top}
            </span>
            </span>
          </span>
          <span className={cn("mt-2 block text-sm font-bold", night ? "text-white" : "text-slate-700")}>{month.label}</span>
          {month.sub ? (
            <span className={cn("block text-xs tabular-nums lg:text-sm", night ? "text-white/70" : "text-slate-500")}>{month.sub}</span>
          ) : null}
        </li>
      ))}
    </ol>
  );
}

/* ---------- small lists ---------- */

/** Names with a bar each, for a row's opened panel. */
export function AchList({
  items,
  wide = false,
}: {
  items: readonly { key: string; label: string; ach: number | null | undefined; tone: AchTone; note?: string }[];
  /** Two columns at most, for a list that shares its row with something else. */
  wide?: boolean;
}) {
  const scale = barScale(items.map((item) => item.ach));
  return (
    <ul className={cn("grid content-start gap-x-8 gap-y-2.5 sm:grid-cols-2", !wide && "xl:grid-cols-3")}>
      {items.map((item) => (
        <li className="grid min-w-0 grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-center gap-3" key={item.key}>
          <span className="min-w-0 break-words text-sm font-semibold text-slate-700">
            {item.label}
            {item.note ? <span className="block text-xs font-medium text-slate-500">{item.note}</span> : null}
          </span>
          <span className="grid grid-cols-[3.5rem_minmax(0,1fr)] items-center gap-2">
            <AchFigure ach={item.ach} className="text-sm" tone={item.tone} />
            <AchBar ach={item.ach} scale={scale} tone={item.tone} />
          </span>
        </li>
      ))}
    </ul>
  );
}

/** "AM 237 · PM 1,802 · Pharmacies 6", broken only between its three figures, never inside one. */
export function Split({ text }: { text: string }) {
  const parts = text.replace(/\d{4,}/g, (digits) => num(Number(digits))).split(" · ");
  return parts.map((part, index) => (
    <Fragment key={part}>
      <span className="whitespace-nowrap">{index < parts.length - 1 ? `${part} ·` : part}</span>{" "}
    </Fragment>
  ));
}

/** Label and value, side by side with others of its kind. */
export function Facts({ items }: { items: readonly { label: string; value: ReactNode }[] }) {
  return (
    <dl className="flex flex-wrap gap-x-8 gap-y-3">
      {items.map((item) => (
        <div className="min-w-0" key={item.label}>
          <dt className="text-sm text-slate-500">{item.label}</dt>
          <dd className="break-words text-sm font-bold tabular-nums text-slate-900">{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** One of a few views of the same list. Wraps onto a second line, never scrolls sideways. */
export function ViewChoice<T extends string>({
  choices,
  label,
  onChange,
  value,
}: {
  choices: readonly { id: T; label: string; count?: number }[];
  label: string;
  onChange: (value: T) => void;
  value: T;
}) {
  return (
    <div aria-label={label} className="flex flex-wrap gap-2" role="group">
      {choices.map((choice) => (
        <button
          aria-pressed={value === choice.id}
          className={cn(
            "inline-flex min-h-10 items-center gap-2 border px-3 text-sm font-bold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-600",
            value === choice.id
              ? "border-slate-900 bg-slate-900 text-white dark:border-orange-500"
              : "border-slate-300 bg-white text-slate-700 hover:border-slate-500 hover:bg-slate-50",
          )}
          key={choice.id}
          onClick={() => onChange(choice.id)}
          type="button"
        >
          {choice.label}
          {choice.count == null ? null : <span className="tabular-nums opacity-70">{num(choice.count)}</span>}
        </button>
      ))}
    </div>
  );
}

/* ---------- one table's cells ---------- */

export const TH = "break-words px-3 py-2.5 font-bold";
export const TD = "break-words px-3 py-2.5 align-middle text-sm font-semibold leading-snug text-slate-900 lg:text-base";
export const TDR = `${TD} text-right tabular-nums`;

/** The customers of each month in one line, for a card or a row whose table has no room for month columns. */
export function CustomerMonths({ label, months, of }: { label: (month: string) => string; months: readonly string[]; of: (month: string) => number | null }) {
  return (
    <span className="mt-1.5 flex flex-wrap gap-x-2.5 gap-y-0.5 text-sm font-medium tabular-nums text-slate-600 sm:gap-x-4">
      {months.map((month) => {
        const customers = of(month);
        return (
          <span key={month}>
            {label(month)} <b className="font-bold text-slate-900">{customers == null ? "—" : num(customers)}</b>
          </span>
        );
      })}
    </span>
  );
}
