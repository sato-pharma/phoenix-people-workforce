// The EPDA-BULK contribution allocation — the owner's rule of 2026-10-09, from the September 2026
// closing on.
//
// The bulk sector (`EP-BK`, "ساتو قطاع الجملة") invoices wholesalers who supply the whole country,
// so the area on its invoice says where the warehouse is and nothing about where the medicine was
// sold. From September its Pedia units are therefore spread across the line's areas by each area's
// share of the OTHER distributors' sales value — his words: "the total sales contribution of the
// other distributors over the total sales … and based on this distribute the same contribution from
// EPDA bulk", and "distributed and calculated exactly as office".
//
// 🔴 THE ARITHMETIC IS NOT HERE. It is the shared contribution-respread engine
// (`contribution-respread.ts`), which this module and the Office channel's read-time respread
// (`closing-office-respread.ts`) both drive — because they ARE one rule applied to different rows,
// and a second hand-written copy of a largest-remainder spread agrees on the test data and disagrees
// on a return. This module owns only the two things that are the bulk rule's own: which rows move
// (the bulk sector's, on an allocated line, carrying an allocated product, in a covered month) and
// which rows the weights come from (every other distributor row of the closing).
//
// 🔴 AND ONLY IVYRONC MOVES. He narrowed his own rule the same evening — "IN EPDA BULK ONLY IVYRONC
// WILL BE CONTRIBUTION ANY OTHER PRODUCT NORMAL MAPPING" — so the bulk book is read per PRODUCT:
// `IV001` is spread by contribution, and every other product of the same book keeps the area its
// invoice names and takes the ordinary rules, the city split included. The gate is
// `isBulkAllocatedProduct` (bulk-allocation-channel.ts), asked both here and by the city rule's
// carve-out, so the allocation and the carve-out are the same width by construction rather than by
// two lists agreeing.
//
// The alternative — re-stamping the rows' area at upload, the way the Office channel is BORN
// allocated — was rejected deliberately. Office is uploaded last by convention, so its weights see
// the finished month; the bulk file is one distributor sheet among nineteen and lands whenever it
// lands. An upload-time spread would freeze whatever happened to be in the period that hour and
// nothing downstream would ever report it. Measured on CNS August 2026, the Office channel's own
// upload-time shares were already stale: its last batch landed 10 September 20:15 Cairo, and 6,834 of
// its 109,719 units (6.23%, 548,777 EGP, measured on the live rows 9 October 2026) sit in a different
// area from the one the current data would give them. That measurement is what the owner acted on the same day, and
// the Office channel now takes its own read-time respread for exactly this reason. A net recomputed
// on every read cannot go stale that way.

import {
  isBulkAllocatedProduct,
  isBulkAllocationActive,
  isBulkAllocationLine,
  isBulkDistributorCode,
  isEpdaContributionActive,
  isEpdaContributionDistributor,
  isEpdaContributionProduct,
} from "@/lib/sales/bulk-allocation-channel";
import {
  buildContributionRespread,
  combineContributionRespreads,
  emptyContributionRespread,
  mergeRespreadIntoSplit,
  type ContributionRespread,
  type RespreadMergeableSplit,
  type RespreadRow,
} from "@/lib/sales/contribution-respread";
import { classifyCustomerChannel, isStoreCustomerForPeriod } from "@/lib/sales/customer-channel";
import { isEpdaOwnerExceptionRow } from "@/lib/sales/epda-owner-exception";
import { isEpdaBonusDeductionActive } from "@/lib/sales/import-epda-bonus-deduction";
import { areaProductKey, type SplitRegions } from "@/lib/sales/store-sales-city-split";

/**
 * A closing detail row, narrowed to what this rule reads.
 *
 * `effectiveUnits` and `isConfidential` are optional so the arithmetic can be exercised with
 * hand-built rows: absent, the row's own `qty` is its effective units and the row is not
 * confidential, which is what every ordinary row is.
 */
export type BulkAllocationRow = RespreadRow;

/** Per area × product, what the allocation moved. `net` is keyed by `areaProductKey`. */
export type BulkAllocation = ContributionRespread;

/**
 * The city split's own result shape, spelled structurally rather than imported — see
 * RespreadMergeableSplit.
 */
export type BulkMergeableSplit = RespreadMergeableSplit;

/**
 * The allocation for ONE line and period, computed over the WHOLE month's rows.
 *
 * `rows` must be the whole month, never a filtered or access-scoped slice: a share is a fraction of
 * the line's national sales, so a regional manager's four areas would otherwise divide the bulk book
 * among themselves and each take several times what the closing credits.
 *
 * Returns an EMPTY allocation — not a throw — whenever the rule does not apply or cannot be
 * computed: a period before September 2026, a line that is not Pedia, a month with no bulk rows, a
 * month whose bulk rows carry no Ivyronc (which is every month uploaded so far), or (the one that
 * matters) a month whose other distributors have no sales value to weight on at all. In that last case the bulk rows keep their invoiced area, which is the state the closing was
 * in before this rule and the only honest answer when there is no contribution to copy.
 *
 * PURE: no database, no clock, no cache. Every caller hands it the rows it already has.
 */
export function buildBulkAllocation(
  rows: readonly BulkAllocationRow[],
  period: string | null | undefined,
  line?: string | null,
  regions?: SplitRegions,
): BulkAllocation {
  if (!isBulkAllocationActive(period)) return emptyContributionRespread();
  // A caller that names the line gets an early exit; one that does not is answered per row below,
  // so a cross-line row set (the export's, before narrowing) still only moves Pedia's bulk.
  if (line !== undefined && line !== null && !isBulkAllocationLine(line, period)) {
    return emptyContributionRespread();
  }
  if (isEpdaContributionActive(period)) return buildEpdaContribution(rows, period, line, regions);

  const base: BulkAllocationRow[] = [];
  const moved: BulkAllocationRow[] = [];
  for (const row of rows) {
    // The population is the DISTRIBUTOR half of the closing, exactly as the matrix defines it:
    // direct orders carry no area at all, and an excluded row is not in the number being shared.
    if (row.isDirect) continue;
    if (!row.includedInClosing) continue;
    if (row.isConfidential === true) continue;
    if (!isBulkAllocationLine(row.officialLine)) continue;
    if (isBulkDistributorCode(row.distributorCode)) {
      // 🔴 IVYRONC ONLY (owner, 2026-10-09: "IN EPDA BULK ONLY IVYRONC WILL BE CONTRIBUTION ANY
      // OTHER PRODUCT NORMAL MAPPING"). Any other product of the bulk book keeps its invoiced area —
      // and it joins NEITHER list, which is the part worth saying out loud: it is not a weight
      // either. The shares are "the other distributors'" contribution in his words, and the bulk
      // sector is not one of them whichever product its row carries. Putting an unallocated bulk row
      // into `base` would let the book help decide where its own Ivyronc goes.
      if (isBulkAllocatedProduct(row.productCode)) moved.push(row);
      continue;
    }
    base.push(row);
  }

  // From October the book's units are whole numbers and every area's share stays one (owner,
  // 2026-11-04: "never to put a decimal in units"). Earlier months keep what they published.
  return buildContributionRespread({ base, line: String(line ?? ""), moved, wholeUnits: isEpdaBonusDeductionActive(period) });
}

/**
 * RULE 2, from the October 2026 closing (owner, 2026-11-04) — see EPDA_CONTRIBUTION_START_PERIOD.
 *
 * Per product: EPDA-BULK's and EPDA-Pharmacies' units of it leave their invoiced areas and come back
 * by each area's share of the PHARMACY units of that same product, from every other distributor
 * (the main EPDA book included) and never a direct order. A product no pharmacy bought through
 * another distributor this month has nothing to copy and keeps its invoiced areas.
 *
 * 🔴 PHARMACIES ONLY — STORES AND HOSPITALS ARE NEVER A WEIGHT (owner, 2026-11-04: "of the retail
 * exclude stores and put the contribution on pharmacies only", for both books, hospitals left out).
 * A row is a pharmacy when the repo's one customer classifier says so (`classifyCustomerChannel`)
 * AND the closing's own warehouse rule for the month does not call it a store
 * (`isStoreCustomerForPeriod`, the rule the city split and the rep ranking's Stores column ask), so
 * a warehouse can never weigh here while being carved out as a store anywhere else.
 *
 * 🔴 UPPER EGYPT 2 IS THE ONE EXCEPTION — ITS AREAS WEIGH BY PHARMACIES AND STORES (owner, 2026-11-04
 * about 18:00 Cairo: "only upper egypt 2 gets its contribution on retail stores and pharmacies"). In
 * an area the line's organogram files under Upper Egypt 2 for the month, a store's units weigh too,
 * as each rep's closing credits them after the city rule; a hospital still never weighs. Every other
 * region stays pharmacies only. The areas come from `regions`, the same organogram the city split
 * reads, so a caller without it weighs Upper Egypt 2 by pharmacies alone.
 *
 * The rows arrive already reduced by the 15% and 30% (import-epda-bonus-deduction.ts), and they are
 * spread in whole units, so each area's EPDA share is a whole number too.
 */
function buildEpdaContribution(
  rows: readonly BulkAllocationRow[],
  period: string | null | undefined,
  line?: string | null,
  regions?: SplitRegions,
): BulkAllocation {
  const namedLine = String(line ?? "").trim().toUpperCase();
  const storesWeighIn = retailWeightAreas(regions);
  const byProduct = new Map<string, { base: BulkAllocationRow[]; moved: BulkAllocationRow[] }>();
  for (const row of rows) {
    if (!isEpdaContributionCandidate(row, period)) continue;
    // The owner's flat additions (epda-owner-exception.ts) are neither moved nor a weight: each rep keeps
    // exactly his flat share, and EPDA's own units are spread as if the additions were not there.
    if (isEpdaOwnerExceptionRow(row)) continue;
    // A caller that names its line gets that line's products only: Ivyronc is never Anti Infective's to move.
    if (namedLine && String(row.officialLine ?? "").trim().toUpperCase() !== namedLine) continue;
    const productCode = String(row.productCode ?? "").trim().toUpperCase();
    const group = byProduct.get(productCode) ?? { base: [], moved: [] };
    if (isEpdaContributionDistributor(row.distributorCode)) group.moved.push(row);
    else if (isWeightRow(row, period, storesWeighIn)) group.base.push(row);
    byProduct.set(productCode, group);
  }
  return combineContributionRespreads(
    [...byProduct.values()].map(({ base, moved }) =>
      buildContributionRespread({ base, line: String(line ?? ""), moved, shareBy: "units", wholeUnits: true }),
    ),
  );
}

/**
 * The rows the bulk allocation is handed. 🔴 FROM OCTOBER 2026 (rule 2) THE WEIGHTS ARE EACH REP'S
 * RETAIL AS HIS CLOSING SHOWS IT, AFTER THE CITY RULE (owner, 2026-11-04, asked which retail: "As
 * each rep's closing shows"), so the city split's output rows go in: a wholesaler's sales already
 * shared across its city's areas weigh where the closing credits them, not where the invoice was
 * booked. The EPDA rows themselves pass through the city split untouched (`isBulkAllocatedRow`), so
 * what moves is the same either way. September and earlier keep the invoiced rows they were
 * published with, and a month the city rule does not cover has no split rows to give.
 *
 * Since the same day's pharmacies-only ruling (`isWeightRow`) the city split changes a weight only
 * in Upper Egypt 2, the one region whose stores still weigh — there a wholesaler's units weigh where
 * the city rule credits them, exactly as each rep's closing shows.
 */
export function bulkAllocationRows<T>(
  rows: readonly T[],
  citySplitRows: readonly T[] | null | undefined,
  period: string | null | undefined,
): readonly T[] {
  return isEpdaContributionActive(period) && citySplitRows ? citySplitRows : rows;
}

/**
 * A weight row for rule 2: a pharmacy by the one classifier and not a store by the month's warehouse
 * rule — or, in an Upper Egypt 2 area only, a store as well. A hospital never weighs.
 */
function isWeightRow(
  row: BulkAllocationRow,
  period: string | null | undefined,
  storesWeighIn: ReadonlySet<string>,
): boolean {
  const channel = classifyCustomerChannel(row.clientName, row.clientCode, row.distributorCode);
  if (channel === "hospital") return false;
  if (storesWeighIn.has(String(row.areaCode ?? "").trim().toUpperCase())) return true;
  if (channel !== "pharmacy") return false;
  return !isStoreCustomerForPeriod(row.clientName, row.clientCode, row.distributorCode, period, row.officialLine);
}

/** The region whose stores weigh in rule 2, as the organogram codes it (owner, 2026-11-04). */
const EPDA_STORES_WEIGH_REGION = "UE-2";

/** The areas the line's organogram files under Upper Egypt 2 this month; empty without an organogram. */
function retailWeightAreas(regions: SplitRegions | undefined): ReadonlySet<string> {
  const target = EPDA_STORES_WEIGH_REGION.replace(/[-_ ]/g, "");
  const out = new Set<string>();
  for (const [regionCode, areas] of regions?.areasByRegion ?? []) {
    if (String(regionCode ?? "").trim().toUpperCase().replace(/[-_ ]/g, "") !== target) continue;
    for (const area of areas) out.add(String(area ?? "").trim().toUpperCase());
  }
  return out;
}

/** A row rule 2 reads at all: counted, not direct, not confidential, one of its products on its lines. */
function isEpdaContributionCandidate(row: BulkAllocationRow, period: string | null | undefined): boolean {
  if (row.isDirect) return false;
  if (!row.includedInClosing) return false;
  if (row.isConfidential === true) return false;
  if (!isBulkAllocationLine(row.officialLine, period)) return false;
  return isEpdaContributionProduct(row.productCode);
}

/**
 * Per area|product, every EPDA unit of rule 2's products where the closing has it — read by the EPDA
 * tab of the three closing downloads (closing-epda-sheet.ts). Empty before October 2026.
 *
 * A spread product's units are its IN legs, every moved unit's new home. A product no retail
 * distributor sold that month was not spread and keeps its invoiced areas, so its units are read off
 * the EPDA rows themselves (`rows`) — without them the tab would drop a product the closing holds. The
 * owner's flat additions (epda-owner-exception.ts) are read off the rows the same way, at their own area.
 */
export function epdaUnitsLanded(
  bulk: Pick<BulkAllocation, "movements">,
  period: string | null | undefined,
  rows: readonly BulkAllocationRow[] = [],
): Map<string, number> {
  const landed = new Map<string, number>();
  if (!isEpdaContributionActive(period)) return landed;
  const spread = new Set<string>();
  for (const leg of bulk.movements) {
    spread.add(String(leg.productCode ?? "").trim().toUpperCase());
    if (leg.inQty === 0) continue;
    const key = areaProductKey(leg.areaCode, leg.productCode);
    landed.set(key, (landed.get(key) ?? 0) + leg.inQty);
  }
  for (const row of rows) {
    if (!isEpdaContributionDistributor(row.distributorCode)) continue;
    if (!isEpdaContributionCandidate(row, period)) continue;
    const productCode = String(row.productCode ?? "").trim().toUpperCase();
    // The owner's flat additions are never spread, so they stand where they were stored, spread or not.
    if (spread.has(productCode) && !isEpdaOwnerExceptionRow(row)) continue;
    const units = Number(row.qty);
    if (!Number.isFinite(units) || units === 0) continue;
    const key = areaProductKey(String(row.areaCode ?? ""), productCode);
    landed.set(key, (landed.get(key) ?? 0) + units);
  }
  return landed;
}

/**
 * Fold a bulk allocation into a city-split result — see `mergeRespreadIntoSplit`, which this is.
 *
 * Kept as its own name because three call sites and four tests read it, and because the Office
 * respread has a merge of its own that additionally reports the Office-only net.
 */
export function mergeBulkAllocationIntoSplit(
  split: BulkMergeableSplit,
  bulk: BulkAllocation,
): BulkMergeableSplit {
  return mergeRespreadIntoSplit(split, bulk);
}
