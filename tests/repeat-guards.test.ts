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
// And the next five, the same evening:
//
//   repeat-guard.mjs   R5 a pointer, once a session, from the git bearings reads to scripts/orient.mjs
//                      R6 a foreground wait of 30 s or more, or a while/until loop that sleeps (681 sleeps)
//   merge-settle.mjs   M1 the merge's own result read once, straight after `gh pr merge` (313 settle reads)
//   scripts/after-merge.mjs   verify-shipped then post-deploy-errors as one background command
//   .claude/settings.json env.MSYS2_ARG_CONV_EXCL   `git show origin/main:.mcp.json` no longer mangled
//   .claude/settings.json env.PYTHONUTF8 + PYTHONIOENCODING   Arabic output no longer crashes Python
//                      (the weekly repeat audit of 19 Dec 2026: 68 "charmap codec" crashes in 27 sessions)
//
// And the third round (two fixes; the C12 one is pinned in tests/secret-scan-push-guard.test.ts §8c):
//
//   schema-answer.mjs  the pre-flight: a production query naming a column or table the baseline lacks is
//                      turned back with the real columns (about 250 of 308 failed queries, 4-19 Dec)
//
// And the weekly audit of 26 Dec 2026 (its merge-guard fix is pinned in tests/merge-checks-guard.test.ts):
//
//   repeat-guard.mjs   R7 a hand-written script that parses saved chats (643 in 140 sessions), and
//                      R8 one that writes the memory index's inbox line (96 in 58), each refused once a session
//   scripts/chat-search.mjs, scripts/module-memory/note-line.mjs   the two commands they name
//
// The same day, the four that were not holding (replayed over that week's own commands):
//
//   R1, R2   a look inside a command that does other work passes; so does a job whose output says it exited,
//            and a PR just pushed to
//   R4       refused once a session, and scripts/run-ts.mjs runs a test, a line of code, one more loader
//   R6       waits of 10 s or more add up over five minutes, and a wait in quotes for another shell counts
//   elsewhere   R1, R2 and R6 alone, for sessions outside this repository
//
// Each hook runs as a subprocess, the way hook-dispatch runs it, with USERPROFILE pointed at a temp
// folder so its state never touches the real ~/.claude. The allow half matters as much as the deny
// half: a first read, a read after the end notification, several files in one command, a log file, a
// merge, an ilike, a `-- live` query and a stood-down command must all pass.

import { strict as assert } from "node:assert";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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
  // A command that only MENTIONS a watch runs none, and one number in two repositories is two PRs.
  for (const mention of [
    'git commit -m "docs: never run gh pr checks 12 --watch in the foreground"',
    'grep -rn "gh run watch" docs',
    "cat > notes.txt <<'EOF'\ngh run watch blocks\nEOF",
  ]) {
    assert.equal(bash(mention).decision, "allow", `text is not a watch: ${mention}`);
  }
  assert.equal(bash("gh pr checks 4545 --repo someone/aegis").decision, "allow");
  assert.equal(bash("gh pr checks 4545 -R someone/other").decision, "allow", "the same number in another repository is another PR");
  assert.equal(bash("gh pr checks 4545").decision, "allow");
  assert.equal(bash("gh pr checks 4545 --repo sato-pharma/phoenix-people-workforce").decision, "deny", "naming Phoenix itself is the same PR");
  assert.equal(bash('gh pr view 4545 --repo "someone/aegis" --json "statusCheckRollup"').decision, "deny", "a quoted repository and field are still read");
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

  // R4 — refused once a session, then let through.
  const long = "node --experimental-strip-types --experimental-specifier-resolution=node --import ./tests/register-alias-loader.mjs scripts/x.ts";
  const first = bash(long);
  assert.equal(first.decision, "deny");
  assert.match(first.reason, /^R4 — .*node scripts\/run-ts\.mjs/);
  assert.equal(bash(long).decision, "allow", "said once a session");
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
  assert.equal(
    sql("select column_name from information_schema.columns where table_schema='public' and table_name='employees'", "mcp__supabase-staging__execute_sql").decision,
    "allow",
    "a staging lookup goes to staging: a migration lands there first, and production's list would call its column missing",
  );
  for (const [why, q] of [
    ["a pattern", "select column_name from information_schema.columns where table_name='employees' and column_name ilike '%id%'"],
    ["a live read asked for", "select column_name from information_schema.columns where table_name='employees' -- live"],
    ["a table the baseline lacks", "select column_name from information_schema.columns where table_name='no_such_table_x'"],
    ["a real query", "select hr_id from employees where hr_id = 'B-10'"],
    ["a join", "select c.column_name from information_schema.columns c join pg_class p on p.relname=c.table_name where c.table_name='employees'"],
  ]) {
    assert.equal(sql(q).decision, "allow", `${why} goes to the database`);
  }

  // The third round: a production query naming a column or table the baseline does not hold is turned
  // back with the real columns, before it fails with 42703 / 42P01.
  const wrong = sql("select e.hr_id, e.status from employees e where e.hr_id = 'B-10'");
  assert.equal(wrong.decision, "deny", "a column the table does not have is caught before the call");
  assert.match(wrong.reason, /`e\.status` is not a column of public\.employees/);
  assert.match(wrong.reason, /public\.employees \(\d+ columns\)\n {2}hr_id {2}text {2}not null\n/, "the real columns come with it");
  assert.match(wrong.reason, /-- live/, "the stand-down is named");
  const bareWrong = sql("select hr_id, statuss from employees where hr_id = 'B-10'");
  assert.match(bareWrong.reason, /`statuss` is not a column of public\.employees/, "a bare column in a one-table query");
  assert.match(sql("select * from no_such_table_x where 1=1").reason, /`no_such_table_x` is not a table, view or function/);
  for (const [why, q, tool] of [
    ["a real column", "select e.hr_id from employees e where e.hr_id = 'B-10'", undefined],
    ["the same query on staging", "select e.status from employees e", "mcp__supabase-staging__execute_sql"],
    ["a live read asked for", "select e.status from employees e -- live", undefined],
    ["a CTE's own column", "with x as (select hr_id as k from employees) select x.k, x.whatever from x", undefined],
    ["a VALUES list", "with p(a, b) as (values ('x', 1)) select p.a, p.b from p", undefined],
    ["a function in FROM", "select key from employees e, jsonb_each_text(to_jsonb(e)) where e.hr_id = 'B-10'", undefined],
    // A Google place id holding `--` (ChIJg1cAX--XRRQR8mOrfRrEF9g, 19 Dec): read as a comment, it flipped
    // every quote after it and hid the CTE `v`, which was then reported as an unknown table.
    ["a `--` inside a literal", "with p(k, n) as (values ('a--b', 1),\n ('c', 2)\n), v as (select p.k, 'y' as t from p)\nselect v.k from v", undefined],
    ["a catalogue relation", "select relname from pg_class where relname = 'employees'", undefined],
    ["DDL", "alter table employees add column statuss text", undefined],
  ] as const) {
    assert.equal(sql(q, tool).decision, "allow", `${why} goes to the database`);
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

// ── The next five (19 Dec 2026, evening) ─────────────────────────────────────────────────────────

function nextFiveHookTests(home: string): void {
  const call = (command: string, tool = "Bash", extra: Record<string, unknown> = {}) =>
    runHook("repeat-guard.mjs", home, { tool_name: tool, session_id: "s-next", cwd: resolve("."), tool_input: { command, ...extra } });

  // R5 — a pointer to orient.mjs, once a session, never a refusal.
  assert.equal(call('echo "git status"').context, "", "a quoted word is not a command (asked before the pointer is spent)");
  const bearings = call("git status --short && git branch --show-current");
  assert.equal(bearings.decision, "allow");
  assert.match(bearings.context, /^R5 — .*node scripts\/orient\.mjs/);
  assert.equal(call("git worktree list").context, "", "the orient pointer is given once a session");

  // R6 — a foreground wait of 30 s or more is refused; short waits, background runs and the stand-down pass.
  const refused: Array<[string, string, RegExp]> = [
    ["sleep 60", "Bash", /60 s of sleep/],
    ["sleep 2m", "Bash", /120 s of sleep/],
    ["sleep 20; gh pr view 1 --json state; sleep 15", "Bash", /35 s of sleep/],
    ["until curl -s localhost:3000/api/healthz; do sleep 2; done", "Bash", /a loop that sleeps until something changes/],
    ["while true; do node x.mjs; sleep 5; done", "Bash", /until something changes/],
    ["for i in $(seq 1 20); do gh pr checks 9; sleep 10; done", "Bash", /a loop that sleeps 200 s in all/],
    ["for i in {1..12}; do sleep 5; done", "Bash", /60 s in all/],
    ["Start-Sleep -Seconds 90", "PowerShell", /90 s of sleep/],
    ["while ($true) { Start-Sleep 2 }", "PowerShell", /until something changes/],
  ];
  for (const [command, tool, why] of refused) {
    const out = call(command, tool);
    assert.equal(out.decision, "deny", `a foreground wait is refused: ${command}`);
    assert.match(out.reason, /^R6 — this command waits in the foreground/);
    assert.match(out.reason, why, command);
  }
  for (const [command, tool, why] of [
    ["sleep 5 && curl -s localhost:3000", "Bash", "a short wait"],
    ["for i in 1 2 3; do curl -s x; sleep 5; done", "Bash", "a short bounded loop"],
    ['git commit -m "sleep 90 then retry"', "Bash", "a quoted word"],
    ["Start-Sleep -Milliseconds 500", "PowerShell", "half a second"],
    ["PHX_WAIT_OK=1 sleep 60", "Bash", "the stand-down"],
  ] as const) {
    assert.equal(call(command, tool).decision, "allow", `${why} passes: ${command}`);
  }
  assert.equal(call("sleep 600", "Bash", { run_in_background: true }).decision, "allow", "a background wait passes");
  assert.match(call("Start-Sleep 60", "PowerShell").reason, /\$env:PHX_WAIT_OK=1;/, "PowerShell gets its own stand-down");
}

async function nextFiveRuleTests(): Promise<void> {
  const rules = (await import("../.claude/hooks/lib/repeat-guard-rules.mjs")) as {
    mergeTarget: (c: string) => { pr: number; repo: string | null } | null;
    settleMessage: (pr: number, view: unknown) => string | null;
  };
  assert.deepEqual(
    rules.mergeTarget("gh pr merge 1343 --squash --repo sato-pharma/phoenix-people-workforce --match-head-commit e94320ce1b"),
    { pr: 1343, repo: "sato-pharma/phoenix-people-workforce" },
  );
  assert.deepEqual(rules.mergeTarget("cd /tmp && PHX_RED_MERGE_OK=1 gh pr merge --squash 77"), { pr: 77, repo: null });
  // 19 Dec 2026: this exact command was read as PR 2 (the `2` of `2>&1`), and M1 said the merge had not landed.
  assert.deepEqual(
    rules.mergeTarget(
      'cd "C:/x/scratchpad" && gh pr merge 1350 --squash --repo sato-pharma/phoenix-people-workforce --match-head-commit e91aed51da373c4bad2e2b8f9a5597a36d909a88 2>&1 | tail -3; gh pr view 1350 --json state',
    ),
    { pr: 1350, repo: "sato-pharma/phoenix-people-workforce" },
    "the PR's own number, never a redirect's file descriptor",
  );
  assert.deepEqual(rules.mergeTarget("gh pr merge --squash 77 2>&1"), { pr: 77, repo: null }, "a number after the flags, then a redirect");
  assert.equal(rules.mergeTarget("gh pr merge --squash 2>&1"), null, "a redirect alone names no PR");
  assert.equal(rules.mergeTarget("gh pr merge 1350 --squash --match-head-commit 1234567")?.pr, 1350, "the first number, not a later all-digit value");
  assert.equal(rules.mergeTarget("gh pr view 1343 --json state"), null, "a read is not a merge");
  assert.equal(rules.mergeTarget('echo "gh pr merge 5"'), null, "a quoted word is not a merge");

  const merged = rules.settleMessage(1343, { state: "MERGED", mergedAt: "2026-12-19T17:07:29Z", mergeCommit: { oid: "b80bfee3eae756504febc8130bacd3ab164f7f28" } });
  assert.match(merged ?? "", /^M1 — PR 1343 IS MERGED \(read just now\): 19 Dec 2026, 19:07 Cairo, merge commit b80bfee3e\./, "the time is Cairo's, not UTC");
  assert.match(merged ?? "", /`node scripts\/after-merge\.mjs 1343`/);
  assert.match(rules.settleMessage(9, { state: "OPEN" }) ?? "", /PR 9 is OPEN .*it did NOT merge/);
  assert.equal(rules.settleMessage(9, null), null, "no reading, no message");

  // The merge hook says nothing, and starts nothing, after any other command.
  const quiet = spawnSync(process.execPath, [".claude/hooks/merge-settle.mjs"], {
    input: JSON.stringify({ tool_name: "Bash", tool_input: { command: "git status" } }),
    encoding: "utf8",
  });
  assert.equal(quiet.status, 0);
  assert.equal(quiet.stdout, "", "merge-settle prints nothing after a command that is not a merge");

  const { afterMergeVerdict } = (await import("../scripts/lib/after-merge-verdict.mjs")) as {
    afterMergeVerdict: (s: number, e: number | null) => { code: number; text: string };
  };
  assert.deepEqual(afterMergeVerdict(0, 0).code, 0);
  assert.equal(afterMergeVerdict(6, 0).code, 6, "shipped and clean, main red");
  assert.equal(afterMergeVerdict(3, null).code, 13, "not live: the error check never ran");
  assert.equal(afterMergeVerdict(0, 1).code, 21, "new errors are never a pass");
  assert.equal(afterMergeVerdict(0, 2).code, 22, "too early is never a pass");
  assert.equal(afterMergeVerdict(0, null).code, 25, "shipped but unchecked is never a pass");

  const orient = spawnSync(process.execPath, ["scripts/orient.mjs", "--no-fetch"], { encoding: "utf8" });
  assert.equal(orient.status, 0, orient.stderr);
  for (const label of ["folder", "branch", "status", "main", "upstream", "worktrees"]) {
    assert.match(orient.stdout, new RegExp(`^${label}\\s`, "m"), `orient prints its ${label} line`);
  }

  // Git Bash turns `origin/main:.mcp.json` into `origin\main;.mcp.json` (measured 19 Dec 2026). The repo's
  // settings exclude the ref prefixes that carry a slash, so `git show <branch>:<dotfile>` works as typed.
  const settings = JSON.parse(readFileSync(".claude/settings.json", "utf8")) as { env?: Record<string, string> };
  const excluded = String(settings.env?.MSYS2_ARG_CONV_EXCL ?? "").split(";");
  for (const prefix of ["origin/", "refs/", "codex/", "claude/"]) {
    assert.ok(excluded.includes(prefix), `.claude/settings.json env.MSYS2_ARG_CONV_EXCL must exclude ${prefix}`);
  }

  // Python on Windows writes to a pipe in cp1252, so any Arabic name crashed the run with "charmap codec"
  // (68 crashes in 27 sessions, 13-19 Dec 2026) and sessions typed PYTHONIOENCODING by hand 354 times.
  assert.equal(settings.env?.PYTHONUTF8, "1", ".claude/settings.json env.PYTHONUTF8 must be 1");
  assert.equal(settings.env?.PYTHONIOENCODING, "utf-8", ".claude/settings.json env.PYTHONIOENCODING must be utf-8");
}

// ── The weekly audit of 26 Dec 2026 ──────────────────────────────────────────────────────────────

function handScriptTests(home: string): void {
  const call = (command: string, session = "s-hand", tool = "Bash") =>
    runHook("repeat-guard.mjs", home, { tool_name: tool, session_id: session, cwd: resolve("."), tool_input: { command } });

  const parse = `node -e 'const fs=require("fs");for(const l of fs.readFileSync("C:/Users/x/.claude/projects/F--A/a0cee446-291c-483e-a16c-6efa2ee11754.jsonl","utf8").split("\\n")){const j=JSON.parse(l)}'`;
  const refused = call(parse);
  assert.equal(refused.decision, "deny");
  assert.match(refused.reason, /^R7 — .*node scripts\/chat-search\.mjs/);
  assert.equal(call(parse).decision, "allow", "sent again it passes: the search cannot answer everything");
  assert.equal(call(parse, "s-hand-2").decision, "deny", "another session is told once too");
  assert.equal(call(`cd ~/.claude/projects/F--A && python - <<'E'\nimport json\nfor l in open("x.jsonl"): json.loads(l)\nE`, "s-py").decision, "deny");

  const inbox = `node -e 'const fs=require("fs");let t=fs.readFileSync("MEMORY.md","utf8");const h="## Inbox";fs.writeFileSync("MEMORY.md",t)'`;
  const note = call(inbox);
  assert.equal(note.decision, "deny");
  assert.match(note.reason, /^R8 — .*node scripts\/module-memory\/note-line\.mjs/);
  assert.equal(call(inbox).decision, "allow");

  for (const passes of [
    'node scripts/chat-search.mjs "JSON.parse(" --session a0cee446-291c-483e-a16c-6efa2ee11754.jsonl',
    "node -e 'JSON.parse(require(\"fs\").readFileSync(\"build/readings.jsonl\",\"utf8\").split(\"\\n\")[0])'",
    "ls ~/.claude/projects/F--A/*.jsonl",
    'grep -n "## Inbox" MEMORY.md',
    'node scripts/module-memory/note-line.mjs a-note.md "A title"',
  ]) {
    assert.equal(call(passes, "s-pass").decision, "allow", passes);
  }
}

function chatSearchTests(home: string): void {
  const line = (o: Record<string, unknown>) => JSON.stringify(o);
  const at = (minutesAgo: number) => new Date(Date.now() - minutesAgo * 60000).toISOString();
  const typed = (uuid: string, text: string, ago: number, extra = {}) =>
    line({ parentUuid: null, type: "user", uuid, timestamp: at(ago), message: { role: "user", content: text }, ...extra });
  const root = join(home, ".claude", "projects");
  for (const d of ["F--A", "F--B"]) mkdirSync(join(root, d), { recursive: true });
  // Made up, and masked in the output; built from parts so no secret scanner reads it as a real key.
  const key = ["sb", "p_"].join("") + "0123456789abcdef0123";
  const shared = [
    typed("u1", "Merge 9001 then tell فلان\n<system-reminder>needle inside a reminder</system-reminder>", 50),
    line({ parentUuid: "u1", type: "assistant", uuid: "a1", timestamp: at(49), message: { content: [{ type: "text", text: "Merged 9001." }, { type: "tool_use", id: "t1", name: "Bash", input: { command: `gh pr merge 9001 # "quoted" C:\\dir ${key}` } }] } }),
    line({ parentUuid: "a1", type: "user", uuid: "u2", timestamp: at(48), message: { content: [{ type: "tool_result", tool_use_id: "t1", content: [{ type: "text", text: "merged 9001 ok" }] }] } }),
  ];
  writeFileSync(join(root, "F--A", "aaaaaaaa-0000.jsonl"), [
    ...shared,
    line({ type: "api-request-blob", message: { role: "user", content: "Merge 9001 in the harness's own copy" } }),
    typed("u3", "Merge 9001 as a summary", 47, { isCompactSummary: true }),
    line({ type: "custom-title", customTitle: "The old title" }),
    line({ type: "custom-title", customTitle: "Merging" }),
    '{"parentUuid":"x","type":"user","message":{"content":"Merge 9001 cut sh',
  ].join("\n"));
  writeFileSync(join(root, "F--B", "bbbbbbbb-0000.jsonl"), [...shared, typed("u9", "merge 9001 again", 5)].join("\n") + "\n");
  const search = (...args: string[]) =>
    spawnSync(process.execPath, ["scripts/chat-search.mjs", ...args], { encoding: "utf8", env: { ...process.env, CLAUDE_CONFIG_DIR: join(home, ".claude") } });

  const all = search("MERGE", "9001");
  assert.equal(all.status, 0, all.stderr);
  assert.match(all.stdout, /^5 found in 2 chats$/m, "every kind, in any case, a forked copy counted once, the harness's own lines never");
  assert.match(all.stdout, / you {5}\[aaaaaaaa Merging\]\n {4}Merge 9001 then tell فلان$/m, "his words without the reminder, the chat's newest title");
  assert.ok(!all.stdout.includes(key) && all.stdout.includes("[masked]"), "a key is masked");
  assert.match(search("merge 9001", "--only", "you").stdout, /^2 found/m);
  assert.match(search("فلان").stdout, /^1 found/m, "Arabic is found");
  assert.match(search('"quoted" C:\\dir', "--only=call").stdout, /^1 found/m, "quotes and backslashes are found though the file escapes them");
  assert.match(search("--session", "bbbbbbbb").stdout, /Merge 9001 then tell[\s\S]*merge 9001 again\n2 found in 1 chats/, "a chat and no words lists what was typed there");
  assert.match(search("merge 9001", "--max", "1").stdout, /merge 9001 again\nthe newest 1 of 3 found/);
  assert.equal(search("needle").status, 1, "a reminder is not his words, and nothing found is exit 1");
  assert.equal(search().status, 2);
  assert.equal(search("x", "--only", "me").status, 2);
  assert.equal(search("x", "--dayz", "3").status, 2);
}

async function linesWithTests(home: string): Promise<void> {
  const { linesWith } = await import("../scripts/chat-search.mjs");
  const file = join(home, "lines.jsonl");
  const lines = Array.from({ length: 40 }, (_, i) => `${i} ${"é".repeat(i * 3)} ${i % 3 ? "other" : "NEEDLE needle"}`);
  writeFileSync(file, lines.join("\n"));
  const want = lines.filter((l) => l.includes("needle"));
  for (const chunk of [7, 64, 1 << 20]) {
    const got: string[] = [];
    linesWith(file, /needle/gi, (l: string) => got.push(l), chunk);
    assert.deepEqual(got, want, `each matching line once and whole, read ${chunk} bytes at a time`);
  }
}

function noteLineTests(home: string): void {
  const memory = join(home, "memory");
  mkdirSync(memory);
  const index = join(memory, "MEMORY.md");
  const start = "# Memory Index\r\n\r\n- [Two](one.md)·[notes](two.md) - on one line\r\n\r\n## Inbox — new notes land here\r\n\r\n- [Older](older.md) - 1 Dec.\r\n";
  writeFileSync(index, start);
  for (const n of ["one", "older", "fresh"]) writeFileSync(join(memory, `${n}.md`), "x");
  const note = (...args: string[]) =>
    spawnSync(process.execPath, ["scripts/module-memory/note-line.mjs", ...args], { encoding: "utf8", env: { ...process.env, PHX_MEMORY_DIR: memory } });
  const read = () => readFileSync(index, "utf8");

  for (const [why, args] of [
    ["a note that is not there", ["gone.md", "Gone"]],
    ["a second line for one note", ["older.md", "Older again"]],
    ["a line that carries other notes too", ["one.md", "One", "--replace"]],
    ["a line that is too long", ["fresh.md", "Fresh", "x".repeat(200)]],
    ["the index itself", ["MEMORY.md", "Index"]],
  ] as Array<[string, string[]]>) {
    assert.equal(note(...args).status, 1, `refused: ${why}`);
    assert.equal(read(), start, `nothing written: ${why}`);
  }
  assert.equal(note("fresh.md").status, 2, "a title is needed");

  const added = note(join(memory, "fresh.md"), "Fresh", "what to know", "--mark", "🔴");
  assert.equal(added.status, 0, added.stderr);
  const day = new Date().toLocaleDateString("en-GB", { timeZone: "Africa/Cairo", day: "numeric", month: "short" });
  assert.equal(read(), start.replace("- [Older]", `- 🔴 [Fresh](fresh.md) - ${day}; what to know\r\n- [Older]`), "the newest first, the rest byte for byte");
  assert.equal(note("fresh.md", "Fresher", "--replace").status, 0);
  assert.equal(read(), start.replace("- [Older]", `- [Fresher](fresh.md) - ${day}\r\n- [Older]`));
  assert.ok(!existsSync(`${index}.lock`), "the lock is let go");
}

// ── The four that were not holding (26 Dec 2026) ───────────────────────────────────────────────

function notHoldingTests(home: string): void {
  const transcript = join(home, "nh.jsonl");
  writeFileSync(transcript, '{"type":"user"}\n');
  let session = 0;
  const fresh = (args: string[] = []) => {
    const id = `s-nh-${++session}`;
    return (command: string, tool = "Bash", extra: Record<string, unknown> = {}) =>
      runHook("repeat-guard.mjs", home, { tool_name: tool, session_id: id, cwd: resolve("."), transcript_path: transcript, tool_input: { command, ...extra } }, args);
  };

  // R1 — a pure look is refused with the job's last line; a look that rides along, and a finished job, pass.
  const tasks = join(home, "tasks").replace(/\\/g, "/");
  mkdirSync(tasks);
  const out = `${tasks}/bz77.output`;
  writeFileSync(out, "line one\nstill building 4 of 9\n");
  let call = fresh();
  assert.equal(call(`tail -5 "${out}"`).decision, "allow");
  for (const look of [`tail -5 "${out}" | cut -c1-200`, `sleep 2; cat "${out}"`, `T="${out}"; grep -c x "$T"; echo "done"`, `cd "F:/x y" && tail -3 "${out}" 2>/dev/null`]) {
    const refused = call(look);
    assert.equal(refused.decision, "deny", `only a look: ${look}`);
    assert.match(refused.reason, /Its last line now: still building 4 of 9/);
  }
  for (const work of [`tail -5 "${out}"; git push`, `cat "${out}"; sed -n 1,9p src/lib/utils.ts lib/utils.ts`, `tail -2 "${out}"; curl -s localhost:3000`, `tail -5 "${out}"; cat "F:/x y/notes.md"`]) {
    assert.equal(call(work).decision, "allow", `it does other work too: ${work}`);
  }
  writeFileSync(out, "all built\n\n[exited with code 1]\n");
  assert.equal(call(`tail -5 "${out}"`).decision, "allow", "the job is over, whether or not its notice has arrived");

  // R2 — the same, and a push starts the count again.
  call = fresh();
  assert.equal(call("gh pr checks 71").decision, "allow");
  const again = call("cd /f; R=a/b; gh pr view 71 --json state; gh pr checks 71 | cut -f1-3");
  assert.equal(again.decision, "deny");
  assert.match(again.reason, /About to merge\? Then merge/);
  assert.equal(call("gh pr checks 71; git status --short; node scripts/orient.mjs").decision, "allow", "it does other work too");
  assert.equal(call("git push -q").decision, "allow");
  assert.equal(call("gh pr checks 71").decision, "allow", "new checks after a push");
  assert.equal(call("gh pr checks 71").decision, "deny");

  // R6 — waits add up; a loop is judged alone; another shell's wait counts; text in a heredoc does not.
  call = fresh();
  assert.equal(call("sleep 27").decision, "allow");
  const second = call("sleep 27");
  assert.equal(second.decision, "deny", "27 s twice is 54 s");
  assert.match(second.reason, /27 s, 54 s with the waits of the last 5 minutes/);
  assert.equal(call("sleep 5").decision, "allow", "a short wait never counts");
  assert.equal(call("sleep 27", "Bash", { run_in_background: true }).decision, "allow");
  assert.equal(fresh()("sleep 27").decision, "allow", "another session's waits are its own");
  call = fresh();
  for (let i = 0; i < 3; i++) assert.equal(call("for i in 1 2 3 4 5; do test -f x && break; sleep 5; done").decision, "allow", "a loop may stop early");
  for (const held of ["ssh phoenix-spare 'sleep 45; date'", 'bash -c "sleep 40"', 'powershell -NoProfile -Command "Start-Sleep 60"', 'timeout 90 ssh -n h "for i in 1 2 3 4; do sleep 10; done"']) {
    assert.equal(fresh()(held).decision, "deny", `it holds this session: ${held}`);
  }
  for (const [command, tool] of [
    ["cat > w.sh <<'E'\nssh h 'sleep 600'\nE", "Bash"],
    ['git commit -m "ssh h then sleep 90"', "Bash"],
    ["$t=1..254 | % { $_ }; Start-Sleep 4; $t | ForEach-Object { $_ }", "PowerShell"],
    ["for ($i=0; $i -lt 5; $i++) { Start-Sleep 1 }", "PowerShell"],
  ]) {
    assert.equal(fresh()(command, tool).decision, "allow", command);
  }
  assert.equal(fresh()("foreach ($i in 1..9) { Start-Sleep 5 }", "PowerShell").decision, "deny");

  // elsewhere — R1, R2 and R6 only, and no command of this repository's named.
  call = fresh(["elsewhere"]);
  assert.equal(call("sleep 60").decision, "deny");
  assert.equal(call("gh pr checks 5 --repo a/b").decision, "allow");
  assert.doesNotMatch(call("gh pr checks 5 --repo a/b").reason, /remote-check/);
  assert.equal(call("cat src/lib/utils.ts").decision, "allow");
  assert.equal(call("git status").context, "");
}

function runTsTests(home: string): void {
  const run = (...args: string[]) => spawnSync(process.execPath, ["scripts/run-ts.mjs", ...args], { encoding: "utf8" });
  const good = join(home, "good.test.ts");
  const bad = join(home, "bad.test.ts");
  const empty = join(home, "empty.test.ts");
  // `out` keeps tests/test-wiring-complete.test.ts from reading these samples as tests of this file.
  const out = "export";
  writeFileSync(good, `${out} function runGoodTests(): void {}\nsetInterval(() => {}, 1000);\n`);
  writeFileSync(bad, `${out} async function runBadTests(): Promise<void> { throw new Error("it broke"); }\n`);
  writeFileSync(empty, "export const nothing = 1;\n");
  const passed = run(good);
  assert.equal(passed.status, 0, passed.stderr);
  assert.match(passed.stdout, /^PASS good\.test\.ts \(runGoodTests\)/);
  const mixed = run(bad, good);
  assert.equal(mixed.status, 1, "one failure fails the run");
  assert.match(mixed.stdout, /^FAIL bad\.test\.ts[\s\S]*^PASS good\.test\.ts/m, "and the others still run");
  assert.match(mixed.stderr, /it broke/);
  assert.equal(run(empty).status, 1, "a file that tests nothing never passes");
  assert.equal(run(good, "--loud").status, 2);

  const code = run("-e", 'const { cn } = await import("@/lib/utils"); console.log(typeof cn, process.argv.slice(1).join())', "a", "b");
  assert.equal(code.stdout.trim(), "function a,b", code.stderr);
  const loader = join(home, "first.mjs");
  writeFileSync(loader, "globalThis.first = 1;\n");
  assert.equal(run("--import", loader, "-e", "console.log(globalThis.first)").stdout.trim(), "1");
}

export async function runRepeatGuardsTests(): Promise<void> {
  const home = mkdtempSync(join(tmpdir(), "repeat-guards-"));
  mkdirSync(join(home, ".claude", "relay", "state"), { recursive: true });
  try {
    repeatGuardTests(home);
    schemaAnswerTests(home);
    stagingGuardTests(home);
    await commandTests();
    nextFiveHookTests(home);
    await nextFiveRuleTests();
    handScriptTests(home);
    chatSearchTests(home);
    await linesWithTests(home);
    noteLineTests(home);
    notHoldingTests(home);
    runTsTests(home);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
}
