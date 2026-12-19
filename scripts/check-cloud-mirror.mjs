#!/usr/bin/env node
// Does the branch carry a current cloud mirror? The same question bash-guard C20 asks before a push
// that touches `.claude/`, asked AFTER the commit, so it can stand inside one commit-and-push command.
//
// Why: C12 turns `git commit … && git push` into one command with the secret scan between the two, but
// it refused that shape outright whenever anything under `.claude/` was pending — C20 reads the mirror
// in HEAD before the commit exists, so it could not vouch for what the commit would ship. 58 of the 122
// C12 refusals from 20 Nov to 19 Dec 2026 were that case, about ten a day by the end, each a wasted round
// trip that then went out as two commands anyway. The rewrite now puts this check in front of the scan,
// and C20 stands down for that one command. Account: docs/repeat-audit-2026-12-19.md, "The third round".
//
//   node scripts/check-cloud-mirror.mjs [--root <checkout>]
//
// Exit 0: the branch does not touch `.claude/`, or its mirror matches the live memory, or there is no
// live memory to compare (a cloud runner) — the same fail-open readings C20 takes. Exit 1: drifted, with
// what drifted and the fix. Pinned by tests/secret-scan-push-guard.test.ts.
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { readMirrorFromRef } from './cloud-mirror-source.mjs';
import { cloudMirrorDrift, cloudMirrorDriftReport } from './cloud-mirror-drift.mjs';
import { refuseUnknownFlags } from "./lib/refuse-arguments.mjs";
import { resolveMemoryDir } from './lib/memory-dir.mjs';

refuseUnknownFlags({ name: "check-cloud-mirror", entry: import.meta.url, known: ["--root"] });

const at = process.argv.indexOf('--root');
const root = resolve(at > -1 && process.argv[at + 1] ? process.argv[at + 1] : process.cwd());

let touchesClaude = false;
try {
  const names = execFileSync('git', ['diff', '--name-only', 'origin/main...HEAD'], {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
    timeout: 20000,
  });
  touchesClaude = names.split(/\r?\n/).some((name) => name.trim().startsWith('.claude/'));
} catch {
  /* no origin/main or a detached head: C20 allows here too */
}
if (!touchesClaude || process.env.PHX_MIRROR_OK === '1') process.exit(0);

let drift = null;
try {
  const memoryDir = resolveMemoryDir(root);
  const live = new Map();
  for (const name of readdirSync(memoryDir)) {
    if (!name.toLowerCase().endsWith('.md') || name.includes('.bak')) continue;
    live.set(name, readFileSync(join(memoryDir, name), 'utf8'));
  }
  const mirror = readMirrorFromRef({ root, ref: 'HEAD' });
  if (mirror !== null && mirror.size > 0 && live.size > 0) drift = cloudMirrorDrift({ live, mirror });
} catch {
  drift = null;
}
if (!drift || drift.drifted === 0) process.exit(0);

console.error(
  [
    'C20 - the commit is made, but the cloud mirror it would ship has drifted from the live memory, so the push did not run.',
    ...cloudMirrorDriftReport(drift, { max: 4 }),
    'Refresh it, commit the refresh, and push again:',
    '  node scripts/sync-cloud-context.mjs',
    'For a .claude change that has to go out before the refresh: PHX_MIRROR_OK=1 git push',
  ].join('\n'),
);
process.exit(1);
