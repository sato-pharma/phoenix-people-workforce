import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { stripComments } from "./support/comment-strip.ts";
import { cachedIsDirectory, cachedReadFile, cachedReaddir } from "./support/source-corpus.ts";

// THE HOUSE ACCENTS PASS CONTRAST (owner, 15 Dec 2026: "darken the house colours to pass contrast").
//
// axe-core read 333 text pairs under WCAG AA (4.5:1) on the Rankings page: Tailwind's stock
// emerald-600, orange-600 and amber-600 as small text on the warm page ground, slate-500 on the same
// ground, and white on an orange-500 fill. app/globals.css now darkens those ramps in one `@theme`
// block (and slate-500 inside the admin-shell block). This test READS those values from the CSS and
// recomputes each ratio, so nothing here is a copied number that could drift from the file:
//   - each role clears 4.5:1 on the ground it is used on;
//   - each colour is inside sRGB, so no browser clips it into a different, lighter colour;
//   - each ramp still steps visibly darker (a hover shade must differ from the shade under it).

const TOKENS = readFileSync(fileURLToPath(new URL("../src/styles/tokens.css", import.meta.url)), "utf8");
const GLOBALS = readFileSync(fileURLToPath(new URL("../app/globals.css", import.meta.url)), "utf8");

const REPO_ROOT = fileURLToPath(new URL("..", import.meta.url));

function sourceFiles(directory: string): string[] {
  return cachedReaddir(directory).flatMap((entry) => {
    const full = path.join(directory, entry);
    if (cachedIsDirectory(full)) return sourceFiles(full);
    return /\.tsx?$/.test(entry) ? [full] : [];
  });
}

type Oklch = { l: number; c: number; h: number };

function parseOklch(value: string, name: string): Oklch {
  const m = value.match(/oklch\(\s*([0-9.]+)%\s+([0-9.]+)\s+([0-9.]+)\s*\)/);
  assert.ok(m, `${name} is not an oklch() literal: ${value}`);
  return { l: Number(m[1]) / 100, c: Number(m[2]), h: Number(m[3]) };
}

/** The one `@theme { … }` block that is not `@theme inline`. */
function accentBlock(): string {
  const at = GLOBALS.search(/@theme\s*\{/);
  assert.ok(at > 0, "app/globals.css has no plain @theme block — the darkened accents are gone");
  const close = GLOBALS.indexOf("}", at);
  return GLOBALS.slice(at, close);
}

function declared(block: string, name: string): Oklch {
  const m = block.match(new RegExp(`--color-${name}\\s*:\\s*([^;]+);`));
  assert.ok(m, `--color-${name} is not declared where this test expects it`);
  return parseOklch(m[1], name);
}

/** OKLCH -> linear sRGB (Björn Ottosson's matrices). */
function toLinearSrgb({ l, c, h }: Oklch): [number, number, number] {
  const a = c * Math.cos((h * Math.PI) / 180);
  const b = c * Math.sin((h * Math.PI) / 180);
  const l_ = l + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = l - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = l - 0.0894841775 * a - 1.291485548 * b;
  const [L, M, S] = [l_ ** 3, m_ ** 3, s_ ** 3];
  return [
    4.0767416621 * L - 3.3077115913 * M + 0.2309699292 * S,
    -1.2684380046 * L + 2.6097574011 * M - 0.3413193965 * S,
    -0.0041960863 * L - 0.7034186147 * M + 1.707614701 * S,
  ];
}

function luminance(color: Oklch): number {
  const [r, g, b] = toLinearSrgb(color).map((v) => Math.min(1, Math.max(0, v)));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function ratio(a: Oklch, b: Oklch): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const WHITE: Oklch = { l: 1, c: 0, h: 0 };

export function runHouseAccentContrastTests(): void {
  const block = accentBlock();
  const adminStart = GLOBALS.indexOf("html:has(.admin-shell):not(:has(.employee-portal-shell)) {");
  assert.ok(adminStart > 0, "the admin-shell palette block moved — this test reads slate from it");
  const admin = GLOBALS.slice(adminStart, GLOBALS.indexOf("}", adminStart));
  const pageGround = declared(admin, "slate-100"); // the admin page ground, #f6f4f0
  const slate500 = declared(admin, "slate-500");
  const slate400 = declared(admin, "slate-400");
  const portalGround = parseOklch("oklch(97.2% 0.0062 255.5)", "portal ground");

  const roles: { name: string; on: Oklch; ground: string; color: Oklch }[] = [
    { name: "white text on orange-500", on: WHITE, ground: "an orange-500 fill", color: declared(block, "orange-500") },
    { name: "orange-600 text", on: pageGround, ground: "slate-100", color: declared(block, "orange-600") },
    { name: "emerald-600 text", on: pageGround, ground: "slate-100", color: declared(block, "emerald-600") },
    { name: "amber-600 text", on: pageGround, ground: "slate-100", color: declared(block, "amber-600") },
    { name: "slate-500 text", on: pageGround, ground: "slate-100", color: slate500 },
    { name: "the pale slate-400 label", on: pageGround, ground: "slate-100", color: slate400 },
    // The employee portal keeps Tailwind's cool greys on its own ground, #f3f6fa.
    { name: "the portal's slate-500 text", on: portalGround, ground: "the portal ground #f3f6fa", color: declared(block, "slate-500") },
    { name: "the portal's pale slate-400 label", on: portalGround, ground: "the portal ground #f3f6fa", color: declared(block, "slate-400") },
  ];
  // The pale grey on a dark band keeps its old light value, in both shells (Needs You's section
  // heads are bg-slate-900, where the darkened slate-400 read 3.5:1).
  const darkRule = GLOBALS.match(/:is\(([^)]*)\)\s*\.text-slate-400\s*\{\s*color:\s*var\(--phx-pale-on-dark\);/);
  assert.ok(darkRule, "the rule that keeps the pale grey light on a dark band is gone");
  for (const ground of [".bg-slate-900", ".bg-slate-950", ".bg-black"]) {
    assert.ok(darkRule[1].includes(ground), `${ground} is no longer one of the dark grounds the pale grey stays light on`);
  }
  const rootPale = GLOBALS.match(/:root\s*\{\s*--phx-pale-on-dark:\s*([^;]+);/);
  assert.ok(rootPale, "the portal's --phx-pale-on-dark is not declared on :root");
  const adminPale = admin.match(/--phx-pale-on-dark:\s*([^;]+);/);
  assert.ok(adminPale, "the admin shell's --phx-pale-on-dark is not declared in its palette block");
  const adminDark = declared(admin, "slate-900");
  const portalDark = parseOklch("oklch(20.8% 0.042 265.755)", "Tailwind slate-900");
  for (const [name, pale, ground] of [
    ["admin", parseOklch(adminPale[1], "admin pale-on-dark"), adminDark],
    ["portal", parseOklch(rootPale[1], "portal pale-on-dark"), portalDark],
  ] as const) {
    const r = ratio(pale, ground);
    assert.ok(r >= 4.5, `the ${name} pale grey on slate-900 reads ${r.toFixed(2)}:1 — under 4.5:1`);
  }

  // The admin menu is bare black (#000000), which the rule above does not name. Its links read 4:1 and its
  // group names 3.3:1 from 15 to 24 Dec 2026, so a grey made for white paper is refused in that file.
  const menu = stripComments(readFileSync(fileURLToPath(new URL("../src/components/layout/sidebar.tsx", import.meta.url)), "utf8"));
  assert.deepEqual(
    menu.match(/(?<![\w:-])(?:placeholder:)?text-slate-(?:400|500|600|700)(?![\w/-])/g) ?? [],
    [],
    "the black admin menu uses text-[color:var(--phx-pale-on-dark)], never a grey darkened for white paper",
  );

  // The ink scale is the other half of the same words: faint ink sat at 2.6:1 on 637 labels and hints until
  // 24 Dec 2026. Read on white and on each page ground, in the shell that declares it.
  const inkRatios: Record<string, number> = {};
  for (const step of ["soft", "faint"]) {
    const warm = admin.match(new RegExp(`--phx-ink-${step}:\\s*([^;]+);`));
    assert.ok(warm, `the admin shell no longer declares --phx-ink-${step}`);
    const cool = TOKENS.match(new RegExp(`--phx-ink-${step}:\\s*#([0-9a-f]{6});`));
    assert.ok(cool, `src/styles/tokens.css no longer declares --phx-ink-${step} as a hex colour first`);
    const lit = [0, 2, 4].map((at) => {
      const v = parseInt(cool[1].slice(at, at + 2), 16) / 255;
      return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    const coolLight = 0.2126 * lit[0] + 0.7152 * lit[1] + 0.0722 * lit[2];
    inkRatios[`admin ${step} ink`] = ratio(parseOklch(warm[1], `admin ${step} ink`), pageGround);
    inkRatios[`portal ${step} ink`] = (luminance(portalGround) + 0.05) / (coolLight + 0.05);
  }
  for (const [name, r] of Object.entries(inkRatios)) assert.ok(r >= 4.5, `${name} reads ${r.toFixed(2)}:1 on its page ground — under 4.5:1`);
  assert.ok(inkRatios["admin soft ink"] - inkRatios["admin faint ink"] > 0.8 && inkRatios["portal soft ink"] - inkRatios["portal faint ink"] > 0.8, "the soft and the faint ink have drifted into one grey");

  // White words never sit on the bright brand orange (#f97316, 2.8:1): 103 buttons and counts wore it beside
  // 208 that wear the darkened one. The house button is bg-orange-600 (phxButtonAccentClassName).
  const bright: string[] = [];
  for (const root of ["app", "src"]) {
    for (const file of sourceFiles(path.join(REPO_ROOT, root))) {
      for (const [text] of cachedReadFile(file).matchAll(/(["'`])(?:(?!\1)[^\\\n])*\1/g)) {
        if (/(?<![\w:/-])bg-phx-accent(?![\w/-])/.test(text) && /(?<![\w:-])text-(?:white|phx-accent-ink)(?![\w/])/.test(text)) bright.push(`${path.relative(REPO_ROOT, file)}: ${text.slice(0, 90)}`);
      }
    }
  }
  assert.deepEqual(bright, [], "white words on bg-phx-accent read 2.8:1 — use bg-orange-600, hover bg-orange-700");

  // The faint grey and the muted grey must stay two greys, in both shells.
  assert.ok((slate400.l - slate500.l) * 100 >= 4, "admin slate-400 and slate-500 have drifted into one grey");
  assert.ok((declared(block, "slate-400").l - declared(block, "slate-500").l) * 100 >= 4, "the portal's slate-400 and slate-500 have drifted into one grey");
  for (const role of roles) {
    const r = ratio(role.color, role.on);
    assert.ok(
      r >= 4.5,
      `${role.name} reads ${r.toFixed(2)}:1 on ${role.ground} — under WCAG AA 4.5:1, which is what the owner had darkened`,
    );
  }

  for (const family of ["orange", "emerald", "amber"]) {
    const steps = [...block.matchAll(new RegExp(`--color-${family}-(\\d+)\\s*:\\s*([^;]+);`, "g"))].map(
      ([, step, value]) => ({ step, color: parseOklch(value, `${family}-${step}`) }),
    );
    assert.ok(steps.length >= 4, `${family}: expected its 600-900 steps in the @theme block, read ${steps.length}`);
    for (const { step, color } of steps) {
      const out = toLinearSrgb(color).some((v) => v < -0.001 || v > 1.001);
      assert.ok(!out, `${family}-${step} lies outside sRGB, so the browser clips it to a different colour than the one measured`);
    }
    for (let i = 1; i < steps.length; i += 1) {
      const gap = (steps[i - 1].color.l - steps[i].color.l) * 100;
      assert.ok(
        gap >= 4,
        `${family}-${steps[i].step} is only ${gap.toFixed(1)} lightness below ${family}-${steps[i - 1].step} — a hover shade would look the same as the one under it`,
      );
    }
  }
}
