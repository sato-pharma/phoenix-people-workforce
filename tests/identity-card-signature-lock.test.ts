import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

// DESIGN LOCK (owner) — the employee-portal identity banner MUST always render via
// PhoenixSignatureCard and must never be swapped for another component. This is one of the
// permanently-locked protected files, but until now the lock was PURELY behavioural: nothing
// turned a PR red if a session quietly swapped the render, so CI would stay green through the swap.
//
// This is that missing mechanical lock. It is a source pin (the component is a client-only
// dynamic import, so there is nothing to render in a plain node test) that fails the moment the
// banner stops rendering PhoenixSignatureCard, the import is removed, or the DESIGN LOCK notice is
// deleted.

function read(relativePath: string): string {
  return readFileSync(fileURLToPath(new URL(relativePath, import.meta.url)), "utf8");
}

const IDENTITY_CARD = read("../src/components/employee-portal/identity-card.tsx");
const SIGNATURE_CARD = read("../src/components/phoenix-signature-card/PhoenixSignatureCard.tsx");
const EMBER = read("../src/styles/portal-banner-ember.css");

export function runIdentityCardSignatureLockTests() {
  // ── The lock notice itself must survive ─────────────────────────────────────
  // The banner is a box-drawing comment, so "MUST use" and "PhoenixSignatureCard" sit on adjacent
  // lines separated by frame characters — assert presence, not adjacency.
  assert.ok(
    IDENTITY_CARD.includes("DESIGN LOCK")
      && IDENTITY_CARD.includes("MUST use")
      && IDENTITY_CARD.includes("PhoenixSignatureCard"),
    "identity-card.tsx must keep its DESIGN LOCK banner naming PhoenixSignatureCard as required",
  );

  // ── The component must be imported from the one canonical module ────────────
  assert.match(
    IDENTITY_CARD,
    /import\(["']@\/components\/phoenix-signature-card\/PhoenixSignatureCard["']\)/,
    "identity-card.tsx must import PhoenixSignatureCard from @/components/phoenix-signature-card/PhoenixSignatureCard",
  );

  // ── The banner must RENDER PhoenixSignatureCard as its root element ──────────
  // This is the assertion a component swap trips: change <PhoenixSignatureCard to any other
  // component in the return and this fails.
  assert.match(
    IDENTITY_CARD,
    /return\s*\(\s*<PhoenixSignatureCard[\s/>]/,
    "IdentityCard must render <PhoenixSignatureCard …/> as its root element — never another component",
  );

  // ── And PhoenixSignatureCard must still exist and export that name ───────────
  // Guards the other half of a swap: renaming or deleting the component would break the import
  // above at build time, but pinning the export keeps the failure legible here.
  assert.match(
    SIGNATURE_CARD,
    /export\s+function\s+PhoenixSignatureCard\b/,
    "PhoenixSignatureCard.tsx must still export a component named PhoenixSignatureCard",
  );

  // ── The orange line glows and a light runs along it (owner, 25 Dec 2026) ─────
  // On the phone's banner and on the wide one, over the line each already draws. The light is masked by
  // a picture of that same line, so the path in the pictures IS the path in the component: a wave changed
  // in one place only would leave a glow floating off the line.
  assert.equal(SIGNATURE_CARD.split("<EmberLine phone />").length - 1, 1, "the phone's banner keeps the glow on its orange line");
  assert.equal(SIGNATURE_CARD.split("<EmberLine />").length - 1, 1, "the wide banner keeps the glow on its orange line");
  assert.match(read("../app/globals.css"), /@import "\.\.\/src\/styles\/portal-banner-ember\.css";/, "the glow's stylesheet is loaded");
  const waves = [...SIGNATURE_CARD.matchAll(/<path d="(M0 [^"]+)" fill="none" stroke="#f47b20"/g)].map((match) => match[1] ?? "");
  assert.equal(waves.length, 2, "the banner draws its orange line twice, once for a phone and once for a wide screen");
  const [phoneWave, wideWave] = waves;
  const pictures = [...EMBER.matchAll(/--phx-ember-([a-z-]+): url\("data:image\/svg\+xml,([^"]+)"\)/g)];
  assert.equal(pictures.length, 6, "the glow, the gold light and its bright thread, for each of the two sizes");
  for (const [, name = "", picture = ""] of pictures) {
    const wave = name.endsWith("-phone") ? phoneWave : wideWave;
    const drawn = [...decodeURIComponent(picture).matchAll(/ d='([^']+)'/g)].map((match) => match[1]);
    assert.ok(drawn.length > 0 && drawn.every((path) => path === wave), `--phx-ember-${name} follows another line than the banner's own (${wave})`);
  }
  // Reps keep this page open all day on a tablet: only what a browser moves without repainting may move.
  const frames = [...EMBER.matchAll(/@keyframes [\w-]+ \{([\s\S]*?)\n\}/g)].map((match) => match[1] ?? "").join("\n");
  const moved = new Set([...frames.matchAll(/^\s+([a-z-]+):/gm)].map((match) => match[1]));
  assert.deepEqual([...moved].sort(), ["opacity", "transform"], "the banner's glow moves or fades a painted layer, never a gradient, a filter, a size or an offset");
  const still = EMBER.slice(EMBER.indexOf("prefers-reduced-motion"));
  assert.equal(still.split("animation: none;").length - 1, 2, "someone who asked for less motion sees the line glow, still");

  // ── Discrimination: the render assertion must actually catch a swap ──────────
  // Simulated in a string copy so the protected file on disk is never touched. If the banner
  // rendered another component, the root-render regex must stop matching — otherwise the assertion
  // above is vacuous.
  const swapped = IDENTITY_CARD.replace(/<PhoenixSignatureCard/g, "<SomeOtherCard");
  assert.ok(
    !/return\s*\(\s*<PhoenixSignatureCard[\s/>]/.test(swapped),
    "detector sanity: a swapped render must fail the root-render check — the assertion is not vacuous",
  );
}
