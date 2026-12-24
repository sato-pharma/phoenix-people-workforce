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
} from "@/lib/sales/distributor-company";
import { assembleComparison, type AssembleComparisonInput } from "@/lib/sales/monthly-closing-comparison";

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

  runComparisonCountsCompaniesOnce();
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
}
