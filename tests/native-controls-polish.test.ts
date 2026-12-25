import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

import {
  adminControlDepthClassName,
  adminPanelDepthClassName,
  adminSoftDepthClassName,
} from "../src/components/admin/admin-design-tokens.ts";
import { stripComments } from "./support/comment-strip.ts";

// ─────────────────────────────────────────────────────────────────────────────
// WHAT THE BROWSER DRAWS (premium polish pass, 23 Dec 2026).
//
// The shells' locked rules style everything a class can name. This pins the layer under that:
// the controls the browser draws by itself, each fixed once in app/globals.css for both shells.
//
//   · a button shows the hand — Tailwind 4's preflight leaves it on the arrow, and nothing here
//     had put it back, so ~2,500 buttons said nothing about being pressable;
//   · the tick box and the radio are one square orange look (a radio measured `border-radius: 50%`,
//     the last round shape on Monthly Closing), on screen only, so paper keeps the native box;
//   · "Choose File" is a button again (preflight strips its border, padding and fill);
//   · a button that is only a word (about 270 of them) is pressed 4px around it, not on its letters;
//   · the portal has the admin shell's keyboard focus, without doubling a form field's own ring;
//   · the shared <Card> and <Button> sit on the house depth, not on a stock shadow;
//   · a square icon box, dot or close button is never squeezed by the words beside it (25 Dec 2026).
//
// A stylesheet read cannot prove a pixel — the before/after was looked at on a sheet built from
// the app's compiled CSS. What this holds is each rule's SHAPE, where the shape is the point:
// which layer it is in, which medium, and which values must stay equal to a token.
// ─────────────────────────────────────────────────────────────────────────────

const read = (relative: string) =>
  readFileSync(fileURLToPath(new URL(`../${relative}`, import.meta.url)), "utf8").replace(/\r\n/g, "\n");

/** `shadow-[0_1px_2px_rgba(…),0_12px_…]` and `0 1px 2px rgba(…), 0 12px …` as one comparable string. */
const shadowKey = (value: string) => value.replace(/^shadow-\[|\]$/g, "").replace(/[\s_]/g, "");

function blockBetween(source: string, begin: string, end: string): string {
  const from = source.indexOf(begin);
  const to = source.indexOf(end);
  assert.ok(from >= 0 && to > from, `app/globals.css must keep the ${begin} … ${end} markers`);
  return source.slice(from, to);
}

/** The text of the `{ … }` that opens at or after `from`, braces balanced. */
function bodyAfter(source: string, from: number): string {
  const open = source.indexOf("{", from);
  assert.ok(open >= 0, "expected a block to open");
  let depth = 0;
  for (let index = open; index < source.length; index += 1) {
    if (source[index] === "{") depth += 1;
    else if (source[index] === "}") {
      depth -= 1;
      if (depth === 0) return source.slice(open + 1, index);
    }
  }
  throw new Error("unbalanced block in app/globals.css");
}

export function runNativeControlsPolishTests() {
  const globals = read("app/globals.css");
  const block = stripComments(blockBetween(globals, "/* phx-native-controls:begin */", "/* phx-native-controls:end */"));

  // ── The hand over a button, in `base` so every `cursor-*` utility still wins.
  const base = bodyAfter(block, block.indexOf("@layer base"));
  assert.ok(block.includes("@layer base"), "the cursor rule lives in @layer base");
  assert.match(base, /cursor:\s*pointer;/, "an enabled button, summary, select and switch show the hand");
  for (const control of ["button,", "summary,", "select,", '[role="button"]', 'input[type="checkbox"]', 'input[type="file"]']) {
    assert.ok(base.includes(control), `${control} takes the hand`);
  }
  assert.match(base, /:where\(:not\(:disabled, \[aria-disabled="true"\]\)\)/, "a disabled control does not take the hand");
  assert.match(base, /:disabled,[\s\S]*cursor:\s*not-allowed;/, "a disabled control says it cannot be pressed");
  assert.ok(!/\.admin-shell|\.employee-portal-shell/.test(base), "the cursor rule is NOT scoped to a shell: the sign-in and public pages have buttons too");

  // ── The tick box and the radio: `components` (a size class still decides), screen only.
  const components = bodyAfter(block, block.indexOf("@layer components"));
  // Asked for by name first: with the marker gone, bodyAfter would read whatever block came first and
  // pass on a tick box drawn on paper too.
  const screenOnly = components.indexOf("@media screen {");
  assert.ok(screenOnly >= 0, "the tick box and radio are drawn inside `@media screen {`, so paper keeps the native box");
  const onScreen = bodyAfter(components, screenOnly);
  const drawn = 'input:where([type="checkbox"], [type="radio"])';
  assert.ok(onScreen.includes(drawn), "the tick box and radio are drawn inside @media screen");
  assert.match(onScreen, /appearance:\s*none;/, "they are drawn by the app, not the browser");
  assert.match(onScreen, /border-radius:\s*0;/, "square: a radio's own 50% is the round shape the class sweep cannot reach");
  assert.match(onScreen, /padding:\s*0 !important;/, "a field class reused on a radio must not stretch it");
  assert.match(onScreen, /input\[type="checkbox"\]:checked\s*\{[^}]*background-color:\s*#ea580c !important;/, "ticked is the house orange");
  assert.match(onScreen, /input\[type="checkbox"\]:indeterminate\s*\{/, "a part-chosen list shows a dash");
  assert.match(onScreen, /input\[type="radio"\]:checked\s*\{[^}]*background-image:/, "a chosen radio shows its dot");

  const outsideScreen = components.replace(onScreen, "");
  const strippedNatively = /appearance:\s*none;[^}]*\}/g;
  const unscreened = [...outsideScreen.matchAll(/([^{}]+)\{([^{}]*appearance:\s*none;[^{}]*)\}/g)]
    .map((match) => match[1].trim())
    .filter((selector) => /checkbox|radio/.test(selector));
  assert.deepEqual(
    unscreened,
    [],
    "a drawn tick prints as an EMPTY box (browsers drop backgrounds on paper), so no rule may strip the native tick box outside @media screen",
  );
  assert.ok(strippedNatively.test(onScreen), "positive control: the screen block is where the native look is stripped");
  assert.match(
    components,
    /@media screen and \(forced-colors: active\)\s*\{[\s\S]*?appearance:\s*auto;/,
    "Windows high contrast gets the native control back",
  );

  // ── The file button, the search cross, the calendar icon.
  assert.match(components, /input\[type="file"\]::file-selector-button\s*\{[^}]*border:\s*1px solid[^}]*border-radius:\s*0;/, "Choose File is a square bordered button");
  assert.match(components, /input\[type="search"\]::-webkit-search-cancel-button\s*\{[^}]*appearance:\s*none;/, "the search cross is the app's own");
  assert.match(components, /input::-webkit-calendar-picker-indicator\s*\{[^}]*cursor:\s*pointer;/, "the calendar icon takes the hand");

  // ── A button of bare words: an unseen 4px over and under it, and never a sideways scroll.
  const press = bodyAfter(block, block.lastIndexOf("@layer components"));
  assert.match(press, /&::before\s*\{[^}]*position:\s*absolute;[^}]*inset-block:\s*-4px;/, "a bare word is pressed 4px above and below itself");
  assert.match(press, /inset-inline:\s*-4px 0;/, "the area stops at the END side: past it, a button at the edge of a scroller adds a sideways scroll");
  for (const designed of ['[class*=" p-"]', '[class*=" px-"]', '[class*=" py-"]', '[class*=" h-"]', '[class*="min-h-"]', '[class*="absolute"]', '[class*="before:"]', '[class*="after:"]']) {
    assert.ok(press.includes(designed), `a control that is already ${designed} is designed, and is left alone`);
  }
  assert.ok(!/\[class\*="(?:p|h)-"\]/.test(press), 'a bare [class*="p-"] also matches gap-1, which would drop the very buttons this is for');

  // ── The portal's keyboard focus: buttons and links, never a form field (its ring is designed).
  const focus = /\.employee-portal-shell :where\(([^)]*)\):focus-visible\s*\{[^}]*outline:\s*2px solid var\(--phx-accent\);/.exec(block);
  assert.ok(focus, "the portal draws keyboard focus in the house accent");
  for (const field of ["input", "select", "textarea"]) {
    assert.ok(!focus[1].split(",").map((part) => part.trim()).includes(field), `the portal focus rule leaves <${field}> to the one form design`);
  }
  assert.match(block, /\.employee-portal-shell ::selection\s*\{/, "the portal selects text in the house accent");

  // ── The card's depth is the panel tokens' own values, on the page and inside a card.
  const onPage = /:root\s*\{\s*--phx-card-depth:\s*([^;]+);/.exec(block);
  const inCard = /\[data-phx-card\] > \*\s*\{\s*--phx-card-depth:\s*([^;]+);/.exec(block);
  assert.ok(onPage && inCard, "--phx-card-depth is declared for the page and for the inside of a card");
  assert.equal(shadowKey(onPage[1]), shadowKey(adminPanelDepthClassName), "a card on the page is the PANEL pair");
  assert.equal(shadowKey(inCard[1]), shadowKey(adminSoftDepthClassName), "a card inside a card is the SOFT pair");

  const card = stripComments(read("src/components/ui/card.tsx"));
  assert.ok(card.includes('"[box-shadow:var(--phx-card-depth)]"'), "<Card> reads the house depth");
  assert.ok(card.includes('data-phx-card=""'), "<Card> marks itself so a card inside it takes the lighter pair");
  assert.ok(!/\bshadow-sm\b/.test(card), "<Card> no longer carries the stock shadow-sm");

  // ── The button's depth is the control token, plus none when disabled.
  const button = stripComments(read("src/components/ui/button.tsx"));
  const depth = /const CONTROL_DEPTH =\s*"([^"]+)";/.exec(button);
  assert.ok(depth, "<Button> names its depth once");
  assert.equal(depth[1], `${adminControlDepthClassName} disabled:shadow-none`, "<Button> wears adminControlDepthClassName, and a disabled one does not float");
  assert.equal((button.match(/\$\{CONTROL_DEPTH\}/g) ?? []).length, 3, "the three filled variants carry it: default, outline, secondary");

  // ── A switch is orange when on; red is kept for the two switches whose ON is a stop.
  const switchSource = stripComments(read("src/components/ui/switch.tsx"));
  assert.match(switchSource, /tone = "accent"/, "a switch is the house accent by default");
  assert.ok(!/checked \? "bg-danger"/.test(switchSource), "ON is no longer red for every switch");
  for (const hold of ["src/components/payroll/dashboard/salary-report-table.tsx", "src/components/automated-payroll/recommendation-step.tsx"]) {
    // Not `[^>]*`: the switch's own `onChange={(value) => …}` holds a `>`.
    assert.match(stripComments(read(hold)), /<Switch\b[\s\S]{0,300}?tone="danger"/, `${hold}: a salary hold keeps the red switch`);
  }

  // ── A square box keeps its size. Measured at 375px: the 44px tile beside "Source of Sales" was 17px wide.
  const boxes = stripComments(blockBetween(globals, "/* phx-fixed-boxes:begin */", "/* phx-fixed-boxes:end */"));
  const boxRule = bodyAfter(boxes, boxes.indexOf("@layer base"));
  assert.ok(boxes.includes("@layer base"), "the rule lives in base, so a `shrink` class on the element still wins");
  assert.match(boxRule, /flex-shrink:\s*0;/, "a square box is not squeezed by the text beside it");
  assert.match(boxRule, /^\s*:where\(/, "the rule carries no weight of its own");
  assert.ok(boxRule.includes(':not([class*=":w-"])'), "a box that turns into a worded button on a wider screen may still shrink there");
  const used = new Set<string>();
  const walk = (folder: string) => {
    for (const entry of readdirSync(new URL(`../${folder}/`, import.meta.url), { withFileTypes: true })) {
      const path = `${folder}/${entry.name}`;
      if (entry.isDirectory()) walk(path);
      else if (path.endsWith(".tsx")) {
        for (const pair of read(path).matchAll(/(?<![\w:-])(?:h-(\d+(?:\.5)?) w-\1|w-(\d+(?:\.5)?) h-\2|size-(\d+(?:\.5)?))(?![\w.-])/g)) {
          const size = pair[1] ?? pair[2] ?? pair[3];
          if (Number(size) > 0 && Number(size) <= 16) used.add(size);
        }
      }
    }
  };
  walk("src");
  walk("app");
  assert.ok(used.size >= 12, "positive control: the sweep found the sizes the app draws its boxes in");
  const missing = [...used].filter((size) => {
    const name = size.replace(".", "\\.");
    return !boxRule.includes(`.h-${name}.w-${name},`) || !new RegExp(`\\.size-${name.replace("\\", "\\\\")}(?![\\d\\\\])`).test(boxRule);
  });
  assert.deepEqual(missing, [], "a box size the app uses is missing from the phx-fixed-boxes rule in app/globals.css, so a phone can squeeze it");
}
