// ─── The in-browser DuckDB engine, served from our own origin ────────────────
//
// DuckDB-WASM fetches its WebAssembly module and its worker script from jsDelivr by default. This
// app never lets it: the site's Content-Security-Policy allows scripts, workers and fetches from
// 'self' only (next.config.ts), and a payroll system should not run code a CDN can swap. So the four
// files are served by /api/sales/monthly-closing/details/browser-engine/<asset>, straight out of the
// installed package, and the browser is pointed there (browser-filter-duckdb.ts). No CSP host is added.
//
// 🔴 THE VERSION BELOW MUST EQUAL package.json's EXACT PIN. It rides on every asset URL as `?v=` so a
// version bump can never be answered from a browser cache holding the old engine;
// tests/closing-details-browser-filter.test.ts compares the two.

export const DUCKDB_WASM_VERSION = "1.32.0";

export const DUCKDB_ENGINE_ROUTE = "/api/sales/monthly-closing/details/browser-engine";

/** The only files the route will serve, and the type each is served as. */
export const DUCKDB_ENGINE_ASSETS = {
  "duckdb-mvp.wasm": "application/wasm",
  "duckdb-eh.wasm": "application/wasm",
  "duckdb-browser-mvp.worker.js": "text/javascript; charset=utf-8",
  "duckdb-browser-eh.worker.js": "text/javascript; charset=utf-8",
} as const;

export type DuckDbEngineAsset = keyof typeof DUCKDB_ENGINE_ASSETS;

export function isDuckDbEngineAsset(name: string): name is DuckDbEngineAsset {
  return Object.prototype.hasOwnProperty.call(DUCKDB_ENGINE_ASSETS, name);
}

/** The same-origin URL of one asset. */
export function duckDbEngineAssetPath(asset: DuckDbEngineAsset): string {
  return `${DUCKDB_ENGINE_ROUTE}/${asset}?v=${DUCKDB_WASM_VERSION}`;
}

/**
 * Where the package's `dist` folder may sit, in the order to try. In a checkout pnpm links the
 * package at node_modules/@duckdb/duckdb-wasm; in the production image the standalone trace copies
 * only real FILES, at their .pnpm path, and recreates no symlink (see next.config.ts,
 * outputFileTracingIncludes) — so the .pnpm folder is searched too. Pure: the caller lists the
 * .pnpm folder's entries.
 */
export function duckDbDistCandidates(nodeModules: string, pnpmEntries: readonly string[], join: (...parts: string[]) => string): string[] {
  const linked = join(nodeModules, "@duckdb", "duckdb-wasm", "dist");
  const stored = pnpmEntries
    .filter((entry) => entry === `@duckdb+duckdb-wasm@${DUCKDB_WASM_VERSION}` || entry.startsWith(`@duckdb+duckdb-wasm@${DUCKDB_WASM_VERSION}_`))
    .sort()
    .map((entry) => join(nodeModules, ".pnpm", entry, "node_modules", "@duckdb", "duckdb-wasm", "dist"));
  return [linked, ...stored];
}
