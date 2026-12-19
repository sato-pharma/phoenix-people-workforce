// The five fixes from the repeat audit of 19 Dec 2026 (docs/repeat-audit-2026-12-19.md): what sessions
// did over and over, measured from 224 transcripts, and the hooks and commands that now stop it.
//
//   repeat-guard.mjs   R1 a re-read of a background task's output before it ended (906 re-reads)
//                      R2 the same PR's checks read again within two minutes (1,504 repeat reads)
//                      R3 a shell read of one source file, which then made Edit refuse (120 of 124)
//                      R4 a pointer, once a session, from the long TypeScript line to scripts/run-ts.mjs
//   schema-answer.mjs  a plain column lookup answered from supabase/schema/production.sql (855 lookups)
//   staging-mcp-guard  the staging Supabase server that refused 107 of 107 calls, gated for 6 hours
//   scripts/columns.mjs, scripts/run-ts.mjs   the two short commands the refusals point to
//
// Each hook runs as a subprocess, the way hook-dispatch runs it, with USERPROFILE pointed at a temp
// folder so its state never touches the real ~/.claude. The allow half matters as much as the deny
// half: a first read, a read after the end notification, several files in one command, a log file, a
// merge, an ilike, a `-- live` query and a stood-down command must all pass.

import { strict as assert } from "node:assert";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const HOOKS = resolve(".claude/hooks");

type Out = { decision: string; reason: string; context: string };

function runHook(script: string, home: string, payload: Record<string, unknown>, args: string[] = []): Out {
  const env: NodeJS.ProcessEnv = { ...process.env, USERPROFILE: home, HOME: home };
  delete env.PHX_POLL_OK;
  delete env.PHX_SHELL_READ_OK;
  const raw = execFileSync(process.execPath, [join(HOOKS, script), ...args], {
    input: JSON.stringify(payload),
    encoding: "utf8",
    env,
    stdio: ["pipe", "pipe", "pipe"],
    timeout: 30000,
  });
  if (!raw.trim()) return { decision: "allow", reason: "", context: "" };
  const out = JSON.parse(raw).hookSpecificOutput ?? {};
  return {
    decision: out.permissionDecision ?? "allow",
    reason: String(out.permissionDecisionReason ?? ""),
    context: String(out.additionalContext ?? ""),
  };
}

function repeatGuardTests(home: string): void {
  const transcript = join(home, "t.jsonl");
  writeFileSync(transcript, '{"type":"user"}\n');
  const bash = (command: string, extra: Record<string, unknown> = {}) =>
    runHook("repeat-guard.mjs", home, {
      tool_name: "Bash",
      session_id: "s-test",
      cwd: resolve("."),
      transcript_path: transcript,
      tool_input: { command, ...extra },
    });

  // R1 — the first read passes, a second before the end notification is refused, one after it passes.
  const out = "C:/Users/x/AppData/Local/Temp/claude/a/b/tasks/bx12.output";
  assert.equal(bash(`tail -20 ${out}`).decision, "allow", "the first read of a task's output passes");
  const again = bash(`cat ${out} | tail -5`);
  assert.equal(again.decision, "deny", "a re-read before the task ended is a poll");
  assert.match(again.reason, /^R1 — background task bx12 has not ended/);
  assert.equal(bash(`PHX_POLL_OK=1 tail -20 ${out}`).decision, "allow", "the stand-down passes");
  assert.equal(bash(`tail -20 ${out}`, { run_in_background: true }).decision, "allow", "a background command is not a poll");
  writeFileSync(transcript, '{"type":"queue-operation","content":"<task-notification>\\n<task-id>bx12</task-id>\\n<status>completed</status>"}\n', { flag: "a" });
  assert.equal(bash(`tail -20 ${out}`).decision, "allow", "after the end notification every read passes");
  const viaRead = runHook("repeat-guard.mjs", home, {
    tool_name: "Read",
    session_id: "s-test",
    transcript_path: transcript,
    tool_input: { file_path: out.replace("bx12", "by34") },
  });
  assert.equal(viaRead.decision, "allow", "the Read tool's first read passes");
  const readAgain = runHook("repeat-guard.mjs", home, {
    tool_name: "Read",
    session_id: "s-test",
    transcript_path: transcript,
    tool_input: { file_path: out.replace("bx12", "by34") },
  });
  assert.equal(readAgain.decision, "deny", "the Read tool's re-read of a running task is a poll too");

  // R2 — the same PR's checks twice within two minutes; a watch; a merge and logs pass.
  assert.equal(bash("gh pr checks 4242").decision, "allow");
  const poll = bash("sleep 0; gh pr view 4242 --json state,statusCheckRollup");
  assert.equal(poll.decision, "deny", "the same PR's checks again at once is a poll");
  assert.match(poll.reason, /^R2 — this session read pr 4242's checks/);
  assert.equal(bash("gh pr checks 4343").decision, "allow", "another PR is not a repeat");
  assert.equal(bash("gh pr checks 4444 --watch").decision, "deny", "a foreground watch holds the session");
  assert.equal(bash("gh pr merge 4242 --squash").decision, "allow", "a merge is C21's business, not a poll");
  assert.equal(bash("gh run view 99 --log-failed").decision, "allow");
  assert.equal(bash("gh run view 99 --log-failed").decision, "allow", "reading failure logs twice is reading, not polling");

  // R3 — one source file through the shell is refused with the Read range; the rest passes.
  const one = bash("sed -n 20,59p src/lib/utils.ts");
  assert.equal(one.decision, "deny");
  assert.match(one.reason, /^R3 — use the Read tool for this file: file_path ".*\/src\/lib\/utils\.ts", offset 20, limit 40\./);
  assert.match(bash('cd "/f/Phoenix Workforce/x" && head -n 30 app/page.tsx').reason, /file_path "F:\/Phoenix Workforce\/x\/app\/page\.tsx", offset 1, limit 30/);
  assert.equal(bash("cat a.ts b.ts").decision, "allow", "two files in one command is the batch, and stays");
  assert.equal(bash("sed -n 1,40p a.ts; cat b.ts").decision, "allow");
  assert.equal(bash("cat build.log").decision, "allow", "a log is not a source file");
  assert.equal(bash("tail -50 data/rows.csv").decision, "allow");
  assert.equal(bash("cat src/lib/utils.ts | grep cn").decision, "allow", "a pipeline is more than a read");
  assert.equal(bash("PHX_SHELL_READ_OK=1 cat src/lib/utils.ts").decision, "allow");
  assert.equal(bash("git status --short").decision, "allow");
  const ps = runHook("repeat-guard.mjs", home, {
    tool_name: "PowerShell",
    session_id: "s-test",
    cwd: "F:\\Phoenix Workforce\\x",
    tool_input: { command: "Get-Content scripts\\deploy.mjs -TotalCount 25" },
  });
  assert.equal(ps.decision, "deny");
  assert.match(ps.reason, /offset 1, limit 25\. [\s\S]*\$env:PHX_SHELL_READ_OK=1;/);

  // R4 — a pointer, never a refusal, once a session.
  const long = "node --experimental-strip-types --experimental-specifier-resolution=node --import ./tests/register-alias-loader.mjs scripts/x.ts";
  const first = bash(long);
  assert.equal(first.decision, "allow");
  assert.match(first.context, /^R4 — .*node scripts\/run-ts\.mjs/);
  assert.equal(bash(long).context, "", "the pointer is given once a session");
}

function schemaAnswerTests(home: string): void {
  const sql = (query: string, tool = "mcp__supabase-production__execute_sql") =>
    runHook("schema-answer.mjs", home, { tool_name: tool, tool_input: { project_id: "p", query } });
  const answered = sql(
    "select column_name, data_type from information_schema.columns where table_schema='public' and table_name='employees' order by ordinal_position;",
  );
  assert.equal(answered.decision, "deny", "a plain column lookup is answered from the baseline");
  assert.match(answered.reason, /public\.employees \(\d+ columns\)\n {2}hr_id {2}text {2}not null\n/);
  assert.match(answered.reason, /node scripts\/columns\.mjs employees/);
  const two = sql(
    "select table_name, string_agg(column_name, ', ' order by ordinal_position) from information_schema.columns where table_schema='public' and table_name in ('employees','source_of_sales_bricks') group by table_name",
  );
  assert.match(two.reason, /public\.employees[\s\S]*public\.source_of_sales_bricks/, "several tables in one lookup");
  for (const [why, q] of [
    ["a pattern", "select column_name from information_schema.columns where table_name='employees' and column_name ilike '%id%'"],
    ["a live read asked for", "select column_name from information_schema.columns where table_name='employees' -- live"],
    ["a table the baseline lacks", "select column_name from information_schema.columns where table_name='no_such_table_x'"],
    ["a real query", "select hr_id from employees where hr_id = 'B-10'"],
    ["a join", "select c.column_name from information_schema.columns c join pg_class p on p.relname=c.table_name where c.table_name='employees'"],
  ]) {
    assert.equal(sql(q).decision, "allow", `${why} goes to the database`);
  }
}

function stagingGuardTests(home: string): void {
  const call = { tool_name: "mcp__supabase-staging__execute_sql", tool_input: { query: "select 1" } };
  assert.equal(runHook("staging-mcp-guard.mjs", home, call).decision, "allow", "nothing recorded, nothing refused");
  runHook("staging-mcp-guard.mjs", home, {
    ...call,
    hook_event_name: "PostToolUseFailure",
    error: '{"error":{"name":"ProtocolError","message":"MCP error -32600: You do not have permission to perform this action"}}',
  }, ["record"]);
  const gated = runHook("staging-mcp-guard.mjs", home, call);
  assert.equal(gated.decision, "deny", "a recorded refusal gates the next call");
  assert.match(gated.reason, /SUPABASE_STAGING_TOKEN, the staging token in \.mcp\.json/);
  assert.equal(
    runHook("staging-mcp-guard.mjs", home, { ...call, tool_name: "mcp__supabase-production__execute_sql" }).decision,
    "allow",
    "production is never gated",
  );
  writeFileSync(join(home, ".claude", "relay", "state", "staging-mcp.json"), JSON.stringify({ refusedAt: new Date(Date.now() - 7 * 3600 * 1000).toISOString() }));
  assert.equal(runHook("staging-mcp-guard.mjs", home, call).decision, "allow", "after six hours one call goes through as the probe");
  runHook("staging-mcp-guard.mjs", home, { ...call, hook_event_name: "PostToolUse", tool_response: [{ type: "text", text: "[]" }] }, ["record"]);
  assert.equal(runHook("staging-mcp-guard.mjs", home, call).decision, "allow", "a call that works lifts the gate");
}

async function commandTests(): Promise<void> {
  const columns = spawnSync(process.execPath, ["scripts/columns.mjs", "employees", "no_such_table_x"], { encoding: "utf8" });
  assert.equal(columns.status, 1, "a missing table makes the exit code 1");
  assert.match(columns.stdout, /^public\.employees \(\d+ columns\)\n {2}hr_id {2}text {2}not null\n/);
  assert.match(columns.stdout, /no_such_table_x: not in the schema baseline/);
  const like = spawnSync(process.execPath, ["scripts/columns.mjs", "--like", "source_of_sales_brick"], { encoding: "utf8" });
  assert.match(like.stdout, /^public\.source_of_sales_bricks$/m);

  const { nodeArgs } = (await import("../scripts/run-ts.mjs")) as { nodeArgs: (a: string[], r?: string) => string[] };
  const root = resolve("some-checkout");
  const args = nodeArgs(["--env", "scripts/x.ts", "--dry-run"], root);
  assert.deepEqual(args.slice(0, 4), [
    "--experimental-strip-types",
    "--experimental-specifier-resolution=node",
    "--disable-warning=ExperimentalWarning",
    "--disable-warning=MODULE_TYPELESS_PACKAGE_JSON",
  ]);
  assert.equal(args[5], pathToFileURL(join(root, "tests", "register-alias-loader.mjs")).href, "the loader is the checkout's own");
  assert.ok(args.includes(`--env-file=${join(root, ".env.local")}`), "--env adds .env.local");
  assert.equal(args[args.length - 2], resolve("scripts/x.ts"), "the script path is made absolute");
  assert.deepEqual(args.slice(-1), ["--dry-run"], "the script's own arguments pass through");
  assert.throws(() => nodeArgs([]), /usage/);
}

export async function runRepeatGuardsTests(): Promise<void> {
  const home = mkdtempSync(join(tmpdir(), "repeat-guards-"));
  mkdirSync(join(home, ".claude", "relay", "state"), { recursive: true });
  try {
    repeatGuardTests(home);
    schemaAnswerTests(home);
    stagingGuardTests(home);
    await commandTests();
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
}
