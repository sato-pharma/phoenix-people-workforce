/** The film as one page: every word and figure is written here, from the closing; `stage.js` only moves them. */

import { readFileSync } from "node:fs";
import path from "node:path";

import type { ClosingFilm } from "@/lib/sales/closing-film/film";
import { formatPercent } from "@/lib/sales/format";
import { escapeHtml } from "@/lib/hiring-pack/render-shared";

import type { FilmDress } from "./dress";
import { filmTimes } from "./times";

const HERE = path.join("scripts", "closing-film");

const egp = (value: number) => Math.round(value).toLocaleString("en-US");

export function signedPercent(ratio: number): string {
  return `${ratio < 0 ? "−" : "+"}${formatPercent(Math.abs(ratio))}`;
}

/** A figure that rolls up to itself: each digit is a strip ending on the real one, sized by the real one. */
function rolling(figure: string): string {
  let digits = 0;
  const cells = [...figure].map((character) => {
    if (!/\d/.test(character)) return `<span>${character}</span>`;
    const last = Number(character);
    const turns = 8 + digits++;
    const strip = Array.from({ length: turns + 1 }, (_, step) => `<s>${(((last - turns + step) % 10) + 10) % 10}</s>`).join("");
    return `<b><i>${character}</i><u data-turns="${turns}">${strip}</u></b>`;
  });
  return `<span class="roll" data-layout-ignore>${cells.join("")}</span>`;
}

type Outline = Array<Array<[number, number]>>;

/** Egypt, light enough to be drawn again for every frame. Islands and slivers under about 4 km go. */
export function simplifiedEgypt(): Outline {
  const { districts } = JSON.parse(readFileSync(path.join("src", "lib", "geo", "egypt-districts.generated.json"), "utf8")) as {
    districts: Array<{ polygons: Array<Array<Array<[number, number]>>> }>;
  };
  return districts.flatMap((district) => district.polygons.map((polygon) => polygon[0])).flatMap((ring) => {
    const lngs = ring.map((point) => point[0]);
    const lats = ring.map((point) => point[1]);
    if (Math.max(...lngs) - Math.min(...lngs) < 0.04 && Math.max(...lats) - Math.min(...lats) < 0.04) return [];
    const kept: Array<[number, number]> = [];
    for (const [lng, lat] of ring) {
      const before = kept.at(-1);
      if (!before || Math.hypot(lng - before[0], lat - before[1]) > 0.012) kept.push([Number(lng.toFixed(3)), Number(lat.toFixed(3))]);
    }
    return kept.length > 3 ? [kept] : [];
  });
}

/** Equal optical area, bottoms aligned, never overlapped: the identities' pack law. */
function packs(dress: FilmDress, shelf: number): string {
  const GAP = 72;
  const tallest = shelf - 110;
  let area = 200_000;
  const widthOf = () => dress.packs.reduce((total, pack) => total + Math.sqrt(area * pack.ratio), GAP * (dress.packs.length - 1));
  while (widthOf() > 1680 || Math.sqrt(area / Math.min(...dress.packs.map((pack) => pack.ratio))) > tallest) area -= 500;
  let left = (1920 - widthOf()) / 2;
  return dress.packs.map((pack, index) => {
    const width = Math.sqrt(area * pack.ratio);
    const height = width / pack.ratio;
    const html = `<img class="abs pack" src="assets/pack-${index}.png" alt="" style="left:${left.toFixed(1)}px;top:${(shelf - height).toFixed(1)}px;width:${width.toFixed(1)}px;height:${height.toFixed(1)}px">`;
    left += width + GAP;
    return html;
  }).join("");
}

export function filmHtml(film: ClosingFilm, dress: FilmDress): string {
  const monthYear = `${film.month} ${film.year}`;
  const gap = film.target - film.sales;
  const times = filmTimes(film);

  const COLUMN = { base: 930, left: 960, tallest: 520, width: 148 };
  const most = Math.max(...film.months.map((month) => month.sales));
  const step = (1800 - COLUMN.left) / film.months.length;
  const columns = film.months.map((month, index) => ({
    height: (COLUMN.tallest * month.sales) / most,
    left: 1800 - step * (film.months.length - index) + (step - COLUMN.width) / 2,
    now: index === film.months.length - 1,
    ...month,
  }));

  // Few products stand larger: the ledger keeps its foot and the shelf comes down to meet it.
  const rowHeight = Math.min(104, 420 / film.products.length);
  const ledgerTop = 1000 - 56 - film.products.length * rowHeight;
  const regionStep = Math.min(104, 750 / film.regions.length);

  const data = {
    columns: columns.map(({ height, left, now }) => ({ height, left, now })),
    columnBase: COLUMN.base,
    columnWidth: COLUMN.width,
    dress: { covered: dress.covered, eyebrow: dress.eyebrow, land: dress.land, landEdge: dress.landEdge, landSide: dress.landSide, short: dress.short },
    coveredIsLeft: dress.covered === dress.seamLeft,
    egypt: simplifiedEgypt(),
    reached: Math.min(1, film.achievement),
    regions: film.regions.map((region) => region.places.map((place) => [place.at[0], place.at[1], Math.round(place.sales)])),
    times,
  };

  const style = `:root{--base:${dress.base};--f0:${dress.field[0]};--f1:${dress.field[1]};--f2:${dress.field[2]};--f3:${dress.field[3]};--covered:${dress.covered};--short:${dress.short};--seam-l:${dress.seamLeft};--seam-r:${dress.seamRight};--eyebrow:${dress.eyebrow};--texture:${dress.textureOpacity}}`;

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${escapeHtml(`${film.line} monthly closing, ${monthYear}`)}</title>
<style>${style}
${readFileSync(path.join(HERE, "stage.css"), "utf8")}</style>
<script src="assets/gsap.min.js"></script>
</head>
<body>
<div id="film" data-composition-id="film" data-start="0" data-duration="${times.end}" data-width="1920" data-height="1080">
  <div class="abs" id="field"></div>
  <img class="abs" id="texture" src="assets/texture.svg" alt="" data-layout-ignore>
  <div class="abs" id="grain" data-layout-ignore></div>
  <div class="abs" id="frame" data-layout-ignore></div>

  <div class="scene" id="places">
    <canvas class="abs" id="map" width="1920" height="1080" data-layout-ignore></canvas>
    <p class="abs label nw">Share of target reached, by region</p>
    ${film.regions.map((region, index) => `<div class="abs region" style="top:${(280 + index * regionStep).toFixed(1)}px">
      <p class="said"><span class="name">${escapeHtml(region.name)}</span><span class="sold">${egp(region.sales)}</span>${region.achievement === null ? '<span class="pct none">No target</span>' : `<span class="pct">${formatPercent(region.achievement)}</span>`}</p>
      ${region.achievement === null
        ? `<i class="rule" style="top:${(regionStep - 22).toFixed(1)}px"></i>`
        : `<i class="track" style="top:${(regionStep - 25).toFixed(1)}px"><i style="width:${(Math.min(1, region.achievement) * 100).toFixed(2)}%"></i></i>`}
    </div>`).join("\n    ")}
    <p class="abs nw" id="credit" data-layout-ignore>Each column is one area’s sales. Boundaries: OCHA and CAPMAS</p>
  </div>

  <div class="abs" id="seam-r"></div>
  <div class="abs" id="seam-l"></div>

  <div class="abs" id="head">
    <img src="assets/logo.png" alt="Sato Pharma">
    <p class="tag"><span class="mark">${dress.mark}</span><span class="nw">${escapeHtml(`${film.line}, ${monthYear}`)}</span></p>
  </div>

  <div class="scene" id="title">
    <div class="abs mark">${dress.mark}</div>
    <p class="abs what">Monthly closing</p>
    <p class="abs month serif">${escapeHtml(monthYear)}</p>
    <p class="abs line serif">${escapeHtml(film.line)}</p>
  </div>

  <div class="scene" id="result">
    <p class="abs label">Sales</p>
    <p class="abs sales serif">${rolling(egp(film.sales))}<em>EGP</em></p>
    <p class="abs pct serif nw">${formatPercent(film.achievement)}<em>of target</em></p>
    <p class="abs aim nw"><span>Target</span> <b>${egp(film.target)}</b><br><span>${gap >= 0 ? "Short by" : "Ahead by"}</span> <b>${egp(Math.abs(gap))}</b></p>
  </div>

  ${film.growth === null ? "" : `<div class="scene" id="months">
    <p class="abs label">Sales by month</p>
    <p class="abs change serif nw">${signedPercent(film.growth)}</p>
    <p class="abs versus nw">against ${escapeHtml(film.months[film.months.length - 2].month)}</p>
    ${columns.map((column) => `${column.now ? "" : `<div class="abs col" style="left:${column.left.toFixed(1)}px;top:${(COLUMN.base - column.height).toFixed(1)}px;width:${COLUMN.width}px;height:${column.height.toFixed(1)}px"></div>`}
    <p class="abs col-value${column.now ? " now" : ""}" style="left:${(column.left + COLUMN.width / 2 - 150).toFixed(1)}px;top:${(COLUMN.base - column.height - 60).toFixed(1)}px">${egp(column.sales)}</p>
    <p class="abs col-name${column.now ? " now" : ""}" style="left:${(column.left + COLUMN.width / 2 - 150).toFixed(1)}px">${column.month}</p>`).join("\n    ")}
  </div>`}

  <div class="abs" id="sheet">
    <div class="abs edge"></div>
    <div class="scene" id="products">
      ${packs(dress, ledgerTop - 48)}
      <div class="abs" id="ledger" data-hold style="top:${ledgerTop}px">
        <div class="row top" style="top:0;height:56px"><span class="name">Product</span><span class="value">Sales, EGP</span><span class="share">Share</span></div>
        ${film.products.map((product, index) => `<div class="row" style="top:${(56 + index * rowHeight).toFixed(1)}px;height:${rowHeight.toFixed(1)}px"><span class="name">${escapeHtml(product.name)}</span><span class="bar"><i style="width:${(Math.max(0, product.share) * 100).toFixed(2)}%"></i></span><span class="value">${egp(product.sales)}</span><span class="share">${formatPercent(product.share)}</span></div>`).join("\n        ")}
      </div>
    </div>
    <div class="scene" id="closing">
      <p class="abs say serif nw">${egp(film.sales)} <em>EGP</em></p>
      <p class="abs of nw">${formatPercent(film.achievement)} of the ${egp(film.target)} target</p>
      <p class="abs source nw">From the Monthly Closing published on ${film.publishedOn}</p>
      <img class="abs arabic" src="assets/arabic.png" alt="">
    </div>
  </div>

  <div class="scene" id="close">
    <p class="abs what">${escapeHtml(film.line)} monthly closing</p>
    <p class="abs month serif nw">${escapeHtml(monthYear)}</p>
  </div>
</div>
<script>
const FILM = ${JSON.stringify(data)};
${readFileSync(path.join(HERE, "stage.js"), "utf8")}</script>
</body>
</html>
`;
}
