// The columns of a production table, read from the committed schema baseline
// (supabase/schema/production.sql) instead of a round trip to the database.
//
// Why: in the two weeks to 19 Dec 2026 sessions asked production's information_schema for a table's
// columns 855 times, in 89 sessions, and guessed a column that does not exist about 70 times. The
// baseline is regenerated after every production migration, so a text read answers it.
// Account: docs/repeat-audit-2026-12-19.md.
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
  cache = { root, tables: parseBaseline(fs.readFileSync(file, 'utf8')) };
  return cache.tables;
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
