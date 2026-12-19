// The columns of a production table, read from the committed schema baseline
// (supabase/schema/production.sql) instead of a round trip to the database.
//
// Why: in the two weeks to 19 Dec 2026 sessions asked production's information_schema for a table's
// columns 855 times, in 89 sessions, and about 250 production queries failed on a column or table that
// does not exist (measured on the full queries in the third round). The baseline is regenerated after
// every production migration, so a text read answers both. Account: docs/repeat-audit-2026-12-19.md.
import fs from 'node:fs';
import path from 'node:path';

export const BASELINE_PATH = 'supabase/schema/production.sql';

const CONSTRAINT_LINE = /^\s*(?:CONSTRAINT|PRIMARY KEY|UNIQUE|CHECK|FOREIGN KEY|EXCLUDE)\b/i;

/**
 * Every table in the baseline: Map<"schema.table", [{ name, type }]>. A bare table name is looked up
 * through `lookup`, which prefers public.
 */
export function parseBaseline(sql) {
  const tables = new Map();
  const text = String(sql).replace(/\r\n/g, '\n');
  const head = /^CREATE (?:UNLOGGED )?TABLE (?:IF NOT EXISTS )?("?[\w]+"?)\.("?[\w]+"?) \(\n/gm;
  let m;
  while ((m = head.exec(text))) {
    const schema = m[1].replace(/"/g, '');
    const table = m[2].replace(/"/g, '');
    const end = text.indexOf('\n)', head.lastIndex);
    if (end < 0) continue;
    const body = text.slice(head.lastIndex, end).split('\n');
    const columns = [];
    for (const raw of body) {
      const line = raw.trim().replace(/,$/, '');
      if (!line || CONSTRAINT_LINE.test(line)) continue;
      const col = line.match(/^("[^"]+"|[\w]+)\s+(.+)$/);
      if (!col) continue;
      const type = col[2].split(/\s+(?=(?:NOT NULL|DEFAULT|GENERATED|COLLATE|CONSTRAINT)\b)/)[0].trim();
      columns.push({ name: col[1].replace(/"/g, ''), type, notNull: /\bNOT NULL\b/.test(col[2]) });
    }
    tables.set(`${schema}.${table}`, columns);
  }
  return tables;
}

let cache;
/** The parsed baseline from `root`, read once per process. Null when the file is not there. */
export function loadBaseline(root = process.cwd()) {
  if (cache && cache.root === root) return cache.tables;
  const file = path.join(root, BASELINE_PATH);
  if (!fs.existsSync(file)) return null;
  const text = fs.readFileSync(file, 'utf8');
  cache = { root, text, tables: parseBaseline(text) };
  return cache.tables;
}

/** The baseline's raw text (views, functions, types), once `loadBaseline` has read it. */
export function baselineText(root = process.cwd()) {
  loadBaseline(root);
  return cache && cache.root === root ? cache.text : '';
}

/** `employees`, `public.employees` or `au.v_x` → its key in the baseline, or null. */
export function lookup(tables, name) {
  const n = String(name).replace(/"/g, '').trim().toLowerCase();
  if (tables.has(n)) return n;
  if (!n.includes('.')) {
    if (tables.has(`public.${n}`)) return `public.${n}`;
    const hits = [...tables.keys()].filter((k) => k.endsWith(`.${n}`));
    if (hits.length === 1) return hits[0];
  }
  return null;
}

/** One table's columns as the lines `node scripts/columns.mjs` prints. */
export function describe(tables, key) {
  const cols = tables.get(key) ?? [];
  return `${key} (${cols.length} columns)\n` + cols.map((c) => `  ${c.name}  ${c.type}${c.notNull ? '  not null' : ''}`).join('\n');
}

// ── The pre-flight: a name a query uses that the baseline says does not exist ───────────────────────
//
// Why: of 3,844 production execute_sql calls, 4-19 Dec 2026, 308 failed, and about 250 of those named a
// column or a table that does not exist (59 of the 224 queries on employees; `e.status` 8 times). Each
// cost a round trip, and the query after it was often a second guess. Account:
// docs/repeat-audit-2026-12-19.md, "The third round".
//
// It names only what it can place for certain, and says nothing about everything else:
//   - `alias.column` whose alias belongs to a baseline TABLE in this query (FROM, JOIN, UPDATE), when
//     none of the tables that alias names has the column;
//   - a bare column in a one-table query, in its select list, a WHERE comparison or an UPDATE's SET;
//   - a FROM / JOIN relation the baseline names nowhere, not even as a view or a function.
// Silent on: a CTE, a subquery or function alias, DDL or a `$$` body anywhere in the query, a quoted
// identifier holding a space, a catalogue relation (pg_*, information_schema, auth, storage…), and
// every unqualified name it cannot pin to one table.

const NOT_A_NAME = new Set(
  ('where on join left right inner outer full cross natural lateral using group order by limit offset union except ' +
    'intersect window having set returning for fetch and or with select tablesample as not null true false is in like ' +
    'ilike similar between exists case when then else end distinct all any some asc desc nulls first last current_date ' +
    'current_timestamp current_time current_user session_user localtime localtimestamp interval date time timestamp ' +
    'default values from into only array row collate escape unknown update delete insert conflict do nothing').split(' '),
);
/** The schemas the baseline holds; a relation in any other schema is never judged. */
const BASELINE_SCHEMAS = new Set(['public', 'au', 'private', 'analytics', 'recovery', 'internal']);
const FROM_FUNCTIONS = new Set(['extract', 'substring', 'substr', 'trim', 'overlay', 'position']);

/** The query lower-cased with comments and literals blanked, or null when it is not one the pre-flight reads. */
function readable(query) {
  let q = String(query || '');
  if (/\$[A-Za-z_]*\$/.test(q)) return null;
  // One left-to-right pass, so a `--` inside a literal (a Google place id) is not read as a comment.
  q = q.replace(/\/\*[\s\S]*?\*\/|--[^\n]*|(?:(?<!\w)[eE])?'(?:[^'\\]|''|\\.)*'/g, (m) => (m.startsWith("'") || /^[eE]'/.test(m) ? "''" : ' '));
  if (/"[^"]*[^\w"][^"]*"/.test(q)) return null;
  q = q.replace(/"(\w+)"/g, '$1').toLowerCase();
  if (/\b(?:create|alter|drop|comment\s+on|grant|revoke|truncate|copy|call)\b/.test(q)) return null;
  return q;
}

/** Is the `from` at `at` the word inside extract(… from …), trim(… from …), `is distinct from`? */
function notAFromClause(q, at) {
  if (/\bdistinct\s*$/.test(q.slice(Math.max(0, at - 20), at))) return true;
  let depth = 0;
  for (let i = at - 1; i >= 0; i--) {
    if (q[i] === ')') depth++;
    else if (q[i] === '(') {
      if (depth === 0) return FROM_FUNCTIONS.has((q.slice(Math.max(0, i - 20), i).match(/([a-z_]\w*)\s*$/) || [])[1]);
      depth--;
    }
  }
  return false;
}

function distance(a, b) {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const here = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = here;
    }
  }
  return row[b.length];
}

/** Up to six real names nearest `name`: ones sharing a word part first, then the closest spellings. */
export function nearest(name, candidates) {
  const parts = name.split('_').filter((p) => p.length > 2);
  return [...new Set(candidates)]
    .map((c) => ({ c, shared: parts.some((p) => c.includes(p)) ? 0 : 1, d: distance(name, c) }))
    .filter((x) => x.shared === 0 || x.d <= Math.max(2, Math.floor(name.length / 3)))
    .sort((a, b) => a.shared - b.shared || a.d - b.d)
    .slice(0, 6)
    .map((x) => x.c);
}

/**
 * The names `query` uses that the baseline says do not exist:
 * `[{ kind: 'column', ref, tables: [key…], near: [name…] } | { kind: 'relation', name, near: [name…] }]`.
 * Empty when there is nothing it can say for certain.
 */
export function unknownNames(query, tables, rawText = '') {
  const q = readable(query);
  if (!q || !tables) return [];
  const problems = [];
  const ctes = new Set();
  for (const m of q.matchAll(/(?:\bwith(?:\s+recursive)?|,)\s+([a-z_]\w*)\s*(?:\([^)]*\)\s*)?as\s+(?:not\s+)?(?:materialized\s+)?\(/g)) ctes.add(m[1]);
  const derived = new Set();
  for (const m of q.matchAll(/\)\s+(?:as\s+)?([a-z_]\w*)/g)) if (!NOT_A_NAME.has(m[1])) derived.add(m[1]);

  const aliases = new Map();
  const note = (alias, key) => {
    if (!aliases.has(alias)) aliases.set(alias, new Set());
    aliases.get(alias).add(key);
  };
  const relations = [];
  // FROM items that are not a baseline table name: a function call or a CTE. Any one of them can
  // supply a bare column, so the one-table bare-column check stands down.
  let otherItems = 0;
  const ITEM = /\s*(?:only\s+|lateral\s+)?([a-z_]\w*(?:\.[a-z_]\w*)?)(\s*\()?(?:\s+(?:as\s+)?([a-z_]\w*))?/y;
  const readItems = (from, allowList) => {
    let at = from;
    for (;;) {
      ITEM.lastIndex = at;
      const m = ITEM.exec(q);
      if (!m) return;
      const [, name, call, rawAlias] = m;
      const alias = rawAlias && !NOT_A_NAME.has(rawAlias) ? rawAlias : null;
      const bare = name.includes('.') ? name.split('.')[1] : name;
      if (call) {
        otherItems++;
        if (alias) note(alias, null);
      } else if (!name.includes('.') && ctes.has(name)) {
        otherItems++;
        note(alias ?? name, null);
      } else {
        relations.push(name);
        const key = lookup(tables, name);
        if (key) {
          note(alias ?? bare, key);
          if (alias) note(bare, key);
        } else {
          note(alias ?? bare, null);
          // An unqualified name resolves in public only (search_path), so `bricks` is unknown even
          // though `au.bricks`-style objects of that name could exist elsewhere.
          const schema = name.includes('.') ? name.split('.')[0] : 'public';
          const known = new RegExp(`(?:"${schema}"|\\b${schema})\\."?${bare}"?[\\s(,;)]`, 'i').test(rawText);
          if (BASELINE_SCHEMAS.has(schema) && !bare.startsWith('pg_') && !known && rawText) {
            problems.push({ kind: 'relation', name, near: nearest(bare, [...tables.keys()].map((k) => k.split('.')[1])) });
          }
        }
      }
      at = ITEM.lastIndex - (rawAlias && !alias ? rawAlias.length : 0);
      const comma = /\s*,/y;
      comma.lastIndex = at;
      if (!allowList || !comma.exec(q)) return;
      at = comma.lastIndex;
    }
  };
  for (const m of q.matchAll(/\b(from|join)\b/g)) if (!(m[1] === 'from' && notAFromClause(q, m.index))) readItems(m.index + m[0].length, true);
  for (const m of q.matchAll(/\bupdate\b/g)) if (!/\bdo\s+$/.test(q.slice(Math.max(0, m.index - 10), m.index))) readItems(m.index + m[0].length, false);
  for (const name of derived) note(name, null);

  const columnsOf = (key) => new Set((tables.get(key) ?? []).map((c) => c.name));
  for (const m of q.matchAll(/(?<![\w.$])([a-z_]\w*)\.([a-z_]\w*|\*)(?![\w.]|\s*\()/g)) {
    const [, alias, column] = m;
    const keys = aliases.get(alias);
    if (!keys || keys.has(null) || column === '*') continue;
    if ([...keys].some((k) => columnsOf(k).has(column))) continue;
    const ref = `${alias}.${column}`;
    if (problems.some((p) => p.ref === ref)) continue;
    problems.push({ kind: 'column', ref, tables: [...keys], near: nearest(column, [...keys].flatMap((k) => [...columnsOf(k)])) });
  }

  // A bare column, only in a query over ONE baseline table with no CTE, subquery, join or union.
  const only = relations.length === 1 ? lookup(tables, relations[0]) : null;
  if (only && otherItems === 0 && ctes.size === 0 && derived.size === 0 && !/\(\s*select\b|\bjoin\b|\bunion\b|\bexcept\b|\bintersect\b/.test(q)) {
    const cols = columnsOf(only);
    const bare = new Set();
    const list = q.match(/^\s*select\s+(?:distinct\s+)?([\s\S]*?)\s+from\b/);
    if (list) {
      let depth = 0;
      let item = '';
      const items = [];
      for (const ch of list[1]) {
        if (ch === '(') depth++;
        if (ch === ')') depth--;
        if (ch === ',' && depth === 0) {
          items.push(item);
          item = '';
        } else item += ch;
      }
      items.push(item);
      for (const it of items) {
        const m = it.trim().match(/^([a-z_]\w*)(?:\s+(?:as\s+)?[a-z_]\w*)?$/);
        if (m) bare.add(m[1]);
      }
    }
    const where = q.match(/\bwhere\b([\s\S]*?)(?:\bgroup\s+by\b|\border\s+by\b|\blimit\b|\breturning\b|$)/);
    if (where) {
      for (const m of where[1].matchAll(/(?:^|\(|\b(?:and|or|not)\b)\s*([a-z_]\w*)\s*(?:=|<>|!=|<=|>=|<|>|\bis\b|\bin\b|\blike\b|\bilike\b|\bbetween\b|\bnot\s+(?:in|like|ilike|between)\b)/g)) bare.add(m[1]);
    }
    const set = q.match(/\bset\b([\s\S]*?)(?:\bwhere\b|\breturning\b|$)/);
    if (set && /^\s*update\b/.test(q)) for (const m of set[1].matchAll(/(?:^|,)\s*([a-z_]\w*)\s*=/g)) bare.add(m[1]);
    for (const name of bare) {
      if (NOT_A_NAME.has(name) || cols.has(name) || problems.some((p) => p.ref === name)) continue;
      problems.push({ kind: 'column', ref: name, tables: [only], near: nearest(name, [...cols]) });
    }
  }
  return problems;
}

/** The table names a plain column lookup asks for, or null when it is anything more than that. */
export function plainColumnLookup(query) {
  const q = String(query || '')
    .replace(/--[^\n]*/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/;$/, '');
  if (!/\bfrom information_schema\.columns\b/i.test(q)) return null;
  if (/\bjoin\b|\bunion\b|\bwith\b|\(\s*select\b/i.test(q)) return null;
  if ((q.match(/\bfrom\b/gi) || []).length !== 1) return null;
  const where = q.match(/\bwhere (.+?)(?: group by .*| order by .*)?$/i);
  if (!where) return null;
  const names = [];
  let rest = where[1]
    .replace(/\btable_schema\s*=\s*'[\w]+'/gi, ' ')
    .replace(/\btable_schema\s+in\s*\(\s*'[\w]+'(?:\s*,\s*'[\w]+')*\s*\)/gi, ' ')
    .replace(/\btable_name\s*=\s*'([\w]+)'/gi, (_, n) => (names.push(n), ' '))
    .replace(/\btable_name\s+in\s*\(([^)]*)\)/gi, (_, list) => {
      for (const m of list.matchAll(/'([\w]+)'/g)) names.push(m[1]);
      return /^\s*'[\w]+'(?:\s*,\s*'[\w]+')*\s*$/.test(list) ? ' ' : ' BAD ';
    });
  rest = rest.replace(/\b(?:and|or)\b/gi, ' ').replace(/[()\s]/g, '');
  if (rest !== '' || names.length === 0) return null;
  return [...new Set(names)];
}
