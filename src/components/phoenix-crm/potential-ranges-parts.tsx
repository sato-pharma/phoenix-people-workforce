"use client";

/**
 * Phoenix CRM — what the three Potential summary screens share: each range's one colour, the bar a rep's customers make
 * across the ranges, and the figure that opens a page of its own.
 *
 * ONE COLOUR IS ONE RANGE on every screen, pale to deep as the prescriptions grow, and slate for a zero. On the dark
 * portal the pale and the deepest ends would sink into the ground, so `data-range` carries its own five there
 * (src/styles/portal-dark-design.css).
 */

import type { CSSProperties, ReactNode } from "react";

import { countText } from "@/components/phoenix-crm/format";
import { POTENTIAL_RANGES, type PotentialRange, type RangeCounts } from "@/lib/phoenix-crm/potential-ranges-rules";
import { cn } from "@/lib/utils";

const RANGE_FILLS: Record<PotentialRange, string> = {
  "0": "bg-slate-300",
  "1-3": "bg-orange-200",
  "4-8": "bg-orange-400",
  "9-15": "bg-orange-600",
  "above-15": "bg-orange-900",
};

/** Flat on every ground: the light portal glazes every measured orange bar in one shade (src/styles/portal-light.css), which made two ranges one colour. */
export function RangeMark({ className, range, style }: { className?: string; range: PotentialRange; style?: CSSProperties }) {
  return <span aria-hidden className={cn("inline-block h-2.5 w-2.5 shrink-0", RANGE_FILLS[range], className)} data-range={range} style={{ backgroundImage: "none", ...style }} />;
}

/** How the filled customers split over the ranges, in one flat bar. */
export function RangeBar({ className, counts, label }: { className?: string; counts: RangeCounts; label: string }) {
  return (
    <div aria-label={label} className={cn("flex h-2 min-w-0 gap-px bg-slate-100", className)} role="img">
      {POTENTIAL_RANGES.map(({ value }) => (counts[value] > 0 ? <span className={cn("min-w-0.5", RANGE_FILLS[value])} data-range={value} key={value} style={{ flexGrow: counts[value] }} /> : null))}
    </div>
  );
}

/** A page opened from a figure stands beside the one it was pressed on (the CEO: "it takes me to a new tab"). */
export function NewTabLink({ children, className, href, label }: { children: ReactNode; className?: string; href: string; label: string }) {
  return (
    <a aria-label={`${label}. Opens in a new tab`} className={className} href={href} rel="noopener" target="_blank">
      {children}
    </a>
  );
}

/** Beside a count of visits: the ones a manager made himself, in blue and never inside the rep's count. */
export function ManagerBeside({ className, count }: { className?: string; count: number }) {
  if (count === 0) return null;
  return <span className={cn("block text-xs font-bold leading-4 text-sky-700", className)}>{`${countText(count)} by a manager`}</span>;
}

/** Beside a count of visits: the ones left out for a fake location, in red and never inside the count. */
export function FakeBeside({ className, count }: { className?: string; count: number }) {
  if (count === 0) return null;
  return <span className={cn("block text-xs font-bold leading-4 text-rose-700", className)}>{`${countText(count)} fake`}</span>;
}

/** Beside a count of visits: the ones this reader is told only are not counted. */
export function NotCountedBeside({ className, count }: { className?: string; count: number }) {
  if (count === 0) return null;
  return <span className={cn("block text-xs font-bold leading-4 text-slate-500", className)}>{`${countText(count)} not counted`}</span>;
}
