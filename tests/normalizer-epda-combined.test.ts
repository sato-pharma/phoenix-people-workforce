import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import ExcelJS from "exceljs";

import {
  EPDA_COMBINED_CODE,
  EPDA_COMBINED_NAME,
  isEpdaCombinedCode,
  isReadOffTheSheetCode,
  salesDistributorCode,
} from "@/lib/sales/normalizer/distributor-templates";
import { EPDA_BULK_CODE, EPDA_PHARMACIES_CODE, epdaSectorOf, splitEpdaCombinedSheet } from "@/lib/sales/normalizer/epda-combined";
import { normalizeRows, pickBestSheet, profileForWorkbook } from "@/lib/sales/normalizer/engine";
import { PHOENIX_TEMPLATE_CODE } from "@/lib/sales/normalizer/phoenix-template-code";
import { rawProfileForDistributor } from "@/lib/sales/normalizer/profiles";
import { normalizeAliasKey, normalizeCodeKey } from "@/lib/sales/normalizer/resolvers";
import { listNormalizerDistributors, listNormalizerSourceOptions, withEpdaCombined } from "@/lib/sales/normalizer/service";
import type { Crosswalks, DistributorProfile } from "@/lib/sales/normalizer/types";
import { stripComments } from "./support/comment-strip.ts";

// ─────────────────────────────────────────────────────────────────────────────
// EPDA's one-sheet book: pharmacies and bulk together (EPDA's demo for the November 2026 closing).
//
// The owner, 2026-12-02: "epda made a new templete for pharmacies and bulk in one sheet as a demo …
// for november closing". What is at risk:
//   • every row must land in the book EPDA's own sheet puts it in — bulk when customer_type is "جملة"
//     OR who_me is 1, pharmacies otherwise — and each book under its real code, never "EP-ALL";
//   • the sheet's banner rows and its unheaded formula columns must not move the header or a row;
//   • an EPDA file of the October layout carries neither column and must be refused in words;
//   • the choice is offered on the Source Normalizer only, next to EPDA, never as a distributor.
// ─────────────────────────────────────────────────────────────────────────────

const BRICK = "B133-5";
const PRODUCT = "LA001";
const PRODUCT_SHEET_NAME = "لاكتو 1 لبن 400 جم -250ج";
const HEADERS = ["who_me", "inv_no", "inv_date", "req_type", "cust_code", "cust_name", "class_code", "class_name", "is_bonus", "qnt", "customer_type", "cust_address"];

function crosswalks(): Crosswalks {
  return {
    areaAliasByKey: new Map(),
    areaByCode: new Map(),
    brickById: new Map([[BRICK, {
      areaCode: "UE3", areaName: "Assuit 1", blockCode: "B133", brickId: BRICK, brickName: "Manfalut",
      regionCode: "UE", regionName: "Upper Egypt",
    }]]),
    customerBrickByCanonicalKey: new Map(),
    customerBrickByKey: new Map(
      [EPDA_BULK_CODE, EPDA_PHARMACIES_CODE].flatMap((d) => ["163868", "164162", "22199162", "22199583"].map((c) => [`${normalizeCodeKey(d)} ${normalizeCodeKey(c)}`, BRICK] as [string, string])),
    ),
    productAliasByKey: new Map([EPDA_BULK_CODE, EPDA_PHARMACIES_CODE].map((d) => [`${normalizeCodeKey(d)} ${normalizeAliasKey(PRODUCT_SHEET_NAME)}`, PRODUCT] as [string, string])),
    productByCanonicalCode: new Map(),
    productByCode: new Map([[PRODUCT, { productCode: PRODUCT, productName: "Lacto 1", factoryPrice: 100, line: "Head Office" }]]),
    regionAliasByKey: new Map(),
    regionByCode: new Map(),
    territoryAliasByKey: new Map(),
  } as unknown as Crosswalks;
}

// A book shaped like EPDA's own: a merged banner over rows 1–3, the header on row 4, the data from row 5,
// and EPDA's unheaded formula columns (its sector and town) beside each row.
function epdaBook(headers: string[] = HEADERS): ExcelJS.Workbook {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("البيانات_الشهرية");
  sheet.getCell("D1").value = "تقرير مبيعات تفصيلي";
  sheet.getCell("K1").value = "ساتو فارما   عن شهر نوفمبر 2026";
  sheet.mergeCells("D1:J3");
  sheet.mergeCells("K1:N3");
  sheet.getRow(4).values = headers;
  const rows: ExcelJS.CellValue[][] = [
    // who_me, inv_no, inv_date, req_type, cust_code, cust_name, class_code, class_name, is_bonus, qnt, customer_type, cust_address, [sector], [town]
    [1, 1261100357, "11/8/2026", 1, 163868, "سيناء لتجارة وتوزيع الادويه - المعادى", 18751420, PRODUCT_SHEET_NAME, 0, 15000, "جملة", "مدينه المعراج", "جملة", "المعادى"],
    [1, 1261100181, "11/4/2026", 1, 164162, "شركة اورينت جروب - بهتيم", 18751420, PRODUCT_SHEET_NAME, 0, 25, "Pharmacy", "بهتيم", "جملة", "بهتيم"],
    [11, 11261110607, "11/30/2026", 1, 22199162, "وائل الشهاوى - المحله الكبرى", 18751420, PRODUCT_SHEET_NAME, 0, 2, "Pharmacy", "محله ابوعلى", "صيدليات", "المحله الكبرى"],
    [11, 11261102310, "11/8/2026", 1, 22199583, "الطرشوبى للادويه - المنصوره", 18751420, PRODUCT_SHEET_NAME, 0, 5, "كبار عملاء", "ش رشاد قاسم", "صيدليات", "المنصوره"],
    [7, 11261100001, "11/2/2026", 1, 22199583, "الطرشوبى للادويه - المنصوره", 18751420, PRODUCT_SHEET_NAME, 0, 3, " Delta approval", "ش رشاد قاسم", "صيدليات", "المنصوره"],
  ];
  rows.forEach((values, i) => { sheet.getRow(5 + i).values = values; });
  workbook.addWorksheet("التقرير_التحليلي").getCell("B4").value = "Epda - Egyptian Pharmaceutical Distribution Agency";
  return workbook;
}

function real(code: string): DistributorProfile {
  const p = rawProfileForDistributor(code);
  assert.ok(p, `the ${code} profile must exist — this test reads the real one`);
  return p;
}

function theRuleIsEpdasOwn() {
  assert.equal(epdaSectorOf(1, "جملة"), EPDA_BULK_CODE);
  assert.equal(epdaSectorOf(9, "جملة"), EPDA_BULK_CODE, "a جملة customer is bulk whoever sold it");
  assert.equal(epdaSectorOf(1, "Pharmacy"), EPDA_BULK_CODE, "who_me 1 is bulk whatever the customer type — EPDA's formula is an OR");
  assert.equal(epdaSectorOf("1", "Pharmacy"), EPDA_BULK_CODE, "who_me read as text");
  assert.equal(epdaSectorOf(7, "جملة "), EPDA_BULK_CODE, "a trailing space does not move a جملة row");
  assert.equal(epdaSectorOf(11, "Pharmacy"), EPDA_PHARMACIES_CODE);
  assert.equal(epdaSectorOf(11, "كبار عملاء"), EPDA_PHARMACIES_CODE, "key accounts are pharmacies in EPDA's sheet");
  assert.equal(epdaSectorOf(4, "Hospital"), EPDA_PHARMACIES_CODE);
  assert.equal(epdaSectorOf(2, " Delta approval"), EPDA_PHARMACIES_CODE);
  assert.equal(epdaSectorOf(11, ""), EPDA_PHARMACIES_CODE);
  assert.equal(epdaSectorOf("", ""), EPDA_PHARMACIES_CODE, "an empty who_me is not 1");
}

function eachRowLandsInItsBookUnderItsRealCode() {
  const workbook = epdaBook();
  const base = profileForWorkbook(workbook, real(EPDA_PHARMACIES_CODE));
  assert.ok(base.qtyColumns.includes("qnt"), "the old EPDA layout is the one read");
  const sheet = pickBestSheet(workbook, base);
  assert.ok(sheet);
  assert.equal(sheet.name, "البيانات_الشهرية", "the analysis tab beside the data is never read");
  const split = splitEpdaCombinedSheet(sheet, base);
  assert.ok(split.ok, "the sheet carries who_me and customer_type");
  assert.deepEqual(split.rows, { [EPDA_BULK_CODE]: 2, [EPDA_PHARMACIES_CODE]: 3 });

  const maps = crosswalks();
  const books = [EPDA_BULK_CODE, EPDA_PHARMACIES_CODE].map((code) => {
    const profile = { ...base, distributorCode: code, distributorName: real(code).distributorName };
    return { code, result: normalizeRows(sheet, profile, maps, { includeRow: (r) => split.sectorByRow.get(r) === code }) };
  });
  const [bulk, pharmacies] = books;
  assert.deepEqual(bulk.result.coded.map((r) => r.qty).sort((a, b) => a - b), [25, 15000], "Sinai (جملة) and Orient Group (who_me 1) are bulk");
  assert.deepEqual(pharmacies.result.coded.map((r) => r.qty).sort((a, b) => a - b), [2, 3, 5], "pharmacy, key account and Delta approval rows are pharmacies");
  for (const book of books) {
    assert.ok(book.result.coded.every((r) => r.distributorCode === book.code), `every ${book.code} row carries ${book.code}, never ${EPDA_COMBINED_CODE}`);
    assert.ok(book.result.coded.every((r) => r.invoiceDate === "2026-11"), "11/8/2026 is read month-first: 8 November");
    assert.ok(book.result.coded.every((r) => r.productCode === PRODUCT && r.brickId === BRICK), "products and customers resolve under the book's own code");
  }
  assert.equal(bulk.result.coded.length + pharmacies.result.coded.length, 5, "no row is read twice or dropped");
}

function theOctoberLayoutIsRefusedInWords() {
  const workbook = epdaBook(["BranchID", "branchName", "Transdate", "TerritoryName", "AccountSerial", "AccountName", "Address", "ProductSerial", "ProductName", "SalesOrReturnQty", "SalesOrReturnBonus", "LineValue"]);
  const base = profileForWorkbook(workbook, real(EPDA_PHARMACIES_CODE));
  const sheet = pickBestSheet(workbook, base);
  assert.ok(sheet);
  const split = splitEpdaCombinedSheet(sheet, base);
  assert.equal(split.ok, false);
  assert.ok(!split.ok && split.message.includes('"who_me"') && split.message.includes('"customer_type"'), "the refusal names both missing columns");
}

function itIsAChoiceOnTheNormalizerNeverADistributor() {
  assert.equal(isEpdaCombinedCode(" ep-all "), true);
  assert.equal(isEpdaCombinedCode("EP-PHS"), false);
  assert.equal(isReadOffTheSheetCode(EPDA_COMBINED_CODE), true);
  assert.equal(isReadOffTheSheetCode(PHOENIX_TEMPLATE_CODE), true);
  assert.equal(isReadOffTheSheetCode("EP-BK"), false);
  assert.equal(salesDistributorCode(EPDA_COMBINED_CODE), EPDA_COMBINED_CODE, "never swapped for one book on the screen — the recognizer splits it");

  const options = listNormalizerSourceOptions();
  assert.equal(options.filter((o) => o.code === EPDA_COMBINED_CODE).length, 1, "offered once");
  assert.equal(options.find((o) => o.code === EPDA_COMBINED_CODE)?.name, EPDA_COMBINED_NAME);
  const at = options.findIndex((o) => o.code === EPDA_COMBINED_CODE);
  assert.ok(["EP-BK", "EP-PHS", "EP-BK-2", "EP-PHS-2"].includes(options[at - 1]?.code ?? ""), "offered right after EPDA's own options");
  assert.equal(listNormalizerDistributors().some((d) => d.code === EPDA_COMBINED_CODE), false, "never a profiled distributor (the Sales Upload list)");
  assert.deepEqual(withEpdaCombined([{ code: "PS", name: "Overseas" }]).map((o) => o.code), ["PS", EPDA_COMBINED_CODE], "appended when no EPDA option is listed");

  // The recognizer is what splits it; it must read the sheet with EPDA's layout and refuse the October one.
  const recognize = stripComments(readFileSync("src/lib/sales/recognize.ts", "utf8"));
  assert.match(recognize, /isEpdaCombinedCode\(distributorCode\)/);
  assert.match(recognize, /splitEpdaCombinedSheet\(sheet, profile\)/);
  assert.match(recognize, /includeRow: \(r\) => sectors\.get\(r\) === book\.code/);
}

export async function runNormalizerEpdaCombinedTests() {
  theRuleIsEpdasOwn();
  eachRowLandsInItsBookUnderItsRealCode();
  theOctoberLayoutIsRefusedInWords();
  itIsAChoiceOnTheNormalizerNeverADistributor();
}
