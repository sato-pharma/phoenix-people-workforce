#!/usr/bin/env node
// PreToolUse(Bash|PowerShell|Read), for sessions OUTSIDE phoenix-workforce: its repeat-guard's R1 (a running
// job's output read again), R2 (the same PR's checks again within two minutes) and R6 (waiting in the
// foreground). Owner, 26 Dec 2026: "fix the four repeats that are not holding". Other folders had none of
// the three and lost 9.5 hours to foreground waits that week.
//
// It holds no rule: it runs the primary checkout's own hook with the argument `elsewhere`, so there is no
// copy to go stale. It stays silent when the session's project wires repeat-guard itself, when that file is
// not there, and while the primary is older than the argument (it would then run every rule).
// Tests: phoenix-workforce tests/repeat-guards.test.ts. Stand-downs: PHX_POLL_OK=1, PHX_WAIT_OK=1.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const GUARD = 'F:/Phoenix Workforce/phoenix-workforce/.claude/hooks/repeat-guard.mjs';
let run = false;
try {
  const project = process.env.CLAUDE_PROJECT_DIR || process.cwd();
  run = !existsSync(join(project, '.claude', 'hooks', 'repeat-guard.mjs')) && /const ELSEWHERE = process\.argv\[2\] === 'elsewhere'/.test(readFileSync(GUARD, 'utf8'));
} catch {
  run = false; // fails open
}
if (run) {
  process.argv[2] = 'elsewhere';
  await import(pathToFileURL(GUARD).href);
}
