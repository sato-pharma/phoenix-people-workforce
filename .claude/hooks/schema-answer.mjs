#!/usr/bin/env node
// PreToolUse(execute_sql): two answers from the committed schema baseline (supabase/schema/production.sql)
// instead of a round trip to the database.
//
// 1. A query that only asks which columns a table has is answered from the baseline.
//    Why: 855 such lookups in 89 sessions in the two weeks to 19 Dec 2026, each a round trip to
//    production for a fact the repo already holds — the baseline is regenerated after every production
//    migration. The answer is the same list `node scripts/columns.mjs <table>` prints.
//    It answers ONLY a plain lookup: `information_schema.columns`, filtered by table_schema / table_name
//    and nothing else. A pattern (ilike), a join, any other filter, or a table the baseline does not
//    hold (a view, or one newer than the last refresh) goes to the database untouched.
//
// 2. A PRODUCTION query that names a column or a table the baseline does not hold is turned back before
//    it runs, with that table's real columns and the nearest names (the pre-flight, `unknownNames`).
//    Why: of 3,844 production execute_sql calls, 4-19 Dec 2026, 308 failed and about 250 of them named a
//    column or a table that does not exist; replayed on the full queries the pre-flight catches 125 of
//    186 such failures and flags none of the 2,655 queries that worked.
//
// Both answer PRODUCTION calls only: the staging database can hold a newer shape than the baseline.
//
// A query carrying the comment `-- live` always goes to the database (a column added since the last
// baseline refresh). Fails open: any error lets the call through.
// Account: docs/repeat-audit-2026-12-19.md ("The third round" for 2). Pinned by tests/repeat-guards.test.ts.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { baselineText, describe, loadBaseline, lookup, plainColumnLookup, unknownNames } from '../../scripts/lib/schema-columns.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

const deny = (reason) => {
  process.stdout.write(
    JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason } }),
  );
  process.exit(0);
};

try {
  const input = JSON.parse(fs.readFileSync(0, 'utf8') || '{}');
  const tool = String(input?.tool_name || '');
  const query = input?.tool_input?.query;
  // Production only: the staging database can hold a newer shape than the production baseline.
  if (tool !== 'mcp__supabase-production__execute_sql' || /--\s*live\b/i.test(String(query || ''))) process.exit(0);
  const tables = loadBaseline(ROOT);
  if (!tables) process.exit(0);

  const names = plainColumnLookup(query);
  if (names) {
    const keys = names.map((n) => lookup(tables, n));
    if (keys.some((k) => !k)) process.exit(0);
    deny(
      'Answered from supabase/schema/production.sql, with no database call (the baseline is ' +
        'regenerated after every production migration). This is the answer to the query:\n\n' +
        keys.map((k) => describe(tables, k)).join('\n\n') +
        '\n\nNext time run `node scripts/columns.mjs ' + names.join(' ') + '` (it takes several tables at once). ' +
        'To read the live catalogue anyway, add the comment `-- live` to the query.',
    );
  }

  const problems = unknownNames(query, tables, baselineText(ROOT));
  if (problems.length === 0) process.exit(0);
  const lines = [];
  const shown = new Set();
  for (const p of problems) {
    if (p.kind === 'column') {
      lines.push(`- \`${p.ref}\` is not a column of ${p.tables.join(' or ')}.` + (p.near.length ? ` Nearest: ${p.near.join(', ')}.` : ''));
      for (const k of p.tables) shown.add(k);
    } else {
      lines.push(`- \`${p.name}\` is not a table, view or function in the baseline.` + (p.near.length ? ` Nearest tables: ${p.near.join(', ')}.` : ''));
    }
  }
  deny(
    'Not run: supabase/schema/production.sql says this query names something production does not have, ' +
      'so it would fail with 42703 or 42P01.\n' +
      lines.join('\n') +
      (shown.size ? '\n\n' + [...shown].map((k) => describe(tables, k)).join('\n\n') : '') +
      '\n\nFix the name and run it again. If the column is newer than the last baseline refresh, add the comment ' +
      '`-- live` to the query and it goes to the database untouched.',
  );
} catch (e) {
  if (e?.[Symbol.for('phx.hook-exit')]) throw e;
  process.exit(0);
}
