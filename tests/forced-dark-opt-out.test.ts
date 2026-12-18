import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { stripComments } from "./support/comment-strip.ts";

/**
 * A phone in dark mode never repaints the app (owner, 18 Dec 2026: "when a rep is using dark theme
 * the system looks very awful").
 *
 * The app has one look, light. No theme switch has existed since the cron dashboard's was retired
 * on 30 Aug 2026, and no rep ever had one. But Chrome on Android ("apply dark theme to sites") and
 * Samsung Internet's dark mode darken any page that does not forbid it, by inverting its colours.
 * In the 30 days to 18 Dec, 57 reps saved visits from Chrome on Android and 9 from Samsung
 * Internet. The ONLY thing that forbids it is the `only` keyword: `color-scheme: light` lets the
 * browser override the scheme, `only light` does not.
 *
 * It is said in three places, and each is load-bearing:
 *   1. the <meta name="color-scheme"> from the root layout's viewport (the browser reads it first);
 *   2. :root in app/globals.css (the first paint, before any script runs);
 *   3. ThemeProvider's inline style on <html>, because an inline color-scheme beats the stylesheet,
 *      so writing plain "light" there after hydration would quietly undo 1 and 2.
 */

function code(path: string): string {
  return stripComments(readFileSync(path, "utf8"));
}

export async function runForcedDarkOptOutTests() {
  const layout = code("app/layout.tsx");
  const viewport = layout.match(/export const viewport: Viewport = \{([\s\S]*?)\};/);
  assert.ok(viewport, "the root layout exports its viewport");
  assert.match(
    viewport[1],
    /colorScheme:\s*"only light"/,
    "the root viewport declares color-scheme only light, so Next emits the meta tag the browser reads before it darkens anything",
  );

  const css = code("app/globals.css");
  const rootDeclarations = [...css.matchAll(/:root\s*\{([^}]*)\}/g)].map((m) => m[1]).join("\n");
  assert.match(
    rootDeclarations,
    /color-scheme:\s*only light\s*;/,
    ":root carries color-scheme: only light, so the first paint is already protected",
  );
  assert.doesNotMatch(
    rootDeclarations,
    /color-scheme:\s*light\s*;/,
    "no :root block re-declares plain light, which would let a phone's dark mode back in",
  );

  // 3. ThemeProvider writes <html>'s scheme only through colorSchemeFor, which says "only light" for
  //    every light page — never the bare "light" that beats the stylesheet and lets the browser in.
  const provider = code("src/components/layout/theme-provider.tsx");
  const writes = [...provider.matchAll(/style\.colorScheme\s*=\s*([^;]+);/g)].map((m) => m[1].trim());
  assert.ok(writes.length > 0, "ThemeProvider writes the scheme on <html>");
  for (const value of writes) {
    assert.match(value, /^colorSchemeFor\(/, `ThemeProvider writes the scheme through colorSchemeFor (found: ${value})`);
  }
  const { colorSchemeFor } = await import("../src/lib/theme/portal-theme.ts");
  assert.equal(colorSchemeFor(false), "only light", "a light page is written as only light, never plain light");
  assert.equal(colorSchemeFor(true), "dark", "the portal's own dark theme declares dark, which the browser never darkens again");
}
