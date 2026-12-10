import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";

import {
  renderSatoslimReportBlocks,
  SATOSLIM_EMAIL_BOX_PATH,
  SATOSLIM_EMAIL_COLOURS,
  satoslimEmailBoxUrl,
} from "../src/emails/satoslim-daily-email.ts";
import { sanitizeEmailTemplateHtml } from "../src/lib/email/email-safety.ts";
import { renderEmailTemplate, type EmailTemplateDefinition } from "../src/lib/email-templates/service.ts";
import { buildDailyReportContent, buildPeriodReportContent, changeText, satoslimPeriodDue } from "../src/lib/satoslim-orders/daily-report-content.ts";
import { parseSummary } from "../src/lib/satoslim-orders/summary-shape.ts";
import { stripComments } from "./support/comment-strip.ts";

/**
 * THE SATOSLIM DAILY EMAIL WEARS SATOSLIM'S OWN IDENTITY, AND EVERY TABLE IN IT IS A ZEBRA TABLE.
 *
 * Owner, 10 Dec 2026: "make a new identity for the Satoslim to be sent to the email with it … very premium
 * polished, and of course any table is a zebra table, premium polished table."
 *
 * The figures and tables reach the email as {{detailsTable}}, and the whole body then goes through
 * sanitizeEmailTemplateHtml, which keeps a short list of style properties. A stripe or a rule the sanitizer
 * dropped would leave a plain table while every test of the builder stayed green, so everything below is
 * asserted on what comes OUT of the real sanitizer, and the whole email through the real renderEmailTemplate
 * with the template's shipped default wording. The test loader stubs the shared Phoenix layout; the Satoslim
 * document imports nothing from it, so what is asserted here is the document a recipient opens.
 */

/** The shipped default for this key, read from source (the record is not exported). */
function shippedDefault(): EmailTemplateDefinition {
  const source = readFileSync("src/lib/email-templates/service.ts", "utf8");
  const start = source.indexOf("\n  satoslim_daily_report: {\n");
  assert.notEqual(start, -1, "service.ts keeps a default for satoslim_daily_report");
  const block = source.slice(start, source.indexOf("\n  },\n", start));
  const field = (name: string): string => {
    const match = new RegExp(`^ {4}${name}: (".*"),$`, "m").exec(block);
    assert.ok(match, `the default declares ${name}`);
    return JSON.parse(match[1]) as string;
  };
  return {
    bodyHtml: field("bodyHtml"),
    bodyText: field("bodyText"),
    closingText: field("closingText"),
    description: field("description"),
    greeting: field("greeting"),
    isActive: true,
    previewText: field("previewText"),
    subject: field("subject"),
    templateKey: "satoslim_daily_report",
    templateName: field("templateName"),
  };
}

const count = (haystack: string, needle: string) => haystack.split(needle).length - 1;

export function runSatoslimDailyEmailTests() {
  const governorates = ["القاهرة", "الجيزة", "الإسكندرية", "الدقهلية", "الشرقية", "المنوفية", "أسيوط", "سوهاج"].map((governorate, i) => ({
    governorate,
    orders: 8 - i,
    units: 12 - i,
    value: 3000 - i * 300,
  }));
  const yesterday = parseSummary({
    totals: { orders: 36, units: 60, value: 18600, shipping: 1800, low_quality: 0, canceled: 3, canceled_units: 5 },
    returns: { orders: 0, units: 0, value: 0, unmatched: 0 },
    governorates,
    sources: [
      { source: "Facebook", orders: 24, units: 40, value: 12400 },
      { source: "Instagram", orders: 12, units: 20, value: 6200 },
    ],
    bundles: [
      { units: 1, orders: 20 },
      { units: 2, orders: 10 },
      { units: 3, orders: 6 },
    ],
  });
  const month = parseSummary({
    totals: { orders: 300, units: 480, value: 150000, shipping: 15000, low_quality: 2 },
    returns: { orders: 9, units: 14, value: 4620, unmatched: 0 },
  });
  const content = buildDailyReportContent({ day: "2026-12-09", yesterday, monthToDate: month, staleForHours: null });

  // ── The content: four headline figures, and the tables in reading order ───────────────────────────────
  assert.deepEqual(content.figures.map((f) => f.label), ["Orders", "Units", "Sales value", "Returns"]);
  assert.equal(content.figures[3].value, "None", "a day with no returns never reads as a bare zero");
  assert.match(content.figures[3].note, /not loaded/);
  assert.equal(content.figures[1].note, "1.7 boxes per order");
  assert.deepEqual(content.tables.map((t) => t.title), ["Orders by governorate", "Where the orders came from", "Boxes per order", "December 2026 so far"]);
  const where = content.tables[0];
  // Owner, 10 Dec 2026: "in Cairo how many orders, in Alexandria how many … break down the governorates" — every one.
  assert.equal(where.rows.length, 8, "every governorate has its own line, none folded into an 'Other' line");
  assert.deepEqual(where.rows[0], ["القاهرة", "8", "12", "3,000"]);
  assert.deepEqual(where.rows[7], ["سوهاج", "1", "5", "900"]);
  assert.ok(!where.rows.some((r) => r[0].startsWith("Other")), "no governorate is hidden in a remainder line");
  assert.deepEqual(where.total, ["All governorates (8)", "36", "60", "18,600"]);
  assert.equal(content.reportName, "Daily online orders report");
  assert.match(content.rows.find((r) => r.label === "Orders by governorate")?.value ?? "", /^القاهرة 8 · .* · سوهاج 1$/, "the plain-text part names every governorate too");
  assert.deepEqual(content.tables[1].rows[0], ["Facebook", "24", "67%", "12,400"]);
  assert.deepEqual(content.tables[3].total, ["Value less returns", "145,380 EGP"]);

  const quiet = buildDailyReportContent({ day: "2026-12-09", yesterday: parseSummary({}), monthToDate: month, staleForHours: null });
  assert.deepEqual(quiet.tables.map((t) => t.title), ["December 2026 so far"], "a day with no orders keeps only the month so far");
  assert.equal(quiet.figures[0].note, "No orders came in");

  // ── Live orders only (owner, 10 Dec 2026): the Orders note names the canceled orders the figures leave out ──────
  assert.equal(content.figures[0].value, "36", "the figure is the live orders, canceled ones not added back");
  assert.equal(content.figures[0].note, "Live on the store · 3 canceled orders left out");
  const allCanceled = buildDailyReportContent({
    day: "2026-12-09",
    yesterday: parseSummary({ totals: { orders: 0, canceled: 1, canceled_units: 2 } }),
    monthToDate: month,
    staleForHours: null,
  });
  assert.equal(allCanceled.figures[0].note, "Live on the store · 1 canceled order left out", "a day whose only order was canceled says so, not \"no orders came in\"");

  // ── The blocks come through the real sanitizer with every stripe, rule and colour ─────────────────────
  const blocks = renderSatoslimReportBlocks(content);
  const clean = sanitizeEmailTemplateHtml(blocks);
  const C = SATOSLIM_EMAIL_COLOURS;
  const styles = (html: string) => [...html.matchAll(/style="([^"]*)"/g)].map((m) => m[1]);
  assert.deepEqual(styles(clean), styles(blocks), "the sanitizer drops no style the identity relies on");
  const bgcolors = (html: string) => [...html.matchAll(/bgcolor="([^"]*)"/g)].map((m) => m[1]);
  assert.deepEqual(bgcolors(clean), bgcolors(blocks), "every bgcolor (Outlook's half of the stripes) survives");
  assert.ok(count(clean, `<tr bgcolor="${C.zebra}"`) >= 6, "the tables are zebra: tinted rows in turn");
  assert.ok(count(clean, `<tr bgcolor="${C.forest}"`) === 4, "each of the four tables has a forest head row");
  assert.ok(count(clean, `bgcolor="${C.lime}"`) === 4, "each headline figure carries the lime rule");
  assert.ok(clean.includes(`<tr bgcolor="${C.totalGround}"`), "a table that adds up ends on a total line");
  assert.ok(clean.includes(`line-height:3px`), "the lime rule keeps its 3px");
  assert.ok(clean.includes(">All governorates (8)<"), "the total line is there");
  assert.ok(clean.includes("ORDERS BY GOVERNORATE"), "a table's title is set in small capitals");
  assert.ok(clean.includes("القاهرة"), "an Arabic governorate reaches the email");
  assert.ok(clean.includes(`dir="auto"`), "a cell lets an Arabic name run right to left");
  // Zebra in turn: the first body row is white, the second tinted.
  const firstTable = clean.slice(clean.indexOf("ORDERS BY GOVERNORATE"));
  const grounds = [...firstTable.matchAll(/<tr bgcolor="(#[0-9a-f]+)"/g)].map((m) => m[1]).slice(0, 4);
  assert.deepEqual(grounds, [C.forest, "#ffffff", C.zebra, "#ffffff"], "head, then white and tinted rows in turn");

  // ── The whole email, through the real renderer and the shipped wording ──────────────────────────────
  const rendered = renderEmailTemplate(shippedDefault(), {
    amount: content.amount,
    ctaLabel: "Open the Satoslim dashboard",
    ctaUrl: "https://phoenix-hr.satopharma.com/admin/satoslim?range=yesterday",
    detailsTable: blocks,
    detailsTableText: content.rows.map((r) => `${r.label}: ${r.value}`).join("\n"),
    periodLabel: content.periodLabel,
    subject: content.subject,
    summary: content.summary,
  });
  const html = rendered.html;
  assert.match(html, /^<!doctype html>/, "a whole document, not the shared layout's stub");
  assert.ok(html.includes(">Satoslim</p>"), "the wordmark is text, as on the box");
  assert.ok(html.includes("SATO PHARMA &nbsp;&middot;&nbsp; ONLINE STORE"));
  assert.ok(html.includes(satoslimEmailBoxUrl()), "the box sits in the masthead");
  assert.ok(html.includes(">Wednesday, 9 December 2026</h1>"), `the date band names the day reported: ${/<h1[^>]*>([^<]*)<\/h1>/.exec(html)?.[1]}`);
  assert.ok(html.includes("Dear Dr. Anwar,"));
  assert.ok(html.includes(`<tr bgcolor="${C.zebra}"`), "the zebra tables reach the email");
  assert.ok(html.includes("https://phoenix-hr.satopharma.com/admin/satoslim?range=yesterday"), "the button opens the dashboard");
  assert.ok(html.includes("OPEN THE SATOSLIM DASHBOARD"));
  assert.ok(html.includes("color-scheme: light only"));
  assert.ok(html.includes("Confidential"));
  const code = stripComments(readFileSync("src/emails/satoslim-daily-email.ts", "utf8"));
  for (const banned of ["border-radius", "box-shadow", "gradient", "text-shadow"]) {
    assert.ok(!html.includes(banned) && !code.includes(banned), `🔒 no ${banned}: flat colour, square edges`);
  }
  assert.ok(!/from "@\/emails\/phoenix-email-layout"/.test(code), "imports nothing from the shared layout the test loader stubs");
  assert.ok(rendered.text.includes("Orders: 36 orders"), "the plain-text part keeps the label/value lines");
  assert.ok(html.includes(">Daily online orders report</p>"), "the daily email names itself under the wordmark");

  // ── The weekly and monthly emails (owner, 10 Dec 2026: "daily, weekly and monthly, the three on the same concept
  // … like a sales dashboard in the email, but not complicated and not big") ───────────────────────────────────────
  // When each is due, and what it covers: weekly on a Saturday about Saturday to Friday, monthly on the 1st.
  assert.equal(satoslimPeriodDue("weekly", "2026-12-11"), null, "Friday: no weekly email");
  assert.deepEqual(satoslimPeriodDue("weekly", "2026-12-12"), { from: "2026-12-05", to: "2026-12-11", previousFrom: "2026-11-28", previousTo: "2026-12-04" }, "Saturday 12 Dec: the week Saturday 5 to Friday 11");
  assert.equal(satoslimPeriodDue("monthly", "2026-12-02"), null, "only on the 1st");
  assert.deepEqual(satoslimPeriodDue("monthly", "2027-01-01"), { from: "2026-12-01", to: "2026-12-31", previousFrom: "2026-11-01", previousTo: "2026-11-30" });
  assert.deepEqual(satoslimPeriodDue("monthly", "2027-03-01"), { from: "2027-02-01", to: "2027-02-28", previousFrom: "2027-01-01", previousTo: "2027-01-31" });
  assert.deepEqual([changeText(120, 100), changeText(90, 100), changeText(5, 0), changeText(0, 0), changeText(100, 100)], ["+20%", "-10%", "New", "No change", "No change"]);

  const week = parseSummary({
    totals: { orders: 200, units: 380, value: 98000, shipping: 15000, low_quality: 3, canceled: 9, canceled_units: 14 },
    returns: { orders: 4, units: 6, value: 1980, unmatched: 0 },
    days: [{ day: "2026-12-05", orders: 29, units: 60, value: 15000 }, { day: "2026-12-07", orders: 40, units: 70, value: 18000 }],
    governorates,
    sources: [{ source: "Facebook", orders: 150, units: 280, value: 72000 }],
    bundles: [{ units: 1, orders: 100 }, { units: 2, orders: 100 }],
  });
  const weekBefore = parseSummary({ totals: { orders: 160, units: 300, value: 80000 }, returns: { orders: 2, units: 2, value: 660 } });
  const weekly = buildPeriodReportContent({ kind: "weekly", from: "2026-12-05", to: "2026-12-11", current: week, previous: weekBefore, staleForHours: null });
  assert.equal(weekly.reportName, "Weekly online orders report");
  assert.equal(weekly.periodLabel, "Saturday, 5 December to Friday, 11 December 2026");
  assert.equal(weekly.subject, "Satoslim online orders · week of Saturday, 5 December to Friday, 11 December 2026: 200 orders, 98,000 EGP");
  assert.deepEqual(weekly.figures.map((f) => f.label), ["Orders", "Units", "Sales value", "Returns"], "the same four headline figures as the daily email");
  assert.equal(weekly.figures[0].note, "Live on the store · 9 canceled orders left out");
  assert.deepEqual(weekly.tables.map((t) => t.title), ["Compared with the week before", "Day by day", "Orders by governorate", "Where the orders came from", "Boxes per order"]);
  assert.deepEqual(weekly.tables[0].rows[0], ["Orders", "200", "160", "+25%"]);
  assert.deepEqual(weekly.tables[0].rows[2], ["Sales value (EGP)", "98,000", "80,000", "+23%"]);
  const days = weekly.tables[1];
  assert.equal(days.rows.length, 7, "all seven days, a day with no orders shown as zero");
  assert.deepEqual(days.rows[0], ["Sat 5 Dec", "29", "60", "15,000"]);
  assert.deepEqual(days.rows[1], ["Sun 6 Dec", "0", "0", "0"]);
  assert.deepEqual(days.total, ["The week", "200", "380", "98,000"]);
  assert.equal(weekly.tables[2].rows.length, 8, "the weekly email breaks down every governorate as well");
  assert.match(weekly.summary, /That is 25% more orders than the week before \(160 orders\)\./);
  const slower = buildPeriodReportContent({ kind: "weekly", from: "2026-12-05", to: "2026-12-11", current: weekBefore, previous: week, staleForHours: null });
  assert.match(slower.summary, /20% fewer orders than the week before \(200 orders\)/);

  const monthly = buildPeriodReportContent({ kind: "monthly", from: "2026-11-01", to: "2026-11-30", current: week, previous: weekBefore, staleForHours: null });
  assert.equal(monthly.reportName, "Monthly online orders report");
  assert.equal(monthly.periodLabel, "November 2026");
  assert.deepEqual(monthly.tables.map((t) => t.title), ["Compared with October 2026", "Week by week", "Orders by governorate", "Where the orders came from", "Boxes per order"]);
  assert.deepEqual(monthly.tables[0].columns.map((c) => c.label), ["Measure", "November", "October", "Change"]);
  assert.deepEqual(monthly.tables[1].rows.map((r) => r[0]), ["1 to 7 Nov", "8 to 14 Nov", "15 to 21 Nov", "22 to 28 Nov", "29 to 30 Nov"], "plain calendar weeks, the last one to the month's end");
  const december = buildPeriodReportContent({ kind: "monthly", from: "2026-12-01", to: "2026-12-31", current: week, previous: weekBefore, staleForHours: null });
  assert.equal(december.tables[1].rows.at(-1)?.[0], "29 to 31 Dec");

  // The weekly email through the real renderer: the same dress, its own name under the wordmark.
  const weeklyHtml = renderEmailTemplate(shippedDefault(), {
    amount: weekly.amount,
    detailsTable: renderSatoslimReportBlocks(weekly),
    periodLabel: weekly.periodLabel,
    reportName: weekly.reportName,
    subject: weekly.subject,
    summary: weekly.summary,
  }).html;
  assert.ok(weeklyHtml.includes(">Weekly online orders report</p>"), "the weekly email names itself");
  assert.ok(weeklyHtml.includes(">Saturday, 5 December to Friday, 11 December 2026</h1>"));
  assert.ok(weeklyHtml.includes("COMPARED WITH THE WEEK BEFORE") && weeklyHtml.includes("DAY BY DAY"));
  assert.equal(count(sanitizeEmailTemplateHtml(renderSatoslimReportBlocks(weekly)), `<tr bgcolor="${C.forest}"`), 5, "five zebra tables, each with its forest head");
  const route = stripComments(readFileSync("app/api/cron/satoslim-daily-report/route.ts", "utf8"));
  assert.ok(route.includes(`sendSatoslimPeriodReport("weekly", now)`) && route.includes(`sendSatoslimPeriodReport("monthly", now)`), "the 08:30 run sends the weekly and monthly emails when due");
  const periodSender = stripComments(readFileSync("src/lib/satoslim-orders/daily-report.ts", "utf8"));
  assert.ok(periodSender.includes("satoslim-weekly-report:") && periodSender.includes("satoslim-monthly-report:"), "each once, by its own key");

  // ── Another template keeps the shared layout ────────────────────────────────────────────────────────
  const other = renderEmailTemplate({ ...shippedDefault(), templateKey: "production_planning_reorder" }, { subject: "x" });
  assert.ok(!other.html.includes(satoslimEmailBoxUrl()), "only the Satoslim email wears this identity");

  // ── The box picture is in the repository, a PNG on a white ground, small enough for a phone ─────────
  const box = readFileSync(SATOSLIM_EMAIL_BOX_PATH);
  assert.equal(box.subarray(1, 4).toString("ascii"), "PNG");
  assert.equal(box.readUInt32BE(16), 520, "520 px wide, shown at 190");
  assert.ok(statSync(SATOSLIM_EMAIL_BOX_PATH).size < 150_000, "under 150 KB");
  assert.equal(satoslimEmailBoxUrl(), "https://phoenix-hr.satopharma.com/brand/satoslim-email/satoslim-box.png");

  // ── The sender hands the identity its blocks, and never a buyer's details ───────────────────────────
  const sender = stripComments(readFileSync("src/lib/satoslim-orders/daily-report.ts", "utf8"));
  assert.ok(sender.includes("detailsTable: renderSatoslimReportBlocks(content)"), "the daily email carries the figures and zebra tables");
  assert.ok(!/customer_phone|customer_first_name|customer_name|address/.test(stripComments(readFileSync("src/lib/satoslim-orders/daily-report-content.ts", "utf8"))));
}
