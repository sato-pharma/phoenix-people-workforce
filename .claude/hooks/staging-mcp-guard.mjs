#!/usr/bin/env node
// The staging Supabase MCP server (mcp__supabase-staging__*) refused EVERY call from 13 Dec 2026 —
// 107 of 107 in a week, "You do not have permission to perform this action" — because the token in
// .mcp.json no longer reaches the staging project (production's list_projects returns only
// Phoenix HR). Each refusal was a full round trip that taught the next session nothing.
// Since 19 Dec 2026 the staging server has a token of its own, SUPABASE_STAGING_TOKEN (the owner's
// choice: production's token stays production-only), so a refusal now means that one is unset or
// lacks staging.
//
//   record (PostToolUse / PostToolUseFailure): a permission refusal writes its time to
//          ~/.claude/relay/state/staging-mcp.json; a call that succeeds deletes that file.
//   gate   (PreToolUse, through hook-dispatch): within RETRY_HOURS of a recorded refusal the call is
//          refused at once, with the reason. After that one call goes through as the probe, so the
//          gate lifts by itself the first time access is back.
//
// Only fs. Fails open. Account: docs/repeat-audit-2026-12-19.md. Pinned by tests/repeat-guards.test.ts.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const RETRY_HOURS = 6;
const HOME = process.env.USERPROFILE || os.homedir();
const STATE = path.join(HOME, '.claude', 'relay', 'state', 'staging-mcp.json');
const REFUSED = /do not have permission to perform this action/i;

try {
  const mode = process.argv[2] === 'record' ? 'record' : 'gate';
  const input = JSON.parse(fs.readFileSync(0, 'utf8') || '{}');
  if (!/^mcp__supabase-staging__/.test(String(input?.tool_name || ''))) process.exit(0);

  if (mode === 'record') {
    const text = JSON.stringify([input?.error ?? null, input?.tool_response ?? null]);
    if (REFUSED.test(text)) {
      fs.mkdirSync(path.dirname(STATE), { recursive: true });
      fs.writeFileSync(STATE, JSON.stringify({ refusedAt: new Date().toISOString(), tool: input.tool_name }));
    } else if (input?.hook_event_name !== 'PostToolUseFailure' && fs.existsSync(STATE)) {
      fs.rmSync(STATE, { force: true });
    }
    process.exit(0);
  }

  let refusedAt = null;
  try {
    refusedAt = Date.parse(JSON.parse(fs.readFileSync(STATE, 'utf8')).refusedAt);
  } catch {
    process.exit(0);
  }
  const age = Date.now() - refusedAt;
  if (!Number.isFinite(age) || age < 0 || age > RETRY_HOURS * 3600 * 1000) process.exit(0);
  const when = new Date(refusedAt).toLocaleString('en-GB', { timeZone: 'Africa/Cairo', dateStyle: 'medium', timeStyle: 'short' });
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'deny',
        permissionDecisionReason:
          `The staging Supabase server refused this machine's token again at ${when} Cairo ("You do not have ` +
          'permission to perform this action"): SUPABASE_STAGING_TOKEN, the staging token in .mcp.json, is ' +
          'unset in this session or does not reach the staging project. Staging is ' +
          `out of reach from here until that access is restored, so this call is refused without the round ` +
          `trip. One call is let through every ${RETRY_HOURS} hours to see whether access is back. Do the work ` +
          'without staging, and tell the owner staging is unreachable if the task needs it.',
      },
    }),
  );
  process.exit(0);
} catch (e) {
  if (e?.[Symbol.for('phx.hook-exit')]) throw e;
  process.exit(0);
}
