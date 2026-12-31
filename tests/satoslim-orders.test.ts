import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  canManageSatoslimWhatsApp,
  canSeeSatoslimMetaHealth,
  canViewSatoslimChats,
  canViewSatoslimDashboard,
  SATOSLIM_CHATS_HR_IDS,
  SATOSLIM_DASHBOARD_HR_IDS,
  SATOSLIM_DASHBOARD_ROLES,
} from "../src/lib/satoslim-orders/access.ts";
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
import ExcelJS from "exceljs";

import { buildSatoslimOrdersExport, localPhoneOf, SATOSLIM_ORDERS_DETAILS_PENDING, type SatoslimOrderExportRow } from "../src/lib/satoslim-orders/orders-workbook.ts";
import { calendarDayOf, liveOrdersNote, parseSummary, rangeDates, SATOSLIM_STORE_FLOOR, satoslimPeriodOf } from "../src/lib/satoslim-orders/summary-shape.ts";
import { offerPickedLabel, whatsAppStateLabel } from "../src/lib/satoslim-orders/whatsapp/rules.ts";
import { runSatoslimOrdersSync } from "../src/lib/satoslim-orders/sync.ts";
import { backfillComplete, backfillNumbers, DETAILS_READS_PER_RUN, detailsReadsFor } from "../src/lib/satoslim-orders/sync-plan.ts";
import { withPostgrestStandIn, type StandIn } from "./support/postgrest-stand-in.ts";

/**
 * SATOSLIM ONLINE ORDERS (owner, 6 Dec 2026): the agency's Easy Orders store copied into Phoenix every two minutes,
 * a dashboard for the CEO, the Finance Manager and the Marketing Manager, the agency's returns sheet, and a
 * 08:30 email to the CEO copied to the Finance and Admin Manager, the Marketing Manager, OF-0001 and the HR Manager.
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
  assert.deepEqual(
    splitGovernorate("الاسماعيلية (مركز الاسماعيلية)"),
    { governorate: "الإسماعيلية", district: "مركز الإسماعيلية" },
    "an order from before the store's Ismailia fix reads as the one Ismailia, district included",
  );
  assert.deepEqual(splitGovernorate("الإسماعيلية (فايد)"), { governorate: "الإسماعيلية", district: "فايد" });
  assert.deepEqual(splitGovernorate("الجيزه"), { governorate: "الجيزة", district: null }, "Giza written with ه is the one Giza");
  assert.deepEqual(splitGovernorate("الجيزه (الهرم)"), { governorate: "الجيزة", district: "الهرم" });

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
    address: "  12 شارع   الهرم\n الدور الثالث ",
    utm_source: "fb",
    cart_items: [{ price: 180, quantity: 3, product: { name: "Satoslim" } }],
  });
  assert.equal(row.order_number, 25411);
  assert.equal(row.units, 3);
  // The orders export (owner, 7 Dec 2026) carries the full name, the address and the phone as typed.
  assert.equal(row.customer_name, "محمد أحمد", "the full name is kept for the export, not only the first word");
  assert.equal(row.customer_address, "12 شارع الهرم الدور الثالث", "the address is kept, its spacing folded");
  assert.equal(row.customer_phone_typed, "01012345678");
  assert.equal(row.details_copied, true, "an order copied now never waits for the details pass");
  assert.equal(normalizeEasyOrder({ id: "00000000-0000-0000-0000-000000000002", short_id: 1, created_at: "2026-12-06T10:00:00Z", status: "pending", cost: 0, shipping_cost: 0, total_cost: 0, cart_items: [], address: "x".repeat(900) }).customer_address?.length, 600, "an address is capped");

  // Orders copied before 7 Dec are re-read for their details, inside the run's read budget.
  assert.equal(detailsReadsFor(30), DETAILS_READS_PER_RUN);
  assert.equal(detailsReadsFor(5), 5, "never more reads than the budget has left");
  assert.equal(detailsReadsFor(0), 0);
  assert.equal(detailsReadsFor(-3), 0);
  assert.equal(row.customer_phone, "+201012345678");
  assert.equal(row.customer_first_name, "محمد");
  assert.equal(row.traffic_source, "Facebook");
  // Until 7 Dec only the first name was kept; the export (owner, 7 Dec 2026) keeps the full name too. The IP
  // address the store records is still never copied.
  const withIp = normalizeEasyOrder({ ...({ ip: "203.0.113.9" } as object), id: "00000000-0000-0000-0000-000000000003", short_id: 2, created_at: "2026-12-06T10:00:00Z", status: "pending", cost: 0, shipping_cost: 0, total_cost: 0, cart_items: [] });
  assert.ok(!JSON.stringify(withIp).includes("203.0.113.9"), "the buyer's IP address is never copied");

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
  // Owner, 7 Dec 2026: OF-0001 (the Admin Assistant) holds the plain Employee role — added by HR id,
  // never by widening the Employee role.
  assert.deepEqual([...SATOSLIM_DASHBOARD_HR_IDS], ["OF-0001"]);
  assert.equal(canViewSatoslimDashboard("Employee", "OF-0001"), true, "Abdelnaser Aqladios sees the Satoslim dashboard");
  assert.equal(canViewSatoslimDashboard("Employee", " of-0001 "), true, "the HR id is matched without case or spaces");
  assert.equal(canViewSatoslimDashboard("Employee", "OF-0002"), false, "another Employee does not");
  assert.equal(canViewSatoslimDashboard("Employee", null), false);
  assert.equal(canViewSatoslimDashboard("Employee"), false, "the Employee role alone never opens it");
  assert.equal(canManageSatoslimWhatsApp("Super Admin"), true);
  assert.equal(canManageSatoslimWhatsApp("CEO"), false, "the WhatsApp replies are the Super Admin's alone");
  // 🔒 Meta account health is the Super Admin's alone (owner, 8 Dec 2026): never the dashboard's other seats.
  assert.equal(canSeeSatoslimMetaHealth("Super Admin"), true);
  for (const role of ["CEO", "Finance Manager", "Marketing Manager", "Employee"] as const) assert.equal(canSeeSatoslimMetaHealth(role), false, `${role} does not see Meta account health`);
  // 🔒 The WhatsApp chats page (owner, 8 Dec 2026): the Super Admin and OF-0001, by HR id; nobody else.
  assert.deepEqual([...SATOSLIM_CHATS_HR_IDS], ["OF-0001"]);
  assert.equal(canViewSatoslimChats("Super Admin"), true);
  assert.equal(canViewSatoslimChats("Employee", "OF-0001"), true, "Abdelnaser Aqladios reads the chats");
  assert.equal(canViewSatoslimChats("Employee", " of-0001 "), true, "matched without case or spaces");
  for (const role of ["CEO", "Finance Manager", "Marketing Manager", "Employee", "HR Operations"] as const) assert.equal(canViewSatoslimChats(role), false, `${role} does not read the buyers' chats`);
  assert.equal(canViewSatoslimChats("Employee", "OF-0002"), false, "another Employee does not");
  assert.equal(canViewSatoslimChats("Finance Manager", "B-185"), false, "the Finance Manager, though a dashboard seat, does not");

  // ── What each order's WhatsApp says (owner, 8 Dec 2026: "the export shows pending for everything") ──
  const chat = (over: Partial<Parameters<typeof whatsAppStateLabel>[0] & object>) => ({ buyer_decision: null, failure: null, last_inbound_at: null, status: "sent", ...over });
  assert.equal(whatsAppStateLabel(null), "No WhatsApp sent", "an order the bot never wrote to");
  assert.equal(whatsAppStateLabel(chat({ buyer_decision: "confirmed", status: "done" })), "Confirmed");
  assert.equal(whatsAppStateLabel(chat({ buyer_decision: "cancel", status: "done" })), "Cancelled");
  assert.equal(whatsAppStateLabel(chat({ buyer_decision: "change", status: "open" })), "Change requested");
  assert.equal(whatsAppStateLabel(chat({})), "No reply", "sent and never answered");
  assert.equal(whatsAppStateLabel(chat({ last_inbound_at: "2026-12-08T10:00:00Z", status: "open" })), "Replied, no decision");
  assert.equal(whatsAppStateLabel(chat({ failure: "the number is not on WhatsApp", status: "failed" })), "Not sent: the number is not on WhatsApp");
  assert.equal(whatsAppStateLabel(chat({ status: "skipped" })), "Not sent");
  assert.equal(offerPickedLabel({ offer_choice: { boxes: 3, price: 660 } }), "3 boxes · 660 EGP");
  assert.equal(offerPickedLabel({ offer_choice: { boxes: 1, price: 330 } }), "1 box · 330 EGP");
  assert.equal(offerPickedLabel({}), "", "no offer, an empty cell");

  // ── Date ranges and the summary shape ─────────────────────────────────────────────────────
  assert.deepEqual(rangeDates("yesterday", "2026-12-01"), { from: "2026-11-30", to: "2026-11-30" });
  assert.deepEqual(rangeDates("last-month", "2026-12-06"), { from: "2026-11-01", to: "2026-11-30" });
  assert.equal(parseSummary(null).totals.orders, 0);
  assert.equal(parseSummary(null).totals.canceled, 0);

  // ── Live orders only (owner, 10 Dec 2026: "fix the system to what it should be doing") ──────────────────────
  // The summary counts each buyer's LIVE order once: canceled orders apart, Phoenix's replacement on the buyer's day.
  const live = parseSummary({ totals: { orders: 32, units: 68, canceled: 7, canceled_units: 11 } });
  assert.deepEqual([live.totals.canceled, live.totals.canceled_units], [7, 11], "the canceled orders and their boxes are read apart");
  assert.equal(liveOrdersNote(live.totals), "Live on the store · 7 canceled orders left out");
  assert.equal(liveOrdersNote(parseSummary({ totals: { orders: 5 } }).totals), "Live on the store, none canceled");
  const summarySql = readFileSync("supabase/migrations/20261210212024_satoslim_summary_live_orders.sql", "utf8");
  assert.ok(summarySql.includes("o as (") && summarySql.includes("select * from all_o where not is_canceled"), "every figure but statuses reads the live orders");
  assert.match(summarySql, /from all_o group by status/, "the status table still shows the store as it is, canceled included");
  assert.match(summarySql, /answers->'easy_orders'->'replacement'->>'order_number'/, "a replacement is mapped to its buyer's order");
  assert.ok(summarySql.includes("coalesce((buyer.ordered_at at time zone 'Africa/Cairo')::date"), "and counts on the buyer's own day");
  assert.equal(SATOSLIM_STORE_FLOOR, "2025-01-01");
  assert.deepEqual(rangeDates("all", "2026-12-08"), { from: "2025-01-01", to: "2026-12-08" }, "since the store opened");

  // ── A period the viewer chooses (owner, 10 Dec 2026: "from 8 December to 9 December, and the export") ──────────
  const ask = (from: string, to: string, range = "") => satoslimPeriodOf({ range, from, to }, "2026-12-10");
  assert.deepEqual(ask("2026-12-08", "2026-12-09"), { range: "custom", from: "2026-12-08", to: "2026-12-09" }, "8 to 9 December, as asked");
  assert.deepEqual(ask("2026-12-08", "2026-12-09", "7d"), { range: "custom", from: "2026-12-08", to: "2026-12-09" }, "chosen days outrank ?range=");
  assert.deepEqual(ask("2026-12-09", "2026-12-08"), { range: "custom", from: "2026-12-08", to: "2026-12-09" }, "backwards days are swapped");
  assert.deepEqual(ask("2026-12-08", ""), { range: "custom", from: "2026-12-08", to: "2026-12-10" }, "no end: up to today");
  assert.deepEqual(ask("", "2026-12-05"), { range: "custom", from: "2026-12-05", to: "2026-12-05" }, "no start: that one day");
  assert.deepEqual(ask("2024-06-01", "2030-01-01"), { range: "custom", from: SATOSLIM_STORE_FLOOR, to: "2026-12-10" }, "held between the floor and today");
  assert.deepEqual(ask("2027-01-01", ""), { range: "custom", from: "2026-12-10", to: "2026-12-10" }, "a day still to come is today");
  assert.deepEqual(ask("", "", "yesterday"), { range: "yesterday", from: "2026-12-09", to: "2026-12-09" }, "no days: the named range");
  assert.deepEqual(ask("rubbish", "2026-02-30", "nonsense"), { range: "month", from: "2026-12-01", to: "2026-12-10" }, "nothing real: This month");
  assert.equal(calendarDayOf("2026-02-30"), null);
  assert.equal(calendarDayOf("2026-12-08"), "2026-12-08");
  const dashboard = readFileSync("src/components/admin/satoslim/satoslim-dashboard.tsx", "utf8");
  assert.match(dashboard, /<input name="from" type="date"/, "the dashboard offers a From day");
  assert.match(dashboard, /<input name="to" type="date"/, "the dashboard offers a To day");
  assert.ok(dashboard.includes("/api/admin/satoslim/orders/export?from=${from}&to=${to}"), "the export follows the chosen days");
  const exportRoute = readFileSync("app/api/admin/satoslim/orders/export/route.ts", "utf8");
  assert.ok(!/MAX_DAYS/.test(exportRoute), "🔒 no day cap: \"Since the store opened\" (about 707 days) exports again");
  assert.match(exportRoute, /from < SATOSLIM_STORE_FLOOR/, "only a period before the store opened is refused");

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
  assert.ok(sender.includes('SATOSLIM_DAILY_REPORT_CC_HR_IDS = ["B-185", "A-9", "OF-0001", "B-10"]'), "CC: the Finance and Admin Manager, the Marketing Manager, Abdelnaser Aqladios and the HR Manager (10 Dec 2026)");
  assert.ok(readFileSync("src/lib/observability/job-schedule.ts", "utf8").includes('{ slug: "phoenix-satoslim-daily-report", kind: "cron", schedule: "30 8 * * *"'), "the email is due at 08:30 Cairo");
  assert.ok(readFileSync("scripts/cronjob-sync.mjs", "utf8").includes("schedule: { hours: [8], minutes: [30], mdays: [-1], months: [-1], wdays: [-1] }"), "cron-job.org fires it at 08:30");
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
      { orderNumber: 25402, returnedOn: "2026-12-06", reason: "Wrong address", orderedOn: "2026-12-03", governorate: "Giza", status: "Delivered", units: 2, productsValue: 495, uploadedBy: "Abdelnaser Aqladios", uploadedAt: "2026-12-06T08:00:00Z", sourceFile: "returns.xlsx" },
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

  // ── The orders export (owner, 7 Dec 2026): every detail, a filter on every column, totals of the rows shown ──
  assert.equal(localPhoneOf("+201012345678", "+20 101 234 5678"), "01012345678", "a phone reads the way Egypt writes it");
  assert.equal(localPhoneOf(null, " 0223456789 "), "0223456789", "a landline the WhatsApp step cannot use is still exported as typed");
  assert.equal(localPhoneOf(null, null), null);
  const orderRow = (over: Partial<SatoslimOrderExportRow>): SatoslimOrderExportRow => ({
    orderNumber: 25430, orderedAt: "2026-12-06T22:30:00Z", status: "Delivered", whatsAppStatus: "Confirmed", offerPicked: "", sentToEasyOrders: "", buyerName: "محمد أحمد", phone: "01012345678",
    governorate: "الجيزة", district: "العمرانية", address: "12 شارع الهرم", addressCorrected: "الجيزة - الدقي - 3 شارع التجربة", items: [{ name: "Satoslim", quantity: 3, unitPrice: 180 }],
    units: 3, productsValue: 540, shippingValue: 60, totalValue: 600, paymentMethod: "cod", paymentStatus: "pending",
    trafficSource: "Facebook", campaign: "winter", lowQuality: false, returnedOn: null, returnReason: null,
    updatedAt: "2026-12-07T08:00:00Z", detailsCopied: true, ...over,
  });
  const ordersBook = buildSatoslimOrdersExport(
    [orderRow({}), orderRow({ orderNumber: 1200, status: "Pending", whatsAppStatus: "No WhatsApp sent", offerPicked: "3 boxes · 660 EGP", sentToEasyOrders: "Waiting for the Easy Orders key", buyerName: null, address: null, addressCorrected: "", detailsCopied: false, units: 2, productsValue: 360, shippingValue: 50, totalValue: 410, returnedOn: "2026-12-05", returnReason: "رفض الاستلام" })],
    { from: "2026-12-01", to: "2026-12-07", generatedAtIso: "2026-12-07T08:30:00Z" },
  );
  const reread = new ExcelJS.Workbook();
  await reread.xlsx.load(Buffer.from(await ordersBook.xlsx.writeBuffer()) as unknown as ArrayBuffer);
  const ordersSheet = reread.getWorksheet("Orders");
  assert.ok(ordersSheet && reread.getWorksheet("Summary"), "an Orders sheet and a Summary sheet");
  let headerAt = 0;
  ordersSheet.eachRow((line, n) => {
    if (!headerAt && line.getCell(1).value === "Order #") headerAt = n;
  });
  assert.ok(headerAt > 0, "the header row is written");
  const headers = (ordersSheet.getRow(headerAt).values as unknown[]).slice(1);
  for (const name of ["WhatsApp status", "Easy Orders status", "Offer picked on WhatsApp", "Sent to Easy Orders", "Buyer name", "Phone", "Governorate", "District", "Address", "Items", "Total paid (EGP)", "Payment method", "Returned on", "Return reason"]) {
    assert.ok(headers.includes(name), `the export carries ${name}`);
  }
  assert.ok(ordersSheet.autoFilter, "every column can be filtered");
  assert.equal(ordersSheet.views[0]?.state, "frozen", "the header stays on screen while scrolling");
  const col = (name: string) => headers.indexOf(name) + 1;
  const first = ordersSheet.getRow(headerAt + 1);
  const second = ordersSheet.getRow(headerAt + 2);
  assert.equal(first.getCell(1).value, 25430, "newest first, as given");
  assert.equal(first.getCell(col("Phone")).value, "01012345678");
  assert.equal(first.getCell(col("Address")).value, "12 شارع الهرم");
  assert.equal(col("Address corrected on WhatsApp"), col("Address") + 1, "an address corrected on WhatsApp stands beside the typed one");
  assert.equal(first.getCell(col("Address corrected on WhatsApp")).value, "الجيزة - الدقي - 3 شارع التجربة");
  assert.ok(!second.getCell(col("Address corrected on WhatsApp")).value, "and is blank when the buyer corrected nothing");
  assert.match(String(first.getCell(col("Items")).value), /Satoslim × 3 @ 180\.00 EGP/);
  assert.equal(second.getCell(col("Buyer name")).value, SATOSLIM_ORDERS_DETAILS_PENDING, "an order not yet re-read says so, never a blank");
  assert.equal(second.getCell(col("Address")).value, SATOSLIM_ORDERS_DETAILS_PENDING);
  assert.equal(second.getCell(col("Return reason")).value, "رفض الاستلام");
  assert.ok(!headers.includes("Status"), "the store's own status is named for what it is");
  assert.equal(col("WhatsApp status"), col("Ordered on (Cairo)") + 1, "what the buyer told the bot comes right after the date");
  assert.equal(first.getCell(col("WhatsApp status")).value, "Confirmed");
  assert.equal(first.getCell(col("Easy Orders status")).value, "Delivered", "beside the store's own status");
  assert.equal(second.getCell(col("WhatsApp status")).value, "No WhatsApp sent");
  assert.equal(second.getCell(col("Easy Orders status")).value, "Pending");
  assert.equal(second.getCell(col("Offer picked on WhatsApp")).value, "3 boxes · 660 EGP");
  assert.equal(second.getCell(col("Sent to Easy Orders")).value, "Waiting for the Easy Orders key");
  const summaryWords: unknown[] = [];
  reread.getWorksheet("Summary")!.eachRow((line) => summaryWords.push(...(line.values as unknown[])));
  assert.ok(summaryWords.includes("WhatsApp status"), "the Summary sums the period by WhatsApp status too");
  assert.ok((second.getCell(col("Returned on")).value as Date) instanceof Date, "the return date sits in its own column, found by its header");
  const totalsCell = ordersSheet.getRow(headerAt - 1).getCell(col("Total paid (EGP)")).value as { formula?: string; result?: number };
  assert.match(totalsCell.formula ?? "", /^SUBTOTAL\(109,/, "the totals follow the filter");
  assert.equal(totalsCell.result, 1010, "and open showing the whole period's figure");
  const countCell = ordersSheet.getRow(headerAt - 1).getCell(1).value as { formula?: string; result?: number };
  assert.match(countCell.formula ?? "", /^SUBTOTAL\(103,/);
  assert.equal(countCell.result, 2);
  const route = readFileSync("app/api/admin/satoslim/orders/export/route.ts", "utf8");
  assert.match(route, /entityType: "satoslim_orders_export"/, "every orders export is audited");

  // Every door asks the same helper WITH the HR id, so OF-0001 is let in everywhere or nowhere.
  for (const file of [
    "app/(admin)/admin/satoslim/page.tsx",
    "app/employee-portals/satoslim/page.tsx",
    "app/api/admin/satoslim/returns/route.ts",
    "app/api/admin/satoslim/returns/template/route.ts",
    "app/api/admin/satoslim/returns/export/route.ts",
    "app/api/admin/satoslim/orders/export/route.ts",
  ]) {
    assert.match(readFileSync(file, "utf8"), /canViewSatoslimDashboard\(access\.role, access\.hrId\)/, `${file} passes the HR id`);
  }
  assert.match(
    readFileSync("src/lib/employee-portal/navigation.ts", "utf8"),
    /showSatoslimTab = canViewSatoslimDashboard\(resolvedRole, viewerHrId\)/,
    "the portal rail offers the row to exactly the people the page lets in",
  );

  await checkTheSync();
}

// ── The sync itself: the in-memory database, with Easy Orders stood in above it ─────────────────────────────

const notThere = () => new Response(JSON.stringify({ message: "record not found" }), { status: 400 });
const orderNumbered = (n: number) =>
  new Response(
    JSON.stringify({
      cart_items: [{ price: 330, product: { name: "Satoslim" }, quantity: 1 }],
      cost: 330,
      created_at: new Date().toISOString(),
      id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
      shipping_cost: 0,
      short_id: n,
      status: "pending",
      total_cost: 330,
    }),
    { headers: { "content-type": "application/json" }, status: 200 },
  );

/** Phoenix holds order 100, placed this many hours ago, and has read the whole history behind it. */
function holdingOrder100(placedHoursAgo: number): StandIn {
  return {
    tables: {
      satoslim_online_orders: [{ details_copied: true, easy_orders_id: "eo-100", order_number: 100, ordered_at: new Date(Date.now() - placedHoursAgo * 3_600_000).toISOString() }],
      satoslim_order_sync_state: [{ backfill_floor: 1, id: 1, last_error: null, newest_number: 100 }],
    },
  };
}

/** One run of the sync; `easyOrders` says what each order number is answered, and every number asked is returned. */
async function syncAgainst(world: StandIn, easyOrders: (orderNumber: number) => Response) {
  const asked: number[] = [];
  let result: Awaited<ReturnType<typeof runSatoslimOrdersSync>> | null = null;
  await withPostgrestStandIn(
    world,
    async () => {
      const database = globalThis.fetch;
      globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const match = /api\.easy-orders\.net\/.*\/orders\/short\/(\d+)$/.exec(String(input instanceof Request ? input.url : input));
        if (!match) return database(input, init);
        asked.push(Number(match[1]));
        return easyOrders(Number(match[1]));
      }) as typeof fetch;
      try {
        result = await runSatoslimOrdersSync();
      } finally {
        globalThis.fetch = database;
      }
    },
    { env: { EASY_ORDERS_API_KEY: "test-key" } },
  );
  const ran = result as Awaited<ReturnType<typeof runSatoslimOrdersSync>> | null;
  if (!ran || !ran.ran) throw new Error("the sync did not run");
  return { asked, ran, state: world.tables.satoslim_order_sync_state![0]! };
}

async function checkTheSync(): Promise<void> {
  // 🔴 Three test orders deleted side by side, then a real order. The read gave up after two missing numbers and
  // started from the same place on every run: the real order, and every later one, never reached Phoenix.
  {
    const world = holdingOrder100(1);
    const { ran, state } = await syncAgainst(world, (n) => (n === 104 ? orderNumbered(104) : notThere()));
    assert.equal(ran.newOrders, 1, "🔴 the order behind a run of deleted numbers is copied");
    assert.deepEqual([ran.newest, state.newest_number, ran.stoppedBy], [104, 104, "caught-up"]);
    assert.ok(world.tables.satoslim_online_orders!.some((row) => row.order_number === 104));
    assert.deepEqual(ran.freshOrders.map((row) => row.order_number), [104], "and it is offered for its WhatsApp message");
  }

  // 🔴 A held order is read again, so a status the agency set on the store reaches the figures (19 Dec 2026 audit: not
  // one of 8,118 orders had been). A refreshed order is never offered for a second WhatsApp message.
  {
    const world = holdingOrder100(30);
    world.tables.satoslim_online_orders![0]!.status = "pending";
    const { asked, ran } = await syncAgainst(world, (n) => (n === 100 ? new Response(JSON.stringify({ cart_items: [{ price: 330, product: { name: "Satoslim" }, quantity: 1 }], cost: 330, created_at: new Date(Date.now() - 30 * 3_600_000).toISOString(), id: "eo-100", shipping_cost: 0, short_id: 100, status: "canceled", total_cost: 330 }), { headers: { "content-type": "application/json" }, status: 200 }) : notThere()));
    assert.ok(asked.includes(100), "the held order is asked for again");
    assert.equal(ran.refreshed, 1);
    assert.equal(world.tables.satoslim_online_orders!.find((row) => row.order_number === 100)?.status, "canceled", "🔴 the agency's cancel reaches Phoenix");
    assert.deepEqual(ran.freshOrders, [], "a refreshed order is never greeted again");
    const old = holdingOrder100(15 * 24);
    const past = await syncAgainst(old, notThere);
    assert.equal(past.asked.includes(100), false, "an order older than the fortnight is left alone");
  }

  // With no new order for six hours the read looks further still; after a day the state says so.
  {
    const quiet = await syncAgainst(holdingOrder100(7), notThere);
    const ahead = (asked: number[]) => asked.filter((n) => n > 100).length;
    assert.deepEqual([ahead(quiet.asked), quiet.ran.error ?? null, quiet.state.last_error], [20, null, null], "seven quiet hours: twenty numbers ahead are read");
    assert.deepEqual(quiet.asked.filter((n) => n <= 100), [100], "🔴 and the held order of the last fortnight is read again (19 Dec 2026 audit)");
    const silent = await syncAgainst(holdingOrder100(25), notThere);
    assert.match(String(silent.ran.error), /no order newer than number 100 has been found for more than a day/, "🔴 a day with no new order is said, never a silent caught-up");
    assert.equal(silent.state.last_error, silent.ran.error, "and it is in the state the dashboard reads");
    const busy = await syncAgainst(holdingOrder100(1), notThere);
    assert.deepEqual([ahead(busy.asked), busy.ran.error ?? null], [8, null], "an hour after the last order nothing is wrong: eight numbers are read");
  }

  // 🔴 An outage that merely says "not found" is a failure to read again, never a missing order: the history
  // backfill moves past a missing number for good.
  for (const [status, body] of [[500, "route not found"], [400, "store not found"], [502, "upstream not found"]] as const) {
    const outage = await syncAgainst(holdingOrder100(1), () => new Response(body, { status }));
    assert.deepEqual([outage.ran.stoppedBy, outage.asked, outage.state.newest_number], ["failed", [101], 100], `🔴 ${status} "${body}" stops the run as a failure`);
  }
}
