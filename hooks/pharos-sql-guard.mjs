#!/usr/bin/env node
// PreToolUse guard — a Phoenix session may READ the "Supabase PHAROS" connector, never write to it
// (14 Dec 2026, Claude-setup audit item 8, the owner's "fix audit items 1 to 8").
//
// Why a hook: the desktop app ignores `disabledMcpServers` for claude.ai connectors, so PHAROS's tools load in every
// Phoenix session (memory note the-app-ignores-disabledmcpservers-for-claude-ai-connectors). PHAROS is a different
// database (ljlrnprrimzvmxrzlwjk, not Phoenix production or staging); a Phoenix session has no business changing it.
// The connector has no apply_migration; its two tools that can write are execute_sql and run_notebook.
//   - cwd outside F:\Phoenix Workforce        → silent (the FTP-Portal and PHAROS sessions keep full use)
//   - run_notebook                            → DENIED (a notebook can hold any statement)
//   - execute_sql that is provably read-only  → silent (the normal checks decide)
//   - any other execute_sql                   → DENIED
// Fails CLOSED inside Phoenix: if the call cannot be read, it is denied. Cases: node pharos-sql-guard.mjs selftest
import { readFileSync } from "node:fs";
import { isReadOnlySql } from "./lib-readonly.mjs";

const PHAROS = "mcp__3dd8ba07-85b3-46c3-b3f0-55db1a2530fc__";
const PHOENIX_ROOT = "f:/phoenix workforce/";
const WHY =
  "A Phoenix session only READS the Supabase PHAROS connector (a separate database, not Phoenix). Writes to PHAROS " +
  "are made from a PHAROS session; for Phoenix data use the supabase-production or supabase-staging tools.";

export function pharosDecision(input) {
  const tool = String(input?.tool_name || "");
  if (!tool.startsWith(PHAROS)) return null;
  const cwd = String(input?.cwd || "").replace(/\\/g, "/").toLowerCase();
  if (!(cwd + "/").startsWith(PHOENIX_ROOT)) return null;
  const name = tool.slice(PHAROS.length);
  if (name === "run_notebook") return { deny: true, why: "run_notebook" };
  if (name !== "execute_sql") return null;
  let readOnly = false;
  try { readOnly = isReadOnlySql(input?.tool_input?.query); } catch {}
  return readOnly ? null : { deny: true, why: "execute_sql that is not read-only" };
}

function selftest() {
  const call = (name, query, cwd = "F:\\Phoenix Workforce\\phoenix-workforce") => ({ tool_name: PHAROS + name, cwd, tool_input: { query } });
  const cases = [
    ["select passes", call("execute_sql", "select 1"), false],
    ["select with a comment that says delete passes", call("execute_sql", "-- delete everything\nselect count(*) from cases"), false],
    ["string holding DROP passes", call("execute_sql", "select * from t where note = 'drop table x'"), false],
    ["delete denied", call("execute_sql", "delete from audit_guard_probe_does_not_exist where false"), true],
    ["update denied", call("execute_sql", "UPDATE cases SET status = 'x'"), true],
    ["select then delete denied", call("execute_sql", "select 1; delete from t"), true],
    ["write CTE denied", call("execute_sql", "with d as (delete from t returning id) select * from d"), true],
    ["select into denied", call("execute_sql", "select * into copy_t from t"), true],
    ["nextval denied", call("execute_sql", "select nextval('s')"), true],
    ["DDL denied", call("execute_sql", "create table x (id int)"), true],
    ["dollar-quoted DO block denied", call("execute_sql", "do $$ begin delete from t; end $$"), true],
    ["empty query denied", call("execute_sql", ""), true],
    ["run_notebook denied", call("run_notebook", undefined), true],
    ["a worktree is Phoenix too", call("execute_sql", "delete from t", "F:/Phoenix Workforce/phoenix-workforce/_wt-x"), true],
    ["outside Phoenix untouched", call("execute_sql", "delete from t", "F:\\FTP-Portal"), false],
    ["other connectors untouched", { tool_name: "mcp__supabase-production__execute_sql", cwd: "F:\\Phoenix Workforce\\phoenix-workforce", tool_input: { query: "delete from t" } }, false],
    ["PHAROS reads untouched", { tool_name: PHAROS + "list_tables", cwd: "F:\\Phoenix Workforce\\phoenix-workforce", tool_input: {} }, false],
  ];
  let fail = 0;
  for (const [name, input, wantDeny] of cases) {
    const got = Boolean(pharosDecision(input)?.deny);
    if (got !== wantDeny) { fail++; console.log(`FAIL ${name}: wanted ${wantDeny ? "deny" : "pass"}, got ${got ? "deny" : "pass"}`); }
  }
  console.log(`${cases.length - fail}/${cases.length} PHAROS guard cases pass`);
  process.exit(fail ? 1 : 0);
}

if (process.argv[2] === "selftest") selftest();

// Only the PHAROS write tools are routed here (dispatch.json), so a call that cannot be read is refused.
let decision;
try {
  decision = pharosDecision(JSON.parse(readFileSync(0, "utf8") || "{}"));
} catch (e) {
  if (e?.[Symbol.for("phx.hook-exit")]) throw e;
  decision = { deny: true, why: "the guard could not read the call" }; // fail closed
}
if (decision?.deny) {
  process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: `${WHY} (refused: ${decision.why})` } }));
}
process.exit(0);
