#!/usr/bin/env node
// PostToolUse + PostToolUseFailure(…__execute_sql) hint — A GUESSED COLUMN NAME.
//
// On 22 Oct 2026 at 02:47 Cairo an audit session asked phoenix_crm_places for `pin_captured_at`.
// No such column exists: the place's pin time is `captured_at`, and the only column with that name
// in it is `pharmacy_pin_captured_at` on phoenix_crm_customers. Postgres answered 42703, the session
// guessed again, and the owner saw the raw error. The cause was never the database: it was writing
// a column from memory instead of reading the table.
//
// This hook turns that error into the answer. When an execute_sql call fails with "column … does not
// exist", it works out which table the alias points at (from the query's own FROM/JOIN clauses),
// reads that table's REAL columns from a cached copy of PostgREST's schema (production only, through
// .env.local's service key, refreshed in the background; nothing cached → it names the
// information_schema query to run instead), and
// tells the session the nearest real names. So the next query is right, instead of a second guess.
//
// It WARNS, it never blocks: the tool already ran. Fails open, silent, on any error.
// Owner instruction: "fix the error reason", 2026-10-22.

import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const MISSING_COLUMN = /column\s+"?(?:(\w+)\.)?(\w+)"?\s+(?:of relation\s+"?(\w+)"?\s+)?does not exist/i;
const PG_HINT = /HINT:\s*([^\n"\\]+)/;
const FROM_JOIN = /\b(?:from|join)\s+(?:only\s+)?((?:"?\w+"?\.)?"?\w+"?)(?:\s+(?:as\s+)?("?\w+"?))?/gi;
const NOT_AN_ALIAS = new Set([
  'where', 'on', 'join', 'left', 'right', 'inner', 'outer', 'full', 'cross', 'natural', 'lateral', 'using',
  'group', 'order', 'limit', 'offset', 'union', 'except', 'intersect', 'window', 'having', 'set', 'returning',
  'for', 'fetch', 'and', 'or', 'with', 'select', 'tablesample',
]);
const unquote = (s) => String(s ?? '').replace(/"/g, '');

/** The text of the tool's answer, whichever shape the event carries it in. */
export function errorText(payload) {
  const parts = [];
  const take = (v) => {
    if (v == null) return;
    if (typeof v === 'string') parts.push(v);
    else if (Array.isArray(v)) v.forEach(take);
    else if (typeof v === 'object' && typeof v.text === 'string') parts.push(v.text);
    else parts.push(JSON.stringify(v));
  };
  take(payload?.error);
  take(payload?.tool_response);
  return parts.join('\n').replace(/\\"/g, '"').replace(/\\n/g, '\n');
}

/** `{ qualifier, column, relation, hint }` for a 42703 "column does not exist", or null. */
export function parseMissingColumn(text) {
  const m = MISSING_COLUMN.exec(String(text ?? ''));
  if (!m) return null;
  const hint = PG_HINT.exec(String(text))?.[1]?.trim() ?? null;
  return { qualifier: m[1] ?? null, column: m[2], relation: m[3] ?? null, hint };
}

/** alias → table, from the query's FROM and JOIN clauses. A table is also its own alias. */
export function aliasMap(query) {
  const map = new Map();
  for (const m of String(query ?? '').matchAll(FROM_JOIN)) {
    const table = unquote(m[1]).split('.').pop();
    if (!table || NOT_AN_ALIAS.has(table.toLowerCase())) continue;
    map.set(table.toLowerCase(), table);
    const alias = unquote(m[2]);
    if (alias && !NOT_AN_ALIAS.has(alias.toLowerCase())) map.set(alias.toLowerCase(), table);
  }
  return map;
}

/** The CTE names the query defines — an alias that resolves to one is not a table we can list. */
export function cteNames(query) {
  return new Set(
    [...String(query ?? '').matchAll(/(?:\bwith\s+(?:recursive\s+)?|,\s*)"?(\w+)"?\s+as\s+(?:(?:not\s+)?materialized\s+)?\(/gi)].map((m) =>
      m[1].toLowerCase(),
    ),
  );
}

/** Which tables the missing column could belong to. */
export function candidateTables(missing, query) {
  if (missing.relation) return [missing.relation];
  const map = aliasMap(query);
  if (missing.qualifier) {
    const t = map.get(missing.qualifier.toLowerCase());
    return t ? [t] : [];
  }
  return [...new Set(map.values())];
}

/** Real columns ranked by how many name parts they share with the guess. */
export function nearestColumns(guess, columns, limit = 5) {
  const parts = String(guess).toLowerCase().split('_').filter(Boolean);
  return columns
    .map((c) => {
      const lc = c.toLowerCase();
      const cparts = lc.split('_');
      let score = parts.filter((p) => cparts.includes(p)).length;
      if (lc.includes(guess.toLowerCase()) || guess.toLowerCase().includes(lc)) score += 2;
      return { c, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || a.c.length - b.c.length)
    .slice(0, limit)
    .map((x) => x.c);
}

function readEnv(dir) {
  const env = {};
  const file = join(dir, '.env.local');
  if (!existsSync(file)) return env;
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)$/.exec(line);
    if (m) env[m[1]] = m[2].trim().replace(/^["']|["']$/g, '');
  }
  return env;
}

// The schema read is ONE request that costs far more than it looks. Measured against production on
// 2026-10-23: PostgREST builds its whole OpenAPI spec per call — 567 tables and views, 8,131
// columns, 4,773 KB decoded (gzipped on the wire, so the bytes are not the cost) — and the build
// took anywhere from 1,072 ms to 8,671 ms across repeated calls. Uncached, that was paid on EVERY
// missing-column failure: 36 runs that day, p50 2,398 ms, p90 6,378 ms, max 11,194 ms. The p90 is
// the old 6,000 ms abort firing, which left the session the information_schema fallback after
// spending six seconds — the hook was slowest exactly when it gave nothing back. So: cache the map
// per project.
//
// And the read never holds the session any more (owner, 2026-12-18: "make the SQL column-hint hook
// async"). Even cached, every miss still paid the whole read inside the hook: 106 runs from 5 to 18 Dec
// 2026, median 2,272 ms, p95 9,911 ms, max 10,332 ms, the session frozen the whole time. A plain
// `"async": true` was NOT the fix: an async hook's text reaches the session only on a LATER turn, after
// it has already written its second guess, which is the very thing this hook exists to stop. So the
// HINT stays synchronous and instant, and only the READ moves to the background: the hook answers
// from whatever it holds (a list up to a day old, its age stated) or with the information_schema query,
// then starts a detached, windowless copy of itself (`--refresh`) that reads the schema and rewrites
// the cache for the next failure. One refresh at a time per project (a marker file, ignored after
// REFRESH_STALE_MS so a crashed refresh cannot block the next one).
const SCHEMA_TTL_MS = 10 * 60 * 1000;
const SCHEMA_STALE_MAX_MS = 24 * 60 * 60 * 1000;
const REFRESH_STALE_MS = 2 * 60 * 1000;
const FETCH_TIMEOUT_MS = 60_000;
const cacheDir = () => process.env.PHX_SQL_HINT_CACHE_DIR || join(tmpdir(), 'phx-sql-column-hint');
const safeId = (projectId) => String(projectId).replace(/[^\w-]/g, '');
const cacheFile = (projectId) => join(cacheDir(), `${safeId(projectId)}.json`);
const refreshMarker = (projectId) => join(cacheDir(), `${safeId(projectId)}.refreshing`);

/** The cached map, with its age, when one was written inside `maxAgeMs`. */
function cachedColumns(projectId, maxAgeMs = SCHEMA_STALE_MAX_MS) {
  try {
    const held = JSON.parse(readFileSync(cacheFile(projectId), 'utf8'));
    const ageMs = Date.now() - Number(held?.readAt);
    if (!held?.tables || !Number.isFinite(ageMs) || ageMs < 0 || ageMs > maxAgeMs) return null;
    return { tables: held.tables, ageMs };
  } catch {
    return null;
  }
}

/** The project's schema source, or null when this checkout cannot read that project. */
function schemaSource(projectId, dir) {
  const env = { ...readEnv(dir), ...process.env };
  const url = env.NEXT_PUBLIC_SUPABASE_URL || env.SUPABASE_URL;
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key || !projectId || !url.includes(projectId)) return null;
  return { url, key };
}

/** Read PostgREST's whole schema and write it to the cache. Runs only in the `--refresh` child. */
export async function refreshCache(projectId, dir) {
  const source = schemaSource(projectId, dir);
  if (!source) return false;
  const res = await fetch(`${source.url.replace(/\/$/, '')}/rest/v1/`, {
    headers: { apikey: source.key, Authorization: `Bearer ${source.key}`, Accept: 'application/openapi+json' },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!res.ok) return false;
  const spec = await res.json();
  const out = {};
  for (const [name, def] of Object.entries(spec?.definitions ?? {})) out[name] = Object.keys(def?.properties ?? {});
  mkdirSync(cacheDir(), { recursive: true });
  // Write aside, then rename: a hook reading mid-write must never see half a file.
  const temp = `${cacheFile(projectId)}.${process.pid}.tmp`;
  writeFileSync(temp, JSON.stringify({ readAt: Date.now(), tables: out }));
  renameSync(temp, cacheFile(projectId));
  return true;
}

/** Start the background read, unless one for this project is already running. Never waits on it. */
function startRefresh(projectId, dir) {
  try {
    if (!schemaSource(projectId, dir)) return;
    const marker = refreshMarker(projectId);
    try {
      if (Date.now() - statSync(marker).mtimeMs < REFRESH_STALE_MS) return;
    } catch {
      // No marker: nothing is refreshing.
    }
    mkdirSync(cacheDir(), { recursive: true });
    writeFileSync(marker, String(Date.now()));
    const child = spawn(process.execPath, [fileURLToPath(import.meta.url), '--refresh', String(projectId), dir], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
      env: process.env,
    });
    child.on('error', () => {});
    child.unref();
  } catch {
    // A refresh that cannot start costs only freshness: the hint is already in hand.
  }
}

/** table → columns for the project, from the cache — never a network read. null when none is held. */
function liveColumns(projectId, dir, needed = []) {
  if (process.env.PHX_SQL_HINT_COLUMNS_JSON) {
    return { tables: JSON.parse(process.env.PHX_SQL_HINT_COLUMNS_JSON), ageMs: 0 };
  }
  if (process.env.PHX_SQL_HINT_OFFLINE === '1') return null;
  const held = cachedColumns(projectId);
  // Refresh when the list is past its TTL, or lacks a table this query names (a table created since
  // it was read). This answer still comes from what is held; the NEXT failure gets the fresh list.
  if (!held || held.ageMs > SCHEMA_TTL_MS || !needed.every((t) => Array.isArray(held.tables?.[t]))) {
    startRefresh(projectId, dir);
  }
  return held;
}

export async function buildHint(payload, dir) {
  if (!/__execute_sql$/.test(String(payload?.tool_name ?? ''))) return null;
  const missing = parseMissingColumn(errorText(payload));
  if (!missing) return null;
  const query = String(payload?.tool_input?.query ?? '');
  const label = missing.qualifier ? `${missing.qualifier}.${missing.column}` : missing.column;
  const ctes = cteNames(query);
  const tables = candidateTables(missing, query).filter((t) => !ctes.has(t.toLowerCase()));

  const lines = [`COLUMN GUESSED, NOT READ: \`${label}\` does not exist.`];
  if (missing.qualifier && ctes.has(missing.qualifier.toLowerCase())) {
    lines.push(`\`${missing.qualifier}\` is a CTE in this query — use a column name its own SELECT list gives.`);
  }
  let schema = null;
  try {
    schema = tables.length ? liveColumns(payload?.tool_input?.project_id, dir, tables) : null;
  } catch {
    schema = null;
  }
  let listed = false;
  for (const t of tables) {
    const cols = schema?.tables?.[t];
    if (!cols?.length) continue;
    listed = true;
    const near = nearestColumns(missing.column, cols);
    lines.push(
      `${t}'s real columns${near.length ? ` — nearest to \`${missing.column}\`: ${near.map((c) => `\`${c}\``).join(', ')}` : ''}. ` +
        `All ${cols.length}: ${cols.join(', ')}.`,
    );
  }
  if (listed && schema.ageMs > 60_000) {
    // Say the age rather than hide it: this repo applies migrations constantly, and a list read
    // minutes ago cannot show a column added since. Never let a cached read pass as a live one.
    const minutes = Math.round(schema.ageMs / 60_000);
    const age = minutes < 120 ? `${minutes} min` : `${Math.round(minutes / 60)} h`;
    lines.push(
      `That list was read ${age} ago — a column added since will not be in it` +
        (schema.ageMs > SCHEMA_TTL_MS ? '; a fresh read is under way for the next failure.' : '.'),
    );
  }
  if (!listed && tables.length) {
    lines.push(
      `Read the real columns before the next query: select table_name, column_name from information_schema.columns ` +
        `where table_schema = 'public' and table_name in (${tables.map((t) => `'${t}'`).join(', ')}) order by table_name, ordinal_position;`,
    );
  }
  if (missing.hint) lines.push(`Postgres hint: ${missing.hint}`);
  lines.push('Never write a column from memory: correct the query from the real list, and do not guess a second name.');
  return lines.join(' ');
}

if (process.argv[2] === '--refresh') {
  // The detached background read. It owns the marker its parent wrote and clears it however it ends.
  const [projectId, dir] = process.argv.slice(3);
  try {
    await refreshCache(projectId, dir);
  } catch {
    // A failed read leaves the old cache in place; the next failure tries again.
  } finally {
    try {
      rmSync(refreshMarker(projectId), { force: true });
    } catch {
      // The marker expires on its own after REFRESH_STALE_MS.
    }
  }
  process.exit(0);
}

try {
  const raw = readFileSync(0, 'utf8');
  const payload = raw.trim() ? JSON.parse(raw) : {};
  const hint = await buildHint(payload, process.env.CLAUDE_PROJECT_DIR || payload.cwd || process.cwd());
  if (hint) {
    process.stdout.write(
      `${JSON.stringify({
        hookSpecificOutput: { hookEventName: payload.hook_event_name || 'PostToolUse', additionalContext: hint },
      })}\n`,
    );
  }
} catch {
  process.exit(0); // fail open, always
}
