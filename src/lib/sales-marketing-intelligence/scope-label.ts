import { utcDate } from "@/lib/format/cairo-datetime";
import type { SalesMarketingDashboardFilters } from "@/lib/sales-marketing-intelligence/types";

/** `2026-11` as `Nov 2026`. */
function monthLabel(month: string): string {
  return utcDate(`${month}-01`).split(" ").slice(1).join(" ") || month;
}

/**
 * What the ROI Dashboard's figures cover: the whole history, or the months and filters chosen.
 * The label under the title read "All paid approved history" whatever was picked until 23 Dec 2026.
 * The row limit is left out: it shortens the tables and changes no figure.
 */
export function roiDashboardScopeLabel(filters: SalesMarketingDashboardFilters): string {
  const { fromMonth, toMonth } = filters;
  const filtered =
    filters.customerSearch !== "" ||
    [filters.attributionQualities, filters.distributors, filters.lines, filters.products, filters.regions, filters.roiStatuses].some(
      (chosen) => chosen.length > 0,
    );
  if (!fromMonth && !toMonth && !filtered) return "All paid approved history";

  let months = "";
  if (fromMonth && toMonth) {
    months = fromMonth === toMonth ? `, ${monthLabel(fromMonth)}` : `, ${monthLabel(fromMonth)} to ${monthLabel(toMonth)}`;
  } else if (fromMonth) {
    months = ` since ${monthLabel(fromMonth)}`;
  } else if (toMonth) {
    months = ` up to ${monthLabel(toMonth)}`;
  }
  return `Paid approved${months}${filtered ? ", filtered" : ""}`;
}
