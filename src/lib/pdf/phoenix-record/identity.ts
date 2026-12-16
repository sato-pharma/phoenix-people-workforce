/**
 * The Phoenix record — the look of a report Phoenix itself issues.
 *
 * The owner asked for it on 16 December 2026: the AEGIS paper ("the controlled record") brought to
 * Phoenix, WITHOUT its dark cover page, in Phoenix's own brand: "premium polish it, make it for
 * Phoenix". The AEGIS paper's working parts are kept and redrawn from Phoenix's own emblem:
 *
 *   the rising scale   the AEGIS ruler across the head, drawn as the emblem's rising bars. The bars
 *                      are lit as far as the reader has come, so it is also the page gauge.
 *   the spine          one hairline down the left that every section is tied to by a WHOLE square
 *                      node. The nodes stand in front of the line, with a white margin round them.
 *   the title block    what the paper is, when its figures were read, who it is from, its page.
 *
 * THERE IS NO COVER. Page 1 opens on the headline and the first figures.
 *
 * IT IS PHOENIX'S LOOK, NOT THE COMPANY'S. A paper the company issues keeps SATO-DIS-2026-01
 * (`hiring-pack/house-identity.ts`, `premium-identity.ts`). No document wears this one until the owner
 * names that document. It carries no seal, no approval stamp and no claim about itself.
 *
 * ONE SIGNAL COLOUR IN TWO STRENGTHS. `flame` is the brand orange, for marks and large numerals; small
 * type uses `ember`, because flame on white is 3.6 to 1 and small type needs 4.5.
 */

export const PHOENIX_RECORD_COLORS = {
  ink: "#0d1015",
  ink2: "#383d45",
  soft: "#5f656d",
  hair: "#c4bfb6",
  unlit: "#d8d4cc",
  flame: "#ea580c",
  ember: "#c2410c",
} as const;

/** The zebra band: a warm grey at 6%, the one fill on the page. */
export const PHOENIX_RECORD_ZEBRA = "rgba(110, 60, 8, .06)";

/** A4 portrait, in millimetres. */
export const PHOENIX_RECORD_PAGE_MM = {
  width: 210,
  height: 297,
  side: 12,
  scaleBase: 28,
  spine: 28,
  column: 34,
  top: 35,
  titleBlockTop: 271,
} as const;

/**
 * The opening feather, as `engrave-feather.py` draws it (22 x 82 mm, its foot 16 mm in), brought to the 83 x 309
 * whole pixels it is laid out at. Chromium moves a picture to the nearest pixel, which would part the quill from
 * the spine, so the feather is laid out whole and then carried into place by a transform.
 */
export const PHOENIX_RECORD_FEATHER_MM = { height: 81.756, quill: 15.971, top: 31, clear: 3.5, smallest: 0.7 } as const;

/** Bars between the side margins, 1 mm apart. */
export const PHOENIX_RECORD_SCALE_BARS = 187;

const C = PHOENIX_RECORD_COLORS;
const P = PHOENIX_RECORD_PAGE_MM;

const VOICE = `"Phoenix Voice", "Noto Serif", Georgia, serif`;
/** Figures engraved like a banknote's denomination. Below about 26pt the lines close up, so smaller numerals use the voice. */
const NUMERAL = `"Phoenix Numeral", ${VOICE}`;
const RECORD = `"Phoenix Record", "Noto Sans", "Segoe UI", sans-serif`;
const READING = `"Phoenix Reading", "Phoenix Arabic", "Noto Sans", "Segoe UI", sans-serif`;

const round = (value: number) => Number(value.toFixed(3));

/** The rising scale: the emblem's bars, low at the left and full height at the right. */
export function phoenixRisingScaleSvg(): string {
  const bars: string[] = [];
  for (let index = 0; index < PHOENIX_RECORD_SCALE_BARS; index += 1) {
    const share = index / (PHOENIX_RECORD_SCALE_BARS - 1);
    const height = round(0.8 + 5.4 * Math.pow(share, 1.7));
    bars.push(
      `<rect data-bar="" x="${round(P.side + share * (P.width - 2 * P.side - 0.3))}" y="${round(P.scaleBase - height)}" width=".3" height="${height}" fill="${C.unlit}"/>`,
    );
  }
  return bars.join("");
}

/** Everything drawn behind the words: corner marks, the scale and its rule, the spine, the security line. */
export function phoenixRecordChromeSvg(microtext: string): string {
  const corner = (x: number, y: number, dx: number, dy: number) => `M${x + 5 * dx} ${y}H${x}V${y + 5 * dy}`;
  const right = P.width - 6;
  const foot = P.height - 6;
  const end = P.titleBlockTop;
  // The security line: whole phrases only, spread to the width of the title block it stands under.
  const length = P.width - 2 * P.side;
  const advance = 0.78;
  const separator = "   ·   ";
  const times = Math.max(1, Math.floor(length / ((microtext.length + separator.length) * advance)));
  const line = Array.from({ length: times }, () => microtext).join(separator);
  return (
    `<svg class="chrome" viewBox="0 0 ${P.width} ${P.height}" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">` +
    `<path d="${corner(6, 6, 1, 1)}${corner(right, 6, -1, 1)}${corner(6, foot, 1, -1)}${corner(right, foot, -1, -1)}" fill="none" stroke="${C.ink2}" stroke-width=".2"/>` +
    phoenixRisingScaleSvg() +
    `<path d="M${P.side} ${P.scaleBase}H${P.width - P.side}" stroke="${C.ink}" stroke-width=".22"/>` +
    `<path data-spine="" d="M${P.spine} ${P.scaleBase}V${end}" stroke="${C.hair}" stroke-width=".22"/>` +
    `<text class="micro" x="${P.side}" y="${end + 18.2}" fill="#8f8b83" font-size="1.15" textLength="${length - 0.6}" lengthAdjust="spacing">${line}</text>` +
    `</svg>`
  );
}

export const PHOENIX_RECORD_CSS = `
@page { size: 210mm 297mm; margin: 0; }
* { box-sizing: border-box; border-radius: 0; }
:root { color-scheme: light; }
html, body { margin: 0; padding: 0; background: #fff; color: ${C.ink}; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { font-family: ${READING}; font-size: 8.8pt; line-height: 1.5; font-kerning: normal; text-wrap: pretty; }
p, h1, h2, dl, dd, ol, ul { margin: 0; padding: 0; }
b { font-weight: 600; color: ${C.ink}; }
.lab { font-family: ${RECORD}; font-weight: 600; font-size: 6.6pt; line-height: 1.25; letter-spacing: .09em; text-transform: uppercase; color: ${C.soft}; }

.page { position: relative; width: 210mm; height: 297mm; overflow: hidden; break-after: page; }
.page:last-child { break-after: auto; }
.chrome { position: absolute; inset: 0; width: 210mm; height: 297mm; }
.micro { font-family: ${RECORD}; font-weight: 500; }
/* The emblem cut as a line engraving, centred on the reading column. */
.wm { position: absolute; left: 47mm; top: 121mm; width: 138mm; height: 138mm; opacity: .1; }

.hd { position: absolute; left: 12mm; right: 12mm; top: 10mm; height: 12mm; display: flex; align-items: center; justify-content: space-between; }
.hd .brand { display: flex; align-items: center; gap: 2.8mm; }
.hd .brand img { display: block; width: 13mm; height: 13mm; }
.hd .brand b { display: block; font-family: ${RECORD}; font-weight: 600; font-size: 15pt; line-height: 1; letter-spacing: .2em; }
.hd .brand span { display: block; margin-top: 1.1mm; font-family: ${RECORD}; font-weight: 500; font-size: 7pt; line-height: 1; letter-spacing: .63em; text-transform: uppercase; color: ${C.soft}; }
.hd .doc { text-align: right; max-width: 96mm; }
.hd .doc b { display: block; font-family: ${RECORD}; font-weight: 600; font-size: 8.4pt; line-height: 1.2; letter-spacing: .04em; }
.hd .doc span { display: block; margin-top: .7mm; font-family: ${RECORD}; font-weight: 500; font-size: 8pt; line-height: 1.2; color: ${C.soft}; }
.hd .doc em { font-style: normal; color: ${C.ember}; }

.col { position: absolute; left: ${P.column}mm; right: 12mm; top: ${P.top}mm; }
.rail { position: absolute; left: 12mm; top: ${P.top}mm; width: 13mm; }
.rail b { display: block; font-family: ${VOICE}; font-weight: 400; font-size: 21pt; line-height: .8; color: ${C.hair}; }
.blk { position: relative; padding-bottom: 5.4mm; }
/* Nodes and bullets are whole pixels wide, because Chromium rounds each side by itself and a square would print oblong. */
.node::before { content: ""; position: absolute; left: -7.06mm; width: 8px; height: 8px; background: ${C.flame}; outline: .75mm solid #fff; }

.open { padding-bottom: 5mm; }
.open.node::before { top: 4.4mm; }
.open h1 { font-family: ${VOICE}; font-weight: 400; font-size: 37.5pt; line-height: 1.01; letter-spacing: -.018em; text-wrap: balance; font-variant-numeric: lining-nums; }
.open h1 em { display: block; font-style: normal; color: ${C.flame}; }
.open p { max-width: 138mm; margin-top: 3.4mm; font-size: 10pt; line-height: 1.55; color: ${C.ink2}; }

.chap { padding: 2.6mm 0 4.2mm; }
/* Set inside the title's own line, so number and title share one baseline. */
.chap .no { position: relative; left: -22mm; display: inline-block; width: 0; white-space: nowrap; font-family: ${NUMERAL}; font-weight: 400; font-size: 30pt; line-height: 0; letter-spacing: -.02em; color: ${C.flame}; }
.chap.node::before { top: 5.6mm; }
.chap h2 { max-width: 150mm; font-family: ${VOICE}; font-weight: 400; font-size: 22.5pt; line-height: 1.1; letter-spacing: -.012em; text-wrap: balance; font-variant-numeric: lining-nums; }
.chap p { max-width: 152mm; margin-top: 1.8mm; color: ${C.ink2}; }
.chap.first { padding-top: 0; }
.chap.first.node::before { top: 3mm; }

.sh { position: relative; display: flex; align-items: center; gap: 3mm; margin-bottom: 1.9mm; }
.sh .lab { color: ${C.ink}; font-size: 7.4pt; }
.sh::after { content: ""; flex: 1; border-top: .3pt solid ${C.hair}; }
/* What follows opens on its own ink rule. Two rules a few millimetres apart would only repeat each other. */
.sh:has(+ .figs, + .facts, + table, + .reg, + .list)::after { display: none; }
.sh::before { content: ""; position: absolute; left: -6.79mm; top: 50%; width: 6px; height: 6px; margin-top: -3px; background: ${C.ink}; outline: .6mm solid #fff; }
.sh i { position: absolute; left: -4.6mm; width: 3.4mm; top: 50%; border-top: .3pt solid ${C.hair}; }
.cap { margin-top: 2mm; font-size: 7.8pt; line-height: 1.5; color: ${C.soft}; }

/* The strip's own size is the size of its figures: 48pt, or less where a long one needs it (figureSize in document.ts). */
.figs { display: grid; border-top: .8pt solid ${C.ink}; border-bottom: .3pt solid ${C.hair}; }
.figs > div { position: relative; padding: 4mm 3.4mm 3.1mm; border-left: .3pt solid ${C.hair}; }
.figs > div:first-child { padding-left: 0; border-left: 0; }
.figs b { display: block; font-family: ${NUMERAL}; font-weight: 400; margin-left: -.02em; font-size: 1em; line-height: .75; letter-spacing: -.025em; white-space: nowrap; }
.figs.fine b { font-family: ${VOICE}; }
.figs b small { margin-left: .6mm; font-family: ${VOICE}; font-size: .44em; line-height: 0; letter-spacing: 0; color: ${C.soft}; }
.figs .key b, .figs .key b small { color: ${C.flame}; }
.figs .key::before { content: ""; position: absolute; left: 0; right: 0; top: -.8pt; border-top: 2pt solid ${C.flame}; }
.figs .lab { display: block; margin-top: 2.6mm; color: ${C.ink}; }
.figs p { margin-top: .6mm; font-size: 7.8pt; line-height: 1.42; color: ${C.soft}; }

.facts { display: grid; border-top: .8pt solid ${C.ink}; border-bottom: .3pt solid ${C.hair}; }
.facts > div { padding: 2mm 3.4mm 2.2mm; border-left: .3pt solid ${C.hair}; }
.facts > div:first-child { padding-left: 0; border-left: 0; }
.facts dd { margin-top: .5mm; font-size: 8.8pt; line-height: 1.4; }

table { width: 100%; table-layout: fixed; border-collapse: collapse; }
/* Zebra: every second row stands on a band, and no row carries a line of its own. The band is see-through,
   so the watermark runs on behind it. It is drawn once across the row, because cell backgrounds print a seam
   at every column edge. It hangs from the first cell and measures itself by the row. Hung from the row itself
   it would count as one more column. */
tr { position: relative; z-index: 0; }
tr > :first-child::after { content: ""; position: absolute; z-index: -1; left: 0; right: 0; top: 0; bottom: 0; }
tbody tr:nth-child(even):not(.total) > :first-child::after { background: ${PHOENIX_RECORD_ZEBRA}; }
thead tr > :first-child::after { border-top: .8pt solid ${C.ink}; border-bottom: .3pt solid ${C.ink}; }
tbody tr:last-child:not(.total) > :first-child::after { border-bottom: .3pt solid ${C.ink}; }
/* A total is closed the accountant's way: one rule above it and two beneath. */
tr.total > :first-child::after { border-top: .5pt solid ${C.ink}; border-bottom: 2.4pt double ${C.ink}; }
th { padding: 1.7mm 3mm 1.5mm; text-align: left; vertical-align: bottom; }
td { padding: 1.45mm 3mm 1.5mm; vertical-align: baseline; color: ${C.ink2}; line-height: 1.42; overflow-wrap: anywhere; }
/* The words stand clear of the band's ends. */
th:first-child, td:first-child { padding-left: 2.4mm; }
th:last-child, td:last-child { padding-right: 2.4mm; }
td.strong { font-weight: 600; color: ${C.ink}; }
td small { display: block; margin-top: .2mm; font-size: 7.6pt; font-weight: 400; color: ${C.soft}; }
.num { text-align: right; }
td.num { font-family: ${RECORD}; font-weight: 500; font-size: 10pt; line-height: 1.28; color: ${C.ink}; font-variant-numeric: lining-nums tabular-nums; }
td.key { color: ${C.ember}; }
tr.total td { font-weight: 600; color: ${C.ink}; }
td:has(> .bar) { vertical-align: top; }
/* A gauge, drawn as the scale at the head of the page is: fine upright lines, inked as far as the value reaches. */
.bar { display: block; height: 3mm; margin-top: .75mm; overflow: hidden; }
.bar svg { display: block; width: 100%; height: 3mm; }

.reg { border-top: .8pt solid ${C.ink}; }
.reg > div { display: grid; grid-template-columns: 12mm 1fr 54mm; column-gap: 4mm; padding: 3.2mm 0 3mm; border-bottom: .3pt solid ${C.hair}; }
.reg .no, .reg .what { align-self: baseline; }
.reg .no { font-family: ${VOICE}; font-weight: 400; font-size: 17pt; line-height: 0; color: ${C.flame}; }
.reg b { display: block; font-size: 9.2pt; line-height: 1.35; }
.reg p { margin-top: .6mm; color: ${C.ink2}; }
.reg p b { display: inline; font-size: inherit; line-height: inherit; }
.reg .act { padding-left: 3.6mm; border-left: 1pt solid ${C.flame}; }
.reg .act p { margin-top: .3mm; color: ${C.ink}; }

.note { padding-left: 4.2mm; border-left: 1.4pt solid ${C.flame}; }
.note .lab { color: ${C.ember}; }
.note p { margin-top: .6mm; color: ${C.ink2}; }
.text p + p { margin-top: 2.2mm; }
.text p { max-width: 146mm; color: ${C.ink2}; }
.list { list-style: none; border-top: .8pt solid ${C.ink}; }
.list li { position: relative; padding: 1.8mm 0 1.9mm 5mm; border-bottom: .3pt solid ${C.hair}; color: ${C.ink2}; }
.list li::before { content: ""; position: absolute; left: 0; top: 3.5mm; width: 6px; height: 6px; background: ${C.flame}; }

/* The feather page 1 opens on. The paginator sets its place, so that its quill runs into the spine. */
.feather { position: absolute; left: 0; top: 0; width: 83px; height: 309px; max-width: none; transform-origin: 0 0; }
/* The closing plate: the phoenix in its fan, in full ink, set in the white the last page leaves. It takes the watermark's place. */
.tail { position: absolute; left: ${P.column}mm; right: 12mm; display: flex; flex-direction: column; align-items: center; justify-content: center; }
.tail img { display: block; width: auto; height: calc(100% - 8mm); max-height: 104mm; }
.end { padding: 2mm 0 0; }
.end .sh { margin: 0; }
.end .sh .lab { color: ${C.soft}; }
.end .sh::before { background: ${C.flame}; }

.chart { display: block; width: 100%; height: auto; }
.chart text { font-family: ${RECORD}; }

.tb { position: absolute; left: 12mm; right: 12mm; top: ${P.titleBlockTop}mm; height: 15.6mm; display: grid; grid-template-columns: 33mm 1fr 40mm 38mm 21mm; border-top: .8pt solid ${C.ink}; border-bottom: .3pt solid ${C.hair}; }
.tb > div { padding: 2mm 3mm 0; border-left: .3pt solid ${C.hair}; min-width: 0; }
.tb > div:first-child { display: flex; align-items: center; padding: 0; border-left: 0; }
.tb > div:last-child { padding-right: 0; }
.tb img { display: block; width: 24mm; height: auto; }
.tb .lab { display: block; font-size: 6.4pt; }
.tb p { margin-top: .5mm; font-family: ${RECORD}; font-weight: 500; font-size: 8pt; line-height: 1.22; color: ${C.ink}; }
.tb p.tight { font-size: 7pt; line-height: 1.16; }
.tb .pg { margin-top: 1.1mm; font-family: ${VOICE}; font-weight: 400; font-size: 18pt; line-height: .85; color: ${C.ink}; white-space: nowrap; }
.tb .pg span { margin-left: .9mm; font-family: ${RECORD}; font-weight: 500; font-size: 8.4pt; color: ${C.soft}; }
`;
