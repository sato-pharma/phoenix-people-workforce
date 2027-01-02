import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

/**
 * THE SUPABASE ADVISOR STAYS AT ZERO, UNUSED INDEXES ASIDE (owner, 2 Jan 2027).
 *
 * Production read 1,273 findings that night; 20270102013745 to 20270102013754 cleared every category SQL can clear.
 * Each comes back by ordinary work, so what is pinned here is what keeps it out: the migration check that refuses a
 * server-only table with no policy (RUN, not read), the floors of zero, and the drop list's own safety rule.
 * Account: docs/security/supabase-advisor-baseline.md, "2 January 2027".
 */

const MIGRATIONS = "supabase/migrations";
const INDEX_FILE = `${MIGRATIONS}/20270102013752_advisor_index_keys_and_drop_dead_indexes.sql`;
const REBUILD_FILE = "supabase/scripts/20270102_recreate_dropped_unused_indexes.sql";

const read = (file: string) => readFileSync(file, "utf8").replace(/\r\n/g, "\n");

/** The real scripts/check-migrations.mjs, run over a folder holding only these files. */
function checkMigrations(files: Record<string, string>): { status: number | null; output: string } {
  const scaffold = mkdtempSync(path.join(tmpdir(), "advisor-zero-"));
  try {
    mkdirSync(path.join(scaffold, "scripts"), { recursive: true });
    mkdirSync(path.join(scaffold, MIGRATIONS), { recursive: true });
    const script = path.join(scaffold, "scripts", "check-migrations.mjs");
    copyFileSync("scripts/check-migrations.mjs", script);
    for (const [name, sql] of Object.entries(files)) writeFileSync(path.join(scaffold, MIGRATIONS, name), sql);
    const run = spawnSync(process.execPath, [script], { encoding: "utf8" });
    return { status: run.status, output: `${run.stdout}${run.stderr}` };
  } finally {
    rmSync(scaffold, { recursive: true, force: true });
  }
}

const TABLE = "create table public.widgets (id uuid primary key);\nalter table public.widgets enable row level security;\n";
const POLICY =
  "create policy server_only_no_browser_access on public.widgets as restrictive for all to anon, authenticated using (false) with check (false);\n";

export function runAdvisorStaysAtZeroTests() {
  // ── a new server-only table says so, or the migration check refuses it ───────────────────────
  const silent = checkMigrations({ "20270201000000_widgets.sql": TABLE });
  assert.equal(silent.status, 1, `row level security with no policy must fail the check: ${silent.output}`);
  assert.match(silent.output, /public\.widgets with row level security and no policy/);
  assert.match(silent.output, /server_only_no_browser_access/, "the refusal hands over the line to add");

  assert.equal(checkMigrations({ "20270201000000_widgets.sql": TABLE + POLICY }).status, 0, "with the policy it passes");
  assert.equal(
    checkMigrations({ "20270201000000_widgets.sql": TABLE, "20270201000100_widgets_policy.sql": POLICY }).status,
    0,
    "the policy may sit in a later migration, which is the only repair once the first has been applied",
  );
  assert.equal(
    checkMigrations({ "20270201000000_widgets.sql": TABLE + `-- ${POLICY}` }).status,
    1,
    "a commented-out policy is not one",
  );
  assert.equal(
    checkMigrations({ "20261201000000_widgets.sql": TABLE }).status,
    0,
    "history before the rule is not re-judged: those tables got their policy from 20270102013745",
  );

  // ── the floors ───────────────────────────────────────────────────────────────────────────────
  const baseline = JSON.parse(read("scripts/advisor-baseline.json")) as {
    categories: Record<string, { accepted: number }>;
  };
  for (const category of [
    "rls_enabled_no_policy",
    "no_primary_key",
    "unindexed_foreign_keys",
    "function_search_path_mutable",
    "extension_in_public",
    "authenticated_security_definer_function_executable",
  ]) {
    assert.equal(baseline.categories[category]?.accepted, 0, `${category} is held at zero, never at "what exists today"`);
  }

  // ── the dropped indexes: each once, each rebuildable, none the last one behind a foreign key ──
  const sql = read(INDEX_FILE);
  const list = /array array\[\n([\s\S]*?)\n {2}\] loop/.exec(sql);
  assert.ok(list, "the drop list is an explicit array of names");
  const dropped = [...list[1].matchAll(/'([a-z0-9_]+)'/g)].map((hit) => hit[1]);
  assert.equal(dropped.length, 204);
  assert.equal(new Set(dropped).size, 204, "each name once");
  const rebuilt = new Set(
    [...read(REBUILD_FILE).matchAll(/^create index if not exists ([a-z0-9_]+) on public\./gim)].map((hit) => hit[1]),
  );
  assert.deepEqual(dropped.filter((name) => !rebuilt.has(name)), [], "every dropped index has its rebuild line");
  assert.match(
    sql,
    /k\.contype = 'f'[\s\S]*?and not exists \([\s\S]*?o\.indexrelid <> i\.indexrelid[\s\S]*?o\.indpred is null/,
    "the last full index behind a foreign key is skipped whatever the list says",
  );
  for (const kept of ["sos_rows_norm_product_code_idx", "ireports360_visits_agent_crm_id_idx", "idx_salary_structure_effective"]) {
    assert.ok(!dropped.includes(kept), `${kept} is kept by a written rule`);
  }
}
