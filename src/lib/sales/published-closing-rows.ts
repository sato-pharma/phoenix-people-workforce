/**
 * The published closings of one viewer, row by row: line, area, rep, product and month, with the sale and the target.
 * Behind Fino's sales answers (owner, 28 Dec 2026: "source of truth is monthly closing published only").
 *
 * No rule of its own. The rows, the viewer's reach, the merged areas and the publication gate are the Sales vs Target
 * page's (vs-target-page.ts), whose month equals the Monthly Closing to the piastre. An unpublished (line, month) is
 * dropped here, its target with it, for every role: the CEO and the Super Admin too.
 */
import type { AccessContext } from "@/lib/auth/permissions";
import { logError } from "@/lib/observability/log";
import { isRestrictedProductCode } from "@/lib/sales/access-scope";
import { applyAchievementAreaMerges, getMergedAreaName } from "@/lib/sales/closing-area-merges";
import { resolvePortalClosingScope } from "@/lib/sales/monthly-closing-portal";
import { lineName, loadAllCanonicalAreaNames, loadProductNameMap, SALES_LINES, type AchievementRow } from "@/lib/sales/monthly-targets";
import { creditDmRowsByTenure, creditRepRowsByTenure, loadSeatTenure } from "@/lib/sales/seat-tenure-credit";
import { isRowPublished, loadPublishedPeriodKeys, loadVsTargetRange, SALES_VS_TARGET_FLOOR, salesVsTargetPeriods, shiftPeriod } from "@/lib/sales/vs-target";
import { filterRowsForBound, resolveVsTargetBound, type VsTargetBound } from "@/lib/sales/vs-target-scope";

const WINDOW_MONTHS = 12;

export type PublishedClosingRows = {
  /** True when the rows are a Product Manager's own products and not the whole line. */
  ownProducts: boolean;
  /** Null when the money belongs to no single area, as a direct order spread over a region does. */
  areaName: (row: AchievementRow) => string | null;
  productName: (code: string) => string;
  reach: VsTargetBound["kind"];
  rows: AchievementRow[];
  /** The lines of this viewer's reach whose closing of that month is not published, by name. */
  unpublished: (period: string) => string[];
};

/** A Product Manager's own products; everybody else reads every product of their reach. */
async function ownProducts(access: AccessContext): Promise<ReadonlySet<string> | null> {
  if (access.role !== "Product Manager" && access.role !== "Group Product Manager") return null;
  const { productCodes } = await resolvePortalClosingScope(access);
  return productCodes && new Set([...productCodes].map((code) => code.trim().toUpperCase()));
}

export async function loadPublishedClosingRows(access: AccessContext): Promise<PublishedClosingRows> {
  const { current } = salesVsTargetPeriods();
  const first = shiftPeriod(current, -(WINDOW_MONTHS - 1));
  const start = first && first > SALES_VS_TARGET_FLOOR ? first : SALES_VS_TARGET_FLOOR;
  const [bound, products, range, published, areaNames, productNames, tenure] = await Promise.all([
    resolveVsTargetBound(access),
    ownProducts(access),
    loadVsTargetRange(start, current),
    loadPublishedPeriodKeys(start, current),
    loadAllCanonicalAreaNames(),
    loadProductNameMap(),
    // The leaderboards' own fallback: without it a month is credited to whoever holds the seat now.
    loadSeatTenure().catch((error) => {
      logError("The published closing could not read who held each seat; today's holders are credited", { error, labels: { event: "published_closing_tenure_failed" } });
      return null;
    }),
  ]);
  const mine = filterRowsForBound(applyAchievementAreaMerges(range), bound).filter(
    (row) => isRowPublished(row, published) && !isRestrictedProductCode(row.productCode) && (!products || products.has(row.productCode.trim().toUpperCase())),
  );
  // A rep reads the seat's months, as on Sales vs Target; a manager reads who sold them.
  const rows = tenure && bound.kind !== "self" ? creditDmRowsByTenure(creditRepRowsByTenure(mine, tenure), tenure) : mine;
  const lines =
    bound.kind === "company"
      ? SALES_LINES.map((line) => line.code)
      : [...("lineCodes" in bound && bound.lineCodes ? bound.lineCodes : new Set(rows.map((row) => row.lineCode ?? "")))].filter(Boolean);
  return {
    ownProducts: products !== null,
    areaName: (row) => (row.areaCode ? getMergedAreaName(row.lineCode, row.areaCode, row.period) ?? areaNames.get(row.areaCode) ?? "Unassigned area" : null),
    productName: (code) => productNames.get(code.trim().toUpperCase()) ?? "Unnamed product",
    reach: bound.kind,
    rows,
    unpublished: (period) => lines.filter((code) => !published.has(`${code}|${period}`)).map(lineName),
  };
}
