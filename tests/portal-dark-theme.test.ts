import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import type { ThemePreference } from "../src/lib/theme/portal-theme.ts";

/**
 * The employee portal's dark theme (owner, 18 Dec 2026: "Build a dark theme" — the whole employee
 * portal, admin stays light; later the same day "Default to Light" and "add a switch to change between
 * light and dark").
 *
 *   1. WHEN it is on: Light by default, Dark only after a press of the top-bar switch, never because the
 *      phone is dark, and nothing outside a portal screen ever goes dark — the rule, and the boot script
 *      that applies it before first paint.
 *   2. WHAT it paints: src/styles/portal-dark.css is generated from the code's own classes, so a stale
 *      copy is a failure, and every text shade it maps has to stay legible on the dark grounds.
 *   3. WHAT it must not touch: a dark band and a filled button get their light colours back, so the
 *      white written on them stays white; his honour strip stays exactly as he sent it; every
 *      override sits at the shadowed class's own specificity, so a hover colour still wins.
 *
 * The why of each rule: scripts/lib/portal-dark-palette.mjs and src/lib/theme/portal-theme.ts.
 */

const ROOT = process.cwd();

type BootWindow = { stored: string | null; path: string; systemDark: boolean; storageThrows?: boolean };

function runBoot(script: string, w: BootWindow) {
  const classes = new Set<string>();
  const style: Record<string, string> = {};
  const window = {
    location: { pathname: w.path },
    localStorage: {
      getItem: () => {
        if (w.storageThrows) throw new Error("SecurityError");
        return w.stored;
      },
    },
    matchMedia: () => ({ matches: w.systemDark }),
  };
  const document = { documentElement: { classList: { add: (c: string) => classes.add(c) }, style } };
  runInNewContext(script, { window, document });
  return { dark: classes.has("dark"), portal: classes.has("phx-portal"), colorScheme: style.colorScheme };
}

export async function runPortalDarkThemeTests() {
  const theme = await import("../src/lib/theme/portal-theme.ts");
  const palette = await import("../scripts/lib/portal-dark-palette.mjs");

  // ------------------------------------------------------------------ 1. when it is on

  // Light is the default (owner, 18 Dec 2026: "Default to Light"): only a stored "dark" is Dark.
  assert.equal(theme.parseThemePreference(null), "light", "nothing stored is Light");
  assert.equal(theme.parseThemePreference("system"), "light", "the retired Auto reads as Light, so nobody who had it is left dark");
  assert.equal(theme.parseThemePreference("sepia"), "light", "an unknown value is Light, never a crash");
  assert.equal(theme.parseThemePreference("dark"), "dark");
  assert.deepEqual([...theme.THEME_PREFERENCES], ["light", "dark"], "two choices, Light and Dark — no Auto");
  assert.equal(theme.toggledThemePreference("light"), "dark", "one press of the switch turns a light portal dark");
  assert.equal(theme.toggledThemePreference("dark"), "light", "and a dark one light");

  const cases: Array<[ThemePreference, boolean, boolean]> = [
    // preference, portal showing → dark
    ["dark", true, true],
    ["light", true, false],
    ["dark", false, false],
  ];
  for (const [preference, portalShowing, expected] of cases) {
    assert.equal(
      theme.isDarkApplied({ preference, portalShowing }),
      expected,
      `${preference}, ${portalShowing ? "in the portal" : "outside it"} → ${expected ? "dark" : "light"}`,
    );
  }

  const boot = theme.PORTAL_THEME_BOOT_SCRIPT;
  assert.equal(runBoot(boot, { stored: null, path: "/employee-portals/phoenix-crm", systemDark: true }).dark, false, "HEADLINE: a rep with a dark phone who never pressed the switch opens a LIGHT portal");
  assert.equal(runBoot(boot, { stored: "system", path: "/employee-portals", systemDark: true }).dark, false, "the retired Auto on a dark phone is light too");
  assert.deepEqual(runBoot(boot, { stored: "dark", path: "/employee-portals", systemDark: false }), { dark: true, portal: true, colorScheme: "dark" }, "Dark chosen: dark on the portal home before first paint");
  assert.equal(runBoot(boot, { stored: "light", path: "/employee-portals", systemDark: true }).dark, false, "Light chosen stays light");
  assert.equal(runBoot(boot, { stored: "dark", path: "/admin/employees", systemDark: true }).dark, false, "an admin page never goes dark, whatever was chosen");
  assert.equal(runBoot(boot, { stored: "dark", path: "/employee-portals-old", systemDark: true }).dark, false, "a path that only STARTS with the prefix is not the portal");
  assert.equal(runBoot(boot, { stored: "dark", path: "/employee-portals", systemDark: true, storageThrows: true }).dark, false, "blocked storage leaves the page light instead of breaking it");
  assert.equal(runBoot(boot, { stored: null, path: "/employee-portals/ranks", systemDark: false }).portal, true, "a portal page carries the portal's class before the first paint, so a gold tag never flashes green");
  assert.equal(runBoot(boot, { stored: null, path: "/employee-portals", systemDark: false, storageThrows: true }).portal, true, "blocked storage still leaves the light portal its colours");
  assert.equal(runBoot(boot, { stored: "dark", path: "/admin/employees", systemDark: false }).portal, false, "an admin page never carries it, so its green and yellow stay");
  assert.doesNotMatch(boot, /matchMedia/, "the boot script never asks the device's dark mode");

  const provider = readFileSync("src/components/layout/theme-provider.tsx", "utf8");
  assert.doesNotMatch(provider, /matchMedia|prefers-color-scheme/, "the theme never follows the phone's own dark mode");
  assert.match(provider, /classList\.toggle\(PORTAL_CLASS, portalShells > 0\)/, "the portal's class goes with the last portal shell, so an admin page opened from the portal keeps its own green");

  const layout = readFileSync("app/layout.tsx", "utf8");
  assert.match(layout, /dangerouslySetInnerHTML=\{\{ __html: PORTAL_THEME_BOOT_SCRIPT \}\}/, "the root layout runs the boot script");
  const chrome = readFileSync("src/components/employee-portal/employee-portal-layout.tsx", "utf8");
  assert.match(chrome, /usePortalThemeScope\(\);/, "the portal shell registers itself, so dark applies only while it is mounted");
  assert.match(
    chrome,
    /<DisplayScaleControl isAdminMode=\{false\} \/>\s*<PortalThemeSwitch \/>\s*<EmployeePortalInbox/,
    "the switch sits in the top bar's icon group, between zoom and the inbox (owner: \"add a switch to change between light and dark\")",
  );
  assert.equal(chrome.split("<PortalThemeSwitch />").length - 1, 1, "one switch, not a second copy in the account menu");
  const switchSource = readFileSync("src/components/employee-portal/portal-theme-switch.tsx", "utf8");
  assert.match(switchSource, /setPreference\(toggledThemePreference\(preference\)\)/, "one press flips Light and Dark");
  assert.match(switchSource, /aria-pressed=\{dark\}/, "a screen reader hears whether dark is on");
  assert.doesNotMatch(switchSource, /\brounded(?!-none)/, "square edges");

  // ------------------------------------------------------------------ 2. what it paints

  // A Windows checkout with core.autocrlf=true holds CRLF; the generator writes LF, and so does CI.
  const committed = readFileSync(palette.OUTPUT_FILE, "utf8").replace(/\r\n/g, "\n");
  assert.equal(
    committed,
    palette.buildPortalDarkCss(ROOT),
    `${palette.OUTPUT_FILE} is stale — run: node scripts/generate-portal-dark-palette.mjs`,
  );
  assert.match(readFileSync("app/globals.css", "utf8"), /@import "\.\.\/src\/styles\/portal-dark\.css";/, "globals.css imports the dark palette");

  // "Redo it, stronger" (owner, 18 Dec 2026, after "there's no contrast at all in dark mode"): every
  // text shade the portal uses reads 7:1 or better (WCAG AAA) on every dark ground it can sit on —
  // the page, the card and the pale-panel steps (two exceptions, named at the floor). Read through
  // the library's own darkValue(), so the test judges the colours the stylesheet really ships.
  const grounds = [
    [palette.DARK.paper, "page"],
    [palette.DARK.surface, "card"],
    [palette.NEUTRAL_DARK[50], "50 panel"],
    [palette.NEUTRAL_DARK[100], "100 panel"],
  ] as const;
  const light = palette.readLightPalette(ROOT);
  const families = palette.paletteFamilies(light);
  assert.ok(families.includes("orange") && families.includes("emerald") && families.includes("slate"), "the palette families were read from Tailwind");
  let judged = 0;
  for (const family of families) {
    for (const step of [400, 500, 600, 700, 800, 900, 950]) {
      if (!light.has(`${family}-${step}`)) continue;
      const isNeutral = palette.NEUTRALS.includes(family);
      if (!isNeutral && step < 600) continue; // a hue's 400 and 500 are fills (bars, dots), kept as they are
      // Two held lower on purpose: the faintest grey (6:1), and Phoenix orange as text (6.5:1) — any
      // lighter and it stops being the brand orange; it is still 7:1+ on the page and the card.
      const floor = isNeutral && step === 400 ? 6 : family === "orange" && step <= 700 ? 6.5 : 7;
      const text = palette.resolveDarkValue(palette.darkValue(family, step, light));
      for (const [ground, name] of grounds) {
        const ratio = palette.contrast(text, palette.parseColor(ground));
        assert.ok(ratio >= floor, `text-${family}-${step} reads ${ratio.toFixed(2)}:1 on the dark ${name} (needs ${floor})`);
        judged += 1;
      }
    }
  }
  assert.ok(judged > 400, `the contrast floors judged every family (${judged} pairs)`);
  // No muted tints: a pale hue panel (50-300) is a neutral step, never a colour mixed into the ground.
  for (const family of families) {
    for (const step of [50, 100, 200, 300] as const) {
      if (!light.has(`${family}-${step}`)) continue;
      assert.equal(palette.darkValue(family, step, light), palette.NEUTRAL_DARK[step], `bg-${family}-${step} is the neutral ${step} step, not a tint`);
    }
  }
  // A decorative hue's text turns to the ink.
  for (const family of ["blue", "indigo", "violet", "sky"]) {
    assert.equal(palette.darkValue(family, 700, light), palette.NEUTRAL_DARK[700], `text-${family}-700 turns to the neutral ink`);
  }
  assert.notEqual(palette.darkValue("emerald", 700, light), palette.NEUTRAL_DARK[700], "a status hue is written in its feather, not the ink");

  // THE WINGS' COLOURS (owner, 25 Dec 2026: "the black is good but the other colors are so noisy", then, over
  // his picture of the wings, "use these colors"). The grounds did not move; everything on them is one warm
  // family, measured off that picture. No yellow, green, blue or pink is left.
  assert.deepEqual(
    [palette.DARK.paper, palette.DARK.surface, palette.DARK.surface2],
    ["#0b0b0c", "#151517", "#1d1d20"],
    "the black he likes is untouched",
  );
  const channelsOf = (text: string): { r: number; g: number; b: number } => {
    const channels = palette.resolveDarkValue(text);
    assert.ok(channels, `${text} is a colour`);
    return channels;
  };
  const hueOf = (text: string) => {
    const { r, g, b } = channelsOf(text);
    const max = Math.max(r, g, b);
    const d = max - Math.min(r, g, b);
    return d < 14 ? null : ((max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60 + 360) % 360;
  };
  let warm = 0;
  for (const family of families) {
    for (const step of [400, 500, 600, 700, 800, 900, 950]) {
      if (!light.has(`${family}-${step}`)) continue;
      const hue = hueOf(palette.darkValue(family, step, light));
      assert.ok(hue === null || (hue >= 4 && hue <= 36), `text-${family}-${step} is one of the wings' colours, not a hue of its own (${hue})`);
      warm += 1;
    }
  }
  assert.ok(warm > 100, `every family was judged (${warm})`);
  const fillRule = /^\s*:where\(html\.dark\) \.bg-([a-z]+)-(400|500|600|700|800|900|950):not[^{]*\{ background-color: (#[0-9a-f]{6}); \}/;
  let fills = 0;
  for (const line of committed.split("\n")) {
    const [, family = "", step = "", value = ""] = fillRule.exec(line) ?? [];
    if (!family || palette.NEUTRALS.includes(family)) continue;
    const hue = hueOf(value);
    assert.ok(hue !== null && hue >= 4 && hue <= 36, `bg-${family}-${step} is one of the wings' colours: ${value}`);
    const words = Number(step) >= 600 || ["orange", "red", "rose", "indigo", "violet", "purple"].includes(family) ? "#ffffff" : palette.WING.night;
    const floor = Number(step) >= 600 ? 4.5 : 4;
    assert.ok(palette.contrast(palette.parseColor(value), palette.parseColor(words)) >= floor, `the words on bg-${family}-${step} read ${floor}:1 (${value} under ${words})`);
    fills += 1;
  }
  assert.ok(fills > 30, `the filled blocks were found and judged (${fills})`);
  // Every colour a rule writes, in the generated file and in the hand-made one, is a wings' colour or a grey:
  // nothing cold and nothing green is left on a dark page. A map is the one exception, and it is an island.
  const handMade = readFileSync("src/styles/portal-dark-design.css", "utf8");
  for (const [name, css] of [["the generated rules", committed.slice(committed.indexOf("@layer utilities"))], ["the hand-made rules", handMade]] as const) {
    let judged = 0;
    for (const body of css.matchAll(/\{([^{}]*)\}/g)) {
      for (const colour of (body[1] ?? "").matchAll(/: *(#[0-9a-f]{6})\b/gi)) {
        const written = colour[1] ?? "";
        const hue = hueOf(written);
        const { r, g, b } = channelsOf(written);
        judged += 1;
        assert.ok(hue === null || Math.max(r, g, b) - Math.min(r, g, b) < 28 || (hue >= 4 && hue <= 44), `${name} write only the wings' colours: ${written}`);
      }
    }
    assert.ok(judged > 20, `${name} were read (${judged})`);
  }
  // An inline colour is the wings' too: a chart's swatch and bar match the chart's own shapes, a rank badge takes
  // the deep feather under its white number, and a word is told apart from "background-color:".
  const lineWith = (...parts: string[]) => committed.split("\n").find((line) => parts.every((part) => line.includes(part))) ?? "";
  const violet = palette.featherOf("#8b5cf6", "shape");
  assert.ok(lineWith('[style*="background-color:#8b5cf6;" i]', ":empty:not").includes(`background-color: ${violet} !important`), "a violet swatch is the same feather as the violet series it names");
  assert.ok(lineWith('[style*="background-color:#10b981;" i]', ":not(:empty)").includes(`background-color: ${palette.featherOf("#10b981", "deep")} !important`), "a green rank badge is the deep feather");
  const greenWord = lineWith('[style^="color:#10b981" i]', '[style*="; color: rgb(16, 185, 129)"]');
  assert.ok(greenWord.includes(`color: ${palette.featherOf("#10b981", "word")} !important`) && greenWord.includes(':not([style*="background"])'), "a green word painted inline is the good feather's word");
  assert.equal(palette.featherOf("#25D366", "shape"), null, "WhatsApp's own green is a brand mark, never repainted");
  assert.notEqual(palette.featherOf("#0ea5e9", "shape"), palette.featherOf("#6d28d9", "shape"), "two hues of one chart stay two colours");
  assert.notEqual(palette.featherOf("#bae6fd", "shape"), palette.featherOf("#0369a1", "shape"), "and so do two shades of one hue");
  // The sidebar matches the page (owner, 18 Dec 2026: "the colour of the sidebar is not matching with
  // the colour of the desktop"): a navy rail, band or gradient stop turns into the neutral grey of its
  // own lightness, so nothing dark keeps a blue cast against the neutral ground.
  const greyFill = /\{ (?:background-color|--tw-gradient-(?:from|via|to)): (#[0-9a-f]{6})(?: [0-9]+%, transparent\))?;/;
  for (const [cls, label] of [
    [".bg-\\[\\#101a31\\]", "the sidebar rail"],
    [".bg-slate-900", "a slate-900 band"],
    [".from-slate-950", "a hero gradient's dark stop"],
  ] as const) {
    const line = committed.split("\n").find((l) => l.includes(`:where(html.dark) ${cls}:not(`) && /\{ (?:background-color|--tw-gradient)/.test(l));
    assert.ok(line, `${label} has a dark-mode fill rule`);
    const hex = line.match(greyFill)?.[1] ?? "";
    assert.ok(hex && hex.slice(1, 3) === hex.slice(3, 5) && hex.slice(3, 5) === hex.slice(5, 7), `${label} is a neutral grey in dark mode, not navy: ${line.trim().slice(0, 140)}`);
  }
  assert.equal(palette.neutralTwin("#101a31"), "#1b1b1b", "the navy rail keeps its lightness as a neutral grey");

  // The rebuild (owner, 18 Dec 2026: "its fucken awful … don't come back or accept any point if it is
  // less than 9.5 out of 10"): one Phoenix orange, flat grounds, no glows, no light plates on black.
  const darkRoot = committed.slice(committed.indexOf("html.dark {"), committed.indexOf("}\n", committed.indexOf("html.dark {")));
  for (const [token, value] of [
    ["--phx-accent", palette.BRAND_ORANGE],
    ["--phx-accent-hover", palette.BRAND_ORANGE_HOVER],
    ["--phx-accent-line", palette.BRAND_ORANGE],
    ["--phx-accent-ink", "#ffffff"],
    ["--phx-pale-on-dark", palette.BAND_GREY[400]],
  ] as const) {
    assert.ok(darkRoot.includes(`  ${token}: ${value};`), `dark mode sets ${token} to ${value}`);
  }
  assert.equal(palette.BRAND_ORANGE, "#ce4717", "the one accent is the wings' vermilion");
  assert.ok(
    committed.includes(":where(html.dark) .bg-orange-500:not(:where(.phx-light-island, .phx-light-island *)) { background-color: #ce4717; }"),
    "an orange filled button is the one accent, not Tailwind's",
  );
  assert.ok(
    /\.bg-\\\[linear-gradient\\\(135deg\\,\\#0F172A_0\\%[^\n]*\{ background-image: none; background-color: #1d1d20; \}/.test(committed),
    "a navy-to-brown hero gradient is a flat dark ground, not a coloured wash",
  );
  assert.ok(
    committed.includes(":where(html.dark) .\\[\\&\\>div\\]\\:from-white > div:not(:where(.phx-light-island, .phx-light-island *)) { --tw-gradient-from: #151517; }"),
    "a white gradient set on child cards ([&>div]:from-white) turns dark too",
  );
  const bandBlock = committed.slice(committed.indexOf("}\n\n", committed.indexOf(".phx-light-island {\n  --color")) + 3);
  assert.ok(bandBlock.startsWith(":where(html.dark)") && bandBlock.slice(0, bandBlock.indexOf("}")).includes(`--color-slate-400: ${palette.BAND_GREY[400]};`), "grey words on a kept band read in the band grey, not the light page's mid-grey");
  const sky = committed.split("\n").find((l) => l.includes('[style*="background-color: rgb(14, 165, 233)"]'));
  assert.ok(sky && sky.includes('[style*="background-color:#0ea5e9" i]') && sky.includes("{ background-color: #ec752e !important; }"), "a sky rule painted inline turns orange, in the server form (#0EA5E9) and the client form (rgb)");
  const chip = committed.split("\n").find((l) => l.includes('[style*="rgba(14, 165, 233, 0.1"]'));
  assert.ok(chip && chip.includes('[style*="#0ea5e91" i]') && chip.includes("{ background-color: #1d1d20 !important; color: #ec752e !important; }"), "a sky-tinted icon chip is a grey chip with an orange icon");

  const design = readFileSync("src/styles/portal-dark-design.css", "utf8").replace(/\r\n/g, "\n");
  assert.match(readFileSync("app/globals.css", "utf8"), /@import "\.\.\/src\/styles\/portal-dark-design\.css";/, "globals.css imports the design layer");
  assert.match(design, /\.text-slate-200, \.text-slate-300[^{]*\{\n\s*color: var\(--phx-ink-faint, #b39d91\);/, "the 200 and 300 greys as words read 6:1, not 1.6:1");
// "premium polish, make the lines grading, shaded script" (owner, 25 Dec 2026): an edge, a bar and the script
  // name are shaded from dark to bright. Lines and script only, and never a glow.
  assert.match(design, /\[style\*="linear-gradient"\]\n\s*\):not\(\.phx-honour-strip \*, \.phx-sigcard \*, nav \*, \[style\*="width"\]\) \{\n\s*background-color: transparent !important;\n\s*background-image: var\(--phx-line-edge\) !important;\n\s*box-shadow: none !important;/, "a thin decorative rule is the shaded edge, without a glow");
  assert.match(design, /\.phx-honour-strip > span\.h-\\\[3px\\\] \{[^}]*var\(--phx-line-band\)/, "his honour strip's two rules wear the wings in dark");
  for (const feather of ["gold", "sand", "vermilion", "crimson", "taupe"]) {
    assert.ok(design.includes(`linear-gradient(90deg, var(--phx-shade-${feather}))`), `a ${feather} progress bar is shaded along its length`);
    assert.ok(design.includes(`linear-gradient(0deg, var(--phx-shade-${feather}))`), `a ${feather} chart column is shaded from its foot`);
  }
  assert.match(design, /\[style\*="width"\]\[style\*="background-color"\]:empty[^{]*\{\n\s*background-image: linear-gradient\(90deg, rgba\(0, 0, 0, 0\.45\)/, "a bar that brings its colour inline is shaded too");
  assert.match(design, /\.phx-sigcard-name \{\n\s*color: #f8ece4 !important;/, "the script name has a plain cream to fall back on");
  assert.match(design, /@supports \(background-clip: text\)[\s\S]{0,240}\.phx-sigcard-name \{\n\s*background-image: linear-gradient\(/, "the script name is shaded where a browser can clip a ground to words, on the whole line so its last letter is not cut");
  assert.match(design, /svg \[filter\*="glow" i\] \{\n\s*filter: none !important;/, "a chart's SVG glow (the achievement ring, the sales line) is dropped on black");

  // ------------------------------------------------------------------ 3. what it must not touch

  const restoreBlock = committed.slice(committed.indexOf("}\n\n") + 3, committed.indexOf(":where(html.dark) .phx-light-island {\n  --color"));
  for (const band of [".bg-slate-900", ".bg-slate-950", ".bg-orange-600", ".bg-emerald-700", ".bg-black", ".employee-portal-shell thead th"]) {
    assert.ok(restoreBlock.includes(`:where(html.dark) ${band},`) || restoreBlock.includes(`:where(html.dark) ${band}\n`), `${band} gets its light colours back, so white text on it stays legible`);
  }
  assert.ok(!/:where\(html\.dark\) \.bg-slate-(50|100|200),/.test(restoreBlock), "a light panel is NOT restored — it turns dark");
  // His honour strip is drawn on the dark ground with its own layout and its brand-blue rules: the
  // strip carries its own scope class, and every rule that recolours an inline accent skips it.
  assert.match(
    readFileSync("src/components/employee-portal/rep-honour-strip.tsx", "utf8"),
    /className="phx-honour-strip /,
    "his honour strip carries the scope class the accent rules skip",
  );
  const inlineAccentRules = committed.split("\n").filter((l) => l.includes('[style*="background-color:#0ea5e9" i]') || l.includes('[style*="#0ea5e91" i]'));
  assert.equal(inlineAccentRules.length, 2, "a decorative inline accent has a thin-rule rule and a tinted-chip rule");
  // #22c55e1a is a pale chip with an icon in it, never the solid green: a solid rule names the hex to its end.
  for (const css of [committed, readFileSync("src/styles/portal-light.css", "utf8")]) {
    const solid = css.split("\n").filter((line) => line.includes('[style$="background-color:#22c55e" i]'));
    assert.ok(solid.length > 0, "the solid green painted inline has a rule");
    for (const rule of solid) {
      assert.ok(rule.includes('[style*="background-color:#22c55e;" i]') && !rule.includes('[style*="background-color:#22c55e" i]'), `a solid colour's rule never takes its tint: ${rule.trim().slice(0, 90)}`);
    }
  }
  for (const rule of inlineAccentRules) {
    assert.ok(rule.includes(":not(.phx-honour-strip *)"), `an inline accent rule never reaches his honour strip: ${rule.trim().slice(0, 80)}`);
  }

  assert.match(committed, /@layer base \{\n@media screen \{\n\s*:where\(html\.dark\) \.phx-light-island \{ color: #0f172a; \}/, "a light block's words are dark, and a text class on it still wins");
  const utilities = committed.slice(committed.indexOf("@layer utilities {"));
  // An inline style="" accent cannot be outranked by a class, so those few rules are !important on
  // purpose; every class override is not.
  const allRules = utilities.split("\n").filter((line) => line.includes("{ ") && line.includes(":where(html.dark)"));
  // A drawing's fill= / stroke= attribute has no specificity at all, so its rule is an attribute match;
  // a chart's words (text, tspan) get their own rule so a label never takes a shape's fill.
  const drawingRules = allRules.filter((line) => /\[(?:fill|stroke)="#/.test(line) && !line.includes("[style*="));
  assert.ok(drawingRules.length > 20, `the drawings' own colours were mapped (${drawingRules.length})`);
  assert.ok(drawingRules.some((l) => l.includes('[fill="#003366" i]') && l.includes(":not(text, tspan)")), "a navy shape in a drawing is remapped, and never its words");
  const rules = allRules.filter((line) => !line.includes("[style*=") && !drawingRules.includes(line));
  for (const rule of allRules.filter((line) => line.includes("[style*="))) {
    assert.ok(/!important; \}$/.test(rule.trim()), `an inline-style accent rule is !important: ${rule.trim().slice(0, 80)}`);
  }
  assert.ok(rules.length > 100, `the overrides were generated (${rules.length})`);
  const island = ":not(:where(.phx-light-island, .phx-light-island *))";
  for (const rule of rules) {
    assert.match(
      rule.trim().replace(island, ""),
      // `[&>div]:from-white` compiles to `.\[\&\>div\]\:from-white > div`, so the override carries the
      // same child or descendant element as Tailwind's own rule.
      /^:where\(html\.dark\) (?::where\(\.group\):hover )?\.(?:\\.|[^\s\\:.,])+(?::[a-z-]+(?:\([a-z]+\))?)?(?: (?:> )?[a-z]+[0-9]?)? \{/,
      `an override keeps the shadowed class's own specificity — one class, the scope in :where(): ${rule.trim().slice(0, 120)}`,
    );
  }
  assert.ok(
    utilities.includes(":where(html.dark) .bg-white:not(:where(.phx-light-island, .phx-light-island *)) { background-color: var(--phx-surface"),
    "a white card turns into the dark surface",
  );
  assert.ok(!/\.text-white(?:\\\/\d+)?(?::hover)?:not/.test(utilities), "white text is never remapped — it is written on the bands that keep their colours");

  // ------------------------------------------------------------------ 4. the light portal's gold and sand

  // Owner, 25 Dec 2026: "look in the light mode. Also the colors of the yellow, the green got me make as we made in the dark."
  const lightSide = await import("../scripts/lib/portal-light-palette.mjs");
  const lightCss = readFileSync(lightSide.LIGHT_OUTPUT_FILE, "utf8").replace(/\r\n/g, "\n");
  assert.equal(lightCss, lightSide.buildPortalLightCss(ROOT), `${lightSide.LIGHT_OUTPUT_FILE} is stale — run: node scripts/generate-portal-dark-palette.mjs`);
  assert.match(readFileSync("app/globals.css", "utf8"), /@import "\.\.\/src\/styles\/portal-light\.css";/, "globals.css imports it");
  for (const line of lightCss.split("\n").filter((text) => /^\s*(?::where\()?html/.test(text))) {
    assert.match(line, /html\.phx-portal:not\(\.dark\)/, `a light rule reaches only a light portal page: ${line.trim().slice(0, 90)}`);
  }
  const portalBlock = lightCss.slice(lightCss.indexOf("html.phx-portal:not(.dark) {"), lightCss.indexOf("/* A map and its legend"));
  for (const family of ["green", "emerald", "lime", "amber", "yellow", "teal"]) {
    for (const step of [50, 400, 600]) {
      const value = new RegExp(`--color-${family}-${step}: (#[0-9a-f]{6});`).exec(portalBlock)?.[1] ?? "";
      const hue = hueOf(value);
      // The palest step is almost white, so it may hold too little colour to have a hue at all.
      assert.ok(hue === null ? step === 50 : hue >= 4 && hue <= 36, `${family}-${step} is one of the wings' colours in light too: ${value}`);
    }
  }
  assert.doesNotMatch(portalBlock, /--color-(?:orange|red|rose|sky|blue|slate)-/, "only the green and the yellow change: the orange, the red and the navy are his light page");
  const on = (ink: string, ground: string) => palette.contrast(palette.parseColor(ink), palette.parseColor(ground));
  for (const [name, feather] of Object.entries(lightSide.LIGHT_FEATHERS)) {
    assert.ok(on(feather[600], "#ffffff") >= 4.5, `${name}: a word on white, and a white word on its button, read 4.5:1`);
    assert.ok(on(feather[600], feather[100]) >= 4.5 && on(feather[700], feather[200]) >= 4.5, `${name}: a word on its own pale tag reads 4.5:1`);
    assert.ok(on(feather[400], "#0f172a") >= 7, `${name}: the bright step is a word on the navy bands`);
  }
  const lightIsland = lightCss.slice(lightCss.indexOf(".phx-light-island {"), lightCss.indexOf("/* Bars and chart columns"));
  assert.ok(lightIsland.includes(`--color-emerald-500: ${light.get("emerald-500")};`), "a map and its legend keep the real green");
  assert.equal(lightSide.lightFeatherName("#25d366"), null, "WhatsApp's green is a brand mark in light too");
  assert.equal(lightSide.lightFeatherName("#d97706"), null, "My map's AM orange is not a yellow");
  assert.equal(lightSide.lightFeatherName("#f59e0b"), "sand", "a hard-coded yellow is");
}
