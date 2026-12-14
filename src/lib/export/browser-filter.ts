import { csvCell } from "@/lib/export/csv-cell";

// ─── Filter a server export inside the browser ───────────────────────────────
//
// The pure half of "Filter in browser": the SQL an in-browser DuckDB runs over rows the SERVER
// already produced, and the CSV that carries them in and out. Nothing here reads a database,
// touches the DOM or imports DuckDB, so the whole contract is testable in Node.
//
// 🔒 IT FILTERS AND SORTS. IT NEVER COMPUTES A FIGURE. Every sales and target figure comes from
// the closing engine and equals the published closing (AGENTS.md §4, the Monthly-Closing golden
// rule). The rows arrive already computed by the server's own loader; the browser only decides
// WHICH of them to show and in what order. So the one aggregate this module may emit is the
// match count `count(*)`, a number of ROWS — never SUM, AVG, MIN, MAX or any other aggregate,
// never a COUNT over a column, never GROUP BY, never a window. `assertNoFigureAggregate` refuses
// all of them, and every statement the engine runs passes through it first
// (browser-filter-duckdb.ts). tests/closing-details-browser-filter.test.ts pins both.
//
// 🔒 USER TEXT NEVER BECOMES SQL. A value the reader types is always a bound parameter (`?`); a
// column name is accepted only from the caller's own allow-list and is written as a quoted
// identifier this module builds itself; a sort direction is one of two literals. A LIKE pattern is
// escaped through `escapeLikePattern` and bound, so `%` and `_` typed by the reader match
// themselves.

/** A column the browser may filter on. `figure` columns are numbers the server computed. */
export type BrowserFilterColumnKind = "text" | "figure";

export type BrowserFilterColumn = {
  readonly key: string;
  readonly label: string;
  readonly kind: BrowserFilterColumnKind;
};

export type BrowserFilterCondition =
  | { column: string; op: "equals"; value: string }
  | { column: string; op: "contains"; value: string }
  | { column: string; op: "atLeast" | "atMost"; value: number };

export type BrowserFilterSort = { column: string; direction: "asc" | "desc" };

export type BrowserFilterInput = {
  /** Free text: every word must appear in at least one text column. */
  search?: string;
  conditions?: readonly BrowserFilterCondition[];
  sort?: BrowserFilterSort | null;
};

export type BrowserFilterValue = string | number;

/** One statement and the values bound to its `?` placeholders, in order. */
export type ParameterisedSql = { sql: string; params: BrowserFilterValue[] };

/** The one in-browser table. Its name is fixed here, never taken from input. */
export const BROWSER_FILTER_TABLE = "export_rows";
/** The in-memory file the rows are loaded from. */
export const BROWSER_FILTER_LOAD_FILE = "export_rows.csv";
/** A hidden column holding each row's position in the server's own order. */
export const BROWSER_FILTER_ORDER_COLUMN = "__order";
/** Most rows a screen asks for at once. The download takes every match. */
export const BROWSER_FILTER_MAX_PREVIEW_ROWS = 500;

const IDENTIFIER = /^[a-z][A-Za-z0-9]*$/;

export class BrowserFilterError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BrowserFilterError";
  }
}

/** Throws unless every key is a plain camel-case identifier and no key repeats. */
export function assertColumnSpec(columns: readonly BrowserFilterColumn[]): void {
  if (columns.length === 0) throw new BrowserFilterError("A browser filter needs at least one column.");
  const seen = new Set<string>();
  for (const column of columns) {
    if (!IDENTIFIER.test(column.key)) {
      throw new BrowserFilterError(`Column key "${column.key}" is not a plain identifier.`);
    }
    if (seen.has(column.key)) throw new BrowserFilterError(`Column key "${column.key}" appears twice.`);
    if (column.kind !== "text" && column.kind !== "figure") {
      throw new BrowserFilterError(`Column "${column.key}" has an unknown kind.`);
    }
    seen.add(column.key);
  }
}

/** The allow-listed column, or a refusal naming the unknown one. */
export function resolveColumn(columns: readonly BrowserFilterColumn[], key: string): BrowserFilterColumn {
  const column = columns.find((candidate) => candidate.key === key);
  if (!column) throw new BrowserFilterError(`Unknown column "${String(key)}".`);
  return column;
}

/** A quoted identifier for an allow-listed column — the only way a column name reaches SQL. */
function ident(columns: readonly BrowserFilterColumn[], key: string): string {
  return `"${resolveColumn(columns, key).key}"`;
}

/** `%`, `_` and the escape character itself match literally under `ESCAPE '\'`. */
export function escapeLikePattern(text: string): string {
  return text.replace(/[\\%_]/g, (character) => `\\${character}`);
}

const LIKE = `ILIKE ? ESCAPE '\\'`;

/** The WHERE clause (without the keyword) and its parameters; `TRUE` when nothing filters. */
export function buildWhereClause(
  columns: readonly BrowserFilterColumn[],
  input: BrowserFilterInput,
): ParameterisedSql {
  assertColumnSpec(columns);
  const parts: string[] = [];
  const params: BrowserFilterValue[] = [];

  const words = String(input.search ?? "")
    .split(/\s+/)
    .map((word) => word.trim())
    .filter(Boolean);
  const textColumns = columns.filter((column) => column.kind === "text");
  if (words.length > 0 && textColumns.length > 0) {
    for (const word of words) {
      const pattern = `%${escapeLikePattern(word)}%`;
      parts.push(`(${textColumns.map((column) => `coalesce("${column.key}", '') ${LIKE}`).join(" OR ")})`);
      for (let index = 0; index < textColumns.length; index += 1) params.push(pattern);
    }
  }

  for (const condition of input.conditions ?? []) {
    const column = resolveColumn(columns, condition.column);
    const quoted = ident(columns, condition.column);
    if (condition.op === "equals" || condition.op === "contains") {
      if (column.kind !== "text") {
        throw new BrowserFilterError(`"${column.label}" is a figure; it takes a range, not text.`);
      }
      const value = String(condition.value ?? "");
      if (value === "") continue;
      if (condition.op === "equals") {
        parts.push(`coalesce(${quoted}, '') = ?`);
        params.push(value);
      } else {
        parts.push(`coalesce(${quoted}, '') ${LIKE}`);
        params.push(`%${escapeLikePattern(value)}%`);
      }
      continue;
    }
    if (condition.op === "atLeast" || condition.op === "atMost") {
      if (column.kind !== "figure") {
        throw new BrowserFilterError(`"${column.label}" is text; a range applies only to a figure.`);
      }
      const value = Number(condition.value);
      if (!Number.isFinite(value)) throw new BrowserFilterError(`"${column.label}" needs a number.`);
      parts.push(`${quoted} ${condition.op === "atLeast" ? ">=" : "<="} ?`);
      params.push(value);
      continue;
    }
    throw new BrowserFilterError("Unknown filter operation.");
  }

  return { sql: parts.length > 0 ? parts.join(" AND ") : "TRUE", params };
}

function orderBy(columns: readonly BrowserFilterColumn[], sort: BrowserFilterSort | null | undefined): string {
  const tail = `"${BROWSER_FILTER_ORDER_COLUMN}" ASC`;
  if (!sort) return tail;
  if (sort.direction !== "asc" && sort.direction !== "desc") {
    throw new BrowserFilterError("A sort direction is asc or desc.");
  }
  return `${ident(columns, sort.column)} ${sort.direction === "asc" ? "ASC" : "DESC"} NULLS LAST, ${tail}`;
}

/** How many rows match — a count of ROWS, the one aggregate this module emits. */
export function buildMatchCountSql(
  columns: readonly BrowserFilterColumn[],
  input: BrowserFilterInput,
): ParameterisedSql {
  const where = buildWhereClause(columns, input);
  return {
    sql: `SELECT count(*) AS matches FROM "${BROWSER_FILTER_TABLE}" WHERE ${where.sql}`,
    params: where.params,
  };
}

/**
 * The matching rows themselves, every column as the server sent it, in the chosen order.
 * `limit` caps a screen's preview; omit it for the download, which takes every match.
 */
export function buildMatchRowsSql(
  columns: readonly BrowserFilterColumn[],
  input: BrowserFilterInput,
  limit?: number,
): ParameterisedSql {
  const where = buildWhereClause(columns, input);
  const select = columns.map((column) => `"${column.key}"`).join(", ");
  let sql = `SELECT ${select} FROM "${BROWSER_FILTER_TABLE}" WHERE ${where.sql} ORDER BY ${orderBy(columns, input.sort)}`;
  if (limit !== undefined) {
    const capped = Math.min(BROWSER_FILTER_MAX_PREVIEW_ROWS, Math.max(1, Math.floor(Number(limit) || 1)));
    sql += ` LIMIT ${capped}`;
  }
  return { sql, params: where.params };
}

/** The distinct values of one TEXT column, for a picker. A figure column is refused. */
export function buildDistinctValuesSql(columns: readonly BrowserFilterColumn[], key: string): ParameterisedSql {
  assertColumnSpec(columns);
  const column = resolveColumn(columns, key);
  if (column.kind !== "text") {
    throw new BrowserFilterError(`"${column.label}" is a figure; it is never offered as a list of values.`);
  }
  const quoted = ident(columns, key);
  return {
    sql: `SELECT DISTINCT ${quoted} AS value FROM "${BROWSER_FILTER_TABLE}" WHERE coalesce(${quoted}, '') <> '' ORDER BY value`,
    params: [],
  };
}

/**
 * The statement that loads the rows: DuckDB's own CSV reader over the in-memory file, with
 * every column's type stated here so nothing is guessed. Text is VARCHAR, a figure is DOUBLE.
 */
export function buildCreateTableSql(columns: readonly BrowserFilterColumn[]): string {
  assertColumnSpec(columns);
  const types = [
    `'${BROWSER_FILTER_ORDER_COLUMN}': 'BIGINT'`,
    ...columns.map((column) => `'${column.key}': '${column.kind === "figure" ? "DOUBLE" : "VARCHAR"}'`),
  ].join(", ");
  return (
    `CREATE OR REPLACE TABLE "${BROWSER_FILTER_TABLE}" AS SELECT * FROM read_csv('${BROWSER_FILTER_LOAD_FILE}', ` +
    `header = true, delim = ',', quote = '"', escape = '"', auto_detect = false, ` +
    `allow_quoted_nulls = false, columns = {${types}})`
  );
}

// ─── The figure guard ────────────────────────────────────────────────────────

/**
 * Every aggregate and analytic function name DuckDB knows that could turn rows into a new figure.
 * `count` is here too: only the exact form `count(*)` is allowed through.
 */
const AGGREGATE_FUNCTIONS = new Set([
  "sum", "sumkahan", "kahan_sum", "fsum", "avg", "mean", "median", "mode", "min", "max", "arg_min",
  "arg_max", "argmin", "argmax", "min_by", "max_by", "product", "count", "count_star", "approx_count_distinct",
  "quantile", "quantile_cont", "quantile_disc", "approx_quantile", "stddev", "stddev_pop", "stddev_samp",
  "variance", "var_pop", "var_samp", "covar_pop", "covar_samp", "corr", "entropy", "kurtosis", "skewness",
  "histogram", "list", "array_agg", "string_agg", "group_concat", "listagg", "first", "last", "any_value",
  "bit_and", "bit_or", "bit_xor", "bool_and", "bool_or", "favg", "geomean", "geometric_mean", "regr_avgx",
  "regr_avgy", "regr_count", "regr_intercept", "regr_r2", "regr_slope", "regr_sxx", "regr_sxy", "regr_syy",
  "sem", "mad", "weighted_avg", "wavg", "reservoir_quantile", "bitstring_agg", "row_number", "rank",
  "dense_rank", "percent_rank", "cume_dist", "ntile", "lag", "lead", "first_value", "last_value", "nth_value",
]);

/** String literals and quoted identifiers out, so `'sum('` inside a value cannot trip the scan. */
function withoutQuoted(sql: string): string {
  return sql.replace(/'(?:[^']|'')*'/g, "''").replace(/"(?:[^"]|"")*"/g, '"x"');
}

/**
 * Refuses any statement that would compute a figure in the browser: an aggregate other than the
 * exact `count(*)`, a GROUP BY, a window (OVER), a HAVING, or a ROLLUP/CUBE/GROUPING SETS.
 * Returns the statement unchanged so a caller can run `guard(sql)` inline.
 */
export function assertNoFigureAggregate(sql: string): string {
  const scanned = withoutQuoted(String(sql)).toLowerCase();
  if (/\bgroup\s+by\b/.test(scanned)) throw new BrowserFilterError("Grouping rows is not allowed in a browser filter.");
  if (/\bhaving\b/.test(scanned)) throw new BrowserFilterError("A grouped condition is not allowed in a browser filter.");
  if (/\bover\s*\(/.test(scanned)) throw new BrowserFilterError("Window functions are not allowed in a browser filter.");
  if (/\b(rollup|cube|grouping\s+sets|pivot|unpivot)\b/.test(scanned)) {
    throw new BrowserFilterError("Grouping is not allowed in a browser filter.");
  }
  for (const match of scanned.matchAll(/\b([a-z_][a-z0-9_]*)\s*\(/g)) {
    const name = match[1];
    if (!AGGREGATE_FUNCTIONS.has(name)) continue;
    const rest = scanned.slice((match.index ?? 0) + match[0].length);
    if (name === "count" && /^\s*\*\s*\)/.test(rest)) continue;
    throw new BrowserFilterError(`${name}() is not allowed in a browser filter: the figures come from the server.`);
  }
  return sql;
}

// ─── CSV in and out ──────────────────────────────────────────────────────────

/** One cell, losslessly, for LOADING: text always quoted, a number as written, nothing else. */
function loadCell(column: BrowserFilterColumn, value: unknown): string {
  if (column.kind === "figure") {
    const number = typeof value === "number" ? value : Number(value);
    return value === null || value === undefined || value === "" || !Number.isFinite(number) ? "" : String(number);
  }
  const text = value === null || value === undefined ? "" : String(value);
  return `"${text.replace(/"/g, '""')}"`;
}

/**
 * The CSV the engine loads: a header of column KEYS (plus the hidden order column) and one line
 * per row, each row an array aligned with `columns`. Read back with `buildCreateTableSql`.
 */
export function toLoadCsv(
  columns: readonly BrowserFilterColumn[],
  rows: readonly (readonly unknown[])[],
): string {
  assertColumnSpec(columns);
  const lines = [[BROWSER_FILTER_ORDER_COLUMN, ...columns.map((column) => column.key)].join(",")];
  rows.forEach((row, index) => {
    if (row.length !== columns.length) {
      throw new BrowserFilterError(`Row ${index + 1} has ${row.length} cells; ${columns.length} columns are declared.`);
    }
    lines.push([String(index), ...columns.map((column, at) => loadCell(column, row[at]))].join(","));
  });
  return `${lines.join("\n")}\n`;
}

/**
 * The CSV the reader DOWNLOADS: a header of column LABELS and the matching rows, each cell through
 * `csvCell` (RFC 4180, and a text cell that would run as a spreadsheet formula is neutralised). A
 * byte-order mark leads so a spreadsheet opens Arabic customer names as UTF-8.
 */
export function toDownloadCsv(
  columns: readonly BrowserFilterColumn[],
  rows: readonly Readonly<Record<string, unknown>>[],
): string {
  assertColumnSpec(columns);
  const lines = [columns.map((column) => csvCell(column.label)).join(",")];
  for (const row of rows) {
    lines.push(
      columns
        .map((column) => {
          const value = row[column.key];
          if (column.kind === "figure") {
            const number = typeof value === "number" ? value : Number(value);
            return value === null || value === undefined || !Number.isFinite(number) ? "" : csvCell(number);
          }
          return csvCell(value === null || value === undefined ? "" : String(value));
        })
        .join(","),
    );
  }
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}
