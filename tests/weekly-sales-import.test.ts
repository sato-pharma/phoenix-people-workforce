import assert from "node:assert/strict";

import ExcelJS from "exceljs";

import type { SalesReferenceData } from "../src/lib/sales/monthly-distributor-import.ts";
import { weeklyContractByCode } from "../src/lib/sales/weekly/column-contract.ts";
import {
  WEEKLY_DISTRIBUTORS,
  weeklyChecklistDistributors,
  weeklyChecklistWeeks,
  weeklyDistributorOptions,
} from "../src/lib/sales/weekly/distributors.ts";
// Imported as a namespace on purpose: the guard below asserts that a deleted export has NOT come
// back, and a named import of a missing binding would fail to load rather than fail an assertion.
import * as weeklyTemplates from "../src/lib/sales/weekly/templates.ts";
import { weeklyBranchMapDistributors } from "../src/lib/sales/weekly/templates.ts";
import type { WeeklyBranchRegionIndex } from "../src/lib/sales/weekly/branch-region-map.ts";
import { normalizeCode, normalizeKey } from "../src/lib/sales/weekly/mapping-normalize.ts";
import { parseWeeklyWorkbookBuffer } from "../src/lib/sales/weekly/parser.ts";
import {
  accumulateBatchHeaderDelta,
  type WeeklyBatchHeaderDelta,
  type WeeklyProductAliasIndex,
} from "../src/lib/sales/weekly/product-aliases.ts";

// ── synthetic master ─────────────────────────────────────────────────────────────────────────
// KNOWN factory_price + line so we can prove value = netQty * factory_price (NOT the sheet value).
const PRICES: Record<string, number> = { SA001: 10, RO001: 20, IV001: 5, SS001: 8 };
const LINES: Record<string, string> = { SA001: "CNS", RO001: "Anti infective", IV001: "Anti infective", SS001: "Anti infective" };

function references(overrides?: Partial<SalesReferenceData["products"][number]>[]): SalesReferenceData {
  const base = Object.keys(PRICES).map((productCode) => ({
    productCode,
    productName:
      productCode === "RO001"
        ? "ROYAFLOXACIN 500 TAB"
        : productCode === "IV001"
          ? "IVYRONC 100ML"
          : productCode === "SS001"
            ? "SATOSLIM 30 CAP"
            : "SAGINKGO 30 CAP",
    factoryPrice: PRICES[productCode],
    family: "",
    familyCode: "",
    line: LINES[productCode],
    source: "Sato",
  }));
  const products = overrides
    ? base.map((product) => {
        const override = overrides.find((o) => o.productCode === product.productCode);
        return override ? { ...product, ...override } : product;
      })
    : base;
  return {
    distributors: [
      { code: "EG", name: "EGD" },
      { code: "RM", name: "RAMCO" },
      { code: "IS", name: "Ibn Sina" },
      { code: "IS-S", name: "Ibn Sina Sato" },
      { code: "IS-L", name: "Ibn Sina Lacto" },
      { code: "PS", name: "Overseas" },
    ],
    products,
    regions: [
      ["CA", "Cairo"],
      ["GZ", "Giza"],
      ["UE", "Upper Egypt"],
      ["D1", "Delta (1)"],
    ].map(([regionCode, regionName]) => ({ areaCode: `${regionCode}1`, areaName: regionName, regionCode, regionName })),
  };
}

// ── stubbed mapping indexes ────────────────────────────────────────────────────────────────────

function aliasIndex(distributor: string, codeMap: Record<string, string>, nameMap: Record<string, string> = {}): WeeklyProductAliasIndex {
  const byCode = new Map<string, string>();
  for (const [alias, product] of Object.entries(codeMap)) byCode.set(normalizeCode(alias), product);
  const byName = new Map<string, string>();
  for (const [alias, product] of Object.entries(nameMap)) byName.set(normalizeKey(alias), product);
  const index: WeeklyProductAliasIndex = new Map();
  index.set(distributor.toUpperCase(), { byCode, byName });
  return index;
}

// areaCode mirrors WeeklyBranchRegionEntry: null = the branch is region-only (the default).
type BranchEntry = { regionCode: string; regionName: string; areaCode: string | null; excluded: boolean };

function branchIndex(input: {
  branches?: { key: string; fileType: "sales" | "stock" | "any"; region: string; area?: string; excluded?: boolean }[];
  columns?: { colIndex: number; region: string; headerRaw: string; area?: string; excluded?: boolean }[];
}): WeeklyBranchRegionIndex {
  const REGION_NAMES: Record<string, string> = { CA: "Cairo", GZ: "Giza", UE: "Upper Egypt", D1: "Delta (1)" };
  const byBranch = new Map<string, BranchEntry>();
  for (const branch of input.branches ?? []) {
    byBranch.set(`${branch.fileType}|${normalizeKey(branch.key)}`, {
      regionCode: branch.excluded ? "" : branch.region,
      regionName: branch.excluded ? "" : REGION_NAMES[branch.region] ?? branch.region,
      areaCode: branch.excluded ? null : branch.area ?? null,
      excluded: Boolean(branch.excluded),
    });
  }
  const byColumnIndex = new Map<number, BranchEntry & { headerRaw: string }>();
  for (const column of input.columns ?? []) {
    byColumnIndex.set(column.colIndex, {
      regionCode: column.excluded ? "" : column.region,
      regionName: column.excluded ? "" : REGION_NAMES[column.region] ?? column.region,
      areaCode: column.excluded ? null : column.area ?? null,
      excluded: Boolean(column.excluded),
      headerRaw: column.headerRaw,
    });
  }
  return { byBranch, byColumnIndex, bySoftName: new Map() };
}

const round2 = (value: number) => Number(value.toFixed(2));

async function bufferOf(build: (wb: ExcelJS.Workbook) => void): Promise<ExcelJS.Buffer> {
  const wb = new ExcelJS.Workbook();
  build(wb);
  return wb.xlsx.writeBuffer();
}

// ── EG (EGD) synthetic combined workbook ─────────────────────────────────────────────────────
async function egWorkbook(opts?: { multiDate?: boolean }): Promise<ExcelJS.Buffer> {
  return bufferOf((wb) => {
    const sales = wb.addWorksheet("Branches Sales");
    const salesHeader = new Array(30).fill("");
    salesHeader[3] = "INVOICE_DATE"; // col4
    salesHeader[4] = "ITEM_CODE"; // col5
    salesHeader[5] = "ITEM_NAME"; // col6
    salesHeader[12] = "QTY_INVOICE"; // col13
    salesHeader[28] = "BRANCH_CODE"; // col29
    salesHeader[29] = "BRANCH_NAME"; // col30
    sales.addRow(salesHeader);
    const mkSalesRow = (date: Date, code: string, name: string, branchCode: string, branchName: string, qty: number) => {
      const r = new Array(30).fill("");
      r[3] = date;
      r[4] = code;
      r[5] = name;
      r[12] = qty;
      r[28] = branchCode;
      r[29] = branchName;
      return r;
    };
    const d1 = new Date(Date.UTC(2026, 5, 1));
    const d2 = new Date(Date.UTC(2026, 5, 8));
    sales.addRow(mkSalesRow(d1, "EG-SAG", "SAGINKGO", "B01", "Cairo Branch", 10));
    sales.addRow(mkSalesRow(opts?.multiDate ? d2 : d1, "EG-ROY", "ROYAFLOXACIN", "B02", "Giza Branch", 6));

    const returns = wb.addWorksheet("Branch Sales Return");
    const retHeader = new Array(30).fill("");
    retHeader[3] = "INVOICE_DATE";
    retHeader[4] = "ITEM_CODE";
    retHeader[5] = "ITEM_NAME";
    retHeader[13] = "RETURN_QTY"; // col14
    retHeader[28] = "BRANCH_CODE";
    retHeader[29] = "BRANCH_NAME";
    returns.addRow(retHeader);
    const mkRetRow = (code: string, branchCode: string, branchName: string, qtyNeg: number) => {
      const r = new Array(30).fill("");
      r[3] = d1;
      r[4] = code;
      r[5] = "SAGINKGO";
      r[13] = qtyNeg; // negative in the file
      r[28] = branchCode;
      r[29] = branchName;
      return r;
    };
    returns.addRow(mkRetRow("EG-SAG", "B01", "Cairo Branch", -2)); // returns 2 against Cairo SAGINKGO

    // Stock should ONLY come from Current Stock Branches.
    const stock = wb.addWorksheet("Current Stock Branches");
    const stockHeader = new Array(14).fill("");
    stockHeader[0] = "ITEM_CODE"; // col1
    stockHeader[1] = "ITEM_NAME_ENG"; // col2
    stockHeader[2] = "ITEM_STOCK"; // col3
    stockHeader[12] = "COMPANY_ENTITY_CODE"; // col13
    stockHeader[13] = "COMPANY_ENTITY_NAME"; // col14
    stock.addRow(stockHeader);
    const mkStockRow = (code: string, entityCode: string, entityName: string, qty: number) => {
      const r = new Array(14).fill("");
      r[0] = code;
      r[1] = "SAGINKGO";
      r[2] = qty;
      r[12] = entityCode;
      r[13] = entityName;
      return r;
    };
    stock.addRow(mkStockRow("EG-SAG", "B01", "Cairo Branch", 30));
    stock.addRow(mkStockRow("EG-SAG", "B01", "Cairo Branch", 20)); // summed → 50 for (EG-SAG, B01)

    // These sheets MUST be ignored.
    const pharmacy = wb.addWorksheet("Current Stock Pharmacy");
    pharmacy.addRow(["ITEM_CODE", "x", "ITEM_STOCK"]);
    pharmacy.addRow(["EG-SAG", "x", 9999]);
    wb.addWorksheet("Transfer").addRow(["ignore"]);
    wb.addWorksheet("Transfer Return").addRow(["ignore"]);
  });
}

// ── RM (RAMCO) synthetic combined workbook ─────────────────────────────────────────────────────
async function rmWorkbook(opts?: { multiDate?: boolean; divergentNet?: boolean }): Promise<ExcelJS.Buffer> {
  return bufferOf((wb) => {
    const sales = wb.addWorksheet("SALES");
    sales.addRow(["RAMCO Weekly Sales"]); // row 1 merged title
    const header = new Array(24).fill("");
    header[1] = "فرع"; // col2 branch
    header[8] = "ك.صنف"; // col9 item code
    header[9] = "صنف"; // col10 item name
    header[10] = "بيع"; // col11 gross
    header[12] = "مرتجع بيع"; // col13 return
    header[14] = "صافى كمية"; // col15 net
    header[23] = "تاريخ"; // col24 date
    sales.addRow(header);
    const d1 = new Date(Date.UTC(2026, 5, 1));
    const d2 = new Date(Date.UTC(2026, 5, 8));
    const mkRow = (date: Date, code: string, branch: string, gross: number, ret: number, netOverride?: number) => {
      const r = new Array(24).fill("");
      r[1] = branch;
      r[8] = code;
      r[9] = "SAGINKGO";
      r[10] = gross;
      r[12] = ret; // negative
      r[14] = netOverride ?? gross + ret; // net (col15) — authoritative; may diverge from gross+ret
      r[23] = date;
      return r;
    };
    // divergentNet → col15 carries an adjustment NOT reflected in بيع/مرتجع (gross 12, ret -2 would
    // imply net 10, but col15 says 9). The parser must honor col15, not recompute 12 − 2.
    sales.addRow(mkRow(d1, "RM-SAG", "Cairo Branch", 12, -2, opts?.divergentNet ? 9 : undefined)); // net 10 (or 9)
    sales.addRow(mkRow(opts?.multiDate ? d2 : d1, "RM-ROY", "Giza Branch", 5, 0)); // net 5

    const stock = wb.addWorksheet("STOCK");
    stock.addRow(["RAMCO Stock"]);
    // Row 2: wide header — cols 6-18 are branch totals (stripped of "إجمالى " prefix in the adapter).
    // We test with two branch columns matching the SALES branch names so the aggKey joins correctly.
    const stockHeader = new Array(35).fill("");
    stockHeader[3] = "كود"; // col4 product code
    stockHeader[4] = "إسم الصنف"; // col5 product name
    stockHeader[5] = "إجمالى Cairo Branch"; // col6 — adapter strips prefix → "Cairo Branch"
    stockHeader[6] = "إجمالى Giza Branch"; // col7 — adapter strips prefix → "Giza Branch"
    stockHeader[34] = "الإجمالى"; // col35 grand total (no longer read by adapter)
    stock.addRow(stockHeader);
    const mkStock = (code: string, cairoQty: number, gizaQty: number) => {
      const r = new Array(35).fill("");
      r[3] = code;
      r[4] = "SAGINKGO";
      r[5] = cairoQty; // col6
      r[6] = gizaQty; // col7
      r[34] = cairoQty + gizaQty; // col35 grand total (ignored by adapter now)
      return r;
    };
    stock.addRow(mkStock("RM-SAG", 40, 0)); // 40 units in Cairo Branch, 0 in Giza
  });
}

// ── IS-S (Ibn Sina Sato) single sheet ───────────────────────────────────────────────────────────
async function issWorkbook(): Promise<ExcelJS.Buffer> {
  return bufferOf((wb) => {
    const sheet = wb.addWorksheet("SalesAndStockReport2_DataHub");
    sheet.addRow(["Weekly Sales and Stock"]); // title row 1
    const header = new Array(10).fill("");
    header[0] = "Date"; // col1
    header[3] = "Item Code"; // col4
    header[4] = "Item name"; // col5
    header[5] = "Branch Code"; // col6
    header[6] = "Branch Name"; // col7
    header[7] = "Stock"; // col8
    header[9] = "Sales Quantity"; // col10
    sheet.addRow(header);
    const d = new Date(Date.UTC(2026, 5, 6));
    const mkRow = (code: string, branchCode: string, branchName: string, stock: number, signedSales: number) => {
      const r = new Array(10).fill("");
      r[0] = d;
      r[3] = code;
      r[4] = "SAGINKGO";
      r[5] = branchCode;
      r[6] = branchName;
      r[7] = stock;
      r[9] = signedSales;
      return r;
    };
    sheet.addRow(mkRow("ISS-SAG", "B01", "Cairo Branch", 30, 10)); // sale 10
    sheet.addRow(mkRow("ISS-SAG", "B01", "Cairo Branch", 0, -3)); // inline return 3
    sheet.addRow(new Array(10).fill("")); // footer / blank row → skipped
  });
}

// ── IS-L (Ibn Sina Lacto) single sheet — the same export for supplier LACTO MISR EG ─────────────
// Shaped on the real Weekly_Sales_And_Stock_For_LACTO_MISR_EG20261011120032.xlsx: 13 columns, title
// row 1, header row 2, and — unlike the Sato export's blank footer — a TOTALS row whose figures sit
// in the same quantity columns the data rows use. `driftFooter` moves the stated sales total off the
// rows so the advisory path is exercised too.
async function islWorkbook(opts?: { driftFooter?: boolean }): Promise<ExcelJS.Buffer> {
  return bufferOf((wb) => {
    const sheet = wb.addWorksheet("SalesAndStockReport2_DataHub");
    sheet.addRow(["Weekly Sales And Stock For LACTO MISR EG Sales and Stock"]); // title row 1
    sheet.addRow([
      "Date",
      "Supplier Code",
      "Supplier Name",
      "Item Code",
      "Item name",
      "Branch Code",
      "Branch Name",
      "Stock",
      "Stock Value",
      "Sales Quantity",
      "Free Unit",
      "Sales Value",
      "Total Sales",
    ]);
    const d = new Date(Date.UTC(2026, 9, 11)); // 2026-10-11, the real export's single Date
    const mkRow = (stock: number, stockValue: number, signedSales: number, salesValue: number) => {
      const r = new Array(13).fill("");
      r[0] = d;
      r[1] = "111399";
      r[2] = "LACTO MISR EG";
      r[3] = "684795";
      r[4] = "LACTO 1 ADVANCED 400 GM";
      r[5] = "B01";
      r[6] = "Cairo Branch";
      r[7] = stock;
      r[8] = stockValue;
      r[9] = signedSales;
      r[10] = 0; // Free Unit — never counted as a sale
      r[11] = salesValue;
      r[12] = signedSales; // "Total Sales" repeats the QUANTITY, not money
      return r;
    };
    sheet.addRow(mkRow(30, 6277, 10, 2970)); // sale 10
    sheet.addRow(mkRow(0, 0, -3, -891)); // inline return 3
    // Footer: blank Date/Supplier/Item/Branch, totals in the value columns. Signed sales total = 7.
    const footer = new Array(13).fill("");
    footer[7] = 30; // Stock total
    footer[8] = 6277; // Stock Value total (not read)
    footer[9] = opts?.driftFooter ? 9 : 7; // Sales Quantity total
    footer[10] = 0;
    footer[11] = 2079; // Sales Value total (not read — weekly re-prices at factory price)
    footer[12] = opts?.driftFooter ? 9 : 7;
    sheet.addRow(footer);
  });
}

// ── IS (Ibn Sina ISP) single sheet, no Date ──────────────────────────────────────────────────────
async function isWorkbook(): Promise<ExcelJS.Buffer> {
  return bufferOf((wb) => {
    const sheet = wb.addWorksheet("Sheet2");
    const header = new Array(10).fill("");
    header[2] = "Item Code"; // col3
    header[3] = "Item name"; // col4
    header[4] = "Branch Code"; // col5
    header[5] = "Branch Name"; // col6
    header[6] = "Stock"; // col7
    header[8] = "Sales Quantity"; // col9
    header[9] = "Free Unit"; // col10 — read but never priced
    sheet.addRow(header);
    const mkRow = (code: string, branchCode: string, branchName: string, stock: number, signedSales: number, free: number) => {
      const r = new Array(10).fill("");
      r[2] = code;
      r[3] = "SAGINKGO";
      r[4] = branchCode;
      r[5] = branchName;
      r[6] = stock;
      r[8] = signedSales;
      r[9] = free;
      return r;
    };
    sheet.addRow(mkRow("IS-SAG", "B01", "Cairo Branch", 25, 8, 5)); // sale 8, free 5 (ignored)
  });
}

// ── PS (Overseas) two matrix files ──────────────────────────────────────────────────────────────
async function psSalesWorkbook(opts?: { driftTotal?: boolean; total?: number | "" }): Promise<ExcelJS.Buffer> {
  return bufferOf((wb) => {
    const sheet = wb.addWorksheet("Data");
    const header = new Array(121).fill("");
    header[2] = "Mat. Code"; // col3
    header[3] = "Mat. Desc."; // col4
    header[4] = "Retail Cairo  _ك"; // col5 (outlet) — verbatim w/ double space + _ك
    header[5] = "Super KA Delta_ك"; // col6 (outlet)
    header[118] = "Total Qty."; // col119
    header[119] = "Bonus Qty."; // col120
    header[120] = "Total Val."; // col121
    sheet.addRow(header);
    const r = new Array(121).fill("");
    r[2] = "PS-SAG";
    r[3] = "SAGINKGO";
    r[4] = 5; // Retail Cairo net
    r[5] = 3; // Super KA Delta net
    r[118] = opts?.total ?? (opts?.driftTotal ? 10 : 8); // Total Qty: 10 → +2 unallocated; 8 → reconciled exactly
    r[119] = 99; // bonus (ignored)
    r[120] = 99999; // total val (ignored)
    sheet.addRow(r);
  });
}

async function psStockWorkbook(opts?: { driftHeader?: boolean }): Promise<ExcelJS.Buffer> {
  return bufferOf((wb) => {
    const sheet = wb.addWorksheet("Data");
    const header = new Array(85).fill("");
    header[2] = "Mat. Code"; // col3
    header[3] = "Mat. Desc."; // col4
    header[4] = "Total val."; // col5
    header[5] = "Total Qty."; // col6
    header[6] = opts?.driftHeader ? "Some OTHER Warehouse" : "Cairo Warehouse"; // col7 location
    sheet.addRow(header);
    const r = new Array(85).fill("");
    r[2] = "PS-SAG";
    r[3] = "SAGINKGO";
    r[4] = 0;
    r[5] = 0;
    r[6] = 40; // stock units at col7
    sheet.addRow(r);
  });
}

// ── SF (Sofico) synthetic workbook ──────────────────────────────────────────────────────────────
// Sofico's columns are located BY HEADER NAME, because the real export moves them between months.
// The two generations below therefore put the SAME fields at DIFFERENT positions on purpose, and
// must parse to identical fact rows — that is the property under test, not any one layout.
// Both mirror real files: the return quantity is stored NEGATIVE, and the net of record is the
// `qty` / `net qty` column, which is column 2 in every real Sofico export.
// There is deliberately no "NET SALES" column: no Sofico file has ever carried one.
// No date column — always requires periodDate.
type SfGeneration = "2026" | "2025";
const SF_LAYOUTS: Record<SfGeneration, { width: number; at: Record<string, number>; header: Record<number, string> }> = {
  // Jan 2026 → Jun 2026 exports: ITEMIDE / ITEMNAME / SITE / SITENAME / SOLDQTY / RETURNQTY.
  "2026": {
    width: 40,
    at: { branchCode: 13, branchName: 15, itemCode: 16, itemName: 5, net: 2, ret: 35, sold: 34 },
    header: { 2: "qty", 5: "ITEMNAME", 10: "TOTALVALUE", 13: "SITE", 15: "SITENAME", 16: "ITEMIDE", 20: "CUSTOMERCODE", 24: "ORDERCUSTOMERGROUP", 34: "SOLDQTY", 35: "RETURNQTY" },
  },
  // 2025 exports: ItemID / ItemName / InventSiteID / statename / SalesQty / ReturnQty.
  "2025": {
    width: 28,
    at: { branchCode: 12, branchName: 18, itemCode: 13, itemName: 5, net: 2, ret: 25, sold: 24 },
    header: { 2: "net qty", 5: "ItemName", 12: "InventSiteID", 13: "ItemID", 17: "State", 18: "statename", 23: "LINEAMOUNT", 24: "SalesQty", 25: "ReturnQty" },
  },
};
async function sfWorkbook(opts?: {
  hasReturn?: boolean;
  generation?: SfGeneration;
  renameNetColumn?: string;
  bothGenerations?: boolean;
  corruptSplit?: boolean;
}): Promise<ExcelJS.Buffer> {
  const layout = SF_LAYOUTS[opts?.generation ?? "2026"];
  return bufferOf((wb) => {
    const sheet = wb.addWorksheet("Sheet1");
    const header = new Array(layout.width).fill("");
    for (const [col, text] of Object.entries(layout.header)) header[Number(col) - 1] = text;
    // Lets a test prove the import blocks rather than guesses when Sofico renames a column.
    if (opts?.renameNetColumn) header[layout.at.net - 1] = opts.renameNetColumn;
    // Two of the 33 real files carry BOTH generations' quantity headers, the older pair left blank.
    // Put that pair EARLIER than the populated one, which is what makes first-match-wins pick wrong.
    if (opts?.bothGenerations) {
      header[21] = "SalesQty";
      header[22] = "ReturnQty";
    }
    sheet.addRow(header);
    const mkRow = (branchId: string, branchName: string, itemCode: string, sold: number, returned: number) => {
      const r = new Array(layout.width).fill("");
      r[layout.at.itemCode - 1] = itemCode;
      r[layout.at.itemName - 1] = "SAGINKGO";
      r[layout.at.branchCode - 1] = branchId;
      r[layout.at.branchName - 1] = branchName;
      r[layout.at.sold - 1] = sold;
      r[layout.at.ret - 1] = -returned; // stored NEGATIVE, exactly as the real files do
      r[layout.at.net - 1] = sold - returned;
      // Money and codes sit among the quantities in the real export — a position-matched import
      // reads these as units, so they carry values that would be unmistakable if it ever did.
      if (layout.header[10] === "TOTALVALUE") r[9] = 78.947;
      if (layout.header[20] === "CUSTOMERCODE") r[19] = "1500039701";
      if (layout.header[24] === "ORDERCUSTOMERGROUP") r[23] = "01";
      if (layout.header[23] === "LINEAMOUNT") r[22] = 315.8;
      // What a header row shifted against its data actually looks like in one real March copy: a
      // date sitting under SOLDQTY and a street address under the return column.
      if (opts?.corruptSplit) {
        r[layout.at.sold - 1] = "31.03.2026";
        r[layout.at.ret - 1] = "القومية ش. عبد العظيم فراج";
      }
      return r;
    };
    // Two rows for branch "2" (Giza) — must aggregate to one fact row (net 3 + 5 = 8).
    sheet.addRow(mkRow("2", "Giza", "SF-SAG", 3, 0));
    sheet.addRow(mkRow("2", "Giza", "SF-SAG", 5, 0));
    if (opts?.hasReturn) {
      // Branch "11" (Alexandria) with a return: sold 10, returned 2, so the stated net is 8.
      sheet.addRow(mkRow("11", "Alexandria", "SF-SAG", 10, 2));
    } else {
      sheet.addRow(mkRow("11", "Alexandria", "SF-SAG", 6, 0));
    }
  });
}

// ── Direct (company) channel — hand-coded sheet, headers located BY NAME (deliberately shuffled
// column order below, to prove the adapter does not assume any fixed position) ───────────────────
type DirectRow = {
  distrubId: string;
  regionId: string;
  productId: string;
  productName?: string;
  qty: number;
  date: Date;
  value: number;
  pharmacyName?: string;
};

async function directWorkbook(rows: DirectRow[]): Promise<ExcelJS.Buffer> {
  return bufferOf((wb) => {
    const sheet = wb.addWorksheet("Direct Orders");
    // Deliberately out-of-order vs. the monthly template's field-object order.
    sheet.addRow(["Pharmacy Name", "Distrub ID", "Region ID", "Product ID", "Product", "Qty", "Invoice Date", "Value"]);
    for (const row of rows) {
      sheet.addRow([
        row.pharmacyName ?? "",
        row.distrubId,
        row.regionId,
        row.productId,
        row.productName ?? "",
        row.qty,
        row.date,
        row.value,
      ]);
    }
  });
}

async function directWorkbookMissingColumn(): Promise<ExcelJS.Buffer> {
  return bufferOf((wb) => {
    const sheet = wb.addWorksheet("Direct Orders");
    // No "Region ID" header at all.
    sheet.addRow(["Pharmacy Name", "Distrub ID", "Product ID", "Qty", "Invoice Date", "Value"]);
    sheet.addRow(["Cairo Pharmacy A", "Direct", "SS001", 10, new Date(Date.UTC(2026, 5, 1)), 500]);
  });
}

// ── contract override builder: a minimal EG sales-only workbook with the sales qty at an arbitrary col ──
async function egQtyAtWorkbook(qtyCol1Based: number): Promise<ExcelJS.Buffer> {
  return bufferOf((wb) => {
    const sales = wb.addWorksheet("Branches Sales");
    const header = new Array(Math.max(30, qtyCol1Based)).fill("");
    header[3] = "INVOICE_DATE"; // col4
    header[4] = "ITEM_CODE"; // col5
    header[5] = "ITEM_NAME"; // col6
    header[qtyCol1Based - 1] = "QTY";
    header[28] = "BRANCH_CODE"; // col29
    header[29] = "BRANCH_NAME"; // col30
    sales.addRow(header);
    const r = new Array(Math.max(30, qtyCol1Based)).fill("");
    r[3] = new Date(Date.UTC(2026, 5, 1));
    r[4] = "EG-SAG";
    r[5] = "SAGINKGO";
    r[qtyCol1Based - 1] = 10; // sales qty lives at the requested column only
    r[28] = "B01";
    r[29] = "Cairo Branch";
    sales.addRow(r);
  });
}

export async function runWeeklySalesImportTests() {
  // ════════════ contract-driven column override (Phase 6B) ════════════
  // Proves the resolved contract DRIVES parsing: with the code contract (salesQty=col13) a file whose qty
  // sits at col15 reads 0; supplying an override that moves salesQty→col15 makes the same file read 10.
  {
    const branch = branchIndex({ branches: [{ key: "B01", fileType: "sales", region: "CA" }] });
    const aliases = aliasIndex("EG", { "EG-SAG": "SA001" });

    const def = await parseWeeklyWorkbookBuffer({
      buffer: await egQtyAtWorkbook(15),
      distributorCode: "EG",
      distributorName: "EGD",
      fileName: "EG.xlsx",
      references: references(),
      aliasIndex: aliases,
      branchMapIndex: branch,
      periodDate: "2026-06-01",
    });
    assert.equal(def.ok, true, "EG override-baseline parses");
    if (def.ok) {
      const fact = def.rows.find((row) => row.productCode === "SA001");
      assert.equal(fact?.salesQty, 0, "default contract reads col13 (empty here) → 0");
    }

    const overridden = structuredClone(weeklyContractByCode("EG")!);
    const salesSheet = overridden.sheets.find((sheet) => sheet.role === "sales")!;
    salesSheet.fields.find((field) => field.field === "salesQty")!.columnIndex = 15;
    const ov = await parseWeeklyWorkbookBuffer({
      buffer: await egQtyAtWorkbook(15),
      distributorCode: "EG",
      distributorName: "EGD",
      fileName: "EG.xlsx",
      references: references(),
      aliasIndex: aliases,
      branchMapIndex: branch,
      periodDate: "2026-06-01",
      contract: overridden,
    });
    assert.equal(ov.ok, true, "EG override parses");
    if (ov.ok) {
      const fact = ov.rows.find((row) => row.productCode === "SA001");
      assert.equal(fact?.salesQty, 10, "override contract (salesQty→col15) reads 10");
      assert.equal(fact?.netQty, 10, "override net follows the moved column");
      assert.equal(fact?.salesValue, round2(10 * PRICES.SA001), "override value = net * factory_price");
    }
  }

  // ════════════ EG (EGD) ════════════
  {
    const branch = branchIndex({
      branches: [
        { key: "B01", fileType: "sales", region: "CA" },
        { key: "B02", fileType: "sales", region: "GZ" },
        { key: "B01", fileType: "stock", region: "CA" },
      ],
    });
    const aliases = aliasIndex("EG", { "EG-SAG": "SA001", "EG-ROY": "RO001" });

    // Multi-date → blocked without periodDate.
    const blocked = await parseWeeklyWorkbookBuffer({
      buffer: await egWorkbook({ multiDate: true }),
      distributorCode: "EG",
      distributorName: "EGD",
      fileName: "EGD.xlsx",
      references: references(),
      aliasIndex: aliases,
      branchMapIndex: branch,
    });
    assert.equal(blocked.ok, true, "EG parses");
    if (blocked.ok) assert.equal(blocked.result.status, "blocked", "EG multi-date blocks without periodDate");

    // Multi-date OK with periodDate.
    const eg = await parseWeeklyWorkbookBuffer({
      buffer: await egWorkbook({ multiDate: true }),
      distributorCode: "EG",
      distributorName: "EGD",
      fileName: "EGD.xlsx",
      references: references(),
      aliasIndex: aliases,
      branchMapIndex: branch,
      periodDate: "2026-06-01",
    });
    assert.equal(eg.ok, true);
    if (eg.ok) {
      assert.equal(eg.result.status, "validated", "EG validates with periodDate");
      assert.equal(eg.result.weekStart, "2026-06-01", "EG uses supplied periodDate");

      const cairo = eg.rows.find((row) => normalizeKey(row.branchCode) === normalizeKey("B01"));
      assert.ok(cairo, "EG Cairo fact row present");
      assert.equal(cairo?.salesQty, 10, "EG Cairo gross = 10");
      assert.equal(cairo?.returnQty, 2, "EG Cairo return = 2 (abs of -2)");
      assert.equal(cairo?.netQty, 8, "EG Cairo net = gross - return = 8");
      assert.equal(cairo?.salesValue, round2(8 * PRICES.SA001), "EG value = net * factory_price");
      assert.equal(cairo?.stockQty, 50, "EG stock summed from Current Stock Branches only (30+20)");
      assert.equal(cairo?.regionCode, "CA", "EG region is the MASTER region code");

      // Pharmacy stock (9999) must NOT leak in.
      assert.equal(eg.result.totals.stockQty, 50, "EG total stock excludes pharmacy/transfer sheets");
      // Totals carry Sales/Return/Net.
      assert.equal(eg.result.totals.salesQty, 16, "EG gross total = 10 + 6");
      assert.equal(eg.result.totals.returnQty, 2, "EG return total = 2");
      assert.equal(eg.result.totals.netQty, 14, "EG net total = 14");
    }
  }

  // ════════════ RM (RAMCO) ════════════
  {
    const branch = branchIndex({
      branches: [
        { key: "Cairo Branch", fileType: "sales", region: "CA" },
        { key: "Giza Branch", fileType: "sales", region: "GZ" },
      ],
    });
    const aliases = aliasIndex("RM", { "RM-SAG": "SA001", "RM-ROY": "RO001" });
    const rm = await parseWeeklyWorkbookBuffer({
      buffer: await rmWorkbook(),
      distributorCode: "RM",
      distributorName: "RAMCO",
      fileName: "RAMCO.xlsx",
      references: references(),
      aliasIndex: aliases,
      branchMapIndex: branch,
    });
    assert.equal(rm.ok, true, "RM parses");
    if (rm.ok) {
      assert.equal(rm.result.status, "validated", "RM single date validates (header row 2 handled)");
      assert.equal(rm.result.weekStart, "2026-06-01", "RM single sheet date auto-used");
      const cairo = rm.rows.find((row) => row.productCode === "SA001" && row.branchCode === "Cairo Branch");
      assert.ok(cairo, "RM Cairo fact present");
      assert.equal(cairo?.netQty, 10, "RM net from صافى كمية (gross 12 - return 2)");
      assert.equal(cairo?.salesQty, 12, "RM gross from بيع");
      assert.equal(cairo?.returnQty, 2, "RM return from مرتجع بيع");
      assert.equal(cairo?.salesValue, round2(10 * PRICES.SA001), "RM value = net * factory_price");
      // Stock is now per-branch: the adapter reads each branch column (6-18) from the STOCK sheet
      // header, strips the "إجمالى " prefix, and joins back on the same branch code used in SALES.
      // RM-SAG has 40 units in Cairo Branch — that stock merges into the Cairo sales fact row.
      const cairoFact = rm.rows.find((row) => row.productCode === "SA001" && row.branchCode === "Cairo Branch");
      assert.ok(cairoFact, "RM Cairo fact present after stock merge");
      assert.equal(cairoFact?.stockQty, 40, "RM stock per-branch: 40 units merged into Cairo fact");
      assert.equal(rm.result.totals.stockQty, 40, "RM stock total correct (per-branch, Giza qty=0 skipped)");

      // Per-branch stock means stock now shows in the branch and region breakdowns.
      const sagProduct = rm.result.byProduct.find((p) => p.productCode === "SA001");
      assert.ok(sagProduct, "RM byProduct has SA001");
      assert.equal(sagProduct?.stockQty, 40, "RM stock visible under the product");
      const cairoRegion = rm.result.byRegion.find((r) => r.regionCode === "CA");
      assert.ok(cairoRegion, "RM byRegion keeps Cairo");
      assert.equal(cairoRegion?.stockQty, 40, "RM stock visible in Cairo region");
      assert.ok(rm.result.byRegion.some((r) => r.regionCode === "GZ"), "RM byRegion keeps Giza");

      // No phantom empty/— region or branch rows.
      assert.equal(
        rm.result.byRegion.some((r) => !r.regionCode || r.regionCode === "—"),
        false,
        "RM byRegion has no phantom empty/— bucket",
      );
      assert.equal(
        rm.result.byBranch.some((b) => !b.branchCode || b.branchCode === "—"),
        false,
        "RM byBranch has no phantom empty/— bucket",
      );
    }

    // صافى كمية (col15) is AUTHORITATIVE: when it diverges from بيع − مرتجع, the parser must use
    // col15 (net 9), NOT recompute gross − return (which would say 10). Gross stays 12; return is
    // reconciled to 12 − 9 = 3 so (gross − return) == col15; value = 9 * price.
    const divergent = await parseWeeklyWorkbookBuffer({
      buffer: await rmWorkbook({ divergentNet: true }),
      distributorCode: "RM",
      distributorName: "RAMCO",
      fileName: "RAMCO.xlsx",
      references: references(),
      aliasIndex: aliases,
      branchMapIndex: branch,
    });
    assert.equal(divergent.ok, true, "RM divergent-net parses");
    if (divergent.ok) {
      assert.equal(divergent.result.status, "validated", "RM divergent-net validates");
      const cairo = divergent.rows.find((row) => row.productCode === "SA001" && row.branchCode === "Cairo Branch");
      assert.ok(cairo, "RM divergent Cairo fact present");
      assert.equal(cairo?.netQty, 9, "RM net honors صافى كمية (col15 = 9), not gross − return (10)");
      assert.equal(cairo?.salesQty, 12, "RM gross stays بيع (12)");
      assert.equal(cairo?.returnQty, 3, "RM return reconciled to gross − net = 12 − 9 = 3");
      assert.equal(cairo?.salesValue, round2(9 * PRICES.SA001), "RM value = authoritative net * factory_price");
      assert.equal(cairo?.rawRow.authoritativeNet, "true", "RM row flags authoritative net in audit");
      assert.equal(cairo?.rawRow.observedReturnQty, "2", "RM audit keeps the observed return (abs col13 = 2)");
    }
  }

  // ════════════ IS-S (Ibn Sina Sato) ════════════
  {
    const branch = branchIndex({ branches: [{ key: "B01", fileType: "sales", region: "CA" }, { key: "B01", fileType: "stock", region: "CA" }] });
    const aliases = aliasIndex("IS-S", { "ISS-SAG": "SA001" });
    const iss = await parseWeeklyWorkbookBuffer({
      buffer: await issWorkbook(),
      distributorCode: "IS-S",
      distributorName: "Ibn Sina Sato",
      fileName: "ISS.xlsx",
      references: references(),
      aliasIndex: aliases,
      branchMapIndex: branch,
    });
    assert.equal(iss.ok, true, "IS-S parses");
    if (iss.ok) {
      assert.equal(iss.result.status, "validated", "IS-S single auto date validates");
      assert.equal(iss.result.weekStart, "2026-06-06", "IS-S single Date auto-used");
      const fact = iss.rows.find((row) => row.productCode === "SA001");
      assert.ok(fact, "IS-S fact present");
      assert.equal(fact?.salesQty, 10, "IS-S gross = +10 line");
      assert.equal(fact?.returnQty, 3, "IS-S inline negative -3 becomes a return");
      assert.equal(fact?.netQty, 7, "IS-S net = 10 - 3");
      assert.equal(fact?.salesValue, round2(7 * PRICES.SA001), "IS-S value = net * factory_price");
      assert.equal(fact?.stockQty, 30, "IS-S stock captured");
      // Footer/blank row produced no extra fact row.
      assert.equal(iss.rows.length, 1, "IS-S footer row skipped (one fact row)");
    }
  }

  // ════════════ IS-L (Ibn Sina Lacto) ════════════
  // The third Ibn Sina feed (owner's ruling, 2026-10-13): one supplier workbook per feed, so IS-L
  // shares adaptISS with IS-S and must behave identically — auto date from column 1, signed sales,
  // footer skipped — while being its OWN distributor code so de-cumulation never mixes the cycles.
  {
    const branch = branchIndex({ branches: [{ key: "B01", fileType: "sales", region: "CA" }, { key: "B01", fileType: "stock", region: "CA" }] });
    const aliases = aliasIndex("IS-L", { "684795": "SA001" });
    const isl = await parseWeeklyWorkbookBuffer({
      buffer: await islWorkbook(),
      distributorCode: "IS-L",
      distributorName: "Ibn Sina Lacto",
      fileName: "Weekly_Sales_And_Stock_For_LACTO_MISR_EG.xlsx",
      references: references(),
      aliasIndex: aliases,
      branchMapIndex: branch,
    });
    assert.equal(isl.ok, true, "IS-L parses");
    if (isl.ok) {
      assert.equal(isl.result.status, "validated", "IS-L single auto date validates (no period picker)");
      assert.equal(isl.result.weekStart, "2026-10-11", "IS-L single Date auto-used");
      const fact = isl.rows.find((row) => row.productCode === "SA001");
      assert.ok(fact, "IS-L fact present");
      assert.equal(fact?.salesQty, 10, "IS-L gross = +10 line");
      assert.equal(fact?.returnQty, 3, "IS-L inline negative -3 becomes a return");
      assert.equal(fact?.netQty, 7, "IS-L net = 10 - 3");
      // The sheet's own Sales Value (2,970 / -891) is never read — weekly re-prices at factory price.
      assert.equal(fact?.salesValue, round2(7 * PRICES.SA001), "IS-L value = net * factory_price, not the sheet's money");
      assert.equal(fact?.stockQty, 30, "IS-L stock captured");
      assert.equal(isl.rows.length, 1, "IS-L totals footer row skipped (one fact row)");
      // The footer states both totals, so the import is cross-checked rather than trusted.
      const checks = isl.result.fileTotals?.checks ?? [];
      assert.equal(isl.result.fileTotals?.absence, null, "IS-L declares its own totals, so no absence note");
      assert.equal(checks.length, 2, "IS-L footer gives a sales-quantity and a stock check");
      assert.ok(
        checks.every((check) => check.status === "ok"),
        "IS-L footer totals reconcile against the rows the import read",
      );
      assert.ok(
        checks.every((check) => check.severity === "report"),
        "a footer gap reports, never blocks — the footer is the distributor's own arithmetic",
      );
    }

    // A footer that disagrees with its own rows advises, and still imports.
    const drifted = await parseWeeklyWorkbookBuffer({
      buffer: await islWorkbook({ driftFooter: true }),
      distributorCode: "IS-L",
      distributorName: "Ibn Sina Lacto",
      fileName: "Weekly_Sales_And_Stock_For_LACTO_MISR_EG.xlsx",
      references: references(),
      aliasIndex: aliases,
      branchMapIndex: branch,
    });
    assert.equal(drifted.ok, true, "IS-L parses with a drifted footer");
    if (drifted.ok) {
      assert.equal(drifted.result.status, "validated", "a footer gap does not block the batch");
      const sales = (drifted.result.fileTotals?.checks ?? []).find((check) => check.label.includes("Sales Quantity"));
      assert.equal(sales?.status, "mismatch", "the stated sales total (9) is flagged against the rows (7)");
      assert.equal(sales?.declared, 9, "the file's own figure is reported as stated");
      assert.equal(sales?.parsed, 7, "against the signed total the import actually read");
    }
  }

  // ════════════ IS (Ibn Sina ISP) ════════════
  {
    const branch = branchIndex({ branches: [{ key: "B01", fileType: "sales", region: "CA" }, { key: "B01", fileType: "stock", region: "CA" }] });
    const aliases = aliasIndex("IS", { "IS-SAG": "SA001" });

    // No date column → blocked without periodDate.
    const noDate = await parseWeeklyWorkbookBuffer({
      buffer: await isWorkbook(),
      distributorCode: "IS",
      distributorName: "Ibn Sina",
      fileName: "ISP.xlsx",
      references: references(),
      aliasIndex: aliases,
      branchMapIndex: branch,
    });
    assert.equal(noDate.ok, true, "IS parses");
    if (noDate.ok) assert.equal(noDate.result.status, "blocked", "IS with no date blocks without periodDate");

    const is = await parseWeeklyWorkbookBuffer({
      buffer: await isWorkbook(),
      distributorCode: "IS",
      distributorName: "Ibn Sina",
      fileName: "ISP.xlsx",
      references: references(),
      aliasIndex: aliases,
      branchMapIndex: branch,
      periodDate: "2026-06-06",
    });
    assert.equal(is.ok, true);
    if (is.ok) {
      assert.equal(is.result.status, "validated", "IS validates with periodDate");
      const fact = is.rows.find((row) => row.productCode === "SA001");
      assert.equal(fact?.salesQty, 8, "IS gross = 8");
      assert.equal(fact?.netQty, 8, "IS net = 8 (no returns)");
      // Free Unit (5) must NOT change value: value = 8 * price, not 13 * price.
      assert.equal(fact?.salesValue, round2(8 * PRICES.SA001), "IS Free Unit not priced");
      assert.notEqual(fact?.salesValue, round2(13 * PRICES.SA001), "IS Free Unit excluded from value");
    }
  }

  // ════════════ PS (Overseas) two-file ════════════
  {
    const branch = branchIndex({
      branches: [
        { key: "Retail Cairo  _ك", fileType: "sales", region: "CA" },
        { key: "Super KA Delta_ك", fileType: "sales", region: "D1" },
      ],
      columns: [{ colIndex: 7, region: "CA", headerRaw: "Cairo Warehouse" }],
    });
    const aliases = aliasIndex("PS", { "PS-SAG": "SA001" });

    // Missing one file → blocked.
    const missing = await parseWeeklyWorkbookBuffer({
      salesBuffer: await psSalesWorkbook(),
      distributorCode: "PS",
      distributorName: "Overseas",
      fileName: "PS.xlsx",
      references: references(),
      aliasIndex: aliases,
      branchMapIndex: branch,
      periodDate: "2026-06-06",
    });
    assert.equal(missing.ok, true, "PS parses with missing stock file");
    if (missing.ok) assert.equal(missing.result.status, "blocked", "PS blocks when one file is missing");

    // A zero or blank total over outlets that sold cancels nothing: the outlets stand and the uploader is
    // told (Lacto Advanced 1 and 2, week 4 of November 2026: 648 and 460 units read as zero).
    for (const total of [0, ""] as const) {
      const zeroTotal = await parseWeeklyWorkbookBuffer({
        salesBuffer: await psSalesWorkbook({ total }),
        stockBuffer: await psStockWorkbook(),
        distributorCode: "PS",
        distributorName: "Overseas",
        fileName: "PS.xlsx",
        references: references(),
        aliasIndex: aliases,
        branchMapIndex: branch,
        periodDate: "2026-06-06",
      });
      const what = total === "" ? "blank" : "zero";
      assert.equal(zeroTotal.ok, true);
      if (!zeroTotal.ok) continue;
      assert.equal(zeroTotal.result.status, "validated", `PS: a ${what} total is reported, never blocks the upload`);
      assert.equal(zeroTotal.rows.reduce((sum, row) => sum + row.netQty, 0), 8, `PS: a ${what} total keeps what the outlets sold`);
      assert.ok(!zeroTotal.rows.some((row) => row.branchCode === "UNALLOCATED_POS"), `PS: a ${what} total writes no cancelling line`);
      assert.ok(
        (zeroTotal.result.advisories ?? []).some((line) => line.includes('"Total Qty" for SAGINKGO') && line.includes("says 0") && line.includes("read 8")),
        `PS: the uploader is told the ${what} total disagrees with the outlets`,
      );
    }

    // Both files, Total Qty matches outlet sum exactly (no unallocated row).
    const exact = await parseWeeklyWorkbookBuffer({
      salesBuffer: await psSalesWorkbook({ driftTotal: false }),
      stockBuffer: await psStockWorkbook(),
      distributorCode: "PS",
      distributorName: "Overseas",
      fileName: "PS.xlsx",
      references: references(),
      aliasIndex: aliases,
      branchMapIndex: branch,
      periodDate: "2026-06-06",
    });
    assert.equal(exact.ok, true);
    if (exact.ok) {
      assert.equal(exact.result.status, "validated", "PS two-file validates");
      // PS preview shows NET only: returnQty 0, salesQty = net.
      for (const row of exact.rows) assert.equal(row.returnQty, 0, "PS rows carry no separate return");
      const cairo = exact.rows.find((row) => normalizeKey(row.branchCode) === normalizeKey("Retail Cairo  _ك"));
      assert.equal(cairo?.netQty, 5, "PS Retail Cairo outlet net = 5");
      assert.equal(cairo?.salesQty, 5, "PS salesQty mirrors net");
      assert.equal(cairo?.salesValue, round2(5 * PRICES.SA001), "PS value = net * factory_price");
      assert.equal(cairo?.regionCode, "CA", "PS outlet region from branch map (master code)");
      // Stock keyed by column index → region CA.
      const stockRow = exact.rows.find((row) => row.stockQty === 40);
      assert.ok(stockRow, "PS stock row present");
      assert.equal(stockRow?.regionCode, "CA", "PS stock region resolved by column index");
      assert.notEqual(exact.result.totals.salesValue, 99999, "PS uploaded Total Val ignored");
      // No unallocated row when totals reconcile.
      assert.equal(exact.rows.some((row) => row.rawRow.unallocated === "true"), false, "no unallocated row when reconciled");
    }

    // Total Qty drift → an unallocated row reconciles the product total.
    const drift = await parseWeeklyWorkbookBuffer({
      salesBuffer: await psSalesWorkbook({ driftTotal: true }),
      stockBuffer: await psStockWorkbook(),
      distributorCode: "PS",
      distributorName: "Overseas",
      fileName: "PS.xlsx",
      references: references(),
      aliasIndex: aliases,
      branchMapIndex: branch,
      periodDate: "2026-06-06",
    });
    assert.equal(drift.ok, true);
    if (drift.ok) {
      const unallocated = drift.rows.find((row) => row.rawRow.unallocated === "true");
      assert.ok(unallocated, "PS unallocated reconciliation row present when Total Qty differs");
      assert.equal(unallocated?.netQty, 2, "PS unallocated carries the difference (10 - 8)");
      const psNetTotal = drift.rows.reduce((acc, row) => acc + row.netQty, 0);
      assert.equal(round2(psNetTotal), 10, "PS net total reconciles to Total Qty (10)");
    }

    // Header drift on the stock column is tolerated when the column-index mapping exists.
    const headerDrift = await parseWeeklyWorkbookBuffer({
      salesBuffer: await psSalesWorkbook(),
      stockBuffer: await psStockWorkbook({ driftHeader: true }),
      distributorCode: "PS",
      distributorName: "Overseas",
      fileName: "PS.xlsx",
      references: references(),
      aliasIndex: aliases,
      branchMapIndex: branch,
      periodDate: "2026-06-06",
    });
    assert.equal(headerDrift.ok, true);
    if (headerDrift.ok) {
      assert.equal(headerDrift.result.status, "validated", "PS stock header drift validates by column index");
      const stockRow = headerDrift.rows.find((row) => row.stockQty === 40);
      assert.ok(stockRow, "PS header-drift stock row present");
      assert.equal(stockRow?.regionCode, "CA", "PS header-drift stock region resolved by column index");
    }

    // PERMANENT FIX: PS stock mapped BY NAME (no column-index entry) must still resolve. Column
    // positions are fragile — silently lost on a name-only re-import and shifted whenever the export
    // reorders columns — so the engine falls back to matching the location header name.
    const stockByName = await parseWeeklyWorkbookBuffer({
      salesBuffer: await psSalesWorkbook(),
      stockBuffer: await psStockWorkbook(), // col7 location header = "Cairo Warehouse"
      distributorCode: "PS",
      distributorName: "Overseas",
      fileName: "PS.xlsx",
      references: references(),
      aliasIndex: aliases,
      branchMapIndex: branchIndex({
        branches: [
          { key: "Retail Cairo  _ك", fileType: "sales", region: "CA" },
          { key: "Super KA Delta_ك", fileType: "sales", region: "D1" },
          { key: "Cairo Warehouse", fileType: "stock", region: "CA" }, // stock by NAME, no column index
        ],
      }),
      periodDate: "2026-06-06",
    });
    assert.equal(stockByName.ok, true);
    if (stockByName.ok) {
      assert.equal(stockByName.result.status, "validated", "PS stock resolves by NAME when no column-index mapping exists");
      const stockRow = stockByName.rows.find((row) => row.stockQty === 40);
      assert.ok(stockRow, "PS name-mapped stock row present");
      assert.equal(stockRow?.regionCode, "CA", "PS stock region resolved via name fallback");
    }
  }

  // ════════════ STRICT validation classes ════════════
  {
    const branch = branchIndex({ branches: [{ key: "B01", fileType: "sales", region: "CA" }, { key: "B01", fileType: "stock", region: "CA" }] });

    // (1) Unmapped alias → BLOCKS the whole batch (Phase A, 2026-08-14). Previously this validated
    // with a warning and silently skipped the row from the batch; the owner asked for an unmapped
    // product to carry the same weight as an unmapped branch/region, so nothing imports until the
    // alias is mapped — the row still surfaces (with its raw values) so the operator can fix it
    // inline, it is just no longer eligible to import on its own.
    const unmappedAlias = await parseWeeklyWorkbookBuffer({
      buffer: await issWorkbook(),
      distributorCode: "IS-S",
      distributorName: "Ibn Sina Sato",
      fileName: "ISS.xlsx",
      references: references(),
      aliasIndex: aliasIndex("IS-S", {}), // no alias for ISS-SAG
      branchMapIndex: branch,
    });
    assert.equal(unmappedAlias.ok, true);
    if (unmappedAlias.ok) {
      assert.equal(unmappedAlias.result.status, "blocked", "unmapped alias now blocks the batch, not just a warning");
      assert.equal(unmappedAlias.result.failedRows, 1, "the unresolved-product row is counted as failed");
      assert.equal(unmappedAlias.result.importableRows, 0, "a failed row is never importable");
      assert.equal(unmappedAlias.rows.length, 1, "the row is still surfaced for the operator to fix, not silently dropped");
      assert.ok(
        unmappedAlias.result.issues.some((i) => i.field === "productCode" && i.severity === "failure"),
        "no-alias is now recorded as a failure, not a warning",
      );
      assert.ok(
        unmappedAlias.result.blockingReasons.some((r) => r.startsWith("Validation failed:")),
        "blockingReasons explains why the batch is blocked",
      );
    }

    // (2) Unpriced master → blocked.
    const unpriced = await parseWeeklyWorkbookBuffer({
      buffer: await issWorkbook(),
      distributorCode: "IS-S",
      distributorName: "Ibn Sina Sato",
      fileName: "ISS.xlsx",
      references: references([{ productCode: "SA001", factoryPrice: 0 }]),
      aliasIndex: aliasIndex("IS-S", { "ISS-SAG": "SA001" }),
      branchMapIndex: branch,
    });
    assert.equal(unpriced.ok, true);
    if (unpriced.ok) {
      assert.equal(unpriced.result.status, "blocked", "unpriced master blocks");
      assert.ok(unpriced.result.issues.some((i) => i.field === "factoryPrice" && i.severity === "failure"), "unpriced failure recorded");
    }

    // (3) Unlined master → blocked.
    const unlined = await parseWeeklyWorkbookBuffer({
      buffer: await issWorkbook(),
      distributorCode: "IS-S",
      distributorName: "Ibn Sina Sato",
      fileName: "ISS.xlsx",
      references: references([{ productCode: "SA001", line: "" }]),
      aliasIndex: aliasIndex("IS-S", { "ISS-SAG": "SA001" }),
      branchMapIndex: branch,
    });
    assert.equal(unlined.ok, true);
    if (unlined.ok) {
      assert.equal(unlined.result.status, "blocked", "unlined master blocks");
      assert.ok(unlined.result.issues.some((i) => i.field === "officialLine" && i.severity === "failure"), "unlined failure recorded");
    }

    // (4) Unmapped non-excluded branch → blocked.
    const unmappedBranch = await parseWeeklyWorkbookBuffer({
      buffer: await issWorkbook(),
      distributorCode: "IS-S",
      distributorName: "Ibn Sina Sato",
      fileName: "ISS.xlsx",
      references: references(),
      aliasIndex: aliasIndex("IS-S", { "ISS-SAG": "SA001" }),
      branchMapIndex: branchIndex({ branches: [{ key: "B01", fileType: "stock", region: "CA" }] }), // sales B01 not mapped
    });
    assert.equal(unmappedBranch.ok, true);
    if (unmappedBranch.ok) {
      assert.equal(unmappedBranch.result.status, "blocked", "unmapped non-excluded branch blocks");
      assert.ok(unmappedBranch.result.issues.some((i) => i.field === "regionCode" && i.severity === "failure"), "branch failure recorded");
    }

    // Both an unmapped branch AND an unmapped product on the same row → both are now failures
    // (previously the product miss was only a warning riding along with the branch failure).
    const unmappedProductAndBranch = await parseWeeklyWorkbookBuffer({
      buffer: await issWorkbook(),
      distributorCode: "IS-S",
      distributorName: "Ibn Sina Sato",
      fileName: "ISS.xlsx",
      references: references(),
      aliasIndex: aliasIndex("IS-S", {}),
      branchMapIndex: branchIndex({ branches: [{ key: "B01", fileType: "stock", region: "CA" }] }),
    });
    assert.equal(unmappedProductAndBranch.ok, true);
    if (unmappedProductAndBranch.ok) {
      assert.equal(unmappedProductAndBranch.result.status, "blocked", "unmapped branch and product both block");
      assert.ok(unmappedProductAndBranch.result.issues.some((i) => i.field === "regionCode" && i.severity === "failure"), "branch failure recorded");
      assert.ok(
        unmappedProductAndBranch.result.issues.some((i) => i.field === "productCode" && i.severity === "failure"),
        "product miss is now also a failure, not a warning",
      );
    }

    // excluded branch → cell dropped from totals, NOT a failure.
    const excluded = await parseWeeklyWorkbookBuffer({
      buffer: await issWorkbook(),
      distributorCode: "IS-S",
      distributorName: "Ibn Sina Sato",
      fileName: "ISS.xlsx",
      references: references(),
      aliasIndex: aliasIndex("IS-S", { "ISS-SAG": "SA001" }),
      branchMapIndex: branchIndex({
        branches: [
          { key: "B01", fileType: "sales", region: "CA", excluded: true },
          { key: "B01", fileType: "stock", region: "CA", excluded: true },
        ],
      }),
    });
    assert.equal(excluded.ok, true);
    if (excluded.ok) {
      assert.equal(excluded.result.status, "validated", "excluded branch does not block");
      assert.equal(excluded.result.totals.salesValue, 0, "excluded branch cells dropped from totals");
      assert.equal(excluded.result.rowCount, 0, "excluded branch produces no fact rows");
      // ...but dropped from the totals is NOT dropped from the report. An excluded depot used to
      // leave zero trace anywhere, so a mis-ticked exclusion silently removed its whole volume with
      // nothing to reconcile against (owner's rule: count and flag, never silently drop).
      assert.equal(excluded.result.excludedBranches.length, 1, "the excluded branch is listed, not silently dropped");
      const depot = excluded.result.excludedBranches[0];
      assert.equal(depot.rawBranch, "B01", "excluded branch keeps its raw distributor code");
      assert.equal(depot.branchName, "Cairo Branch", "and its display name");
      assert.equal(depot.rows, 2, "both source rows of the depot are counted");
      assert.equal(depot.netQty, 7, "excluded net units counted = 10 sold − 3 returned");
      assert.equal(depot.stockQty, 30, "excluded stock units counted");
      // Its units add every item it held out, so the Upload screen prints them only for ONE item (units of
      // different products are never added). Both source rows are the one Saginkgo item.
      assert.equal(depot.itemKeys?.length, 1, `the depot names the one item its units are of; got ${JSON.stringify(depot.itemKeys)}`);
      assert.match(depot.itemKeys[0], /SAG.*\|.*saginkgo/i, "keyed by the item's code and name");
    }

    // IGNORE alias ("we don't sell this") → kept out of the numbers, listed, and NEVER blocking.
    // The IGNORE sentinel master carries no price and no line on purpose, so validating it like a
    // real product blocked the whole upload on missing data that is missing deliberately.
    const ignored = await parseWeeklyWorkbookBuffer({
      buffer: await issWorkbook(),
      distributorCode: "IS-S",
      distributorName: "Ibn Sina Sato",
      fileName: "ISS.xlsx",
      references: references(),
      aliasIndex: aliasIndex("IS-S", { "ISS-SAG": "IGNORE" }),
      branchMapIndex: branch,
    });
    assert.equal(ignored.ok, true);
    if (ignored.ok) {
      assert.equal(ignored.result.status, "validated", "an IGNORE-mapped item does not block the batch");
      assert.equal(
        ignored.result.issues.filter((i) => i.severity === "failure").length,
        0,
        "IGNORE raises no failure — not a missing price, not a missing line",
      );
      assert.equal(ignored.result.rowCount, 0, "IGNORE produces no fact rows");
      assert.equal(ignored.result.totals.netQty, 0, "IGNORE units never reach the totals");
      assert.equal(ignored.result.excludedItems.length, 1, "the excluded item is listed, not silently dropped");
      const item = ignored.result.excludedItems[0];
      assert.equal(item.itemCode, "ISS-SAG", "excluded item keeps its raw distributor code");
      assert.equal(item.rows, 2, "both source rows of the item are counted");
      assert.equal(item.netQty, 7, "excluded net units counted = 10 sold − 3 returned");
      assert.equal(item.stockQty, 30, "excluded stock units counted");
    }

    // An IGNORE item's branch is irrelevant — it must not block on an unmapped region either.
    const ignoredUnmappedBranch = await parseWeeklyWorkbookBuffer({
      buffer: await issWorkbook(),
      distributorCode: "IS-S",
      distributorName: "Ibn Sina Sato",
      fileName: "ISS.xlsx",
      references: references(),
      aliasIndex: aliasIndex("IS-S", { "ISS-SAG": "IGNORE" }),
      branchMapIndex: branchIndex({}), // no branch mapped at all
    });
    assert.equal(ignoredUnmappedBranch.ok, true);
    if (ignoredUnmappedBranch.ok) {
      assert.equal(ignoredUnmappedBranch.result.status, "validated", "IGNORE short-circuits the region check too");
      assert.equal(ignoredUnmappedBranch.result.excludedItems.length, 1, "still counted and listed");
    }
  }

  // ════════════ SF (Sofico) — per-customer invoice detail, twice-monthly ════════════
  {
    // Branch codes are the numeric site IDs Sofico ships: "2" = Giza, "11" = Alexandria.
    const branch = branchIndex({
      branches: [
        { key: "2", fileType: "sales", region: "GZ" },
        { key: "11", fileType: "sales", region: "CA" },
      ],
    });
    const aliases = aliasIndex("SF", { "SF-SAG": "SA001" });

    const parseSf = async (opts?: Parameters<typeof sfWorkbook>[0], periodDate?: string) =>
      parseWeeklyWorkbookBuffer({
        buffer: await sfWorkbook(opts),
        distributorCode: "SF",
        distributorName: "Sofico",
        fileName: "SF.xlsx",
        references: references(),
        aliasIndex: aliases,
        branchMapIndex: branch,
        ...(periodDate ? { periodDate } : {}),
      });
    const shapeOf = (parsed: Awaited<ReturnType<typeof parseSf>>) =>
      parsed.ok
        ? parsed.rows
            .map((row) =>
              [row.branchCode, row.productCode, row.netQty, row.salesQty, row.returnQty, row.salesValue, row.regionCode].join(" | "),
            )
            .sort()
        : ["did not parse"];

    // No periodDate → blocked (file has no date column).
    const noDate = await parseSf();
    assert.equal(noDate.ok, true, "SF parses");
    if (noDate.ok) assert.equal(noDate.result.status, "blocked", "SF blocks without periodDate (no date column)");

    // Sofico moves its columns between months, so the import matches them BY HEADER NAME. These two
    // generations state the same figures at deliberately different positions and must produce
    // identical fact rows — this is the assertion that fails the moment anyone pins Sofico back to
    // fixed column indices, whichever generation they pin it to.
    const sf = await parseSf({ generation: "2026" }, "2025-05-31");
    const older = await parseSf({ generation: "2025" }, "2025-05-31");
    assert.equal(sf.ok, true);
    assert.equal(older.ok, true);
    assert.deepEqual(
      shapeOf(older),
      shapeOf(sf),
      "SF: the 2025 and 2026 exports state the same figures in different columns and must parse identically",
    );
    // Guards the line above against passing on two empty results.
    if (older.ok) assert.equal(older.rows.length, 2, "SF 2025 layout yields both branches");

    if (sf.ok) {
      assert.equal(sf.result.status, "validated", "SF validates with periodDate");
      assert.equal(sf.result.weekStart, "2025-05-31", "SF uses supplied periodDate");

      // Two rows for branch "2" (Giza) aggregate into one fact row (net 3 + 5 = 8).
      const giza = sf.rows.find((row) => row.branchCode === "2");
      assert.ok(giza, "SF Giza (branch 2) fact row present — aggregated from 2 invoice lines");
      assert.equal(giza?.netQty, 8, "SF Giza stated net = 3 + 5");
      assert.equal(giza?.salesQty, 8, "SF Giza gross = 3 + 5");
      assert.equal(giza?.returnQty, 0, "SF Giza return = 0");
      assert.equal(giza?.salesValue, round2(8 * PRICES.SA001), "SF value = net * factory_price");
      assert.equal(giza?.regionCode, "GZ", "SF region resolved from branch map");

      const alex = sf.rows.find((row) => row.branchCode === "11");
      assert.ok(alex, "SF Alexandria (branch 11) fact row present");
      assert.equal(alex?.netQty, 6, "SF Alexandria net = 6");
    }

    // Return rows: the stated net quantity is authoritative, and the return cell is NEGATIVE in
    // every real Sofico export — so the import must read its magnitude, never its sign.
    for (const generation of ["2026", "2025"] as const) {
      const withReturn = await parseSf({ hasReturn: true, generation }, "2025-05-31");
      assert.equal(withReturn.ok, true);
      if (withReturn.ok) {
        assert.equal(withReturn.result.status, "validated", `SF ${generation} with return validates`);
        const alexRet = withReturn.rows.find((row) => row.branchCode === "11");
        assert.ok(alexRet, `SF ${generation} Alexandria return fact row present`);
        assert.equal(alexRet?.netQty, 8, `SF ${generation} net = the quantity Sofico states (10 − 2)`);
        assert.equal(alexRet?.salesQty, 10, `SF ${generation} gross stays as the sold quantity (10)`);
        assert.equal(alexRet?.returnQty, 2, `SF ${generation} return = gross − net, read positive from a negative cell`);
        assert.equal(alexRet?.salesValue, round2(8 * PRICES.SA001), `SF ${generation} value = stated net * factory_price`);
      }
    }

    // A file carrying BOTH generations' quantity headers, the older pair blank and sitting FIRST.
    // Names alone cannot separate them — `RETURNQTY` and `ReturnQty` are the same name — so the pair
    // is chosen by which one reconciles with the net, and the result must match the single-generation
    // file exactly. Without that, the blank pair wins on column order and the return silently reads 0.
    const twoHeaderSets = await parseSf({ hasReturn: true, bothGenerations: true }, "2025-05-31");
    const oneHeaderSet = await parseSf({ hasReturn: true }, "2025-05-31");
    assert.deepEqual(
      shapeOf(twoHeaderSets),
      shapeOf(oneHeaderSet),
      "SF: a file carrying both generations' quantity headers picks the populated pair, not the first one",
    );
    if (twoHeaderSets.ok) {
      const alexBoth = twoHeaderSets.rows.find((row) => row.branchCode === "11");
      assert.equal(alexBoth?.returnQty, 2, "SF two-header-set file still reads the real return, not the blank column");
    }

    // A row whose sales and return columns contradict the net beside it must never book an
    // impossible split — a gross below the net shows on screen as a NEGATIVE return quantity.
    const corrupt = await parseSf({ hasReturn: true, corruptSplit: true }, "2025-05-31");
    assert.equal(corrupt.ok, true);
    if (corrupt.ok) {
      assert.equal(corrupt.result.status, "validated", "SF still imports: the net is read from the column Sofico states it in");
      for (const row of corrupt.rows) {
        assert.ok(row.returnQty >= 0, `SF return quantity is never negative (branch ${row.branchCode} read ${row.returnQty})`);
        assert.ok(row.salesQty >= row.netQty, `SF gross is never below the net (branch ${row.branchCode})`);
      }
      const gizaCorrupt = corrupt.rows.find((row) => row.branchCode === "2");
      assert.equal(gizaCorrupt?.netQty, 8, "SF corrupt-split file still imports the net Sofico states");
      assert.equal(gizaCorrupt?.salesQty, 8, "SF falls back to the net for the gross when the split contradicts it");
      // `advisories` is optional on the result, so an absent list must fail this the same way an
      // empty one does — never pass silently because the field was not written at all.
      assert.ok(
        (corrupt.result.advisories ?? []).some((advisory) => advisory.includes("Sofico")),
        "SF reports the disagreement to the operator instead of hiding the repair",
      );
    }

    // Sofico renaming a column the import needs must STOP it, never fall back to a position.
    const renamed = await parseSf({ renameNetColumn: "QUANTITE" }, "2025-05-31");
    assert.equal(renamed.ok, true, "SF still reads the file when a header is renamed");
    if (renamed.ok) {
      assert.equal(renamed.result.status, "blocked", "SF blocks when the net quantity header is absent");
      assert.ok(
        renamed.result.blockingReasons.some((reason) => reason.includes("net quantity") && reason.includes("QUANTITE")),
        "SF names the field it could not find and lists the headers it did find, so the fix is obvious",
      );
    }
  }

  // ════════════ Direct (company) channel ════════════
  {
    const d1 = new Date(Date.UTC(2026, 5, 1));
    // SS001 master price overridden to 0 (like Satoslim in production) to prove Direct's value comes
    // from the sheet, never from netQty × factory_price (which would be 0 here).
    const refs = references([{ productCode: "SS001", factoryPrice: 0 }]);
    // No alias bucket needed — Direct's Product ID is already a master code (directProductLookup).
    const aliases = aliasIndex("Direct", {});
    const branch = branchIndex({}); // no branch-region mapping involved at all

    const direct = await parseWeeklyWorkbookBuffer({
      buffer: await directWorkbook([
        { distrubId: "Direct", regionId: "CA", productId: "SS001", productName: "SATOSLIM", qty: 10, date: d1, value: 500, pharmacyName: "Cairo Pharmacy A" },
        { distrubId: "Direct", regionId: "CA", productId: "SS001", productName: "SATOSLIM", qty: 5, date: d1, value: 250, pharmacyName: "Cairo Pharmacy B" },
        { distrubId: "Direct", regionId: "NATIONAL", productId: "SA001", productName: "SAGINKGO", qty: 3, date: d1, value: 120 },
      ]),
      distributorCode: "Direct",
      distributorName: "Direct (Company)",
      fileName: "Direct.xlsx",
      references: refs,
      aliasIndex: aliases,
      branchMapIndex: branch,
    });
    assert.equal(direct.ok, true, "Direct parses");
    if (direct.ok) {
      assert.equal(direct.result.status, "validated", "Direct validates (single auto-detected date)");
      assert.equal(direct.result.weekStart, "2026-06-01", "Direct single sheet date auto-used");

      const cairo = direct.rows.find((row) => row.regionCode === "CA");
      assert.ok(cairo, "Direct Cairo fact row present");
      assert.equal(cairo?.branchCode, "CA", "Direct branch maps directly to region code");
      assert.equal(cairo?.regionName, "Cairo", "Direct region name resolved from master");
      assert.equal(cairo?.branchName, "Direct – Cairo", "Direct branch label is 'Direct – <Region>'");
      assert.equal(cairo?.netQty, 15, "Direct Cairo qty aggregates across pharmacies (10 + 5)");
      assert.equal(cairo?.salesValue, 750, "Direct value = sheet Value summed (500 + 250), NOT net * factory_price (0)");
      assert.equal(cairo?.rawRow.pharmacyNames, "Cairo Pharmacy A, Cairo Pharmacy B", "Direct keeps pharmacy names as audit context");

      const national = direct.rows.find((row) => row.regionCode === "NATIONAL");
      assert.ok(national, "Direct NATIONAL sentinel fact row present");
      assert.equal(national?.regionName, "National", "Direct NATIONAL region display name");
      assert.equal(national?.branchName, "Direct – National", "Direct NATIONAL branch label");
      assert.equal(national?.netQty, 3, "Direct NATIONAL qty");
      assert.equal(national?.salesValue, 120, "Direct NATIONAL value = sheet Value (120), not 3 * factory_price (30)");
    }

    // Distrub ID mismatch → blocked.
    const mismatched = await parseWeeklyWorkbookBuffer({
      buffer: await directWorkbook([
        { distrubId: "SomeOtherCo", regionId: "CA", productId: "SS001", qty: 10, date: d1, value: 500 },
      ]),
      distributorCode: "Direct",
      distributorName: "Direct (Company)",
      fileName: "Direct.xlsx",
      references: refs,
      aliasIndex: aliases,
      branchMapIndex: branch,
    });
    assert.equal(mismatched.ok, true, "Direct mismatch parses");
    if (mismatched.ok) assert.equal(mismatched.result.status, "blocked", "Direct blocks when Distrub ID is not 'Direct'");

    // Missing required column → blocked.
    const missingColumn = await parseWeeklyWorkbookBuffer({
      buffer: await directWorkbookMissingColumn(),
      distributorCode: "Direct",
      distributorName: "Direct (Company)",
      fileName: "Direct.xlsx",
      references: refs,
      aliasIndex: aliases,
      branchMapIndex: branch,
    });
    assert.equal(missingColumn.ok, true, "Direct missing-column parses");
    if (missingColumn.ok) assert.equal(missingColumn.result.status, "blocked", "Direct blocks when a required column is absent");

    // Unknown (non-NATIONAL) region code → blocked.
    const unknownRegion = await parseWeeklyWorkbookBuffer({
      buffer: await directWorkbook([
        { distrubId: "Direct", regionId: "ZZ", productId: "SS001", qty: 10, date: d1, value: 500 },
      ]),
      distributorCode: "Direct",
      distributorName: "Direct (Company)",
      fileName: "Direct.xlsx",
      references: refs,
      aliasIndex: aliases,
      branchMapIndex: branch,
    });
    assert.equal(unknownRegion.ok, true, "Direct unknown-region parses");
    if (unknownRegion.ok) {
      assert.equal(unknownRegion.result.status, "blocked", "Direct blocks on a Region ID not in the master region table");
      assert.ok(unknownRegion.result.issues.some((i) => i.field === "regionCode" && i.severity === "failure"), "Direct region failure recorded");
    }

    // Unknown Product ID (not an alias miss — Direct has no alias step) → blocked.
    const unknownProduct = await parseWeeklyWorkbookBuffer({
      buffer: await directWorkbook([
        { distrubId: "Direct", regionId: "CA", productId: "NOPE", qty: 10, date: d1, value: 500 },
      ]),
      distributorCode: "Direct",
      distributorName: "Direct (Company)",
      fileName: "Direct.xlsx",
      references: refs,
      aliasIndex: aliases,
      branchMapIndex: branch,
    });
    assert.equal(unknownProduct.ok, true, "Direct unknown-product parses");
    if (unknownProduct.ok) {
      assert.equal(unknownProduct.result.status, "blocked", "Direct blocks on a Product ID not in the master product table");
      assert.ok(unknownProduct.result.issues.some((i) => i.field === "productCode" && i.severity === "failure"), "Direct product failure recorded");
    }
  }

  // ════════════ healing a row must move its batch header ════════════
  // Regression (2026-08-15): healUnresolvedWeeklyRows rewrote stored rows and never touched the
  // batch header they were summarised into, so four June Overseas batches understated sales by up
  // to 4,738.50 and still claimed 261 warning rows that healing had already cleared. The header is
  // load-bearing — computeThisWeekOnly de-cumulates each later week against the PRIOR batch's
  // total_sales_value — so a stale header silently distorts every following week of the cycle.
  {
    const deltas = new Map<string, WeeklyBatchHeaderDelta>();

    // The real case: an unresolved row carried 0 value, heals to 130 × 36.45 and clears its warning.
    accumulateBatchHeaderDelta(deltas, "batch-a", 0, 4738.5, "valid");
    assert.deepEqual(
      deltas.get("batch-a"),
      { salesValue: 4738.5, warningRows: -1, failedRows: 0 },
      "a healed row carries its full new value onto the header and clears one warning",
    );

    // A second row in the same batch accumulates; a row that heals into `failed` still leaves
    // `warning` (it was selected on it) and additionally counts as failed.
    accumulateBatchHeaderDelta(deltas, "batch-a", 100, 250, "failed");
    assert.deepEqual(
      deltas.get("batch-a"),
      { salesValue: 4888.5, warningRows: -2, failedRows: 1 },
      "deltas accumulate per batch and a heal into failed leaves warning too",
    );

    // Still-warning rows keep their warning; batches stay independent; a value drop is negative.
    accumulateBatchHeaderDelta(deltas, "batch-b", 500, 200, "warning");
    assert.deepEqual(
      deltas.get("batch-b"),
      { salesValue: -300, warningRows: 0, failedRows: 0 },
      "a row that heals but stays in warning moves value only",
    );
    assert.equal(deltas.size, 2, "each batch keeps its own delta");

    // A row with no batch is dropped rather than creating a phantom header key.
    accumulateBatchHeaderDelta(deltas, "", 0, 99, "valid");
    assert.equal(deltas.size, 2, "a row with no batch_id never invents a header entry");
  }

  // ════════════ unknown distributor ════════════
  {
    const unsupported = await parseWeeklyWorkbookBuffer({
      buffer: await issWorkbook(),
      distributorCode: "ZZ",
      distributorName: "Unknown",
      fileName: "x.xlsx",
      references: references(),
      aliasIndex: aliasIndex("ZZ", {}),
      branchMapIndex: branchIndex({}),
    });
    assert.equal(unsupported.ok, false, "unknown distributor has no weekly adapter");
    if (!unsupported.ok) assert.equal(unsupported.error.code, "unsupported_template");
  }

  // ════════════ no second distributor list beside the registry ════════════
  // `WEEKLY_MAPPING_DISTRIBUTOR_LIST` / `weeklyMappingDistributors()` were a hand-curated copy of the
  // registry, and nothing that built them ever checked them. They carried TWO defects from the day
  // they were written — `code: "EGD"` where the code is `EG`, and `name: "POS"` on `PS`, whose name is
  // "Overseas", one line above the SEPARATE real POS channel — and reached no screen at all, because
  // the Weekly Mapping tab's own dropdowns are served by `weeklyDistributorOptions()` off
  // `WEEKLY_DISTRIBUTORS`. Deleted on the owner's instruction, 2026-10-13 ("delete
  // weeklyMappingDistributors, it has no caller"), after he fixed both values the day before.
  //
  // This guard is what stops the same shape coming back: the export must stay gone, and the one
  // remaining derived list must still agree with the registry. Names compare case-insensitively on
  // purpose — `RM` is "RAMCO" in the registry and the fallback-name helper may differ in casing,
  // which is a label choice and not a defect, while a wrong name is caught whatever the casing.
  {
    assert.equal(
      (weeklyTemplates as Record<string, unknown>).weeklyMappingDistributors,
      undefined,
      "weeklyMappingDistributors was deleted as dead code — a second distributor list must not return",
    );

    const nameByCode = new Map(WEEKLY_DISTRIBUTORS.map((d) => [normalizeCode(d.code), d.name]));
    const branchList = weeklyBranchMapDistributors();
    assert.ok(branchList.length > 0, "the weekly distributor list must not be empty");
    for (const entry of branchList) {
      const registryName = nameByCode.get(normalizeCode(entry.code));
      assert.ok(
        registryName !== undefined,
        `weeklyBranchMapDistributors offers "${entry.code}", which is not a weekly distributor code`,
      );
      assert.equal(
        normalizeKey(entry.name),
        normalizeKey(registryName!),
        `weeklyBranchMapDistributors calls ${entry.code} "${entry.name}"; the registry calls it "${registryName}"`,
      );
    }
    assert.ok(
      branchList.some((d) => normalizeCode(d.code) === "EG"),
      "EGD appears under its real code EG",
    );

    // The live Weekly Mapping dropdowns come from the registry itself, so they cannot drift from it.
    const registryOptions = weeklyDistributorOptions();
    assert.equal(
      registryOptions.length,
      WEEKLY_DISTRIBUTORS.length,
      "the live mapping dropdowns offer every registry distributor, nothing curated out",
    );
  }

  // ════════════ the month checklist waits only for the files that come ════════════
  // Owner, 2026-12-24: "take both off the weekly checklist" (Pharma Overseas purchasing sales, Sofico),
  // then "Take Ramco off too".
  {
    const codes = (uploaded: string[]) => weeklyChecklistDistributors(new Set(uploaded)).map((d) => d.code);
    assert.deepEqual(codes([]), ["IS", "IS-S", "IS-L", "PS", "EG", "Direct"], "POS, SF and RM are not waited for");
    assert.equal(
      weeklyChecklistDistributors(new Set()).reduce((sum, d) => sum + weeklyChecklistWeeks(d).length, 0),
      22,
      "five weekly files and EGD twice a month: 22 sheets a month, where it used to be 30",
    );
    assert.ok(codes(["SF"]).includes("SF"), "a sheet that does arrive still shows");
    assert.deepEqual(weeklyChecklistWeeks(WEEKLY_DISTRIBUTORS.find((d) => d.code === "SF")!), [], "and never turns its other weeks amber");
    assert.ok(WEEKLY_DISTRIBUTORS.some((d) => d.code === "POS"), "the upload itself still takes the file");
  }
}
