import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { canManageSatoslimWhatsApp, canViewSatoslimDashboard, SATOSLIM_DASHBOARD_HR_IDS, SATOSLIM_DASHBOARD_ROLES } from "../src/lib/satoslim-orders/access.ts";
import { buildDailyReportContent, longDate, staleHours } from "../src/lib/satoslim-orders/daily-report-content.ts";
import {
  egyptianMobileE164,
  firstNameOf,
  normalizeEasyOrder,
  satoslimUnits,
  splitGovernorate,
  trafficSourceOf,
} from "../src/lib/satoslim-orders/normalize.ts";
import { csvToRows, orderNumberOf, parseReturnsRows, returnDateOf } from "../src/lib/satoslim-orders/returns-sheet.ts";
import { buildSatoslimReturnsExport, buildSatoslimReturnsTemplate, sheetRowsOf } from "../src/lib/satoslim-orders/returns-workbook.ts";
import { parseSummary, rangeDates } from "../src/lib/satoslim-orders/summary-shape.ts";
import { backfillComplete, backfillNumbers } from "../src/lib/satoslim-orders/sync-plan.ts";

/**
 * SATOSLIM ONLINE ORDERS (owner, 6 Dec 2026): the agency's Easy Orders store copied into Phoenix every two minutes,
 * a dashboard for the CEO, the Finance Manager and the Marketing Manager, the agency's returns sheet, and a
 * 09:00 email to the CEO copied to the Finance and Admin Manager and the Marketing Manager.
 *
 * What this pins, because each fails quietly:
 *   - the buyer's phone is read in every way Egyptians type it, or the WhatsApp confirmation never goes;
 *   - units of another product are never added to Satoslim's;
 *   - the returns sheet is read by its Arabic headers, and a bad row is reported, never dropped;
 *   - the history backfill walks down to order 1 and stops;
 *   - only the four seats see the dashboard (Satoslim is confidential);
 *   - the email never presents a day with no returns sheet as a bare zero, and never names the buyer.
 */
export async function runSatoslimOrdersTests() {
  // ── The buyer's phone, every way it is typed ───────────────────────────────────────────────
  assert.equal(egyptianMobileE164("01012345678"), "+201012345678");
  assert.equal(egyptianMobileE164("+20 101 234 5678"), "+201012345678");
  assert.equal(egyptianMobileE164("00201112345678"), "+201112345678");
  assert.equal(egyptianMobileE164("201212345678"), "+201212345678");
  assert.equal(egyptianMobileE164("٠١٥٥١٢٣٤٥٦٧"), "+201551234567", "Arabic-Indic digits are a phone too");
  assert.equal(egyptianMobileE164("0223456789"), null, "a Cairo landline is never messaged");
  assert.equal(egyptianMobileE164("01312345678"), null, "013 is not an Egyptian mobile prefix");
  assert.equal(egyptianMobileE164(""), null);

  assert.equal(firstNameOf("  محمد أحمد علي "), "محمد", "only the first word of the name is kept");
  assert.equal(firstNameOf(""), null);

  assert.deepEqual(splitGovernorate("الجيزة (العمرانية)"), { governorate: "الجيزة", district: "العمرانية" });
  assert.deepEqual(splitGovernorate("القاهرة"), { governorate: "القاهرة", district: null });

  assert.equal(trafficSourceOf("fb", null), "Facebook");
  assert.equal(trafficSourceOf("ig", null), "Instagram");
  assert.equal(trafficSourceOf(null, "https://www.tiktok.com/"), "TikTok");
  assert.equal(trafficSourceOf(null, null), "Direct");
  assert.equal(trafficSourceOf("newsletter", null), "Other");

  // ── Units: Satoslim only, never another product's ─────────────────────────────────────────
  assert.equal(
    satoslimUnits([
      { quantity: 3, product: { name: "Satoslim ساتوسليم" } },
      { quantity: 2, product: { name: "Shaker bottle" } },
    ]),
    3,
    "units of different products are never added",
  );

  const row = normalizeEasyOrder({
    id: "00000000-0000-0000-0000-000000000001",
    short_id: 25411,
    created_at: "2026-12-06T10:00:00Z",
    status: "pending",
    cost: 540,
    shipping_cost: 60,
    total_cost: 600,
    government: "الجيزة (العمرانية)",
    full_name: "محمد أحمد",
    phone: "01012345678",
    utm_source: "fb",
    cart_items: [{ price: 180, quantity: 3, product: { name: "Satoslim" } }],
  });
  assert.equal(row.order_number, 25411);
  assert.equal(row.units, 3);
  assert.equal(row.customer_phone, "+201012345678");
  assert.equal(row.customer_first_name, "محمد");
  assert.equal(row.traffic_source, "Facebook");
  const kept = JSON.stringify(row);
  assert.ok(!kept.includes("أحمد"), "nothing of the buyer's name past the first word is kept");

  // ── The returns sheet ─────────────────────────────────────────────────────────────────────
  assert.equal(orderNumberOf("#25,411"), 25411);
  assert.equal(orderNumberOf("٢٥٤١١"), 25411);
  assert.equal(orderNumberOf("abc"), null);
  assert.equal(returnDateOf("5/12/2026"), "2026-12-05", "day first, as Egypt writes it");
  assert.equal(returnDateOf("2026-12-05"), "2026-12-05");
  assert.equal(returnDateOf("31/2/2026"), null);

  const arabic = parseReturnsRows(
    [
      ["رقم الطلب", "التاريخ", "السبب"],
      ["25400", "4/12/2026", "رفض الاستلام"],
      ["٢٥٤٠١", "", ""],
      ["غير معروف", "", ""],
    ],
    "2026-12-05",
  );
  assert.equal(arabic.orderColumn, "رقم الطلب");
  assert.deepEqual(
    arabic.rows.map((r) => [r.orderNumber, r.returnedOn, r.reason]),
    [
      [25400, "2026-12-04", "رفض الاستلام"],
      [25401, "2026-12-05", null],
    ],
  );
  assert.deepEqual(arabic.skipped, [{ line: 4, text: "غير معروف" }], "a row with no order number is reported back");

  const headless = parseReturnsRows([["25400", "x"], ["25401", "y"], ["25402", "z"]], "2026-12-05");
  assert.equal(headless.rows.length, 3, "with no header the column of whole numbers is the order column, first row included");

  assert.deepEqual(csvToRows('Order,Reason\n25400,"refused, at the door"\r\n25401,'), [
    ["Order", "Reason"],
    ["25400", "refused, at the door"],
    ["25401", ""],
  ]);

  // ── The history backfill ──────────────────────────────────────────────────────────────────
  assert.deepEqual(backfillNumbers({ newest: 100, backfillFloor: 50 }, 3), [49, 48, 47]);
  assert.deepEqual(backfillNumbers({ newest: 100, backfillFloor: 3 }, 30), [2, 1], "it stops at order 1");
  assert.deepEqual(backfillNumbers({ newest: 100, backfillFloor: 1 }, 30), []);
  assert.equal(backfillComplete({ newest: 100, backfillFloor: 1 }), true);
  assert.equal(backfillComplete({ newest: null, backfillFloor: null }), false);

  // ── Who sees it ───────────────────────────────────────────────────────────────────────────
  assert.deepEqual([...SATOSLIM_DASHBOARD_ROLES].sort(), ["CEO", "Finance Manager", "Marketing Manager", "Super Admin"]);
  for (const role of ["Medical Rep", "District Manager", "HR Operations", "Manager"] as const) {
    assert.equal(canViewSatoslimDashboard(role), false, `${role} must not see the confidential Satoslim figures`);
  }
  // Owner, 7 Dec 2026: Ahmed Amin (OF-0001, the Admin Assistant) holds the plain Employee role — added by HR id,
  // never by widening the Employee role.
  assert.deepEqual([...SATOSLIM_DASHBOARD_HR_IDS], ["OF-0001"]);
  assert.equal(canViewSatoslimDashboard("Employee", "OF-0001"), true, "Ahmed Amin sees the Satoslim dashboard");
  assert.equal(canViewSatoslimDashboard("Employee", " of-0001 "), true, "the HR id is matched without case or spaces");
  assert.equal(canViewSatoslimDashboard("Employee", "OF-0002"), false, "another Employee does not");
  assert.equal(canViewSatoslimDashboard("Employee", null), false);
  assert.equal(canViewSatoslimDashboard("Employee"), false, "the Employee role alone never opens it");
  assert.equal(canManageSatoslimWhatsApp("Super Admin"), true);
  assert.equal(canManageSatoslimWhatsApp("CEO"), false, "the WhatsApp replies are the Super Admin's alone");

  // ── Date ranges and the summary shape ─────────────────────────────────────────────────────
  assert.deepEqual(rangeDates("yesterday", "2026-12-01"), { from: "2026-11-30", to: "2026-11-30" });
  assert.deepEqual(rangeDates("last-month", "2026-12-06"), { from: "2026-11-01", to: "2026-11-30" });
  assert.equal(parseSummary(null).totals.orders, 0);

  // ── The daily email's content ─────────────────────────────────────────────────────────────
  assert.equal(longDate("2026-12-05"), "Saturday, 5 December 2026");
  const yesterday = parseSummary({
    totals: { orders: 12, units: 20, value: 4200, shipping: 600, low_quality: 0 },
    returns: { orders: 0, units: 0, value: 0, unmatched: 0 },
    governorates: [{ governorate: "القاهرة", orders: 5, units: 8, value: 1700 }],
    sources: [{ source: "Facebook", orders: 9, units: 15, value: 3100 }],
  });
  const month = parseSummary({
    totals: { orders: 60, units: 100, value: 21000, shipping: 3000, low_quality: 1 },
    returns: { orders: 4, units: 6, value: 1200, unmatched: 0 },
  });
  const content = buildDailyReportContent({ day: "2026-12-05", yesterday, monthToDate: month, staleForHours: null });
  assert.match(content.subject, /Saturday, 5 December 2026: 12 orders, 4,200 EGP/);
  assert.match(content.summary, /12 Satoslim online orders came in/);
  const returnsRow = content.rows.find((r) => r.label === "Returns");
  assert.ok(returnsRow && /not loaded/.test(returnsRow.value), "a day with no returns never reads as a bare zero");
  assert.ok(content.rows.some((r) => r.label === "December 2026 so far" && r.value.includes("60 orders")));
  assert.ok(!/stale|refreshed/.test(content.summary));

  const stale = buildDailyReportContent({ day: "2026-12-05", yesterday, monthToDate: month, staleForHours: 5 });
  assert.match(stale.summary, /last refreshed 5 hours ago/, "an old copy says its figures may be incomplete");
  assert.equal(staleHours("2026-12-06T06:00:00Z", new Date("2026-12-06T07:00:00Z")), null);
  assert.equal(staleHours("2026-12-06T02:00:00Z", new Date("2026-12-06T07:00:00Z")), 5);

  // ── The email goes to the three people he named, read live, once a day ─────────────────────
  const sender = readFileSync("src/lib/satoslim-orders/daily-report.ts", "utf8");
  assert.match(sender, /SATOSLIM_DAILY_REPORT_TO_HR_IDS = \["AA"\]/, "To: the CEO");
  assert.match(sender, /SATOSLIM_DAILY_REPORT_CC_HR_IDS = \["B-185", "A-9"\]/, "CC: the Finance and Admin Manager and the Marketing Manager");
  assert.match(sender, /replaceRecipients: true/, "no routing rule may widen the audience of a confidential figure");
  assert.match(sender, /throw new Error\("The Satoslim orders could not be read/, "a failed read is never mailed as no orders");
  assert.ok(!/customer_phone|customer_first_name/.test(sender), "the email never carries the buyer's name or phone");

  // ── The returns template and export (owner, 7 Dec 2026) — both read back through the real reader ────────
  const blank = buildSatoslimReturnsTemplate();
  const blankRead = parseReturnsRows(await sheetRowsOf(Buffer.from(await blank.xlsx.writeBuffer()), "t.xlsx"), "2026-12-07");
  assert.equal(blankRead.rows.length, 0, "the blank template carries no sample row that could load as a return");
  assert.match(blankRead.orderColumn ?? "", /رقم الطلب/, "the template's header is the one the reader looks for");
  const filled = buildSatoslimReturnsTemplate();
  filled.worksheets[0].addRow([25400, new Date("2026-12-05T00:00:00Z"), "رفض الاستلام"]);
  filled.worksheets[0].addRow(["٢٥٤٠١", null, null]);
  const filledRead = parseReturnsRows(await sheetRowsOf(Buffer.from(await filled.xlsx.writeBuffer()), "t.xlsx"), "2026-12-07");
  assert.deepEqual(filledRead.rows, [
    { orderNumber: 25400, returnedOn: "2026-12-05", reason: "رفض الاستلام" },
    { orderNumber: 25401, returnedOn: "2026-12-07", reason: null },
  ], "a filled template loads: its date, else the date picked at upload");
  assert.deepEqual(filledRead.skipped, []);

  const exported = buildSatoslimReturnsExport(
    [
      { orderNumber: 25402, returnedOn: "2026-12-06", reason: "Wrong address", orderedOn: "2026-12-03", governorate: "Giza", status: "Delivered", units: 2, productsValue: 495, uploadedBy: "Ahmed Amin", uploadedAt: "2026-12-06T08:00:00Z", sourceFile: "returns.xlsx" },
      { orderNumber: 9, returnedOn: "2026-12-05", reason: null, orderedOn: null, governorate: null, status: null, units: null, productsValue: null, uploadedBy: null, uploadedAt: null, sourceFile: null },
    ],
    { from: "2026-12-01", to: "2026-12-07" },
  );
  const exportCells = await sheetRowsOf(Buffer.from(await exported.xlsx.writeBuffer()), "e.xlsx");
  const reloaded = parseReturnsRows(exportCells, "2026-12-07");
  assert.deepEqual(reloaded.rows, [
    { orderNumber: 25402, returnedOn: "2026-12-06", reason: "Wrong address" },
    { orderNumber: 9, returnedOn: "2026-12-05", reason: null },
  ], "an exported sheet loads back unchanged");
  assert.deepEqual(reloaded.skipped, [], "the total line is never read back as a row with no order number");
  const totalLine = exportCells[exportCells.length - 1];
  assert.equal(totalLine[6], 2, "the boxes total counts only the returns whose order Phoenix holds");
  assert.equal(totalLine[7], 495);

  // Every door asks the same helper WITH the HR id, so Ahmed Amin is let in everywhere or nowhere.
  for (const file of [
    "app/(admin)/admin/satoslim/page.tsx",
    "app/employee-portals/satoslim/page.tsx",
    "app/api/admin/satoslim/returns/route.ts",
    "app/api/admin/satoslim/returns/template/route.ts",
    "app/api/admin/satoslim/returns/export/route.ts",
  ]) {
    assert.match(readFileSync(file, "utf8"), /canViewSatoslimDashboard\(access\.role, access\.hrId\)/, `${file} passes the HR id`);
  }
  assert.match(
    readFileSync("src/lib/employee-portal/navigation.ts", "utf8"),
    /showSatoslimTab = canViewSatoslimDashboard\(resolvedRole, viewerHrId\)/,
    "the portal rail offers the row to exactly the people the page lets in",
  );
}
