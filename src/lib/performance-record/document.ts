/**
 * Performance Record — the paper.
 *
 * `buildPerformanceRecordDocument(view)` lays a finished `PerformanceRecordView` out as A4 pages in
 * the HR premium identity: the security-microtext frame, the Arabic watermark, the centred masthead,
 * the engine-turned band and the Phoenix running foot. It holds no figure and no sentence of its own —
 * every word on the sheet comes from the view, so the wording rules stay in `build.ts`, where they
 * are tested without a browser.
 *
 * THE LOOK IS FIXED. It is the record the owner was sent on 6 December 2026 and asked to have "the
 * same PDF exactly 100% like this" from the system, so the stylesheet below is that paper's own, to
 * the tenth of a millimetre. Change a measurement here and that reference stops matching.
 *
 * THE INK RULE HOLDS: rules and type only. The bars are two hairlines, never a filled box.
 *
 * WHY THE PAGES ARE BUILT IN THE BROWSER. A record's length is not known until it is set: a line has
 * more districts than a district has territories, a section the system could not read is absent, and
 * the server sets Latin text in Noto Sans, which runs wider than Segoe UI. So the sections are
 * written once into a `<template>` and `window.__prPaginate()` pours them into explicit 210 × 297 mm
 * sheets, starting a new sheet when a section would cross the foot rule and carrying a table's rows
 * over when one table is longer than a sheet. The PDF route calls it again once the fonts have
 * loaded, because a page count measured in the fallback face is the wrong one.
 */

import { HOUSE_COLORS, HOUSE_MARK_SRC } from "@/lib/hiring-pack/house-identity";
import {
  PREMIUM_ARABIC_MARK_SRC,
  PREMIUM_IDENTITY_CODE,
  PREMIUM_LATIN_FONT_STACK,
  PREMIUM_PHOENIX_EMBLEM_SRC,
  premiumBandSvg,
  premiumFrameSvg,
} from "@/lib/hiring-pack/premium-identity";
import { escapeHtml } from "@/lib/hiring-pack/render-shared";

import type {
  PerformanceRecordView,
  RecordCustomersView,
  RecordDoubleVisitsView,
  RecordKpiView,
  RecordSalesView,
  RecordStat,
  RecordUnitsView,
  RichText,
} from "./model";

/** The words the frame's microtext repeats on this paper. */
const FRAME_PHRASE = "SATO PHARMA · HUMAN RESOURCES · PERFORMANCE RECORD · CONFIDENTIAL · HEAD OFFICE";

/** The 17 mm side inset leaves a 176 mm column, which is the band's own width. */
const COLUMN_MM = 176;

const C = { ...HOUSE_COLORS, body: "#1A1A1A", hair: "#B9C7D4", muted: "#5A6B7C" } as const;

/** The headline face: the display cut where Windows has it, the text face everywhere else. */
const DISPLAY_FONT_STACK = '"Segoe UI Variable Display", "Segoe UI", "Noto Sans", sans-serif';

const CSS = `
  @page { size: A4; margin: 0; }
  * { box-sizing: border-box; border-radius: 0 !important; }
  :root, html, body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  html, body { margin: 0; padding: 0; background: #fff; color: ${C.body};
    font-family: ${PREMIUM_LATIN_FONT_STACK}; font-kerning: normal; text-rendering: geometricPrecision; }
  p { text-wrap: pretty; hyphens: none; margin: 0; }
  .page { position: relative; width: 210mm; height: 297mm; padding: 15.5mm 17mm 0 17mm; overflow: hidden; page-break-after: always; break-after: page; }
  .page:last-child { page-break-after: auto; break-after: auto; }
  .pm-frame { position: absolute; inset: 0; width: 210mm; height: 297mm; pointer-events: none; z-index: 2; }
  .watermark { position: absolute; right: 11mm; bottom: 21mm; width: 112mm; opacity: .05; }

  .mast { position: relative; display: grid; grid-template-columns: 32mm 1fr 32mm; align-items: center; column-gap: 1mm; }
  .mast .latin { display: block; width: 32mm; height: auto; }
  .mast .mid { text-align: center; }
  .mast .mid .t { color: ${C.deep}; font-size: 8.5pt; font-weight: 700; letter-spacing: 2.6pt; text-transform: uppercase; }
  .mast .mid .rule { display: flex; justify-content: center; align-items: center; gap: 1.6mm; margin: 1.6mm 0 1.4mm; }
  .mast .mid .rule i { display: block; width: 9mm; border-top: .4pt solid ${C.hair}; }
  .mast .mid .rule b { display: block; width: 1.3mm; height: 1.3mm; border: .5pt solid ${C.light}; transform: rotate(45deg); }
  .mast .mid .s { color: ${C.muted}; font-size: 6.8pt; letter-spacing: 1.3pt; text-transform: uppercase; }
  .pm-band { display: block; width: 100%; height: 1.5mm; margin-top: 3.5mm; overflow: hidden; }

  .micro { font-size: 7pt; font-weight: 700; letter-spacing: 1.6pt; text-transform: uppercase; }
  .shead { display: flex; align-items: center; gap: 4mm; color: ${C.blue}; }
  .shead::after { content: ""; flex: 1; border-top: .5pt solid ${C.hair}; }
  .shead .k { color: ${C.light}; font-weight: 600; margin-right: 2mm; }

  .hero { display: grid; grid-template-columns: 1fr 72mm; column-gap: 9mm; margin-top: 6mm; align-items: start; }
  .hero .eyebrow { display: flex; align-items: center; gap: 2.5mm; color: ${C.blue}; }
  .hero .eyebrow::after { content: ""; flex: 1; border-top: .5pt solid ${C.hair}; }
  .hero h1 { margin: 4mm 0 0; color: ${C.deep}; font-family: ${DISPLAY_FONT_STACK};
    font-size: 22pt; line-height: 1.08; font-weight: 250; letter-spacing: -0.5pt; }
  .hero h1 b { display: block; margin-top: .6mm; font-size: 35pt; line-height: 1; font-weight: 700; letter-spacing: -1.2pt; }
  .tick { display: flex; align-items: center; gap: 1.5mm; margin: 4mm 0 3.5mm; }
  .tick i { display: block; border-top: 1.2pt solid ${C.blue}; width: 14mm; }
  .tick i + i { width: 3mm; border-top-color: ${C.light}; }
  .tick i + i + i { width: 1.2mm; border-top-color: ${C.hair}; }
  .lead { font-size: 9.6pt; line-height: 1.52; }
  .facts { margin: 0; padding: 0; border-top: .7pt solid ${C.deep}; }
  .facts div { display: grid; grid-template-columns: 28mm 1fr; column-gap: 2mm; padding: 1.55mm 0; border-bottom: .4pt solid ${C.hair}; align-items: baseline; }
  .facts dt { color: ${C.blue}; font-size: 6.2pt; font-weight: 700; letter-spacing: 1.2pt; text-transform: uppercase; }
  .facts dd { margin: 0; font-size: 8.8pt; color: ${C.ink}; font-variant-numeric: lining-nums; }

  .stats { display: grid; grid-template-columns: repeat(4, 1fr); margin-top: 5mm; border-top: .7pt solid ${C.deep}; border-bottom: .4pt solid ${C.hair}; }
  .stats div { padding: 2.6mm 4mm 2.4mm; border-left: .4pt solid ${C.hair}; }
  .stats div:first-child { padding-left: 0; border-left: 0; }
  .stats b { display: block; color: ${C.deep}; font-family: ${DISPLAY_FONT_STACK};
    font-size: 23pt; line-height: 1; font-weight: 300; letter-spacing: -0.8pt; font-variant-numeric: lining-nums; white-space: nowrap; }
  .stats b small { font-size: 11pt; font-weight: 400; color: ${C.light}; letter-spacing: 0; margin-left: .6mm; }
  .stats span { display: block; margin-top: 1.7mm; color: ${C.muted}; font-size: 6.2pt; font-weight: 700; letter-spacing: 1.1pt; text-transform: uppercase; line-height: 1.35; }
  .stats em { display: block; margin-top: 1mm; font-style: normal; color: ${C.ink}; font-size: 8.2pt; font-variant-numeric: lining-nums; }
  .stats.tight b { font-size: 19pt; }
  .sec > .stats { margin-top: 2.6mm; }

  .short { margin-top: 4.5mm; padding-left: 4mm; border-left: 1.2pt solid ${C.blue}; }
  .short .micro { color: ${C.blue}; }
  .short ul { list-style: none; margin: 1.6mm 0 0; padding: 0; }
  .short li { display: grid; grid-template-columns: 24mm 1fr; column-gap: 3mm; padding: .75mm 0; font-size: 9pt; line-height: 1.42; }
  .short li b { color: ${C.deep}; font-weight: 700; }
  .short.plain li { display: block; }

  .sec { margin-top: 5.2mm; }
  table { width: 100%; border-collapse: collapse; table-layout: fixed; margin-top: 2.6mm; font-variant-numeric: lining-nums tabular-nums; }
  .stats + table { margin-top: 4mm; }
  thead th { padding: 0 0 1.5mm; text-align: right; vertical-align: bottom; color: ${C.blue}; font-size: 6.2pt; font-weight: 700; letter-spacing: 1.1pt;
    text-transform: uppercase; line-height: 1.3; border-bottom: .7pt solid ${C.deep}; }
  thead th:first-child, thead th.l { text-align: left; }
  tbody td { padding: 1.5mm 0 1.45mm; text-align: right; font-size: 8.9pt; color: ${C.ink}; border-bottom: .4pt solid ${C.hair}; vertical-align: baseline; }
  tbody td:first-child, tbody td.l { text-align: left; }
  tbody td.name b { color: ${C.deep}; font-weight: 700; }
  tbody td.name span { color: ${C.muted}; font-size: 7.6pt; margin-left: 1.5mm; }
  tbody tr.before td { color: ${C.muted}; }
  tbody tr.total td { border-bottom: .7pt solid ${C.deep}; font-weight: 700; color: ${C.deep}; }
  tbody td.strong { font-weight: 700; color: ${C.deep}; }
  tbody td.pad, thead th.pad { padding-left: 4mm; }
  tbody td.barcell { vertical-align: middle; padding-left: 0; }
  .bar { display: block; position: relative; height: 0; border-top: .4pt solid ${C.hair}; margin: 0 0 0 4mm; }
  .bar i { position: absolute; left: 0; top: -1.1pt; height: 0; border-top: 1.8pt solid ${C.deep}; }
  tr.before .bar i { border-top-color: ${C.hair}; }
  .note { margin-top: 2.2mm; font-size: 8.3pt; line-height: 1.5; color: ${C.body}; }
  .note b { color: ${C.deep}; }
  .fine { margin-top: 1.6mm; font-size: 7.2pt; line-height: 1.45; color: ${C.muted}; }
  .fine.sources { margin-top: 3mm; }

  .recs { margin: 2.6mm 0 0; padding: 0; border-top: .7pt solid ${C.deep}; }
  .recs div { display: grid; grid-template-columns: 30mm 1fr; column-gap: 4mm; padding: 1.6mm 0; border-bottom: .4pt solid ${C.hair}; align-items: baseline; }
  .recs dt { color: ${C.blue}; font-size: 6.2pt; font-weight: 700; letter-spacing: 1.2pt; text-transform: uppercase; }
  .recs dd { margin: 0; font-size: 8.7pt; line-height: 1.45; color: ${C.ink}; }
  .fair { margin-top: 5mm; padding-left: 4mm; border-left: 1.2pt solid ${C.blue}; }
  .fair .micro { color: ${C.blue}; }
  .fair ol { margin: 1.5mm 0 0; padding: 0 0 0 4.2mm; font-size: 8.3pt; line-height: 1.48; }
  .fair li { padding: .35mm 0; }
  .fair li::marker { color: ${C.light}; font-weight: 700; }

  /* The first thing on a sheet stands 6 mm under the band, whatever its own gap is elsewhere. */
  .pr-first { margin-top: 6mm !important; }

  .foot { position: absolute; left: 17mm; right: 17mm; bottom: 12.5mm; display: grid; grid-template-columns: 1fr auto 1fr; align-items: center;
    padding-top: 2.5mm; border-top: .5pt solid ${C.hair}; color: ${C.muted}; font-size: 6.8pt; }
  .foot .ph { display: flex; align-items: center; gap: 2mm; }
  .foot .ph img { width: 6.5mm; height: 6.5mm; }
  .foot .ph span { letter-spacing: 1pt; text-transform: uppercase; font-weight: 700; color: ${C.deep}; font-size: 6.4pt; }
  .foot .code { text-align: center; letter-spacing: .6pt; }
  .foot .num { justify-self: end; display: flex; align-items: baseline; gap: 2mm; }
  .foot .num span { letter-spacing: 1pt; text-transform: uppercase; font-size: 6.2pt; }
  .foot .num b { color: ${C.deep}; font-size: 9pt; letter-spacing: 1pt; }
`;

/**
 * The paginator. Plain ES5 in a string, on purpose: it runs inside the printed page, where nothing
 * of the app's bundle exists, and a function turned to text would drag a compiler's helpers with it.
 *
 * Each run starts from the untouched `<template id="pr-source">`, so it can be called twice — once
 * when the page parses and once when the fonts have arrived — and the second run is not confused by
 * the first one's sheets or by rows it carried over.
 */
const PAGINATE_SCRIPT = `
window.__prPaginate = function () {
  var source = document.getElementById('pr-source');
  var chrome = document.getElementById('pr-chrome');
  var sheets = document.getElementById('pr-sheets');
  if (!source || !chrome || !sheets) return 0;
  while (sheets.firstChild) sheets.removeChild(sheets.firstChild);

  // One millimetre in this page's own pixels: the least a section must clear the foot rule by.
  var probe = document.createElement('div');
  probe.style.cssText = 'position:absolute;visibility:hidden;width:100mm;height:0';
  document.body.appendChild(probe);
  var mm = probe.getBoundingClientRect().width / 100;
  document.body.removeChild(probe);

  var page = null;
  var body = null;
  function newPage() {
    page = document.createElement('section');
    page.className = 'page';
    page.appendChild(chrome.content.cloneNode(true));
    sheets.appendChild(page);
    body = page.querySelector('.pr-body');
  }
  function fits(block) {
    var limit = page.querySelector('.foot').getBoundingClientRect().top - mm;
    return block.getBoundingClientRect().bottom <= limit;
  }
  // A table longer than a whole sheet: its last rows, with whatever is printed under the table, go
  // to a continuation that repeats the section's heading and the column heads.
  function carryRows(block) {
    var table = block.querySelector('table');
    if (!table || !table.tBodies.length || table.parentNode !== block) return null;
    var rows = table.tBodies[0];
    if (rows.rows.length < 2) return null;
    var rest = block.cloneNode(true);
    var restTable = rest.querySelector('table');
    var restRows = restTable.tBodies[0];
    while (restRows.rows.length) restRows.deleteRow(0);
    var before = restTable.previousElementSibling;
    while (before && !before.classList.contains('shead')) {
      var earlier = before.previousElementSibling;
      rest.removeChild(before);
      before = earlier;
    }
    var title = rest.querySelector('.shead > span');
    if (title) title.appendChild(document.createTextNode(' · continued'));
    while (table.nextElementSibling) block.removeChild(table.nextElementSibling);
    while (rows.rows.length > 1 && !fits(block)) {
      restRows.insertBefore(rows.rows[rows.rows.length - 1], restRows.firstChild);
    }
    return rest;
  }

  var queue = [].slice.call(source.content.cloneNode(true).children);
  newPage();
  while (queue.length) {
    var block = queue.shift();
    body.appendChild(block);
    if (body.children.length === 1) block.classList.add('pr-first');
    if (fits(block)) continue;
    if (body.children.length > 1) {
      body.removeChild(block);
      newPage();
      queue.unshift(block);
      continue;
    }
    var rest = carryRows(block);
    if (rest) {
      newPage();
      queue.unshift(rest);
    }
  }

  // The foot names what is on its own sheet and numbers it.
  var pages = sheets.querySelectorAll('.page');
  for (var index = 0; index < pages.length; index += 1) {
    var labels = [];
    var marked = pages[index].querySelectorAll('[data-foot]');
    for (var each = 0; each < marked.length; each += 1) {
      var label = marked[each].getAttribute('data-foot');
      if (label && labels.indexOf(label) === -1) labels.push(label);
    }
    var words = labels.length > 1
      ? labels.slice(0, -1).join(', ') + ' and ' + labels[labels.length - 1]
      : labels[0] || 'Record';
    pages[index].querySelector('[data-pr-section]').textContent = words;
    pages[index].querySelector('[data-pr-number]').textContent = (index + 1 < 10 ? '0' : '') + (index + 1);
  }
  document.documentElement.setAttribute('data-pr-pages', String(pages.length));
  return pages.length;
};
window.__prPaginate();
`;

/**
 * What the PDF route runs before it prints: wait for the fonts, lay the sheets out again in the real
 * face, then wait for every picture, and answer with the number of sheets.
 */
export const PERFORMANCE_RECORD_SETTLE_SCRIPT =
  "document.fonts.ready.then(function () {" +
  " var count = window.__prPaginate();" +
  " return Promise.all([].slice.call(document.images).map(function (image) {" +
  " return image.decode ? image.decode().catch(function () {}) : null; })).then(function () { return count; });" +
  " })";

/** Escaped text whose `**strong**` runs print bold. */
function rich(text: RichText): string {
  return escapeHtml(text).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>");
}

function bar(value: number): string {
  const width = Math.max(0, Math.min(100, value));
  return `<span class="bar"><i style="width:${width.toFixed(1)}%"></i></span>`;
}

function sectionHead(number: string, title: string): string {
  const key = number ? `<span class="k">${number}</span>` : "";
  return `<div class="shead micro"><span>${key}${escapeHtml(title)}</span></div>`;
}

function statCells(stats: readonly RecordStat[]): string {
  return stats
    .map((stat) => {
      const small = stat.small ? `<small>${escapeHtml(stat.small)}</small>` : "";
      const detail = stat.detail ? `<em>${escapeHtml(stat.detail)}</em>` : "";
      return `<div><b>${escapeHtml(stat.figure)}${small}</b><span>${escapeHtml(stat.label)}</span>${detail}</div>`;
    })
    .join("");
}

/** A rule-topped row of figures, as wide as it has figures; five or more are set a size smaller. */
function statStrip(stats: readonly RecordStat[]): string {
  if (stats.length === 0) return "";
  const tight = stats.length >= 5 ? " tight" : "";
  return `<div class="stats${tight}" style="grid-template-columns:repeat(${stats.length}, 1fr)">${statCells(stats)}</div>`;
}

function notes(note: RichText | null, fine: string | null): string {
  return (note ? `<p class="note">${rich(note)}</p>` : "") + (fine ? `<p class="fine">${escapeHtml(fine)}</p>` : "");
}

function nameCell(name: string, tag: string, strong: boolean): string {
  const label = strong ? `<b>${escapeHtml(name)}</b>` : escapeHtml(name);
  return `<td class="name">${label}${tag ? `<span>${escapeHtml(tag)}</span>` : ""}</td>`;
}

function salesSection(number: string, sales: RecordSalesView): string {
  const rows = sales.rows
    .map(
      (row) =>
        `<tr${row.before ? ' class="before"' : ""}>${nameCell(row.month, row.tag, !row.before)}` +
        `<td>${escapeHtml(row.sales)}</td><td>${escapeHtml(row.target)}</td>` +
        `<td${row.before ? "" : ' class="strong"'}>${escapeHtml(row.reached)}</td>` +
        `<td class="barcell">${bar(row.bar)}</td><td>${escapeHtml(row.compare)}</td></tr>`,
    )
    .join("");
  return `<div class="sec" data-foot="Sales">
    ${sectionHead(number, sales.heading)}
    <table>
      <colgroup><col style="width:46mm"><col style="width:27mm"><col style="width:27mm"><col style="width:19mm"><col><col style="width:22mm"></colgroup>
      <thead><tr><th>${escapeHtml(sales.monthHead)}</th><th>Sales, EGP</th><th>Target, EGP</th><th>Reached</th><th class="pad l">Share of target</th><th>${escapeHtml(sales.compareHead)}</th></tr></thead>
      <tbody>
        ${rows}
        <tr class="total"><td>${escapeHtml(sales.total.label)}</td><td>${escapeHtml(sales.total.sales)}</td><td>${escapeHtml(sales.total.target)}</td><td>${escapeHtml(sales.total.reached)}</td><td></td><td></td></tr>
      </tbody>
    </table>
    ${notes(sales.note, sales.fine)}
  </div>`;
}

function productsSection(products: NonNullable<PerformanceRecordView["products"]>): string {
  return `<div class="sec" data-foot="Sales">
    ${sectionHead("", products.heading)}
    ${statStrip(products.cells)}
  </div>`;
}

function unitsSection(number: string, units: RecordUnitsView): string {
  const months = units.monthHeads.map(() => "<col>").join("");
  const rows = units.rows
    .map(
      (row) =>
        `<tr>${nameCell(row.name, row.holder, true)}${row.values.map((value) => `<td>${escapeHtml(value)}</td>`).join("")}` +
        `<td>${escapeHtml(row.ofTarget)}</td><td class="strong">${escapeHtml(row.change)}</td></tr>`,
    )
    .join("");
  return `<div class="sec" data-foot="${escapeHtml(units.footLabel)}">
    ${sectionHead(number, units.heading)}
    <table>
      <colgroup><col style="width:66mm">${months}<col style="width:24mm"><col style="width:20mm"></colgroup>
      <thead><tr><th>${escapeHtml(units.firstHead)}</th>${units.monthHeads.map((head) => `<th>${escapeHtml(head)}</th>`).join("")}<th>${escapeHtml(units.ofTargetHead)}</th><th>${escapeHtml(units.changeHead)}</th></tr></thead>
      <tbody>
        ${rows}
        <tr class="total"><td>${escapeHtml(units.total.label)}</td>${units.total.values.map((value) => `<td>${escapeHtml(value)}</td>`).join("")}<td>${escapeHtml(units.total.ofTarget)}</td><td>${escapeHtml(units.total.change)}</td></tr>
      </tbody>
    </table>
    ${notes(units.note, null)}
  </div>`;
}

function kpiSection(number: string, kpis: RecordKpiView): string {
  const last = kpis.monthHeads.length - 1;
  const rows = kpis.rows
    .map((row, index) => {
      const cells = row.cells
        .map((cell, month) => {
          const strong = month === last ? ' class="strong"' : "";
          return `<td${strong}>${escapeHtml(cell.value)}</td><td${strong}>${escapeHtml(cell.rank)}</td>`;
        })
        .join("");
      return `<tr${index === 0 ? ' class="total"' : ""}><td>${escapeHtml(row.measure)}</td>${cells}<td>${escapeHtml(row.middle)}</td></tr>`;
    })
    .join("");
  return `<div class="sec" data-foot="KPIs">
    ${sectionHead(number, kpis.heading)}
    <table>
      <colgroup><col style="width:62mm">${kpis.monthHeads.map(() => "<col><col>").join("")}<col style="width:30mm"></colgroup>
      <thead><tr><th>Measure</th>${kpis.monthHeads.map((head) => `<th>${escapeHtml(head)}</th><th>Rank</th>`).join("")}<th>${escapeHtml(kpis.middleHead)}</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
    ${notes(kpis.note, null)}
  </div>`;
}

function customersSection(number: string, customers: RecordCustomersView): string {
  const rows = customers.rows
    .map(
      (row) =>
        `<tr>${nameCell(row.name, row.note, true)}<td>${escapeHtml(row.planned)}</td><td>${escapeHtml(row.visited)}</td>` +
        `<td class="strong">${escapeHtml(row.notVisited)}</td><td>${escapeHtml(row.pct)}</td></tr>`,
    )
    .join("");
  return `<div class="sec" data-foot="KPIs">
    ${sectionHead(number, customers.heading)}
    <table>
      <colgroup><col style="width:66mm"><col><col><col><col style="width:24mm"></colgroup>
      <thead><tr><th>${escapeHtml(customers.firstHead)}</th><th>Planned</th><th>Visited</th><th>Not visited</th><th>Visited, %</th></tr></thead>
      <tbody>
        ${rows}
        <tr class="total"><td>${escapeHtml(customers.total.label)}</td><td>${escapeHtml(customers.total.planned)}</td><td>${escapeHtml(customers.total.visited)}</td><td>${escapeHtml(customers.total.notVisited)}</td><td>${escapeHtml(customers.total.pct)}</td></tr>
      </tbody>
    </table>
    ${notes(customers.note, customers.fine)}
  </div>`;
}

function doubleVisitsSection(number: string, visits: RecordDoubleVisitsView): string {
  const rows = visits.rows
    .map((row) => {
      const strong = row.lead ? ' class="strong"' : "";
      return (
        `<tr>${nameCell(row.name, "", row.named)}<td${strong}>${escapeHtml(row.count)}</td>` +
        `<td${strong}>${escapeHtml(row.share)}</td><td class="barcell">${bar(row.bar)}</td></tr>`
      );
    })
    .join("");
  const table = visits.rows.length
    ? `<table>
      <colgroup><col style="width:66mm"><col><col><col style="width:62mm"></colgroup>
      <thead><tr><th>Made with</th><th>Double visits</th><th>Share</th><th class="pad l">${escapeHtml(visits.shareHead)}</th></tr></thead>
      <tbody>
        ${rows}
        <tr class="total"><td>${escapeHtml(visits.total.label)}</td><td>${escapeHtml(visits.total.count)}</td><td></td><td></td></tr>
      </tbody>
    </table>`
    : "";
  return `<div class="sec" data-foot="Field work">
    ${sectionHead(number, visits.heading)}
    ${statStrip(visits.stats)}
    ${table}
    ${notes(visits.note, visits.fine)}
  </div>`;
}

function recordsSection(number: string, records: NonNullable<PerformanceRecordView["records"]>): string {
  const rows = records.rows
    .map((row) => `<div><dt>${escapeHtml(row.label)}</dt><dd>${escapeHtml(row.text)}</dd></div>`)
    .join("");
  return `<div class="sec" data-foot="Field work">
    ${sectionHead(number, records.heading)}
    <dl class="recs">${rows}</dl>
  </div>`;
}

/** Every block of the record, in reading order. The paginator decides which sheet each lands on. */
function blocks(view: PerformanceRecordView): string[] {
  const out: string[] = [];
  let counter = 0;
  const next = () => String((counter += 1)).padStart(2, "0");

  out.push(`<div class="hero">
    <div>
      <div class="eyebrow micro">${escapeHtml(view.eyebrow)}</div>
      <h1>${escapeHtml(view.heading)}<b>${escapeHtml(view.name)}</b></h1>
      <div class="tick"><i></i><i></i><i></i></div>
      <p class="lead">${escapeHtml(view.lead)}</p>
    </div>
    <dl class="facts">${view.facts.map((fact) => `<div><dt>${escapeHtml(fact.label)}</dt><dd>${escapeHtml(fact.value)}</dd></div>`).join("")}</dl>
  </div>`);

  if (view.stats.length > 0) out.push(statStrip(view.stats));

  if (view.inShort.length > 0) {
    out.push(`<div class="short">
    <div class="micro">In short</div>
    <ul>${view.inShort.map((line) => `<li><b>${escapeHtml(line.label)}</b><span>${escapeHtml(line.text)}</span></li>`).join("")}</ul>
  </div>`);
  }

  // What the system could not read is said on the first sheet, under the summary it is missing from.
  if (view.notRead.length > 0) {
    out.push(`<div class="short plain">
    <div class="micro">Not read for this record</div>
    <ul>${view.notRead.map((line) => `<li>${escapeHtml(line)}</li>`).join("")}</ul>
  </div>`);
  }

  if (view.sales) out.push(salesSection(next(), view.sales));
  if (view.products && view.products.cells.length > 0) out.push(productsSection(view.products));
  if (view.units) out.push(unitsSection(next(), view.units));
  if (view.kpis) out.push(kpiSection(next(), view.kpis));
  if (view.customers) out.push(customersSection(next(), view.customers));
  if (view.doubleVisits) out.push(doubleVisitsSection(next(), view.doubleVisits));
  if (view.records && view.records.rows.length > 0) out.push(recordsSection(next(), view.records));

  if (view.fairness.length > 0) {
    out.push(`<div class="fair" data-foot="Field work">
    <div class="micro">Read with these facts</div>
    <ol>${view.fairness.map((line) => `<li>${escapeHtml(line)}</li>`).join("")}</ol>
  </div>`);
  }

  out.push(`<p class="fine sources">${escapeHtml(view.sources)}</p>`);
  return out;
}

/** The parts every sheet carries: frame, watermark, masthead, band, the column and the foot. */
function sheetChrome(view: PerformanceRecordView): string {
  return `${premiumFrameSvg(FRAME_PHRASE)}
  <img class="watermark" src="${PREMIUM_ARABIC_MARK_SRC}" alt="">
  <header class="mast">
    <img class="latin" src="${HOUSE_MARK_SRC}" alt="Sato Pharma" width="401" height="158">
    <div class="mid">
      <div class="t">${escapeHtml(view.mastheadTitle)}</div>
      <div class="rule"><i></i><b></b><i></i></div>
      <div class="s">${escapeHtml(view.mastheadSubtitle)}</div>
    </div>
    <div></div>
  </header>
  ${premiumBandSvg(HOUSE_COLORS.deep, COLUMN_MM)}
  <div class="pr-body"></div>
  <footer class="foot">
    <div class="ph"><img src="${PREMIUM_PHOENIX_EMBLEM_SRC}" alt=""><span>Phoenix Workforce</span></div>
    <div class="code">Sato Pharma · Human Resources · ${PREMIUM_IDENTITY_CODE}</div>
    <div class="num"><span data-pr-section></span><b data-pr-number></b></div>
  </footer>`;
}

/** The whole document: one self-paginating HTML page, ready for `setContent` and `page.pdf()`. */
export function buildPerformanceRecordDocument(view: PerformanceRecordView): string {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>${escapeHtml(view.title)}</title><style>${CSS}</style></head>
<body>
<template id="pr-chrome">${sheetChrome(view)}</template>
<template id="pr-source">
${blocks(view).join("\n")}
</template>
<div id="pr-sheets"></div>
<script>${PAGINATE_SCRIPT}</script>
</body></html>`;
}
