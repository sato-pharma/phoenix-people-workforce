// scripts/index-advice.mjs: what the index advisor last said about production's slowest plain reads.
//
// Usage:
//   node scripts/index-advice.mjs          the newest capture, the worthwhile suggestions first
//
// READ-ONLY: one read of public.pg_index_advice on PRODUCTION, with the service role from .env.local, and only when
// the URL beside that key names production (a staging URL would read staging's table and say nothing true about
// production). It never builds an index: the suggestions are for a person to judge and ship as a migration.
//
// Suggestions an existing index already covers are not offered: the capture moves them to `covered` and this
// script lists them under the row they came from (20261215025035_index_advice_skips_covered.sql).
//
// Where the rows come from: pg_cron job phoenix-index-advice, four times a day inside the database. Nothing here or
// in the app may run that capture: it breaks the pooled connection it runs on
// (supabase/migrations/20261215132258_index_advice_runs_on_its_own_connection.sql).

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { sortAdvice, costDrop } from "./lib/index-advice.mjs";
import { refuseArguments } from "./lib/refuse-arguments.mjs";
import { PRODUCTION_PROJECT_REF, projectRefFromUrl } from "./lib/supabase-project-refs.mjs";

refuseArguments({
  name: "index-advice",
  usage: [
    "node scripts/index-advice.mjs",
    "",
    "Prints the newest index advice for production's slowest plain reads (public.pg_index_advice),",
    "the suggestions that cut the planned cost by 20% or more first. Read-only; it builds nothing.",
  ].join("\n"),
});

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// Loaded by hand rather than via a dependency, as post-deploy-errors.mjs does: this runs from a bare worktree,
// where `pnpm exec` is banned. A variable already set in the environment wins.
function loadEnvFile(file) {
  if (!fs.existsSync(file)) return;
  for (const rawLine of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq < 0) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    if (!(key in process.env)) process.env[key] = value;
  }
}
loadEnvFile(path.join(ROOT, ".env.local"));

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
const ref = projectRefFromUrl(url);
if (!url || !key || ref !== PRODUCTION_PROJECT_REF) {
  console.error("index-advice: REFUSED — this reads PRODUCTION only, and .env.local does not hold production's URL and service key.");
  console.error(`  NEXT_PUBLIC_SUPABASE_URL names ${ref ?? "no Supabase project"}; the service key is ${key ? "set" : "not set"}.`);
  console.error("  Without them, read it through the Supabase MCP on production:");
  console.error("  select * from public.pg_index_advice order by captured_at desc, mean_exec_ms desc limit 30;");
  process.exit(5);
}

const headers = { apikey: key, Authorization: `Bearer ${key}` };
const base = `${url.replace(/\/+$/, "")}/rest/v1/pg_index_advice`;

const newestRes = await fetch(`${base}?select=captured_at&order=captured_at.desc&limit=1`, { headers });
if (!newestRes.ok) {
  console.error(`index-advice: the read failed (HTTP ${newestRes.status}): ${(await newestRes.text()).slice(0, 300)}`);
  process.exit(5);
}
const newest = await newestRes.json();
if (newest.length === 0) {
  console.log("index-advice: no capture yet. The pg_cron job phoenix-index-advice writes one at 33 minutes past 00, 06, 12 and 18 Cairo.");
  process.exit(0);
}

// One capture run writes all its rows in one transaction, so they share captured_at to the microsecond.
const capturedAt = newest[0].captured_at;
const rowsRes = await fetch(
  `${base}?select=queryid,query_sample,calls,mean_exec_ms,total_cost_before,total_cost_after,index_statements,covered,errors&captured_at=eq.${encodeURIComponent(capturedAt)}`,
  { headers },
);
if (!rowsRes.ok) {
  console.error(`index-advice: the read failed (HTTP ${rowsRes.status}): ${(await rowsRes.text()).slice(0, 300)}`);
  process.exit(5);
}
const rows = await rowsRes.json();

const cairo = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Cairo", dateStyle: "medium", timeStyle: "short" }).format(new Date(capturedAt));
const { withAdvice, worthwhile, minor, errored } = sortAdvice(rows);

console.log(`Index advice captured ${cairo} (Cairo): ${rows.length} slow plain reads asked, ${withAdvice.length} with a suggestion, ${worthwhile.length} worth building.`);

function print(r) {
  const pct = Math.round(costDrop(r) * 100);
  console.log("");
  console.log(`  ${Number(r.mean_exec_ms).toFixed(0)} ms a call, ${r.calls} calls · planned cost ${Number(r.total_cost_before).toFixed(0)} → ${Number(r.total_cost_after).toFixed(0)} (−${pct}%)`);
  console.log(`  query: ${String(r.query_sample ?? "").replace(/\s+/g, " ").slice(0, 400)}`);
  for (const s of r.index_statements) console.log(`  index: ${s}`);
  for (const c of r.covered ?? []) console.log(`  already there: ${c}`);
  if ((r.covered ?? []).length) console.log("  (the planned cost above was measured with the covered suggestions included)");
}

if (worthwhile.length) {
  console.log("\nWORTH BUILDING (the planned cost drops by 20% or more) — ship each as a migration, never by hand:");
  worthwhile.forEach(print);
}
if (minor.length) {
  console.log("\nMINOR (under 20% — usually not worth the write cost of another index):");
  minor.forEach(print);
}
if (errored.length) {
  console.log(`\n${errored.length} read(s) the advisor could not plan (recorded, not a failure of the capture):`);
  for (const r of errored) console.log(`  ${String(r.query_sample ?? "").replace(/\s+/g, " ").slice(0, 160)} — ${r.errors.join("; ").slice(0, 200)}`);
}
const coveredCount = rows.reduce((sum, r) => sum + (r.covered ?? []).length, 0);
if (coveredCount) console.log(`\n${coveredCount} suggestion(s) left out because production already has an index that starts with those columns.`);
if (!withAdvice.length) console.log("\nNo new index would help any of them.");
