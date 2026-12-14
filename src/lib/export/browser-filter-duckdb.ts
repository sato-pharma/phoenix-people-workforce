// ─── The in-browser DuckDB engine behind "Filter in browser" ─────────────────
//
// BROWSER ONLY, AND LOADED ONLY ON DEMAND. The panel imports this file with a dynamic import when
// the reader presses its load button, and this file imports DuckDB-WASM the same way, so no page —
// the Details page included, until that press — downloads a byte of it.
//
// The engine and its worker come from our own origin (duckdb-engine-assets.ts), never jsDelivr, and
// extension auto-loading is switched off, so nothing is fetched from any other host and the CSP
// needs no new entry. Every statement goes through assertNoFigureAggregate before it runs: the
// engine filters and sorts the server's rows, and never computes a figure (browser-filter.ts).

import type { AsyncDuckDB, AsyncDuckDBConnection } from "@duckdb/duckdb-wasm";

import {
  assertNoFigureAggregate,
  BROWSER_FILTER_LOAD_FILE,
  BROWSER_FILTER_MAX_PREVIEW_ROWS,
  type BrowserFilterColumn,
  type BrowserFilterInput,
  type BrowserFilterValue,
  buildCreateTableSql,
  buildDistinctValuesSql,
  buildMatchCountSql,
  buildMatchRowsSql,
  type ParameterisedSql,
  toLoadCsv,
} from "@/lib/export/browser-filter";
import { duckDbEngineAssetPath } from "@/lib/export/duckdb-engine-assets";

export type BrowserFilterRow = Record<string, string | number | null>;

export type BrowserFilterEngine = {
  /** How many rows match. */
  countMatches(input: BrowserFilterInput): Promise<number>;
  /** The first `limit` matching rows, in the chosen order. */
  previewMatches(input: BrowserFilterInput, limit: number): Promise<BrowserFilterRow[]>;
  /** Every matching row, for the download. */
  allMatches(input: BrowserFilterInput): Promise<BrowserFilterRow[]>;
  /** The distinct values of one text column, for a picker. */
  distinctValues(column: string): Promise<string[]>;
  /** Stops the worker and frees its memory. */
  close(): Promise<void>;
};

function absolute(path: string): string {
  return new URL(path, window.location.origin).toString();
}

function plain(value: unknown): string | number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "number" || typeof value === "string") return value;
  if (typeof value === "bigint") return Number(value);
  return String(value);
}

async function run(conn: AsyncDuckDBConnection, statement: ParameterisedSql): Promise<BrowserFilterRow[]> {
  const prepared = await conn.prepare(assertNoFigureAggregate(statement.sql));
  try {
    const table = await prepared.query(...(statement.params as BrowserFilterValue[]));
    return table.toArray().map((row) => {
      const record = row.toJSON() as Record<string, unknown>;
      const out: BrowserFilterRow = {};
      for (const [key, value] of Object.entries(record)) out[key] = plain(value);
      return out;
    });
  } finally {
    await prepared.close();
  }
}

/** Starts DuckDB-WASM in a worker and loads the rows the server sent. */
export async function openBrowserFilterEngine(
  columns: readonly BrowserFilterColumn[],
  rows: readonly (readonly unknown[])[],
): Promise<BrowserFilterEngine> {
  const duckdb = await import("@duckdb/duckdb-wasm");
  const bundle = await duckdb.selectBundle({
    mvp: {
      mainModule: absolute(duckDbEngineAssetPath("duckdb-mvp.wasm")),
      mainWorker: absolute(duckDbEngineAssetPath("duckdb-browser-mvp.worker.js")),
    },
    eh: {
      mainModule: absolute(duckDbEngineAssetPath("duckdb-eh.wasm")),
      mainWorker: absolute(duckDbEngineAssetPath("duckdb-browser-eh.worker.js")),
    },
  });
  if (!bundle.mainWorker) throw new Error("This browser cannot run the in-browser filter.");

  const worker = new Worker(bundle.mainWorker);
  let db: AsyncDuckDB | null = null;
  try {
    db = new duckdb.AsyncDuckDB(new duckdb.VoidLogger(), worker);
    await db.instantiate(bundle.mainModule);
    // Counts come back as plain numbers, never BigInt.
    await db.open({ query: { castBigIntToDouble: true, castDecimalToDouble: true } });
    const conn = await db.connect();
    // Never reach out for an extension: the CSV reader is built in, and the CSP allows no other host.
    await conn.query(assertNoFigureAggregate("SET autoinstall_known_extensions = false"));
    await conn.query(assertNoFigureAggregate("SET autoload_known_extensions = false"));
    await db.registerFileText(BROWSER_FILTER_LOAD_FILE, toLoadCsv(columns, rows));
    await conn.query(assertNoFigureAggregate(buildCreateTableSql(columns)));
    await db.dropFile(BROWSER_FILTER_LOAD_FILE);

    const opened = db;
    return {
      async countMatches(input) {
        const [first] = await run(conn, buildMatchCountSql(columns, input));
        return Number(first?.matches ?? 0);
      },
      previewMatches(input, limit) {
        return run(conn, buildMatchRowsSql(columns, input, Math.min(limit, BROWSER_FILTER_MAX_PREVIEW_ROWS)));
      },
      allMatches(input) {
        return run(conn, buildMatchRowsSql(columns, input));
      },
      async distinctValues(column) {
        const values = await run(conn, buildDistinctValuesSql(columns, column));
        return values.map((row) => String(row.value ?? "")).filter(Boolean);
      },
      async close() {
        await conn.close().catch(() => undefined);
        await opened.terminate().catch(() => undefined);
      },
    };
  } catch (error) {
    if (db) await db.terminate().catch(() => undefined);
    else worker.terminate();
    throw error;
  }
}
