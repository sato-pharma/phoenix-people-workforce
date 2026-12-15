import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import { stripSqlComments } from "./support/comment-strip.ts";

const MIGRATIONS = path.join(process.cwd(), "supabase/migrations");
const SETTING = /alter\s+role\s+authenticator\s+(?:set\s+pgrst\.db_prepared_statements\s*(?:=|to)\s*'?(\w+)'?|reset\s+(?:pgrst\.db_prepared_statements|all))/gi;

/**
 * PostgREST keeps no prepared statements (15 Dec 2026).
 *
 * It never drops one before its connection is recycled, so ~343 query shapes on each of 29 connections filled the
 * production machine's memory until it stopped answering at 16:49 Cairo. The setting lives on a database role, where
 * no code can see it, so the LAST migration that names it must be the one that turns it off.
 */
export function runApiConnectionsKeepNoSavedQueriesTests() {
  const settings: { file: string; value: string }[] = [];
  for (const file of fs.readdirSync(MIGRATIONS).filter((name) => name.endsWith(".sql")).sort()) {
    const raw = fs.readFileSync(path.join(MIGRATIONS, file), "utf8");
    if (!/alter\s+role\s+authenticator/i.test(raw)) continue;
    for (const match of stripSqlComments(raw).matchAll(SETTING)) settings.push({ file, value: match[1] ?? "reset" });
  }
  const last = settings.at(-1);
  assert.ok(last, "a migration turns PostgREST's prepared statements off");
  assert.equal(last.value, "false", `${last.file} turns PostgREST's prepared statements back on: every pooled connection then fills with saved plans until production runs out of memory`);
  assert.match(
    stripSqlComments(fs.readFileSync(path.join(MIGRATIONS, last.file), "utf8")),
    /notify\s+pgrst\s*,\s*'reload config'/i,
    "PostgREST reads the setting only when it reloads its config",
  );
}
