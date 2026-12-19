// phoenix-primary-follow.mjs - keeps Phoenix's primary checkout on GitHub's main (owner, 19 Dec 2026: "Keep it current").
//
// WHY: on 19 Dec 2026 the primary was 39 commits behind origin/main. In the desktop app every hook runs in the
// PRIMARY and sessions there read its CLAUDE.md and AGENTS.md, so merged rule changes did not reach them; once the
// global CLAUDE.md shrank, they had no spare-laptop rule at all.
//
// It only ever FAST-FORWARDS, and only when that cannot touch anyone's work. It skips when:
//   - the checkout is not on main (a session switched it);
//   - a tracked file is changed or staged;
//   - a git operation is under way (index.lock, merge, rebase, cherry-pick);
//   - the session lock was refreshed in the last 2 minutes (a session is running tools there right now);
//   - local main has commits GitHub's main has not (never commit onto local main: that needs a person).
// Untracked files are left alone; if one would be overwritten, git refuses the merge and nothing moves.
//
// Run: every 15 min by the scheduled task "Phoenix Primary Follows GitHub", windowless through
// conhost.exe --headless. Log: ~/.claude/logs/phoenix-primary-follow.log (moves, refusals, and a skip only when
// the primary is behind). Test: node phoenix-primary-follow.mjs --dry (says what it would do, moves nothing).
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const P = process.env.PHX_FOLLOW_REPO || 'F:\\Phoenix Workforce\\phoenix-workforce'; // env: tests only
const GIT = fs.existsSync('C:\\Program Files\\Git\\cmd\\git.exe') ? 'C:\\Program Files\\Git\\cmd\\git.exe' : 'git';
const LOG = path.join(os.homedir(), '.claude', 'logs', 'phoenix-primary-follow.log');
const DRY = process.argv.includes('--dry');
const LOCK_QUIET_MS = 2 * 60 * 1000;

const cairo = () => new Date().toLocaleString('en-GB', { timeZone: 'Africa/Cairo', hour12: false });
const log = (msg) => { const line = `${cairo()}  ${msg}`; if (DRY) console.log(line); else fs.appendFileSync(LOG, line + '\n'); };
const git = (...args) => {
  const r = spawnSync(GIT, ['-C', P, ...args], { encoding: 'utf8', timeout: 90000, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' }, windowsHide: true });
  return { ok: r.status === 0, out: (r.stdout || '').trim(), err: (r.stderr || '').trim() };
};

function lockAgeMs() {
  try {
    const l = JSON.parse(fs.readFileSync(path.join(P, '.claude', 'session.lock'), 'utf8'));
    const t = Date.parse(l.refreshedAt || l.startedAt || '');
    return Number.isFinite(t) ? Date.now() - t : Infinity;
  } catch { return Infinity; }
}

function main() {
  if (!fs.existsSync(path.join(P, '.git'))) return log(`SKIP: no git checkout at ${P}`);
  const fetched = git('fetch', '-q', 'origin', 'main');
  if (!fetched.ok) return log(`SKIP: fetch failed (${fetched.err.split('\n')[0]})`);
  const behind = Number(git('rev-list', '--count', 'HEAD..origin/main').out || 0);
  const ahead = Number(git('rev-list', '--count', 'origin/main..HEAD').out || 0);
  const branch = git('branch', '--show-current').out;
  if (branch !== 'main') { if (DRY) log(`SKIP: on branch "${branch}", not main`); return; }
  if (!behind) { if (DRY) log('current: nothing to do'); return; }
  const why = [];
  if (ahead) why.push(`local main has ${ahead} commit(s) GitHub does not`);
  const changed = git('status', '--porcelain', '--untracked-files=no').out;
  if (changed) why.push(`${changed.split('\n').length} changed file(s)`);
  const busy = ['index.lock', 'MERGE_HEAD', 'REBASE_HEAD', 'CHERRY_PICK_HEAD', 'rebase-merge', 'rebase-apply'].filter((f) => fs.existsSync(path.join(P, '.git', f)));
  if (busy.length) why.push(`git busy (${busy.join(', ')})`);
  const age = lockAgeMs();
  if (age < LOCK_QUIET_MS) why.push(`a session ran a tool there ${Math.round(age / 1000)} s ago`);
  if (why.length) return log(`SKIP (${behind} behind): ${why.join('; ')}`);
  const before = git('rev-parse', '--short=10', 'HEAD').out;
  if (DRY) return log(`WOULD MOVE ${before} -> origin/main (${behind} commit(s))`);
  const m = git('merge', '--ff-only', '-q', 'origin/main');
  if (!m.ok) return log(`REFUSED by git (${behind} behind): ${(m.err || m.out).split('\n').slice(0, 2).join(' | ')}`);
  const after = git('rev-parse', '--short=10', 'HEAD').out;
  log(`MOVED ${before} -> ${after} (${behind} commit(s)): ${git('log', '-1', '--format=%s').out.slice(0, 120)}`);
}

try { main(); } catch (e) { log(`ERROR: ${String(e && e.message || e).slice(0, 200)}`); process.exitCode = 1; }
