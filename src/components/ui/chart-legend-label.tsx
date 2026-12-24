import type { ReactNode } from "react";

/**
 * A chart legend's word in the page's own ink. Left alone, the chart library writes each word in its
 * series colour, and "Attributed sales" in light green on white read at 2.5:1. The colour belongs to
 * the swatch beside it. Pass it as the legend's `formatter`.
 */
export function chartLegendLabel(value: ReactNode): ReactNode {
  return <span className="text-slate-700">{value}</span>;
}
