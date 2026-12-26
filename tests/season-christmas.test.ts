import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";

import { HALL_PHOENIX, PHONE_PHOENIX, wearing } from "../src/lib/ui/living-phoenix-figures.ts";
import { CHRISTMAS_ENDS_AT, CHRISTMAS_MENU_LOGO, CHRISTMAS_STARTS_AT, seasonFor, wearsSeason } from "../src/lib/theme/season.ts";

const read = (path: string) => readFileSync(path, "utf8").replace(/\r\n/g, "\n");
const HOUR = 3_600_000;

/** "you will remove it automatic without me saying to you on … 10 JAN 27" (owner, 25 Dec 2026). */
function endsByItself() {
  assert.equal(new Date(CHRISTMAS_ENDS_AT).toISOString(), "2027-01-09T22:00:00.000Z", "the end is the first moment of 10 January in Cairo");
  assert.equal(seasonFor(CHRISTMAS_ENDS_AT - 1, "/admin"), "christmas", "Phoenix wears it to the last moment of 9 January");
  assert.equal(seasonFor(CHRISTMAS_ENDS_AT, "/admin"), null, "and not for a moment of the tenth");
  assert.equal(seasonFor(CHRISTMAS_ENDS_AT + 400 * 24 * HOUR, "/admin"), null, "nor next Christmas: that is his to ask for");
  assert.equal(seasonFor(CHRISTMAS_STARTS_AT - 1, "/admin"), null);
  // A page left open over that midnight takes it off itself, and the rest of Phoenix never asks the clock.
  const provider = read("src/components/layout/season-provider.tsx");
  assert.match(provider, /delete document\.documentElement\.dataset\.season;\s*setOver\(true\);/, "an open page takes the attribute and the pictures off together");
  assert.match(provider, /Math\.max\(0, endsAt - Date\.now\(\)\)/, "at the moment the server named");
  assert.match(read("app/layout.tsx"), /const season = seasonNow\(\(await headers\(\)\)\.get\(PATH_HEADER\)\);/, "the server asks on every page");
  assert.match(read("app/layout.tsx"), /<html [^>]*data-season=\{season \?\? undefined\}/, "and says it in one attribute");
}

/** A candidate's offer is not a greeting card: what people outside open, and what is printed, stays as it is. */
function outsidersSeePhoenixPlain() {
  for (const path of ["/join/abc", "/share/x", "/r/x", "/print/y", "/privacy", "/terms", "/connector", "/whatsapp-connect?x=1"]) assert.equal(wearsSeason(path), false, `${path} is plain`);
  for (const path of ["/login", "/admin", "/employee-portals", "/recruitment", "/reports", "/", null, undefined]) assert.equal(wearsSeason(path), true, `${path} is dressed`);
}

/** Every rule hangs on the attribute, so with it gone Phoenix is what it was; and paper keeps its own colours. */
function nothingWithoutTheAttribute() {
  // A ";" inside quotes ends a colour in a style, not a rule.
  const sheet = read("src/styles/season-christmas.css").replace(/\/\*[\s\S]*?\*\//g, "").replace(/"[^"]*"/g, (quoted) => quoted.replaceAll(";", ""));
  const selectors = [...sheet.matchAll(/(?:^|[{};])\s*([^{};@]+?)\s*\{/g)].map(([, one]) => one.trim()).filter((one) => !/^(from|to|[\d.]+%)$/.test(one));
  assert.ok(selectors.length > 60, `the sheet was really read (${selectors.length} rules)`);
  for (const selector of selectors) {
    // The snow is an element that is there in the season only.
    assert.ok(/^html\[data-season="christmas"\]/.test(selector) || /^(html\.dark )?\.phx-snow/.test(selector), `${selector.slice(0, 80)} would stay after the season`);
  }
  assert.match(sheet, /^\s*@media screen \{/, "a printed page has no Christmas on it");
  const hall = read("src/components/auth/auth-poster.module.css");
  const own = hall.slice(hall.indexOf("/* --- Christmas"));
  for (const [, selector] of own.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/(?:^|[{};])\s*([^{};@]+?)\s*\{/g)) {
    assert.ok(/data-season="christmas"|phx-snow|^\.balls,\s*\.tree$/.test(selector.trim()), `${selector.trim()} would stay in the hall after the season`);
  }
}

/** #F973161A is a tenth of the orange: matched by its first seven characters it was painted solid, and hid the icon on it. */
function wholeColoursOnly() {
  const sheet = read("src/styles/season-christmas.css");
  const byStyle = [...sheet.matchAll(/\[style([*^$]?)="([^"]*#[0-9a-f]{6})(;?)" i\]/gi)];
  assert.ok(byStyle.length >= 10, `the colours matched inside a style were found (${byStyle.length})`);
  for (const [whole, how, , end] of byStyle) assert.ok(end === ";" || how === "$" || how === "", `${whole} also takes a fainter shade of that colour`);
}

/** A picture named and not there is a hole in the sign-in page: the phone's bird was one on the evening it was made. */
function picturesAreThere() {
  const named = new Set<string>();
  for (const path of ["src/styles/season-christmas.css", "src/components/auth/auth-poster.module.css", "src/components/auth/auth-poster.tsx", "src/lib/ui/living-phoenix-figures.ts", "src/lib/theme/season.ts", "src/lib/christmas-card/card.ts"]) {
    for (const [address] of read(path).matchAll(/\/brand\/season\/[\w-]+\.(?:webp|svg)/g)) named.add(address);
  }
  assert.ok(named.has(CHRISTMAS_MENU_LOGO) && named.size >= 15, `the pictures were found (${named.size})`);
  for (const address of named) assert.ok(existsSync(`public${address}`), `${address} is in the repository`);
  for (const one of readdirSync("public/brand/season")) assert.ok(named.has(`/brand/season/${one}`), `${one} is used, or it is weight for nothing`);
  for (const figure of [HALL_PHOENIX, PHONE_PHOENIX]) {
    assert.equal(wearing(figure, null), figure, "out of the season he is his own picture");
    assert.match(Object.values(wearing(figure, "christmas").files).join(), /^\/brand\/season\/[^,]+,\/brand\/season\/[^,]+$/, "and in it all of him is dressed");
  }
}

const light = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (one: string, other: string) => (Math.max(light(one), light(other)) + 0.05) / (Math.min(light(one), light(other)) + 0.05);

/** People read figures through it for two weeks: words stay as clear as they were, and a red button still means "delete". */
function staysReadable() {
  const sheet = read("src/styles/season-christmas.css");
  const colour = (name: string) => new RegExp(`${name}: (#[0-9a-f]{6});`).exec(sheet)?.[1] ?? assert.fail(`${name} is in the sheet`);
  const pairs = [
    ["white on a green button", "#ffffff", colour("--xm-fir")],
    ["white on a table's head", "#ffffff", colour("--xm-fir-well")],
    ["crimson words on white", colour("--color-orange-600"), "#ffffff"],
    ["crimson words on the ivory", colour("--color-orange-700"), colour("--xm-ivory")],
    ["gold words in the green menu", colour("--xm-gold"), colour("--xm-fir-deep")],
    ["gold words in a table's head", colour("--xm-gold"), colour("--xm-fir-well")],
    ["the pale second line in a table's head", /thead th \{[^}]*--phx-pale-on-dark: (#[0-9a-f]{6});/.exec(sheet)?.[1] ?? assert.fail("a head has its own pale grey"), colour("--xm-fir-well")],
    ["gold words on a black panel", colour("--xm-gold"), "#0b0b0b"],
    ["the bar's pale words on crimson", "#e6cdbf", colour("--xm-crimson-deep")],
  ] as const;
  for (const [what, ink, ground] of pairs) assert.ok(contrast(ink, ground) >= 4.5, `${what}: ${contrast(ink, ground).toFixed(1)} to 1`);
  const buttons = /:is\(button, a, label, summary, \[role="button"\]\):is\([^{]*\{\s*background-color: var\(--xm-(\w+)\);/.exec(sheet);
  assert.equal(buttons?.[1], "fir", "an orange button turns green, never red");
  assert.match(sheet, /thead th :is\(\.text-orange-500, \.text-orange-600, \.text-orange-700\)[^{]*\{\s*color: var\(--xm-gold\);/, "the heading a table is sorted by is gold, never crimson on green");
  // Every table and every closing card stands in a white card: only a white box INSIDE the dark ground is left alone.
  for (const path of ["src/styles/season-christmas.css", "app/globals.css"]) assert.doesNotMatch(read(path), /(?:\(|, )\.bg-white \*/, `${path}: a rule that skips all that stands in a white card colours nothing`);
  const onBlack = /:is\(\.admin-shell, \.employee-portal-shell\) :is\(\.bg-\\\[\\#0B0B0B[^{]*\.text-\\\[\\#F97316[^{]*\.text-orange-600[^{]*\{\s*color: var\(--xm-(\w+)\);/.exec(sheet);
  assert.equal(onBlack?.[1], "gold", "an orange word on a black panel turns gold, never crimson");
  assert.doesNotMatch(sheet, /\.bg-(rose|red|emerald|amber)-/, "delete, approve and every status keep their own colours");
}

/** It falls lightly: little of it, nothing a tap can land on, none for less movement, and it rests on a phone. */
function snowIsLight() {
  const sheet = read("src/styles/season-christmas.css");
  const provider = read("src/components/layout/season-provider.tsx");
  assert.ok(Number(/const FLAKES = (\d+);/.exec(provider)?.[1]) <= 24, "few flakes");
  assert.match(provider, /aria-hidden="true" className="phx-snow" data-no-print=""/, "a screen reader and a printer are told nothing");
  assert.match(sheet, /\.phx-snow \{[^}]*pointer-events: none;/);
  assert.match(sheet, /prefers-reduced-motion: reduce\), print \{\s*\.phx-snow \{\s*display: none;/);
  assert.match(sheet, /@media \(max-width: 1023px\) \{\s*\.phx-snow > i \{\s*animation-iteration-count: 2;/, "on a phone it rests after a while");
  const frames = sheet.slice(sheet.indexOf("@keyframes phx-snow-fall"));
  for (const [, property] of frames.slice(0, frames.indexOf("\n}\n")).matchAll(/([\w-]+):/g)) assert.ok(["opacity", "transform"].includes(property), `${property} would make the browser paint the page again`);
}

/** The text of the first `{ … }` block at or after `from`, whatever is nested in it. */
function blockAt(sheet: string, from: number) {
  const start = sheet.indexOf("{", from);
  for (let at = start, depth = 0; at < sheet.length; at += 1) {
    if (sheet[at] === "{") depth += 1;
    if (sheet[at] === "}" && (depth -= 1) === 0) return { end: at + 1, text: sheet.slice(start + 1, at) };
  }
  return assert.fail("a block that never closes");
}

/**
 * Every ticked box stayed orange (owner, 26 Dec 2026: "fix the orange checkboxes on Notification Settings"): the green
 * was !important OUTSIDE the layers, and an !important inside one (app/globals.css, RULE 1e) always beats it.
 */
function ticksAreGreen() {
  const bare = (path: string) => read(path).replace(/\/\*[\s\S]*?\*\//g, "").replace(/url\("[^"]*"\)/g, (picture) => (/%23ea580c/i.test(picture) ? "ORANGE" : "PICTURE"));
  const tick = /input[^{};]*\[type="(?:checkbox|radio)"\]/;

  // What the season must answer: every orange the everyday sheet puts on a tick box, a radio or their hover.
  const everyday = bare("app/globals.css");
  const oranges: string[] = [];
  for (const [, selector, body] of everyday.matchAll(/([^{};]*input[^{};]*\[type="(?:checkbox|radio)"\][^{};]*)\{([^{}]*)\}/g)) {
    for (const [, property, value] of body.matchAll(/([\w-]+):\s*([^;]+);/g)) {
      if (!/#ea580c|#f97316|ORANGE/i.test(value)) continue;
      const state = /:(checked|indeterminate|hover)/.exec(selector)?.[1] ?? "always";
      oranges.push(`${/\[type="checkbox"\], \[type="radio"\]/.test(selector) ? "both" : /"radio"/.test(selector) ? "radio" : "checkbox"} ${state} ${property}`);
    }
  }
  assert.deepEqual(oranges, [
    "both hover border-color", "checkbox checked border-color", "checkbox checked background-color",
    "checkbox indeterminate border-color", "checkbox indeterminate background-color",
    "radio checked border-color", "radio checked background-image",
  ], "a new orange on a tick box needs its green in season-christmas.css, inside the same layer");

  const sheet = bare("src/styles/season-christmas.css");
  const layer = blockAt(sheet, sheet.indexOf("@layer components"));
  assert.ok(sheet.includes("@layer components"), "the green ticks are in the layer the orange ones are drawn in");
  assert.doesNotMatch(sheet.replace(layer.text, ""), tick, "a tick box coloured outside that layer loses, however !important");
  assert.match(layer.text, /input:is\(\[type="checkbox"\], \[type="radio"\]\):is\(:checked, :hover:not\(:disabled\)\) \{\s*border-color: var\(--xm-fir\) !important;/);
  assert.match(layer.text, /input\[type="checkbox"\]:is\(:checked, :indeterminate\) \{\s*border-color: var\(--xm-fir\) !important;\s*background-color: var\(--xm-fir\) !important;/);
  assert.match(layer.text, /input\[type="radio"\]:checked \{\s*background-image: PICTURE;/, "and a radio's dot is no longer the orange one");
  assert.match(read("src/styles/season-christmas.css"), /--xm-fir: #17573d;[\s\S]*fill='%2317573d'/, "it is the buttons' own green");
}

/**
 * The season's orange is red, so letters written dark for orange go dark on red: "Go to the sign" did, under the mouse
 * (26 Dec 2026). A hover that fills with orange says its letters in a colour that holds on both, or does not fill.
 */
function noDarkLettersOnAnOrangeHover() {
  let screens = 0;
  for (const folder of ["src/components", "app"]) {
    for (const file of readdirSync(folder, { encoding: "utf8", recursive: true })) {
      if (!file.endsWith(".tsx")) continue;
      screens += 1;
      for (const [classes] of readFileSync(`${folder}/${file}`, "utf8").matchAll(/"[^"\n]*hover:bg-orange-[4-7]00[^"\n]*"/g)) {
        assert.doesNotMatch(classes, /hover:text-(slate-(8|9)\d\d?|black)(?![\w-])/, `${folder}/${file}: dark letters on the orange, which is red until 10 January`);
      }
    }
  }
  assert.ok(screens > 1000, `the screens were really read (${screens})`);
}

export function runSeasonChristmasTests() {
  endsByItself();
  outsidersSeePhoenixPlain();
  nothingWithoutTheAttribute();
  wholeColoursOnly();
  picturesAreThere();
  staysReadable();
  noDarkLettersOnAnOrangeHover();
  ticksAreGreen();
  snowIsLight();
}
