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

  const surface = palette.parseColor(palette.DARK.surface);
  const paper = palette.parseColor(palette.DARK.paper);
  for (const [step, floor] of [[900, 7], [800, 7], [700, 7], [600, 4.5], [500, 4.5], [400, 4.5]] as const) {
    for (const [ground, name] of [[surface, "card"], [paper, "page"], [palette.parseColor(palette.NEUTRAL_DARK[50]), "slate-50 panel"]] as const) {
      const ratio = palette.contrast(palette.parseColor(palette.NEUTRAL_DARK[step]), ground);
      assert.ok(ratio >= floor, `text-slate-${step} reads ${ratio.toFixed(2)}:1 on the dark ${name} (needs ${floor})`);
    }
  }
  const light = palette.readLightPalette(ROOT);
  const hues = palette.paletteFamilies(light).filter((f: string) => !palette.NEUTRALS.includes(f));
  assert.ok(hues.includes("orange") && hues.includes("emerald"), "the hue families were read from Tailwind");
  for (const hue of hues) {
    const tint = palette.resolveDarkValue(`color-mix(in oklab, ${light.get(`${hue}-500`)} 13%, ${palette.DARK.surface})`);
    for (const [step, source] of [[600, 400], [700, 300], [800, 200], [900, 100]]) {
      const text = palette.parseColor(light.get(`${hue}-${source}`));
      for (const [ground, name] of [[surface, "card"], [tint, `${hue}-50 tint`]] as const) {
        const ratio = palette.contrast(text, ground);
        assert.ok(ratio >= 4.5, `text-${hue}-${step} reads ${ratio.toFixed(2)}:1 on the dark ${name}`);
      }
    }
  }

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
