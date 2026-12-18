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
  paper: "#08080a",
  surface: "#131316",
  surface2: "#1b1b1f",
  ink: "#ffffff",
  line: "#303036",
};

/** The --phx- tokens the portal's components read, set to the same strong grounds. */
export const DARK_PHX_TOKENS = {
  "--phx-paper": DARK.paper,
  "--phx-paper-2": "#0e0e11",
  "--phx-surface": DARK.surface,
  "--phx-surface-2": DARK.surface2,
  "--phx-ink": DARK.ink,
  "--phx-ink-2": "#dcdce0",
  "--phx-ink-soft": "#b4b4bb",
  "--phx-ink-faint": "#8e8e96",
  "--phx-line": DARK.line,
  "--phx-line-strong": "#4a4a52",
  "--phx-accent": "#fb8534",
  "--phx-accent-soft": DARK.surface2,
  "--phx-accent-line": "#fb8534",
  "--phx-ok-bg": DARK.surface2,
  "--phx-warn-bg": DARK.surface2,
  "--phx-danger-bg": DARK.surface2,
  "--phx-info-bg": DARK.surface2,
};

// Tailwind 4.2 added mauve, olive, mist and taupe — greys too, so they turn over with the rest.
export const NEUTRALS = ["slate", "gray", "zinc", "neutral", "stone", "mauve", "olive", "mist", "taupe"];
/** The grey ramp turned over onto the dark grounds: 50-300 are panels and lines, 400 up is text — neutral, no cast. */
export const NEUTRAL_DARK = {
  50: DARK.surface2,
  100: "#222227",
  200: DARK.line,
  300: "#4a4a52",
  400: "#a8a8b0",
  500: "#c4c4cb",
  600: "#dcdce0",
  700: "#ececef",
  800: "#f6f6f7",
  900: "#ffffff",
  950: "#ffffff",
};

/**
 * The hues that carry a MEANING (done, late, refused, money) keep their colour as bright text; every
 * other hue is decoration, and its text turns white so orange stays the only accent. Fills from 400
 * up keep their own hue everywhere (chart bars, dots, filled buttons).
 */
export const STATUS_HUES = ["red", "rose", "orange", "amber", "yellow", "green", "emerald"];
const STEPS = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950];
/** Steps whose FILL is strong enough to carry white text — such an element is restored. */
const STRONG_FILL = { neutral: [600, 700, 800, 900, 950], hue: [600, 700, 800, 900, 950] };

const SCOPE = ":where(html.dark)";
/** bg-/from-/via-/to- of a grey's 700-950, with an optional alpha: a dark band, scrim or gradient stop. */
const DARK_NEUTRAL_FILL = new RegExp(`^(bg|from|via|to)-(${NEUTRALS.join("|")})-(700|800|900|950)(?:/(\\d+))?$`);
const NOT_ISLAND = ":not(:where(.phx-light-island, .phx-light-island *))";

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
  const at = (s) => palette.get(`${family}-${s}`);
  // 50-300 are the pale panels, chips and hairlines: neutral, never a muddy tint of the hue.
  if (step <= 300) return NEUTRAL_DARK[step];
  if (step === 400 || step === 500) return at(step);
  if (family === "orange") return { 600: at(400), 700: at(400), 800: at(300), 900: at(200), 950: at(100) }[step];
  if (STATUS_HUES.includes(family)) return { 600: at(300), 700: at(300), 800: at(200), 900: at(100), 950: at(50) }[step];
  return NEUTRAL_DARK[step];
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
  const token = /(?<![\w\-[:/#.])((?:[a-z0-9-]+:)*)(bg|text|border|ring|from|via|to|shadow)-([a-zA-Z0-9/[\]#(),.%_-]+)/g;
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
function ruleFor(token, body) {
  const parts = token.split(":");
  const name = escapeClass(token);
  let selector = `${SCOPE} .${name}${NOT_ISLAND}`;
  const media = [];
  for (const prefix of parts.slice(0, -1)) {
    if (BREAKPOINTS[prefix]) media.push(`(width >= ${BREAKPOINTS[prefix]})`);
    else if (prefix === "hover") {
      selector = `${SCOPE} .${name}:hover${NOT_ISLAND}`;
      media.push("(hover: hover)");
    } else if (prefix === "group-hover") {
      selector = `${SCOPE} :where(.group):hover .${name}${NOT_ISLAND}`;
      media.push("(hover: hover)");
    } else if (PSEUDO[prefix]) selector = `${SCOPE} .${name}${PSEUDO[prefix]}${NOT_ISLAND}`;
    else return null;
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

/** A light colour as a quiet dark tint of itself; a translucent white as nothing. */
function darkenStop(text) {
  const c = parseColor(text);
  if (!c) return text;
  if (luminance(c) < 0.6) return text;
  if (c.a < 0.95) return "transparent";
  return luminance(c) >= 0.95 ? DARK.surface : DARK.surface2;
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

  // Restore: an element with a strong fill gets the light palette back, for itself and its contents.
  const restore = [];
  for (const family of families) {
    const steps = NEUTRALS.includes(family) ? STRONG_FILL.neutral : STRONG_FILL.hue;
    for (const step of steps) if (palette.has(`${family}-${step}`)) restore.push(`.bg-${family}-${step}`);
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
      }
      else if (m[1] === "text" && lum < 0.06) push(token, `color: ${DARK.ink};`);
      else if (m[1] === "border" && lum >= 0.7) push(token, `border-color: ${DARK.line};`);
      continue;
    }
    if ((m = base.match(/^bg-\[((?:linear|radial|conic)-gradient\(.+\))\]$/))) {
      const css = m[1].replace(/_/g, " ");
      const stops = [...css.matchAll(/#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)|\bwhite\b/g)].map((s) => s[0]);
      const colours = stops.map(parseColor).filter(Boolean);
      if (colours.length === 0) continue;
      const light = colours.filter((c) => luminance(c) >= 0.6 && c.a >= 0.05);
      if (light.length === 0) continue;
      const rewritten = css.replace(/#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)|\bwhite\b/g, (s) => darkenStop(s));
      push(token, `background-image: ${rewritten};`);
      continue;
    }
    if (/^shadow-\[.*(?:255,255,255|#fff\b|white)/i.test(base)) {
      push(token, "--tw-shadow: 0 0 #0000;");
      continue;
    }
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

${SCOPE} .phx-light-island {
  color-scheme: light;
${lightPhxTokens(root).join("\n")}
}
}

@layer utilities {
@media screen {
${out.join("\n")}
  /* The page ground under the cards. Last, so it wins over the rewritten light gradient the shell root carries. */
  ${SCOPE} .employee-portal-shell { background-image: none; background-color: var(--phx-paper, ${DARK.paper}); }
}
}
`;
}
