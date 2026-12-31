import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

import { MAP_RTL_TEXT_PLUGIN_URL, SHAPER_RETRY_DELAY_MS, warmArabicShaper } from "@/lib/maps/rtl-text-plugin";
import { recommendResidence, type TerritoryBrick } from "@/lib/territory-management/service";

/**
 * ARABIC ON THE MAPS IS WRITTEN THE RIGHT WAY ROUND (owner, 15 Dec 2026: "Fix how the Arabic is written and
 * shown").
 *
 * 1. MapLibre draws Arabic tile labels letter by letter, left to right and unjoined ("القاهرة" read "ةرهاقلا")
 *    unless the right-to-left text plugin is loaded. The engine loads it once, from this origin, lazily.
 * 2. An Arabic brick name inside an English sentence is isolated (FSI … PDI, or <bdi> in JSX). Without it the
 *    browser reads the number after an Arabic name as Arabic and moves it: "النزهه — 12 km" printed the 12 on
 *    the wrong side, and the brackets round a runner-up name flipped.
 */

const FSI = "⁨";
const PDI = "⁩";

function brick(brickId: string, brickName: string, lat: number, lng: number): TerritoryBrick {
  return {
    areaCode: "A1",
    areaName: "Heliopolis",
    blockCode: "B1",
    brickId,
    brickName,
    confidence: { label: "Confirmed", percent: 100, verified: true },
    lat,
    lng,
    regionCode: "R1",
    regionName: "Cairo",
  };
}

export async function runMapArabicTextTests(): Promise<void> {
  // ── 1. The plugin: same origin, vendored with its licence, loaded lazily by the one engine ──────────
  assert.equal(MAP_RTL_TEXT_PLUGIN_URL, "/maplibre/mapbox-gl-rtl-text-0.3.0.js", "a same-origin path: the page policy allows no CDN script");
  const pluginFile = `public${MAP_RTL_TEXT_PLUGIN_URL}`;
  assert.ok(existsSync(pluginFile), "the plugin file is vendored under public/");
  assert.match(readFileSync(pluginFile, "utf8"), /registerRTLTextPlugin/, "it is the worker-registering build MapLibre 5 expects");
  assert.ok(existsSync("public/maplibre/mapbox-gl-rtl-text-LICENSE.md"), "its BSD-2 licence travels beside it");

  const engine = readFileSync("src/lib/maps/open-map.ts", "utf8");
  const loader = engine.slice(engine.indexOf("function loadMapLibre()"), engine.indexOf("function canDrawWebGl()"));
  assert.match(loader, /loadArabicShaping\(maplibre\)/, "every map load goes through the Arabic shaper");
  assert.match(engine, /setRTLTextPlugin\(MAP_RTL_TEXT_PLUGIN_URL, true\)/, "lazy: fetched only when a tile holds right-to-left text");
  assert.match(engine, /getRTLTextPluginStatus\(\) !== "unavailable"\) return/, "set once: a second call throws in MapLibre");

  // ── 1b. One retry on a slow line (19 Dec 2026: a rep's phone on 3G at 0.05 Mbps lost the worker's only try) ──
  async function warmWith(results: Array<boolean | Error>): Promise<{ ok: boolean; calls: string[]; pauses: number[] }> {
    const calls: string[] = [];
    const pauses: number[] = [];
    const ok = await warmArabicShaper(
      async (url) => {
        calls.push(url);
        const next = results[calls.length - 1];
        if (next instanceof Error) throw next;
        return next ?? false;
      },
      async (ms) => {
        pauses.push(ms);
      },
    );
    return { ok, calls, pauses };
  }
  const firstTry = await warmWith([true]);
  assert.deepEqual(firstTry, { ok: true, calls: [MAP_RTL_TEXT_PLUGIN_URL], pauses: [] }, "a good line downloads once, with no pause");
  const dropped = await warmWith([new Error("Load failed"), true]);
  assert.deepEqual(dropped, { ok: true, calls: [MAP_RTL_TEXT_PLUGIN_URL, MAP_RTL_TEXT_PLUGIN_URL], pauses: [SHAPER_RETRY_DELAY_MS] }, "a dropped download is tried once more, after the pause");
  const refused = await warmWith([false, true]);
  assert.equal(refused.ok, true, "a refused answer (not ok) is retried the same way");
  const deadLine = await warmWith([false, new Error("Load failed"), true]);
  assert.deepEqual(deadLine, { ok: false, calls: [MAP_RTL_TEXT_PLUGIN_URL, MAP_RTL_TEXT_PLUGIN_URL], pauses: [SHAPER_RETRY_DELAY_MS] }, "never a third try, and never a throw");
  const shaping = engine.slice(engine.indexOf("function loadArabicShaping("), engine.indexOf("function loadMapLibre()"));
  assert.match(shaping, /warmArabicShaper\(readWholeFile, pauseFor\)\s*\.then\(\(\) => maplibre\.setRTLTextPlugin\(MAP_RTL_TEXT_PLUGIN_URL, true\)\)/, "MapLibre is handed the address only after the page's own download, whatever its outcome");
  assert.match(engine, /await response\.arrayBuffer\(\)/, "the page reads the file to the end, so the browser keeps it");
  const config = readFileSync("next.config.ts", "utf8");
  assert.match(config, /source: "\/maplibre\/:path\*", headers: \[\{ key: "Cache-Control", value: "public, max-age=31536000, immutable" \}\]/, "the versioned shaper is kept by the browser, so the worker's import needs no network");
  assert.match(MAP_RTL_TEXT_PLUGIN_URL, /-\d+\.\d+\.\d+\.js$/, "the version is in the name, which is what makes a year's cache safe");

  // ── 2. Residence reasons isolate every brick name ───────────────────────────────────────────────────
  const rec = recommendResidence("A1", "Heliopolis", [
    brick("b1", "النزهه", 30.1, 31.3),
    brick("b2", "مصر الجديدة", 30.09, 31.32),
    brick("b3", "شيراتون", 30.2, 31.4),
  ]);
  assert.ok(rec, "three located bricks give a recommendation");
  const [best, ...others] = rec.options;
  for (const reason of [...best.reasons, ...others.flatMap((o) => o.reasons)]) {
    for (const name of ["النزهه", "مصر الجديدة", "شيراتون"]) {
      if (reason.includes(name)) {
        assert.ok(reason.includes(`${FSI}${name}${PDI}`), `"${reason}" isolates ${name}, so its brackets and numbers stay put`);
      }
    }
  }
  assert.ok(best.reasons.some((r) => r.includes(FSI)), "the best option names its runner-up, isolated");

  const only = recommendResidence("A1", "Heliopolis", [brick("b1", "النزهه", 30.1, 31.3)]);
  assert.ok(only?.options[0].reasons[0].startsWith(`${FSI}النزهه${PDI} is the only brick`), "the single-brick line isolates the name too");

  // ── 3. The Territory Management page isolates every name it prints inside a sentence ────────────────
  const page = readFileSync("src/components/territory-management/territory-map-workspace.tsx", "utf8");
  assert.match(page, /Best residence for a Medical Rep hired here: <bdi>\{best\.brickName\}<\/bdi>/, "the residence headline isolates the brick");
  assert.match(page, /<bdi className="font-medium">\{option\.brickName\}<\/bdi>/, "each runner-up name is isolated before its colon");
  assert.match(page, /\$\{bidiIsolate\(overlap\.brickName\)\} — \$\{overlap\.kmToOwnCentre\} km/, "a mis-assigned brick keeps its km on the right side");
  assert.match(page, /\$\{bidiIsolate\(orphan\.brickName\)\} — \$\{orphan\.kmFromCentre\} km/, "a far brick keeps its km on the right side");
  assert.doesNotMatch(page, /\{(best|option|hit|editing|brick)\.brickName\}(?!<\/bdi>)/, "no brick name is printed bare in JSX");
}
