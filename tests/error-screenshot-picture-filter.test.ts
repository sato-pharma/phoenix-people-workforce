import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { REFUSAL_DRAW_TIMEOUT_MS } from "../src/lib/error-monitor/screen-capture.ts";
import {
  NOT_IN_PICTURES_ATTRIBUTE,
  createPictureFilter,
  emptiesInPicture,
  isPictureStyle,
  type PictureBox,
} from "../src/lib/error-monitor/screen-capture-rules.ts";

/**
 * The error screenshot came out BLANK for a person scrolled down a page (System Audit, the first real
 * refusal: A-2 on Phoenix CRM, 23 Oct 2026 18:51 Cairo — sidebar and top bar
 * drawn, the page area pure white). The capture dropped every element above the viewport, which took
 * its SPACE away too, so everything after it moved up by its height; then the picture moved the page
 * up by the scroll position. The visible part was shifted up twice, out of the picture.
 *
 * Measured on the live Phoenix CRM page at 1920x869, scrolled 592px, against a capture that drops
 * nothing: the old filter differed in 298 of 960 sample cells, the fixed one in 0.
 *
 * A tiny layout model below plays the same page: a column of rows, scrolled; a kept row takes its
 * height whether or not its contents were copied, a dropped one takes none.
 */

type FakeElement = { name: string; box: PictureBox; display: string; parentElement: FakeElement | null };

const VIEWPORT = { width: 1920, height: 869 };

function box(top: number, height: number, left = 300, width = 1580): PictureBox {
  return { top, bottom: top + height, left, right: left + width, width, height };
}

function element(name: string, b: PictureBox, parent: FakeElement | null, display = "block"): FakeElement {
  return { name, box: b, display, parentElement: parent };
}

/** A card holding 40 rows of 100px, its top at page y 100, the window scrolled `scrollY` down. */
function scrolledList(scrollY: number) {
  const body = element("body", box(-scrollY, 4200, 0, 1920), null);
  const card = element("card", box(100 - scrollY, 4000), body);
  const rows = Array.from({ length: 40 }, (_, i) => element(`row ${i}`, box(100 - scrollY + i * 100, 100), card));
  const cells = rows.map((row) => element(`${row.name} text`, row.box, row));
  return { body, card, rows, cells };
}

/** Where row `index` lands in the picture: the rows the filter kept before it, minus the scroll. */
function pictureTopOf(index: number, kept: (row: FakeElement) => boolean, rows: FakeElement[], scrollY: number): number {
  const before = rows.slice(0, index).filter(kept).length * 100;
  return 100 + before - scrollY;
}

export function runErrorScreenPictureFilterTests() {
  // 1. The headline: a person scrolled 2,050px down a list is photographed where they were looking.
  const scrollY = 2050;
  const page = scrolledList(scrollY);
  const filter = createPictureFilter<FakeElement, FakeElement>((el) => ({ box: el.box, display: el.display }), VIEWPORT);
  const firstVisible = page.rows.findIndex((row) => row.box.bottom >= 0);
  assert.equal(firstVisible, 19, "model check: row 19 is the first one on screen");
  assert.equal(
    pictureTopOf(firstVisible, filter, page.rows, scrollY),
    page.rows[firstVisible].box.top,
    "the first row on screen is drawn exactly where the person saw it — every row above it still takes its space",
  );
  assert.ok(page.rows.every((row) => filter(row)), "every row of the on-screen card is copied, as an empty box when it is off screen");
  assert.equal(page.cells.filter((cell) => filter(cell)).length, 10, "and only what sits inside the rows on screen is copied (rows 19–28)");

  // 2. The rule each box is judged by.
  const sized = (top: number, height: number) => box(top, height);
  assert.equal(emptiesInPicture(sized(-500, 100), "block", VIEWPORT), true, "a block wholly above the screen is copied empty");
  assert.equal(emptiesInPicture(sized(900, 100), "flex", VIEWPORT), true, "and one wholly below it");
  assert.equal(emptiesInPicture(sized(-50, 100), "block", VIEWPORT), false, "a box that reaches onto the screen is copied whole");
  assert.equal(emptiesInPicture({ top: -500, bottom: -500, left: 0, right: 0, width: 0, height: 0 }, "block", VIEWPORT), false, "a zero-size box may hold visible children positioned outside it");
  assert.equal(emptiesInPicture(sized(-500, 100), "inline", VIEWPORT), false, "an inline element's size is its text, so its text is copied");
  assert.equal(emptiesInPicture(sized(-500, 100), "table-row", VIEWPORT), false, "a table part's widths come from its cells, so they are copied");
  assert.equal(emptiesInPicture(sized(-500, 100), "contents", VIEWPORT), false, "a display:contents element has no box of its own to hold the place");

  // 2b. The error toast stays in the picture (17 Nov 2026). Sonner's toaster is a fixed list inside a
  //     <section> of zero height and full width at the end of <body>; on a page taller than the screen
  //     that section sits below the fold. Spared only when BOTH sides were zero, it was emptied and the
  //     toast on screen inside it — the refusal itself, on 23 toast.error call sites — was left out.
  const toasterSection = box(page.body.box.bottom, 0, 0, 1920);
  assert.equal(toasterSection.top > VIEWPORT.height, true, "model check: the toaster's section is below the fold");
  assert.equal(emptiesInPicture(toasterSection, "block", VIEWPORT), false, "a box of zero height is never emptied, however far off screen");
  assert.equal(emptiesInPicture(box(-800, 600, 0, 0), "block", VIEWPORT), false, "nor one of zero width");
  const section = element("sonner section", toasterSection, page.body);
  const toaster = element("sonner toaster (fixed, bottom-right)", { top: 700, bottom: 849, left: 1500, right: 1900, width: 400, height: 149 }, section);
  const toast = element("the error toast", toaster.box, toaster);
  assert.equal(filter(toaster), true, "the fixed toaster inside the zero-height section is copied");
  assert.equal(filter(toast), true, "and so is the toast in it — the picture shows the refusal the person read");

  // 3. Each box is measured once per picture, not once per child.
  let measured = 0;
  const counting = createPictureFilter<FakeElement, FakeElement>((el) => {
    measured += 1;
    return { box: el.box, display: el.display };
  }, VIEWPORT);
  for (const cell of page.cells) counting(cell);
  for (const cell of page.cells) counting(cell);
  assert.equal(measured, 40, "forty rows measured once each, however many times their contents are asked about");

  // 4. Both pictures use it: the refusal screenshot and the crash screenshot.
  for (const file of ["screen-capture.ts", "capture-screenshot.ts"]) {
    const source = readFileSync(new URL(`../src/lib/error-monitor/${file}`, import.meta.url), "utf8");
    assert.ok(source.includes("filter: pictureFilter(),"), `${file} copies off-screen boxes empty instead of dropping them`);
    assert.ok(!/\bonScreen\b/.test(source), `${file} no longer uses the filter that dropped them`);
    // 5. And both copy the short list of styles. The whole list is what a phone could not draw in time.
    assert.ok(source.includes("includeStyleProperties: pictureStyles(),"), `${file} copies only the styles a still picture needs`);
  }

  // 6. The styles left out are the ones that cannot change a still picture, and nothing a page is drawn with.
  const leftOut = ["--color-zinc-100", "--phx-info-bg", "inline-size", "min-block-size", "margin-inline-start", "border-block-end-color", "inset-inline-end",
    "border-start-end-radius", "overflow-inline", "animation-name", "transition-duration", "scroll-margin-top", "overscroll-behavior-y", "cursor", "pointer-events",
    "touch-action", "user-select", "-webkit-user-modify", "break-inside"];
  for (const name of leftOut) assert.equal(isPictureStyle(name), false, `${name} is left out of the copy`);
  const copied = ["width", "height", "min-height", "margin-left", "padding-top", "border-top-width", "border-bottom-left-radius", "color", "background-image", "box-shadow",
    "display", "position", "z-index", "opacity", "transform", "will-change", "contain", "container-type", "clip-path", "mask-image", "filter", "backdrop-filter", "font-family",
    "font-size", "line-height", "text-align", "text-overflow", "overflow-x", "overflow-wrap", "word-break", "direction", "resize", "flex-grow", "grid-template-columns",
    "object-fit", "fill", "stroke", "d", "content", "-webkit-line-clamp", "-webkit-text-fill-color", "a-style-no-browser-has-yet"];
  for (const name of copied) assert.equal(isPictureStyle(name), true, `${name} is copied`);

  // 7. The falling snow is marked for the picture to skip, by the very name the filter reads.
  const season = readFileSync(new URL("../src/components/layout/season-provider.tsx", import.meta.url), "utf8");
  assert.match(season, new RegExp(`className="phx-snow"[^>]*\\b${NOT_IN_PICTURES_ATTRIBUTE}=`), "the snow carries the mark");
  const capture = readFileSync(new URL("../src/lib/error-monitor/screen-capture.ts", import.meta.url), "utf8");
  assert.match(capture, /hasAttribute\(NOT_IN_PICTURES_ATTRIBUTE\)/, "and the filter both pictures share skips whatever carries it");

  // 8. A slow phone is given time to finish: at 5 seconds its picture was drawn and then thrown away.
  assert.ok(REFUSAL_DRAW_TIMEOUT_MS >= 20_000, "the refusal picture is waited for, not dropped, on a slow phone");
}
