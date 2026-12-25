// scripts/lib/portal-dark-palette.mjs
// ---------------------------------------------------------------------------
// THE EMPLOYEE PORTAL'S DARK THEME, BUILT FROM THE CODE THAT DRAWS IT.
//
// Owner, 18 Dec 2026: "Build a dark theme", for the whole employee portal, following the phone with
// a switch to override it; admin stays light.
//
// The portal paints with Tailwind's palette classes, not with theme tokens: about 11,800 named
// colours (bg-white, text-slate-900, bg-orange-50, ...) against about 2,000 token uses. Editing them
// one by one is not a dark theme anyone could keep, so this file does what the admin shell's warm
// retint already does (app/globals.css, ".admin-shell retints"): Tailwind v4 compiles every palette
// class to var(--color-<name>), and redefining those variables under html.dark repaints every class
// at once.
//
// Five things a variable swap alone gets wrong, and how each is answered here:
//
//   1. WHITE IS BOTH A CARD AND A WORD. bg-white and text-white read the same --color-white, and
//      text-white sits on orange buttons and dark bands that must keep it. So --color-white is left
//      alone and every bg-white / from-white / ring-white class found in the code gets its own rule.
//   2. A DARK BAND MUST STAY DARK. Flipping the grey ramp turns text-slate-900 into ink, which is
//      the point, but it would also turn a bg-slate-900 header band pale under its white words. An
//      element with a dark or strong fill gets the LIGHT values back on itself ("restore"), so its
//      own fill and everything written inside it render exactly as in light mode.
//   3. A FILLED BUTTON KEEPS ITS FILL. Coloured 600-950 steps become bright text (or white), and a
//      bg-orange-600 button is restored by the same rule, so its white label stays legible.
//   4. HARD-CODED LIGHT COLOURS. bg-[#FCFDFE], light gradients and white inner highlights do not go
//      through a variable. They are found by scanning src/ and app/ and get dark equivalents.
//   5. HOVER MUST STILL WIN. Every override lives in @layer utilities at the SAME specificity as the
//      Tailwind class it shadows (one class, the dark scope in :where()), and comes after it, so a
//      hover:bg-slate-50 on a bg-white row still beats the row's dark ground on hover.
//
// A surface that must stay light (the rep's honour strip, a printed paper) carries
// `phx-light-island`: every rule here skips it, and it gets the light values back.
//
// Library only — the entry point is scripts/generate-portal-dark-palette.mjs. Pinned, contrast
// included, by tests/portal-dark-theme.test.ts.
// ---------------------------------------------------------------------------

import fs from "node:fs";
import path from "node:path";

export const OUTPUT_FILE = "src/styles/portal-dark.css";

/**
 * The dark grounds. Owner, 18 Dec 2026, on the first version (warm blue-grey grounds, tinted panels):
 * "the colours don't suit at all and there's no contrast at all in dark mode" — he chose "Redo it,
 * stronger": a near-black ground, white text, Phoenix orange the only accent, no muted tints. So the
 * grounds are NEUTRAL (no blue or warm cast), a clear step apart, and the ink is pure white. They
 * override tokens.css's .dark --phx- values for the portal (DARK_PHX_TOKENS below).
 */
export const DARK = {
  paper: "#0b0b0c",
  surface: "#151517",
  surface2: "#1d1d20",
  ink: "#f8ece4",
  line: "#2c2c31",
  lineStrong: "#3d3d44",
};

/**
 * THE WINGS' COLOURS. Owner, 25 Dec 2026, looking at the portal in dark mode: "the black is good but the
 * other colors are so noisy", then, over his own picture of the phoenix's wings, "use these colors". The
 * page had yellow, green, pink, blue and a full-strength orange side by side. Every value below was
 * MEASURED off that picture (its twelve main colours), so the dark theme is one warm family on the same
 * neutral black: cream words, and gold, sand, vermilion and crimson where a colour means something.
 */
export const WING = {
  cream: "#f8ece4",
  creamDeep: "#eddacc",
  sand: "#e0c1ad",
  taupe: "#c49f8d",
  clay: "#a17261",
  bark: "#604039",
  night: "#2c1512",
  gold: "#f7a159",
  orange: "#ec752e",
  vermilion: "#ce4717",
  crimson: "#a1250f",
  blood: "#680d06",
};

/**
 * What each hue of the light palette becomes. Good news is the gold feather, waiting is the pale one,
 * short of target is vermilion, refused is crimson; a decorative hue is one of the quiet feathers.
 *   word  the hue written as text, 7:1 or better on every dark ground (orange 6.5:1)
 *   fill  a bar, a dot, a chart block (the light 400 and 500)
 *   deep  a filled badge or button that carries WHITE words (the light 600 to 950), 4.6:1 or better
 *   line  the 400 and 500 as a word or a hairline, where the fill itself is too dark to read
 */
const GOOD = { word: "#fcc07f", pale: "#fdd9b0", fill: WING.gold, deep: "#9a5a1f" };
const WAIT = { word: WING.creamDeep, pale: "#f3e4d9", fill: WING.sand, deep: "#8a5f45" };
const BRAND = { word: "#f69058", line: "#f69058", pale: "#f9b591", fill: WING.vermilion, deep: WING.vermilion };
const REFUSED = { word: "#f7a08c", line: "#f7a08c", pale: "#fac3b6", fill: "#b8321a", deep: WING.crimson };
const QUIET_TAUPE = { word: null, pale: null, fill: WING.taupe, deep: "#7a5245" };
const QUIET_CLAY = { word: null, line: WING.taupe, pale: null, fill: WING.clay, deep: WING.bark };
const QUIET_COPPER = { word: null, pale: null, fill: "#d9a07a", deep: "#85583a" };
const QUIET_CORAL = { word: null, pale: null, fill: "#ec9a80", deep: "#93412c" };
export const FEATHERS = {
  green: GOOD, emerald: GOOD, lime: GOOD,
  amber: WAIT, yellow: WAIT,
  orange: BRAND,
  red: REFUSED, rose: REFUSED,
  blue: QUIET_TAUPE, sky: QUIET_TAUPE,
  indigo: QUIET_CLAY, violet: QUIET_CLAY, purple: QUIET_CLAY,
  cyan: QUIET_COPPER, teal: QUIET_COPPER,
  fuchsia: QUIET_CORAL, pink: QUIET_CORAL,
};

/** The --phx- tokens the portal's components read, set to the same strong grounds. */
export const DARK_PHX_TOKENS = {
  "--phx-paper": DARK.paper,
  "--phx-paper-2": "#101012",
  "--phx-surface": DARK.surface,
  "--phx-surface-2": DARK.surface2,
  "--phx-ink": DARK.ink,
  "--phx-ink-2": WING.creamDeep,
  "--phx-ink-soft": "#cdb8ab",
  "--phx-ink-faint": "#b39d91",
  "--phx-line": DARK.line,
  "--phx-line-strong": DARK.lineStrong,
  // One accent, the wings' vermilion, for every button and tab, with white words on it at 4.6:1 (the
  // brand's own #F05A1A held 3.4:1 and was the loudest thing on black).
  "--phx-accent": WING.vermilion,
  "--phx-accent-hover": "#db5522",
  "--phx-accent-press": "#b53c12",
  "--phx-accent-soft": DARK.surface2,
  "--phx-accent-line": WING.vermilion,
  "--phx-accent-ink": "#ffffff",
  "--phx-ok-bg": DARK.surface2,
  "--phx-warn-bg": DARK.surface2,
  "--phx-danger-bg": DARK.surface2,
  "--phx-info-bg": DARK.surface2,
  // globals.css paints slate-400 words on a dark band in this slate-blue; in dark mode the band's pale
  // grey is the page's own faint ink, with no blue cast.
  "--phx-pale-on-dark": "#b39d91",
};

// Tailwind 4.2 added mauve, olive, mist and taupe — greys too, so they turn over with the rest.
export const NEUTRALS = ["slate", "gray", "zinc", "neutral", "stone", "mauve", "olive", "mist", "taupe"];
/** The mid greys inside a band that is dark in both modes: plain, at 6:1 and up on its ground. 600 and up
    are left alone: on a band they are fills (a bg-slate-600 table head), not words. */
export const BAND_GREY = { 400: "#b39d91", 500: "#cdb8ab" };

/** The grey ramp turned over onto the dark grounds: 50-300 are panels and lines, neutral; 400 up is text, the wings' cream. */
export const NEUTRAL_DARK = {
  50: DARK.surface2,
  100: "#232327",
  200: DARK.line,
  300: DARK.lineStrong,
  400: "#b39d91",
  500: "#cdb8ab",
  600: WING.creamDeep,
  700: "#f3e4d9",
  800: WING.cream,
  900: WING.cream,
  950: WING.cream,
};

/**
 * The hues that carry a MEANING (done, late, refused, money) are written in their feather's colour; every
 * other hue is decoration, and its text turns to the ink.
 */
export const STATUS_HUES = ["red", "rose", "orange", "amber", "yellow", "green", "emerald"];
export const STEPS = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950];
/** Steps whose FILL is strong enough to carry white text — such an element is restored. */
const STRONG_FILL = { neutral: [600, 700, 800, 900, 950], hue: [600, 700, 800, 900, 950] };

const SCOPE = ":where(html.dark)";
/** bg-/from-/via-/to- of a grey's 600-950, with an optional alpha: a dark band, scrim or gradient stop. */
const DARK_NEUTRAL_FILL = new RegExp(`^(bg|from|via|to)-(${NEUTRALS.join("|")})-(600|700|800|900|950)(?:/(\\d+))?$`);
export const NOT_ISLAND = ":not(:where(.phx-light-island, .phx-light-island *))";

// ---------------------------------------------------------------- the light palette

/** Every --color-<family>-<step> the app renders in light mode: Tailwind's, then app/globals.css's own @theme. */
export function readLightPalette(root) {
  const palette = new Map();
  const theme = fs.readFileSync(path.join(root, "node_modules/tailwindcss/theme.css"), "utf8");
  for (const m of theme.matchAll(/--color-([a-z]+)-(\d{2,3}):\s*([^;]+);/g)) palette.set(`${m[1]}-${m[2]}`, m[3].trim());
  const globals = fs.readFileSync(path.join(root, "app/globals.css"), "utf8");
  for (const block of globals.matchAll(/@theme\s*\{([\s\S]*?)\n\}/g)) {
    for (const m of block[1].matchAll(/--color-([a-z]+)-(\d{2,3})\s*:\s*([^;]+);/g)) palette.set(`${m[1]}-${m[2]}`, m[3].trim());
  }
  return palette;
}

export function paletteFamilies(palette) {
  return [...new Set([...palette.keys()].map((k) => k.split("-")[0]))].sort();
}

/** The dark value of one palette colour: what --color-<family>-<step> becomes under html.dark. */
export function darkValue(family, step, palette) {
  if (NEUTRALS.includes(family)) return NEUTRAL_DARK[step];
  if (!palette.has(`${family}-${step}`)) return undefined;
  // 50-300 are the pale panels, chips and hairlines: neutral, never a muddy tint of the hue.
  if (step <= 300) return NEUTRAL_DARK[step];
  const feather = FEATHERS[family];
  if (!feather) return NEUTRAL_DARK[step];
  // As a WORD or a line, 400 and 500: an orange, a red or a violet fill is too dark to read, so those three
  // take a lighter feather there; every bg-<hue>-400/500 is set by its own rule.
  if (step === 400 || step === 500) return feather.line ?? feather.fill;
  if (!STATUS_HUES.includes(family)) return NEUTRAL_DARK[step];
  if (step === 600 || step === 700) return feather.word;
  return step === 800 ? feather.pale : WING.cream;
}

// ---------------------------------------------------------------- colour maths (for the scan and the test)

export function parseColor(text) {
  const t = text.trim().toLowerCase();
  if (t === "white") return { r: 255, g: 255, b: 255, a: 1 };
  if (t === "black") return { r: 0, g: 0, b: 0, a: 1 };
  if (t === "transparent") return { r: 0, g: 0, b: 0, a: 0 };
  let m = t.match(/^#([0-9a-f]{3,8})$/);
  if (m) {
    let h = m[1];
    if (h.length === 3 || h.length === 4) h = [...h].map((c) => c + c).join("");
    const n = (i) => parseInt(h.slice(i, i + 2), 16);
    return { r: n(0), g: n(2), b: n(4), a: h.length === 8 ? n(6) / 255 : 1 };
  }
  m = t.match(/^rgba?\(([^)]+)\)$/);
  if (m) {
    const parts = m[1].split(/[\s,/]+/).filter(Boolean).map(Number);
    return { r: parts[0], g: parts[1], b: parts[2], a: parts[3] ?? 1 };
  }
  m = t.match(/^oklch\(\s*([\d.]+)(%?)\s+([\d.]+)\s+([\d.]+)\s*\)$/);
  if (m) return oklchToRgb(Number(m[1]) / (m[2] ? 100 : 1), Number(m[3]), Number(m[4]));
  return null;
}

function oklchToRgb(L, C, H) {
  const a = C * Math.cos((H * Math.PI) / 180);
  const b = C * Math.sin((H * Math.PI) / 180);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const lin = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
  const [r, g, bl] = lin.map((v) => {
    const c = Math.min(1, Math.max(0, v));
    return Math.round(255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055));
  });
  return { r, g, b: bl, a: 1 };
}

export function luminance({ r, g, b }) {
  const lin = (v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

export function contrast(a, b) {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

/** Resolve a dark value from darkValue() — a hex, an oklch() or a color-mix() — to sRGB. */
export function resolveDarkValue(value) {
  const mix = value.match(/^color-mix\(in oklab, (.+) (\d+)%, (#[0-9a-f]{6})\)$/i);
  if (!mix) return parseColor(value);
  const fg = parseColor(mix[1]);
  const bg = parseColor(mix[3]);
  const p = Number(mix[2]) / 100;
  // sRGB interpolation is close enough to oklab for a contrast floor at these small percentages.
  return { r: fg.r * p + bg.r * (1 - p), g: fg.g * p + bg.g * (1 - p), b: fg.b * p + bg.b * (1 - p), a: 1 };
}

// ---------------------------------------------------------------- the scan

function walk(dir, out) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name.startsWith(".")) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (/\.(tsx|ts|jsx|js|mjs)$/.test(entry.name) && !/\.test\./.test(entry.name)) out.push(full);
  }
  return out;
}

/** Every distinct class token in src/ and app/ — sorted, so the output never depends on file order. */
export function scanClassTokens(root) {
  const tokens = new Set();
  const token = /(?<![\w\-[:/#.])((?:(?:[a-z0-9-]+|\[&[>_][a-z0-9*]+\]):)*)(bg|text|border|ring|from|via|to|shadow)-([a-zA-Z0-9/[\]#(),.%_-]+)/g;
  for (const file of [...walk(path.join(root, "src"), []), ...walk(path.join(root, "app"), [])].sort()) {
    const source = fs.readFileSync(file, "utf8");
    for (const m of source.matchAll(token)) {
      if (m[1].includes("dark:") || m[1].includes("print:")) continue;
      tokens.add(`${m[1]}${m[2]}-${m[3]}`);
    }
  }
  return [...tokens].sort();
}

// ---------------------------------------------------------------- selectors

export function escapeClass(name) {
  return name.replace(/[^a-zA-Z0-9_-]/g, (c) => `\\${c}`);
}

const BREAKPOINTS = { sm: "40rem", md: "48rem", lg: "64rem", xl: "80rem", "2xl": "96rem" };
const PSEUDO = {
  focus: ":focus",
  "focus-visible": ":focus-visible",
  "focus-within": ":focus-within",
  active: ":active",
  disabled: ":disabled",
  first: ":first-child",
  last: ":last-child",
  odd: ":nth-child(odd)",
  even: ":nth-child(even)",
};

/** A rule for `token` at the Tailwind class's own specificity, or null for a variant this does not model. */
export function ruleFor(token, body, scope = SCOPE) {
  const parts = token.split(":");
  const name = escapeClass(token);
  let selector = `${scope} .${name}${NOT_ISLAND}`;
  const media = [];
  for (const prefix of parts.slice(0, -1)) {
    if (BREAKPOINTS[prefix]) media.push(`(width >= ${BREAKPOINTS[prefix]})`);
    else if (prefix === "hover") {
      selector = `${scope} .${name}:hover${NOT_ISLAND}`;
      media.push("(hover: hover)");
    } else if (prefix === "group-hover") {
      selector = `${scope} :where(.group):hover .${name}${NOT_ISLAND}`;
      media.push("(hover: hover)");
    } else if (PSEUDO[prefix]) selector = `${scope} .${name}${PSEUDO[prefix]}${NOT_ISLAND}`;
    else if (/^\[&[>_][a-z0-9*]+\]$/.test(prefix)) {
      // [&>div]:from-white styles the CHILDREN (Sales vs Target's two headline cards are painted that way).
      const [, combinator, tag] = prefix.match(/^\[&([>_])([a-z0-9*]+)\]$/);
      selector = `${scope} .${name}${combinator === ">" ? " > " : " "}${tag}${NOT_ISLAND}`;
    } else return null;
  }
  const rule = `  ${selector} { ${body} }`;
  return media.length ? `  @media ${media.join(" and ")} {\n  ${rule}\n  }` : rule;
}

function withAlpha(color, alpha) {
  return alpha >= 100 ? color : `color-mix(in oklab, ${color} ${alpha}%, transparent)`;
}

/**
 * The neutral grey with exactly the lightness of a colour. Owner, 18 Dec 2026, on the stronger palette:
 * "the colour of the sidebar is not matching with the colour of the desktop" — the rail kept its navy
 * (#101a31) on the neutral black ground. A dark band, rail or header keeps its place in the depth order
 * (the same luminance) and loses the blue cast.
 */
export function neutralTwin(text) {
  const c = parseColor(text);
  if (!c) return text;
  const L = luminance(c);
  const v = L <= 0.0031308 ? 12.92 * L : 1.055 * Math.pow(L, 1 / 2.4) - 0.055;
  const n = Math.max(0, Math.min(255, Math.round(v * 255)));
  const hex = n.toString(16).padStart(2, "0");
  return `#${hex}${hex}${hex}`;
}

/** The one accent FILL in dark mode: the header's "New" button. Its hover is a step lighter. */
export const BRAND_ORANGE = WING.vermilion;
/** The thin accent rules (an underline, an icon): the lighter orange feather, which holds 3:1 as a 1-3px line. */
export const BRAND_ORANGE_RULE = WING.orange;
export const BRAND_ORANGE_HOVER = "#db5522";
/** The brand's own orange as the LIGHT page writes it: how a hard-coded orange fill is recognised. */
const LIGHT_BRAND_ORANGE = "#f47b20";

/** A brand orange fill, or one darker (#f47b20, #f05a1a, #c2410c, #ea580c): in dark it is the one accent. */
export function isDeepOrange(c) {
  if (!c) return false;
  const [r, g, b] = [c.r / 255, c.g / 255, c.b / 255];
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  if (max !== r || d < 0.35) return false;
  const h = ((((g - b) / d) % 6) * 60 + 360) % 360;
  return h >= 12 && h <= 34 && luminance(c) < luminance(parseColor(LIGHT_BRAND_ORANGE)) + 0.005;
}

const hex2 = (v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0");
const toHex = ({ r, g, b }) => `#${hex2(r)}${hex2(g)}${hex2(b)}`;

/** A colour mixed toward white, in small steps, until it reaches `target` contrast on `ground`. */
export function lift(text, target, ground = DARK.surface) {
  const c = parseColor(text);
  const bg = parseColor(ground);
  if (!c) return text;
  for (let p = 0; p <= 1.0001; p += 0.02) {
    const m = { r: c.r + (255 - c.r) * p, g: c.g + (255 - c.g) * p, b: c.b + (255 - c.b) * p };
    if (contrast(m, bg) >= target) return toHex(m);
  }
  return "#ffffff";
}

/**
 * Does a colour carry a MEANING (the orange accent, red, amber, yellow, green) or only decoration (blue,
 * navy, indigo, violet, teal, cyan)? Read from its hue, so a hard-coded hex is judged like a palette class.
 */
export function isMeaningHue(text) {
  const c = parseColor(text);
  if (!c) return false;
  const [r, g, b] = [c.r / 255, c.g / 255, c.b / 255];
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  if (d < 0.12) return false;
  let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h = (h * 60 + 360) % 360;
  return h <= 75 || (h >= 85 && h <= 165) || h >= 330;
}

/** The palette family a hard-coded colour belongs to, read from its hue; null for a grey. */
export function hueFamily(text, leastChroma = 45) {
  const c = parseColor(text);
  if (!c) return null;
  const max = Math.max(c.r, c.g, c.b);
  const d = max - Math.min(c.r, c.g, c.b);
  if (d < leastChroma) return null;
  const h = (((max === c.r ? ((c.g - c.b) / d) % 6 : max === c.g ? (c.b - c.r) / d + 2 : (c.r - c.g) / d + 4) * 60) + 360) % 360;
  if (h < 12 || h >= 342) return "red";
  if (h < 29) return "orange";
  if (h < 75) return "amber";
  if (h < 165) return "green";
  if (h < 192) return "teal";
  if (h < 232) return "blue";
  if (h < 300) return "violet";
  return "pink";
}

/** A brand mark's own colour (WhatsApp, LinkedIn, Facebook): never repainted. */
export const BRAND_MARKS = new Set(["#25d366", "#1da851", "#128c7e", "#075e54", "#0a66c2", "#1877f2"]);

/**
 * The feather a hard-coded colour turns into. `shape` keeps two shades of one hue apart in a chart: a pale
 * one leans to cream, a very dark one to bark. `deep` carries white words. `word` is null for a decorative
 * hue, whose words are the plain ink.
 */
export function featherOf(hex, kind) {
  if (BRAND_MARKS.has(hex.toLowerCase())) return null;
  const family = hueFamily(hex);
  if (!family) return null;
  const feather = FEATHERS[family];
  if (kind !== "shape") return feather[kind] ?? null;
  const base = family === "orange" ? WING.orange : feather.fill;
  const L = luminance(parseColor(hex));
  if (L > 0.5) return mixHex(base, WING.cream, 0.4);
  if (L < 0.09) return mixHex(base, WING.bark, 0.4);
  return base;
}

function mixHex(a, b, share) {
  const [x, y] = [parseColor(a), parseColor(b)];
  const at = (k) => x[k] * (1 - share) + y[k] * share;
  return toHex({ r: at("r"), g: at("g"), b: at("b") });
}

/** Every hex colour written anywhere in src/ and app/ — the values a drawing's fill= and stroke= can carry. */
export function scanHexLiterals(root, { screensOnly = false } = {}) {
  const found = new Set();
  for (const file of [...walk(path.join(root, "src"), []), ...walk(path.join(root, "app"), [])].sort()) {
    // A colour a screen can paint inline sits in a component; an email's and a PDF's never reach a page.
    if (screensOnly && (!file.endsWith(".tsx") || /[\\/]emails?[\\/]|[\\/]pdf[\\/]|-pdf\./.test(file))) continue;
    const source = fs.readFileSync(file, "utf8");
    for (const m of source.matchAll(/["'`]#([0-9a-fA-F]{6}|[0-9a-fA-F]{3})["'`]/g)) {
      const h = m[1].length === 3 ? [...m[1]].map((c) => c + c).join("") : m[1];
      found.add(`#${h.toLowerCase()}`);
    }
  }
  return [...found].sort();
}

/**
 * The dark value of a drawing's hard-coded colour (an SVG map, a chart's axis, a halo), by what the
 * element is: a pale ground or halo becomes the raised dark ground; a near-black word becomes white and
 * a near-black shape keeps its depth without the navy cast; a coloured one is its feather (featherOf); a
 * mid grey that would vanish on black is lifted — words to 7:1, shapes to 3:1.
 */
export function drawingColour(hex, kind) {
  const c = parseColor(hex);
  const L = luminance(c);
  if (BRAND_MARKS.has(hex.toLowerCase())) return null;
  if (hueFamily(hex) && L >= 0.03 && L < 0.75) {
    if (kind !== "text") return featherOf(hex, "shape");
    return featherOf(hex, "word") ?? NEUTRAL_DARK[600];
  }
  if (kind === "text") {
    if (L >= 0.6) return null;
    if (L < 0.06) return DARK.ink;
    // A slate that already reads well still carries its blue: it takes the page's own quiet word.
    if (contrast(c, parseColor(DARK.surface)) >= 7) return c.b - c.r >= 14 ? NEUTRAL_DARK[500] : null;
    const up = lift(hex, 7);
    return isMeaningHue(hex) ? up : neutralTwin(up);
  }
  if (L >= 0.6) return DARK.surface2;
  if (L < 0.03) return neutralTwin(hex);
  if (contrast(c, parseColor(DARK.surface)) >= 3) return null;
  return neutralTwin(lift(hex, 3.2));
}

/** A light colour as a quiet dark tint of itself; a translucent white as nothing. */
/** A faint coloured stop (an orange radial wash, alpha under 0.5) is a glow on black: never part of this design. */
function isGlowStop(c) {
  return c.a < 0.5 && Math.max(c.r, c.g, c.b) - Math.min(c.r, c.g, c.b) > 40;
}

function darkenStop(text) {
  const c = parseColor(text);
  if (!c) return text;
  if (isGlowStop(c)) return "transparent";
  if (luminance(c) < 0.6) return text;
  if (c.a < 0.95) return "transparent";
  return luminance(c) >= 0.95 ? DARK.surface : DARK.surface2;
}

/**
 * How a browser writes one inline colour: as the source did after a server render (background-color:#22c55e), as
 * rgb(…) after a client one. The hex must END there, at a semicolon or at the end of the style: #22c55e1a is the
 * same green at 10%, a pale chip with an icon in it, and matching it as the solid colour hid the icon (25 Dec 2026).
 */
export function inlineGround(hex) {
  const c = parseColor(hex);
  return [`[style*="background-color:${hex};" i]`, `[style$="background-color:${hex}" i]`, `[style*="background-color: rgb(${c.r}, ${c.g}, ${c.b})"]`];
}

/** The same for a word. "color:" is matched at the start or after a semicolon, so "background-color:" is never one. */
export function inlineWord(hex) {
  const c = parseColor(hex);
  return [`[style^="color:${hex}" i]`, `[style*=";color:${hex}" i]`, `[style^="color: rgb(${c.r}, ${c.g}, ${c.b})"]`, `[style*="; color: rgb(${c.r}, ${c.g}, ${c.b})"]`];
}

/** The light value of every --phx- token that tokens.css's .dark block redefines. */
export function lightPhxTokens(root) {
  const tokens = fs.readFileSync(path.join(root, "src/styles/tokens.css"), "utf8");
  const darkBlock = tokens.slice(tokens.indexOf("\n.dark {"));
  const darkNames = new Set([...darkBlock.matchAll(/(--phx-[a-z0-9-]+)\s*:/g)].map((m) => m[1]));
  const rootBlock = tokens.slice(tokens.indexOf(":root {"), tokens.indexOf("\n.dark {"));
  const lines = [];
  for (const m of rootBlock.matchAll(/(--phx-[a-z0-9-]+)\s*:\s*([^;]+);/g)) {
    if (darkNames.has(m[1])) lines.push(`  ${m[1]}: ${m[2].trim().replace(/\s+/g, " ")};`);
  }
  return lines;
}

// ---------------------------------------------------------------- the stylesheet

export function buildPortalDarkCss(root) {
  const palette = readLightPalette(root);
  const families = paletteFamilies(palette);
  const tokens = scanClassTokens(root);
  const out = [];
  const skipped = [];
  const push = (token, body) => {
    const rule = ruleFor(token, body);
    if (rule) out.push(rule);
    else skipped.push(token);
  };

  const darkVars = [];
  const lightVars = [];
  for (const family of families) {
    for (const step of STEPS) {
      const light = palette.get(`${family}-${step}`);
      if (!light) continue;
      darkVars.push(`  --color-${family}-${step}: ${darkValue(family, step, palette)};`);
      lightVars.push(`  --color-${family}-${step}: ${light};`);
    }
  }

  // Inside a band that was dark in light mode too (the calendar's weekday row), the light palette's mid
  // greys are slate-blue at 3:1 on black. They read as plain, readable greys there instead; the deep
  // steps (700 up) stay light-mode's, because on a dark band they are its lines and fills.
  // A WHITE control inside such a band (Weekly Stock's Export button) turns dark with the rest of the
  // page, so it takes the dark greys back: its slate-900 words would otherwise be black on black.
  const bandGreys = [];
  for (const family of NEUTRALS) for (const [step, value] of Object.entries(BAND_GREY)) if (palette.has(`${family}-${step}`)) bandGreys.push(`  --color-${family}-${step}: ${value};`);
  // The same band's orange words (a table head's "Medical rep" in orange-700) were brown at 3.7:1; they
  // take the orange the rest of the page writes in. Every orange FILL in dark mode is set by its own rule.
  for (const step of [600, 700, 800]) bandGreys.push(`  --color-orange-${step}: ${FEATHERS.orange.word};`);
  // Its bright green, amber, red and blue words (a top rep's 106.6%) are the feathers' words. Fills are named
  // class by class below, so only words and lines read these.
  for (const family of families) {
    if (NEUTRALS.includes(family) || family === "orange" || !FEATHERS[family]) continue;
    for (const step of [300, 400]) if (palette.has(`${family}-${step}`)) bandGreys.push(`  --color-${family}-${step}: ${FEATHERS[family].word ?? NEUTRAL_DARK[600]};`);
  }

  // Restore: an element with a strong fill gets the light palette back, for itself and its contents.
  const restore = [];
  for (const family of families) {
    const steps = NEUTRALS.includes(family) ? STRONG_FILL.neutral : STRONG_FILL.hue;
    for (const step of steps) if (palette.has(`${family}-${step}`)) restore.push(`.bg-${family}-${step}`);
  }
  // A bright feather (gold, sand, taupe) is a LIGHT ground: what is written inside it takes the light page's
  // dark ink back. Its white words are turned dark by portal-dark-design.css.
  for (const family of families) {
    if (NEUTRALS.includes(family) || ["orange", "red", "rose"].includes(family)) continue;
    for (const step of [400, 500]) if (palette.has(`${family}-${step}`)) restore.push(`.bg-${family}-${step}`);
  }
  restore.push(".bg-black", ".from-slate-950", ".from-slate-900", ".employee-portal-shell thead th");

  // The scan.
  const hexTokens = [];
  for (const token of tokens) {
    const base = token.split(":").pop();
    let m;
    if ((m = base.match(/^(bg|from|via|to|ring|border)-white(?:\/(\d+))?$/))) {
      const alpha = m[2] ? Number(m[2]) : 100;
      if (m[1] === "bg" && alpha >= 50) push(token, `background-color: ${withAlpha(`var(--phx-surface, ${DARK.surface})`, alpha)};`);
      else if (["from", "via", "to"].includes(m[1])) {
        const v = withAlpha(DARK.surface, alpha);
        const prop = { from: "--tw-gradient-from", via: "--tw-gradient-via", to: "--tw-gradient-to" }[m[1]];
        push(token, `${prop}: ${v};`);
      } else if (m[1] === "ring" && alpha >= 40) push(token, `--tw-ring-color: ${DARK.line};`);
      else if (m[1] === "border" && alpha >= 40) push(token, `border-color: ${DARK.line};`);
      continue;
    }
    if ((m = base.match(DARK_NEUTRAL_FILL))) {
      // A dark band, scrim or gradient stays dark: the NEUTRAL twin of its light value (no navy cast),
      // at its own alpha. Its contents keep their light colours through the restore block.
      const v = withAlpha(neutralTwin(palette.get(`${m[2]}-${m[3]}`)), m[4] ? Number(m[4]) : 100);
      const prop = { bg: "background-color", from: "--tw-gradient-from", via: "--tw-gradient-via", to: "--tw-gradient-to" }[m[1]];
      push(token, `${prop}: ${v};`);
      continue;
    }
    if (base === "text-black") {
      push(token, `color: ${DARK.ink};`);
      continue;
    }
    if ((m = base.match(/^bg-orange-(500|600|700|800|900)(?:\/(\d+))?$/))) {
      // In dark every orange fill (a button, a call-to-action block, a progress bar) is the one accent, and
      // a hover is a step lighter, never darker.
      push(token, `background-color: ${withAlpha(token.includes("hover:") ? BRAND_ORANGE_HOVER : BRAND_ORANGE, m[2] ? Number(m[2]) : 100)};`);
      continue;
    }
    if ((m = base.match(/^bg-([a-z]+)-(400|500|600|700|800|900|950)(?:\/(\d+))?$/)) && m[1] !== "orange" && FEATHERS[m[1]] && palette.has(`${m[1]}-${m[2]}`)) {
      // A coloured fill is its feather: the bright one for a bar or a dot (400, 500), the deep one where
      // white words sit on it (600 up). A hover is a step lighter.
      const feather = FEATHERS[m[1]][Number(m[2]) <= 500 ? "fill" : "deep"];
      push(token, `background-color: ${withAlpha(token.includes("hover:") ? mixHex(feather, WING.cream, 0.12) : feather, m[3] ? Number(m[3]) : 100)};`);
      continue;
    }
    if ((m = base.match(/^border(?:-([trblxy]))?-([a-z]+)-(300|400|500|600|700)(?:\/(\d+))?$/)) && !NEUTRALS.includes(m[2]) && !STATUS_HUES.includes(m[2]) && palette.has(`${m[2]}-${m[3]}`)) {
      // A decorative hue's edge (a blue top rule on one card of four) is a plain line: orange is the accent.
      const prop = { t: "border-top-color", r: "border-right-color", b: "border-bottom-color", l: "border-left-color", x: "border-inline-color", y: "border-block-color" }[m[1]] ?? "border-color";
      push(token, `${prop}: ${DARK.lineStrong};`);
      continue;
    }
    if ((m = base.match(/^border(?:-([trblxy]))?-([a-z]+)-(600|700|800)(?:\/(\d+))?$/)) && STATUS_HUES.includes(m[2]) && palette.has(`${m[2]}-${m[3]}`)) {
      // The edge of a filled button (border-emerald-600 bg-emerald-600) sits on an element that has the light
      // palette back, so it is named here: its feather, a shade brighter than the fill it frames.
      const prop = { t: "border-top-color", r: "border-right-color", b: "border-bottom-color", l: "border-left-color", x: "border-inline-color", y: "border-block-color" }[m[1]] ?? "border-color";
      push(token, `${prop}: ${withAlpha(FEATHERS[m[2]].fill, m[4] ? Number(m[4]) : 100)};`);
      continue;
    }
    if ((m = base.match(/^shadow-([a-z]+)-\d{2,3}(?:\/\d+)?$/)) && !NEUTRALS.includes(m[1])) {
      push(token, "--tw-shadow-color: transparent;");
      continue;
    }
    if ((m = base.match(/^(bg|text|border)-\[(#[0-9a-fA-F]{3,8})\](?:\/(\d+))?$/))) {
      const c = parseColor(m[2]);
      const alpha = m[3] ? Number(m[3]) : 100;
      const lum = luminance(c);
      if (m[1] === "bg" && lum >= 0.75 && alpha >= 50) push(token, `background-color: ${withAlpha(lum >= 0.95 ? DARK.surface : DARK.surface2, alpha)};`);
      // Any other solid hex fill (a navy band, a brand-orange button, the WhatsApp green) is restored,
      // so what is written on it keeps the colour it was designed with.
      else if (m[1] === "bg" && token === base && alpha === 100) {
        hexTokens.push(`.${escapeClass(base)}`);
        // A near-black fill (a rail, a band, a drawer) loses its navy cast like the grey bands above.
        if (lum < 0.03) push(token, `background-color: ${neutralTwin(m[2])};`);
        // A brand orange hex fill (#f05a1a, #c2410c) is the one accent, as for bg-orange-700.
        else if (isDeepOrange(c)) push(token, `background-color: ${BRAND_ORANGE};`);
        else if (featherOf(m[2], "deep")) push(token, `background-color: ${lum > 0.2 ? featherOf(m[2], "fill") : featherOf(m[2], "deep")};`);
      } else if (m[1] === "bg" && alpha === 100 && isDeepOrange(c)) {
        push(token, `background-color: ${token.includes("hover:") ? BRAND_ORANGE_HOVER : BRAND_ORANGE};`);
      }
      else if (m[1] === "text" && lum < 0.06) push(token, `color: ${DARK.ink};`);
      // A mid-dark hex word (#c2410c, #0879b8) reads like a palette class: its feather's word, or the ink.
      else if (m[1] === "text" && lum < 0.6 && contrast(c, parseColor(DARK.surface)) < 6.5) {
        const up = lift(m[2], 7);
        push(token, `color: ${withAlpha(featherOf(m[2], "word") ?? (hueFamily(m[2]) ? NEUTRAL_DARK[600] : neutralTwin(up)), alpha)};`);
      }
      else if (m[1] === "border" && isDeepOrange(c)) push(token, `border-color: ${withAlpha(BRAND_ORANGE, alpha)};`);
      else if (m[1] === "border" && lum >= 0.7) push(token, `border-color: ${DARK.line};`);
      continue;
    }
    if ((m = base.match(/^bg-\[((?:linear|radial|conic)-gradient\(.+\))\]$/))) {
      const css = m[1].replace(/_/g, " ");
      const stops = [...css.matchAll(/#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)|\bwhite\b/g)].map((s) => s[0]);
      const colours = stops.map(parseColor).filter(Boolean);
      if (colours.length === 0) continue;
      const light = colours.filter((c) => luminance(c) >= 0.6 && c.a >= 0.05);
      if (light.length === 0) {
        // A band drawn DARK in light mode (the calendar's navy month header, a brown hero, a black
        // card) stays dark, but FLAT and NEUTRAL: navy and brown casts and an orange radial wash read
        // as a second and third accent on black. A RADIAL orange wash with no ground (a halo behind a
        // badge) is removed; a faint LINEAR one is a fading hairline and stays.
        // A gradient of strong colour (an orange bar, a red-to-rose rule) is a drawing and is kept.
        const dark = colours.filter((c) => c.a >= 0.5 && luminance(c) < 0.05);
        const rest = colours.filter((c) => !(c.a >= 0.5 && luminance(c) < 0.05) && !isGlowStop(c) && c.a >= 0.05);
        if (rest.length > 0) continue;
        if (dark.length > 0) push(token, `background-image: none; background-color: ${DARK.surface2};`);
        else if (css.startsWith("radial-gradient")) push(token, "background-image: none;");
        continue;
      }
      const rewritten = css.replace(/#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)|\bwhite\b/g, (s) => darkenStop(s));
      push(token, `background-image: ${rewritten};`);
      continue;
    }
    if ((m = base.match(/^shadow-\[(.+)\]$/))) {
      // A white inner highlight, or a COLOURED shadow — the orange halo under a button is a glow on
      // black, and a glow is never part of this design. A plain dark shadow is left: on black it is gone.
      const colours = [...m[1].matchAll(/#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)|\bwhite\b/g)].map((s) => parseColor(s[0].replace(/_/g, " "))).filter(Boolean);
      const glows = colours.some((c) => c.a > 0.05 && (luminance(c) > 0.3 || Math.max(c.r, c.g, c.b) - Math.min(c.r, c.g, c.b) > 40));
      if (glows) push(token, "--tw-shadow: 0 0 #0000;");
      continue;
    }
  }

  // Drawings: the fill= and stroke= colours an SVG map or chart carries as attributes, which no class reaches.
  const drawing = { fill: new Map(), stroke: new Map(), text: new Map() };
  for (const hex of scanHexLiterals(root)) {
    const shape = drawingColour(hex, "shape");
    const word = drawingColour(hex, "text");
    if (shape) {
      drawing.fill.set(shape, [...(drawing.fill.get(shape) ?? []), hex]);
      drawing.stroke.set(shape, [...(drawing.stroke.get(shape) ?? []), hex]);
    }
    if (word) drawing.text.set(word, [...(drawing.text.get(word) ?? []), hex]);
  }
  const drawingRules = [];
  for (const [value, hexes] of drawing.fill) drawingRules.push(`  ${SCOPE} :is(${hexes.map((h) => `[fill="${h}" i]`).join(", ")}):not(text, tspan)${NOT_ISLAND} { fill: ${value}; }`);
  for (const [value, hexes] of drawing.stroke) drawingRules.push(`  ${SCOPE} :is(${hexes.map((h) => `[stroke="${h}" i]`).join(", ")})${NOT_ISLAND} { stroke: ${value}; }`);
  for (const [value, hexes] of drawing.text) drawingRules.push(`  ${SCOPE} :is(${hexes.map((h) => `text[fill="${h}" i], tspan[fill="${h}" i]`).join(", ")})${NOT_ISLAND} { fill: ${value}; }`);

  // Inline accents: a card that paints its own top rule and icon chip from a colour in its props
  // (Weekly Sales' four KPI cards: orange, sky, green, violet). The browser writes such a style as
  // rgb(r, g, b) after a client render and as the source wrote it (#0EA5E9, #0EA5E91A) after a server
  // render, so the attribute is matched in both forms. A thin rule in a decorative hue takes the
  // orange; its tinted icon chip (the same hue at a low alpha) becomes a grey chip with an orange
  // icon. A green or a red chip (New this closing, Stopped buying) keeps its meaning in its feather.
  // An EMPTY element filled inline with a vivid colour is a chart's swatch or bar, and turns
  // into the same feather the chart's own shapes do. A MAP's legend wears phx-light-island on each
  // swatch, because a map's pins keep their real colours.
  const inlineRules = [];
  const decorative = scanHexLiterals(root).filter((hex) => {
    const c = parseColor(hex);
    return c && !isMeaningHue(hex) && Math.max(c.r, c.g, c.b) - Math.min(c.r, c.g, c.b) >= 90;
  });
  if (decorative.length > 0) {
    const rgb = (hex) => { const c = parseColor(hex); return `${c.r}, ${c.g}, ${c.b}`; };
    const thin = ":is(.h-px, .h-0\\.5, .h-1, .h-\\[2px\\], .h-\\[3px\\], .w-px, .w-0\\.5, .w-1)";
    inlineRules.push(`  ${SCOPE} ${thin}:is(${decorative.flatMap((h) => [`[style*="background-color:${h}" i]`, `[style*="background-color: ${h}" i]`, `[style*="background-color: rgb(${rgb(h)})"]`]).join(", ")})${NOT_ISLAND}:not(.phx-honour-strip *) { background-color: ${BRAND_ORANGE_RULE} !important; }`);
    inlineRules.push(`  ${SCOPE} :is(${decorative.flatMap((h) => ["0", "1", "2", "3"].flatMap((d) => [`[style*="${h}${d}" i]`, ...(d === "3" ? [] : [`[style*="rgba(${rgb(h)}, 0.${d}"]`])])).join(", ")})${NOT_ISLAND}:not(.phx-honour-strip *) { background-color: ${DARK.surface2} !important; color: ${BRAND_ORANGE_RULE} !important; }`);
    const byFeather = (hexes, kind) => {
      const groups = new Map();
      for (const hex of hexes) {
        const feather = featherOf(hex, kind);
        if (feather) groups.set(feather, [...(groups.get(feather) ?? []), hex]);
      }
      return groups;
    };
    const onScreens = scanHexLiterals(root, { screensOnly: true });
    const vivid = onScreens.filter((hex) => {
      const c = parseColor(hex);
      return c && Math.max(c.r, c.g, c.b) - Math.min(c.r, c.g, c.b) >= 90;
    });
    const chips = vivid.filter((hex) => isMeaningHue(hex) && ["green", "red"].includes(hueFamily(hex)));
    for (const [feather, hexes] of byFeather(chips, "word")) inlineRules.push(`  ${SCOPE} :is(${hexes.flatMap((h) => ["0", "1", "2"].flatMap((d) => [`[style*="${h}${d}" i]`, `[style*="rgba(${rgb(h)}, 0.${d}"]`])).join(", ")})${NOT_ISLAND}:not(.phx-honour-strip *) { background-color: ${DARK.surface2} !important; color: ${feather} !important; }`);
    const drawn = vivid.filter((hex) => hueFamily(hex) !== "amber");
    for (const [feather, hexes] of byFeather(drawn, "shape")) inlineRules.push(`  ${SCOPE} :is(${hexes.flatMap(inlineGround).join(", ")}):empty${NOT_ISLAND}:not(.phx-honour-strip *) { background-color: ${feather} !important; }`);
    // A filled badge (a rank number) carries white words, so it takes the deep feather.
    const strong = vivid.filter((hex) => luminance(parseColor(hex)) < 0.6 && ["green", "teal", "blue", "violet", "pink", "red"].includes(hueFamily(hex)));
    const badges = [...strong, ...vivid.filter((hex) => hueFamily(hex) === "orange" && luminance(parseColor(hex)) < 0.4)];
    for (const [feather, hexes] of byFeather(badges, "deep")) inlineRules.push(`  ${SCOPE} :is(${hexes.flatMap(inlineGround).join(", ")}):not(:empty)${NOT_ISLAND}:not(.phx-honour-strip *) { background-color: ${feather} !important; }`);
    // A word coloured inline (an achievement in green or red) on a ground that is not its own. The browser
    // writes "color:" first or after a semicolon, which is what keeps "background-color:" out of these.
    const words = new Map();
    for (const hex of strong) {
      const word = featherOf(hex, "word") ?? NEUTRAL_DARK[600];
      words.set(word, [...(words.get(word) ?? []), hex]);
    }
    for (const [word, hexes] of words) inlineRules.push(`  ${SCOPE} :is(${hexes.flatMap(inlineWord).join(", ")}):not([style*="background"])${NOT_ISLAND}:not(.phx-honour-strip *) { color: ${word} !important; }`);
    // A pale tinted tag (green "Reached the line", cream "points to go") is the raised ground with its feather's word.
    const tags = new Map();
    for (const hex of onScreens) {
      const family = luminance(parseColor(hex)) >= 0.75 ? hueFamily(hex, 12) : null;
      if (!family) continue;
      const word = (FEATHERS[{ teal: "green", pink: "red" }[family] ?? family] ?? {}).word ?? DARK.ink;
      tags.set(word, [...(tags.get(word) ?? []), hex]);
    }
    for (const [word, hexes] of tags) inlineRules.push(`  ${SCOPE} span:is(${hexes.flatMap(inlineGround).join(", ")})${NOT_ISLAND}:not(.phx-honour-strip *) { background-color: ${DARK.surface2} !important; color: ${word} !important; }`);
  }

  const header = `/* GENERATED by scripts/generate-portal-dark-palette.mjs from scripts/lib/portal-dark-palette.mjs —
   do not edit by hand; change the library and run the script. Why each part exists is written there.
   ${tokens.length} class tokens scanned; ${out.length} rules; ${skipped.length} variant(s) not modelled${skipped.length ? `: ${skipped.slice(0, 12).join(" ")}${skipped.length > 12 ? " …" : ""}` : ""}. */`;

  const restoreSelector = [...restore, ...hexTokens].map((s) => `${SCOPE} ${s}`).join(",\n");
  return `${header}

@media screen {
html.dark {
  color-scheme: dark;
${Object.entries(DARK_PHX_TOKENS).map(([k, v]) => `  ${k}: ${v};`).join("\n")}
${darkVars.join("\n")}
}

${restoreSelector},
${SCOPE} .phx-light-island {
${lightVars.join("\n")}
}

${restoreSelector} {
${bandGreys.join("\n")}
}

${[...restore, ...hexTokens].map((sel) => `${SCOPE} ${sel} .bg-white`).join(",\n")} {
${darkVars.filter((line) => NEUTRALS.some((n) => line.startsWith(`  --color-${n}-`))).join("\n")}
}

${SCOPE} .phx-light-island {
  color-scheme: light;
${lightPhxTokens(root).join("\n")}
}
}

/* A light block's own words are dark, below any text class it carries (the white tick on a legend's square). */
@layer base {
@media screen {
  ${SCOPE} .phx-light-island { color: #0f172a; }
}
}

@layer utilities {
@media screen {
${out.join("\n")}
${drawingRules.join("\n")}
${inlineRules.join("\n")}
  /* The page ground under the cards. Last, so it wins over the rewritten light gradient the shell root carries. */
  ${SCOPE} .employee-portal-shell { background-image: none; background-color: var(--phx-paper, ${DARK.paper}); }
}
}
`;
}
