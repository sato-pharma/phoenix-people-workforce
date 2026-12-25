// The LIGHT portal's green and yellow, as the wings' gold and sand.
//
// Owner, 25 Dec 2026, on the finished dark portal: "look in the light mode. Also the colors of the yellow, the green
// got me make as we made in the dark." So in light, as in dark, good news is GOLD and waiting is SAND. Everything
// else on the light page (its white, its navy bands, its orange accent, its red) is untouched.
//
// It is narrower than the dark theme on purpose. The dark one repaints every colour on a black ground; this one
// changes six Tailwind families and the hard-coded greens and yellows, and nothing else:
//
//   green · emerald · lime   → GOLD    reached, approved, done
//   amber · yellow           → SAND    close, waiting
//   teal                     → COPPER  decoration that read as one more green; a terracotta, so a calendar's key can
//                              still tell a chain visit from an attendance day
//
// It hangs on `html.phx-portal:not(.dark)` (src/lib/theme/portal-theme.ts), so an admin page keeps its colours and
// a dialog drawn outside the portal's shell still gets these. A map and its legend (`.phx-light-island`) keep the
// real palette: their pins are drawn in it. Run: node scripts/generate-portal-dark-palette.mjs
// Pinned by tests/portal-dark-theme.test.ts; account in docs/portal-dark-theme.md.

import {
  BRAND_MARKS,
  NOT_ISLAND,
  STEPS,
  hueFamily,
  luminance,
  parseColor,
  readLightPalette,
  ruleFor,
  scanClassTokens,
  scanHexLiterals,
} from "./portal-dark-palette.mjs";

export const LIGHT_OUTPUT_FILE = "src/styles/portal-light.css";

const SCOPE = ":where(html.phx-portal:not(.dark))";

/** Each step stands where Tailwind's own did: 50 to 300 grounds and lines, 400 and 500 fills, 600 up words and white-worded buttons. */
export const LIGHT_FEATHERS = {
  gold: { 50: "#fef6ec", 100: "#fdead2", 200: "#fad6a8", 300: "#f9c07d", 400: "#f7a159", 500: "#e58c3a", 600: "#9b560f", 700: "#844809", 800: "#6f3d0d", 900: "#55300d", 950: "#341c07" },
  sand: { 50: "#faf4f0", 100: "#f4e7de", 200: "#ead4c5", 300: "#e0c1ad", 400: "#d3a98f", 500: "#bd8b70", 600: "#8c5f47", 700: "#754d3a", 800: "#604039", 900: "#49302a", 950: "#2c1512" },
  copper: { 50: "#fbf2ee", 100: "#f7e2d8", 200: "#eec8b7", 300: "#e3ab93", 400: "#dd9677", 500: "#c26d4c", 600: "#a04a2b", 700: "#8f3f23", 800: "#73341e", 900: "#572919", 950: "#33170e" },
};

export const LIGHT_FAMILIES = { green: "gold", emerald: "gold", lime: "gold", amber: "sand", yellow: "sand", teal: "copper" };

/** The --phx- tokens that spell the same two meanings. */
const LIGHT_PHX_TOKENS = {
  "--phx-ok": LIGHT_FEATHERS.gold[700],
  "--phx-ok-bg": LIGHT_FEATHERS.gold[50],
  "--phx-ok-line": LIGHT_FEATHERS.gold[200],
  "--phx-warn": LIGHT_FEATHERS.sand[700],
  "--phx-warn-bg": LIGHT_FEATHERS.sand[50],
  "--phx-warn-line": LIGHT_FEATHERS.sand[200],
};

const rgbOf = (hex) => {
  const c = parseColor(hex);
  return `${c.r}, ${c.g}, ${c.b}`;
};

function hueDegrees(hex) {
  const c = parseColor(hex);
  const max = Math.max(c.r, c.g, c.b);
  const d = max - Math.min(c.r, c.g, c.b);
  if (d < 8) return null;
  return (((max === c.r ? ((c.g - c.b) / d) % 6 : max === c.g ? (c.b - c.r) / d + 2 : (c.r - c.g) / d + 4) * 60) + 360) % 360;
}

/**
 * Which feather a hard-coded colour is, or null when it is none of these three. A YELLOW starts at hue 36 (#f59e0b is
 * 38): below it is the brand's own orange and the browns written with it, which stay.
 */
export function lightFeatherName(hex) {
  if (BRAND_MARKS.has(hex.toLowerCase())) return null;
  const family = hueFamily(hex, 8);
  if (family === "green") return "gold";
  if (family === "teal") return hueDegrees(hex) < 180 ? "copper" : null;
  if (family === "amber" && hueDegrees(hex) >= 36) return "sand";
  return null;
}

/** The hard-coded colour's place on its feather: the step whose Tailwind original is nearest in lightness. */
export function lightFeatherOf(hex, palette, kind = "shape") {
  const name = lightFeatherName(hex);
  if (!name) return null;
  const family = { gold: "emerald", sand: "amber", copper: "teal" }[name];
  const at = luminance(parseColor(hex));
  let best = 500;
  let gap = Infinity;
  for (const step of STEPS) {
    const distance = Math.abs(luminance(parseColor(palette.get(`${family}-${step}`))) - at);
    if (distance < gap) [gap, best] = [distance, step];
  }
  // A mid green written as a word is read on white, so it takes the first step that holds 4.5:1 there.
  if (kind === "word" && best >= 400 && best < 600) best = 600;
  return LIGHT_FEATHERS[name][best];
}

function grouped(hexes, valueOf) {
  const groups = new Map();
  for (const hex of hexes) {
    const value = valueOf(hex);
    if (value) groups.set(value, [...(groups.get(value) ?? []), hex]);
  }
  return groups;
}

export function buildPortalLightCss(root) {
  const palette = readLightPalette(root);
  const variables = [];
  const originals = [];
  for (const [family, feather] of Object.entries(LIGHT_FAMILIES)) {
    for (const step of STEPS) {
      const light = palette.get(`${family}-${step}`);
      if (!light) continue;
      variables.push(`  --color-${family}-${step}: ${LIGHT_FEATHERS[feather][step]};`);
      originals.push(`  --color-${family}-${step}: ${light};`);
    }
  }

  // Classes that spell the colour out (bg-[#F0FDF4], text-[#166534]), at the class's own specificity.
  const classRules = [];
  for (const token of scanClassTokens(root)) {
    const m = token.split(":").pop().match(/^(bg|text|border|from|via|to|ring)-\[(#[0-9a-fA-F]{6})\](?:\/(\d+))?$/);
    const value = m ? lightFeatherOf(m[2], palette, m[1] === "text" ? "word" : "shape") : null;
    if (!value) continue;
    const property = { bg: "background-color", text: "color", border: "border-color", from: "--tw-gradient-from", via: "--tw-gradient-via", to: "--tw-gradient-to", ring: "--tw-ring-color" }[m[1]];
    const rule = ruleFor(token, `${property}: ${m[3] ? `color-mix(in oklab, ${value} ${m[3]}%, transparent)` : value};`, SCOPE);
    if (rule) classRules.push(rule);
  }

  // Drawings: a chart's or an SVG's fill=, stroke= and stop-color=, its words apart from its shapes.
  const drawn = scanHexLiterals(root, { screensOnly: true }).filter((hex) => lightFeatherName(hex));
  const drawingRules = [];
  for (const [value, hexes] of grouped(drawn, (hex) => lightFeatherOf(hex, palette))) {
    drawingRules.push(`  ${SCOPE} :is(${hexes.map((h) => `[fill="${h}" i]`).join(", ")}):not(text, tspan)${NOT_ISLAND} { fill: ${value}; }`);
    drawingRules.push(`  ${SCOPE} :is(${hexes.map((h) => `[stroke="${h}" i]`).join(", ")})${NOT_ISLAND} { stroke: ${value}; }`);
    drawingRules.push(`  ${SCOPE} :is(${hexes.map((h) => `[stop-color="${h}" i]`).join(", ")}) { stop-color: ${value}; }`);
  }
  for (const [value, hexes] of grouped(drawn, (hex) => lightFeatherOf(hex, palette, "word"))) {
    drawingRules.push(`  ${SCOPE} :is(${hexes.flatMap((h) => [`text[fill="${h}" i]`, `tspan[fill="${h}" i]`]).join(", ")})${NOT_ISLAND} { fill: ${value}; }`);
  }

  // Colours painted inline. The browser writes them as rgb(…) after a client render and as the source did after a
  // server one. "color:" is matched at the start or after a semicolon, which keeps "background-color:" out of it.
  const inlineRules = [];
  const ground = (h) => [`[style*="background-color:${h}" i]`, `[style*="background-color: ${h}" i]`, `[style*="background-color: rgb(${rgbOf(h)})"]`];
  const word = (h) => [`[style^="color:${h}" i]`, `[style*=";color:${h}" i]`, `[style^="color: rgb(${rgbOf(h)})"]`, `[style*="; color: rgb(${rgbOf(h)})"]`];
  const strong = drawn.filter((hex) => luminance(parseColor(hex)) < 0.6);
  for (const [value, hexes] of grouped(drawn, (hex) => lightFeatherOf(hex, palette))) inlineRules.push(`  ${SCOPE} :is(${hexes.flatMap(ground).join(", ")})${NOT_ISLAND} { background-color: ${value} !important; }`);
  // A filled badge carries white words, so with anything written in it the fill is the feather's word step.
  for (const [value, hexes] of grouped(strong, (hex) => LIGHT_FEATHERS[lightFeatherName(hex)][600])) inlineRules.push(`  ${SCOPE} :is(${hexes.flatMap(ground).join(", ")}):not(:empty)${NOT_ISLAND} { background-color: ${value} !important; }`);
  for (const [value, hexes] of grouped(drawn, (hex) => lightFeatherOf(hex, palette, "word"))) inlineRules.push(`  ${SCOPE} :is(${hexes.flatMap(word).join(", ")})${NOT_ISLAND} { color: ${value} !important; }`);
  for (const name of ["gold", "sand", "copper"]) {
    const tinted = strong.filter((hex) => lightFeatherName(hex) === name);
    if (tinted.length === 0) continue;
    const chip = tinted.flatMap((h) => ["0", "1", "2"].flatMap((d) => [`[style*="background-color:${h}${d}" i]`, `[style*="background-color: rgba(${rgbOf(h)}, 0.${d}"]`]));
    inlineRules.push(`  ${SCOPE} :is(${chip.join(", ")})${NOT_ISLAND} { background-color: ${LIGHT_FEATHERS[name][100]} !important; color: ${LIGHT_FEATHERS[name][600]} !important; }`);
  }

  const { gold, sand } = LIGHT_FEATHERS;
  const bars = { gold: [".bg-emerald-400", ".bg-emerald-500", ".bg-emerald-600", ".bg-green-400", ".bg-green-500", ".bg-green-600"], sand: [".bg-amber-400", ".bg-amber-500", ".bg-yellow-400", ".bg-yellow-500"], orange: [".bg-orange-400", ".bg-orange-500", ".bg-orange-600"], red: [".bg-rose-400", ".bg-rose-500", ".bg-rose-600", ".bg-red-400", ".bg-red-500", ".bg-red-600"] };
  const shade = { gold: `${gold[600]}, ${gold[400]} 72%, ${gold[300]}`, sand: `${sand[600]}, ${sand[400]} 72%, ${sand[300]}`, orange: "#c2410c, #f97316 72%, #fb923c", red: "#9f1239, #e11d48 66%, #f43f5e" };
  const barRules = Object.entries(bars).flatMap(([name, classes]) =>
    [["width", "90deg"], ["height", "0deg"]].map(([side, turn]) => `html.phx-portal:not(.dark) .employee-portal-shell [style*="${side}"]:is(${classes.join(", ")}) { background-image: linear-gradient(${turn}, ${shade[name]}); }`),
  );

  return `/* GENERATED by scripts/generate-portal-dark-palette.mjs from scripts/lib/portal-light-palette.mjs —
   do not edit by hand; change the library and run the script. Why each part exists is written there.
   ${variables.length} palette steps; ${classRules.length + drawingRules.length + inlineRules.length} rules for colours written out by hand. */

@media screen {
html.phx-portal:not(.dark) {
${Object.entries(LIGHT_PHX_TOKENS).map(([k, v]) => `  ${k}: ${v};`).join("\n")}
${variables.join("\n")}
}

/* A map and its legend: the real palette, because the pins are drawn in it. */
html.phx-portal:not(.dark) .phx-light-island {
${originals.join("\n")}
}

/* Bars and chart columns are shaded from dark to bright, as in the dark portal. */
${barRules.join("\n")}
html.phx-portal:not(.dark) .employee-portal-shell [style*="width"][style*="background-color"]:empty:not(.phx-light-island, .phx-light-island *) { background-image: linear-gradient(90deg, rgba(44, 21, 18, 0.32), transparent 68%, rgba(255, 255, 255, 0.22)); }
}

@layer utilities {
@media screen {
${classRules.join("\n")}
${drawingRules.join("\n")}
${inlineRules.join("\n")}
}
}
`;
}
