// Recruitment — the four job-post designs that began as hand-made posts (owner, 22 Dec 2026: "any hiring
// template you made for me should be here").
//
// 🔒 EACH ONE IS A POST HE ALREADY PUBLISHED, PORTED TO THE JOB POSTS PAGE. The sources are in
// F:\Hiring Posts: Delta 2 Anti-Infective (23 Nov 2026), Giza CNS (30 Nov 2026), Personnel Specialist
// Premium (10 Dec 2026) and Delta 2 Pedia (2 Oct 2026, the Arabic calligraphy hero). Colour, type and
// furniture are his; only the words and the number of areas change with the post.
//
// The same laws as templates.ts: pure, no invented copy, every typed string arrives escaped, no rounded
// corner, a title shrinks and the lists step down with --k before anything is cut. Two of these looks
// draw a wire between the areas and one draws a frame, so they measure the page AFTER the layout pass:
// window.__jobPostDraw, which that pass calls each time it runs.

import type { JobPostAssets, JobPostContent, JobPostLine } from "@/lib/recruitment/job-posts/templates";

/** What a design is handed: the words already escaped (all but `c`), and the shared pieces it may use. */
export type HandMadeParts = {
  c: JobPostContent;
  a: JobPostAssets;
  t: string[];
  h: string[];
  f: Array<[label: string, value: string]>;
  duties: string;
  needs: string;
  areas: (cls?: string, style?: string) => string;
  applySub: string;
  /** The QR code of this advert on its white square, or nothing when no place was chosen. */
  qr: string;
  num: string;
  doc: (name: string, assets: JobPostAssets, css: string, body: string, fonts?: string) => string;
  esc: (value: string) => string;
  line: (line: JobPostLine) => string;
  watermark: (style: string) => string;
  foot: string;
  footCss: string;
};

const INTER = (a: JobPostAssets) => `
  @font-face { font-family: "Inter"; src: url("${a.inter}") format("woff2"); font-weight: 100 900; font-display: block; }`;

const SERIF = (a: JobPostAssets) => `
  @font-face { font-family: "Playfair Display"; font-style: normal; src: url("${a.serif}") format("woff2"); font-weight: 400 900; font-display: block; }
  @font-face { font-family: "Playfair Display"; font-style: italic; src: url("${a.serifItalic}") format("woff2"); font-weight: 400 900; font-display: block; }`;

const two = (n: number) => String(n).padStart(2, "0");

function numbered(p: HandMadeParts): string {
  return p.c.duties.map((line, i) => `<li><span class="n">${two(i + 1)}</span><p data-f="d${i}">${p.line(line)}</p></li>`).join("");
}

/** The security line round the frame: the same few words, repeated to the length a side needs. */
function microtext(words: string[], characters: number): string {
  const unit = `${words.filter(Boolean).join(" · ").toUpperCase()} · `;
  return unit.repeat(Math.max(1, Math.ceil(characters / unit.length)));
}

/* ───────────── Anti-Infective and CNS: one anatomy, two liveries ───────────── */

/** Six stations to a row, so up to twelve areas stand in two rows and never run together. */
const STATIONS_PER_ROW = 6;

type Livery = {
  field: string;
  grain: number;
  vignette: string;
  left: string;
  right: string;
  eyebrow: string;
  eyebrowRgb: string;
  base: string;
  node: string;
  titlePx: number;
  numeralItalic: boolean;
  whereDot: string;
  baseDot: string;
  cornerLeft: string;
  cornerRight: string;
  /** Straight = the Anti-Infective rail; staggered = the CNS network. */
  wire: "rail" | "network";
};

function fieldCss(l: Livery, stations: number): string {
  const columns = Math.min(stations, STATIONS_PER_ROW) || 1;
  const nameSize = stations <= 1 ? 40 : stations <= 3 ? 31 : stations <= 4 ? 28 : stations <= 6 ? 23 : 19;
  return `
  :root { --left: ${l.left}; --right: ${l.right}; --hair: #dde4e8; --faint: #7d8994; }
  body { font-family: "Inter", Arial, sans-serif; font-feature-settings: normal; color: #0a1322; }
  .page { background: #fff; }
  .field { position: relative; flex: 1 0 auto; display: flex; flex-direction: column; justify-content: space-between; overflow: hidden; padding: 150px 72px calc(var(--k) * 42px); color: #fff; background: ${l.field}; }
  .field > * { position: relative; z-index: 2; }
  .field > .deco { position: absolute; z-index: 0; inset: 0; width: 100%; height: 100%; pointer-events: none; }
  .field > .grain { opacity: ${l.grain}; mix-blend-mode: overlay; }
  /* The grain is a live filter: on paper it is flattened to a 27 MB page and four seconds, so the PDF goes without. */
  @media print { .field > .grain { display: none; } }
  .field > .vig { background: ${l.vignette}; }
  .field > .fr1 { inset: 24px 24px 0; width: auto; height: auto; border: 1px solid rgba(255,255,255,.15); border-bottom: 0; }
  .field > .fr2 { inset: 31px 31px 0; width: auto; height: auto; border: 1px solid rgba(255,255,255,.055); border-bottom: 0; }
  .field > .micro { inset: 0 0 auto; height: 1350px; }
  .field > .corner { position: absolute; width: 30px; height: 30px; top: 18px; border: 0 solid; border-top-width: 2px; }
  .field > .corner.l { left: 18px; border-left-width: 2px; border-color: ${l.cornerLeft}; }
  .field > .corner.r { right: 18px; border-right-width: 2px; border-color: ${l.cornerRight}; }
  .field > .logo { position: absolute; left: 70px; top: 52px; height: 62px; }
  .field > .seal { position: absolute; right: 72px; top: 50px; width: 108px; height: 108px; border: 1px solid rgba(255,255,255,.3); background: rgba(0,0,0,.26); display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 7px; outline: 1px solid rgba(255,255,255,.10); outline-offset: 5px; }
  .seal span { font-size: 8.5px; font-weight: 700; letter-spacing: .26em; text-indent: .26em; text-transform: uppercase; color: rgba(255,255,255,.66); }
  .seal b { font-family: "Playfair Display", serif; font-size: 42px; font-weight: 500; line-height: 1; font-variant-numeric: lining-nums; }
  .seal i { width: 32px; height: 2px; display: block; background: linear-gradient(90deg, var(--left) 50%, var(--right) 50%); }
  .head { text-align: center; }
  .eyebrow { display: flex; align-items: center; justify-content: center; gap: 18px; color: ${l.eyebrow}; font-size: 13px; font-weight: 600; letter-spacing: .38em; text-transform: uppercase; }
  .eyebrow s { display: block; width: 54px; height: 1px; background: linear-gradient(90deg, rgba(${l.eyebrowRgb},0), rgba(${l.eyebrowRgb},.8)); }
  .eyebrow s:last-child { transform: scaleX(-1); }
  .eyebrow em { font-style: normal; margin-right: -.38em; }
  h1 { margin: calc(var(--k) * 24px) -20px 0; font-family: "Playfair Display", serif; font-weight: 500; font-size: calc((.35 + .65 * var(--k)) * ${l.titlePx}px); line-height: .98; letter-spacing: .008em; text-shadow: 0 2px 14px rgba(0,0,0,.30); }
  h1 span { display: block; white-space: nowrap; padding-bottom: .06em; }
  h1 .it { font-style: italic; font-weight: 400; }
  .state { margin-top: calc(var(--k) * 20px); font-family: "Playfair Display", serif; font-size: 25px; line-height: 1.3; color: rgba(255,255,255,.9); }
  .ruleset { margin: calc(var(--k) * 26px) auto 0; display: flex; align-items: center; justify-content: center; width: 340px; }
  .ruleset s { display: block; height: 2px; flex: 1; background: linear-gradient(90deg, transparent, var(--left)); }
  .ruleset s:last-child { background: linear-gradient(90deg, var(--right), transparent); }
  .ruleset em { width: 8px; height: 8px; background: #fff; transform: rotate(45deg); margin: 0 12px; }
  .ruleset svg { width: 38px; height: 33px; margin: 0 12px; }
  .where { margin-top: calc(var(--k) * 20px); display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 8px 16px; color: rgba(255,255,255,.82); font-size: 14px; font-weight: 600; letter-spacing: .24em; text-transform: uppercase; }
  .where b { color: #fff; font-weight: 700; }
  .where i { display: block; width: 5px; height: 5px; margin-left: -.24em; background: ${l.whereDot}; transform: rotate(45deg); }
  .rep { margin-top: 12px; font-size: 15px; color: rgba(255,255,255,.72); }
  .rep b { color: #fff; font-weight: 600; }
  /* The areas, each one a station of its own on one wire. */
  .field .areas.terr.terr { position: static; display: block; margin: calc(var(--k) * 30px) 0 0; padding: 0; border: 0; background: none; }
  .field .areas.terr.terr .ak { justify-content: center; font-size: 11px; letter-spacing: .34em; text-indent: .34em; color: rgba(255,255,255,.62); }
  .field .areas.terr.terr .ak s { display: none; }
  .field .areas.terr.terr .al { display: grid; grid-template-columns: repeat(${columns}, minmax(0, 1fr)); gap: calc(var(--k) * 26px) 0; margin: 18px ${stations <= 3 ? 0 : -30}px 0; }
  .field .areas.terr.terr .al span { flex-direction: column-reverse; justify-content: flex-start; align-items: center; gap: 13px; padding: 0 7px; background: none; box-shadow: none; text-align: center; color: #fff; font-family: "Playfair Display", serif; font-size: ${nameSize}px; font-weight: 500; line-height: 1.12; letter-spacing: 0; font-variant-numeric: lining-nums; }
  .field .areas.terr.terr .al span i { position: relative; flex: 0 0 auto; width: 16px; height: 16px; background: ${l.node}; border: 2px solid #fff; }
  .field .areas.terr.terr .al span i::after { content: ""; position: absolute; inset: 2px; background: #fff; }
  ${l.wire === "network" ? networkStagger(stations) : ".field .areas.terr.terr { padding-bottom: 16px; }"}
  .field > .wire { z-index: 1; }
  .seam { flex-shrink: 0; height: 8px; background: linear-gradient(90deg, var(--left) 50%, var(--right) 50%); }
  .foot { position: relative; flex: 0 1 auto; padding: calc(var(--k) * 36px) 72px calc(var(--k) * 30px); display: flex; flex-direction: column; color: #45515a; background: #fff; }
  .foot > * { position: relative; z-index: 1; }
  .foot > .wm { position: absolute; z-index: 0; }
  .cols { display: grid; grid-template-columns: 1fr 1fr; column-gap: 64px; }
  .cols::before { content: ""; position: absolute; left: 50%; top: 0; bottom: 0; width: 1px; background: var(--hair); }
  h3 { display: flex; align-items: center; gap: 14px; font-size: 12px; font-weight: 700; letter-spacing: .30em; color: #0a1322; text-transform: uppercase; padding-bottom: 15px; border-bottom: 1px solid #0a1322; }
  h3 s { display: block; width: 30px; height: 3px; background: var(--left); }
  h3 .c { margin-left: auto; font-family: "Playfair Display", serif; font-style: ${l.numeralItalic ? "italic" : "normal"}; font-weight: 500; font-size: 17px; letter-spacing: 0; font-variant-numeric: lining-nums; color: var(--left); }
  .b h3 s { background: var(--right); } .b h3 .c { color: var(--right); }
  .cols li { position: relative; padding: calc(var(--k) * 11px) 0 calc(var(--k) * 11px) 34px; border-bottom: 1px solid var(--hair); font-size: calc(var(--k) * 17px); line-height: 1.36; }
  .cols li:last-child { border-bottom: 0; }
  .cols li b { color: #0a1322; }
  .cols li .n { position: absolute; left: 0; font-family: "Playfair Display", serif; font-style: ${l.numeralItalic ? "italic" : "normal"}; font-weight: 500; color: var(--left); font-variant-numeric: lining-nums; }
  .cols li s { position: absolute; left: 3px; top: calc(var(--k) * 11px + var(--k) * 17px * .68 - 3.5px); width: 7px; height: 7px; background: var(--right); transform: rotate(45deg); }
  .k { font-size: 10.5px; font-weight: 700; letter-spacing: .32em; color: var(--faint); text-transform: uppercase; }
  .how { font-size: 16px; line-height: 1.5; color: #45515a; }
  .how b { color: #0a1322; font-weight: 700; }
  .num { position: relative; flex-shrink: 0; padding: 12px 24px 14px 26px; border: 1px solid #0a1322; outline: 1px solid var(--hair); outline-offset: 4px; background: #fff; }
  .num::before, .num::after { content: ""; position: absolute; width: 22px; height: 22px; border: 0 solid; }
  .num::before { left: -10px; top: -10px; border-color: var(--left); border-left-width: 3px; border-top-width: 3px; }
  .num::after { right: -10px; bottom: -10px; border-color: var(--right); border-right-width: 3px; border-bottom-width: 3px; }
  .num .k { display: flex; align-items: center; gap: 10px; }
  .num .k i { display: block; width: 26px; height: 2px; background: linear-gradient(90deg, var(--left) 50%, var(--right) 50%); }
  .num b { display: block; margin-top: 6px; font-size: 37px; font-weight: 800; letter-spacing: .015em; color: #0a1322; line-height: 1; white-space: nowrap; font-variant-numeric: lining-nums tabular-nums; }
  .apply { flex-shrink: 0; margin-top: calc(var(--k) * 22px); padding-top: calc(var(--k) * 26px); border-top: 1px solid var(--hair); display: flex; align-items: center; justify-content: space-between; gap: 48px; }
  .apply .how { margin-top: 9px; }
  .apply.scan { gap: 38px; padding-top: calc(var(--k) * 14px); }
  .apply .qr { outline: 1px solid var(--hair); }
  .base { flex-shrink: 0; height: 56px; background: ${l.base}; display: flex; align-items: center; justify-content: space-between; padding: 0 72px; font-size: 10.5px; font-weight: 700; letter-spacing: .32em; color: rgba(255,255,255,.72); text-transform: uppercase; }
  .base div { display: flex; align-items: center; gap: 14px; }
  .base em { display: block; width: 5px; height: 5px; margin-left: -.32em; background: ${l.baseDot}; transform: rotate(45deg); }
  .base > span { letter-spacing: .22em; color: rgba(255,255,255,.9); text-transform: none; font-weight: 600; font-size: 12px; }`;
}

/** The network's hubs stand at different heights, as they do on the Giza post; the wire joins them. */
function networkStagger(stations: number): string {
  if (stations < 2) return ".field .areas.terr.terr { padding-bottom: 26px; }";
  const drops = stations === 2 ? [0, 22] : stations === 3 ? [16, 0, 24] : [22, 44, 12, 0, 20, 44];
  const rules = drops.map((drop, i) => `.field .areas.terr.terr .al span:nth-child(${drops.length}n + ${i + 1}) { transform: translateY(${drop}px); }`).join("\n  ");
  return `.field .areas.terr.terr { padding-bottom: 62px; }
  .field .areas.terr.terr .al { row-gap: 44px; }
  ${rules}`;
}

/**
 * The wire, drawn once the layout has settled and again after every retyped word: it is measured from the
 * stations themselves, so it always meets them. Seeded, so the preview and the download are identical.
 */
const WIRE_SCRIPT = `<script>
window.__jobPostDraw = () => {
  const svg = document.querySelector("svg.wire");
  const field = document.querySelector(".field");
  if (!svg || !field) return;
  const box = field.getBoundingClientRect();
  const scale = box.width / field.offsetWidth || 1;
  svg.setAttribute("viewBox", "0 0 " + field.offsetWidth + " " + field.offsetHeight);
  const left = svg.getAttribute("data-left"), right = svg.getAttribute("data-right"), rail = svg.getAttribute("data-wire") === "rail";
  const points = Array.from(field.querySelectorAll(".areas .al span i")).map((el) => { const r = el.getBoundingClientRect(); return [(r.left + r.width / 2 - box.left) / scale, (r.top + r.height / 2 - box.top) / scale]; });
  const rows = [];
  for (let i = 0; i < points.length; i += ${STATIONS_PER_ROW}) rows.push(points.slice(i, i + ${STATIONS_PER_ROW}));
  const f = (n) => n.toFixed(1);
  let out = "";
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  rows.forEach((row, index) => {
    if (!row.length) return;
    const lone = row.length === 1;
    const a = lone ? [row[0][0] - 260, row[0][1]] : row[0];
    const z = lone ? [row[0][0] + 260, row[0][1]] : row[row.length - 1];
    const id = "wire" + index;
    out += '<linearGradient id="' + id + '" gradientUnits="userSpaceOnUse" x1="' + f(a[0]) + '" y1="0" x2="' + f(z[0]) + '" y2="0"><stop offset=".5" stop-color="' + left + '"/><stop offset=".5" stop-color="' + right + '"/></linearGradient>';
    if (rail) {
      for (let x = a[0], n = 0; x <= z[0] + 0.5; x += (z[0] - a[0]) / 35, n += 1) out += '<path d="M' + f(x) + " " + f(a[1] + 8) + "v" + (n % 5 ? 6 : 10) + '" stroke="#fff" stroke-opacity="' + (n % 5 ? 0.26 : 0.4) + '"/>';
    } else {
      row.forEach((p, i) => row.forEach((q, j) => {
        if (j < i + 2) return;
        const mx = (p[0] + q[0]) / 2, my = Math.max(p[1], q[1]) + 16 + Math.abs(q[0] - p[0]) * 0.05;
        if (j - i < 4) out += '<path d="M' + f(p[0]) + " " + f(p[1]) + " Q" + f(mx) + " " + f(my) + " " + f(q[0]) + " " + f(q[1]) + '" fill="none" stroke="#fff" stroke-opacity=".2"/>';
      }));
      row.forEach((p) => {
        for (let k = 0; k < 5; k += 1) {
          const angle = 0.25 + (k / 4) * (Math.PI - 0.5) + (rnd() - 0.5) * 0.4, length = 24 + rnd() * 22;
          const x = p[0] + Math.cos(angle) * length * 1.6, y = p[1] + Math.sin(angle) * length * 0.8;
          out += '<path d="M' + f(p[0]) + " " + f(p[1]) + "L" + f(x) + " " + f(y) + '" stroke="#fff" stroke-opacity=".3" stroke-width=".9"/><circle cx="' + f(x) + '" cy="' + f(y) + '" r="' + f(1.4 + rnd() * 1.2) + '" fill="#fff" fill-opacity=".55"/>';
        }
      });
    }
    const line = lone ? [a, z] : row;
    out += '<path d="M' + line.map((p) => f(p[0]) + " " + f(p[1])).join("L") + '" fill="none" stroke="url(#' + id + ')" stroke-width="2.2"/>';
  });
  svg.innerHTML = out;
};
</script>`;

/** The engraved rings behind the Anti-Infective title: each one ripples a little after the last. */
const RINGS_SCRIPT = `<script>
(() => {
  const host = document.getElementById("rings");
  let out = "";
  for (let i = 0; i < 48; i += 1) {
    const base = 170 + i * 11, swing = 4 + i * 0.12, phase = i * 0.21;
    let d = "";
    for (let k = 0; k <= 480; k += 1) {
      const t = (k / 480) * Math.PI * 2, r = base + swing * Math.sin(24 * t + phase);
      d += (k ? "L" : "M") + (540 + r * Math.cos(t)).toFixed(1) + " " + (300 + r * Math.sin(t)).toFixed(1);
    }
    out += '<path d="' + d + 'Z"/>';
  }
  host.innerHTML = out;
})();
</script>`;

const GRAIN = `<svg class="deco grain" aria-hidden="true"><filter id="g"><feTurbulence type="fractalNoise" baseFrequency=".85" numOctaves="3" stitchTiles="stitch"/></filter><rect width="100%" height="100%" filter="url(#g)"/></svg>`;

/** The dark field and its title, the areas on their wire, the seam, and the two lists under it. */
function lineDesign(p: HandMadeParts, l: Livery, look: string, art: { back: string; ornament: string; scripts: string; css: string; apply: string }): string {
  const count = p.c.areas.length;
  const noun = `${p.c.areaNoun === "region" ? "Region" : "Area"}${count === 1 ? "" : "s"}`;
  const fact = (label: string) => p.f.find(([k]) => k === label)?.[1];
  const line = fact("Line");
  const micro = microtext(["Sato Pharma", p.t.join(" "), line ? `${line} line` : (fact("Department") ?? "")], 900);
  const title = p.t.length > 1 ? `<span>${p.t[0]}</span><span class="it">${p.t[1]}</span>` : `<span>${p.t[0] ?? ""}</span>`;
  const reports = fact("Reports to");
  return p.doc(`${p.c.title} - ${look}`, p.a, `${fieldCss(l, count)}${art.css}`, `
<div class="page">
  <section class="field">
    ${art.back}${GRAIN}<div class="deco vig"></div>
    <div class="deco fr1"></div><div class="deco fr2"></div>
    <svg class="deco micro" viewBox="0 0 1080 1350" aria-hidden="true"><path id="mp" d="M27.6 1350V27.6H1052.4V1350" fill="none"/><text font-family="Inter, sans-serif" font-size="4.6" font-weight="600" letter-spacing="1.1" fill="#fff" fill-opacity=".34" dominant-baseline="central"><textPath href="#mp">${micro}</textPath></text></svg>
    <div class="corner l"></div><div class="corner r"></div>
    <img class="logo" src="${p.a.logoOnDark}" alt="Sato Pharma">
    ${count ? `<div class="seal"><span>Hiring</span><b>${two(count)}</b><i></i><span>${noun}</span></div>` : ""}
    <svg class="deco wire" data-wire="${l.wire}" data-left="${l.left}" data-right="${l.right}" aria-hidden="true"></svg>
    <div class="head">
      <div class="eyebrow"><s></s><em>We are hiring</em><s></s></div>
      <h1>${title}</h1>
      ${p.h.length ? `<div class="state">${p.h.map((part) => `<div>${part}</div>`).join("")}</div>` : ""}
      <div class="ruleset"><s></s>${art.ornament}<s></s></div>
      <div class="where"><b>${line ? `${line} line` : fact("Department")}</b><i></i><span>${fact("Employment")}</span><i></i><span>${fact("Location")}</span></div>
      ${reports ? `<div class="rep">Reports to <b>${reports}</b></div>` : ""}
    </div>
    ${p.areas("dark terr")}
  </section>
  <div class="seam"></div>
  <section class="foot fit">
    ${p.watermark("right: 4px; bottom: 90px; width: 372px; --wm: rgba(10,30,70,.06)")}
    <div class="cols">
      <div class="a"><h3><s></s>What you will do<span class="c">${two(p.c.duties.length)}</span></h3><ul>${numbered(p)}</ul></div>
      <div class="b"><h3><s></s>What you bring<span class="c">${two(p.c.needs.length)}</span></h3><ul>${p.needs}</ul></div>
    </div>
    ${art.apply}
  </section>
  <footer class="base"><div>Sato Pharma<em></em>${line ? `Join the ${line} line` : "Careers"}</div><span>www.satopharma.com</span></footer>
</div>${art.scripts}${WIRE_SCRIPT}`, `${INTER(p.a)}${SERIF(p.a)}`);
}

const applyRow = (p: HandMadeParts) => `<div class="apply${p.qr ? " scan" : ""}"><div><div class="k">How to apply</div><div class="how">${p.applySub}</div></div><div class="num"><div class="k"><i></i>WhatsApp</div><b>${p.num}</b></div>${p.qr}</div>`;

export function antiInfective(p: HandMadeParts): string {
  return lineDesign(p, {
    field: "radial-gradient(1120px 780px at 50% 34%, #0b3685 0%, #052462 36%, #001641 70%, #000a26 100%)",
    grain: 0.055,
    vignette: "radial-gradient(980px 820px at 50% 44%, rgba(0,0,0,0) 42%, rgba(0,0,0,.40) 100%)",
    left: "#d20000",
    right: "#0384db",
    eyebrow: "#67c2f6",
    eyebrowRgb: "103,194,246",
    base: "#000a26",
    node: "#001641",
    titlePx: 122,
    numeralItalic: true,
    whereDot: "rgba(255,255,255,.55)",
    baseDot: "rgba(255,255,255,.5)",
    cornerLeft: "rgba(255,255,255,.62)",
    cornerRight: "rgba(255,255,255,.62)",
    wire: "rail",
  }, "Navy seam", {
    apply: applyRow(p),
    back: `<svg class="deco" viewBox="0 0 1080 752" preserveAspectRatio="xMidYMin slice" aria-hidden="true"><g id="rings" fill="none" stroke="#fff" stroke-opacity=".05" stroke-width=".7"></g></svg>`,
    css: "",
    ornament: "<em></em>",
    scripts: RINGS_SCRIPT,
  });
}

const LEAF = `<svg viewBox="0 0 220 192" aria-hidden="true"><g fill="currentColor"><path d="M110 150L15.7 106.1A104 104 0 0 1 104.6 46.1L110 96L115.4 46.1A104 104 0 0 1 204.3 106.1Z"/><rect x="106.5" y="146" width="7" height="40"/></g></svg>`;

/** The line this design belongs to. Its product stands on the post unless the post names another line. */
const NETWORK_LINE = "CNS";

export function cns(p: HandMadeParts): string {
  // Two rows of areas AND the cartons left the lists at 64% of their size, too small to read on a phone.
  const packs = (!p.c.line || p.c.line.trim().toUpperCase() === NETWORK_LINE) && p.c.areas.length <= STATIONS_PER_ROW;
  return lineDesign(p, {
    field: "radial-gradient(1120px 800px at 50% 30%, #2f6b33 0%, #1d5226 36%, #0f3a1a 70%, #04210f 100%)",
    grain: 0.055,
    vignette: "radial-gradient(980px 820px at 50% 42%, rgba(0,0,0,0) 40%, rgba(0,0,0,.42) 100%)",
    left: "#63b24a",
    right: "#e5732a",
    eyebrow: "#a7e08f",
    eyebrowRgb: "167,224,143",
    base: "#04210f",
    node: "#0f3a1a",
    titlePx: 108,
    numeralItalic: false,
    whereDot: "#a7e08f",
    baseDot: "#63b24a",
    cornerLeft: "#63b24a",
    cornerRight: "#e5732a",
    wire: "network",
  }, "Green network", {
    apply: packs
      ? `<div class="apply show${p.qr ? " scan" : ""}">
      <div class="left"><div class="k">How to apply</div>${p.qr ? `<div class="scanrow">${p.qr}<div class="num"><div class="k"><i></i>WhatsApp</div><b>${p.num}</b></div></div>` : `<div class="num"><div class="k"><i></i>WhatsApp</div><b>${p.num}</b></div>`}<div class="how">${p.applySub}</div></div>
      <div class="right"><div class="stagelbl">${LEAF}<span class="k">From our line</span><s></s><b>Tebofortin</b></div>
        <div class="stage"><div class="bg"><img src="${p.a.connectome}" alt=""></div><div class="k1"></div><div class="surface"></div>
          <div class="packs"><img src="${p.a.packForte}" alt="Tebofortin Forte 80 mg"><img src="${p.a.packIntens}" alt="Tebofortin Intens 120 mg"></div>
          <div class="tags"><div><s></s><b>80</b><span>mg<em>Forte</em></span></div><div><s></s><b>120</b><span>mg<em>Intens</em></span></div></div></div></div>
    </div>`
      : applyRow(p),
    back: `<img class="deco net" src="${p.a.connectome}" alt="">`,
    css: `
  .field > .net { height: 760px; opacity: .7; -webkit-mask-image: linear-gradient(180deg, #000 0, #000 150px, rgba(0,0,0,.28) 260px, rgba(0,0,0,.22) 430px, rgba(0,0,0,0) 540px); mask-image: linear-gradient(180deg, #000 0, #000 150px, rgba(0,0,0,.28) 260px, rgba(0,0,0,.22) 430px, rgba(0,0,0,0) 540px); }
  .foot > .wm { bottom: 250px !important; width: 300px !important; }
  .apply.show { display: grid; grid-template-columns: minmax(0, 1fr) 520px; column-gap: 40px; align-items: start; padding-top: calc(var(--k) * 18px); }
  .apply.show .num { display: inline-block; margin-top: 20px; }
  .apply.show .num b { font-size: 34px; }
  .apply.show .how { margin-top: 16px; font-size: 14px; line-height: 1.45; }
  .apply.show.scan { column-gap: 28px; }
  .scanrow { margin-top: 12px; display: flex; align-items: center; gap: 24px; }
  .apply.show .scanrow .qr { width: 140px; height: 140px; }
  .apply.show .scanrow .num { margin-top: 0; padding: 12px 16px 14px; }
  .apply.show .scanrow .num b { font-size: 24px; letter-spacing: 0; }
  .apply.show.scan .how { margin-top: 12px; font-size: 13px; }
  .stagelbl { display: flex; align-items: center; gap: 10px; }
  .stagelbl svg { width: 20px; height: 17px; color: var(--left); flex: none; }
  .stagelbl s { display: block; flex: 1; height: 1px; background: var(--hair); }
  .stagelbl b { font-family: "Playfair Display", serif; font-weight: 500; font-size: 19px; color: #0a1322; line-height: 1; }
  .stage { position: relative; margin-top: 24px; height: 150px; }
  .stage .bg { position: absolute; inset: 0; overflow: hidden; background: radial-gradient(520px 300px at 50% 18%, #2f6b33 0%, #1d5226 36%, #0f3a1a 70%, #04210f 100%); }
  .stage .bg img { position: absolute; left: -90px; top: -150px; width: 640px; opacity: .42; }
  .stage .k1 { position: absolute; inset: 6px; border: 1px solid rgba(255,255,255,.17); }
  .stage::before, .stage::after { content: ""; position: absolute; width: 22px; height: 22px; border: 0 solid; z-index: 3; }
  .stage::before { left: -10px; top: -10px; border-color: var(--left); border-left-width: 3px; border-top-width: 3px; }
  .stage::after { right: -10px; bottom: -10px; border-color: var(--right); border-right-width: 3px; border-bottom-width: 3px; }
  .stage .surface { position: absolute; left: 0; right: 0; top: 94px; bottom: 0; background: rgba(2,20,9,.30); border-top: 1px solid rgba(255,255,255,.22); }
  .stage .packs { position: absolute; left: 0; right: 0; top: -16px; height: 110px; display: flex; align-items: flex-end; justify-content: center; gap: 30px; z-index: 2; }
  .stage .packs img { display: block; height: 109px; }
  .stage .tags { position: absolute; left: 0; right: 0; top: 108px; display: flex; justify-content: center; gap: 30px; }
  .stage .tags > div { width: 222px; display: flex; align-items: center; justify-content: center; gap: 9px; color: #fff; }
  .stage .tags s { display: block; width: 3px; height: 30px; background: var(--left); }
  .stage .tags > div + div s { background: var(--right); }
  .stage .tags b { font-family: "Playfair Display", serif; font-size: 31px; font-weight: 500; line-height: 1; font-variant-numeric: lining-nums; }
  .stage .tags span { display: flex; flex-direction: column; gap: 4px; font-size: 9px; font-weight: 700; letter-spacing: .24em; line-height: 1; text-transform: uppercase; color: rgba(255,255,255,.7); }
  .stage .tags em { font-style: normal; color: #8fd36f; }
  .stage .tags > div + div em { color: #ffa061; }`,
    ornament: LEAF,
    scripts: "",
  });
}

/* ───────────── HR Premium: night navy and flat gold ───────────── */

const PREMIUM_SCRIPT = `<script>
(() => {
  const rose = (cx, cy, n, r0, step, lobes, swing) => {
    let out = "";
    for (let i = 0; i < n; i += 1) {
      const base = r0 + i * step, a = swing + i * 0.05, phase = i * 0.19;
      let d = "";
      for (let k = 0; k <= 540; k += 1) {
        const t = (k / 540) * Math.PI * 2, r = base + a * Math.sin(lobes * t + phase);
        d += (k ? "L" : "M") + (cx + r * Math.cos(t)).toFixed(1) + " " + (cy + r * Math.sin(t)).toFixed(1);
      }
      out += '<path d="' + d + 'Z"/>';
    }
    return out;
  };
  document.getElementById("rose").innerHTML = rose(870, 314, 46, 150, 12, 30, 5);
  document.getElementById("rose2").innerHTML = rose(880, 100, 22, 150, 13, 30, 5);
  document.getElementById("sealRose").innerHTML = rose(122, 122, 16, 8, 6.2, 18, 2.6);
  let a = "", b = "";
  for (let x = 0; x <= 896; x += 2) { const y = 3 * Math.sin((x / 896) * Math.PI * 60); a += (x ? "L" : "M") + x + " " + (4 + y).toFixed(2); b += (x ? "L" : "M") + x + " " + (4 - y).toFixed(2); }
  document.getElementById("bandA").setAttribute("d", a);
  document.getElementById("bandB").setAttribute("d", b);
})();
/* The frame changes colour where the paper begins, so its two halves are cut at the measured seams. */
window.__jobPostDraw = () => {
  const paper = document.querySelector(".paper");
  if (!paper) return;
  const top = paper.offsetTop, bottom = top + paper.offsetHeight;
  document.getElementById("cutTop").setAttribute("height", String(top));
  document.getElementById("cutBottom").setAttribute("y", String(bottom));
  document.getElementById("cutPaper").setAttribute("y", String(top));
  document.getElementById("cutPaper").setAttribute("height", String(bottom - top));
};
</script>`;

export function hrPremium(p: HandMadeParts): string {
  const dept = p.esc(p.c.department);
  const words = ["Sato Pharma", dept, p.t.join(" "), "Careers", "Cairo"];
  // About 4.9px a character at this size, then spread to the exact side by textLength.
  const side = (id: string, length: number, ink: string) => `<text font-size="5.4" font-weight="600" letter-spacing="1.15" fill="${ink}" dominant-baseline="central"><textPath href="#${id}" textLength="${length}" lengthAdjust="spacing">${wholePhrases(words, Math.floor(length / 4.75))}</textPath></text>`;
  const frame = (outer: string, inner: string, ink: string) =>
    `<rect x="22" y="22" width="1036" height="1306" fill="none" stroke="${outer}" stroke-width="1.2"/><rect x="34" y="34" width="1012" height="1282" fill="none" stroke="${inner}" stroke-width=".6"/>${side("mpT", 992, ink)}${side("mpR", 1262, ink)}${side("mpB", 992, ink)}${side("mpL", 1262, ink)}`;
  const tiles = [[28, 28], [1052, 28], [28, 1322], [1052, 1322]]
    .map(([x, y]) => `<rect x="${x! - 11}" y="${y! - 11}" width="22" height="22" fill="#0A1B2E" stroke="#C9A45C" stroke-width="1.2"/><rect x="${x! - 7}" y="${y! - 7}" width="14" height="14" fill="none" stroke="#A8843F" stroke-width=".7"/><path d="M${x} ${y! - 4}l4 4l-4 4l-4 -4Z" fill="#C9A45C"/>`)
    .join("");
  const isHr = /^human resources$/i.test(p.c.department.trim());
  const sealWord = isHr ? "HR" : dept;
  const sealSize = isHr ? 25 : Math.max(9, Math.min(22, Math.floor(118 / Math.max(1, p.c.department.length))));
  const title = p.t.length > 1 ? `<span class="l">${p.t[0]}</span><span class="b">${p.t[1]}</span>` : `<span class="b">${p.t[0] ?? ""}</span>`;
  return p.doc(`${p.c.title} - HR Premium`, p.a, `
  :root { --navy: #0A1B2E; --gold: #C9A45C; --gold-dp: #A8843F; --gold-ink: #8C6B2F; --text: #F1F4F8; --muted: #93A2B4; --ghair: #4F4B3C; --hair: #D6DCE3; }
  body { font-family: "Inter", Arial, sans-serif; font-feature-settings: normal; color: #2A3645; }
  .page { background: #fff; }
  .hero, .closing { position: relative; flex-shrink: 0; background: var(--navy); overflow: hidden; }
  .hero { flex: 1 0 auto; padding: 58px 92px calc(var(--k) * 26px); display: flex; flex-direction: column; }
  .hero > *, .closing > * { position: relative; z-index: 1; }
  .hero > .engrave, .closing > .engrave { position: absolute; z-index: 0; inset: 0; width: 100%; height: 100%; }
  .seam { flex-shrink: 0; height: 4px; background: var(--gold); }
  .mast { display: grid; grid-template-columns: 190px 1fr 190px; align-items: center; }
  .mast img { height: 58px; margin-left: -3px; display: block; }
  .mast .mid { text-align: center; }
  .mast .t { color: var(--gold); font-size: 12px; font-weight: 700; letter-spacing: .42em; text-indent: .42em; text-transform: uppercase; }
  .orn { display: flex; align-items: center; justify-content: center; gap: 9px; margin: 9px 0 8px; }
  .orn s { display: block; width: 34px; height: 1px; background: var(--gold-dp); }
  .orn i { display: block; width: 6px; height: 6px; background: var(--gold); transform: rotate(45deg); }
  .mast .st { color: var(--muted); font-size: 12.5px; letter-spacing: .12em; }
  .band { flex-shrink: 0; display: block; width: 896px; height: 8px; margin-top: 18px; }
  .top { flex: 1; display: grid; grid-template-columns: minmax(0, 1fr) 244px; column-gap: 30px; align-items: center; margin-top: calc(var(--k) * 26px); }
  .kick { display: flex; align-items: center; gap: 14px; font-weight: 700; text-transform: uppercase; white-space: nowrap; }
  .kick i { display: block; width: 9px; height: 9px; background: var(--gold); transform: rotate(45deg); flex: none; }
  .kick span { color: var(--gold); font-size: 13px; letter-spacing: .34em; }
  .kick s { display: block; height: 1px; flex: 1; background: var(--ghair); }
  .kick em { font-style: normal; color: var(--muted); font-size: 12px; letter-spacing: .24em; }
  h1 { margin: calc(var(--k) * 18px) 0 0 -5px; font-size: calc((.35 + .65 * var(--k)) * 126px); line-height: 1; }
  h1 span { display: block; white-space: nowrap; }
  h1 .l { font-weight: 250; font-size: .81em; letter-spacing: -.03em; color: var(--text); }
  h1 .b { font-weight: 700; letter-spacing: -.045em; color: var(--gold); padding-bottom: .1em; }
  .bar { margin-top: calc(var(--k) * 12px); display: flex; gap: 6px; }
  .bar s { display: block; height: 3px; width: 58px; background: var(--gold); }
  .bar s + s { width: 14px; background: var(--gold-dp); } .bar s + s + s { width: 6px; background: var(--ghair); }
  .lead { margin-top: 14px; font-size: 22px; line-height: 1.35; color: #C5CFDA; }
  .lead b { color: var(--text); font-weight: 600; }
  .seal { width: 244px; height: 244px; display: block; font-family: "Inter", Arial, sans-serif; }
  .facts { flex-shrink: 0; margin-top: calc(var(--k) * 24px); display: grid; grid-template-columns: repeat(${p.f.length}, auto); border-top: 1px solid var(--gold); }
  .facts > div { padding: 16px 14px 0 20px; border-left: 1px solid var(--ghair); }
  .facts > div:first-child { padding-left: 0; border-left: 0; }
  .facts .fk { color: var(--gold); font-size: 10.5px; font-weight: 700; letter-spacing: .24em; text-transform: uppercase; }
  .facts .fv { margin-top: 9px; color: var(--text); font-size: ${p.f.length > 4 ? 17 : 19.5}px; font-weight: 600; line-height: 1.25; }
  .hero .areas.gold.gold { flex-shrink: 0; margin-top: calc(var(--k) * 24px); border: 1px solid var(--gold-dp); background: rgba(201,164,92,.07); }
  .hero .areas.gold.gold .ak { color: var(--gold); }
  .hero .areas.gold.gold .ak s, .hero .areas.gold.gold .al span i { background: var(--gold); }
  .hero .areas.gold.gold .ak s, .hero .areas.gold.gold .al span i { transform: rotate(45deg); }
  .hero .areas.gold.gold .al span { background: var(--navy); color: var(--text); font-weight: 600; box-shadow: inset 0 0 0 1px var(--gold); }
  .paper { position: relative; flex: 0 1 auto; overflow: hidden; padding: calc(var(--k) * 36px) 92px calc(var(--k) * 26px); }
  .paper > .wm { position: absolute; z-index: 0; }
  .cols { position: relative; z-index: 1; display: grid; grid-template-columns: 1fr 1fr; column-gap: 56px; }
  .cols::before { content: ""; position: absolute; left: 50%; top: 6px; bottom: 4px; width: 1px; background: var(--hair); }
  .shead { display: flex; align-items: center; gap: 14px; margin-bottom: 6px; }
  .shead span { color: var(--gold-ink); font-size: 11.5px; font-weight: 700; letter-spacing: .28em; text-transform: uppercase; white-space: nowrap; }
  .shead s { display: block; height: 1px; flex: 1; background: var(--hair); }
  .shead b { font-weight: 300; font-size: 25px; line-height: 1; color: var(--gold-dp); }
  .cols li { position: relative; padding: calc(var(--k) * 9px) 0 calc(var(--k) * 9px) 42px; font-size: calc(var(--k) * 16.5px); line-height: 1.4; border-bottom: 1px solid #EEF1F4; }
  .cols li:last-child { border-bottom: 0; }
  .cols li b { color: var(--navy); }
  .cols li .n { position: absolute; left: 0; font-weight: 300; font-size: calc(var(--k) * 21px); line-height: 1.1; color: var(--gold-dp); }
  .need li s { position: absolute; left: 5px; top: calc(var(--k) * 9px + var(--k) * 16.5px * .7 - 5px); width: 10px; height: 10px; border: 1.5px solid var(--gold-dp); transform: rotate(45deg); }
  .need li s::after { content: ""; position: absolute; inset: 2px; background: var(--gold-dp); }
  .closing { height: 232px; padding: 32px 92px 0; }
  .apply { display: flex; align-items: center; justify-content: space-between; }
  .apply .k { display: flex; align-items: center; gap: 12px; color: var(--gold); font-size: 11px; font-weight: 700; letter-spacing: .34em; text-transform: uppercase; }
  .apply .k i { display: block; width: 7px; height: 7px; background: var(--gold); transform: rotate(45deg); }
  .apply .q { margin-top: 10px; font-weight: 250; font-size: 46px; letter-spacing: -.02em; color: var(--text); line-height: 1; }
  .num { position: relative; padding: 13px 26px 15px 30px; border: 1px solid var(--gold); outline: 1px solid var(--ghair); outline-offset: 6px; }
  .num::before, .num::after { content: ""; position: absolute; width: 20px; height: 20px; border: 0 solid var(--gold); }
  .num::before { left: -12px; top: -12px; border-left-width: 3px; border-top-width: 3px; }
  .num::after { right: -12px; bottom: -12px; border-right-width: 3px; border-bottom-width: 3px; }
  .num .k { justify-content: flex-end; }
  .num b { display: block; margin-top: 8px; font-weight: 700; font-size: 46px; line-height: 1; color: var(--text); white-space: nowrap; font-variant-numeric: tabular-nums lining-nums; }
  .how { margin-top: 20px; padding-top: 13px; border-top: 1px solid #22344A; font-size: 15.5px; line-height: 1.35; color: #C5CFDA; }
  .how b { color: var(--text); font-weight: 600; }
  ${p.qr ? `.closing { padding-right: 284px; }
  .closing > .qr { position: absolute; right: 92px; top: 30px; }
  .apply .q { font-size: 36px; } .num { padding: 11px 20px 13px 22px; } .num b { font-size: 36px; } .how { margin-top: 17px; padding-top: 11px; font-size: 15px; }` : ""}
  .frame { position: absolute; z-index: 5; inset: 0; width: 1080px; height: 1350px; pointer-events: none; font-family: "Inter", Arial, sans-serif; }`, `
<div class="page">
  <section class="hero">
    <svg class="engrave" viewBox="0 0 1080 640" preserveAspectRatio="xMidYMin slice" aria-hidden="true"><g id="rose" fill="none" stroke="#C9A45C" stroke-opacity=".075" stroke-width=".6"></g></svg>
    <header class="mast"><img src="${p.a.logoOnDark}" alt="Sato Pharma"><div class="mid"><div class="t">Careers</div><div class="orn"><s></s><i></i><s></s></div><div class="st">${dept} &middot; Cairo, Egypt</div></div></header>
    <svg class="band" viewBox="0 0 896 8" preserveAspectRatio="none" aria-hidden="true"><path id="bandA" fill="none" stroke="#C9A45C" stroke-width="1.1"/><path id="bandB" fill="none" stroke="#A8843F" stroke-width=".8"/></svg>
    <div class="top">
      <div>
        <div class="kick"><i></i><span>We are hiring</span><s></s><em>${dept}</em></div>
        <h1>${title}</h1>
        <div class="bar"><s></s><s></s><s></s></div>
        ${p.h.length ? `<div class="lead"><b>${p.h[0]}</b>${p.h[1] ? ` <span>${p.h[1]}</span>` : ""}</div>` : ""}
      </div>
      <svg class="seal" viewBox="0 0 244 244" aria-hidden="true">
        <defs><clipPath id="sealIn"><path d="M122 30L214 122L122 214L30 122Z"/></clipPath><path id="sealPath" d="M122 9L235 122L122 235L9 122Z"/></defs>
        <path d="M122 2L242 122L122 242L2 122Z" fill="#0A1B2E" stroke="#C9A45C" stroke-width="1.6"/><path d="M122 16L228 122L122 228L16 122Z" fill="none" stroke="#A8843F" stroke-width=".8"/>
        <text font-size="6.2" font-weight="600" letter-spacing="1.25" fill="#E4CC8E" dominant-baseline="central"><textPath href="#sealPath" textLength="636" lengthAdjust="spacing">${wholePhrases(["Sato Pharma", dept], 116)}</textPath></text>
        <path d="M122 24L220 122L122 220L24 122Z" fill="none" stroke="#C9A45C"/>
        <g clip-path="url(#sealIn)"><g id="sealRose" fill="none" stroke="#C9A45C" stroke-opacity=".30" stroke-width=".45"></g></g>
        <rect x="80" y="92" width="84" height="60" fill="#0A1B2E" stroke="#C9A45C" stroke-width=".9"/><rect x="84" y="96" width="76" height="52" fill="none" stroke="#4F4B3C" stroke-width=".7"/>
        <text x="122" y="108" text-anchor="middle" font-size="6.6" font-weight="700" letter-spacing="1.6" fill="#C9A45C">SATO PHARMA</text>
        <text x="122" y="${isHr ? 133 : 124 + sealSize * 0.32}" text-anchor="middle" font-size="${sealSize}" font-weight="300" fill="#F1F4F8">${sealWord}</text>
        <text x="122" y="143.5" text-anchor="middle" font-size="5.6" font-weight="700" letter-spacing="1.5" fill="#93A2B4">CAIRO · EGYPT</text>
      </svg>
    </div>
    <div class="facts">${p.f.map(([k, v]) => `<div><div class="fk">${k}</div><div class="fv">${v}</div></div>`).join("")}</div>
    ${p.areas("dark gold")}
  </section>
  <div class="seam"></div>
  <section class="paper fit">
    ${p.watermark("right: 46px; bottom: 18px; width: 400px; --wm: rgba(10,27,46,.05)")}
    <div class="cols">
      <div><div class="shead"><span>What you will do</span><s></s><b>${two(p.c.duties.length)}</b></div><ul>${numbered(p)}</ul></div>
      <div class="need"><div class="shead"><span>What you need</span><s></s><b>${two(p.c.needs.length)}</b></div><ul>${p.needs}</ul></div>
    </div>
  </section>
  <div class="seam"></div>
  <section class="closing">
    <svg class="engrave" viewBox="0 0 1080 228" aria-hidden="true"><g id="rose2" fill="none" stroke="#C9A45C" stroke-opacity=".06" stroke-width=".6"></g></svg>
    <div class="apply"><div><div class="k"><i></i>Join Sato Pharma</div><div class="q">Ready to apply?</div></div><div class="num"><div class="k">WhatsApp</div><b>${p.num}</b></div></div>
    <div class="how">${p.applySub}</div>${p.qr}
  </section>
  <svg class="frame" viewBox="0 0 1080 1350" aria-hidden="true">
    <defs><clipPath id="onNavy"><rect id="cutTop" width="1080" height="642"/><rect id="cutBottom" y="1120" width="1080" height="1350"/></clipPath><clipPath id="onPaper"><rect id="cutPaper" y="642" width="1080" height="478"/></clipPath>
      <path id="mpT" d="M44 28H1036"/><path id="mpR" d="M1052 44V1306"/><path id="mpB" d="M44 1322H1036"/><path id="mpL" d="M28 1306V44"/></defs>
    <g clip-path="url(#onNavy)">${frame("#C9A45C", "#A8843F", "#C9A45C")}</g><g clip-path="url(#onPaper)">${frame("#A8843F", "#C9A45C", "#A8843F")}</g>${tiles}
  </svg>
</div>${PREMIUM_SCRIPT}`, INTER(p.a));
}

/** As many whole phrases as fit in `characters`, so a side of the frame never ends mid-word. */
function wholePhrases(words: string[], characters: number): string {
  const list = words.map((word) => word.toUpperCase());
  let out = "";
  for (let i = 0; i < 400; i += 1) {
    const next = `${out}${list[i % list.length]} · `;
    if (out && next.length > characters) break;
    out = next;
  }
  return out.trim();
}

/* ───────────── Calligraphy: the Arabic mark on the navy hero ───────────── */

export function calligraphy(p: HandMadeParts): string {
  const initials = p.t.join(" ").split(/\s+/).map((word) => word.charAt(0)).filter((letter) => /[A-Za-z]/.test(letter)).slice(0, 2).join("").toUpperCase();
  const title = p.t.length > 1 ? `${p.t[0]}<span>${p.t[1]}</span>` : `<span>${p.t[0] ?? ""}</span>`;
  return p.doc(`${p.c.title} - Calligraphy`, p.a, `
  .page { background: #fff; }
  .page::after { content: ""; position: absolute; inset: 11px; border: 1px solid rgba(17,24,32,.08); pointer-events: none; z-index: 6; }
  .tick { width: 26px; height: 26px; }
  .tick.tl { top: 18px; left: 18px; border-width: 2px 0 0 2px; } .tick.tr { top: 18px; right: 18px; border-width: 2px 2px 0 0; }
  .tick.bl { bottom: 18px; left: 18px; border-width: 0 0 2px 2px; } .tick.br { bottom: 18px; right: 18px; border-width: 0 2px 2px 0; }
  .rail { position: absolute; top: 0; bottom: 0; left: 44px; width: 1px; background: #dde4e8; z-index: 1; }
  .rail.right { left: auto; right: 44px; }
  .hero .rail, .apply .rail { background: rgba(255,255,255,.16); }
  .spine { position: absolute; top: 50%; font-size: 10.5px; font-weight: 700; letter-spacing: .34em; text-transform: uppercase; color: #7f8a92; white-space: nowrap; z-index: 2; }
  .spine.l { left: 22px; transform: translate(-50%, -50%) rotate(-90deg); }
  .spine.r { right: 22px; transform: translate(50%, -50%) rotate(90deg); }
  .mast { position: relative; height: 92px; flex-shrink: 0; padding: 0 116px; display: flex; justify-content: space-between; align-items: center; }
  .mast img { display: block; height: 46px; }
  .mast .micro { text-align: right; font-size: 14px; font-weight: 700; letter-spacing: .2em; text-transform: uppercase; color: var(--soft); }
  .mast .city { text-align: right; font-size: 21px; font-weight: 700; color: var(--ink); margin-top: 5px; }
  .seam { height: 3px; flex-shrink: 0; background: var(--blue); }
  .hero { position: relative; flex: 1 0 auto; min-height: calc(var(--k) * 400px); overflow: hidden; border-bottom: 3px solid var(--blue); display: flex; flex-direction: column; justify-content: center;
          background: radial-gradient(ellipse 620px 360px at 22% 38%, rgba(8,121,184,.22), rgba(8,121,184,0) 70%), linear-gradient(180deg, #1a3656 0%, #132338 42%, var(--ink) 100%); }
  .hero .grid { position: absolute; inset: 0; background-image: linear-gradient(to right, rgba(255,255,255,.035) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,.035) 1px, transparent 1px); background-size: 56px 56px; }
  .hero .monogram { position: absolute; top: -60px; right: 30px; font-size: 460px; font-weight: 700; letter-spacing: -.03em; color: transparent; -webkit-text-stroke: 1.5px rgba(93,183,232,.10); line-height: 1; pointer-events: none; }
  .hero .copy { position: relative; z-index: 2; padding: calc(var(--k) * 44px) 116px; }
  .eyebrow { display: flex; align-items: center; gap: 16px; font-size: 18px; font-weight: 700; letter-spacing: .32em; text-transform: uppercase; color: var(--blue-light); }
  .eyebrow i { display: block; width: 40px; border-top: 2px solid var(--blue-light); }
  .eyebrow i:last-child { flex: 0 1 200px; border-top: 1px solid rgba(93,183,232,.35); }
  h1 { margin-top: calc(var(--k) * 28px); font-size: calc((.35 + .65 * var(--k)) * 76px); line-height: 1; font-weight: 700; letter-spacing: -.025em; color: #fff; white-space: nowrap; }
  h1 span { display: block; margin-top: 4px; font-size: 1.21em; letter-spacing: -.03em; color: var(--blue-light); }
  .tag { margin-top: calc(var(--k) * 28px); font-size: 25px; line-height: 1.4; color: rgba(255,255,255,.82); max-width: 760px; padding-left: 20px; border-left: 2px solid var(--blue); }
  .hero .areas { margin-top: calc(var(--k) * 28px); background: rgba(17,24,32,.62); }
  .specs { position: relative; flex-shrink: 0; padding: calc(var(--k) * 24px) 72px calc(var(--k) * 22px); border-bottom: 1px solid #dde4e8; display: grid; grid-template-columns: repeat(${p.f.length}, 1fr); text-align: center; }
  .spec { position: relative; display: flex; flex-direction: column; align-items: center; padding: 0 10px; }
  .spec + .spec::before { content: ""; position: absolute; left: 0; top: 4px; bottom: 4px; width: 1px; background: #dde4e8; }
  .spec s { display: block; width: 20px; height: 2px; background: var(--blue); margin-bottom: 13px; }
  .spec .k { font-size: 10px; font-weight: 700; letter-spacing: .24em; text-transform: uppercase; color: #7f8a92; margin-bottom: 8px; padding-left: .24em; }
  .spec .v { font-size: ${p.f.length > 4 ? 16 : 18}px; font-weight: 700; color: var(--ink); letter-spacing: -.01em; line-height: 1.25; }
  .body { position: relative; flex: 0 1 auto; padding: calc(var(--k) * 28px) 116px calc(var(--k) * 16px); display: grid; grid-template-columns: 1fr 1fr; column-gap: 64px; }
  .body::after { content: ""; position: absolute; top: 30px; bottom: 28px; left: 50%; width: 1px; background: linear-gradient(180deg, #dde4e8, rgba(221,228,232,0)); }
  .hd { position: relative; display: flex; align-items: baseline; justify-content: space-between; padding-bottom: 13px; border-bottom: 1px solid var(--ink); font-size: 13px; font-weight: 700; letter-spacing: .22em; text-transform: uppercase; color: var(--ink); white-space: nowrap; }
  .hd::after { content: ""; position: absolute; left: 0; bottom: -2px; width: 44px; height: 3px; background: var(--blue); }
  .hd em { font-style: normal; font-size: 12px; letter-spacing: .08em; color: var(--blue); }
  .body ul { margin-top: 4px; }
  .body li { display: grid; grid-template-columns: 40px 1fr; align-items: baseline; padding: calc(var(--k) * 15px) 0; border-bottom: 1px solid #e8edf0; font-size: calc(var(--k) * 17px); line-height: 1.38; }
  .body li:last-child { border-bottom: 0; }
  .body li b { color: var(--ink); }
  .body .n { font-weight: 700; letter-spacing: .06em; color: var(--blue); }
  .body li s { display: block; width: 8px; height: 8px; background: var(--blue); transform: translateY(-2px); }
  .apply { position: relative; height: 158px; flex-shrink: 0; background: linear-gradient(180deg, #0a84c6 0%, var(--blue) 55%, #0770a9 100%); color: #fff; overflow: hidden; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; }
  .apply .eb { display: flex; align-items: center; gap: 18px; font-size: 12.5px; font-weight: 700; letter-spacing: .42em; text-transform: uppercase; color: rgba(255,255,255,.85); }
  .apply .eb i { display: block; width: 40px; border-top: 1px solid rgba(255,255,255,.55); }
  .apply .row { margin-top: 12px; display: flex; align-items: center; gap: 30px; }
  .apply .big { font-size: 36px; font-weight: 700; letter-spacing: -.015em; }
  .apply .div { width: 1px; height: 46px; background: rgba(255,255,255,.35); }
  .apply .num { font-size: 46px; font-weight: 700; letter-spacing: -.01em; white-space: nowrap; }
  .apply .sub { margin-top: 10px; padding: 0 60px; font-size: 14.5px; color: rgba(255,255,255,.9); }
  .apply .sub b { color: #fff; }
  ${p.qr ? `.apply { height: 186px; padding: 0 236px 0 62px; }
  .apply > .qr { position: absolute; right: 72px; top: 18px; z-index: 2; }
  .apply .sub { padding: 0 20px; line-height: 1.4; }` : ""}
  ${p.footCss}`, `
<div class="page">
  <div class="tick tl"></div><div class="tick tr"></div><div class="tick bl"></div><div class="tick br"></div>
  <header class="mast"><div class="rail"></div><div class="rail right"></div><img src="${p.a.logo}" alt="Sato Pharma"><div><div class="micro">Careers</div><div class="city">Cairo, Egypt</div></div></header>
  <div class="seam"></div>
  <section class="hero">
    <div class="grid"></div><div class="rail"></div><div class="rail right"></div>
    <div class="monogram" aria-hidden="true">${initials}</div>
    <div class="copy">
      <div class="eyebrow"><i></i>Now hiring<i></i></div>
      <h1>${title}</h1>
      ${p.h.length ? `<p class="tag">${p.h.map((part) => `<span>${part}</span>`).join(" ")}</p>` : ""}
      ${p.areas("dark")}
    </div>
    ${p.watermark("right: 40px; bottom: 24px; width: 540px; --wm: rgba(255,255,255,.085)")}
  </section>
  <section class="specs"><div class="rail"></div><div class="rail right"></div>${p.f.map(([k, v]) => `<div class="spec"><s></s><div class="k">${k}</div><div class="v">${v}</div></div>`).join("")}</section>
  <section class="body fit"><div class="rail"></div><div class="rail right"></div>
    <div class="spine l">Sato Pharma Careers</div><div class="spine r">${p.t.join(" ")}</div>
    <div><div class="hd">Key responsibilities<em>${two(p.c.duties.length)}</em></div><ul>${numbered(p)}</ul></div>
    <div><div class="hd">Candidate profile<em>${two(p.c.needs.length)}</em></div><ul>${p.needs}</ul></div>
  </section>
  <section class="apply"><div class="rail"></div><div class="rail right"></div>
    <div class="eb"><i></i>Join Sato Pharma<i></i></div>
    <div class="row"><div class="big">Ready to apply?</div><div class="div"></div><div class="num">${p.num}</div></div>
    <div class="sub">${p.applySub}</div>${p.qr}
  </section>
  ${p.foot}
</div>`);
}
