import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import type { ThemePreference } from "../src/lib/theme/portal-theme.ts";

/**
 * The employee portal's dark theme (owner, 18 Dec 2026: "Build a dark theme" — the whole employee
 * portal, "follows phone + a switch", admin stays light).
 *
 *   1. WHEN it is on: Auto follows the device, Light and Dark override it, and nothing outside a
 *      portal screen ever goes dark — the rule, and the boot script that applies it before first paint.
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
  return { dark: classes.has("dark"), colorScheme: style.colorScheme };
}

export async function runPortalDarkThemeTests() {
  const theme = await import("../src/lib/theme/portal-theme.ts");
  const palette = await import("../scripts/lib/portal-dark-palette.mjs");

  // ------------------------------------------------------------------ 1. when it is on

  assert.equal(theme.parseThemePreference(null), "system", "nothing stored is Auto");
  assert.equal(theme.parseThemePreference("sepia"), "system", "an unknown value is Auto, never a crash");
  assert.equal(theme.parseThemePreference("dark"), "dark");
  assert.deepEqual([...theme.THEME_PREFERENCES], ["system", "light", "dark"], "the switch reads Auto · Light · Dark");

  const cases: Array<[ThemePreference, boolean, boolean, boolean]> = [
    // preference, device dark, portal showing → dark
    ["system", true, true, true],
    ["system", false, true, false],
    ["dark", false, true, true],
    ["light", true, true, false],
    ["dark", true, false, false],
    ["system", true, false, false],
  ];
  for (const [preference, systemDark, portalShowing, expected] of cases) {
    assert.equal(
      theme.isDarkApplied({ preference, systemDark, portalShowing }),
      expected,
      `${preference} on a ${systemDark ? "dark" : "light"} device, ${portalShowing ? "in the portal" : "outside it"} → ${expected ? "dark" : "light"}`,
    );
  }

  const boot = theme.PORTAL_THEME_BOOT_SCRIPT;
  assert.deepEqual(runBoot(boot, { stored: null, path: "/employee-portals/phoenix-crm", systemDark: true }), { dark: true, colorScheme: "dark" }, "Auto on a dark phone: dark before first paint");
  assert.deepEqual(runBoot(boot, { stored: "dark", path: "/employee-portals", systemDark: false }), { dark: true, colorScheme: "dark" }, "Dark chosen: dark on the portal home");
  assert.equal(runBoot(boot, { stored: "light", path: "/employee-portals", systemDark: true }).dark, false, "Light chosen beats a dark phone");
  assert.equal(runBoot(boot, { stored: "dark", path: "/admin/employees", systemDark: true }).dark, false, "an admin page never goes dark, whatever was chosen");
  assert.equal(runBoot(boot, { stored: "dark", path: "/employee-portals-old", systemDark: true }).dark, false, "a path that only STARTS with the prefix is not the portal");
  assert.equal(runBoot(boot, { stored: "dark", path: "/employee-portals", systemDark: true, storageThrows: true }).dark, false, "blocked storage leaves the page light instead of breaking it");

  const layout = readFileSync("app/layout.tsx", "utf8");
  assert.match(layout, /dangerouslySetInnerHTML=\{\{ __html: PORTAL_THEME_BOOT_SCRIPT \}\}/, "the root layout runs the boot script");
  const chrome = readFileSync("src/components/employee-portal/employee-portal-layout.tsx", "utf8");
  assert.match(chrome, /usePortalThemeScope\(\);/, "the portal shell registers itself, so dark applies only while it is mounted");
  assert.match(chrome, /<PortalThemeSwitch \/>/, "the switch is in the portal's account menu");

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
  // Orange is the only accent: a decorative hue's text turns to the neutral ink.
  for (const family of ["blue", "indigo", "violet", "sky"]) {
    assert.equal(palette.darkValue(family, 700, light), palette.NEUTRAL_DARK[700], `text-${family}-700 turns to the neutral ink`);
  }
  assert.notEqual(palette.darkValue("emerald", 700, light), palette.NEUTRAL_DARK[700], "a status hue keeps its colour");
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

  // ------------------------------------------------------------------ 3. what it must not touch

  const restoreBlock = committed.slice(committed.indexOf("}\n\n") + 3, committed.indexOf(":where(html.dark) .phx-light-island {\n  --color"));
  for (const band of [".bg-slate-900", ".bg-slate-950", ".bg-orange-600", ".bg-emerald-700", ".bg-black", ".employee-portal-shell thead th"]) {
    assert.ok(restoreBlock.includes(`:where(html.dark) ${band},`) || restoreBlock.includes(`:where(html.dark) ${band}\n`), `${band} gets its light colours back, so white text on it stays legible`);
  }
  assert.ok(!/:where\(html\.dark\) \.bg-slate-(50|100|200),/.test(restoreBlock), "a light panel is NOT restored — it turns dark");
  assert.match(
    readFileSync("src/components/employee-portal/rep-honour-strip.tsx", "utf8"),
    /className="phx-light-island /,
    "his honour strip stays exactly as he sent it",
  );

  const utilities = committed.slice(committed.indexOf("@layer utilities {"));
  const rules = utilities.split("\n").filter((line) => line.includes("{ ") && line.includes(":where(html.dark)"));
  assert.ok(rules.length > 100, `the overrides were generated (${rules.length})`);
  const island = ":not(:where(.phx-light-island, .phx-light-island *))";
  for (const rule of rules) {
    assert.match(
      rule.trim().replace(island, ""),
      /^:where\(html\.dark\) (?::where\(\.group\):hover )?\.(?:\\.|[^\s\\:.,])+(?::[a-z-]+(?:\([a-z]+\))?)? \{/,
      `an override keeps the shadowed class's own specificity — one class, the scope in :where(): ${rule.trim().slice(0, 120)}`,
    );
  }
  assert.ok(
    utilities.includes(":where(html.dark) .bg-white:not(:where(.phx-light-island, .phx-light-island *)) { background-color: var(--phx-surface"),
    "a white card turns into the dark surface",
  );
  assert.ok(!/\.text-white(?:\\\/\d+)?(?::hover)?:not/.test(utilities), "white text is never remapped — it is written on the bands that keep their colours");
}
