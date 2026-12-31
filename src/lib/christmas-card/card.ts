// The Christmas card a person saves with their own photo on it, drawn (owner, 26 Dec 2026: "export a Christmas card with
// their photos and New Year decoration and uniform and Sato logo and Phoenix logo … premium polish, .jpg and .pdf").
//
// THE THOUGHT: his tree is full of gold balls, and one gold frame hangs among them. The person's photo is in it.
//
// The branches, the balls, the snow and the 2027 are the owner's own pictures (154, 155, 156), put together by
// noel_card.py beside them. Only the frame's opening is measured: a new picture means a new CARD_OPENING and nothing else.
// Plain HTML and CSS drawn by the one Chromium helper every Phoenix document uses. Pinned by tests/christmas-card.test.ts.

import { readFileSync } from "node:fs";
import { join } from "node:path";

/** 2 wide by 3 high, the 10 by 15 cm of a photograph, in the pixels the picture was made in. */
export const CARD_WIDTH = 1200;
export const CARD_HEIGHT = 1800;

/** Where the photo stands inside the gold frame of card-scene.webp. */
export const CARD_OPENING = { height: 675, left: 330, top: 262, width: 540 } as const;

/** The widest a name or a title may be drawn, so nothing comes near the edge a printer cuts. */
const TEXT_ROOM = 960;

export type ChristmasCardData = {
  /** The name they are known by. Never a code. */
  name: string;
  jobTitle: string | null;
  /** Their photo in the hat and the green jumper, or their own photo, as a data URI. Null: the phoenix stands in. */
  photo: string | null;
  /** Which part of a wide photo the frame shows, 0 to 100 from its left. The middle when it is not said. */
  photoFocus?: number;
};

const assetCache = new Map<string, string>();

/** A picture or a font from public/, held in memory: the card must never wait for the network, or be drawn without one. */
function asset(path: string, mime: string): string {
  let uri = assetCache.get(path);
  if (!uri) {
    uri = `data:${mime};base64,${readFileSync(join(process.cwd(), "public", path)).toString("base64")}`;
    assetCache.set(path, uri);
  }
  return uri;
}

const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (sign) => `&#${sign.charCodeAt(0)};`);

const face = (family: string, file: string, weight: string, style = "normal") =>
  `@font-face { font-family: "${family}"; font-style: ${style}; font-weight: ${weight}; font-display: block; src: url("${asset(`/fonts/${file}`, "font/woff2")}") format("woff2"); }`;

export function christmasCardHtml(data: ChristmasCardData): string {
  const { height, left, top, width } = CARD_OPENING;
  const photo = data.photo
    ? `<img class="photo" style="object-position: ${data.photoFocus ?? 50}% 0" src="${data.photo}" alt="" />`
    : `<div class="photo stand-in"><img src="${asset("/brand/season/card-bird.webp", "image/webp")}" alt="" /></div>`;
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8" />
<title>${escapeHtml(data.name)}, 2027</title>
<style>
  ${face("Playfair Display", "playfair-display-latin.woff2", "400 900")}
  ${face("Playfair Display", "playfair-display-italic-latin.woff2", "400 900", "italic")}
  ${face("Montserrat", "montserrat-latin-500.woff2", "500")}
  * { box-sizing: border-box; margin: 0; border-radius: 0; }
  html { background: #081812; }
  body { position: relative; width: ${CARD_WIDTH}px; height: ${CARD_HEIGHT}px; overflow: hidden; background: #081812; color: #f5ecd8;
    -webkit-print-color-adjust: exact; print-color-adjust: exact; -webkit-font-smoothing: antialiased; }
  .scene { position: absolute; inset: 0; width: 100%; height: 100%; }
  .photo { position: absolute; left: ${left}px; top: ${top}px; width: ${width}px; height: ${height}px; object-fit: cover; }
  .stand-in { overflow: hidden; background: #2f5c95; }
  .stand-in img { width: 100%; height: 100%; object-fit: cover; object-position: 50% 0; }
  /* The frame throws a thin shade on what stands in it. */
  .shade { position: absolute; left: ${left}px; top: ${top}px; width: ${width}px; height: ${height}px; box-shadow: inset 5px 7px 14px rgba(0,0,0,.55); }
  .words { position: absolute; left: 0; right: 0; top: 1052px; text-align: center; }
  .wish { font: italic 400 96px/1 "Playfair Display", serif; }
  .year { display: flex; align-items: center; justify-content: center; gap: 24px; margin-top: 22px; font: italic 400 60px/1 "Playfair Display", serif; }
  .year img { display: block; height: 88px; margin-top: 10px; }
  .from { margin-top: 76px; }
  .name { display: inline-block; white-space: nowrap; font: 500 50px/1.2 "Playfair Display", serif; font-variant-numeric: lining-nums; }
  .title { display: inline-block; white-space: nowrap; margin-top: 10px; font: 500 27px/1.3 "Montserrat", sans-serif; color: #d8b56a; }
  .logos { position: absolute; left: 0; right: 0; bottom: 96px; display: flex; align-items: center; justify-content: center; gap: 56px; }
  .logos i { width: 1px; height: 84px; background: #d8b56a; opacity: .55; }
  .sato { height: 80px; }
  .phoenix { height: 108px; }
</style></head>
<body>
  <img class="scene" src="${asset("/brand/season/card-scene.webp", "image/webp")}" alt="" />
  ${photo}
  <span class="shade"></span>
  <div class="words">
    <p class="wish">Merry Christmas</p>
    <p class="year"><span>and a happy</span><img src="${asset("/brand/season/card-2027.webp", "image/webp")}" alt="2027" /></p>
    <div class="from">
      <p><span class="name fit">${escapeHtml(data.name)}</span></p>
      ${data.jobTitle ? `<p><span class="title fit">${escapeHtml(data.jobTitle)}</span></p>` : ""}
    </div>
  </div>
  <div class="logos"><img class="sato" src="${asset("/brand/sato-pharma-logo-on-navy.svg", "image/svg+xml")}" alt="Sato Pharma" /><i></i><img class="phoenix" src="${asset("/brand/season/menu-logo.webp", "image/webp")}" alt="Phoenix Workforce" /></div>
</body></html>`;
}

/**
 * Run in the page once its letters have loaded: a long name or title is drawn smaller, never cut and never on two lines.
 * It answers what it settled on, and a card it did not run on is never handed out. A string, because a function handed to
 * the browser would arrive with the compiler's own helpers in it.
 */
export const CARD_LAYOUT_SCRIPT = `(async () => {
  await document.fonts.ready;
  await Promise.all([...document.images].map((image) => image.decode()));
  const sizes = [...document.querySelectorAll(".fit")].map((line) => {
    const size = parseFloat(getComputedStyle(line).fontSize);
    const width = line.getBoundingClientRect().width;
    const fitted = width > ${TEXT_ROOM} ? Math.floor((size * ${TEXT_ROOM} * 10) / width) / 10 : size;
    line.style.fontSize = fitted + "px";
    return fitted;
  });
  return { sizes };
})()`;
