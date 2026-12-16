import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { buildPhoenixRecordDocument, type PhoenixRecord } from "../src/lib/pdf/phoenix-record/document.ts";
import {
  PHOENIX_RECORD_COLORS,
  PHOENIX_RECORD_CSS,
  PHOENIX_RECORD_FEATHER_MM,
  PHOENIX_RECORD_PAGE_MM,
  PHOENIX_RECORD_SCALE_BARS,
  PHOENIX_RECORD_ZEBRA,
  phoenixRisingScaleSvg,
} from "../src/lib/pdf/phoenix-record/identity.ts";
import { loadPhoenixRecordAssets } from "../src/lib/pdf/phoenix-record/pdf.ts";
import { stripComments } from "./support/comment-strip.ts";

const NO_ASSETS = { fontCss: "", emblemSrc: "emblem", watermarkSrc: "watermark", featherSrc: "feather", plateSrc: "plate", companyMarkSrc: "company" };

const SAMPLE: PhoenixRecord = {
  title: "A sample report",
  date: "16 December 2026",
  readAt: "16 Dec 2026, 01:51 Cairo",
  preparedBy: "Human Resources",
  headline: { plain: "Ten people at work,", accent: "four of them new." },
  lead: "Counted on 16 December 2026 from O'Neil's list.",
  opening: [{ kind: "figures", items: [{ value: "10", label: "People" }] }],
  chapters: [
    {
      title: "Joiners & <leavers>",
      blocks: [
        {
          kind: "columns",
          series: ["Joined", "Left"],
          points: [
            { label: "Jan", values: [4, null] },
            { label: "Feb", values: [0, 2] },
          ],
        },
        {
          kind: "table",
          columns: [{ head: "Name", kind: "strong" }, { head: "People", width: 20, kind: "number" }],
          rows: [[{ text: "<script>alert(1)</script>", detail: "**not bold**" }, "**7**"]],
          total: ["All", "7"],
        },
      ],
    },
  ],
};

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((at) => {
    const share = parseInt(hex.slice(at, at + 2), 16) / 255;
    return share <= 0.03928 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const onWhite = (hex: string) => 1.05 / (luminance(hex) + 0.05);

export function runPhoenixRecordTests() {
  const css = stripComments(PHOENIX_RECORD_CSS);
  const html = buildPhoenixRecordDocument(SAMPLE, NO_ASSETS);
  const source = html.slice(html.indexOf('<template id="record-source">'), html.indexOf('<div id="record-sheets">'));

  // The look the owner asked for.
  assert.match(source, /^<template id="record-source"><header class="blk open node"/, "no cover: the headline is the first thing on page 1");
  assert.equal((html.match(/<template /g) ?? []).length, 2, "one sheet and one source, so no page is built any other way and a cover cannot return");
  assert.match(css, /html, body \{[^}]*background: #fff/, "the paper is white on every page");
  assert.doesNotMatch(css, /border-radius:(?!\s*0\b)/, "square edges everywhere");
  assert.doesNotMatch(css, /gradient|box-shadow|text-shadow|filter:|blur/, "flat ink only: no gradient, shadow or glow");
  assert.doesNotMatch(css, /tr(?:\.total)?::(?:after|before)/, "a rule hung from the row itself counts as one more column and squeezes every real one");

  assert.match(css, /\.sh:has\(\+ \.figs, \+ \.facts, \+ table, \+ \.reg, \+ \.list\)::after \{ display: none/, "a heading adds no second rule above a block that opens on its own");
  assert.match(source, /<h2><span class="no">01<\/span>/, "the chapter number sits in the title's own line, so they share a baseline");

  // Phoenix's own, and no claim it has not earned.
  assert.match(html, /<b>PHOENIX<\/b><span>Workforce<\/span>/);
  assert.doesNotMatch(html, /AEGIS|SATO-DIS|inspection|certified|approved/i, "it borrows AEGIS's anatomy, never its name, the company paper's reference, or a claim about itself");

  // Zebra tables (the owner, 16 December 2026): the band lets the watermark through and replaces the row lines.
  const [red, green, blue, strength] = (/^rgba\((\d+), (\d+), (\d+), ([\d.]+)\)$/.exec(PHOENIX_RECORD_ZEBRA) ?? []).slice(1).map(Number);
  assert.ok(strength > 0.03 && strength <= 0.06, "the band is seen, see-through, and no stronger than the house's 6%");
  assert.match(css, /tbody tr:nth-child\(even\):not\(\.total\) > :first-child::after \{ background: rgba/, "every second row stands on a band, and a total never does");
  assert.match(css, /tr > :first-child::after \{[^}]*z-index: -1;[^}]*bottom: 0; \}/, "the band lies behind the words, and an ordinary row carries no line as well");
  const band = `#${[red, green, blue].map((part) => Math.round(255 + (part - 255) * strength).toString(16).padStart(2, "0")).join("")}`;

  // Small type stays readable. Flame is for marks and large numerals only.
  for (const name of ["ink", "ink2", "soft", "ember"] as const) {
    assert.ok(onWhite(PHOENIX_RECORD_COLORS[name]) >= 4.5, `${name} is set in small type and must reach 4.5 to 1 on white`);
    assert.ok(onWhite(PHOENIX_RECORD_COLORS[name]) / onWhite(band) >= 4.5, `${name} must reach 4.5 to 1 on a zebra band too`);
  }
  for (const rule of css.matchAll(/([^{}]+)\{([^}]*)\}/g)) {
    const size = /font-size: ([\d.]+)pt/.exec(rule[2])?.[1];
    if (!size || !new RegExp(`(?:^|[^-])color: ${PHOENIX_RECORD_COLORS.flame}`).test(rule[2])) continue;
    assert.ok(Number(size) >= 17, `${rule[1].trim()} sets ${size}pt type in flame, which is 3.6 to 1: use ember`);
  }

  // The scale rises like the emblem's bars, and the page gauge lights it.
  const heights = [...phoenixRisingScaleSvg().matchAll(/ height="([\d.]+)"/g)].map((match) => Number(match[1]));
  assert.equal(heights.length, PHOENIX_RECORD_SCALE_BARS);
  assert.ok(heights.every((height, index) => index === 0 || height >= heights[index - 1]), "the scale only ever rises");

  // Figures and words.
  assert.match(source, /Jan: Joined 4, Left no record; Feb: Joined 0, Left 2/, "a month nothing was recorded for is never read out as a zero");
  const printed = [...source.matchAll(/<text [^>]*font-size="2\.9" font-weight="\d+" fill="[^"]+">([^<]*)<\/text>/g)].map((match) => match[1]);
  assert.deepEqual(printed, ["Joined", "Left", "4", "–", "0", "2"], "a missing month prints a dash, a real zero prints 0");
  assert.doesNotMatch(source, /<script>alert/, "a name is escaped");
  assert.match(source, /&lt;script&gt;alert\(1\)&lt;\/script&gt;<small>\*\*not bold\*\*<\/small>/);
  assert.match(source, /<td class="num"><b>7<\/b><\/td>/);
  assert.match(source, /Joiners &amp; &lt;leavers&gt;/);
  assert.match(source, /Counted on 16 December 2026 from O’Neil/, "a day is never parted from its month, and an apostrophe is a real one");

  // Bars and columns are engraved: upright lines in a gauge, one mark for each thing counted in a column.
  const drawn = (block: PhoenixRecord["opening"][number]) => buildPhoenixRecordDocument({ ...SAMPLE, opening: [block], chapters: [] }, NO_ASSETS);
  const gauges = drawn({ kind: "table", columns: [{ head: "Size", width: 60 }], rows: [[{ bar: 0 }], [{ bar: 0.001 }], [{ bar: 0.5 }], [{ bar: 1 }]] });
  assert.deepEqual([...gauges.matchAll(/data-inked="(\d+)" data-of="(\d+)"/g)].map((match) => [Number(match[1]), Number(match[2])]), [[0, 60], [1, 60], [30, 60], [60, 60]], "a gauge is empty only for a true zero, and full only for the whole");
  const counted = [...source.matchAll(/<path data-column="(\d+)" d="([^"]+)"/g)].map((match) => [Number(match[1]), match[2].split("M").length - 1]);
  assert.deepEqual(counted, [[4, 4], [2, 2]], "a column holds exactly one mark for each thing counted");
  const large = drawn({ kind: "columns", series: ["In", "Out"], points: [{ label: "Jan", values: [61, 5] }] });
  assert.ok(!large.includes("data-column") && /<rect x="[\d.]+" y="12" /.test(large), "past 60 there is no room for a mark each, so every column of the chart is solid");
  assert.match(html, /if \(to - from >= 84\)/, "the closing engraving is drawn only where the last page has the white to hold it");

  // Everything the page needs travels inside it: setContent gives the page no origin to fetch from.
  const assets = loadPhoenixRecordAssets();
  assert.equal((assets.fontCss.match(/@font-face/g) ?? []).length, 8);
  // The engraved numerals are fine lines: below 26pt they close up into grey, so only large type may ask for them.
  assert.match(assets.fontCss, /font-family:"Phoenix Numeral"/);
  const engraved = [...css.matchAll(/([^{}]+)\{[^{}]*font-family: "Phoenix Numeral"[^{}]*?font-size: ([\d.]+(?:pt|em))/g)].map((match) => [match[1].trim().split("\n").pop(), match[2]]);
  assert.deepEqual(engraved, [[".figs b", "1em"], [".chap .no", "30pt"]].reverse(), "the chapter numbers and the key figures are the engraved ones");
  const strip = (...values: string[]) => Number(/class="figs(?: fine)?" style="[^"]*font-size:(\d+)pt"/.exec(drawn({ kind: "figures", items: values.map((value) => ({ value, label: "x" })) }))?.[1]);
  assert.equal(strip("83", "109", "167", "28"), 48);
  assert.ok(strip("1,240,000", "109", "167", "28") <= 29, "a long figure brings the whole strip down until it fits its column");
  assert.ok(strip("EGP 1,240,000,000", "1", "2", "3") < 26);
  assert.match(drawn({ kind: "figures", items: ["EGP 1,240,000,000", "1", "2", "3"].map((value) => ({ value, label: "x" })) }), /class="figs fine"/, "too small for the engraving, so it is set in the plain serif");
  assert.match(css, /tr\.total > :first-child::after \{ border-top: \.5pt solid [^;]+; border-bottom: 2\.4pt double /, "a total has one rule above it and two beneath");
  assert.equal((assets.fontCss.match(/url\("data:font\/woff2;base64,d09GMg/g) ?? []).length, 8, "every face is inlined and is really a woff2");
  for (const src of [assets.emblemSrc, assets.watermarkSrc, assets.companyMarkSrc]) assert.match(src, /^data:image\/(?:png|svg\+xml);base64,.{400}/);

  // The watermark is the official emblem cut as a line engraving: vector, one ink, no shading.
  const watermark = Buffer.from(assets.watermarkSrc.split(",")[1], "base64").toString("utf8");
  assert.match(watermark, /^<svg [^>]+><path fill="#[0-9a-f]{6}" d="M[^"]+"\/><\/svg>$/, "one path in one ink");
  assert.ok((watermark.match(/z/g) ?? []).length > 400, "hundreds of separate engraved lines, not a filled silhouette");
  assert.ok(watermark.length < 220_000, "it is drawn on every page, so it stays light");
  const faint = /\.wm \{[^}]*opacity: ([\d.]+)/.exec(css)?.[1];
  assert.ok(faint && Number(faint) <= 0.12, "the watermark stays faint enough to read a table over it");

  // The feather and the closing plate (the owner, 16 December 2026): engraved, flat ink, and never a cover or a seal.
  for (const [name, src, inks] of [["feather", assets.featherSrc, ["#b4480f", "#fff"]], ["plate", assets.plateSrc, ["#c9a88c", "#b4480f"]]] as const) {
    const art = Buffer.from(src.split(",")[1], "base64").toString("utf8");
    assert.deepEqual([...new Set([...art.matchAll(/fill="(#[0-9a-f]+)"/g)].map((match) => match[1]))], inks, `${name}: flat inks only`);
    assert.doesNotMatch(art, /gradient|filter|<text|<circle|<image|stroke=/i, `${name}: cut lines only, with no rim, lettering or picture that would make it a seal`);
    assert.ok((art.match(/z/g) ?? []).length > 200 && art.length < 350_000, `${name}: hundreds of separate cuts, and light enough to print`);
  }
  assert.ok(Buffer.from(assets.plateSrc.split(",")[1], "base64").toString("utf8").includes(/ d="([^"]+)"/.exec(watermark)?.[1] ?? "missing"), "the bird on the plate is the watermark's own engraving, never a new one");
  assert.match(html, /<img id="record-feather" src="feather" alt="" hidden><img id="record-plate" src="plate" alt="" hidden>/, "both wait outside the sheets until the paginator has room for them");
  assert.match(html, /if \(closing && pages\.length > 1\)/, "the phoenix never fills page 1, where it would be the cover picture he asked to be without");
  const foot = PHOENIX_RECORD_FEATHER_MM;
  assert.ok(html.includes(`(${PHOENIX_RECORD_PAGE_MM.spine} - ${foot.quill} * size)`), "the feather is carried to where its quill meets the spine");
  assert.ok(Math.abs(foot.quill - (83 * 16) / 22 / (96 / 25.4)) < 0.01 && Math.abs(foot.height - 309 / (96 / 25.4)) < 0.01, "and its foot is worked out from the size it is laid out at");
  assert.match(css, /\.feather \{[^}]*width: 83px; height: 309px;/);
  for (const [, side, other] of css.matchAll(/width: ([\d.]+(?:mm|px)); height: ([\d.]+(?:mm|px));[^}]*background/g)) assert.ok(side === other && /^\d+px$/.test(side), "a node is whole pixels on both sides, or it prints oblong");

  // withChromiumPage reports anything thrown inside it as a missing browser.
  const pdf = stripComments(readFileSync("src/lib/pdf/phoenix-record/pdf.ts", "utf8").replace(/\r\n/g, "\n"));
  const inside = pdf.slice(pdf.indexOf("await withChromiumPage("), pdf.indexOf("\n  });\n"));
  assert.ok(inside.length > 200 && !inside.includes("throw "), "the overflow refusal is thrown outside the browser call");
  assert.match(pdf.slice(pdf.indexOf("\n  });\n")), /if \(!result\.pdf\) throw new PhoenixRecordOverflowError\(/);
}
