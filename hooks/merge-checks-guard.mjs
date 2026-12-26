#!/usr/bin/env node
/**
 * merge-checks-guard.mjs — bash-guard clause C21, MACHINE-WIDE (2026-11-04).
 *
 *   PreToolUse (Bash|PowerShell)   node merge-checks-guard.mjs
 *     - a `gh pr merge` of a PR whose checks are RED, STILL RUNNING or NOT REPORTED on its head commit
 *       is DENIED, in any repository. So is a merge it cannot pin to ONE PR (a branch name, a variable, no
 *       number after other commands, two merges at once) and a merge through `gh api`.
 *   node merge-checks-guard.mjs selftest
 *     - the deny set and the allow set, driven through this hook as a real subprocess with a `gh` shim
 *       on PATH. Expect "0 failed" after editing this file.
 *
 * WHY. The owner's repositories live on a personal account on the free plan, where a private
 * repository's branch protection answers 403 — GitHub does NOT refuse a merge on red there. Measured
 * 2026-11-04 on phoenix-people-workforce: PR 18 red on `checks` and PR 20 with `validate` still
 * running were both one command from `main`. The owner's words that day: "make all the CI safe and
 * fast in all repos, all sessions".
 *
 * WHY AT THE USER LEVEL. The clause is phoenix-workforce `.claude/hooks/bash-guard.mjs` C21, pinned by
 * `tests/merge-checks-guard.test.ts`, with its verdict in `scripts/merge-checks-verdict.mjs`. It only
 * answers in sessions whose project is that repo. This copy answers everywhere else. When the
 * session's own project wires a bash-guard carrying C21, this hook stays silent — one refusal, not two.
 *
 * WHAT IT JUDGES. The required names from live protection when it answers. For phoenix-people-workforce
 * when it does not: `validate` and `checks` — AGENTS.md §2's declaration, copied here because a session
 * in another folder cannot read that file; if the declaration changes, change PHOENIX_REQUIRED too.
 * Any other repository with no readable protection: nothing failing and nothing still running; a
 * repository with no CI at all goes through.
 *
 * FAILS CLOSED on the read (a check it cannot read is a merge it cannot vouch for, and `gh pr merge`
 * needs the same network); FAILS OPEN on its own bugs (a parse error exits 0).
 *
 * STAND-DOWN, for the owner's own words only:  PHX_RED_MERGE_OK=1 <the same command>
 *                                               ($env:PHX_RED_MERGE_OK=1; … in PowerShell)
 */
import { execFile } from 'node:child_process';
import { closeSync, existsSync, openSync, readFileSync, readSync } from 'node:fs';
import { join } from 'node:path';

const mode = String(process.argv[2] ?? '');

const PHOENIX_REPO = 'sato-pharma/phoenix-people-workforce';
const PHOENIX_REQUIRED = ['validate', 'checks'];

const GH_PR_MERGE = /(?:^|[\n|&;(])\s*(?:[A-Za-z_]\w*=\S+\s+)*gh(?:\.exe)?\s+pr\s+merge(?:\s|$)/i;
const STAND_DOWN = /(?:^|[\s;&|(])\s*(?:\$env:)?PHX_RED_MERGE_OK\s*=\s*['"]?1['"]?(?![\w.])/i;

function deny(reason) {
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason },
    }),
  );
  process.exit(0);
}

// ── a failed read is asked again (copied from phoenix-workforce .claude/hooks/lib/gh-retry.mjs) ─────────

// A GitHub read that FAILED is asked again before a merge is refused for it. Until 26 Dec 2026 one lost
// read was a refusal: 73 in a week, 46 pull requests, every one of them merged later by the same command
// (docs/repeat-audit-2026-12-19.md, "The weekly audit of 26 December"). An ANSWER is never asked again,
// so a red, running or missing check is refused on the first read exactly as before.
//
// 🔴 THE WHOLE HOOK HAS 90 s, AND A HOOK THAT RUNS OUT LETS THE MERGE THROUGH. So no retry starts or runs
// past GH_RETRY_WINDOW_MS from the first read; the reads after it still have their own 20 s each.
const GH_READ_TIMEOUT_MS = 20000;
const GH_RETRY_DELAYS_MS = [1000, 3000];
const GH_RETRY_WINDOW_MS = 25000;
const GH_RETRY_MIN_MS = 3000;

/** GitHub (or gh) answered, and the same question gets the same answer: no access, no such thing, no quota. */
const ANSWERED = /HTTP 4(?!08|29)\d\d|Could not resolve to an? |rate limit|gh auth login|authentication|maxBuffer|not recognized as|no pull requests found/i;

/** Why a gh call failed, in one line: its own error text, never only "Command failed: gh …". */
function ghFailure(error, stderr = '') {
  if (error?.killed) return `no answer within ${Math.round(GH_READ_TIMEOUT_MS / 1000)} s`;
  const said = String(stderr).split('\n').map((l) => l.trim()).filter(Boolean)[0];
  return said || (/maxBuffer/.test(String(error?.message)) ? String(error.message) : `gh exited ${error?.code ?? 'with an error'} and said nothing`);
}

/**
 * Runs `read(timeoutMs)` and asks again after a failure that may pass. `read` rejects with an error whose
 * message is `ghFailure`'s line. Rejects with the last failure and how many times it was asked.
 */
async function readWithRetry(read, { startedAt, label = '', now = Date.now, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  const left = () => startedAt + GH_RETRY_WINDOW_MS - now();
  let timeout = GH_READ_TIMEOUT_MS;
  for (let asked = 1; ; asked++) {
    try {
      return await read(timeout);
    } catch (e) {
      const why = String(e?.message ?? e);
      const wait = GH_RETRY_DELAYS_MS[asked - 1];
      if (wait === undefined || ANSWERED.test(why) || left() < wait + GH_RETRY_MIN_MS) {
        throw new Error(`${why}; asked ${asked === 1 ? 'once' : `${asked} times`}${label ? `: ${label}` : ''}`);
      }
      await sleep(wait);
      timeout = Math.min(GH_READ_TIMEOUT_MS, left());
    }
  }
}

// ── the verdict (copied from phoenix-workforce scripts/merge-checks-verdict.mjs) ────────────────────

const FAILED = new Set(['failure', 'cancelled', 'timed_out', 'action_required', 'startup_failure', 'stale']);
const FOREVER_QUEUED_APPS = new Set(['claude', 'vercel', 'railway-app']);

function stateOf(entry) {
  if (entry.kind === 'status') return entry.state === 'success' ? 'pass' : entry.state === 'pending' ? 'pending' : 'fail';
  if (entry.status !== 'completed') return 'pending';
  if (entry.conclusion === 'success') return 'pass';
  if (entry.conclusion === 'skipped' || entry.conclusion === 'neutral') return 'skipped';
  return FAILED.has(entry.conclusion) ? 'fail' : 'pending';
}

export function mergeChecksVerdict({ required, runs, statuses = [] }) {
  const entries = new Map();
  for (const r of Array.isArray(runs) ? runs : []) {
    if (!r || typeof r.name !== 'string') continue;
    const prev = entries.get(r.name);
    if (!prev || Number(r.id ?? 0) >= Number(prev.id ?? 0)) entries.set(r.name, { ...r, kind: 'run' });
  }
  for (const s of Array.isArray(statuses) ? statuses : []) {
    if (s && typeof s.context === 'string') entries.set(s.context, { name: s.context, state: s.state, kind: 'status' });
  }
  const red = [];
  const pending = [];
  const missing = [];
  if (Array.isArray(required) && required.length > 0) {
    for (const name of required) {
      const e = entries.get(name);
      if (!e) missing.push(name);
      else if (['fail', 'skipped'].includes(stateOf(e))) red.push(name);
      else if (stateOf(e) === 'pending') pending.push(name);
    }
    return { ok: !red.length && !pending.length && !missing.length, red, pending, missing, judged: `the required checks (${required.join(', ')})` };
  }
  for (const [name, e] of entries) {
    const s = stateOf(e);
    if (s === 'fail') red.push(name);
    else if (s === 'pending' && !(e.kind === 'run' && e.status === 'queued' && FOREVER_QUEUED_APPS.has(String(e?.app?.slug ?? '')))) {
      pending.push(name);
    }
  }
  return { ok: !red.length && !pending.length, red, pending, missing, judged: entries.size === 0 ? 'no checks at all' : 'every check on the commit' };
}

function describeVerdict(v) {
  const parts = [];
  if (v.red.length) parts.push(`red: ${v.red.join(', ')}`);
  if (v.pending.length) parts.push(`still running: ${v.pending.join(', ')}`);
  if (v.missing.length) parts.push(`not reported on this commit yet: ${v.missing.join(', ')}`);
  return parts.join(' · ');
}

// ── reading the command ─────────────────────────────────────────────────────────────────────────────

// The reader below is copied from phoenix-workforce `.claude/hooks/bash-guard.mjs` (its PR 1473, 23 Dec
// 2026) — change it there first, then here. Before it, a merge had to stand bare at a command position
// and the PR was the first number anywhere after it.

/** A backslash escapes in bash; in PowerShell it is a path separator, never an escape. */
let backslashEscapes = true;

function commandSegments(text) {
  const segments = [];
  let current = '';
  let quote = null;
  let escaped = false;
  for (const ch of text) {
    // `"a\"|b"` is ONE quoted word to bash: a backslash escapes the next character outside single
    // quotes, so `\"` neither closes a double quote nor opens one (2026-10-22: 13 refused greps).
    if (escaped) {
      escaped = false;
      current += ch;
    } else if (ch === '\\' && backslashEscapes && quote !== "'") {
      escaped = true;
      current += ch;
    } else if (quote) {
      if (ch === quote) quote = null;
      current += ch;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
    } else if ('\n|;&('.includes(ch)) {
      segments.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  segments.push(current);
  return segments;
}

const binName = (token) =>
  String(token ?? '')
    .replace(/^.*[\\/]/, '')
    .toLowerCase();

/** The words of one command segment, quotes removed. */
function shellWords(segment) {
  const words = [];
  let current = null;
  let quote = null;
  let escaped = false;
  for (const ch of segment) {
    if (escaped) {
      escaped = false;
      // Inside double quotes only `\"`, `\\`, `\$` and `` \` `` drop the backslash; `F:\a` stays a path.
      current = (current ?? '') + (quote === '"' && !'"\\$`'.includes(ch) ? `\\${ch}` : ch);
    } else if (ch === '\\' && backslashEscapes && quote !== "'") {
      escaped = true;
      current ??= '';
    } else if (quote) {
      if (ch === quote) quote = null;
      else current += ch;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      current ??= '';
    } else if (/\s/.test(ch)) {
      if (current !== null) words.push(current);
      current = null;
    } else {
      current = (current ?? '') + ch;
    }
  }
  if (current !== null) words.push(current);
  return words;
}

/** `gh pr merge` flags whose value is the NEXT word, so that word is never the PR being merged. */
const MERGE_VALUE_FLAGS = new Set([
  '-R', '--repo', '-b', '--body', '-F', '--body-file', '-t', '--subject', '-A', '--author-email', '--match-head-commit',
]);
/** Words that stand in front of a command in one segment and still run it. */
const MERGE_LEAD_WORDS = new Set([
  'then', 'do', 'else', 'elif', 'if', 'while', 'until', 'time', 'exec', 'command', 'nohup', 'env', 'call', 'winpty', 'sudo', '!', '{',
]);
const MERGE_SHELL_WORD = /^(?:bash|sh|zsh|dash|pwsh|powershell|cmd)$/;
const TIMEOUT_VALUE_FLAGS = new Set(['-k', '--kill-after', '-s', '--signal']);
const IS_GH_WORD = /^gh(?:\.exe|\.cmd)?$/;
const PR_URL = /^https?:\/\/[^/\s]+\/([\w.-]+)\/([\w.-]+)\/pull\/(\d{1,7})(?:[/?#]\S*)?$/i;

/**
 * What `gh pr merge` was told to merge, from the words that follow `merge` and nothing else: a number,
 * a pull-request URL (its number and its repository), nothing at all (the current branch's PR), or a
 * word this guard cannot turn into a number (a branch name, a variable) — `unresolved`, with the word.
 */
function mergeTargetOf(after) {
  let target = null;
  let help = false;
  for (let i = 0; i < after.length; i++) {
    const word = after[i];
    if (word === '--help' || word === '-h') help = true;
    else if (/^\d*>>?$/.test(word) || word === '<') i += 1; // `> file`, `2> file`: the file is not the PR
    else if (/^\d*[<>]/.test(word)) continue; // `2>&1`, `>file`
    else if (word.startsWith('-')) i += MERGE_VALUE_FLAGS.has(word) ? 1 : 0;
    else target ??= word;
  }
  const url = target === null ? null : PR_URL.exec(target);
  const prNumber = target !== null && /^\d{1,7}$/.test(target) ? target : url ? url[3] : null;
  return {
    help,
    prNumber,
    urlRepo: url ? `${url[1]}/${url[2].replace(/\.git$/i, '')}`.toLowerCase() : null,
    unresolved: target !== null && prNumber === null,
    named: target,
  };
}

/**
 * Every merge the command would run, read WORD BY WORD from its own segment: `gh pr merge` behind
 * `timeout 120`, `if … then`, `VAR=1`, `xargs` or a shell's `-c "…"`, a path-qualified gh, and a merge
 * through `gh api` (PUT `pulls/<n>/merge`, or the `mergePullRequest` mutation), which is `{ api: true }`.
 *
 * Until 23 Dec 2026 the merge clauses looked for `gh pr merge` standing bare at a command position and
 * took the first number anywhere after it, so `timeout 120 gh pr merge 3805` was not seen at all and
 * `gh pr merge --squash && sleep 20` was judged as PR 20. A quoted mention is still one WORD, never a
 * command. `preceded` says other commands run before a merge in the same command line: a merge that
 * names no PR is then a merge of whatever branch those commands leave the folder on.
 */
function mergeCalls(text, depth = 0) {
  const calls = [];
  let workBefore = false;
  for (const segment of commandSegments(text)) {
    let words = shellWords(segment);
    let fed = false;
    for (let pass = 0; pass < 12 && words.length > 0; pass++) {
      const head = binName(words[0]).replace(/\.(?:exe|cmd)$/, '');
      if (/^(?:\$env:)?[A-Za-z_][A-Za-z0-9_]*=/i.test(words[0]) || MERGE_LEAD_WORDS.has(head)) {
        words = words.slice(1);
      } else if (head === 'timeout') {
        let i = 1;
        while (i < words.length && words[i].startsWith('-')) i += TIMEOUT_VALUE_FLAGS.has(words[i]) ? 2 : 1;
        words = words.slice(i + 1); // past the duration
      } else if (head === 'xargs') {
        const at = words.findIndex((word, index) => index > 0 && IS_GH_WORD.test(binName(word)));
        fed = true; // its arguments arrive on stdin, where this guard cannot read them
        words = at < 0 ? [] : words.slice(at);
      } else if (MERGE_SHELL_WORD.test(head) && depth < 3) {
        const carried = words.slice(1).filter((word) => !/^(?:-|\/[ck]$)/i.test(word));
        const before = workBefore;
        calls.push(...mergeCalls(carried.join(' '), depth + 1).map((call) => ({ ...call, preceded: call.preceded || before })));
        workBefore = true;
        words = [];
      } else break;
    }
    if (words.length === 0) continue;
    const preceded = workBefore;
    workBefore = true;
    if (!IS_GH_WORD.test(binName(words[0]))) continue;
    const args = words.slice(1);
    let at = 0;
    const nextPlain = () => {
      while (at < args.length && args[at].startsWith('-')) at += args[at] === '-R' || args[at] === '--repo' ? 2 : 1;
      return String(args[at++] ?? '').toLowerCase();
    };
    const group = nextPlain();
    if (group === 'pr' && nextPlain() === 'merge') {
      calls.push({ ...mergeTargetOf(args.slice(at)), words, fed, preceded });
    } else if (group === 'api') {
      const put = args.some(
        (word, index) => /^(?:-X=?|--method=)PUT$/i.test(word) || (/^(?:-X|--method)$/.test(word) && /^PUT$/i.test(args[index + 1] ?? '')),
      );
      const endpoint = args.some((word) => /(?:^|\/)pulls\/[^/\s]+\/merge(?:[?#]|$)/i.test(word));
      if ((put && endpoint) || args.some((word) => /mergePullRequest/i.test(word))) calls.push({ api: true, words, preceded });
    }
  }
  return calls;
}

/** Heredoc bodies are data: a note that quotes a merge command runs nothing. */
function withoutHeredocBodies(text) {
  return text.replace(/<<-?\s*(['"]?)([A-Za-z_][A-Za-z0-9_]*)\1[\s\S]*?^[ \t]*\2[ \t]*\r?$/gm, '');
}

/** `--repo`/`-R` as `owner/name`, lower-cased, or null. `-r` is `--rebase`, so `-R` is case-sensitive. */
function repoFlag(words) {
  let value = null;
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (w === '--repo' || w === '-R') value = words[++i] ?? null;
    else if (w.startsWith('--repo=')) value = w.slice(7);
    else if (/^-R./.test(w)) value = w.slice(2).replace(/^=/, '');
  }
  if (!value) return null;
  const parts = value.replace(/^[a-z]+:\/\//i, '').replace(/\.git$/i, '').split('/').filter(Boolean);
  if (parts.length < 2 || parts.length > 3) return null;
  return parts.slice(-2).join('/').toLowerCase();
}

/**
 * What this command merges, or null when it merges nothing: `{ api }` for a merge through `gh api`,
 * else `{ prNumber, named, blocked }`, where `blocked` says why it cannot be pinned to one PR.
 */
function readMerge(cmd) {
  const calls = mergeCalls(withoutHeredocBodies(cmd)).filter((call) => !call.help);
  if (calls.some((call) => call.api)) return { api: true };
  if (calls.length === 0) {
    // The older test still counts where the word reader sees no merge (an unbalanced quote earlier in
    // the command, a heredoc fed to a shell), judged as before: a number, else this branch's PR.
    if (!GH_PR_MERGE.test(cmd)) return null;
    const after = cmd.slice(cmd.search(/gh(?:\.exe)?\s+pr\s+merge/i));
    const words = shellWords(commandSegments(after)[0] ?? '');
    const target = mergeTargetOf(words.slice(3));
    return target.help ? null : { prNumber: target.prNumber, named: target.urlRepo ?? repoFlag(words), blocked: '' };
  }
  const read = calls.map((call) => {
    const flag = repoFlag(call.words);
    const clash = call.urlRepo !== null && flag !== null && flag !== call.urlRepo;
    const blocked = call.unresolved
      ? `it names its PR as \`${String(call.named).slice(0, 80)}\`, not as a number`
      : clash
        ? 'its link and its --repo name two different repositories'
        : call.prNumber === null && (call.fed || call.preceded)
          ? 'it names no PR and runs other commands first, so the branch it merges may not be the one this folder is on now'
          : '';
    return { prNumber: call.prNumber, named: call.urlRepo ?? flag, blocked };
  });
  const several = read.some((m) => m.prNumber !== read[0].prNumber || m.named !== read[0].named);
  return several ? { ...read[0], blocked: 'it merges more than one PR' } : read[0];
}

// ── is a repo-level bash-guard already going to answer this call? ───────────────────────────────────

function head(file) {
  let fd = null;
  try {
    fd = openSync(file, 'r');
    const buf = Buffer.alloc(24576);
    return buf.subarray(0, readSync(fd, buf, 0, buf.length, 0)).toString('utf8');
  } catch {
    return '';
  } finally {
    if (fd !== null) try { closeSync(fd); } catch {}
  }
}
const mentionsBashGuard = (f) => {
  try {
    return existsSync(f) && readFileSync(f, 'utf8').includes('bash-guard');
  } catch {
    return false;
  }
};
export function repoGuardAnswers(startDirs) {
  for (const start of startDirs) {
    if (!start) continue;
    let dir = String(start).replace(/[\\/]+$/, '');
    for (let up = 0; up < 12 && dir; up++) {
      const guard = join(dir, '.claude', 'hooks', 'bash-guard.mjs');
      // C21 by its own header line — never the bare number: C20 is the cloud-mirror push clause, which
      // main's bash-guard already carried before this one, and matching it stood this hook aside there.
      if (existsSync(guard) && /^\/\/ +C21 a `gh pr merge`/m.test(head(guard))) {
        if (['dispatch.json', '../settings.json', '../settings.local.json'].some((f) => mentionsBashGuard(join(dir, '.claude', 'hooks', f)))) {
          return true;
        }
      }
      const parent = join(dir, '..').replace(/[\\/]+$/, '');
      if (parent === dir) break;
      dir = parent;
    }
  }
  return false;
}

// ── the hook ────────────────────────────────────────────────────────────────────────────────────────

if (mode !== 'selftest') {
  try {
    const input = JSON.parse(readFileSync(0, 'utf8') || '{}');
    if (input.tool_name !== 'Bash' && input.tool_name !== 'PowerShell') process.exit(0);
    const cmd = String(input?.tool_input?.command ?? '');
    if (!/merge/i.test(cmd)) process.exit(0); // nearly every command: nothing below can match it
    backslashEscapes = input.tool_name === 'Bash';
    const merge = readMerge(cmd);
    if (!merge) process.exit(0);
    if (STAND_DOWN.test(cmd) || process.env.PHX_RED_MERGE_OK === '1') process.exit(0);
    if (repoGuardAnswers([input?.cwd, process.env.CLAUDE_PROJECT_DIR])) process.exit(0);

    if (merge.api || merge.blocked) {
      deny(
        (merge.api
          ? 'C21 — this command merges a PR through `gh api`, where its checks are never read. '
          : `C21 — this guard cannot tell which PR this command merges: ${merge.blocked}. It is refused rather than judged on another PR’s checks. `) +
          'Run the merge as one command that names one PR by its number: `gh pr merge <number> --squash` (add ' +
          '`--repo <owner>/<name>` from another folder).',
      );
    }
    const { prNumber, named } = merge;
    const cwd = input?.cwd && existsSync(String(input.cwd)) ? String(input.cwd) : process.cwd();
    // Each read is ~0.75 s of network. One after another, a merge waited 5–17 s (measured 2026-11-06), so
    // the reads that do not depend on each other go out together: two rounds instead of five.
    const ghOnce = (args, timeout = GH_READ_TIMEOUT_MS) =>
      new Promise((done, fail) =>
        execFile('gh', args, { cwd, encoding: 'utf8', timeout, windowsHide: true, shell: process.platform === 'win32' }, (err, out, stderr) =>
          err ? fail(new Error(ghFailure(err, stderr))) : done(String(out).trim()),
        ),
      );
    const ghStartedAt = Date.now();
    const gh = (args) => readWithRetry((timeout) => ghOnce(args, timeout), { startedAt: ghStartedAt, label: `gh ${args.join(' ')}` });
    const standDown = String(input.tool_name).toLowerCase().includes('powershell')
      ? '$env:PHX_RED_MERGE_OK=1; <the same command>'
      : 'PHX_RED_MERGE_OK=1 <the same command>';
    const target = prNumber ? `PR #${prNumber}` : 'this branch’s PR';

    let repo = null;
    let verdict = null;
    let why = '';
    try {
      // Round 1: the repository and the PR. Unnamed, `gh pr view` reads the same repository `gh repo view` does.
      if (named && !/^[\w.-]+\/[\w.-]+$/.test(named)) throw new Error(`a repository name this guard will not pass to gh: ${named}`);
      const prArgs = ['pr', 'view', ...(prNumber ? [prNumber] : []), '--json', 'headRefOid,baseRefName', ...(named ? ['--repo', named] : [])];
      const [repoName, prJson] = await Promise.all([
        named ?? gh(['repo', 'view', '--json', 'nameWithOwner', '--jq', '.nameWithOwner']),
        gh(prArgs),
      ]);
      repo = String(repoName).toLowerCase();
      if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error(`a repository name this guard will not pass to gh: ${repo}`);
      const pr = JSON.parse(prJson || '{}');
      const sha = String(pr.headRefOid ?? '');
      const base = String(pr.baseRefName ?? '');
      if (!/^[0-9a-f]{40}$/i.test(sha)) throw new Error('no head commit came back for the PR');
      // Round 2: protection (unreadable on the free plan — that is not a failure), check runs and statuses.
      const [contexts, runsJson, statusesJson] = await Promise.all([
        /^[\w./-]+$/.test(base)
          ? ghOnce(['api', `repos/${repo}/branches/${base}/protection/required_status_checks`, '--jq', '.contexts']).catch(() => null)
          : null,
        gh(['api', `repos/${repo}/commits/${sha}/check-runs?per_page=100`, '--jq', '.check_runs']),
        gh(['api', `repos/${repo}/commits/${sha}/status`, '--jq', '.statuses']),
      ]);
      let required = null;
      try {
        const names = JSON.parse(contexts || '[]');
        if (Array.isArray(names) && names.length > 0) required = names.map(String);
      } catch {}
      if (!required && repo === PHOENIX_REPO) required = PHOENIX_REQUIRED;
      const runs = JSON.parse(runsJson || '[]');
      const statuses = JSON.parse(statusesJson || '[]');
      verdict = mergeChecksVerdict({ required, runs, statuses });
    } catch (e) {
      if (e?.[Symbol.for('phx.hook-exit')]) throw e;
      why = String(e?.message ?? e).split('\n')[0].slice(0, 200);
    }

    if (!verdict) {
      deny(
        `C21 — could not read the checks on ${target}${repo ? ` in ${repo}` : ''}, so this merge is refused rather than waved ` +
          `through (${why || 'no answer from gh'}). GitHub does not enforce required checks on this plan, so this read is ` +
          `the only thing between a red PR and main. Run the same merge again in a moment; if it keeps failing, read the ` +
          `checks with \`gh pr checks\`.\n\nOnly if the owner said in his own words to merge it anyway: ${standDown}`,
      );
    }
    if (!verdict.ok) {
      deny(
        `C21 — ${target}${repo ? ` in ${repo}` : ''} is not green on its head commit: ${describeVerdict(verdict)}. Judged on ` +
          `${verdict.judged}.\n\n🔴 GITHUB WOULD LET THIS MERGE THROUGH — this plan does not enforce required checks.\n\n` +
          'Still running: merge once it is green (wait in the BACKGROUND and act on the notification — never poll). Red: fix ' +
          `it on the branch and push.\n\nOnly if the owner said in his own words to merge it red: ${standDown}`,
      );
    }
    process.exit(0);
  } catch (e) {
    if (e?.[Symbol.for('phx.hook-exit')]) throw e; // a deny above ended this hook (hook-dispatch.mjs)
    process.exit(0); // fail open on the hook's own bugs
  }
}

// ── selftest ────────────────────────────────────────────────────────────────────────────────────────

if (mode === 'selftest') {
  const { spawnSync } = await import('node:child_process');
  const { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { delimiter } = await import('node:path');

  let failed = 0;
  let checks = 0;
  const ok = (name, cond, detail = '') => {
    checks++;
    if (cond) console.log(`  pass  ${name}`);
    else {
      failed++;
      console.log(`  FAIL  ${name}${detail ? ` — ${detail}` : ''}`);
    }
  };
  const dir = mkdtempSync(join(tmpdir(), 'phx-merge-checks-'));
  const SHA = '0123456789abcdef0123456789abcdef01234567';
  let n = 0;
  const shim = (answers) => {
    const bin = join(dir, `bin-${n++}`);
    mkdirSync(bin, { recursive: true });
    writeFileSync(join(bin, 'answers.json'), JSON.stringify(answers));
    writeFileSync(
      join(bin, 'gh.mjs'),
      'import{readFileSync}from"node:fs";import{dirname,join}from"node:path";import{fileURLToPath}from"node:url";' +
        'const t=JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)),"answers.json"),"utf8"));' +
        'const a=process.argv.slice(2).join(" ");const h=t.find(([k])=>a.includes(k));if(!h||h[1]===null)process.exit(1);process.stdout.write(h[1]);',
    );
    writeFileSync(join(bin, 'gh'), `#!/bin/sh\nexec "${process.execPath.replace(/\\/g, '/')}" "$(dirname "$0")/gh.mjs" "$@"\n`);
    try { chmodSync(join(bin, 'gh'), 0o755); } catch {}
    writeFileSync(join(bin, 'gh.cmd'), `@"${process.execPath}" "%~dp0gh.mjs" %*\r\n`);
    return bin;
  };
  const answers = (repo, runs, protection = null) => [
    ['nameWithOwner', repo],
    ['required_status_checks', protection],
    ['headRefOid,baseRefName', JSON.stringify({ headRefOid: SHA, baseRefName: 'main' })],
    ['check-runs', JSON.stringify(runs)],
    [`commits/${SHA}/status`, '[]'],
  ];
  const r = (name, status, conclusion) => ({ id: 1, name, status, conclusion, app: { slug: 'github-actions' } });
  const decide = (command, bin, tool = 'Bash') => {
    const env = { ...process.env, PATH: bin + delimiter + (process.env.PATH ?? '') };
    delete env.CLAUDE_PROJECT_DIR;
    delete env.PHX_RED_MERGE_OK;
    const res = spawnSync(process.execPath, [process.argv[1]], {
      cwd: dir,
      env,
      input: JSON.stringify({ tool_name: tool, cwd: dir, tool_input: { command } }),
      encoding: 'utf8',
    });
    const i = String(res.stdout).indexOf('{"hookSpecificOutput"');
    if (i < 0) return { decision: 'allow', reason: '' };
    const o = JSON.parse(String(res.stdout).slice(i)).hookSpecificOutput;
    return { decision: o.permissionDecision, reason: String(o.permissionDecisionReason) };
  };
  const PX = 'sato-pharma/phoenix-people-workforce';
  const green = [r('validate', 'completed', 'success'), r('checks', 'completed', 'success')];

  let d = decide('gh pr merge 17 --squash', shim(answers(PX, green)));
  ok('a green Phoenix PR merges', d.decision === 'allow', d.reason.slice(0, 120));
  d = decide('gh pr merge 18 --squash', shim(answers(PX, [r('validate', 'completed', 'success'), r('checks', 'completed', 'failure')])));
  ok('a Phoenix PR red on `checks` is refused', d.decision === 'deny' && /red: checks/.test(d.reason), d.reason.slice(0, 120));
  ok('  and judged on the declared pair when protection answers 403', /\(validate, checks\)/.test(d.reason));
  d = decide('gh pr merge 20', shim(answers(PX, [r('validate', 'in_progress', null)])));
  ok('a Phoenix PR still running is refused', d.decision === 'deny' && /still running: validate/.test(d.reason), d.reason.slice(0, 120));
  d = decide('gh pr merge 21', shim(answers(PX, [...green, r('mobile', 'completed', 'failure')])));
  ok('a red NON-required `mobile` does not hold a Phoenix merge', d.decision === 'allow', d.reason.slice(0, 120));
  d = decide('gh pr merge 7 --repo Omar-3-xx/FTP-Portal', shim(answers('x', [r('build', 'completed', 'failure')])));
  ok('another repo, no protection: a red check is refused', d.decision === 'deny' && /ftp-portal/.test(d.reason), d.reason.slice(0, 120));
  d = decide('gh pr merge 7 -R Omar-3-xx/FTP-Portal', shim(answers('x', [])));
  ok('another repo with no CI at all merges', d.decision === 'allow', d.reason.slice(0, 120));
  d = decide('gh pr merge 7', shim(answers('omar-3-xx/sato-anti-infective-app', [r('lint', 'completed', 'success')], '["build"]')));
  ok('live protection names win: a required check never reported is refused', d.decision === 'deny' && /not reported.*build/.test(d.reason), d.reason.slice(0, 120));
  d = decide('gh pr merge 9 --squash', shim([]));
  ok('an unreadable read FAILS CLOSED', d.decision === 'deny' && /could not read/.test(d.reason), d.reason.slice(0, 120));
  {
    // One lost read is asked again; a red answer after it is still red (26 Dec 2026).
    const flaky = (runs) => {
      const bin = shim(answers(PX, runs));
      const file = join(bin, 'gh.mjs');
      const lost = join(bin, 'lost').replace(/\\/g, '/');
      writeFileSync(file, 'import{existsSync,writeFileSync}from"node:fs";' + readFileSync(file, 'utf8').replace('const h=', () =>
        `if(a.includes("check-runs")&&!existsSync("${lost}")){writeFileSync("${lost}","");process.stderr.write("TLS handshake timeout");process.exit(1)}const h=`));
      return bin;
    };
    d = decide('gh pr merge 17 --squash', flaky(green));
    ok('one lost read does not refuse a green merge', d.decision === 'allow', d.reason.slice(0, 200));
    d = decide('gh pr merge 18 --squash', flaky([r('validate', 'completed', 'success'), r('checks', 'completed', 'failure')]));
    ok('a red answer after a lost read is still refused', d.decision === 'deny' && /red: checks/.test(d.reason), d.reason.slice(0, 200));
  }
  // The reads run side by side; only the protection read may fail quietly. A lost check-runs or status read denies.
  for (const lost of ['check-runs', `commits/${SHA}/status`]) {
    d = decide('gh pr merge 9 --squash', shim(answers(PX, green).map(([k, v]) => [k, k === lost ? null : v])));
    ok(`an unreadable ${lost.split('/').pop()} read FAILS CLOSED`, d.decision === 'deny' && /could not read/.test(d.reason), d.reason.slice(0, 120));
  }
  d = decide('gh pr merge 18', shim(answers(PX, [r('validate', 'completed', 'failure')])), 'PowerShell');
  ok('PowerShell gets its own stand-down spelling', /\$env:PHX_RED_MERGE_OK=1; /.test(d.reason));
  for (const c of ['PHX_RED_MERGE_OK=1 gh pr merge 18', '$env:PHX_RED_MERGE_OK=1; gh pr merge 18', 'gh pr merge --help', 'gh pr view 18', 'gh pr checks 18', 'git merge origin/main']) {
    ok(`allowed: ${c}`, decide(c, shim([])).decision === 'allow');
  }
  d = decide('PHX_MERGE_OK=1 gh pr merge 18', shim(answers(PX, [r('validate', 'completed', 'failure')])));
  ok("C10's PHX_MERGE_OK does NOT stand C21 down", d.decision === 'deny');

  // 23 Dec 2026: the merge is found wherever it stands, and judged on the PR its own words name.
  const FTP = 'Omar-3-xx/FTP-Portal';
  const redRuns = [r('build', 'completed', 'failure')];
  for (const c of [
    'timeout 120 gh pr merge 18 --squash',
    'if true; then gh pr merge 18 --squash; fi',
    'bash -c "gh pr merge 18 --squash"',
    'cd . && gh pr merge 18 --squash 2>&1 | tail -3',
    `gh pr merge https://github.com/${FTP}/pull/18 --squash`,
    'gh pr merge 18 --squash && node x.mjs --help',
    "cat > n.md <<'EOF'\nit's a note\nEOF\ngh pr merge 18 --squash",
  ]) {
    d = decide(c, shim(answers(FTP, redRuns)));
    ok(`refused, and judged on PR 18: ${c.replace(/\n/g, ' / ')}`, d.decision === 'deny' && /PR #18/.test(d.reason), d.reason.slice(0, 120));
  }
  d = decide('timeout 120 gh pr merge 17 --squash', shim(answers(FTP, [r('build', 'completed', 'success')])));
  ok('a green merge behind a timeout still merges', d.decision === 'allow', d.reason.slice(0, 120));
  d = decide('gh pr merge --squash && sleep 20', shim(answers(FTP, redRuns)));
  ok('a number in a LATER command is not the PR', d.decision === 'deny' && !/PR #20/.test(d.reason), d.reason.slice(0, 120));
  for (const c of [
    'gh pr merge some-branch --squash',
    'gh pr merge $PR --squash',
    'cd ../elsewhere && gh pr merge --squash',
    'gh pr merge 17 --squash && gh pr merge 18 --squash',
    `gh api -X PUT repos/${FTP}/pulls/18/merge`,
  ]) {
    d = decide(c, shim(answers(FTP, [r('build', 'completed', 'success')])));
    ok(`refused, naming the command that works: ${c}`, d.decision === 'deny' && /gh pr merge <number>/.test(d.reason), d.reason.slice(0, 120));
  }
  for (const c of [`gh api repos/${FTP}/pulls/18/merge`, 'git commit -m "docs: gh pr merge some-branch"', 'PHX_RED_MERGE_OK=1 gh pr merge some-branch']) {
    ok(`allowed: ${c}`, decide(c, shim([])).decision === 'allow');
  }

  // Stand-aside: a project wiring a bash-guard that carries C21 answers for itself; one that carries
  // only C20 (the cloud-mirror push clause, on main before C21 existed) does not, and this hook must.
  const project = (header) => {
    const root = mkdtempSync(join(dir, 'proj-'));
    mkdirSync(join(root, '.claude', 'hooks'), { recursive: true });
    writeFileSync(join(root, '.claude', 'hooks', 'bash-guard.mjs'), `${header}\nprocess.exit(0);\n`);
    writeFileSync(join(root, '.claude', 'settings.json'), '{"hooks":"bash-guard"}');
    return root;
  };
  const at = (root, bin) => {
    const env = { ...process.env, PATH: bin + delimiter + (process.env.PATH ?? '') };
    delete env.CLAUDE_PROJECT_DIR;
    delete env.PHX_RED_MERGE_OK;
    const res = spawnSync(process.execPath, [process.argv[1]], {
      cwd: root,
      env,
      input: JSON.stringify({ tool_name: 'Bash', cwd: root, tool_input: { command: 'gh pr merge 18' } }),
      encoding: 'utf8',
    });
    return String(res.stdout).includes('"deny"') ? 'deny' : 'allow';
  };
  const redBin = shim(answers(PX, [r('validate', 'completed', 'failure')]));
  ok('stands aside where the project wires a bash-guard carrying C21', at(project('//   C21 a `gh pr merge` of a PR'), redBin) === 'allow');
  ok('answers where the project bash-guard carries only C20', at(project('//   C20 a push that touches .claude'), redBin) === 'deny');

  rmSync(dir, { recursive: true, force: true });
  console.log(`\n${checks} checks, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
