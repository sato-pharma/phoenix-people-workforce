import { describeCellCorrection, listRowLines } from "@/lib/sales/normalizer/row-messages";
import type { NormalizeResult } from "@/lib/sales/normalizer/types";
import { periodProseLabel } from "@/lib/sales/periods";
import { findLargeReturns, largeReturnsFinding, type PriorMonthPurchases } from "@/lib/sales/upload-large-returns";
import { plural } from "@/lib/format/plural";

// ── Strict post-analyze validation ─────────────────────────────────────────────────────────────
// After the recognizer codes a raw distributor sheet (analyze), this layer runs EVERY data-quality
// check that can be computed from the coded rows + batch context, and produces one structured
// report. The SAME function runs at commit (server-side), so analyze and commit can never disagree
// (the prime directive). It is pure — the async caller assembles the context (price map, existing
// periods, current month, prior-period totals) and passes it in — so it stays fully unit-testable.
//
// Severity model (owner rule). An upload is BLOCKED only when the system cannot read/recognize the
// file or importing would corrupt/double-count data; any pure data-quality issue is advisory.
//   "error"   → HARD BLOCK. Used for: a duplicate sheet (period_replace); an unreadable file —
//               column mismatch (dark_exceptions); nothing recognized / rows that don't reconcile
//               (no_coded_rows, all_rows_ignored, rows_read_mismatch); and broken geography that would
//               corrupt regional totals (brick_to_region_inconsistent, blank_geography). The remaining
//               hard block — unmapped rows — is gated by the upload flow itself (exceptions), not here.
//   "warning" → advisory data-quality. Shown to the operator but NEVER blocks; they decide and proceed
//               (duplicate lines, odd values/discounts, anomalies, future-dated rows, blank dates, and
//               the numbers the engine read only after rewriting them — cells_read_after_fix).
//   "info"    → advisory; never blocks.
//
// The catalog was vetted by an adversarial design review against the real engine. Notes baked in:
//   • Unmapped product/brick rows (exceptions), period missing/multi, header validation and
//     coded-sheet rejection are gated by the upload flow itself and are NOT duplicated here — this
//     report covers the quality of the rows that DID code plus batch-level context.
//   • Date-aware checks are guarded by ctx.hasDateColumn so a legitimately date-less pivot (CP, period
//     from the picker) never trips "missing date" findings.

export type ValidationSeverity = "error" | "warning" | "info";

export type ValidationFinding = {
  code: string;
  severity: ValidationSeverity;
  title: string;
  detail: string;
  count: number; // affected rows / entities, or 1 for a batch-level finding
  sampleRows: number[]; // up to SAMPLE_LIMIT raw row numbers for drill-down
  sampleProducts?: string[]; // parallel to sampleRows — product label for each sampled row
  entries?: { who: string; what: string }[]; // one line each, when the finding is about named customers
  fixHint?: string;
};

export type ValidationReport = {
  ok: boolean; // false when any hard-block error is present (duplicate sheet / unreadable / unrecognized / broken geography); warnings/info never set ok=false
  errorCount: number;
  warningCount: number;
  infoCount: number;
  findings: ValidationFinding[];
};

type PriorPeriodTotals = { period: string; totalValue: number; totalQty: number };

// Result of running the distributor auto-detector against the uploaded file and comparing the top
// match to the distributor the operator PICKED. Advisory only — the strict header gate validated the
// file against the picked profile already; this just surfaces a confident "you may have picked the
// wrong distributor" signal so the wrong file isn't imported under the wrong code.
export type DistributorCrossCheck = {
  pickedCode: string;
  pickedName?: string;
  bestCode: string | null; // top auto-detected distributor (null when none/ambiguous)
  bestName: string | null;
  confidence: "high" | "low" | "none";
  ambiguous: boolean;
};

export type ValidationContext = {
  valueSource: "recompute" | "sheet";
  hasDateColumn: boolean; // false → the profile carries no date (period from the picker); skip date checks
  regionOnly?: boolean; // true → resolving to region/area only is expected, not a gap
  priceByProductCode?: Map<string, number>; // master factory price (sheet unit-price sanity)
  currentPeriod?: string; // "YYYY-MM" of today (assembled server-side)
  resolvedPeriod?: string | null; // the single period this upload will be stored under
  existingBatchPeriods?: string[]; // periods already imported for THIS distributor
  priorPeriodTotals?: PriorPeriodTotals | null; // most recent earlier batch's totals (anomaly checks)
  priorPurchases?: PriorMonthPurchases | null; // what the customers with a large return bought the month before
  detectorCrossCheck?: DistributorCrossCheck | null; // verify-against-pick cross-check (advisory warning)
};

// ── Tunable thresholds (named so the rationale is explicit and the tests pin them) ──
const SAMPLE_LIMIT = 12;
const LOW_RECOGNITION_RATE = 0.85; // < 85% of the rows that SHOULD code → quality warning
const HIGH_BLANK_CUSTOMER_RATE = 0.2; // > 20% of rows skipped for no customer → warning
const HIGH_IGNORED_RATE = 0.3; // > 30% of rows intentionally ignored → warning
const STALE_PERIOD_MONTHS = 24; // backfill older than 2 years → info
const RETURNS_DOMINATE_RATE = 0.25; // returns > 25% of positive qty → escalate to warning
const UNIT_PRICE_HIGH_FACTOR = 3; // sheet unit price > 3x master price → warning
const UNIT_PRICE_LOW_FACTOR = 1 / 3; // sheet unit price < 1/3 master price → warning
const BLANK_DATE_ERROR_RATE = 0.5; // > 50% of coded rows with no parseable date → escalate to error
const ANOMALY_SPIKE_FACTOR = 3; // current >= 3x prior → spike
const ANOMALY_COLLAPSE_FACTOR = 1 / 3; // current <= 1/3 prior → collapse
const ANOMALY_VALUE_FLOOR = 1000; // ignore tiny prior value baselines
const ANOMALY_QTY_FLOOR = 100; // ignore tiny prior qty baselines

const VALID_PERIOD = /^\d{4}-\d{2}$/;

function periodIndex(period: string | null | undefined): number | null {
  if (!period || !VALID_PERIOD.test(period)) return null;
  return Number(period.slice(0, 4)) * 12 + Number(period.slice(5, 7));
}

function sampleRows(rows: { rawRowNumber: number }[]): number[] {
  return rows.slice(0, SAMPLE_LIMIT).map((r) => r.rawRowNumber);
}

function pct(n: number): number {
  return Math.round(n * 100);
}

// Pure: returns the full strict-validation report for a coded upload.
export function validateNormalizedUpload(result: NormalizeResult, ctx: ValidationContext): ValidationReport {
  const findings: ValidationFinding[] = [];
  const coded = result.coded;
  const s = result.summary;
  const add = (f: ValidationFinding) => findings.push(f);

  // ── Verify-against-pick cross-check ──────────────────────────────────────────────────────────────
  // The strict header gate already validated this file against the PICKED distributor's profile. Here
  // we additionally compare the auto-detector's top match to the pick and WARN (never hard-block) only
  // when the detector is CONFIDENT it is a different distributor — that is the "wrong file" case that
  // header overlap can let slip through. Low/none/ambiguous detection is ignored so we never cry wolf.
  const cc = ctx.detectorCrossCheck;
  if (cc && cc.confidence === "high" && cc.bestCode && cc.bestCode.trim().toLowerCase() !== cc.pickedCode.trim().toLowerCase()) {
    add({
      code: "detector_disagrees_with_pick",
      severity: "warning",
      title: "This looks like a different distributor",
      detail: `The file's columns match ${cc.bestName ?? cc.bestCode} (${cc.bestCode}) more closely than the ${cc.pickedName ?? cc.pickedCode} (${cc.pickedCode}) you selected — importing under the wrong distributor mis-codes every row.`,
      count: 1,
      sampleRows: [],
      fixHint: `Switch to ${cc.bestCode} and re-validate, or proceed if you really meant to upload this file as ${cc.pickedCode}.`,
    });
  }

  // ── Numbers the engine fixed before reading them ───────────────────────────────────────────────
  // A cell written in a form with one meaning only — Arabic-Indic digits, thousands grouped with
  // spaces, dots for thousands before a decimal comma ("1.234,56") — is rewritten and read
  // (normalizeNumberText) instead of refusing the whole file, or, for "1.234,56", instead of being read
  // silently as 1.23456, which is what used to happen. Nothing is guessed, but nothing is silent
  // either: every one is listed with what it was read as, so a wrong reading is still caught by a
  // person. Advisory; never blocks.
  const corrections = result.cellCorrections ?? [];
  if (corrections.length > 0) {
    add({
      code: "cells_read_after_fix",
      severity: "warning",
      title: "Numbers fixed automatically",
      detail:
        `${corrections.length.toLocaleString()} number ${corrections.length === 1 ? "cell was" : "cells were"} written in a form `
        + `the import rewrote before reading: ${listRowLines(corrections.map(describeCellCorrection))}.`,
      count: corrections.length,
      sampleRows: [...new Set(corrections.map((c) => c.rawRowNumber))].slice(0, SAMPLE_LIMIT),
      fixHint: "Nothing to do if these are right. If one was read wrongly, correct that cell in the distributor's sheet and analyze again.",
    });
  }

  // ── Structural integrity ───────────────────────────────────────────────────────────────────────
  // Real no-silent-loss guard: every non-empty row the engine scanned must land in exactly one
  // bucket. (buildReconciliation compares against summary.totalRows, but totalRows is DEFINED as that
  // sum, so it can never fail. scannedDataRows is an independent physical counter.)
  if (typeof s.scannedDataRows === "number") {
    const accounted = s.fullyCoded + s.ignored + s.blankCustomerSkipped + result.exceptions.length;
    if (s.scannedDataRows !== accounted) {
      add({
        code: "rows_read_mismatch",
        severity: "error",
        title: "Rows read do not reconcile",
        detail: `The engine scanned ${s.scannedDataRows.toLocaleString()} data rows but only ${accounted.toLocaleString()} were accounted for (coded + ignored + blank + blocked). Importing could silently lose rows.`,
        count: Math.abs(s.scannedDataRows - accounted),
        sampleRows: [],
        fixHint: "This usually indicates an engine/profile defect — report the file and distributor, and review carefully before importing.",
      });
    }
  }

  // ── Coverage / completeness ──────────────────────────────────────────────────────────────────
  if (coded.length === 0) {
    add({
      code: "no_coded_rows",
      severity: "error",
      title: "No sales rows could be coded",
      detail: "Not a single row in this sheet produced a coded sales line, so there is nothing to import.",
      count: 0,
      sampleRows: [],
      fixHint: "Confirm you picked the right distributor and uploaded the raw sales export. Map unknown products/customers in Mapping Database, then re-analyze.",
    });
  }

  // Every readable row was intentionally ignored — almost always a real product mass-mapped to IGNORE.
  const readable = s.totalRows - s.blankCustomerSkipped;
  if (readable > 0 && s.ignored >= readable && s.fullyCoded === 0) {
    add({
      code: "all_rows_ignored",
      severity: "error",
      title: "Every readable row was ignored",
      detail: `All ${readable.toLocaleString()} readable ${plural(readable, "row")} mapped to "ignore", so nothing codes. A real product was likely mass-mapped to IGNORE.`,
      count: s.ignored,
      sampleRows: sampleRows(result.ignoredRows),
      fixHint: "Review this distributor's IGNORE mappings in Mapping Database, or confirm you uploaded the right sheet.",
    });
  }

  // "Dark" blocked rows — a brick failure with no raw territory AND no raw customer code. There is
  // nothing the mapping UI can act on; it is the signature of a column mismatch (the profile reads the
  // wrong columns), so the whole file is being mis-parsed.
  const darkRows = result.exceptions.filter((e) => (e.reason === "brick" || e.reason === "both") && !e.rawTerritory && !e.rawCustomerCode);
  if (darkRows.length > 0) {
    add({
      code: "dark_exceptions",
      severity: "error",
      title: "Unreadable rows (column mismatch)",
      detail: `${darkRows.length.toLocaleString()} blocked ${plural(darkRows.length, "row")} ${darkRows.length === 1 ? "carries" : "carry"} no territory and no customer code — the signature of a wrong column mapping, so the file is being mis-read.`,
      count: darkRows.length,
      sampleRows: sampleRows(darkRows),
      fixHint: "Re-check the distributor profile's territory/customer columns against this sheet's headers, or confirm the export format, then re-analyze.",
    });
  }

  if (s.totalRows > 0 && coded.length > 0) {
    const denom = s.totalRows - s.ignored - s.blankCustomerSkipped; // rows that SHOULD have coded
    if (denom > 0) {
      const rate = s.fullyCoded / denom;
      if (rate < LOW_RECOGNITION_RATE) {
        add({
          code: "low_recognition_rate",
          severity: "warning",
          title: "Low recognition rate",
          detail: `Only ${pct(rate)}% of the rows that should have coded did (${s.fullyCoded.toLocaleString()} of ${denom.toLocaleString()}). The rest are blocked as unmapped.`,
          count: denom - s.fullyCoded,
          sampleRows: [],
          fixHint: "Open Missing Data: most loss is unmapped products or customers. Map the distinct unknowns, then re-analyze.",
        });
      }
    }
  }

  if (s.totalRows > 0 && s.blankCustomerSkipped > 0) {
    // Any skipped blank-customer row drops its quantity from the import, so the fact it happened is
    // always worth surfacing — the previous code only did so above 20%, which silently swallowed a
    // real customer whenever the mapping was mostly right. Above the threshold it is a warning
    // (likely a wrong customer/territory column); below it, an info line so the count is never
    // invisible, only quieter.
    const rate = s.blankCustomerSkipped / s.totalRows;
    const high = rate > HIGH_BLANK_CUSTOMER_RATE;
    add({
      code: "high_blank_customer",
      severity: high ? "warning" : "info",
      title: high ? "Many rows have no customer" : "Some rows have no customer",
      detail: `${s.blankCustomerSkipped.toLocaleString()} ${plural(s.blankCustomerSkipped, "row")} (${pct(rate)}%) were skipped for carrying no customer, territory, or brick — they will NOT be imported.`,
      count: s.blankCustomerSkipped,
      sampleRows: sampleRows(result.blankCustomerRows),
      fixHint: high
        ? "If these are real sales, the customer/territory column mapping is likely wrong — check the profile. If they are summary rows, this is expected."
        : "Usually summary/footer rows. Check the samples: if any is a real sale, the customer/territory column mapping is wrong.",
    });
  }

  if (s.totalRows > 0 && s.ignored / s.totalRows > HIGH_IGNORED_RATE) {
    add({
      code: "high_ignored",
      severity: "warning",
      title: "High share of ignored rows",
      detail: `${s.ignored.toLocaleString()} row(s) (${pct(s.ignored / s.totalRows)}%) mapped to "ignore" and were dropped on purpose. A spike can mean a real product was wrongly set to IGNORE.`,
      count: s.ignored,
      sampleRows: sampleRows(result.ignoredRows),
      fixHint: "Review the distinct ignored products; if any is a real Phoenix product, fix its mapping in Mapping Database.",
    });
  }

  if (result.ignoredRows.length > 0) {
    const units = result.ignoredRows.reduce((sum, r) => sum + (Number.isFinite(r.qty) ? r.qty : 0), 0);
    const sampledIgnored = result.ignoredRows.slice(0, SAMPLE_LIMIT);
    add({
      code: "ignored_units",
      severity: "info",
      title: "Intentionally excluded items",
      detail: `${result.ignoredRows.length.toLocaleString()} ${plural(result.ignoredRows.length, "row")} (${units.toLocaleString()} units) are mapped as "ignore" and excluded from sales on purpose.`,
      count: result.ignoredRows.length,
      sampleRows: sampledIgnored.map((r) => r.rawRowNumber),
      sampleProducts: sampledIgnored.map((r) => r.rawProduct || r.rawProductName).filter(Boolean),
    });
  }

  // ── Quantity & value data quality (coded rows) ──────────────────────────────────────────────────
  // A negative quantity is a NORMAL return / credit note — expected in distributor data, kept as-is, and
  // NOT flagged on its own (it was pure noise). We only raise a finding when returns DOMINATE the batch
  // (offset > 25% of the positive units), which usually means a wrong file/period rather than ordinary
  // returns — that stays a warning so it can be reviewed before import.
  const negativeQty = coded.filter((r) => r.qty < 0);
  if (negativeQty.length > 0) {
    const negSum = Math.abs(negativeQty.reduce((sum, r) => sum + r.qty, 0));
    const posSum = coded.reduce((sum, r) => (r.qty > 0 ? sum + r.qty : sum), 0);
    const dominate = posSum > 0 && negSum / posSum > RETURNS_DOMINATE_RATE;
    if (dominate) {
      add({
        code: "negative_qty",
        severity: "warning",
        title: "Returns dominate this batch",
        detail: `${negativeQty.length.toLocaleString()} ${plural(negativeQty.length, "row")} ${negativeQty.length === 1 ? "has" : "have"} a negative quantity and they offset ${pct(negSum / posSum)}% of the positive units — unusually high for a sales month.`,
        count: negativeQty.length,
        sampleRows: sampleRows(negativeQty),
        fixHint: "Ordinary returns are fine and kept. This batch is mostly returns, though — confirm it is the right file and period before importing.",
      });
    }
  }

  // One large return, though, is named with its customer: a month's file can carry a whole order going back.
  const largeReturns = largeReturnsFinding(findLargeReturns(coded), ctx.priorPurchases ?? null);
  if (largeReturns) add(largeReturns);

  // Zero-quantity rows add nothing to sales and are harmless, so this is advisory (info) — it was pure
  // acknowledge-tax as a warning. A genuinely broken quantity COLUMN surfaces via all_zero_value_batch /
  // low_recognition instead.
  const zeroQty = coded.filter((r) => r.qty === 0);
  if (zeroQty.length > 0) {
    add({
      code: "zero_qty",
      severity: "info",
      title: "Zero-quantity rows",
      detail: `${zeroQty.length.toLocaleString()} ${plural(zeroQty.length, "row")} ${zeroQty.length === 1 ? "has" : "have"} a quantity of zero — they add nothing to sales and may be placeholders or a non-numeric quantity cell read as zero.`,
      count: zeroQty.length,
      sampleRows: sampleRows(zeroQty),
      fixHint: "Check the quantity column for these rows in the source sheet if you expected sales there.",
    });
  }

  // Negative value NOT explained by a negative qty (a return). On a recompute sheet the value is
  // qty x factory price, so since 2026-09-07 a discount above 100% can no longer produce one — the
  // remaining causes are a negative master price or, on a sheet-value distributor, a bad value cell.
  const negativeValue = coded.filter((r) => r.value < 0 && r.qty >= 0);
  if (negativeValue.length > 0) {
    add({
      code: "negative_value",
      severity: "warning",
      title: "Negative value on a non-return line",
      detail: `${negativeValue.length.toLocaleString()} ${plural(negativeValue.length, "row")} ${negativeValue.length === 1 ? "has" : "have"} a negative value while quantity is not negative — usually a negative factory price (recompute) or a bad sheet value.`,
      count: negativeValue.length,
      sampleRows: sampleRows(negativeValue),
      fixHint: "Check the product's factory price and the sheet's value cell. A genuine credit should normally carry a negative quantity too.",
    });
  }

  const zeroValueWithQty = coded.filter((r) => r.qty > 0 && r.value === 0);
  if (zeroValueWithQty.length > 0) {
    add({
      code: "zero_value_with_qty",
      severity: "warning",
      title: "Sold units with zero value",
      detail: `${zeroValueWithQty.length.toLocaleString()} ${plural(zeroValueWithQty.length, "row")} ${zeroValueWithQty.length === 1 ? "has" : "have"} a positive quantity but a value of zero — on a recompute sheet that means the product has no factory price.`,
      count: zeroValueWithQty.length,
      sampleRows: sampleRows(zeroValueWithQty),
      fixHint: ctx.valueSource === "sheet"
        ? "Check the value column in the source sheet for these rows."
        : "Add the product's factory price in Master Data & Profiles — the discount column no longer affects the value.",
    });
  }

  // Entire batch values to zero while units exist — catastrophic (missing whole price set / unmapped
  // value column). Warning (not error) so a deliberately-unpriced new catalog can be acknowledged.
  if (coded.length > 0) {
    const totalValue = coded.reduce((sum, r) => sum + (Number.isFinite(r.value) ? r.value : 0), 0);
    const totalQty = coded.reduce((sum, r) => sum + (Number.isFinite(r.qty) ? r.qty : 0), 0);
    if (Math.abs(totalValue) < 1e-9 && Math.abs(totalQty) > 1e-9) {
      add({
        code: "all_zero_value_batch",
        severity: "warning",
        title: "Whole batch has zero value",
        detail: `Every coded row resolved but the total value is zero while ${totalQty.toLocaleString()} units were sold. The product prices (recompute) or the value column (sheet) are missing.`,
        count: coded.length,
        sampleRows: [],
        fixHint: ctx.valueSource === "sheet"
          ? "Confirm the value column is mapped in the distributor profile."
          : "Populate factory prices for these products in Master Data & Profiles before importing.",
      });
    }
  }

  const badDiscount = coded.filter((r) => r.discount < 0 || r.discount > 1);
  if (badDiscount.length > 0) {
    add({
      code: "discount_out_of_range",
      severity: "warning",
      title: "Discount outside 0–100%",
      detail: `${badDiscount.length.toLocaleString()} ${plural(badDiscount.length, "row")} ${badDiscount.length === 1 ? "has" : "have"} a discount below 0% or above 100%, which distorts the computed value (a discount above 100% flips it negative).`,
      count: badDiscount.length,
      sampleRows: sampleRows(badDiscount),
      fixHint: "Fix the discount column in the source sheet (50 and 0.5 both mean 50%; 150 or a negative is a typo).",
    });
  }

  // NOTE: we deliberately do NOT flag fractional quantities. In pharma sales a non-whole quantity is
  // legitimate and common — customers buy partial packs (a strip or two, not the full box) — so a
  // decimal qty is normal data, not a misread. The old "Fractional quantities" (non_integer_qty) info
  // finding was pure noise here and was removed.

  // Unit-price sanity for sheet/Direct distributors (recompute derives value from the master price, so
  // its unit price is correct by construction and not checked here).
  if (ctx.valueSource === "sheet" && ctx.priceByProductCode && ctx.priceByProductCode.size > 0) {
    const extreme = coded.filter((r) => {
      if (r.qty <= 0 || r.value <= 0) return false;
      const price = ctx.priceByProductCode?.get(r.productCode);
      if (!price || price <= 0) return false;
      // Implied unit price = value / qty. This divided by `qty x (1 - discount)` until 2026-09-07,
      // when the owner struck the discount factor out of the whole system — so the divisor here is
      // the plain quantity like everywhere else, and the clamp that existed only to stop a 100%
      // discount dividing by zero went with it. The discount column is still parsed, stored and
      // range-checked (discount_out_of_range above); it simply no longer divides or multiplies.
      const unit = r.value / r.qty;
      return unit > price * UNIT_PRICE_HIGH_FACTOR || unit < price * UNIT_PRICE_LOW_FACTOR;
    });
    if (extreme.length > 0) {
      add({
        code: "extreme_unit_price",
        severity: "warning",
        title: "Unit price far from master price",
        detail: `${extreme.length.toLocaleString()} ${plural(extreme.length, "row")} ${extreme.length === 1 ? "has" : "have"} a per-unit value far above or below the product's master factory price — a possible units/value column swap, missing separator, or wrong product.`,
        count: extreme.length,
        sampleRows: sampleRows(extreme),
        fixHint: "Spot-check these rows against the distributor's invoice; verify the value and quantity columns. Genuine tender pricing is fine to keep.",
      });
    }
  }

  // ── Duplicates / double-count ────────────────────────────────────────────────────────────────
  // A row is only a duplicate when ALL fields including the invoice number match. When the sheet
  // has no invoice number column (invoiceNumber === null) each row gets a unique sentinel so that
  // multiple orders for the same customer/product/qty/value are never falsely flagged — they are
  // legitimately separate invoices we simply cannot distinguish by number.
  const seen = new Set<string>();
  const duplicateRows: { rawRowNumber: number }[] = [];
  for (const r of coded) {
    const invKey = r.invoiceNumber != null && r.invoiceNumber !== ""
      ? r.invoiceNumber
      : `__no_inv_${r.rawRowNumber}__`;
    const key = `${r.clientCode ?? r.clientName ?? ""}|${r.productCode}|${r.invoiceDate}|${r.qty}|${r.value}|${r.discount}|${invKey}`;
    if (seen.has(key)) duplicateRows.push({ rawRowNumber: r.rawRowNumber });
    else seen.add(key);
  }
  if (duplicateRows.length > 0) {
    add({
      code: "duplicate_rows",
      severity: "warning",
      title: "Duplicate sales lines",
      detail: `${duplicateRows.length.toLocaleString()} ${plural(duplicateRows.length, "row")} ${duplicateRows.length === 1 ? "shares" : "share"} the same customer, product, month, quantity, value, discount AND invoice number as an earlier row. These are likely copy-paste duplicates — the first occurrence of each is kept.`,
      count: duplicateRows.length,
      sampleRows: sampleRows(duplicateRows),
      fixHint: "Remove the duplicate rows from the source sheet. Two rows with different invoice numbers are always treated as separate orders.",
    });
  }

  // ── Master-data / geography consistency ────────────────────────────────────────────────────────
  const unknownLine = coded.filter((r) => !r.officialLine || r.officialLine.trim().toLowerCase() === "unknown");
  if (unknownLine.length > 0) {
    const products = new Set(unknownLine.map((r) => r.productCode));
    add({
      code: "unknown_official_line",
      severity: "warning",
      title: "Products with no product line",
      detail: `${unknownLine.length.toLocaleString()} ${plural(unknownLine.length, "row")} across ${products.size.toLocaleString()} ${plural(products.size, "product")} ${products.size === 1 ? "has" : "have"} no product line, so every line-level report will under-count them.`,
      count: unknownLine.length,
      sampleRows: sampleRows(unknownLine),
      fixHint: "Set the product line for these product codes in the product master, then re-analyze.",
    });
  }

  // Same customer code resolving to more than one brick within the batch → a wrong customer→brick
  // resolution (often the leading-zero/canonical fallback grabbing a different brick).
  const brickByCustomer = new Map<string, Set<string>>();
  const customerRows = new Map<string, { rawRowNumber: number }[]>();
  for (const r of coded) {
    if (!r.clientCode || !r.brickId) continue;
    if (!brickByCustomer.has(r.clientCode)) { brickByCustomer.set(r.clientCode, new Set()); customerRows.set(r.clientCode, []); }
    brickByCustomer.get(r.clientCode)!.add(r.brickId);
    customerRows.get(r.clientCode)!.push({ rawRowNumber: r.rawRowNumber });
  }
  const conflictedCustomers = [...brickByCustomer.entries()].filter(([, bricks]) => bricks.size > 1);
  if (conflictedCustomers.length > 0) {
    const rows = conflictedCustomers.flatMap(([code]) => customerRows.get(code) ?? []);
    add({
      code: "customer_inconsistent_brick",
      severity: "warning",
      title: "Customer mapped to multiple bricks",
      detail: `${conflictedCustomers.length.toLocaleString()} customer ${plural(conflictedCustomers.length, "code")} resolved to more than one brick in this batch — at least one mapping is wrong (often a leading-zero fallback).`,
      count: conflictedCustomers.length,
      sampleRows: sampleRows(rows),
      fixHint: "Fix the customer→brick mapping so each customer points at a single brick; re-analyze.",
    });
  }

  // Same brick resolving to conflicting region/area → the geography master itself is inconsistent.
  const regionByBrick = new Map<string, Set<string>>();
  const brickRows = new Map<string, { rawRowNumber: number }[]>();
  for (const r of coded) {
    if (!r.brickId) continue;
    if (!regionByBrick.has(r.brickId)) { regionByBrick.set(r.brickId, new Set()); brickRows.set(r.brickId, []); }
    regionByBrick.get(r.brickId)!.add(`${r.regionCode}|${r.areaCode}`);
    brickRows.get(r.brickId)!.push({ rawRowNumber: r.rawRowNumber });
  }
  const conflictedBricks = [...regionByBrick.entries()].filter(([, geos]) => geos.size > 1);
  if (conflictedBricks.length > 0) {
    const rows = conflictedBricks.flatMap(([id]) => brickRows.get(id) ?? []);
    add({
      code: "brick_to_region_inconsistent",
      severity: "error",
      title: "Brick maps to conflicting regions",
      detail: `${conflictedBricks.length.toLocaleString()} ${plural(conflictedBricks.length, "brick")} resolved to more than one region/area in this batch — the geography master is internally inconsistent and would corrupt every regional rollup.`,
      count: conflictedBricks.length,
      sampleRows: sampleRows(rows),
      fixHint: "Repair the brick→area→region hierarchy in the geography master so each brick maps to one region/area; re-analyze.",
    });
  }

  // Coded row with no geography at all (should be impossible — resolveBrick returns null → exception).
  const noGeography = coded.filter((r) => !r.brickId && !r.areaCode && !r.regionCode);
  if (noGeography.length > 0) {
    add({
      code: "blank_geography",
      severity: "error",
      title: "Coded rows with no geography",
      detail: `${noGeography.length.toLocaleString()} coded ${plural(noGeography.length, "row")} ${noGeography.length === 1 ? "has" : "have"} no brick, area, or region — they would import with no geography and pollute every regional total.`,
      count: noGeography.length,
      sampleRows: sampleRows(noGeography),
      fixHint: "Investigate these rows (a geography-master gap); map their territory/customer to a valid brick or region and re-analyze.",
    });
  }

  // Brick-less rows (region/area only). Expected for region-only distributors → not flagged there.
  if (!ctx.regionOnly) {
    const brickless = coded.filter((r) => !r.brickId && (r.regionCode || r.areaCode));
    if (brickless.length > 0) {
      add({
        code: "geography_brick_missing",
        severity: "warning",
        title: "Rows resolved to region/area only",
        detail: `${brickless.length.toLocaleString()} coded ${plural(brickless.length, "row")} resolved to a region/area but no brick, so brick-level heatmaps and rollups will miss them.`,
        count: brickless.length,
        sampleRows: sampleRows(brickless),
        fixHint: "Map the affected customers/territories down to a specific brick in Mapping Database for complete brick-level reporting.",
      });
    }
  }

  // Display label degraded to the bare code (master name missing). Cosmetic — info.
  const labelMissing = coded.filter((r) => r.productName && r.productCode && r.productName.trim().toLowerCase() === r.productCode.trim().toLowerCase());
  if (labelMissing.length > 0) {
    const products = new Set(labelMissing.map((r) => r.productCode));
    add({
      code: "master_label_missing",
      severity: "info",
      title: "Product name missing (shows the code)",
      detail: `${products.size.toLocaleString()} ${plural(products.size, "product")} ${products.size === 1 ? "has" : "have"} no human-readable name, so reports show the raw code. Totals are unaffected.`,
      count: labelMissing.length,
      sampleRows: sampleRows(labelMissing),
      fixHint: "Add a product name for these codes in the product master.",
    });
  }

  // ── Temporal ─────────────────────────────────────────────────────────────────────────────────
  const currentIdx = periodIndex(ctx.currentPeriod);
  if (currentIdx != null) {
    const future = coded.filter((r) => {
      const idx = periodIndex(r.invoiceDate);
      return idx != null && idx > currentIdx;
    });
    if (future.length > 0) {
      add({
        code: "future_dated_rows",
        severity: "warning",
        title: "Future-dated sales",
        detail: `${future.length.toLocaleString()} ${plural(future.length, "row")} ${future.length === 1 ? "is" : "are"} dated in a month later than ${periodProseLabel(ctx.currentPeriod)}. A sale cannot occur in a month that has not happened — usually a date-orientation misread (DD-MM vs MM-DD) or a year typo.`,
        count: future.length,
        sampleRows: sampleRows(future),
        fixHint: "Check the date column and the distributor profile's dateFormat, then re-upload.",
      });
    }
    const resolvedIdx = periodIndex(ctx.resolvedPeriod);
    // Date-less pivot with a future period picked (no per-row dates to flag above).
    if (resolvedIdx != null && resolvedIdx > currentIdx && coded.every((r) => periodIndex(r.invoiceDate) == null)) {
      add({
        code: "future_period",
        severity: "warning",
        title: "Future upload period",
        detail: `The chosen period ${periodProseLabel(ctx.resolvedPeriod)} is in the future.`,
        count: 1,
        sampleRows: [],
        fixHint: "Pick the correct month before importing.",
      });
    }
    if (resolvedIdx != null && currentIdx - resolvedIdx > STALE_PERIOD_MONTHS) {
      add({
        code: "stale_period",
        severity: "info",
        title: "Old backfill period",
        detail: `The chosen period ${periodProseLabel(ctx.resolvedPeriod)} is more than ${STALE_PERIOD_MONTHS} months old — watch for a wrong-year typo.`,
        count: 1,
        sampleRows: [],
        fixHint: "Confirm this historical backfill is intended.",
      });
    }
  }

  // Coded rows with no parseable date — only meaningful when the profile HAS a date column (a date-less
  // pivot like CP legitimately has blank invoiceDate and takes its period from the picker).
  if (ctx.hasDateColumn && coded.length > 0) {
    const blankDate = coded.filter((r) => !r.invoiceDate);
    if (blankDate.length > 0) {
      const allBlank = blankDate.length / coded.length > BLANK_DATE_ERROR_RATE;
      add({
        code: "blank_invoice_date",
        severity: "warning",
        title: "Coded rows with no date",
        detail: `${blankDate.length.toLocaleString()} coded ${plural(blankDate.length, "row")} ${blankDate.length === 1 ? "has" : "have"} no parseable invoice date${allBlank ? " — the date column is likely unmapped or malformed" : ""}, so their sales would land in no month.`,
        count: blankDate.length,
        sampleRows: sampleRows(blankDate),
        fixHint: "Check the profile's date column and date format match this sheet, and fix unparseable date cells, then re-upload.",
      });
    }
  }

  // ── Duplicate sheet (a hard block) ─────────────────────────────────────────────────────────────
  // This distributor's month is already uploaded. To prevent any chance of double-counting we BLOCK
  // (error) rather than silently replace — the operator deletes the existing month in Uploaded Sheets
  // first, then re-uploads the corrected file.
  if (ctx.resolvedPeriod && (ctx.existingBatchPeriods ?? []).includes(ctx.resolvedPeriod)) {
    add({
      code: "period_replace",
      severity: "error",
      title: "This month is already uploaded",
      detail: `A validated sheet for ${periodProseLabel(ctx.resolvedPeriod)} is already imported for this distributor. To avoid double-counting, the upload is blocked.`,
      count: 1,
      sampleRows: [],
      fixHint: "Open Uploaded Sheets, delete the existing batch for this month, then upload this file again.",
    });
  }

  // ── Cross-batch anomaly vs the previous period (totals are stored on the batch) ──────────────────
  if (ctx.priorPeriodTotals && coded.length > 0) {
    const prior = ctx.priorPeriodTotals;
    const curVal = coded.reduce((sum, r) => sum + (Number.isFinite(r.value) ? r.value : 0), 0);
    const curQty = coded.reduce((sum, r) => sum + (Number.isFinite(r.qty) ? r.qty : 0), 0);
    // Only compare positive net totals: a negative/zero net (a pure-returns or unpriced month) is out
    // of anomaly scope — otherwise a negative ratio would always satisfy the "collapse" test.
    if (curVal > 0 && prior.totalValue >= ANOMALY_VALUE_FLOOR) {
      const ratio = curVal / prior.totalValue;
      if (ratio >= ANOMALY_SPIKE_FACTOR || ratio <= ANOMALY_COLLAPSE_FACTOR) {
        add({
          code: ratio >= ANOMALY_SPIKE_FACTOR ? "value_spike_vs_prior" : "value_collapse_vs_prior",
          severity: "warning",
          title: ratio >= ANOMALY_SPIKE_FACTOR ? "Total value much higher than last period" : "Total value much lower than last period",
          detail: `This upload's total value is ${ratio >= 1 ? `${ratio.toFixed(1)}x` : `${pct(ratio)}% of`} ${periodProseLabel(prior.period)} (${Math.round(prior.totalValue).toLocaleString()}). A large swing can mean a pasted block, a wrong month, or a price/discount problem.`,
          count: 1,
          sampleRows: [],
          fixHint: "Confirm the period and that the file was not pasted twice or partially exported. A genuine promo/slow month is fine to keep.",
        });
      }
    }
    if (curQty > 0 && prior.totalQty >= ANOMALY_QTY_FLOOR) {
      const qtyRatio = curQty / prior.totalQty;
      if (qtyRatio >= ANOMALY_SPIKE_FACTOR || qtyRatio <= ANOMALY_COLLAPSE_FACTOR) {
        add({
          code: "qty_anomaly_vs_prior",
          severity: "warning",
          title: "Total quantity much different from last period",
          detail: `This upload's unit total is ${qtyRatio >= 1 ? `${qtyRatio.toFixed(1)}x` : `${pct(qtyRatio)}% of`} ${periodProseLabel(prior.period)}. A qty/value divergence points to a price or unit problem rather than a volume change.`,
          count: 1,
          sampleRows: [],
          fixHint: "Compare unit totals with the distributor's expectation; verify the quantity column and the period.",
        });
      }
    }
  }

  // ── Always-on coverage summary (frames every other finding) ────────────────────────────────────
  if (s.totalRows > 0) {
    const denom = Math.max(1, s.totalRows - s.ignored - s.blankCustomerSkipped);
    add({
      code: "recognition_coverage_summary",
      severity: "info",
      title: "Recognition coverage",
      detail: `${s.fullyCoded.toLocaleString()} coded · ${result.exceptions.length.toLocaleString()} blocked · ${s.ignored.toLocaleString()} ignored · ${s.blankCustomerSkipped.toLocaleString()} blank of ${s.totalRows.toLocaleString()} rows (${pct(s.fullyCoded / denom)}% of expected rows coded).`,
      count: s.fullyCoded,
      sampleRows: [],
    });
  }

  const errorCount = findings.filter((f) => f.severity === "error").length;
  const warningCount = findings.filter((f) => f.severity === "warning").length;
  const infoCount = findings.filter((f) => f.severity === "info").length;
  return { ok: errorCount === 0, errorCount, warningCount, infoCount, findings };
}
