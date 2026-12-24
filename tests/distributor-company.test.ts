import assert from "node:assert/strict";

import {
  DISTRIBUTOR_COMPANIES,
  companyCustomerKey,
  countDistributorCompanies,
  distributorCompanyCode,
  distributorCompanyName,
  distributorCompanyOptions,
  distributorFileLabel,
  distributorNumberingName,
  expandDistributorCompanies,
  foldDistributorCodes,
  groupDistributorFiles,
} from "@/lib/sales/distributor-company";
import { assembleComparison, type AssembleComparisonInput } from "@/lib/sales/monthly-closing-comparison";
import { buildInsights } from "@/lib/sales/sos-dashboard";
import { buildWeeklySalesDepotDetail, type WeeklySalesDetailSourceRow } from "@/lib/sales/weekly/sales-depot-detail";
import { buildWeeklyStockView, type WeeklyStockSourceRow } from "@/lib/sales/weekly/stock-dashboard";

/**
 * One distributor company is counted and listed ONCE, whatever files it sends (owner, 24 Dec 2026, of Ibn Sina,
 * Ibn Sina Sato and Ibn Sina Lacto; the same for EPDA and EGD). Only the count, the name and the grouping are the
 * company's: every figure still adds up to what the files added up to.
 */

/** Every code, its company, the company's name, and what a row of that one file is called. */
const CODES: ReadonlyArray<readonly [code: string, company: string, companyName: string, fileLabel: string]> = [
  ["IS", "IS", "Ibn Sina", "Ibn Sina"],
  ["IS-S", "IS", "Ibn Sina", "Ibn Sina (Sato file)"],
  ["IS-L", "IS", "Ibn Sina", "Ibn Sina (Lacto file)"],
  ["IS-T", "IS", "Ibn Sina", "Ibn Sina (tender file)"],
  ["EG", "EG", "EGD", "EGD"],
  ["EG-BR", "EG", "EGD", "EGD (branch file)"],
  ["EG-HOS", "EG", "EGD", "EGD (hospital file)"],
  ["EP", "EP", "EPDA", "EPDA"],
  ["EP-BK", "EP", "EPDA", "EPDA (bulk file)"],
  ["EP-PHS", "EP", "EPDA", "EPDA (pharmacies file)"],
  ["PS", "PS", "Pharma Overseas", "Pharma Overseas"],
  ["PS-T", "PS", "Pharma Overseas", "Pharma Overseas (tender file)"],
  ["POS", "PS", "Pharma Overseas", "Pharma Overseas (purchasing sales file)"],
  ["RM", "RM", "Ramco", "Ramco"],
  ["RM-T", "RM", "Ramco", "Ramco (tender file)"],
  ["SF", "SF", "Sofico", "Sofico"],
  ["SF-T", "SF", "Sofico", "Sofico (tender file)"],
  ["MC", "MC", "MEC", "MEC"],
  ["CP", "CP", "Chimipharm", "Chimipharm"],
  ["EZB", "EZB", "El Ezaby", "El Ezaby"],
  // El Qema's name is never in this file, because the file reaches the browser: only the stored name says it.
  ["QM", "QM", "QM", "QM"],
];

export function runDistributorCompanyTests() {
  // ── The 21 codes ────────────────────────────────────────────────────────────────────────────
  assert.equal(CODES.length, 21);
  for (const [code, company, companyName, fileLabel] of CODES) {
    assert.equal(distributorCompanyCode(code), company, `${code} belongs to ${company}`);
    assert.equal(distributorCompanyName(code), companyName, `${code}'s company name`);
    assert.equal(distributorFileLabel(code), fileLabel, `${code}'s own file`);
    assert.equal(distributorCompanyCode(` ${code.toLowerCase()} `), company, `${code} is read whatever its case or spaces`);
  }
  assert.deepEqual(
    DISTRIBUTOR_COMPANIES.flatMap((company) => [company.code, ...Object.keys(company.files)]).sort(),
    CODES.map(([code]) => code).sort(),
    "a code added to the list is added here with its name",
  );
  assert.equal(countDistributorCompanies(CODES.map(([code]) => code)), 10, "21 files, 10 distributors");
  assert.equal(countDistributorCompanies(["IS", "IS-S", "IS-L"]), 1, "his own example: Ibn Sina, Sato and Lacto are one");

  // ── El Qema's name stays out of the browser ─────────────────────────────────────────────────
  assert.equal(DISTRIBUTOR_COMPANIES.find((company) => company.code === "QM")?.name, null);
  assert.equal(distributorCompanyName("QM", "—"), "—", "a name the mask blanked stays blank");
  assert.equal(distributorCompanyName("QM", "The stored name"), "The stored name");

  // ── Channels, blanks and codes nobody has listed ────────────────────────────────────────────
  assert.equal(countDistributorCompanies(["Direct", "DirectReq", "Office", "", null, undefined]), 0, "a channel is not a distributor");
  assert.equal(countDistributorCompanies(["IS-S", "Office", "DirectReq", "NEW"]), 2, "a distributor added next month counts as itself");
  assert.equal(distributorCompanyCode("DirectReq"), "DirectReq", "a channel keeps its own row, spelled as stored");
  assert.equal(distributorCompanyName("Office", "Marcyrl"), "Marcyrl");
  assert.equal(distributorCompanyName("NEW", "New Depot"), "New Depot");
  assert.equal(distributorCompanyName("NEW"), "NEW", "an unknown code is shown, never dropped");
  assert.equal(distributorFileLabel("SOS_EG-BR", "EGD Branch"), "EGD (branch file)", "the marketing desk's copy of the code");

  // ── A filter takes a company and reads all of its files ─────────────────────────────────────
  assert.deepEqual(expandDistributorCompanies(["IS"]).sort(), ["IS", "IS-L", "IS-S", "IS-T"]);
  assert.deepEqual(expandDistributorCompanies(["IS-S"]).sort(), ["IS", "IS-L", "IS-S", "IS-T"], "an old link naming one file means its company");
  assert.deepEqual(expandDistributorCompanies(["DirectReq", "NEW", ""]), ["DirectReq", "NEW"]);
  assert.deepEqual(expandDistributorCompanies(null), []);
  assert.deepEqual(foldDistributorCodes(["EP-BK", "IS", "EP-PHS", "IS-S"]), ["EP", "IS"]);
  assert.deepEqual(
    distributorCompanyOptions([
      { code: "IS-S", name: "Ibn Sina-Sato" }, { code: "IS", name: "Ibn sina" }, { code: "EG-BR", name: "EGD Branch" },
      { code: "Office", name: "Marcyrl" }, { code: "PS-T", name: "Overseas Tender" },
    ]),
    [
      { code: "EG", name: "EGD" }, { code: "IS", name: "Ibn Sina" }, { code: "Office", name: "Marcyrl" }, { code: "PS", name: "Pharma Overseas" },
    ],
    "one choice per company, by name",
  );

  // ── Whose customer number it is ─────────────────────────────────────────────────────────────
  assert.equal(companyCustomerKey("IS", "431648"), companyCustomerKey("IS-S", "431648"), "Ibn Sina's files share one customer list");
  assert.notEqual(companyCustomerKey("EG", "60101"), companyCustomerKey("EG-BR", "60101"), "EGD's branch file numbers its own shops");
  assert.notEqual(companyCustomerKey("EP", "77"), companyCustomerKey("EP-PHS", "77"), "so does EPDA's pharmacies file");
  assert.notEqual(companyCustomerKey("IS", "1"), companyCustomerKey("PS", "1"));
  assert.equal(distributorNumberingName("IS-S"), "Ibn Sina");
  assert.equal(distributorNumberingName("EG-BR"), "EGD (branch file)");

  runFilesStandUnderTheirCompany();
  runComparisonCountsCompaniesOnce();
}

/** Owner, 25 Dec 2026: EGD's branch and hospital files show as EGD's, never as two more distributors. */
function runFilesStandUnderTheirCompany() {
  const file = (code: string, name = distributorFileLabel(code)) => ({ code, name });
  const shown = (entries: { code: string; name: string }[], codeOf = (entry: { code: string }) => entry.code) =>
    groupDistributorFiles(entries, codeOf).map((row) => (row.file ? `  ${row.file}` : row.entry.name));

  assert.deepEqual(
    shown([file("CP"), file("EG-BR"), file("EG"), file("PS"), file("EG-HOS"), file("POS"), file("NEW", "New Depot")]),
    ["Chimipharm", "EGD", "  Branch file", "  Hospital file", "Pharma Overseas", "  Purchasing sales file", "New Depot"],
    "the main file first, its other files under it, wherever they came in the list",
  );
  assert.deepEqual(shown([file("EG-BR"), file("EG-HOS")]), ["EGD (branch file)", "EGD (hospital file)"], "with no EGD row above them they keep the full name");
  assert.deepEqual(
    shown([file("EP"), file("EP-BK"), file("EP-BK-2", "EPDA Bulk 2")], (entry) => (entry.code === "EP-BK-2" ? "EP-BK" : entry.code)),
    ["EPDA", "  Bulk file", "  EPDA Bulk 2"],
    "a second template stands under its company with its own name",
  );
  assert.deepEqual(shown([]), []);
}

/** The closing's Comparison sheets: three Ibn Sina files and two EPDA files are two rows, and no total moves. */
function runComparisonCountsCompaniesOnce() {
  const area = { areaCode: "A1", regionCode: "CA" };
  const product = (distributorCode: string, productCode: string, units: number, value: number) =>
    ({ ...area, distributorCode, productCode, productName: productCode, units, value });
  const brick = (distributorCode: string, brickId: string, units: number, value: number) =>
    ({ ...area, brickId, distributorCode, units, value });
  const customer = (distributorCode: string, clientCode: string, clientName: string, units: number, value: number) =>
    ({ ...area, brickId: "B1", clientCode, clientName, distributorCode, units, value });
  const input: AssembleComparisonInput = {
    brickRows: [brick("IS", "B1", 1, 10), brick("IS-S", "B1", 2, 20), brick("IS-L", "B2", 3, 30), brick("EP-BK", "B1", 4, 40), brick("EP-PHS", "B1", 5, 50)],
    customerRows: [
      customer("IS", "100", "Shop", 1, 10), customer("IS-S", "100", "Shop", 2, 20), customer("IS-L", "200", "Other shop", 3, 30),
      // The same number in EPDA's two files is two shops.
      customer("EP-BK", "7", "Depot", 4, 40), customer("EP-PHS", "7", "Pharmacy", 5, 50),
    ],
    distProductRows: [product("IS", "P1", 1, 10), product("IS-S", "P1", 2, 20), product("IS-L", "P2", 3, 30), product("EP-BK", "P1", 4, 40), product("EP-PHS", "P1", 5, 50)],
    line: "Pedia",
    maps: {
      areaName: new Map([["A1", "Heliopolis"]]), areaRegion: new Map([["A1", "CA"]]),
      distributorName: new Map([["IS", "Ibn sina"], ["IS-S", "Ibn Sina-Sato"]]), regionName: new Map([["CA", "Cairo"]]),
    },
    masterAreas: [{ areaCode: "A1", areaName: "Heliopolis", regionCode: "CA" }],
    masterBricks: [{ areaCode: "A1", brickId: "B1", brickName: "Brick 1", regionCode: "CA" }],
    period: "2026-11",
  };
  const comparison = assembleComparison(input);

  assert.deepEqual(comparison.distributors, [{ code: "EP", name: "EPDA" }, { code: "IS", name: "Ibn Sina" }]);
  assert.deepEqual(
    comparison.byDistributor.map((row) => [row.distributorName, row.units, row.value, row.productCount, row.brickCount, row.customerCount]),
    [["EPDA", 9, 90, 1, 1, 2], ["Ibn Sina", 6, 60, 2, 2, 2]],
    "one row a company, its files added, and a shop two of them sell to counted once",
  );
  assert.equal(comparison.national.value, 150, "the total is what the files add up to");
  assert.equal(comparison.national.units, 15);
  assert.equal(comparison.national.customerCount, 5, "the closing's own customer total is the one it always printed");
  for (const row of comparison.byDistributor) {
    assert.equal(
      comparison.data.customers.filter((one) => one.companyCode === row.distributorCode).reduce((sum, one) => sum + one.countsOnce, 0), row.customerCount,
      "the workbook's formula for a company sums this column",
    );
  }
  assert.equal(comparison.data.customers.length, 5, "the raw rows stay one to a file");
  assert.equal(comparison.data.customers[1]?.distributorName, "Ibn Sina (Sato file)");
  assert.equal(comparison.whiteSpace.singleDistributorAreas.length, 0, "Ibn Sina and EPDA both sell there");

  runBranchTests();
  runDirectNeverLeadsTests();
}

/** Ibn Sina's files share one branch list, so a branch is the company's too: once on the board, once in the filter. */
function runBranchTests() {
  const file = (distributorCode: string, productCode: string, units: number, more: Partial<WeeklyStockSourceRow> = {}): WeeklyStockSourceRow => ({
    distributorCode, distributorName: distributorCode, regionCode: "UE", regionName: "Upper Egypt", areaCode: "UE4",
    branchCode: "A2", branchName: "Assiut 2", productCode, productName: productCode, line: "Pedia",
    cycleMonth: "2026-12-01", weekNumber: 1, weekStart: "2026-12-05", netUnits: units, stockUnits: units, factoryPrice: 10, ...more,
  });
  const rows = [file("IS", "P1", 1), file("IS-S", "P2", 2, { regionCode: "CA", regionName: "Cairo", areaCode: null }), file("IS-L", "P3", 3), file("EG", "P1", 4)];
  const areaNames = new Map([["UE4", "Assuit 2"]]);

  const stock = buildWeeklyStockView(rows, areaNames, {});
  assert.deepEqual(
    stock.depots.map((branch) => [branch.code, branch.name, branch.parentName, branch.stockValue, branch.productCount]),
    [["IS|A2", "Assiut 2", "Cairo, Upper Egypt", 60, 3], ["EG|A2", "Assiut 2", "Upper Egypt", 40, 1]],
    "one row for Ibn Sina's branch, its files added, under both regions its files give it; EGD's branch A2 is another branch",
  );
  assert.equal(stock.kpis.depotCount, 2, "and counted once");
  assert.deepEqual(stock.cells.map((cell) => cell.distributorName).sort(), ["EGD", "Ibn Sina", "Ibn Sina", "Ibn Sina"], "a stock row says the company, never the file");
  const picked = buildWeeklyStockView(rows, areaNames, { branchKeys: ["IS|A2"] });
  assert.equal(picked.kpis.stockValue, 60, "picking the branch brings all of its files");
  assert.equal(buildWeeklyStockView(rows, areaNames, { branchKeys: ["IS-S|A2"] }).kpis.stockValue, 60, "and so does a choice kept from before");

  const sales = (row: WeeklyStockSourceRow): WeeklySalesDetailSourceRow => ({
    ...row, batchId: row.distributorCode, salesValue: row.netUnits * 10, salesUnits: row.netUnits, basis: "whole",
  } as unknown as WeeklySalesDetailSourceRow);
  const detail = buildWeeklySalesDepotDetail({ audience: "manager", rows: rows.map(sales), areaNames, uploads: [] } as unknown as Parameters<typeof buildWeeklySalesDepotDetail>[0]);
  assert.deepEqual(
    detail.depots.map((branch) => [branch.name, branch.parentName, branch.value]),
    [["Assiut 2", "Cairo, Upper Egypt · Ibn Sina", 60], ["Assiut 2", "Upper Egypt · EGD", 40]],
  );
  assert.equal(detail.kpis.value, 100, "the total is what the files add up to");
}

/** A month whose only sales are our own direct orders has no distributor on top of it. */
function runDirectNeverLeadsTests() {
  const row = (code: string, label: string, share: number) => ({ code, label, share, regions: 2, areas: 3, products: 4, value: share * 100, units: 1 });
  const lead = (byDistributor: ReturnType<typeof row>[]) =>
    buildInsights({
      byDistributor, byRegion: [], byArea: [], byProduct: [], customerTop10Share: 0, incompleteReason: [], singleRegion: false,
      summary: { directShare: 0, totalAreas: 0, areasReached: 0 },
    } as unknown as Parameters<typeof buildInsights>[0]).filter((insight) => insight.text.includes("leads distribution")).map((insight) => insight.text);
  assert.deepEqual(lead([row("DIRECTREQ", "Direct (Company)", 1)]), [], "Direct alone: nobody leads distribution");
  assert.match(lead([row("DIRECTREQ", "Direct (Company)", 0.6), row("IS", "Ibn Sina", 0.4)])[0] ?? "", /^Ibn Sina leads distribution/);
}
