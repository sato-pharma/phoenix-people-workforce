#!/usr/bin/env node
// PreToolUse(execute_sql): a query that only asks which columns a table has is answered from the
// committed schema baseline (supabase/schema/production.sql) instead of the database.
//
// Why: 855 such lookups in 89 sessions in the two weeks to 19 Dec 2026, each a round trip to
// production for a fact the repo already holds — the baseline is regenerated after every production
// migration. The answer is the same list `node scripts/columns.mjs <table>` prints.
//
// It answers ONLY a plain lookup: `information_schema.columns`, filtered by table_schema / table_name
// and nothing else. A pattern (ilike), a join, any other filter, or a table the baseline does not
// hold (a view, or one newer than the last refresh) goes to the database untouched. A query carrying
// the comment `-- live` always goes to the database. Fails open: any error lets the call through.
// Account: docs/repeat-audit-2026-12-19.md. Pinned by tests/repeat-guards.test.ts.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, loadBaseline, lookup, plainColumnLookup } from '../../scripts/lib/schema-columns.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

try {
  const input = JSON.parse(fs.readFileSync(0, 'utf8') || '{}');
  const query = input?.tool_input?.query;
  if (!/__execute_sql$/.test(String(input?.tool_name || '')) || /--\s*live\b/i.test(String(query || ''))) process.exit(0);
  const names = plainColumnLookup(query);
  if (!names) process.exit(0);
  const tables = loadBaseline(ROOT);
  if (!tables) process.exit(0);
  const keys = names.map((n) => lookup(tables, n));
  if (keys.some((k) => !k)) process.exit(0);
  const answer = keys.map((k) => describe(tables, k)).join('\n\n');
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'deny',
        permissionDecisionReason:
          'Answered from supabase/schema/production.sql, with no database call (the baseline is ' +
          'regenerated after every production migration). This is the answer to the query:\n\n' +
          answer +
          '\n\nNext time run `node scripts/columns.mjs ' + names.join(' ') + '` (it takes several tables at once). ' +
          'To read the live catalogue anyway, add the comment `-- live` to the query.',
      },
    }),
  );
  process.exit(0);
} catch (e) {
  if (e?.[Symbol.for('phx.hook-exit')]) throw e;
  process.exit(0);
}
