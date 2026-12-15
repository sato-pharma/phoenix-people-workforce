import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import { PRODUCTION_EXTENSIONS } from "../scripts/lib/schema-baseline.mjs";
import { costDrop, sortAdvice, WORTHWHILE_DROP } from "../scripts/lib/index-advice.mjs";
import { stripComments, stripSqlComments } from "./support/comment-strip.ts";

const ROOT = process.cwd();
const INSTALL = "supabase/migrations/20261215023127_pgaudit_and_index_advisor.sql";
const CAPTURE = "supabase/migrations/20261215023720_index_advice_plain_reads_only.sql";
const SKIPS = "supabase/migrations/20261215025035_index_advice_skips_covered.sql";
const ROUTE = "app/api/cron/db-health-snapshot/route.ts";

function read(rel: string) {
  return fs.readFileSync(path.join(ROOT, rel), "utf8");
}

type AdviceRow = { index_statements: string[] };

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

  // The nightly route: the snapshot first, then the advice, and an advice failure never fails the job.
  const route = stripComments(read(ROUTE));
  const snapshotAt = route.indexOf("await captureQueryStatsSnapshot()");
  const adviceAt = route.indexOf("await captureIndexAdvice()");
  const pingAt = route.indexOf('pingDeadMansSwitch(JOB_SLUG, "success")');
  assert.ok(snapshotAt > 0 && adviceAt > snapshotAt, "the advice runs after the snapshot is kept");
  assert.ok(pingAt > adviceAt, "the success ping comes after the advice attempt");
  const adviceTry = route.slice(route.lastIndexOf("try", adviceAt), pingAt);
  assert.match(adviceTry, /catch \(error\)/, "the advice has its own catch, so its failure cannot reach the job's catch");
  assert.match(adviceTry, /index_advice_failed/, "an advice failure is logged under its own event");

  // The restore baseline creates hypopg before index_advisor, which requires it.
  const names = PRODUCTION_EXTENSIONS.map((e: { name: string }) => e.name);
  for (const ext of ["hypopg", "index_advisor", "pgaudit"]) assert.ok(names.includes(ext), `${ext} is in the restore baseline`);
  assert.ok(names.indexOf("hypopg") < names.indexOf("index_advisor"), "hypopg is created before index_advisor");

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
