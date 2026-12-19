#!/usr/bin/env node
// Print a production table's real columns from the committed schema baseline — no database call.
//
//   node scripts/columns.mjs employees phoenix_crm_places      columns of each table
//   node scripts/columns.mjs --like pharmacy                    the tables whose name contains it
//
// Reads supabase/schema/production.sql (regenerated after every production migration). A table that
// is not in it — a view, or one created since the last refresh — is named as missing, so the caller
// knows to ask information_schema for that one only. Account: docs/repeat-audit-2026-12-19.md.
import { refuseUnknownFlags } from "./lib/refuse-arguments.mjs";
import { describe, loadBaseline, lookup } from './lib/schema-columns.mjs';

refuseUnknownFlags({ name: 'columns', entry: import.meta.url, known: ['--like', '--help'] });

const args = process.argv.slice(2);
if (args.length === 0 || args.includes('--help')) {
  console.log('usage: node scripts/columns.mjs <table> [table …]   |   node scripts/columns.mjs --like <text>');
  process.exit(args.length === 0 ? 2 : 0);
}

const tables = loadBaseline();
if (!tables) {
  console.error('supabase/schema/production.sql is not in this checkout — run from the repo root.');
  process.exit(2);
}

if (args[0] === '--like') {
  const needle = String(args[1] ?? '').toLowerCase();
  if (!needle) {
    console.error('--like needs a word, e.g. --like pharmacy');
    process.exit(2);
  }
  const hits = [...tables.keys()].filter((k) => k.includes(needle)).sort();
  console.log(hits.length ? hits.join('\n') : `no table name contains "${needle}"`);
  process.exit(hits.length ? 0 : 1);
}

let missing = 0;
for (const name of args) {
  const key = lookup(tables, name);
  if (!key) {
    missing += 1;
    console.log(`${name}: not in the schema baseline (a view, or newer than the last refresh) — ask information_schema for this one`);
    continue;
  }
  console.log(describe(tables, key));
}
process.exit(missing ? 1 : 0);
