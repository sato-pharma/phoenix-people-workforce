import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import { PRODUCTION_EXTENSIONS } from "../scripts/lib/schema-baseline.mjs";
import { costDrop, sortAdvice, WORTHWHILE_DROP } from "../scripts/lib/index-advice.mjs";
import { findJobSchedule } from "../src/lib/observability/job-schedule.ts";
import { stripComments, stripSqlComments } from "./support/comment-strip.ts";
import { cachedIsDirectory, cachedReaddir, cachedReadFile } from "./support/source-corpus.ts";

const ROOT = process.cwd();
const INSTALL = "supabase/migrations/20261215023127_pgaudit_and_index_advisor.sql";
const CAPTURE = "supabase/migrations/20261215023720_index_advice_plain_reads_only.sql";
const SKIPS = "supabase/migrations/20261215025035_index_advice_skips_covered.sql";
const OWN_CONNECTION = "supabase/migrations/20261215132258_index_advice_runs_on_its_own_connection.sql";
const ROUTE = "app/api/cron/db-health-snapshot/route.ts";
/** Every folder whose code can reach the database over a connection somebody else also uses. */
const CODE_ROOTS = ["app", "src", "scripts", "cloudflare", "infra", "supabase/functions"];
const CODE_FILE = /\.(?:[cm]?[jt]sx?)$/;
/** A CALL to the capture or its wrapper: the RPC name as a string, its REST path, or SQL text that runs it. */
const CAPTURE_CALL = /["'`]phx_capture_index_advice(?:_run)?["'`]|rpc\/phx_capture_index_advice|phx_capture_index_advice(?:_run)?\s*\(/i;

function read(rel: string) {
  return fs.readFileSync(path.join(ROOT, rel), "utf8");
}

type AdviceRow = { index_statements: string[] };

function codeFilesUnder(rel: string): string[] {
  const found: string[] = [];
  for (const name of cachedReaddir(path.join(ROOT, rel))) {
    if (name === "node_modules" || name.startsWith(".")) continue;
    const child = `${rel}/${name}`;
    if (cachedIsDirectory(path.join(ROOT, child))) found.push(...codeFilesUnder(child));
    else if (CODE_FILE.test(name)) found.push(child);
  }
  return found;
}

/**
 * The capture runs on a connection nothing else uses (15 Dec 2026).
 *
 * extensions.index_advisor() runs `deallocate all`. The db-health-snapshot route called the capture through
 * PostgREST, on one of PostgREST's pooled connections, so it dropped the prepared statements PostgREST keeps
 * there and the next requests on that connection failed with 26000 "prepared statement does not exist"
 * (/api/auth/pulse on production; 26 of 120 reads on staging after one capture). pg_cron runs it now.
 */
function assertTheCaptureRunsOnItsOwnConnection() {
  // 1. No code calls it: not the route that did, not any other route, service or script.
  const callers = CODE_ROOTS.flatMap(codeFilesUnder).filter((file) => {
    const source = cachedReadFile(path.join(ROOT, file));
    return source.includes("phx_capture_index_advice") && CAPTURE_CALL.test(stripComments(source));
  });
  assert.deepEqual(
    callers,
    [],
    "nothing in the code may run the index advice capture: index_advisor runs DEALLOCATE ALL, which breaks the pooled connection it is called through for every later request on it — pg_cron job phoenix-index-advice runs it",
  );
  const route = stripComments(read(ROUTE));
  assert.match(route, /await captureQueryStatsSnapshot\(\)/, "the route still takes the slow-query snapshot");
  assert.doesNotMatch(route, /index_?advice/i, "the snapshot route does not touch the index advice at all");

  // 2. The API cannot run it even if code tried: in migration order, the last word on each function's
  //    privileges takes EXECUTE from service_role, and a file that (re)defines one says so itself — a
  //    dropped and re-created function starts with service_role's default grant.
  const first = path.basename(OWN_CONNECTION);
  const since = cachedReaddir(path.join(ROOT, "supabase/migrations"))
    .filter((name) => name.endsWith(".sql") && name >= first)
    .sort()
    .map((name) => ({ name, sql: stripSqlComments(cachedReadFile(path.join(ROOT, "supabase/migrations", name))) }));
  assert.equal(since[0]?.name, first, "the migration that moved the capture is in the history");
  for (const fn of ["phx_capture_index_advice", "phx_capture_index_advice_run"]) {
    const privilege = new RegExp(`\\b(grant|revoke)\\b[^;]*\\bon function public\\.${fn}\\([^;]*;`, "gi");
    const defines = new RegExp(`\\b(?:create(?: or replace)?|drop) function (?:if exists )?public\\.${fn}\\(`, "i");
    let last = "";
    for (const { name, sql } of since) {
      const own = [...sql.matchAll(privilege)].map((match) => match[0].replace(/\s+/g, " "));
      if (defines.test(sql)) {
        assert.ok(own.some((statement) => /^revoke\b.*\bservice_role\b/i.test(statement)), `${name} defines ${fn} without taking EXECUTE from service_role`);
      }
      last = own.at(-1) ?? last;
    }
    assert.match(
      last,
      /^revoke execute on function .* from public, anon, authenticated, service_role;$/i,
      `${fn}: service_role must not hold EXECUTE, or PostgREST can run the capture on a pooled connection again`,
    );
  }
  for (const { name, sql } of since) {
    assert.doesNotMatch(
      sql,
      /\bgrant\b[^;]*\bon all (?:functions|routines) in schema public\b[^;]*\bservice_role\b/i,
      `${name} grants every public function to service_role, the index advice capture among them`,
    );
  }

  // 3. The newest body still only asks, and stops asking well inside the limit its own cron command sets.
  const newest = since.filter(({ sql }) => /create or replace function public\.phx_capture_index_advice\(/i.test(sql)).at(-1);
  assert.ok(newest, "the capture is defined");
  const bodyAt = newest.sql.search(/create or replace function public\.phx_capture_index_advice\(/i);
  const body = newest.sql.slice(bodyAt, newest.sql.indexOf("$$;", bodyAt));
  assert.doesNotMatch(body, /\bexecute\b/i, "the capture never runs dynamic SQL");
  assert.doesNotMatch(body, /\bcreate\s+(?:unique\s+)?index\b/i, "the capture never builds an index");
  assert.match(body, /phx_index_suggestion_covered_by\(stmt\)/, "every suggestion still goes through the coverage check");
  assert.match(body, /set_config\('hypopg\.use_real_oids',\s*'on',\s*true\)/i, "the body still sets use_real_oids");
  assert.match(body, /hypopg_reset\(\)/i, "every hypothetical index is still dropped after its query");
  const budget = /clock_timestamp\(\) - started > interval '(\d+) seconds' then\s+raise warning [^;]+;\s+exit;/i.exec(body);
  assert.ok(budget, "the capture stops asking once its time budget is spent, and keeps the answers it has");

  // 4. The limit is in the cron COMMAND: a `set statement_timeout` on a function does nothing over a
  //    direct connection, which is what pg_cron uses.
  const schedule = /cron\.schedule\(\s*'phoenix-index-advice',\s*'([^']+)',\s*'set statement_timeout = ''(\d+)s''; select public\.phx_capture_index_advice_run\(\);'\s*\)/i.exec(since[0].sql);
  assert.ok(schedule, "pg_cron job phoenix-index-advice runs the reporting wrapper under a statement limit of its own");
  assert.equal(schedule[1], "33 4,10,16,22 * * *", "four times a day, as the route did");
  assert.ok(Number(schedule[2]) - Number(budget[1]) >= 20, "the budget leaves room for the read in hand to finish before the limit cancels the whole run");

  // 5. A run that stops is noticed: the job is declared, so its silence is judged.
  assert.ok(findJobSchedule("phoenix-index-advice"), "phoenix-index-advice is declared in JOB_SCHEDULES");
}

export function runIndexAdviceAndPgauditTests() {
  // Comments are taken out first, so an assertion can never be satisfied by the comment explaining a line.
  const install = stripSqlComments(read(INSTALL));
  const capture = stripSqlComments(read(CAPTURE));

  // pgaudit logs schema and permission changes only. Reads and row writes would drown production's log.
  const auditSettings = [...install.matchAll(/alter role postgres set pgaudit\.log to '([^']*)'/gi)].map((m) => m[1]);
  assert.deepEqual(auditSettings, ["ddl, role"], "pgaudit.log is exactly 'ddl, role' — never all, read or write");
  assert.match(install, /alter role postgres set pgaudit\.log_relation to 'off'/i, "per-table audit lines stay off");

  // The capture only ASKS the advisor. It never builds an index and never runs dynamic SQL.
  for (const [name, code] of [["install", install], ["capture", capture]] as const) {
    const at = code.search(/create or replace function public\.phx_capture_index_advice/i);
    assert.ok(at >= 0, `${name}: the capture function is in the file`);
    const body = code.slice(at);
    assert.doesNotMatch(body, /\bexecute\s+(?!on\b)/i, `${name}: the capture never runs dynamic SQL`);
    assert.doesNotMatch(body, /\bcreate\s+(unique\s+)?index\b/i, `${name}: the capture never builds an index`);
  }

  // Service role only: the advisor sees every query text on the database.
  assert.match(
    install,
    /revoke execute on function public\.phx_capture_index_advice\(integer\) from public, anon, authenticated;/i,
    "no signed-in user can run the capture",
  );
  assert.match(install, /grant execute on function public\.phx_capture_index_advice\(integer\) to service_role;/i);
  assert.doesNotMatch(capture, /\bgrant\b[^;]*\bto\s+(anon|authenticated|public)\b/i, "the replacement grants nothing wider");

  // hypopg.use_real_oids is set inside the body. As a SET clause on the function it fails to apply
  // ("unrecognized configuration parameter") whenever hypopg is not yet loaded in the session.
  const fnAt = capture.search(/create or replace function/i);
  const header = capture.slice(fnAt, capture.indexOf("$$", fnAt));
  assert.doesNotMatch(header, /set\s+hypopg\./i, "no `set hypopg.use_real_oids` clause on the function");
  assert.match(capture, /set_config\('hypopg\.use_real_oids',\s*'on',\s*true\)/i, "the body sets use_real_oids for the transaction");
  assert.match(capture, /hypopg_reset\(\)/i, "every hypothetical index is dropped after its query");
  assert.match(capture, /pgrst_call/i, "PostgREST's function-call wrappers are left out (track = top hides their work)");

  // A suggestion an existing index already covers is never offered (owner, 15 Dec 2026). Covered means: same
  // table, same method, a VALID index with NO predicate, whose leading key columns are the suggested ones.
  const skips = stripSqlComments(read(SKIPS));
  const coverAt = skips.search(/create or replace function public\.phx_index_suggestion_covered_by\(p_statement text\)/i);
  assert.ok(coverAt >= 0, "the coverage check exists");
  const cover = skips.slice(coverAt, skips.indexOf("$$;", coverAt));
  assert.match(cover, /\bi\.indisvalid\b/, "an index still being built (invalid) covers nothing");
  assert.match(cover, /\bi\.indpred is null\b/, "a partial index covers only its own rows, so it never counts");
  assert.match(cover, /am\.amname = p\.method/, "a btree suggestion is covered only by a btree");
  assert.match(cover, /i\.indkey\[k\.n\]/, "the suggested columns are compared with the index's LEADING key columns, in order");
  // (Its pattern names "CREATE INDEX ON …", the text it parses, so only dynamic SQL is ruled out here.)
  assert.doesNotMatch(cover, /\bexecute\b/i, "the check only reads the catalogue");
  assert.match(cover, /^\s*language sql\s*$/im, "a plain SQL function: it cannot run a statement it reads");
  const skipCapture = skips.slice(skips.search(/create or replace function public\.phx_capture_index_advice/i));
  assert.match(skipCapture, /phx_index_suggestion_covered_by\(stmt\)/, "every suggestion goes through the coverage check");
  assert.match(skipCapture, /insert into public\.pg_index_advice \([^)]*\bindex_statements, covered\b/, "covered suggestions are kept apart, never dropped silently");
  assert.doesNotMatch(skipCapture, /\bexecute\s+(?!on\b)/i, "the capture never runs dynamic SQL");
  assert.doesNotMatch(skipCapture, /\bcreate\s+(unique\s+)?index\b/i, "the capture never builds an index");
  for (const fn of ["phx_index_suggestion_covered_by\\(text\\)", "phx_capture_index_advice\\(integer\\)"]) {
    assert.match(skips, new RegExp(`revoke execute on function public\\.${fn} from public, anon, authenticated;`, "i"), `${fn}: no signed-in user runs it`);
    assert.match(skips, new RegExp(`grant execute on function public\\.${fn} to service_role;`, "i"));
  }
  const script = stripComments(read("scripts/index-advice.mjs"));
  assert.match(script, /index_statements,covered,errors/, "the script reads the covered column");

  assertTheCaptureRunsOnItsOwnConnection();

  // The restore baseline creates hypopg before index_advisor, which requires it.
  const names = PRODUCTION_EXTENSIONS.map((e: { name: string }) => e.name);
  for (const ext of ["hypopg", "index_advisor", "pgaudit"]) assert.ok(names.includes(ext), `${ext} is in the restore baseline`);
  assert.ok(names.indexOf("hypopg") < names.indexOf("index_advisor"), "hypopg is created before index_advisor");
  const pgaudit = PRODUCTION_EXTENSIONS.find((e: { name: string }) => e.name === "pgaudit") as { schema?: string } | undefined;
  assert.equal(pgaudit?.schema, "extensions", "pgaudit is restored in extensions, where 20261229124206 moved it");

  // What scripts/index-advice.mjs calls worth building, through the script's own judgement.
  assert.equal(WORTHWHILE_DROP, 0.2);
  assert.equal(costDrop({ total_cost_before: 100, total_cost_after: 50 }), 0.5);
  assert.equal(costDrop({ total_cost_before: 0, total_cost_after: 0 }), 0, "a zero cost is no drop, not a division by zero");
  assert.equal(costDrop({ total_cost_before: null, total_cost_after: null }), 0, "an errored row has no cost");
  const sorted = sortAdvice([
    { total_cost_before: 100, total_cost_after: 81, index_statements: ["a"], errors: [] },
    { total_cost_before: 100, total_cost_after: 80, index_statements: ["b"], errors: [] },
    { total_cost_before: 100, total_cost_after: 10, index_statements: ["c"], errors: [] },
    { total_cost_before: null, total_cost_after: null, index_statements: [], errors: ["syntax error"] },
  ]);
  assert.deepEqual(sorted.worthwhile.map((r: AdviceRow) => r.index_statements[0]), ["c", "b"], "exactly 20% counts, biggest drop first");
  assert.deepEqual(sorted.minor.map((r: AdviceRow) => r.index_statements[0]), ["a"]);
  assert.equal(sorted.errored.length, 1);
}
