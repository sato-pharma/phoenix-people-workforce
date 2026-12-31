import assert from "node:assert/strict";

import { findLargeReturns, LARGE_RETURN_VALUE, largeReturnsFinding, purchaseKey, type PriorMonthPurchases } from "../src/lib/sales/upload-large-returns.ts";
import { validateNormalizedUpload, type ValidationContext } from "../src/lib/sales/upload-validation.ts";
import type { CodedRow, NormalizeResult } from "../src/lib/sales/normalizer/types.ts";

// A large return is named on the day its month is uploaded (owner, 2026-12-24: "Add the warning").
// Customers and figures here are made up.

function row(over: Partial<CodedRow> = {}): CodedRow {
  return {
    areaCode: "A1", areaName: "Area 1", brickId: "B1", brickName: "Brick 1",
    bonusQty: 0, clientCode: "100", clientName: "صيدلية المثال", clientAddress: null,
    discount: 0, distributorCode: "PS", invoiceDate: "2026-11", invoiceDay: null, invoiceNumber: null, isDirect: false,
    officialLine: "Pedia", productCode: "P1", productName: "Product 1",
    qty: 10, rawRow: {}, rawRowNumber: 2, regionCode: "R1", regionName: "Region 1", value: 1000,
    ...over,
  };
}

function validate(rows: CodedRow[], over: Partial<ValidationContext> = {}) {
  const result: NormalizeResult = {
    coded: rows, distributorCode: "PS", exceptions: [], ignoredRows: [], blankCustomerRows: [], customerBrickCorrections: [],
    summary: { brickResolved: rows.length, blankCustomerSkipped: 0, fullyCoded: rows.length, ignored: 0, productResolved: rows.length, totalRows: rows.length, scannedDataRows: rows.length },
  };
  return validateNormalizedUpload(result, { valueSource: "recompute", hasDateColumn: true, currentPeriod: "2026-12", resolvedPeriod: "2026-11", ...over });
}

const october = (units: [string, number][]): PriorMonthPurchases => ({ period: "2026-10", uploaded: true, units: new Map(units) });

// Ordinary sales big enough that "returns dominate this batch" never speaks as well.
const otherSales = row({ clientCode: "900", clientName: "Other", qty: 5000, value: 500_000, rawRowNumber: 90 });

function aLargeReturnIsNamedAndNeverBlocks() {
  const report = validate(
    [row({ qty: -160, value: -16_000 }), row({ qty: 60, value: 6000, rawRowNumber: 3 }), otherSales],
    { priorPurchases: october([[purchaseKey("100", "P1"), 100]]) },
  );
  const finding = report.findings.find((f) => f.code === "large_returns");
  assert.ok(finding, "the validator every upload way runs carries the warning");
  assert.equal(finding.severity, "warning");
  assert.equal(report.ok, true, "a large return never blocks the upload");
  assert.deepEqual(finding.entries, [
    { who: "صيدلية المثال", what: "(100) Product 1: 160 returned, EGP 16,000. Bought 60 in this file and 100 in October 2026." },
  ], "every unit sent back is counted, not the returns minus the new purchases");
}

function smallReturnsSayNothing() {
  assert.equal(findLargeReturns([row({ qty: -5, value: -(LARGE_RETURN_VALUE - 1) })]).length, 0);
  assert.equal(findLargeReturns([row({ qty: -5, value: -LARGE_RETURN_VALUE })]).length, 1);
  assert.equal(validate([row({ qty: -1, value: -100 }), otherSales]).findings.some((f) => f.code === "large_returns"), false, "an ordinary return is not mentioned");
}

function oneCustomersProductsAreNeverAddedTogether() {
  const half = LARGE_RETURN_VALUE / 2;
  assert.equal(findLargeReturns([row({ qty: -5, value: -half }), row({ qty: -5, value: -half, productCode: "P2" })]).length, 0, "two products are two lines");
  const [line] = findLargeReturns([row({ qty: -5, value: -half }), row({ qty: -7, value: -half, rawRowNumber: 3 })]);
  assert.equal(line.returned, 12, "one product returned on two rows is one return");
}

function onlyTheFollowedLinesAreNamed() {
  for (const officialLine of ["CNS", "Pedia", "Anti Infective"]) {
    assert.equal(findLargeReturns([row({ officialLine, qty: -50, value: -9000 })]).length, 1, officialLine);
  }
  assert.equal(findLargeReturns([row({ officialLine: "Head Office", qty: -50, value: -9000 })]).length, 0, "a Head Office product is followed nowhere, and three of them are confidential");
  assert.equal(findLargeReturns([row({ isDirect: true, qty: -50, value: -9000 })]).length, 0, "a direct order is a deal, not a distributor's return");
}

function epdaIsReadAsItWillBeStored() {
  const [line] = findLargeReturns([row({ distributorCode: "EP-PHS", productCode: "IV001", qty: -100, value: -10_000 })]);
  assert.equal(line.returned, 70, "October's stored units already carry the deduction, so this month's must too");
  assert.equal(line.value, 7000);
}

function theMonthBeforeIsSaidOnlyWhenItIsKnown() {
  const lines = findLargeReturns([row({ qty: -40, value: -8000 })]);
  const what = (prior: PriorMonthPurchases | null, from = lines) => largeReturnsFinding(from, prior)?.entries?.[0].what ?? "";
  assert.match(what(october([])), /Bought none in this file and none in October 2026\.$/);
  assert.match(what(null), /Bought none in this file\.$/, "a read that failed is never shown as nothing bought");

  const missing = largeReturnsFinding(lines, { period: "2026-10", uploaded: false, units: new Map() });
  assert.match(missing?.entries?.[0].what ?? "", /Bought none in this file\.$/);
  assert.match(missing?.detail ?? "", /October 2026 is not uploaded for this distributor/);

  const nameless = findLargeReturns([row({ clientCode: null, qty: -40, value: -8000 })]);
  assert.match(what(october([]), nameless), /Bought none in this file\.$/, "a customer with no code cannot be looked up");
}

function aLongListIsCutAndSaysSo() {
  const rows = Array.from({ length: 15 }, (_, i) => row({ clientCode: `C${i}`, clientName: `Customer ${i}`, qty: -10, value: -(4000 + i * 100) }));
  const finding = largeReturnsFinding(findLargeReturns(rows), null);
  assert.equal(finding?.count, 15);
  assert.equal(finding?.entries?.length, 12);
  assert.equal(finding?.entries?.[0].who, "Customer 14", "the most valuable first");
  assert.match(finding?.detail ?? "", /^15 customers returned EGP 70,500 .* The 12 largest are listed and 3 smaller ones are not\.$/);
}

export function runSalesUploadLargeReturnsTests() {
  aLargeReturnIsNamedAndNeverBlocks();
  smallReturnsSayNothing();
  oneCustomersProductsAreNeverAddedTogether();
  onlyTheFollowedLinesAreNamed();
  epdaIsReadAsItWillBeStored();
  theMonthBeforeIsSaidOnlyWhenItIsKnown();
  aLongListIsCutAndSaysSo();
}
