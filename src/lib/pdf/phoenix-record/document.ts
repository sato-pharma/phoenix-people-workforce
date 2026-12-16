/**
 * A report in the Phoenix record look: the content model, its blocks and the paginator.
 *
 * PURE. The caller hands over words and figures it has already worked out; nothing here computes a
 * business figure, reads a clock or touches the network. `pdf.ts` turns the string into a PDF.
 *
 * WHY THE PAGES ARE BUILT IN THE BROWSER. A report's length is not known until it is set in the real
 * typefaces. The blocks are written once into a `<template>`, and `window.__phoenixRecordPaginate()`
 * pours them into 210 x 297 mm sheets. A table, a register or a list of ten rows or more breaks
 * between rows and repeats its headings, with at least four rows on each side. Anything shorter moves
 * whole, and a chapter heading never stands alone at the foot of a page. Whatever still does not fit
 * is REPORTED, and `pdf.ts` refuses to print it.
 */

import { escapeHtml } from "@/lib/hiring-pack/render-shared";

import { PHOENIX_RECORD_COLORS as C, PHOENIX_RECORD_CSS, PHOENIX_RECORD_FEATHER_MM as F, PHOENIX_RECORD_PAGE_MM as P, phoenixRecordChromeSvg } from "./identity";

/** Text in which `**words**` print bold. Everything else is escaped. */
export type RecordText = string;

export type RecordFigure = { value: string; unit?: string; label: string; note?: string };

export type RecordCell =
  | string
  | { text: RecordText; detail?: string; key?: boolean }
  /** A bar drawn to `bar` (0 to 1) of its column. */
  | { bar: number; lit?: boolean };

export type RecordColumn = {
  head: string;
  /** Width in mm. Leave one or more columns without a width to share what is left. */
  width?: number;
  kind?: "text" | "strong" | "number";
};

export type RecordBlock = { heading?: string; caption?: RecordText } & (
  | { kind: "figures"; items: readonly RecordFigure[] }
  | { kind: "facts"; items: readonly { label: string; value: string }[] }
  | {
      kind: "table";
      columns: readonly RecordColumn[];
      rows: readonly (readonly RecordCell[])[];
      total?: readonly RecordCell[];
    }
  | { kind: "register"; actionLabel: string; items: readonly { title: string; text: RecordText; action: RecordText }[] }
  | {
      kind: "columns";
      series: readonly [string, string];
      /** `null` is a month nothing was recorded for. It prints a dash, never a zero. */
      points: readonly { label: string; values: readonly [number | null, number | null] }[];
    }
  | { kind: "note"; label: string; text: RecordText }
  | { kind: "text"; paragraphs: readonly RecordText[] }
  | { kind: "list"; items: readonly RecordText[] }
);

export type RecordChapter = { title: string; lead?: RecordText; blocks: readonly RecordBlock[] };

export type PhoenixRecord = {
  /** Short name for the page head and the title block. */
  title: string;
  date: string;
  /** For example "Draft". Printed in the signal colour beside the date. Leave out when there is none. */
  status?: string;
  /** When the figures were read, in Cairo time, as it should print. */
  readAt: string;
  preparedBy: string;
  headline: { plain: string; accent: string };
  lead: RecordText;
  opening: readonly RecordBlock[];
  chapters: readonly RecordChapter[];
};

export type PhoenixRecordAssets = {
  /** `@font-face` rules with the faces inlined. Empty falls back to the server's Noto faces. */
  fontCss: string;
  emblemSrc: string;
  watermarkSrc: string;
  /** The feather page 1 opens on. Its quill is the page's spine. */
  featherSrc: string;
  /** The phoenix in its fan of plumes, for the white a last page leaves. */
  plateSrc: string;
  companyMarkSrc: string;
};

function rich(text: RecordText): string {
  return plain(text).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>");
}

const DAY_AND_MONTH = /\b(\d{1,2}) (?=(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)(?:[a-z]+)?\b)/g;

/** Escaped, with a typed apostrophe set as a real one and a day never parted from its month. */
function plain(text: string): string {
  return escapeHtml(text.replace(/(\p{L})'/gu, "$1\u2019").replace(DAY_AND_MONTH, "$1\u00a0"));
}

const pad = (value: number) => String(value).padStart(2, "0");
const round = (value: number) => Number(value.toFixed(2));

function figureHtml(item: RecordFigure, index: number): string {
  const unit = item.unit ? `<small>${escapeHtml(item.unit)}</small>` : "";
  const note = item.note ? `<p>${plain(item.note)}</p>` : "";
  return `<div${index === 0 ? ' class="key"' : ""}><b>${plain(item.value)}${unit}</b><span class="lab">${plain(item.label)}</span>${note}</div>`;
}

/**
 * The size, in points, at which the widest figure of a strip still fits its column. One size serves the
 * whole strip. Below 26pt the engraved lines close up, so a strip that needs less is set in the plain serif.
 */
function figureSize(items: readonly RecordFigure[]): number {
  const column = 164 / Math.max(1, items.length) - 7;
  const ems = (value: string) => [...value].reduce((sum, mark) => sum + (/[.,:\s]/.test(mark) ? 0.28 : /\d/.test(mark) ? 0.54 : 0.68), 0);
  const widest = Math.max(...items.map((item) => ems(item.value) + (item.unit ? ems(item.unit) * 0.44 + 0.05 : 0)));
  return Math.min(48, Math.floor(column / (widest * 0.3528)));
}

const GAUGE_PITCH = 0.9;

/** A gauge of upright lines. A value above nothing always inks at least one; an empty gauge is a true zero. */
function gaugeSvg(value: number, columnWidth: number | undefined, ink: string): string {
  const length = (columnWidth ?? 60) - 6;
  const count = Math.max(10, Math.floor(length / GAUGE_PITCH));
  const share = Math.max(0, Math.min(1, value));
  const inked = share > 0 ? Math.max(1, Math.round(share * count)) : 0;
  const upright = (from: number, to: number, top: number) => {
    let path = "";
    for (let index = from; index < to; index += 1) path += `M${round(index * GAUGE_PITCH + 0.2)} ${top}V3`;
    return path;
  };
  return (
    `<svg viewBox="0 0 ${round(count * GAUGE_PITCH)} 3" preserveAspectRatio="none" data-inked="${inked}" data-of="${count}" aria-hidden="true">` +
    `<path d="${upright(inked, count, 1.7)}" stroke="${C.hair}" stroke-width=".2"/><path d="${upright(0, inked, 0)}" stroke="${ink}" stroke-width=".42"/></svg>`
  );
}

function cellHtml(cell: RecordCell, column: RecordColumn | undefined): string {
  const kind = column?.kind === "number" ? "num" : column?.kind === "strong" ? "strong" : "";
  if (typeof cell === "string") return `<td${kind ? ` class="${kind}"` : ""}>${rich(cell)}</td>`;
  if ("bar" in cell) {
    return `<td><span class="bar">${gaugeSvg(cell.bar, column?.width, cell.lit ? C.flame : C.ink)}</span></td>`;
  }
  const classes = `${kind}${cell.key ? " key" : ""}`.trim();
  const detail = cell.detail ? `<small>${plain(cell.detail)}</small>` : "";
  return `<td${classes ? ` class="${classes}"` : ""}>${rich(cell.text)}${detail}</td>`;
}

/**
 * Two counts side by side for each step of time, every column carrying its own figure. A column is a stack
 * of marks, one for each thing counted, so it can be counted by eye. Past 60 there is no room for a
 * mark each, and the column is drawn solid.
 */
function columnsSvg(block: Extract<RecordBlock, { kind: "columns" }>): string {
  const width = 164;
  const plot = 44;
  const top = 12;
  const base = top + plot;
  const most = Math.max(1, ...block.points.flatMap((point) => point.values.map((value) => value ?? 0)));
  const step = width / Math.max(1, block.points.length);
  const bar = round(Math.min(4.8, step * 0.34));
  const eachCounts = most <= 60 && block.points.every((point) => point.values.every((value) => Number.isInteger(value ?? 0)));
  const pitch = plot / most;
  const fills = [C.flame, C.ink] as const;
  let out = "";
  let x = 0;
  block.series.forEach((name, index) => {
    out +=
      `<path d="M${round(x)} 1.45h2.8M${round(x)} 2.3h2.8M${round(x)} 3.15h2.8" stroke="${fills[index]}" stroke-width=".55"/>` +
      `<text x="${round(x + 4)}" y="3.35" font-size="2.9" font-weight="500" fill="${C.ink}">${escapeHtml(name)}</text>`;
    x += 9 + name.length * 1.55;
  });
  block.points.forEach((point, index) => {
    const middle = step * (index + 0.5);
    point.values.forEach((value, series) => {
      const height = round(((value ?? 0) / most) * plot);
      const left = round(series === 0 ? middle - bar - 0.3 : middle + 0.3);
      if (height > 0) {
        if (eachCounts) {
          let lines = "";
          for (let each = 0; each < (value ?? 0); each += 1) lines += `M${left} ${round(base - pitch * (each + 0.5))}h${bar}`;
          out += `<path data-column="${value}" d="${lines}" stroke="${fills[series]}" stroke-width="${round(pitch - Math.min(0.6, pitch * 0.34))}"/>`;
        } else {
          out += `<rect x="${left}" y="${round(base - height)}" width="${bar}" height="${height}" fill="${fills[series]}"/>`;
        }
      }
      out +=
        `<text x="${round(left + bar / 2)}" y="${round(base - height - 1.1)}" text-anchor="middle" font-size="2.9" ` +
        `font-weight="${series === 0 ? 600 : 500}" fill="${series === 0 ? C.ember : C.ink}">${value ?? "–"}</text>`;
    });
    out += `<text x="${round(middle)}" y="${base + 4.4}" text-anchor="middle" font-size="2.8" font-weight="500" fill="${C.soft}">${escapeHtml(point.label)}</text>`;
  });
  out += `<path d="M0 ${base}H${width}" stroke="${C.ink}" stroke-width=".28"/>`;
  const summary = block.points
    .map((point) => `${point.label}: ${block.series[0]} ${point.values[0] ?? "no record"}, ${block.series[1]} ${point.values[1] ?? "no record"}`)
    .join("; ");
  return `<svg class="chart" viewBox="0 0 ${width} ${base + 6}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${escapeHtml(summary)}">${out}</svg>`;
}

const across = (count: number) => `style="grid-template-columns:repeat(${count},minmax(0,1fr))"`;

function blockBody(block: RecordBlock): string {
  switch (block.kind) {
    case "figures": {
      const size = figureSize(block.items);
      return `<div class="figs${size < 26 ? " fine" : ""}" style="grid-template-columns:repeat(${block.items.length},minmax(0,1fr));font-size:${size}pt">${block.items.map(figureHtml).join("")}</div>`;
    }
    case "facts":
      return `<dl class="facts" ${across(block.items.length)}>${block.items
        .map((item) => `<div><dt class="lab">${plain(item.label)}</dt><dd>${plain(item.value)}</dd></div>`)
        .join("")}</dl>`;
    case "table": {
      const cols = block.columns.map((column) => `<col${column.width ? ` style="width:${column.width}mm"` : ""}>`).join("");
      const heads = block.columns
        .map((column) => `<th scope="col" class="lab${column.kind === "number" ? " num" : ""}">${plain(column.head)}</th>`)
        .join("");
      const row = (cells: readonly RecordCell[], name = "") =>
        `<tr${name ? ` class="${name}"` : ""}>${cells.map((cell, index) => cellHtml(cell, block.columns[index])).join("")}</tr>`;
      return (
        `<table><colgroup>${cols}</colgroup><thead><tr>${heads}</tr></thead><tbody data-rows="">` +
        `${block.rows.map((cells) => row(cells)).join("")}${block.total ? row(block.total, "total") : ""}</tbody></table>`
      );
    }
    case "register":
      return `<div class="reg" data-rows="">${block.items
        .map(
          (item, index) =>
            `<div><span class="no">${pad(index + 1)}</span><div class="what"><b>${plain(item.title)}</b><p>${rich(item.text)}</p></div>` +
            `<div class="act"><span class="lab">${plain(block.actionLabel)}</span><p>${rich(item.action)}</p></div></div>`,
        )
        .join("")}</div>`;
    case "columns":
      return columnsSvg(block);
    case "note":
      return `<div class="note"><span class="lab">${plain(block.label)}</span><p>${rich(block.text)}</p></div>`;
    case "text":
      return `<div class="text">${block.paragraphs.map((paragraph) => `<p>${rich(paragraph)}</p>`).join("")}</div>`;
    case "list":
      return `<ul class="list" data-rows="">${block.items.map((item) => `<li>${rich(item)}</li>`).join("")}</ul>`;
  }
}

function blockHtml(block: RecordBlock): string {
  const heading = block.heading
    ? `<div class="sh"><i></i><span class="lab" data-title="">${plain(block.heading)}</span></div>`
    : "";
  const caption = block.caption ? `<p class="cap">${rich(block.caption)}</p>` : "";
  return `<section class="blk">${heading}${blockBody(block)}${caption}</section>`;
}

function sourceHtml(record: PhoenixRecord): string {
  const opening =
    `<header class="blk open node" data-keep=""><h1>${plain(record.headline.plain)} <em>${plain(record.headline.accent)}</em></h1>` +
    `<p>${rich(record.lead)}</p></header>${record.opening.map(blockHtml).join("")}`;
  const chapters = record.chapters.map(
    (chapter, index) =>
      `<header class="blk chap node" data-keep="" data-chapter="${pad(index + 1)}" data-name="${plain(chapter.title)}">` +
      `<h2><span class="no">${pad(index + 1)}</span>${plain(chapter.title)}</h2>` +
      `${chapter.lead ? `<p>${rich(chapter.lead)}</p>` : ""}</header>${chapter.blocks.map(blockHtml).join("")}`,
  );
  const end = `<section class="blk end" data-end=""><div class="sh"><i></i><span class="lab">End of the report</span></div></section>`;
  return opening + chapters.join("") + end;
}

function sheetHtml(record: PhoenixRecord, assets: PhoenixRecordAssets): string {
  const status = record.status ? ` · <em>${escapeHtml(record.status)}</em>` : "";
  const line = `PHOENIX WORKFORCE · ${record.title} · ${record.date}`.toUpperCase();
  return (
    `<img class="wm" src="${assets.watermarkSrc}" alt="">${escapeSafeChrome(line)}` +
    `<header class="hd"><div class="brand"><img src="${assets.emblemSrc}" alt="Phoenix Workforce"><div><b>PHOENIX</b><span>Workforce</span></div></div>` +
    `<div class="doc"><b>${plain(record.title)}</b><span>${escapeHtml(record.date)}${status}</span></div></header>` +
    `<div class="rail" data-rail=""></div><main class="col"></main>` +
    `<footer class="tb"><div><img src="${assets.companyMarkSrc}" alt="Sato Pharma"></div>` +
    `<div><span class="lab">On this page</span><p data-names=""></p></div>` +
    `<div><span class="lab">Figures read</span><p>${escapeHtml(record.readAt)}</p></div>` +
    `<div><span class="lab">Prepared by</span><p>${escapeHtml(record.preparedBy)}</p></div>` +
    `<div><span class="lab">Page</span><div class="pg" data-page=""></div></div></footer>`
  );
}

/** The security line is spread by its letter count, so a mark that needs escaping prints as a space. */
function escapeSafeChrome(line: string): string {
  return phoenixRecordChromeSvg(line.replace(/[<>&"']/g, " "));
}

/**
 * Plain ES5 in a string, on purpose: it runs inside the printed page, where nothing of the app's
 * bundle exists. Each run starts from the untouched template, so `pdf.ts` can call it again once the
 * fonts have arrived.
 */
const PAGINATE_SCRIPT = `
window.__phoenixRecordPaginate = function () {
  var source = document.getElementById('record-source');
  var chrome = document.getElementById('record-sheet');
  var sheets = document.getElementById('record-sheets');
  while (sheets.firstChild) sheets.removeChild(sheets.firstChild);
  var page = null, column = null, limit = 0, overflow = 0;
  function newPage() {
    page = document.createElement('section');
    page.className = 'page';
    page.appendChild(chrome.content.cloneNode(true));
    sheets.appendChild(page);
    column = page.querySelector('.col');
    // Nothing comes nearer to the title block than 3 mm.
    limit = page.querySelector('.tb').getBoundingClientRect().top - page.getBoundingClientRect().width * 3 / 210;
  }
  function fits(block) { return (block.lastElementChild || block).getBoundingClientRect().bottom <= limit; }
  // Rows that do not fit go to a continuation with the same headings, and with whatever stood under them.
  function carry(block) {
    var rows = block.querySelector('[data-rows]');
    if (!rows || rows.children.length < 10) return null;
    var rest = block.cloneNode(true);
    var restRows = rest.querySelector('[data-rows]');
    while (restRows.firstChild) restRows.removeChild(restRows.firstChild);
    var host = rows.tagName === 'TBODY' ? rows.parentNode : rows;
    var trailing = [];
    while (host.nextElementSibling) trailing.push(block.removeChild(host.nextElementSibling));
    while (rows.children.length > 4 && (!fits(block) || restRows.children.length < 4)) {
      restRows.insertBefore(rows.lastElementChild, restRows.firstChild);
    }
    if (!fits(block)) {
      while (restRows.firstChild) rows.appendChild(restRows.firstChild);
      trailing.forEach(function (each) { block.appendChild(each); });
      return null;
    }
    var title = rest.querySelector('[data-title]');
    if (title && !/, continued$/.test(title.textContent)) title.textContent += ', continued';
    return rest;
  }
  var queue = [].slice.call(source.content.cloneNode(true).children);
  newPage();
  while (queue.length) {
    var block = queue.shift();
    column.appendChild(block);
    block.classList.toggle('first', column.children.length === 1);
    if (fits(block)) continue;
    // The closing line is never worth a page of its own.
    if (block.hasAttribute('data-end')) { column.removeChild(block); continue; }
    var rest = carry(block);
    if (rest) { newPage(); queue.unshift(rest); continue; }
    // A heading goes with what it introduces.
    var moving = [block], before = block.previousElementSibling;
    while (before && before.hasAttribute('data-keep')) { moving.unshift(before); before = before.previousElementSibling; }
    if (!before) { overflow += 1; newPage(); continue; }
    moving.forEach(function (each) { column.removeChild(each); });
    queue = moving.concat(queue);
    newPage();
  }
  if (!column.children.length && sheets.children.length > 1) sheets.removeChild(page);
  var pages = sheets.querySelectorAll('.page'), running = null;
  // Page 1 opens on one feather, and the spine is its quill. It ends above the next thing tied to the
  // spine, and is left out where that comes too soon for it to be drawn at a fair size.
  var front = pages[0], opening = front.querySelector('.open');
  if (opening) {
    var paper = front.getBoundingClientRect(), unit = paper.width / 210, next = front.querySelector('.sh, .chap');
    var room = ((next ? next.getBoundingClientRect().top : limit) - paper.top) / unit - ${F.clear} - ${F.top};
    var size = Math.min(1, room / ${F.height});
    if (size >= ${F.smallest}) {
      var feather = document.getElementById('record-feather').cloneNode();
      feather.removeAttribute('id');
      feather.removeAttribute('hidden');
      feather.className = 'feather';
      feather.style.transform = 'translate(' + (${P.spine} - ${F.quill} * size) + 'mm, ${F.top}mm) scale(' + size + ')';
      front.insertBefore(feather, front.querySelector('.hd'));
      front.querySelector('[data-spine]').setAttribute('d', 'M${P.spine} ' + (${F.top} + ${F.height} * size - 0.6) + 'V${P.titleBlockTop}');
      opening.classList.remove('node');
    }
  }
  // The last page closes on the phoenix itself, where there is white enough to hold it. Never page 1, which
  // would give a one-page report the cover picture the owner asked to be without.
  var last = pages[pages.length - 1], closing = last.querySelector('[data-end]');
  if (closing && pages.length > 1) {
    var sheet = last.getBoundingClientRect(), mm = sheet.width / 210;
    var from = (closing.getBoundingClientRect().bottom - sheet.top) / mm, to = (limit - sheet.top) / mm;
    if (to - from >= 84) {
      var tail = document.createElement('div'), mark = document.getElementById('record-plate').cloneNode();
      tail.className = 'tail';
      tail.style.top = from + 'mm';
      tail.style.height = (to - from) + 'mm';
      mark.removeAttribute('id');
      mark.removeAttribute('hidden');
      tail.appendChild(mark);
      last.removeChild(last.querySelector('.wm'));
      last.appendChild(tail);
    }
  }
  for (var index = 0; index < pages.length; index += 1) {
    var each = pages[index], names = [], heads = each.querySelectorAll('[data-chapter]');
    var opens = each.querySelector('.col').firstElementChild;
    if (running && opens && !opens.hasAttribute('data-chapter')) {
      var number = document.createElement('b');
      number.textContent = running.getAttribute('data-chapter');
      each.querySelector('[data-rail]').appendChild(number);
      names.push(running.getAttribute('data-name'));
    }
    if (index === 0) names.push('Summary');
    for (var head = 0; head < heads.length; head += 1) { running = heads[head]; names.push(running.getAttribute('data-name')); }
    var label = each.querySelector('[data-names]'), foot = each.querySelector('.tb').getBoundingClientRect().bottom;
    label.textContent = names.join(' · ');
    // Two lines fit the title block at full size and three at the smaller one. Past that the names become numbers.
    var gap = each.getBoundingClientRect().width / 210;
    if (label.getBoundingClientRect().bottom > foot - gap) label.className = 'tight';
    if (label.getBoundingClientRect().bottom > foot - gap) {
      var held = each.querySelectorAll('[data-rail] b, .chap .no');
      label.className = '';
      label.textContent = (index === 0 ? 'Summary · ' : '') + 'Chapters ' + held[0].textContent + ' to ' + held[held.length - 1].textContent;
    }
    each.querySelector('[data-page]').innerHTML = (index + 1 < 10 ? '0' : '') + (index + 1) + '<span>of ' + pages.length + '</span>';
    var bars = each.querySelectorAll('[data-bar]'), lit = Math.round(bars.length * (index + 1) / pages.length);
    for (var bar = 0; bar < lit; bar += 1) bars[bar].setAttribute('fill', '${C.flame}');
  }
  return { pages: pages.length, overflow: overflow };
};
window.__phoenixRecordPaginate();
`;

/** Run by `pdf.ts` before it prints: wait for the fonts and pictures, then lay the sheets out again. */
export const PHOENIX_RECORD_SETTLE_SCRIPT =
  "document.fonts.ready.then(function () {" +
  " return Promise.all([].slice.call(document.images).map(function (image) {" +
  " return image.decode ? image.decode().catch(function () {}) : null; }));" +
  " }).then(function () { return window.__phoenixRecordPaginate(); })";

export function buildPhoenixRecordDocument(record: PhoenixRecord, assets: PhoenixRecordAssets): string {
  return (
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${plain(record.title)}</title>` +
    `<style>${assets.fontCss}${PHOENIX_RECORD_CSS}</style></head><body>` +
    `<template id="record-sheet">${sheetHtml(record, assets)}</template>` +
    `<template id="record-source">${sourceHtml(record)}</template>` +
    `<img id="record-feather" src="${assets.featherSrc}" alt="" hidden><img id="record-plate" src="${assets.plateSrc}" alt="" hidden>` +
    `<div id="record-sheets"></div><script>${PAGINATE_SCRIPT}</script></body></html>`
  );
}
