import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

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

const GLOBALS = readFileSync(fileURLToPath(new URL("../app/globals.css", import.meta.url)), "utf8");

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

  const roles: { name: string; on: Oklch; ground: string; color: Oklch }[] = [
    { name: "white text on orange-500", on: WHITE, ground: "an orange-500 fill", color: declared(block, "orange-500") },
    { name: "orange-600 text", on: pageGround, ground: "slate-100", color: declared(block, "orange-600") },
    { name: "emerald-600 text", on: pageGround, ground: "slate-100", color: declared(block, "emerald-600") },
    { name: "amber-600 text", on: pageGround, ground: "slate-100", color: declared(block, "amber-600") },
    { name: "slate-500 text", on: pageGround, ground: "slate-100", color: slate500 },
    // The employee portal keeps Tailwind's cool greys on its own ground, #f3f6fa.
    { name: "the portal's slate-500 text", on: parseOklch("oklch(97.2% 0.0062 255.5)", "portal ground"), ground: "the portal ground #f3f6fa", color: declared(block, "slate-500") },
  ];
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
