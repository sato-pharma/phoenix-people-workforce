#!/usr/bin/env node
// PostToolUse + PostToolUseFailure(Bash) — M1: A MERGE REPORTS ITS OWN RESULT.
//
// After `gh pr merge <n>` the next call was almost always `gh pr view <n> --json state,mergedAt,mergeCommit`:
// 313 of them, 4-19 Dec 2026, because a merge run inside a worktree exits non-zero AFTER the remote merge
// already succeeded, so its exit code cannot be trusted (the ship skill, phase 5). This hook makes that one
// read itself, straight after the merge command, and hands the session the answer: MERGED with its time
// in Cairo and its merge commit, or the state it is still in. It names the one background command that
// proves the merge live, `node scripts/after-merge.mjs <n>`.
//
// It starts a process ONLY after a `gh pr merge` command, which tests/hook-hot-path.test.ts lists as not
// ordinary; every other call returns before anything runs. It never blocks: the merge already ran.
// Fails open, silent. Account: docs/repeat-audit-2026-12-19.md, "The next five". Pinned by
// tests/repeat-guards.test.ts.
import fs from 'node:fs';
import { mergeTarget, settleMessage } from './lib/repeat-guard-rules.mjs';

try {
  const input = JSON.parse(fs.readFileSync(0, 'utf8') || '{}');
  if (input?.tool_name !== 'Bash') process.exit(0);
  const target = mergeTarget(String(input?.tool_input?.command || ''));
  if (!target) process.exit(0);
  const { execFileSync } = await import('node:child_process');
  const args = ['pr', 'view', String(target.pr), '--json', 'state,mergedAt,mergeCommit'];
  if (target.repo) args.push('--repo', target.repo);
  let view = null;
  try {
    const cwd = input?.cwd && fs.existsSync(input.cwd) ? input.cwd : undefined;
    view = JSON.parse(execFileSync('gh', args, { cwd, encoding: 'utf8', timeout: 20000, stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true }));
  } catch {
    process.exit(0); // could not read it: say nothing rather than guess
  }
  const message = settleMessage(target.pr, view);
  if (message) {
    process.stdout.write(
      JSON.stringify({ hookSpecificOutput: { hookEventName: input?.hook_event_name || 'PostToolUse', additionalContext: message } }),
    );
  }
  process.exit(0);
} catch (e) {
  if (e?.[Symbol.for('phx.hook-exit')]) throw e;
  process.exit(0);
}
