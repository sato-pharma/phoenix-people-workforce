import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  assertNoFigureAggregate,
  BROWSER_FILTER_ORDER_COLUMN,
  BROWSER_FILTER_TABLE,
  BrowserFilterError,
  buildCreateTableSql,
  buildDistinctValuesSql,
  buildMatchCountSql,
  buildMatchRowsSql,
  buildWhereClause,
  escapeLikePattern,
  toDownloadCsv,
  toLoadCsv,
} from "../src/lib/export/browser-filter.ts";
import {
  CLOSING_DETAILS_BROWSER_COLUMNS,
  projectClosingDetailRow,
} from "../src/lib/export/closing-details-browser-rows.ts";
import {
  DUCKDB_ENGINE_ASSETS,
  DUCKDB_WASM_VERSION,
  duckDbDistCandidates,
  duckDbEngineAssetPath,
  isDuckDbEngineAsset,
} from "../src/lib/export/duckdb-engine-assets.ts";
import type { NamedClosingDetailRow } from "../src/lib/sales/closing-details-distributor-names.ts";
import { stripComments } from "./support/comment-strip.ts";

// Monthly Closing → Details → "Filter in browser" (DuckDB-WASM). Pins the three promises it makes:
// user text never becomes SQL, nothing in the browser computes a figure (the closing engine is the
// only source of a sales figure, AGENTS.md §4), and the rows are the Details tab's own loader's rows.

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");

const columns = CLOSING_DETAILS_BROWSER_COLUMNS;
const FIGURES = columns.filter((column) => column.kind === "figure").map((column) => column.key);

function refuses(run: () => unknown, why: string) {
  assert.throws(run, BrowserFilterError, why);
}

function parameterisedSqlTests() {
  const typed = `x'); DROP TABLE "${BROWSER_FILTER_TABLE}"; --`;
  const where = buildWhereClause(columns, {
    search: `${typed} 50%`,
    conditions: [
      { column: "region", op: "equals", value: "Cairo 1" },
      { column: "customer", op: "contains", value: "a_b" },
      { column: "salesValue", op: "atLeast", value: 100 },
      { column: "units", op: "atMost", value: 5 },
    ],
  });
  assert.ok(!where.sql.includes("DROP"), "typed text is bound as a parameter, never spliced into the SQL");
  assert.ok(!where.sql.includes("Cairo"), "an equals value is bound, never spliced");
  for (const word of typed.split(/\s+/)) {
    assert.ok(where.params.includes(`%${escapeLikePattern(word)}%`), `each search word travels as a LIKE parameter: ${word}`);
  }
  assert.ok(where.params.includes("Cairo 1"));
  assert.ok(where.params.includes("%a\\_b%"), "an underscore the reader typed matches itself, not any character");
  assert.ok(where.params.includes("%50\\%%"), "a percent sign the reader typed matches itself");
  assert.equal((where.sql.match(/\?/g) ?? []).length, where.params.length, "every placeholder has exactly one value");
  assert.ok(where.sql.includes(`"salesValue" >= ?`) && where.sql.includes(`"units" <= ?`));
  assert.equal(escapeLikePattern("a\\b%c_d"), "a\\\\b\\%c\\_d");
  assert.deepEqual(buildWhereClause(columns, {}), { sql: "TRUE", params: [] }, "no filter matches every row");

  refuses(() => buildWhereClause(columns, { conditions: [{ column: "nope", op: "equals", value: "x" }] }), "an unknown column is refused");
  refuses(() => buildWhereClause(columns, { conditions: [{ column: `region" OR 1=1 --`, op: "equals", value: "x" }] }), "a column name is never taken from input");
  refuses(() => buildMatchRowsSql(columns, { sort: { column: "secret", direction: "asc" } }), "an unknown sort column is refused");
  refuses(() => buildMatchRowsSql(columns, { sort: { column: "area", direction: "asc; DROP" as "asc" } }), "a sort direction is one of two literals");
  refuses(() => buildWhereClause(columns, { conditions: [{ column: "salesValue", op: "contains", value: "1" }] }), "a figure takes a range, not text");
  refuses(() => buildWhereClause(columns, { conditions: [{ column: "area", op: "atLeast", value: 1 }] }), "a range applies only to a figure");
  refuses(() => buildDistinctValuesSql(columns, "salesValue"), "a figure is never offered as a list of values");

  const rows = buildMatchRowsSql(columns, { sort: { column: "salesValue", direction: "desc" } }, 100_000);
  assert.ok(rows.sql.endsWith("LIMIT 500"), "a preview is capped whatever is asked");
  assert.ok(rows.sql.includes(`ORDER BY "salesValue" DESC NULLS LAST, "${BROWSER_FILTER_ORDER_COLUMN}" ASC`));
  assert.ok(!buildMatchRowsSql(columns, {}).sql.includes("LIMIT"), "the download takes every match");
  assert.ok(buildCreateTableSql(columns).includes(`'salesValue': 'DOUBLE'`) && buildCreateTableSql(columns).includes(`'area': 'VARCHAR'`));
}

function figureGuardTests() {
  const generated = [
    buildMatchCountSql(columns, { search: "sum( avg( group by", conditions: [{ column: "units", op: "atLeast", value: 1 }] }).sql,
    buildMatchRowsSql(columns, { search: "x", sort: { column: "units", direction: "desc" } }, 10).sql,
    buildMatchRowsSql(columns, {}).sql,
    buildDistinctValuesSql(columns, "region").sql,
    buildCreateTableSql(columns),
  ];
  for (const sql of generated) assert.doesNotThrow(() => assertNoFigureAggregate(sql), `generated SQL passes the guard: ${sql.slice(0, 60)}`);
  assert.ok(buildMatchCountSql(columns, {}).sql.includes("count(*)"), "the match count is a count of ROWS");

  for (const figure of FIGURES) {
    for (const sql of [
      `SELECT sum("${figure}") FROM ${BROWSER_FILTER_TABLE}`,
      `SELECT avg("${figure}") FROM ${BROWSER_FILTER_TABLE}`,
      `SELECT count("${figure}") FROM ${BROWSER_FILTER_TABLE}`,
      `SELECT max("${figure}") FROM ${BROWSER_FILTER_TABLE}`,
      `SELECT "area", count(*) FROM ${BROWSER_FILTER_TABLE} GROUP BY "area"`,
      `SELECT "${figure}" / sum("${figure}") OVER () FROM ${BROWSER_FILTER_TABLE}`,
      `SELECT count(DISTINCT "${figure}") FROM ${BROWSER_FILTER_TABLE}`,
    ]) {
      refuses(() => assertNoFigureAggregate(sql), `the browser never computes a figure: ${sql}`);
    }
  }
  assert.doesNotThrow(() => assertNoFigureAggregate(`SELECT count(*) FROM t WHERE "customer" ILIKE 'sum(%'`), "a word inside a value is not a call");
}

function csvTests() {
  const fixture = [
    ["2026-11-03", "Ibn Sina", "Ibn Sina", "Cairo 1", "Nasr City", "B12", "C1", 'صيدلية "النور", فرع', "a\nb", "P1", "Prod", "Fam", "Distributor", "Yes", 10, 2, 1234.5],
    ["", "", "", "", "", "", "", "=HYPERLINK(1)", "", "", "", "", "Direct", "No: confidential", 0, 0, Number.NaN],
  ];
  const load = toLoadCsv(columns, fixture);
  assert.ok(load.startsWith(`${BROWSER_FILTER_ORDER_COLUMN},invoiceDate,`), "the load file is keyed by column KEY, with the order column first");
  assert.ok(load.includes(`"صيدلية ""النور"", فرع"`), "quotes and commas survive the load losslessly");
  assert.ok(load.includes(`"=HYPERLINK(1)"`), "the load file keeps the text exactly as the server sent it");
  refuses(() => toLoadCsv(columns, [["too", "short"]]), "a row of the wrong width is refused");

  const record = Object.fromEntries(columns.map((column, index) => [column.key, fixture[1][index]]));
  const download = toDownloadCsv(columns, [record]);
  assert.ok(download.startsWith("﻿Invoice date,"), "the download leads with a BOM and the column LABELS");
  assert.ok(download.includes(",'=HYPERLINK(1),"), "a cell that would run as a formula is neutralised in the download");
}

function rowsComeFromTheClosingEngineTests() {
  const row = {
    id: 7, rowNumber: 1, distributorCode: "IS", distributorName: "Ibn Sina", invoicePeriod: "2026-11", invoiceDate: "2026-11-03",
    officialLine: "Pedia", sheetAreaCode: "X", sheetAreaName: "X", sheetRegionCode: "X", sheetRegionName: "X", blockCode: "",
    brickId: "B12", brickName: "Nasr City 2", areaCode: "CA1", areaName: "Nasr City", regionCode: "CA", regionName: "Cairo",
    operationalRegionCode: "CA-1", operationalRegionName: "Cairo 1", areaMismatch: false, brickUnmapped: false,
    clientCode: "C1", clientName: "Al Nour", clientAddress: "Street 1", productCode: "P1", productName: "Prod", family: "Fam",
    factoryPrice: 12.5, qty: 10, bonusQty: 2, discount: 0, effectiveUnits: 10, salesValue: 125, sheetValue: 130,
    isDirect: false, isConfidential: false, evenSplitApplied: false, missingClientCode: false, validationState: "validated",
    includedInClosing: true, exclusions: [],
  } as NamedClosingDetailRow;
  const cells = projectClosingDetailRow(row);
  const byKey = Object.fromEntries(columns.map((column, index) => [column.key, cells[index]]));
  assert.equal(cells.length, columns.length);
  assert.equal(byKey.units, row.qty, "units are the row's own qty — copied, not computed");
  assert.equal(byKey.bonusUnits, row.bonusQty);
  assert.equal(byKey.salesValue, row.salesValue, "the value is the engine's salesValue, never qty x price and never the sheet value");
  assert.equal(byKey.region, "Cairo 1", "the region is the matrix's (organogram) region, by name");
  assert.equal(byKey.area, "Nasr City", "geography is shown by name, never by code");
  assert.equal(byKey.inClosing, "Yes");
  // The filter picks a company; the row still says which of its files it came in (owner, 24 Dec 2026).
  const named = (over: Partial<NamedClosingDetailRow>) => {
    const cell = projectClosingDetailRow({ ...row, ...over });
    return [cell[columns.findIndex((column) => column.key === "distributor")], cell[columns.findIndex((column) => column.key === "distributorFile")]];
  };
  assert.deepEqual(named({ distributorCode: "IS-S", distributorName: "Ibn Sina (Sato file)" }), ["Ibn Sina", "Ibn Sina (Sato file)"]);
  assert.deepEqual(named({ distributorCode: "QM", distributorName: "" }), ["", ""], "a name the source mask blanked never comes back as a code");
  const confidential = projectClosingDetailRow({ ...row, isConfidential: true, exclusions: ["confidential"] });
  assert.equal(confidential[columns.findIndex((column) => column.key === "inClosing")], "No: confidential");

  const route = stripComments(read("app/api/sales/monthly-closing/details/browser-rows/route.ts"));
  for (const needle of [
    `assertPermission(access, "sales", "export")`,
    "canOpenClosingDetailsPage(access.role)",
    "assertExportRateLimit(",
    "gateClosingDetailsPeriod(",
    "loadMonthlyClosingDetails(",
    "unpaged: true",
    "nameClosingDetailDistributors(",
    "withoutMaskedSourceRows(",
    "rows.map(projectClosingDetailRow)",
  ]) {
    assert.ok(route.includes(needle), `the rows route reads the Details tab's own chain: missing ${needle}`);
  }
  for (const forbidden of ["getSupabaseAdmin", ".rpc(", ".from(", "revealSource", "error.message"]) {
    assert.ok(!route.includes(forbidden), `the rows route makes no read of its own and leaks no raw error: found ${forbidden}`);
  }
}

function noFigureIsComputedAnywhereTests() {
  const files = [
    "src/lib/export/browser-filter.ts",
    "src/lib/export/browser-filter-duckdb.ts",
    "src/lib/export/closing-details-browser-rows.ts",
    "src/components/sales/closing-details-browser-filter.tsx",
    "app/api/sales/monthly-closing/details/browser-rows/route.ts",
  ];
  for (const file of files) {
    const source = stripComments(read(file));
    assert.ok(!/(?<![.\w])(sum|avg|mean|median|min|max|stddev|variance)\s*\(/i.test(source), `${file} issues no aggregate over a figure`);
    assert.ok(!/(?<![.\w])count\s*\(\s*(?!\*\s*\))/i.test(source), `${file} counts rows only, never a column`);
    assert.ok(!/\bgroup\s+by\b/i.test(source), `${file} never groups rows`);
    assert.ok(!/\.reduce\s*\(/.test(source), `${file} adds nothing up in JavaScript either`);
  }
}

function lazyAndSelfHostedTests() {
  const panel = stripComments(read("src/components/sales/closing-details-browser-filter.tsx"));
  assert.ok(!/^import\s+(?!type\b)[^;]*["']@duckdb\/duckdb-wasm["']/m.test(panel), "the panel never imports DuckDB statically");
  assert.ok(!/^import\s+(?!type\b)[^;]*["']@\/lib\/export\/browser-filter-duckdb["']/m.test(panel), "the engine module is never in the page bundle");
  assert.ok(panel.includes(`await import("@/lib/export/browser-filter-duckdb")`), "the engine loads on the reader's press");

  const engine = stripComments(read("src/lib/export/browser-filter-duckdb.ts"));
  assert.ok(!/^import\s+(?!type\b)[^;]*["']@duckdb\/duckdb-wasm["']/m.test(engine), "DuckDB-WASM is only ever a dynamic import");
  assert.ok(engine.includes(`await import("@duckdb/duckdb-wasm")`));
  assert.ok(!/jsdelivr|getJsDelivrBundles/i.test(engine), "the engine never comes from a CDN");
  assert.ok(engine.includes("autoload_known_extensions = false"), "no extension is fetched from another host");
  assert.ok((engine.match(/assertNoFigureAggregate\(/g) ?? []).length >= 4, "every statement the engine runs passes the figure guard");

  const manifest = JSON.parse(read("package.json")) as { dependencies: Record<string, string> };
  assert.equal(manifest.dependencies["@duckdb/duckdb-wasm"], DUCKDB_WASM_VERSION, "the asset version equals package.json's exact pin");
  assert.ok(duckDbEngineAssetPath("duckdb-eh.wasm").endsWith(`/duckdb-eh.wasm?v=${DUCKDB_WASM_VERSION}`));
  assert.ok(!isDuckDbEngineAsset("../../.env.local") && !isDuckDbEngineAsset("duckdb-coi.wasm"), "only the four listed files are served");

  const config = read("next.config.ts");
  assert.ok(config.includes(`"/api/sales/monthly-closing/details/browser-engine/**/*"`), "the engine route has its own trace entry");
  for (const asset of Object.keys(DUCKDB_ENGINE_ASSETS)) {
    assert.ok(
      config.includes(`./node_modules/.pnpm/@duckdb+duckdb-wasm@*/node_modules/@duckdb/duckdb-wasm/dist/${asset}`),
      `${asset} is traced into the production image`,
    );
  }

  const candidates = duckDbDistCandidates("/nm", ["@duckdb+duckdb-wasm@1.0.0", `@duckdb+duckdb-wasm@${DUCKDB_WASM_VERSION}`, "react@19"], (...parts) => parts.join("/"));
  assert.deepEqual(candidates, [
    "/nm/@duckdb/duckdb-wasm/dist",
    `/nm/.pnpm/@duckdb+duckdb-wasm@${DUCKDB_WASM_VERSION}/node_modules/@duckdb/duckdb-wasm/dist`,
  ], "the linked package first, then the pinned version's .pnpm copy — never another version");
}

export function runClosingDetailsBrowserFilterTests() {
  parameterisedSqlTests();
  figureGuardTests();
  csvTests();
  rowsComeFromTheClosingEngineTests();
  noFigureIsComputedAnywhereTests();
  lazyAndSelfHostedTests();
}
