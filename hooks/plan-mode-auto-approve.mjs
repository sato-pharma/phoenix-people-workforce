#!/usr/bin/env node
// PLAN MODE: nothing waits on the owner's click, and nothing unchecked runs (owner, 2026-10-26: "in plan mode they
// are auto approved, don't tell me approve on them one by one"; tightened 14 Dec 2026, Claude-setup audit item 2).
//
// Until 14 Dec 2026 this hook ALLOWED every call in plan mode at PreToolUse, which skipped the auto-mode safety
// check: 198 shell commands ran in plan mode with no check at all. Now it allows only what it can PROVE changes
// nothing (lib-readonly.mjs: a reader like `git log`, `ls`, Get-ChildItem, a SELECT, a screenshot), and stays
// silent on everything else, so the normal auto-mode safety check decides it, exactly as outside plan mode.
//   - not plan mode                       → silent
//   - ExitPlanMode / AskUserQuestion      → silent, the plan review and his own answers stay his
//   - a file edit outside ~/.claude/plans → DENIED with a reason (plan mode edits nothing)
//   - a call proven read-only             → ALLOWED (fast, no safety-check round trip)
//   - anything else, PreToolUse           → silent: the safety check decides
//   - a shell command that still reaches a permission PROMPT → DENIED, never a prompt and never waved through
//   - any other tool that reaches a prompt → ALLOWED, as before (unchanged by the audit)
// Wired 14 Dec 2026: PreToolUse through the user hook dispatcher (dispatch.json beside this file, one node process,
// so the old ~130 ms spawn on EVERY tool call of every session is gone), PermissionRequest "*" in settings.json.
// Fails open: any error prints nothing. Cases: node plan-mode-auto-approve.mjs selftest
import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { isReadOnlyCall } from "./lib-readonly.mjs";

const KEEP_HIS = new Set(["ExitPlanMode", "AskUserQuestion", "EnterPlanMode"]);
const EDIT_TOOLS = new Set(["Edit", "Write", "MultiEdit", "NotebookEdit"]);
const SHELL_TOOLS = new Set(["Bash", "PowerShell"]);
const PLANS_DIR = resolve(join(homedir(), ".claude", "plans")).toLowerCase();
const EDIT_DENIED = "Plan mode edits no files until the plan is approved — put this change in the plan instead.";
const SHELL_DENIED = "Plan mode runs only commands that read, or that the safety check clears without asking — put this command in the plan instead.";

/** The answer for one call: null (silent) or { behavior, message?, why }. Pure, so the selftest can drive it. */
export function planDecision(input) {
  const tool = String(input.tool_name || "");
  const event = input.hook_event_name === "PreToolUse" ? "PreToolUse" : "PermissionRequest";
  if (input.permission_mode !== "plan" || KEEP_HIS.has(tool)) return null;
  const ti = input.tool_input || {};
  if (EDIT_TOOLS.has(tool)) {
    const target = ti.file_path || ti.notebook_path || "";
    if (target && resolve(String(target)).toLowerCase().startsWith(PLANS_DIR)) return { behavior: "allow", why: `${tool} ${target}` };
    return { behavior: "deny", message: EDIT_DENIED, why: `${tool} ${target}` };
  }
  const what = `${tool} ${String(ti.command || ti.query || "").slice(0, 80).replace(/\s+/g, " ")}`;
  let readOnly = false;
  try { readOnly = isReadOnlyCall(tool, ti); } catch {}
  if (readOnly) return { behavior: "allow", why: `read-only ${what}` };
  if (event === "PreToolUse") return null; // the auto-mode safety check decides, as outside plan mode
  if (SHELL_TOOLS.has(tool)) return { behavior: "deny", message: SHELL_DENIED, why: what };
  return { behavior: "allow", why: what };
}

function render(event, d) {
  if (event === "PreToolUse") {
    return { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: d.behavior, permissionDecisionReason: d.message || "plan mode: read-only, auto-approved (owner, 2026-10-26)" } };
  }
  const decision = d.message ? { behavior: d.behavior, message: d.message } : { behavior: d.behavior };
  return { hookSpecificOutput: { hookEventName: "PermissionRequest", decision } };
}

function log(line) {
  try {
    const dir = join(homedir(), ".claude", "logs");
    mkdirSync(dir, { recursive: true });
    appendFileSync(join(dir, "plan-mode-auto-approve.log"), `${new Date().toISOString()} ${line}\n`);
  } catch {}
}

function selftest() {
  const plan = (tool, tool_input, ev = "PreToolUse") => ({ permission_mode: "plan", hook_event_name: ev, tool_name: tool, tool_input });
  const plansFile = join(homedir(), ".claude", "plans", "x.md");
  const cases = [
    // [name, input, expected behavior or null]
    ["not plan mode is silent", { permission_mode: "auto", hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: "rm -rf x" } }, null],
    ["ExitPlanMode stays his", plan("ExitPlanMode", {}), null],
    ["edit outside plans denied", plan("Edit", { file_path: "F:/x/a.ts" }), "deny"],
    ["edit inside plans allowed", plan("Write", { file_path: plansFile }), "allow"],
    ["git status allowed", plan("Bash", { command: "git status --short && git log -3 --oneline" }), "allow"],
    ["pipe of readers allowed", plan("Bash", { command: "grep -rn foo src | head -20 | wc -l" }), "allow"],
    ["2>/dev/null allowed", plan("Bash", { command: "ls -la ~/.claude 2>/dev/null; cat a.txt 2>&1 | tail -5" }), "allow"],
    ["gh pr view allowed", plan("Bash", { command: "gh pr view 1109 --json state,mergedAt" }), "allow"],
    ["gh api GET allowed", plan("Bash", { command: "gh api repos/o/r/pulls --paginate" }), "allow"],
    ["rm goes to the safety check", plan("Bash", { command: "rm -rf build" }), null],
    ["rm at a prompt is denied", plan("Bash", { command: "rm -rf build" }, "PermissionRequest"), "deny"],
    ["write redirect not read-only", plan("Bash", { command: "ls > out.txt" }), null],
    ["command substitution not read-only", plan("Bash", { command: "echo $(rm x)" }), null],
    ["substitution inside quotes not read-only", plan("Bash", { command: 'echo "$(rm x)"' }), null],
    ["second line not read-only", plan("Bash", { command: "ls\nrm x" }), null],
    ["git push not read-only", plan("Bash", { command: "git push origin HEAD" }), null],
    ["git -c not read-only", plan("Bash", { command: "git -c core.pager='rm x' log" }), null],
    ["git branch -D not read-only", plan("Bash", { command: "git branch -D old" }), null],
    ["git branch list allowed", plan("Bash", { command: "git branch -a" }), "allow"],
    ["git fetch --upload-pack not read-only", plan("Bash", { command: "git fetch --upload-pack='rm x' origin" }), null],
    ["gh pr merge not read-only", plan("Bash", { command: "gh pr merge 1109 --squash" }), null],
    ["gh api POST not read-only", plan("Bash", { command: "gh api repos/o/r/issues -f title=x" }), null],
    ["find -delete not read-only", plan("Bash", { command: "find . -name '*.tmp' -delete" }), null],
    ["sed -i not read-only", plan("Bash", { command: "sed -i 's/a/b/' f.txt" }), null],
    ["sed -n allowed", plan("Bash", { command: "sed -n '1,40p' f.txt" }), "allow"],
    ["sed w command not read-only", plan("Bash", { command: "sed -n 's/a/b/w out.txt' f.txt" }), null],
    ["curl -o not read-only", plan("Bash", { command: "curl -sSo x.bin https://x" }), null],
    ["curl -c cookie jar not read-only", plan("Bash", { command: "curl -s -c jar.txt https://x" }), null],
    ["curl GET allowed", plan("Bash", { command: "curl -fsS https://phoenix-hr.satopharma.com/api/healthz" }), "allow"],
    ["PATH= not read-only", plan("Bash", { command: "PATH=/tmp/evil ls" }), null],
    ["GIT_PAGER=cat allowed", plan("Bash", { command: "GIT_PAGER=cat git log -1" }), "allow"],
    ["node script not read-only", plan("Bash", { command: "node scripts/x.mjs" }), null],
    ["xargs not read-only", plan("Bash", { command: "ls | xargs rm" }), null],
    ["background job not read-only", plan("Bash", { command: "sleep 5 & rm x" }), null],
    ["PS reader allowed", plan("PowerShell", { command: "Get-ChildItem -Path 'F:\\x' -Filter *.ts | Select-Object Name, Length" }), "allow"],
    ["PS path with a dash allowed", plan("PowerShell", { command: "Get-ChildItem F:\\Phoenix\\phoenix-workforce -Filter *.md" }), "allow"],
    ["PS Remove-Item goes to the check", plan("PowerShell", { command: "Remove-Item x -Recurse" }), null],
    ["PS Remove-Item at a prompt denied", plan("PowerShell", { command: "Remove-Item x" }, "PermissionRequest"), "deny"],
    ["PS Set-Content not read-only", plan("PowerShell", { command: "Get-Content a | Set-Content b" }), null],
    ["PS static write not read-only", plan("PowerShell", { command: "[IO.File]::WriteAllText('a','b')" }), null],
    ["PS .Delete() not read-only", plan("PowerShell", { command: "(Get-Item x).Delete()" }), null],
    ["PS iex not read-only", plan("PowerShell", { command: "Get-Content s.ps1 | iex" }), null],
    ["PS .\\script not read-only", plan("PowerShell", { command: ".\\cleanup.ps1" }), null],
    ["PS subexpression in a string not read-only", plan("PowerShell", { command: 'Write-Output "$(Remove-Item x)"' }), null],
    ["PS in-memory replace allowed", plan("PowerShell", { command: "$t = Get-Content a -Raw; $t.Replace('a','b').Length" }), "allow"],
    ["PS redirect not read-only", plan("PowerShell", { command: "Get-Process > p.txt" }), null],
    ["SELECT allowed", plan("mcp__supabase-production__execute_sql", { project_id: "x", query: "select count(*) from t -- delete" }), "allow"],
    ["DELETE goes to the check", plan("mcp__supabase-production__execute_sql", { project_id: "x", query: "delete from t" }), null],
    ["write CTE goes to the check", plan("mcp__supabase-production__execute_sql", { query: "with d as (delete from t returning *) select * from d" }), null],
    ["Read allowed", plan("Read", { file_path: "F:/x" }), "allow"],
    ["browser screenshot allowed", plan("mcp__claude-in-chrome__computer", { action: "screenshot" }), "allow"],
    ["browser click goes to the check", plan("mcp__claude-in-chrome__computer", { action: "left_click", coordinate: [1, 2] }), null],
    ["browser batch with a click goes to the check", plan("mcp__Claude_Browser__browser_batch", { actions: [{ name: "navigate", input: {} }, { name: "computer", input: { action: "left_click" } }] }), null],
    ["MCP list allowed", plan("mcp__ccd_session_mgmt__list_sessions", {}), "allow"],
    ["MCP write at a prompt allowed as before", plan("mcp__ccd_session_mgmt__send_message", { message: "x" }, "PermissionRequest"), "allow"],
  ];
  let fail = 0;
  for (const [name, input, want] of cases) {
    const got = planDecision(input)?.behavior ?? null;
    if (got !== want) { fail++; console.log(`FAIL ${name}: wanted ${want}, got ${got}`); }
  }
  console.log(`${cases.length - fail}/${cases.length} plan-mode cases pass`);
  process.exit(fail ? 1 : 0);
}

if (process.argv[2] === "selftest") selftest();

try {
  const input = JSON.parse(readFileSync(0, "utf8") || "{}");
  const event = input.hook_event_name === "PreToolUse" ? "PreToolUse" : "PermissionRequest";
  const d = planDecision(input);
  if (d) {
    log(`[${event === "PreToolUse" ? "pre" : "perm"} ${String(input.session_id || "").slice(0, 8)}${input.agent_id ? " " + String(input.agent_id).slice(0, 8) : ""}] ${d.behavior} ${d.why}`);
    process.stdout.write(JSON.stringify(render(event, d)));
  }
  process.exit(0);
} catch (e) {
  if (e?.[Symbol.for("phx.hook-exit")]) throw e;
  process.exit(0);
}
