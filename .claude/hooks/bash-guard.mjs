#!/usr/bin/env node
// PreToolUse(Bash|PowerShell) guard — deterministic, zero-cost.
// Blocks the commands the memory documents as silent traps in THIS repo:
//   C1  recursive grep  — ~346k path entries make `grep -r` hang 10-40s+. Use rg / git grep.
//   C6  pnpm inside a LINKED WORKTREE — its deps check offers to delete the PRIMARY's
//       node_modules, which every worktree's node_modules is only a junction to.
//   C7  a raw `next dev` — it skips scripts/dev-server.mjs, so Next hands the server half of RAM
//       (8,086 MB here) instead of the launcher's 4,096, and nothing refuses a second server.
//   C8  a LOCAL typecheck — it needs 4.0-4.5 GB, dies at node's own ~4.1 GB default, and the memory
//       watchdog reaps it. A reaped run prints nothing, so the session re-runs it in another
//       spelling. PHX_TYPECHECK_OK=1 (or $env:PHX_TYPECHECK_OK=1) stands it down for one command.
//   C10 a MERGE of a PR too SMALL to be worth its own two CI runs — a merge costs the same two
//       runs whatever its size, and 110 of them landed in one day on 2026-09-29 while 41% of
//       the week's merges touched 3 files or fewer. It refuses SIZE only: nothing here delays
//       a merge or counts how many have run (the owner cut a cooldown the same evening —
//       merges go when they are ready). An ALREADY-OPEN, ALREADY-GREEN PR goes straight through
//       from 2026-10-01 — its PR run is paid, so there is nothing left to save (owner: "make the
//       merge guard stop blocking an already-green PR"). PHX_MERGE_OK=1 stands it down for one
//       command.
//   C12 a `git push` whose working tree holds a SECRET — gitleaks, same binary and flags as CI,
//       run BEFORE the push so a key never reaches the remote history at all. Replaces the
//       per-PR secret-scan (owner, 2026-09-29), which billed a full minute on ~186 runs a day
//       for a 23s job. Not installed = warn and ALLOW; the daily scan over main is the backstop.
//       One command that commits AND pushes is refused outright: this runs before it starts, so the
//       new commit does not exist to be scanned. Commit first, then push as a second command.
//       It scans what each push sends, from where it runs, and refuses what it cannot name yet.
//       PHX_SECRETS_OK=1 stands it down for a finding you have read and judged a fixture.
//   C13 a MERGE of a PR that is a MEMBER of an open roll-up — the one merge that destroys the
//       roll-up built to replace it — and, on the roll-up ITSELF, a merge carrying a member that
//       has been pushed since it was built, which would ship the superseded commit and strand
//       that member in a conflict no CI run can clear.
//       AGENTS.md has said to check for an open `codex/rollup-*`
//       first since 2026-09-30 and the three-minute window has been lost at least four times
//       anyway, because a comment on a PR is not enforcement. It reads the roll-up's own body,
//       which is the only place members are recorded, so nothing extra has to be marked and
//       nothing can drift. PHX_MERGE_OK=1 stands it down.
//   C11 a MANUAL dispatch of `synthetic-journeys` past a daily cap — the production smoke suite
//       bills 3 minutes a run and its 6/day cadence is a cost decision already taken; on
//       2026-09-29 it was dispatched BY HAND 19 times against 2 scheduled. Machine-wide and
//       per day, because C9 counts per session and exempts main. PHX_SMOKE_OK=1 stands it down.
//   C14 a FOREGROUND `until|while … sleep` loop polling remote-check — 17.6 session-hours of them
//       on 4-8 Oct 2026, each pinned at the 600s Bash ceiling. Run remote-check once with
//       run_in_background and act on the notification; its exit code is the verdict. A background
//       loop is allowed. PHX_POLL_OK=1 stands it down.
//   C15 a FOREGROUND remote-check RUN (`node scripts/remote-check.mjs lint|typecheck|test|build|all`)
//       — on 8 Oct 2026, after the PR's CI became the verdict, sessions still ran them in the
//       foreground: ~1 session-hour in 6 h, 19 min for one `all`. Run it with run_in_background, or
//       skip it and let the PR answer. `lockfile` is work, not a check, and passes.
//       PHX_REMOTE_FG_OK=1 stands it down.
//   C16 a FOREGROUND sleep that waits on a BACKGROUND TASK's output file (`…/tasks/<id>.output`) —
//       50 session-minutes in 6 h on 8 Oct 2026. The harness notifies the session when that task
//       ends; read the file once then. PHX_POLL_OK=1 stands it down.
//   C17 a BACKGROUND `cat` with nothing feeding it — no file, no heredoc, no `<`, no pipe. A
//       background command's input is a pipe nothing ever writes to or closes, so it waits forever:
//       on 8 Oct 2026 one held a worktree for over an hour and kept its session from being archived.
//       A foreground one is let through (its input is closed, so it exits at once).
//       PHX_STDIN_OK=1 stands it down.
//   C19 a command that would land in Python's INTERACTIVE REPL — a bare `python`/`python3`/`py` with
//       no script, no `-c` and nothing feeding it, or a `python - <<DELIM` whose closing delimiter is
//       missing. With no console attached, 3.13/3.14's _pyrepl dies in windows_console.getheightwidth
//       (`OSError: [WinError 123]`) and reprints that traceback for ever: measured 2026-10-15,
//       1,774,873 bytes in 3 s — about 2.2 GB an hour. Three background tasks did it into their
//       `tasks/<id>.output` on 9, 10 and 15 Oct 2026 and left 12.5 GB, 5.4 GB and 2.4 GB on C:.
//       `PYTHON_BASIC_REPL=1` in the command is accepted (176 bytes, then it exits);
//       PHX_PYTHON_REPL_OK=1 stands the clause down.
//   C21 a `gh pr merge` of a PR whose checks are red, still running or not reported on its head
//       commit — any repository. GitHub stopped refusing that on 2026-11-04 (personal account, free
//       plan: protection answers 403 on a private repo). Names from live protection, else AGENTS.md
//       §2's declaration; fails CLOSED. PHX_RED_MERGE_OK=1 stands it down, on the owner's words only.
//       `~/.claude/hooks/merge-checks-guard.mjs` carries it to sessions in every other folder.
//   C22 a `gh pr merge` of a Phoenix PR carrying a `supabase/migrations/*.sql` file that production's
//       ledger does not record and the PR head's ACKNOWLEDGED_EXCEPTIONS does not name — a merge ships
//       the code and applies no migration (21 Nov 2026: seven outstation approvals failed with
//       PGRST202). scripts/migration-merge-gate.mjs; fails CLOSED. PHX_MIGRATION_MERGE_OK=1 stands it
//       down, on the owner's words only.
//
// And triggers one NON-blocking side effect:
//   C5  worktree removal — hands the command to worktree-exit-guard.mjs --pre-removal so the
//       backup check is LOGGED while the directory still exists. Never denies. See that file for
//       why the SessionEnd check alone was not enough.
//
// RETIRED 2026-08-10:
//   C4  standalone jq — blocked jq because it was not installed and emitted zero output, which
//       looks identical to success. jq 1.8.2 is now installed (scoop, ~/scoop/shims/jq.exe), so
//       the guard was denying a command that works. A guard asserting something untrue is worse
//       than no guard: it costs every session a wasted round trip and teaches a false fact.
//       If jq ever disappears from PATH again, restore the check rather than reasoning around it.
// FAILS OPEN: any parse/logic error exits 0 (allow). A hook bug must never block a real command.
import { exec, execFile, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { gitLayout } from '../../scripts/lib/git-layout.mjs';
import {
  commitPushRewrite,
  commitsAhead,
  pushRefusalReason,
  pushScanPlan,
  scanBranchCommits,
  SECRET_SCAN_TIMEOUT_MS,
  withKnownSubstitutions,
} from './lib/secret-scan.mjs';
import { declaredRequiredChecks, REPO as PHOENIX_REPO } from '../../scripts/required-check-names.mjs';

function deny(reason) {
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'deny',
        permissionDecisionReason: reason,
      },
    }),
  );
  process.exit(0);
}

/** `C:\a\B` and `c:/a/b` are one folder to git and two strings to `===`. */
const normPath = (value) => String(value).replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();

/**
 * A command position: the start of the command, or after a newline / `|` / `&` / `;` / `(`.
 * That is what catches `cd x && pnpm run test`, a `pnpm` on its own line of a multi-line command,
 * and `$(pnpm -v)`.
 *
 * A BACKTICK is deliberately NOT a separator here. It opens a command substitution in bash, but in
 * this repo it far more often opens markdown code — `AGENTS.md` and every doc quote `pnpm install`
 * constantly — and a guard that refuses to let a session WRITE the rule down teaches the wrong
 * lesson. `$( )` covers the substitution case without that collision.
 */
const PNPM_AT_COMMAND_POSITION = /(?:^|[\n|&;(])\s*pnpm(?:\.cmd|\.exe)?(?:\s|$)/i;

/**
 * Heredoc BODIES are data, not commands: `cat > doc.md <<'EOF' … EOF` writing a paragraph about
 * `pnpm install` executes nothing. Stripping them first is what lets the newline above count as a
 * command separator — without it, documenting this very rule would be denied by it.
 */
function withoutHeredocBodies(text) {
  return text.replace(/<<-?\s*(['"]?)([A-Za-z_][A-Za-z0-9_]*)\1[\s\S]*?^[ \t]*\2[ \t]*\r?$/gm, '');
}

/**
 * Is `dir` inside a LINKED worktree rather than the primary checkout?
 *
 * Two independent tests. The layout (read off disk by gitLayout, or by git when that cannot) answers
 * first because it also yields the primary's path for the message and it works from a SUBDIRECTORY
 * of the worktree: from anywhere inside one, `--git-dir`
 * (<primary>/.git/worktrees/<name>) differs from `--git-common-dir` (<primary>/.git), while in the
 * primary the two are the same folder. The `.git`-is-a-FILE shape is the fallback for when git
 * cannot be run at all. Only reached once the command already matched, so its cost is never paid
 * by an ordinary command.
 */
function linkedWorktree(dir) {
  try {
    // 2026-10-09 (hook speed fixes): the layout read off disk first — the same `.git` folder /
    // `gitdir:` file / `commondir` pointer git reads — and git only when that cannot be read.
    const layout = gitLayout(dir);
    const out = layout
      ? `${layout.gitDir}\n${layout.commonDir}\n${layout.toplevel}`
      : execFileSync(
        'git',
        ['rev-parse', '--path-format=absolute', '--git-dir', '--git-common-dir', '--show-toplevel'],
        { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 10000 },
      );
    const [gitDir, commonDir, toplevel] = out.trim().split(/\r?\n/);
    if (gitDir && commonDir && normPath(gitDir) !== normPath(commonDir)) {
      return {
        linked: true,
        primary: dirname(commonDir.replace(/\\/g, '/')),
        // The worktree ROOT, so package.json still resolves when the session sits in a subfolder.
        root: toplevel ? toplevel.replace(/\\/g, '/') : null,
      };
    }
    return { linked: false, primary: null, root: null };
  } catch {
    // git unavailable, or not a repository at all — fall back to the shape on disk.
  }
  try {
    if (statSync(join(dir, '.git')).isFile()) return { linked: true, primary: null, root: dir };
  } catch {
    // no .git here
  }
  return { linked: false, primary: null, root: null };
}

/**
 * AGENTS.md §5's dev-server line. The launcher picks --webpack on Windows (turbopack rejects the
 * worktree's node_modules junction), caps the heap and refuses a second server — C7 below.
 */
const DEV_SERVER = 'node scripts/dev-server.mjs --port 3000';

/**
 * The command split at its command positions — a newline, `|`, `;`, `&`, `(` — but never inside a
 * quoted string, so a commit message or an echo that MENTIONS a command is not read as running it.
 * An unbalanced quote swallows the rest of the command, which errs toward allowing: the cheap way to
 * be wrong for a guard whose worst miss is a dev server that uses too much memory.
 */
/** A backslash escapes in bash; in PowerShell it is a path separator (`C:\a\`), never an escape. */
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

/**
 * A PowerShell here-string's body is data, like a heredoc's — `@'`…`'@` is how a commit message
 * gets written from the PowerShell tool, and an apostrophe inside one would otherwise flip the
 * quote tracking above and turn the next line into a "command".
 */
function withoutHereStringBodies(text) {
  return text.replace(/@(["'])[ \t]*\r?\n[\s\S]*?\r?\n\1@/g, "''");
}

/**
 * C17's reading of a command: each segment, and whether a PIPE fed it. `commandSegments` above drops
 * the separator, but here a `|` is the difference between a `cat` with input and one without — while
 * `||` is not a pipe, and the `&` of a redirect (`2>&1`, `&>f`, `>&2`) is not a separator at all.
 */
function pipedSegments(text) {
  const segments = [];
  let current = '';
  let quote = null;
  let piped = false;
  const chars = [...text];
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    if (quote) {
      if (ch === '\\' && quote === '"') {
        current += ch + (chars[i + 1] ?? '');
        i++;
        continue;
      }
      if (ch === quote) quote = null;
      current += ch;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
    } else if (ch === '\\') {
      current += ch + (chars[i + 1] ?? '');
      i++;
    } else if (ch === '|') {
      segments.push({ text: current, piped });
      current = '';
      piped = chars[i + 1] !== '|';
      if (chars[i + 1] === '|' || chars[i + 1] === '&') i++;
    } else if (ch === '&' && (/[<>]/.test(chars[i - 1] ?? '') || chars[i + 1] === '>')) {
      current += ch;
    } else if ('\n;&()'.includes(ch)) {
      segments.push({ text: current, piped });
      current = '';
      piped = false;
      if (ch === '&' && chars[i + 1] === '&') i++;
    } else {
      current += ch;
    }
  }
  segments.push({ text: current, piped });
  return segments;
}

/** Words that can stand in front of a command in one segment without being the command. */
const SEGMENT_LEAD = /^(?:(?:then|do|else|elif|time|exec|command|nohup|!|\{)\s+|[A-Za-z_][A-Za-z0-9_]*=\S*\s+)/;

/**
 * The first `cat` in a command that has nothing to read, or null: no file operand, no `<`, `<<` or
 * `<<<`, and no pipe into it. Heredoc BODIES are swapped for a marker rather than stripped as
 * `withoutHeredocBodies` does, because here the `<<` itself is the evidence that the cat is fed.
 * `-` is stdin, so it is not a file; `--help` and `--version` read nothing and exit.
 */
function idleCat(command) {
  const text = command.replace(/<<-?\s*(['"]?)([A-Za-z_][A-Za-z0-9_]*)\1[\s\S]*?^[ \t]*\2[ \t]*\r?$/gm, ' <<HEREDOC ');
  for (const segment of pipedSegments(text)) {
    let body = segment.text.trim();
    for (let pass = 0; pass < 8 && SEGMENT_LEAD.test(body); pass++) body = body.replace(SEGMENT_LEAD, '');
    const tokens = argvTokens(body);
    if (!/^cat(?:\.exe)?$/i.test(binName(tokens[0]))) continue;
    let fed = segment.piped;
    for (let i = 1; i < tokens.length && !fed; i++) {
      const token = tokens[i];
      if (/^\d*</.test(token)) fed = true;
      else if (/^(?:\d*|&)>/.test(token)) {
        // `>` / `2>` / `&>>` alone take the NEXT token as their target; `>f`, `2>/dev/null` and
        // `2>&1` carry their own.
        if (/^(?:\d*|&)>>?$/.test(token)) i++;
      } else if (token === '--help' || token === '--version') fed = true;
      else if (token !== '-' && !/^-[A-Za-z]+$/.test(token)) fed = true;
    }
    if (!fed) return body;
  }
  return null;
}

/** Wrappers that still run what they carry: `cmd /c`, a shell's `-c`, `start`, `VAR=value`, a quote. */
const LAUNCH_WRAPPERS = [
  /^cmd(?:\.exe)?\s+\/[ck]\s+/i,
  /^(?:powershell|pwsh|bash|sh)(?:\.exe)?\s+(?:-{1,2}[\w-]+\s+)*/i,
  /^start\s+(?:"[^"]*"\s+)?(?:\/\w+\s+)*/i,
  /^(?:call|exec|nohup|env)\s+/i,
  /^[A-Za-z_][A-Za-z0-9_]*=\S*\s+/,
  /^["']/,
];

function unwrapped(segment) {
  let text = segment.trim();
  for (let pass = 0; pass < 8; pass++) {
    const before = text;
    for (const wrapper of LAUNCH_WRAPPERS) text = text.replace(wrapper, '').trim();
    if (text === before) break;
  }
  return text;
}

/** A Python interpreter, however the path to it was spelled: `python`, `python3`, `python3.13`, `py`. */
const PYTHON_BASENAME = /^(?:python(?:\d(?:\.\d+)?)?|py)(?:\.exe)?$/i;

/** Python flags that print and exit, reading nothing at all — there is no REPL to fall into. */
const PYTHON_EXITS = /^(?:-V|-VV|--version|-h|-\?|--help|--help-env|--help-xoptions|--help-all)$/;

/** Python flags that take the NEXT token as their value, so that token is not a script path. */
const PYTHON_FLAG_TAKES_VALUE = /^(?:-X|-W|--check-hash-based-pycs)$/;

/**
 * Every WELL-FORMED heredoc body swapped for a single ` <<HEREDOC ` token, with the `<<DELIM` of one
 * that never closes left standing — which is what C19 reads as the mangled-delimiter shape.
 *
 * Line-based rather than the one regex `withoutHeredocBodies` uses, because bash's rule is about the
 * LINE: `<<DELIM` needs the delimiter alone at column 0, and only `<<-DELIM` allows leading TABS (not
 * spaces). That older regex accepts any indentation, so it reads an indented `  PY` as closing a
 * heredoc bash would have left open — exactly the shape that put a session at the REPL.
 */
function markHeredocs(text) {
  const lines = text.split(/\r?\n/);
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const open = /<<(-?)\s*(['"]?)([A-Za-z_][A-Za-z0-9_]*)\2/.exec(line);
    if (!open) {
      out.push(line);
      continue;
    }
    const dash = open[1];
    const delim = open[3];
    let close = -1;
    for (let j = i + 1; j < lines.length; j++) {
      const candidate = dash ? lines[j].replace(/^\t+/, '') : lines[j];
      if (candidate.replace(/[ \t]+$/, '') === delim) {
        close = j;
        break;
      }
    }
    if (close < 0) {
      out.push(line); // never closed — the `<<DELIM` stays, and it is the evidence
      continue;
    }
    out.push(line.replace(open[0], ' <<HEREDOC '));
    i = close; // skip the body AND the delimiter line
  }
  return out.join('\n');
}

/**
 * The first python in a command that would land in the INTERACTIVE REPL, or null. Two shapes, both
 * measured on 2026-10-15 (`docs/agents-session-traps.md`): `bare` — nothing to run and nothing to
 * read, so python starts its REPL; and `heredoc` — a `<<DELIM` on the python segment whose closing
 * delimiter never appears, which is how one of the three started (bash passes an unterminated body,
 * or nothing at all, and python falls into the REPL anyway).
 *
 * A well-formed heredoc is replaced by a single `<<HEREDOC` token rather than stripped, exactly as
 * `idleCat` does it: here the `<<` is the evidence that python IS fed, and what survives the
 * substitution as `<<WORD` is by definition a heredoc with no closing delimiter.
 *
 * NOT matched, deliberately: a `timeout N python …`, because that bounds the flood to N seconds and
 * is how the 640 KB/s rate was measured in the first place.
 */
function interactivePython(command) {
  const text = markHeredocs(withoutHereStringBodies(command));
  for (const segment of pipedSegments(text)) {
    let body = segment.text.trim();
    for (let pass = 0; pass < 8 && SEGMENT_LEAD.test(body); pass++) body = body.replace(SEGMENT_LEAD, '');
    // The quoted path FIRST: every python on this machine lives under a folder with a space in its
    // name, and `unwrapped` strips the opening quote, after which `"C:\Program Files\…\python.exe"`
    // tokenizes as `C:\Program` and the interpreter is invisible. Unwrapping is the second attempt,
    // for the `bash -c "python"` and `VAR=x python` shapes where the quote is the wrapper's own.
    let tokens = null;
    for (const candidate of [body, unwrapped(body)]) {
      const argv = argvTokens(candidate);
      if (PYTHON_BASENAME.test(binName(argv[0]))) {
        tokens = argv;
        body = candidate;
        break;
      }
    }
    if (!tokens) continue;
    let fed = segment.piped;
    let runs = false;
    let exits = false;
    let unterminated = null;
    for (let i = 1; i < tokens.length; i++) {
      const token = tokens[i];
      if (token === '<<HEREDOC' || /^<<</.test(token)) fed = true;
      else if (/^<</.test(token)) unterminated = token.replace(/^<<-?/, '') || '(unnamed)';
      else if (/^\d*</.test(token)) fed = true;
      // `>` / `2>` / `&>>` alone take the NEXT token as their target; `>f` and `2>&1` carry their own.
      else if (/^(?:\d*|&)>>?$/.test(token)) i++;
      else if (/^(?:\d*|&)>/.test(token)) continue;
      // `-c`, `-m` and a positional script all mean python RUNS something — but the scan carries on
      // rather than breaking, because an unterminated heredoc later in the same segment lands at the
      // REPL anyway: bash takes the `<<` for itself and python is handed nothing.
      else if (token === '-c' || token === '-m') runs = true;
      else if (PYTHON_EXITS.test(token)) exits = true;
      else if (PYTHON_FLAG_TAKES_VALUE.test(token)) i++;
      else if (token === '-') continue; // standard input, not a script
      else if (/^-/.test(token)) continue; // -u, -I, -E, -B, -q, py's -3 …
      else runs = true; // a positional: the script path
    }
    if (unterminated) return { kind: 'heredoc', segment: body, delimiter: unterminated };
    if (!runs && !exits && !fed) return { kind: 'bare', segment: body, delimiter: null };
  }
  return null;
}

/**
 * Next's binary told to run `dev`: through node (bare, or by a full path that may hold spaces),
 * npx, `pnpm [exec|dlx]`, or `next` itself by any path — a quoted one may hold spaces too, as every
 * path under `F:\Phoenix Workforce` does. Only flags may sit between the program and Next, so
 * `node -e "…'next dev'…"` is not read as a launch. `next build`, `next start` and
 * `node scripts/dev-server.mjs` never match.
 */
const RAW_NEXT_DEV =
  /^(?:(?:[^"'\n]*[\\/])?(?:node|npx|pnpm)(?:\.exe|\.cmd)?["']?(?:\s+-{1,2}[\w-]+(?:=\S+|\s+(?![-"'])[^\s"']+)?)*(?:\s+(?:exec|dlx))?\s+)?(?:["'][^"'\n]*[\\/]|["']?(?:[^\s"']*[\\/])?)next(?:\.cmd)?["']?[\s,'"]+dev(?:[\s,'"]|$)/i;

/**
 * Start-Process and WMI's process-create take the program and its arguments in any order, often as
 * a quoted list — so for those, a `next` followed by `dev` anywhere in the segment is the launch.
 */
const DETACHED_LAUNCHER = /(?:^|=\s*)(?:start-process|saps|invoke-cimmethod|invoke-wmimethod|wmic)\b/i;
const NEXT_THEN_DEV = /(?:^|[\s"'\\/,])next(?:\.cmd)?["']?[\s,'"]+dev(?:[\s,'"]|$)/i;

function launchesRawNextDev(segment) {
  const text = unwrapped(segment);
  return RAW_NEXT_DEV.test(text) || (DETACHED_LAUNCHER.test(text) && NEXT_THEN_DEV.test(text));
}

/**
 * The segment that starts a raw `next dev`, or null. A nudge toward the launcher, not a wall: a
 * command line assembled in a variable on one line and launched on the next is not chased, and the
 * memory watchdog stays the backstop for anything that gets past this.
 */
function rawNextDevLaunch(command) {
  return commandSegments(withoutHereStringBodies(withoutHeredocBodies(command))).find(launchesRawNextDev) ?? null;
}

/** `tsc`, however the path to it was spelled, including the `lib/tsc.js` entry node runs directly. */
const TSC_BASENAME = /^tsc(?:\.(?:js|cmd|exe|bat))?$/i;

/** The basename of a token, with either slash flavour stripped. */
const binName = (token) =>
  String(token ?? '')
    .replace(/^.*[\\/]/, '')
    .toLowerCase();

/**
 * argv for one segment, QUOTE-AWARE. A plain `split(/\s+/)` breaks
 * `"C:\Program Files\nodejs\node.exe"` into two tokens and the guard then reads `"C:\Program` as the
 * binary — and every path on this machine has a space in it, so that is the common case, not the
 * exotic one. Quote-awareness is also what keeps `echo "tsc --noEmit"` safe: there the tsc text is a
 * single ARGUMENT token, never the binary.
 */
function argvTokens(text) {
  const tokens = [];
  let current = '';
  let quote = null;
  let started = false;
  for (const ch of String(text)) {
    if (quote) {
      if (ch === quote) quote = null;
      else current += ch;
      started = true;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      started = true;
    } else if (/\s/.test(ch)) {
      if (started) tokens.push(current);
      current = '';
      started = false;
    } else {
      current += ch;
      started = true;
    }
  }
  if (started) tokens.push(current);
  return tokens;
}

/**
 * Does this segment start a local typecheck? Every form below was taken from a real kill in
 * ~/.claude/scripts/mem-watchdog.log, not imagined: sessions reach for `.bin/tsc`, `typescript/bin/tsc`,
 * `typescript/lib/tsc.js`, a backslash spelling of the same, `-p tsconfig.json`, and a hand-raised
 * `--max-old-space-size`, because each silent death reads like a broken command rather than a kill.
 *
 * `--noEmit` is REQUIRED for a direct tsc so that a real build (`tsc -b`, an emit into dist) is not
 * caught by a rule about the checking loop. `pnpm run typecheck` needs no such test — that script IS
 * `tsc --noEmit --pretty false`. `pnpm run ci` is deliberately NOT matched: AGENTS.md §7 keeps it as
 * the owner's own opt-in for the one case CI cannot answer, a migration or a production deploy.
 */
function launchesLocalTypecheck(segment, root) {
  // TWO readings of the same segment, because `unwrapped()` strips a LEADING quote and so
  // unbalances every line whose first token is a quoted path — and on this machine it usually is:
  // `"C:\Program Files\nodejs\node.exe"`. The raw reading catches that one; the unwrapped reading
  // catches `cmd /c`, `bash -lc` and a leading `VAR=value`. A match in either is a launch.
  return [segment.trim(), unwrapped(segment)].some((text) => readsAsLocalTypecheck(text, root));
}

/**
 * Is `<manager> run <script>` a typecheck?
 *
 * By NAME first, and only the exact `typecheck`, because that is what package.json holds and the
 * name has to answer from a folder where package.json is not readable at all — which is most of
 * them, since sessions run `pnpm run typecheck` from wherever they happen to be.
 *
 * Then by BODY, resolved through one `<manager> run <other>` hop. `check:edit` was exactly that
 * hop, a bare alias for `pnpm run typecheck`, and it was deleted on 2026-09-25 for costing minutes
 * and usually returning nothing; a differently-named alias is the obvious way for this guard to be
 * walked around, by a session or by a future script. A body holding a SEPARATOR is not resolved:
 * `ci` chains eleven commands and stays the owner's own opt-in (AGENTS.md §7).
 */
function scriptIsTypecheck(script, root, seen = new Set()) {
  if (!script || seen.has(script)) return false;
  seen.add(script);
  if (script.toLowerCase() === 'typecheck') return true;

  const body = String(packageScripts(root)[script] ?? '').trim();
  if (!body) return false;
  const passthrough = /^(?:pnpm|npm|yarn)(?:\s+run)?\s+([\w:.-]+)\s*$/.exec(body);
  if (passthrough) return scriptIsTypecheck(passthrough[1], root, seen);
  if (/[|&;\n]/.test(body)) return false;
  return readsAsLocalTypecheck(body, root);
}

/** One reading of a segment: is the thing being LAUNCHED here tsc, and is it checking rather than emitting? */
function readsAsLocalTypecheck(text, root) {
  const tokens = argvTokens(text);
  let i = 0;
  // Leading `VAR=value` belongs to the environment, not the command.
  while (i < tokens.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(tokens[i])) i += 1;
  if (i >= tokens.length) return false;

  let bin = binName(tokens[i]);
  let rest = tokens.slice(i + 1);
  const words = () => rest.filter((token) => !token.startsWith('-'));

  if (/^(?:pnpm|npm|yarn)(?:\.(?:cmd|exe))?$/.test(bin)) {
    const [first, second] = words();
    if (first === 'run') return scriptIsTypecheck(second, root);
    // `yarn <script>` needs no `run`.
    if (bin.startsWith('yarn') && first && first !== 'exec' && first !== 'dlx') {
      return scriptIsTypecheck(first, root);
    }
    if (first !== 'exec' && first !== 'dlx') return false;
    bin = binName(second);
  } else if (/^npx(?:\.(?:cmd|exe))?$/.test(bin)) {
    bin = binName(words()[0]);
  } else if (/^node(?:\.exe)?$/.test(bin)) {
    // node's own flags (`--max-old-space-size=…`) come first; the script is the first non-flag token.
    bin = binName(words()[0]);
  }

  if (!TSC_BASENAME.test(bin)) return false;
  return /--noemit\b/i.test(text);
}

/** The segment that starts a local typecheck, or null. */
function localTypecheckLaunch(command, root) {
  return (
    commandSegments(withoutHereStringBodies(withoutHeredocBodies(command))).find((segment) =>
      launchesLocalTypecheck(segment, root),
    ) ?? null
  );
}

/**
 * A binary whose package is not named after it.
 *
 * `tsc` has TWO packages here since 2026-10-06: `typescript` (5.x, which the editor, Next and
 * typescript-eslint still load) and `typescript-native` (the `npm:typescript@7` alias that IS the
 * type gate). pnpm links `node_modules/.bin/tsc` to the higher version, so `pnpm run typecheck`
 * already runs 7 — and advice that spelled out `node node_modules/typescript/bin/tsc` would quietly
 * hand a worktree session the OLD compiler and a result CI does not share. Resolved in order, by
 * what is on disk, so this keeps working in a checkout from before the alias landed.
 */
const BIN_PACKAGE = { tsc: ['typescript-native', 'typescript'], tsserver: ['typescript'] };

/**
 * `node node_modules/<pkg>/<entry>` for an installed binary — read out of that package's own
 * manifest and checked on disk, never guessed. A suggestion that does not run is worse than none.
 */
function nodeEntryFor(bin, root) {
  for (const pkg of BIN_PACKAGE[bin] ?? [bin]) {
    try {
      const manifest = JSON.parse(readFileSync(join(root, 'node_modules', pkg, 'package.json'), 'utf8'));
      const entry = typeof manifest.bin === 'string' ? manifest.bin : manifest.bin?.[bin];
      if (!entry) continue;
      const relative = `node_modules/${pkg}/${String(entry).replace(/^\.\//, '')}`;
      if (existsSync(join(root, relative))) return `node ${relative}`;
    } catch {
      // Try the next candidate: a missing or unreadable package is not an answer.
    }
  }
  return null;
}

function packageScripts(root) {
  try {
    return JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).scripts ?? {};
  } catch {
    return {};
  }
}

/** The node-direct form of `pnpm run <script>`, or null when there is no honest answer. */
function scriptAdvice(script, root, seen = new Set()) {
  if (!script || seen.has(script)) return null;
  seen.add(script);
  // The dev server is pinned by AGENTS.md §5 rather than taken from package.json: turbopack
  // rejects the node_modules junction, so the flag is not optional here.
  if (/^dev(:|$)/.test(script)) return DEV_SERVER;

  const body = String(packageScripts(root)[script] ?? '').trim();
  if (!body) return null;

  const first = body.split(/\s+/)[0];
  if (first === 'node') return body;

  // A script that is itself ONE `pnpm run <other>` (master-map:sync, the :preview pairs)
  // resolves through to the real command. The tail must hold no separator: `ci` is
  // `pnpm run check:routes && pnpm run check:migrations && …`, and a greedy tail turned that into
  // a "run instead" line that still had nine pnpm calls in it.
  const passthrough = /^pnpm\s+run\s+([\w:.-]+)\s*([^\n|&;]*)$/.exec(body);
  if (passthrough) {
    const inner = scriptAdvice(passthrough[1], root, seen);
    return inner ? `${inner} ${passthrough[2]}`.trim() : null;
  }
  // A pnpm CHAIN (`ci`) has no single equivalent — say nothing rather than something wrong.
  if (PNPM_AT_COMMAND_POSITION.test(body)) return null;

  const entry = nodeEntryFor(first, root);
  return entry ? entry + body.slice(first.length) : null;
}

/** What to run instead, for the pnpm invocation actually typed. */
function pnpmAdvice(command, root) {
  const match = /(?:^|[\n|&;(])\s*pnpm(?:\.cmd|\.exe)?\s+([^\n|&;]*)/i.exec(command);
  const argv = (match?.[1] ?? '')
    .trim()
    .split(/\s+/)
    .filter((token) => token && !token.startsWith('-'));
  const [first, second] = argv;

  // A library IS added from a worktree (owner, 14 Nov 2026: "install the qr library and allow in
  // worktrees") — through the manifest and the lockfile, never through this folder's node_modules.
  // Until then this note said "install in the PRIMARY folder only", which a worktree session cannot
  // do (primary-write-guard denies it), so a session that needed a package hand-wrote one instead.
  // `remote-check.mjs lockfile` resolves on GitHub with --lockfile-only and writes the files back.
  if (/^(i|install|add|update|up|remove|rm|prune|dedupe|import|link|rebuild)$/i.test(first ?? '')) {
    return {
      note:
        'To add, change or remove a library FROM A WORKTREE: write the exact version into ' +
        'package.json (dependencies, or devDependencies for a tool), commit and push, then run in ' +
        'the background:\n  node scripts/remote-check.mjs lockfile\n' +
        'It regenerates pnpm-lock.yaml on GitHub with --lockfile-only, touching no node_modules ' +
        'anywhere, and writes the files back here: commit them. CI installs from that lockfile; ' +
        'this machine can import the library once the primary checkout installs after the merge.\n' +
        'Nothing else is installed in a worktree — node_modules here is a junction to the primary ' +
        "checkout's. If the junction itself is broken:\n  node scripts/new-session.mjs --repair",
    };
  }
  if ((first === 'exec' || first === 'dlx') && second) {
    const entry = first === 'exec' ? nodeEntryFor(second, root) : null;
    const rest = argv.slice(2).join(' ');
    if (entry) return { run: `${entry} ${rest}`.trim() };
    return { run: `npx ${[second, ...argv.slice(2)].join(' ')}`.trim() };
  }
  // `pnpm run test` and the bare shorthand `pnpm test` are the same invocation to pnpm.
  const run = scriptAdvice(first === 'run' ? second : first, root);
  // Last line of defence: a replacement that is itself pnpm would send the session straight back
  // into this deny. Silence beats an instruction that cannot be followed.
  return run && !PNPM_AT_COMMAND_POSITION.test(run) ? { run } : null;
}

/**
 * C1 — which recursive greps hang. What hangs is a walk of a BIG TREE: the repo root or a worktree
 * root (~346k path entries — the worktree payload and node_modules), `node_modules` itself, the
 * workspace folder above the repos, a drive or home root, Temp, `~/.claude` or its transcript store.
 *
 * 15–17 Oct 2026 the blanket refusal stopped 124 commands, ~70 of them over one small tracked folder,
 * so it was narrowed to an ALLOW-list of seven folders. That list was itself the next false positive
 * (owner, 2026-10-22: "fix"): 20–21 Oct it refused ~60 greps that could not hang — `.claude/rules`,
 * `.github/workflows/*.yml`, `docs/*.md`, `scripts/*.ts`, `package.json`, `AGENTS.md`, the memory
 * folder, a scratchpad. So it is now a DENY-list of the big trees, and every path is RESOLVED first:
 * against the cwd (the hook's own, moved by any `cd` earlier in the command), with `~`, `$HOME` and
 * any `NAME=value` set earlier in the command expanded. A path it cannot place — an unknown variable,
 * a command substitution, `..`, `.` or no path under an unknown cwd — is still refused.
 */
const GREP_BIG_LAST_SEGMENT = new Set([
  'node_modules', '.pnpm', '.next', '.git', 'worktrees', '.codex-worktrees', '.claude',
  'phoenix-workforce', 'phoenix workforce', 'users', 'appdata', 'local', 'locallow', 'roaming',
  'temp', 'tmp', 'windows', 'program files', 'program files (x86)', 'programdata',
]);
const GREP_GLOB = /[*?[\]{}]/;
/** A glob segment that names a FILE — `*.md`, `instrumentation*.ts`, `eslint.config.*`, `*.{ts,tsx}`. */
const GREP_FILE_GLOB = /\.[\w*?[\]{},-]+$/;
/** A glob segment that is nothing BUT globs and dots — `*`, `**`, `.*`, `?`: it matches any folder. */
const GREP_BARE_GLOB = /^[.*?]+$/;

/** `F:\a`, `f:/a`, `/f/a` → { drive: 'f', parts: ['a'] }; relative → { drive: null, abs: false }. */
function grepPathParts(path) {
  const p = path.replace(/\\/g, '/');
  let m = /^([A-Za-z]):(?:\/|$)(.*)$/.exec(p) ?? /^\/([A-Za-z])(?:\/|$)(.*)$/.exec(p);
  if (m) return { abs: true, drive: m[1].toLowerCase(), parts: m[2].split('/').filter(Boolean) };
  if (p.startsWith('/')) return { abs: true, drive: null, parts: p.split('/').filter(Boolean) };
  return { abs: false, drive: null, parts: p.split('/').filter(Boolean) };
}

/** Lexical join of a relative path onto an absolute one; `..` pops. */
function grepResolve(base, rel) {
  const parts = [...base.parts];
  for (const part of rel.parts) {
    if (part === '.') continue;
    if (part === '..') parts.pop();
    else parts.push(part);
  }
  return { abs: true, drive: base.drive, parts };
}

/** True when an ABSOLUTE path is a tree a recursive grep must not walk. */
function grepTreeIsBig(resolved) {
  const { parts } = resolved;
  if (parts.length <= 2) return true; // a drive, `/tmp`, `C:/Users/<me>`, `F:/Phoenix Workforce`
  const last = parts[parts.length - 1].toLowerCase();
  if (GREP_BIG_LAST_SEGMENT.has(last) || last.startsWith('_wt-')) return true;
  if (last === 'projects' && parts[parts.length - 2].toLowerCase() === '.claude') return true;
  return false;
}

/** `$NAME`, `${NAME}`, a leading `~` → their values; null when one cannot be resolved. */
function grepExpand(word, vars) {
  let out = word.replace(/^~(?=\/|\\|$)/, () => vars.HOME);
  out = out.replace(/\$\{([A-Za-z_]\w*)\}|\$([A-Za-z_]\w*)/g, (_, a, b) => vars[a ?? b] ?? '\u0000');
  return out.includes('\u0000') || /[$`]/.test(out) ? null : out;
}

/**
 * The folders a grep must skip to walk a repo root or its `.claude` in seconds: 3.5 s warm (11 s
 * cold) over the primary on 2026-10-22, against 10-40 s+ without them. `_wt-*` is deliberately NOT
 * here: GNU grep applies --exclude-dir to a folder NAMED on the command line too, so it would turn a
 * grep of `F:/…/_wt-x` into a search of nothing (measured: 0 hits against 1).
 */
const GREP_ROOT_EXCLUDES = ['node_modules', '.git', '.next', 'worktrees', '.codex-worktrees'];

/**
 * `~/.claude`'s three STORES, which hold no rule, hook, script or memory note a session searches —
 * and which are the whole reason a grep of it was refused. Measured 2026-10-23 over the live tree:
 * 66,401 path entries and 13.9 GB in all, of which `backups` is 36,845 entries / 1.4 GB,
 * `projects` (the transcripts) 9,276 / 12.0 GB and `file-history` 6,196 / 278 MB — so skipping the
 * three leaves 14,051 entries and 147 MB, about 1% of the bytes. Excluding only `projects`, as the
 * first cut of this did, removes 14% of the entries and leaves the walk slow: grep's cost is the
 * BYTES it reads, and by that measure the one child is 86% of the problem on its own.
 */
const GREP_CLAUDE_HOME_STORES = ['projects', 'backups', 'file-history'];

/**
 * The excludes each FIXABLE family needs. A segment naming several families takes the UNION, and a
 * repo-root grep never gets the `~/.claude` ones: `--exclude-dir` applies to a folder NAMED on the
 * command line too, so an exclude that is not needed can silently search nothing. Naming a store
 * directly (`grep -rn x ~/.claude/backups`) is placed by its own last segment and passes untouched.
 */
const GREP_FIX_EXCLUDES = {
  fix: GREP_ROOT_EXCLUDES,
  'fix-claude-home': GREP_CLAUDE_HOME_STORES,
};

/** `<home>/.claude` itself — not a folder inside it, and not another user's. */
function grepIsClaudeHome(resolved) {
  const home = grepPathParts(homedir().replace(/\\/g, '/'));
  if (!home.abs || home.drive !== resolved.drive) return false;
  if (resolved.parts.length !== home.parts.length + 1) return false;
  if (resolved.parts[resolved.parts.length - 1].toLowerCase() !== '.claude') return false;
  return home.parts.every((part, i) => part.toLowerCase() === resolved.parts[i].toLowerCase());
}

const grepOsPath = ({ drive, parts }) => (drive ? `${drive}:/` : '/') + parts.join('/');

/** A repo or worktree root, or the `.claude` inside one — big, but fast once the excludes are added. */
function grepRootIsFixable(resolved) {
  const { parts } = resolved;
  // The primary and every `_wt-*` sit two folders deep (`F:/Phoenix Workforce/phoenix-workforce`).
  if (parts.length < 2) return false;
  const isRepoRoot = (p) => {
    const last = p.parts[p.parts.length - 1]?.toLowerCase() ?? '';
    if (last === 'phoenix-workforce' || last.startsWith('_wt-')) return true;
    try { return existsSync(grepOsPath(p) + '/.git'); } catch { return false; }
  };
  if (parts[parts.length - 1].toLowerCase() === '.claude') return isRepoRoot({ ...resolved, parts: parts.slice(0, -1) });
  return isRepoRoot(resolved);
}

/** 'ok' — walk it; a `fix*` — a root that is fine with that family's excludes; 'big' — refuse. */
function grepVerdictForResolved(resolved) {
  // Any repo root — this one by name, another by its `.git` — gets the excludes, big list or not.
  if (grepRootIsFixable(resolved)) return 'fix';
  if (grepIsClaudeHome(resolved)) return 'fix-claude-home';
  return grepTreeIsBig(resolved) ? 'big' : 'ok';
}

/** Judge one grep operand. cwd is an absolute parts object, or null when unknown. */
function grepPathVerdict(word, cwd, vars) {
  const expanded = grepExpand(word, vars);
  if (expanded === null) return 'big';
  const path = grepPathParts(expanded);
  if (path.parts.includes('..') && !cwd && !path.abs) return 'big';
  const globAt = path.parts.findIndex((part) => GREP_GLOB.test(part));
  if (globAt >= 0) {
    const last = path.parts[path.parts.length - 1];
    // A glob naming a FILE matches files, and grep never recurses into a file — so where it sits
    // says nothing about the walk, and the folder holding it is irrelevant. This is why
    // `instrumentation*.ts`, `eslint.config.*` and `docker-compose*.yml` at a repo root are fine
    // (measured: 9 of the 21 refusals of 22-23 Oct 2026 were exactly this shape).
    if (globAt === path.parts.length - 1 && GREP_FILE_GLOB.test(last) && !GREP_BARE_GLOB.test(last)) return 'ok';
    // A BARE glob as the FIRST segment stands for every sibling of the folder the grep runs in — at
    // a drive, home or workspace root that is the whole tree. `*`, `.*` and `*/src` stay refused.
    if (globAt === 0 && GREP_BARE_GLOB.test(path.parts[0])) return 'big';
    // Otherwise judge the path with each glob replaced by a placeholder: the depth and every
    // literal segment still count, and a glob can only ever NARROW what is walked. So
    // `src/lib/expense*/*.ts` and `_wt-*/supabase/migrations` are placed by their literal parts.
    // Trailing placeholders are dropped first, or `node_modules/*` would be judged by the `*` and
    // read as a small folder while it walks the whole of node_modules.
    const probeParts = path.parts.map((part) => (GREP_GLOB.test(part) ? '?' : part));
    while (probeParts.length > 1 && probeParts[probeParts.length - 1] === '?') probeParts.pop();
    const probe = { ...path, parts: probeParts };
    if (probe.abs) return grepVerdictForResolved(grepResolve({ ...probe, parts: [] }, probe));
    if (cwd) return grepVerdictForResolved(grepResolve(cwd, probe));
    if (probe.parts.includes('..')) return 'big';
    const named = probe.parts.filter((part) => part !== '.');
    return named.length && !grepTreeIsBig({ parts: ['?', '?', ...named] }) ? 'ok' : 'big';
  }
  if (path.abs) return grepVerdictForResolved(grepResolve({ ...path, parts: [] }, path));
  if (cwd) return grepVerdictForResolved(grepResolve(cwd, path));
  // Unknown cwd: only a named, forward-only path can be judged — by its own last segment.
  if (!path.parts.length || path.parts.includes('..') || path.parts.every((part) => part === '.')) return 'big';
  const named = path.parts.filter((part) => part !== '.');
  if (named.length === 1 && named[0].toLowerCase() === '.claude') return 'fix';
  return grepTreeIsBig({ parts: ['?', '?', ...named] }) ? 'big' : 'ok';
}

/** Short flags whose value follows them (`-e PATTERN`, `-m 5`, `-A 3`); the rest of a cluster is that value. */
const GREP_VALUE_SHORT = new Set(['e', 'f', 'm', 'A', 'B', 'C', 'd', 'D']);
const GREP_VALUE_LONG = new Set([
  '--regexp', '--file', '--max-count', '--include', '--exclude', '--exclude-dir', '--include-dir',
  '--after-context', '--before-context', '--context', '--label', '--binary-files', '--directories', '--devices',
]);

/** The words of one command segment, quotes removed — `grep -rn "a b" src` is four words. */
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

/**
 * Judge one command segment. null = not a recursive grep (not this clause's business); 'ok' = safe;
 * 'fix' = a repo root or its `.claude`, safe once the excludes it still lacks (`missing`) are added;
 * 'big' = it walks somewhere it must not.
 */
function recursiveGrepVerdict(segment, cwd, vars) {
  // `$(grep -r x .)` splits at the `(`, leaving the `)` glued to the last operand.
  const words = shellWords(segment.replace(/\)+\s*$/, ''));
  if (!words.length || !/^(?:e|f)?grep$/.test(words[0])) return null;
  let recursive = false;
  let patternGiven = false;
  const operands = [];
  const excluded = new Set();
  const noteExclude = (value) => {
    const list = /^\{(.*)\}$/.exec(value);
    for (const name of list ? list[1].split(',') : [value]) excluded.add(name.replace(/\/+$/, ''));
  };
  for (let i = 1; i < words.length; i++) {
    const word = words[i];
    // A redirection is not an operand: `2>`, `>out.txt`, `< in`. The `&` of `2>&1` already split the segment.
    if (/^(?:\d*|&)?(?:>>?|<)/.test(word)) {
      if (/^(?:\d*|&)?(?:>>?|<)$/.test(word)) i++;
      continue;
    }
    if (word === '--') {
      operands.push(...words.slice(i + 1));
      break;
    }
    if (word.startsWith('--')) {
      const name = word.split('=')[0];
      if (name === '--recursive' || name === '--dereference-recursive') recursive = true;
      if (name === '--regexp' || name === '--file') patternGiven = true;
      if (name === '--exclude-dir') noteExclude(word.includes('=') ? word.slice(word.indexOf('=') + 1) : words[i + 1] ?? '');
      if (GREP_VALUE_LONG.has(name) && !word.includes('=')) i++;
      continue;
    }
    if (word.length > 1 && word.startsWith('-')) {
      for (let c = 1; c < word.length; c++) {
        const letter = word[c];
        if (letter === 'r' || letter === 'R') recursive = true;
        if (GREP_VALUE_SHORT.has(letter)) {
          if (letter === 'e' || letter === 'f') patternGiven = true;
          if (c === word.length - 1) i++; // the value is the next word; otherwise the rest of this one
          break;
        }
      }
      continue;
    }
    operands.push(word);
  }
  if (!recursive) return null;
  const paths = patternGiven ? operands : operands.slice(1);
  // No path walks the cwd — the same as `.`.
  const named = paths.length ? paths : ['.'];
  const verdicts = named.map((path) => grepPathVerdict(path, cwd, vars));
  if (verdicts.includes('big')) return { verdict: 'big' };
  // A segment naming two fixable families needs both families' excludes, in family order.
  const required = [...new Set(verdicts.flatMap((verdict) => GREP_FIX_EXCLUDES[verdict] ?? []))];
  const missing = required.filter((name) => !excluded.has(name));
  if (!missing.length) return { verdict: 'ok' };
  // The operands that made it a root grep, as typed. The refusal names them: told only "a grep of
  // NAMED folders needs none of this", a session dropped `.` for `src … .claude` and was refused
  // again for the `.claude` (2026-11-17, the owner pasted both refusals).
  const roots = named
    .filter((_, i) => verdicts[i].startsWith('fix'))
    .map((path) => (paths.length ? path : '. (no path given)'));
  return { verdict: 'fix', missing, roots };
}

/**
 * Walk the segments in order, as the shell would: a `cd` moves the cwd (to unknown when its target
 * cannot be resolved), a `NAME=value` / `export NAME=value` defines a variable, and every recursive
 * grep is judged where it actually runs. `big` when one walks a big tree; `fixes` lists, by segment
 * index, the root greps that only lack excludes.
 */
function recursiveGrepVerdicts(segments, startCwd) {
  // `$TEMP`, `$TMP` and `$TMPDIR` are set for every shell here and name the scratchpad root, where a
  // session unpacks a downloaded source tree and works in it. Unseeded they could not be placed, so
  // the grep was refused — 6 of the 21 refusals of 22-23 Oct 2026, one of them retried four times.
  // The Temp ROOT itself stays refused: its last segment is in GREP_BIG_LAST_SEGMENT. `$PWD` is
  // deliberately NOT seeded — a grep of it is a grep of `.`, which the root rewrite already answers.
  const vars = { HOME: homedir().replace(/\\/g, '/') };
  for (const name of ['TEMP', 'TMP', 'TMPDIR']) {
    if (process.env[name]) vars[name] = process.env[name].replace(/\\/g, '/');
  }
  let cwd = startCwd ? grepPathParts(String(startCwd)) : null;
  if (cwd && !cwd.abs) cwd = null;
  const fixes = [];
  for (const [index, segment] of segments.entries()) {
    const words = shellWords(segment.replace(/\)+\s*$/, ''));
    const head = words[0] === 'export' ? words.slice(1) : words;
    for (const word of head) {
      const m = /^([A-Za-z_]\w*)=(.*)$/s.exec(word);
      if (!m) break;
      const value = grepExpand(m[2], vars);
      if (value === null) delete vars[m[1]];
      else vars[m[1]] = value;
    }
    if (words[0] === 'cd') {
      const target = words[1] === undefined ? vars.HOME : grepExpand(words[1], vars);
      const parts = target === null || target === '-' ? null : grepPathParts(target);
      cwd = !parts ? null : parts.abs ? grepResolve({ ...parts, parts: [] }, parts) : cwd ? grepResolve(cwd, parts) : null;
      continue;
    }
    const result = recursiveGrepVerdict(segment, cwd, vars);
    if (result?.verdict === 'big') return { big: true, fixes };
    if (result?.verdict === 'fix') fixes.push({ index, missing: result.missing, roots: result.roots });
  }
  return { big: false, fixes };
}

/** The commands a rewritten grep may run beside — none of them writes, deletes or sends anything. */
const GREP_READ_ONLY_COMMANDS = new Set([
  'grep', 'egrep', 'fgrep', 'head', 'tail', 'sort', 'uniq', 'wc', 'cut', 'tr', 'cd', 'echo', 'ls', 'cat',
  'printf', 'pwd', 'basename', 'dirname', 'true', 'date', 'stat', 'du', 'diff', 'cmp', 'realpath', 'nl', 'jq',
]);
/** git subcommands that only read — and even these lose the pass with an `--output` file. */
const GREP_READ_ONLY_GIT = new Set([
  'log', 'show', 'status', 'diff', 'grep', 'ls-files', 'ls-tree', 'rev-parse', 'blame', 'merge-base',
  'cat-file', 'describe', 'shortlog', 'rev-list',
]);

/** One segment's words run a command that cannot write, delete or send anything. */
function wordsAreReadOnly(words) {
  if (GREP_READ_ONLY_COMMANDS.has(words[0])) return true;
  // `sed -n '296,312p' f` reads; `-i`, or a `w`/`W`/`e` command in the script, writes or runs.
  if (words[0] === 'sed') {
    return words.slice(1).every((word) =>
      word.startsWith('-') ? !/^-[a-zA-Z]*i|^--in-place/.test(word) : !/(?:^|[\s;{}\d,$/])[wWe](?:\s|$)/.test(word));
  }
  if (words[0] === 'git') return GREP_READ_ONLY_GIT.has(words[1]) && !words.some((word) => word.startsWith('--output'));
  return false;
}

/**
 * True when EVERY segment runs a read-only command and nothing redirects into a file — so allowing
 * the rewritten command outright approves nothing the auto-mode classifier would have weighed.
 */
function commandIsReadOnly(cmd) {
  if (/[`]|<<|<\(|>\(/.test(cmd)) return false;
  const segments = commandSegments(cmd.replace(/(\d*)>&\d/g, '$1>/dev/null'));
  return segments.every((segment) => {
    const words = shellWords(segment.replace(/\)+\s*$/, ''));
    if (!words.length) return true;
    if (!wordsAreReadOnly(words)) return false;
    return words.every((word, i) => {
      if (!/^\d*>>?/.test(word)) return true;
      const target = word.replace(/^\d*>>?/, '') || words[i + 1];
      return target === '/dev/null';
    });
  });
}

/** The command with each fixable grep given the excludes it lacks, right after its `grep` word. */
function grepWithExcludes(cmd, segments, fixes) {
  const starts = [];
  let pos = 0;
  for (const segment of segments) {
    starts.push(pos);
    pos += segment.length + 1; // commandSegments splits at exactly one separator character
  }
  let out = cmd;
  for (const { index, missing } of [...fixes].sort((a, b) => b.index - a.index)) {
    const head = /^\s*(?:e|f)?grep(?=\s|$)/.exec(segments[index]);
    if (!head) return null;
    const at = starts[index] + head[0].length;
    out = out.slice(0, at) + missing.map((name) => ` --exclude-dir=${name}`).join('') + out.slice(at);
  }
  return out;
}

try {
  const input = JSON.parse(readFileSync(0, 'utf8') || '{}');
  // PowerShell too: a `Bash` matcher never fires for the PowerShell tool, so until 2026-09-12 the
  // C5 `rmdir`/`remove-item` branch below — PowerShell-shaped from the start — could never run.
  if (input.tool_name !== 'Bash' && input.tool_name !== 'PowerShell') process.exit(0);
  backslashEscapes = input.tool_name === 'Bash';
  const cmd = String(input?.tool_input?.command ?? '');
  if (!cmd) process.exit(0);

  // C1 — recursive grep at a command position (start / after | ; & ( && ||) whose path, resolved where
  // it runs, is a big tree (see GREP_BIG_LAST_SEGMENT). A quoted mention is data, not a command: the
  // segments are split quote-aware, with heredoc and here-string bodies removed first.
  // `git grep` and `rg` are NOT matched (git grep honours .gitignore; rg isn't grep).
  //
  // A grep of a repo or worktree root (`.`, no path) or its `.claude` is NOT refused (2026-10-22):
  // with GREP_ROOT_EXCLUDES it takes seconds, so the hook adds the ones it lacks. When every segment
  // is read-only the rewritten command is allowed as is; otherwise it is refused WITH the rewritten
  // command, so the retry is one copy away and the classifier still sees the rest.
  const strippedForGrep = withoutHereStringBodies(withoutHeredocBodies(cmd));
  const grepSegments = commandSegments(strippedForGrep);
  const grepVerdicts = recursiveGrepVerdicts(grepSegments, input?.cwd ?? process.cwd());
  if (grepVerdicts.big || /\balias\s+grep=/.test(cmd)) {
    deny(
      'Recursive grep hangs from a drive, home or Temp root, the workspace folder, `node_modules`, ' +
        '`.claude/worktrees` or ~/.claude/projects, or a path it cannot place ' +
        '(an unknown variable, `$(…)`, `.`/`..` under an unknown cwd, a bare `*`/`.*` glob) — up to ' +
        '~346k path entries, 10-40s+. ' +
        'A recursive grep over NAMED folders or files is fine — `grep -rn "x" src .claude/rules docs/*.md ' +
        'package.json`, an absolute path to a small folder, a file glob anywhere (`instrumentation*.ts`, ' +
        '`src/**/*.ts`), or a variable set earlier in the same command (`$TEMP` included) — ' +
        'and so is a repo or worktree root (`.`), its `.claude`, or ~/.claude, with ' +
        GREP_ROOT_EXCLUDES.map((name) => `--exclude-dir=${name}`).join(' ') + ' (this hook adds them itself). ' +
        'For a whole tree use `git grep` (in the shell) or the Grep tool — both honour .gitignore and stay fast. ' +
        '(`rg`/`gg` are not reliably on the shell PATH here. Never `alias grep=rg`.)',
    );
  }
  let grepRewrite = null;
  /** C12's commit-and-push with the scan put inside it — emitted last, like C1's rewrite. */
  let scanRewrite = null;
  if (grepVerdicts.fixes.length) {
    const rewritten =
      input.tool_name === 'Bash' && strippedForGrep === cmd ? grepWithExcludes(cmd, grepSegments, grepVerdicts.fixes) : null;
    const added = [...new Set(grepVerdicts.fixes.flatMap((fix) => fix.missing))];
    const flags = added.map((name) => `--exclude-dir=${name}`).join(' ');
    const roots = [...new Set(grepVerdicts.fixes.flatMap((fix) => fix.roots ?? []))].map((root) => `\`${root}\``).join(', ');
    if (rewritten && commandIsReadOnly(cmd)) {
      grepRewrite = { command: rewritten, flags };
    } else {
      deny(
        'Recursive grep of ' + roots + ' — a repo or worktree root (`.` or no path), the `.claude` inside ' +
          'one, or ~/.claude, which counts even when it is one of several named folders. That walks the ' +
          'big children — node_modules, .git, the worktrees, the transcript store ' +
          '(~346k path entries, 10-40s+) — but with ' + flags + ' it takes about 3.5 s. ' +
          (rewritten
            ? 'Run exactly this; it passes:\n' + rewritten
            : 'Add those flags to each such grep and run it again.') +
          '\nOr drop ' + roots + ' and name smaller folders instead (`src`, `docs`, `.claude/rules`, ' +
          '`.claude/hooks`), which need no flags; `git grep` and the Grep tool honour .gitignore.' +
          (rewritten
            ? ' It is refused rather than fixed silently only because this command also does something that is not a read.'
            : ''),
      );
    }
  }

  // C14 — a FOREGROUND loop polling remote-check's output (2026-10-08 performance recovery, P0-3).
  // Measured 4-8 Oct 2026: 1,125 calls and 17.6 session-hours of `until grep -q "remote-check: PASS"
  // …; do sleep N; done`, each one pinned at the 600s Bash ceiling and then re-issued. The harness
  // already notifies a session when a background command ends, and remote-check's exit code IS the
  // verdict, so a poll loop buys nothing but a blocked session. A loop launched with
  // run_in_background blocks nothing and is let through; heredoc bodies are data (a doc may quote
  // the loop). PHX_POLL_OK=1 (or $env:PHX_POLL_OK=1) stands it down for one command.
  const POLL_STAND_DOWN = /(?:^|[\s;&|(])\s*(?:\$env:)?PHX_POLL_OK\s*=\s*['"]?1['"]?(?![\w.])/i;
  if (
    input?.tool_input?.run_in_background !== true &&
    !POLL_STAND_DOWN.test(cmd) &&
    process.env.PHX_POLL_OK !== '1'
  ) {
    const body = withoutHereStringBodies(withoutHeredocBodies(cmd));
    const loops =
      /(?:^|[\n;&|(])\s*(?:until|while|for)\b/.test(body) || /\b(?:while|until|for|foreach)\s*\(|\bdo\s*\{/i.test(body);
    const sleeps = /(?:^|[\s;&|(])(?:sleep|Start-Sleep)\b/i.test(body);
    if (loops && sleeps && /remote-check/i.test(body)) {
      deny(
        'C14 — a foreground loop polling remote-check is refused: it blocks this session for up to ' +
          '10 minutes per call and re-issues, and 4-8 Oct 2026 spent 17.6 session-hours that way.\n\n' +
          'Run it ONCE, in the background, and act on the completion notification:\n' +
          '  node scripts/remote-check.mjs <check>      (Bash tool with run_in_background: true)\n' +
          'Its exit code is the verdict: 0 PASS, 1 FAIL, 2-9 NO VERDICT. Only a final line ' +
          '`remote-check: PASS|FAIL — <sha9>` naming the commit you pushed counts. If the branch has an ' +
          "open PR, that PR's own `validate` + `checks` are the verdict — read them once with " +
          '`gh pr checks <number>` when the notification arrives.\n\n' +
          'If the owner asked for this loop, stand it down for one command: ' +
          (input.tool_name === 'PowerShell' ? '$env:PHX_POLL_OK=1; <the same command>' : 'PHX_POLL_OK=1 <the same command>'),
      );
    }
  }

  // C15 — a remote-check RUN in the FOREGROUND (2026-10-08, after the owner's "building is slow").
  // Measured that afternoon from the transcripts, AFTER the PR's CI became the verdict: ~1
  // session-hour of foreground `remote-check.mjs all|test` in 6 hours, 19 minutes for one `all` —
  // a session sat blocked through a box pass that the ~3-minute PR run decides anyway. Only the
  // check stages wait on a run (the box is retired, 2026-10-19: they read the PR's GitHub Actions run now,
  // and the wait is still minutes); `lockfile` produces a file the session needs, and every other
  // form (--status, --help) only reads. Heredoc bodies are data.
  const REMOTE_FG_STAND_DOWN = /(?:^|[\s;&|(])\s*(?:\$env:)?PHX_REMOTE_FG_OK\s*=\s*['"]?1['"]?(?![\w.])/i;
  if (
    input?.tool_input?.run_in_background !== true &&
    !REMOTE_FG_STAND_DOWN.test(cmd) &&
    process.env.PHX_REMOTE_FG_OK !== '1'
  ) {
    const body = withoutHereStringBodies(withoutHeredocBodies(cmd));
    const RUN = /\bnode(?:\.exe)?["']?\s+(?:-\S+\s+)*["']?[^\s;&|"']*remote-check\.mjs["']?([^;&|\n]*)/g;
    let stage = null;
    for (const m of body.matchAll(RUN)) {
      stage = m[1].trim().split(/\s+/).find((t) => /^(?:lint|typecheck|test|build|all)$/.test(t)) ?? null;
      if (stage) break;
    }
    if (stage) {
      deny(
        `C15 — a remote-check run in the FOREGROUND is refused: \`${stage}\` holds this session for minutes ` +
          "(up to the 600s Bash ceiling), and the PR's own CI is the verdict anyway (owner, 2026-10-08).\n\n" +
          'Either skip it — commit, push, open the PR, and read `validate` + `checks` once when they finish —\n' +
          'or run the SAME command with run_in_background: true and act on the completion notification:\n' +
          '  exit 0 PASS, 1 FAIL, 2-9 NO VERDICT; only `remote-check: PASS|FAIL — <sha9>` for your commit counts.\n\n' +
          'If the owner asked for a foreground run, stand it down for one command: ' +
          (input.tool_name === 'PowerShell'
            ? '$env:PHX_REMOTE_FG_OK=1; <the same command>'
            : 'PHX_REMOTE_FG_OK=1 <the same command>'),
      );
    }
  }

  // C16 — a FOREGROUND sleep that waits on a BACKGROUND TASK's output file (2026-10-08). The harness
  // writes a backgrounded command's output to …/tasks/<id>.output and NOTIFIES the session when it
  // ends, so `sleep 60; tail …/tasks/x.output` or a sleep loop over that file only blocks the
  // session in between — 50 session-minutes in 6 hours that day. Reading the file once, with no
  // sleep, stays allowed; so does the same wait launched in the background.
  if (
    input?.tool_input?.run_in_background !== true &&
    !POLL_STAND_DOWN.test(cmd) &&
    process.env.PHX_POLL_OK !== '1'
  ) {
    const body = withoutHereStringBodies(withoutHeredocBodies(cmd));
    const sleeps = /(?:^|[\s;&|(])(?:sleep|Start-Sleep)\b/i.test(body);
    if (sleeps && /[\\/]tasks[\\/][\w.-]+\.output\b/.test(body)) {
      deny(
        "C16 — waiting in the foreground on a background task's output file is refused: the harness " +
          'NOTIFIES this session when that task ends, so the sleep only blocks the session in between.\n\n' +
          'End the turn (say what is running) or do other work; when the task notification arrives, read ' +
          'the output file once. To wait on something that is NOT a background task, use the Monitor tool.\n\n' +
          'If the owner asked for this wait, stand it down for one command: ' +
          (input.tool_name === 'PowerShell' ? '$env:PHX_POLL_OK=1; <the same command>' : 'PHX_POLL_OK=1 <the same command>'),
      );
    }
  }

  // C17 — a BACKGROUND `cat` with nothing feeding it (2026-10-08). A background command's input is
  // a pipe that nothing ever writes to or closes, so a `cat` with no file, no heredoc, no `<` and no
  // pipe into it waits on it for ever — and so does everything after it in the command. Measured that
  // night: `cd <worktree> && cat > "$TMPDIR/q.mjs" 2>/dev/null; …; cat > probe.mjs <<'EOF' … EOF`,
  // whose heredoc sat on the SECOND cat, hung for over an hour. It held the worktree folder, kept its
  // session from being archived, and the production read queued behind it stayed armed until the
  // process was killed. A FOREGROUND cat is let through: there the input is closed and it exits at
  // once (measured the same night: exit 0 in 0s).
  const STDIN_STAND_DOWN = /(?:^|[\s;&|(])\s*PHX_STDIN_OK\s*=\s*['"]?1['"]?(?![\w.])/;
  if (
    input.tool_name === 'Bash' &&
    input?.tool_input?.run_in_background === true &&
    !STDIN_STAND_DOWN.test(cmd) &&
    process.env.PHX_STDIN_OK !== '1'
  ) {
    const idle = idleCat(cmd);
    if (idle) {
      deny(
        "C17 — a background `cat` with nothing feeding it is refused: a background command's input is a " +
          'pipe that nothing ever writes to or closes, so this waits for ever, and so does everything after it:\n' +
          `  ${idle.length > 160 ? idle.slice(0, 160) + ' …' : idle}\n` +
          'On 8 Oct 2026 one hung for over an hour, held its worktree and kept its session from being archived.\n\n' +
          "Give it something to read — the heredoc goes on THIS cat (in that command it sat on a later one):\n" +
          "  cat > file <<'EOF'\n  …\n  EOF\n" +
          "or `cat source > file`, `printf '%s\\n' \"…\" > file`, or `: > file` for an empty file.\n\n" +
          'If the owner asked for this, stand it down for one command: PHX_STDIN_OK=1 <the same command>',
      );
    }
  }

  // C19 — a command that would land in Python's INTERACTIVE REPL (2026-10-15). Nothing in this
  // harness can type into one, and on this machine it does not wait quietly: with no console
  // attached, 3.13/3.14's _pyrepl raises `OSError: [WinError 123]` inside
  // Lib/_pyrepl/windows_console.py getheightwidth and reprints that traceback for ever. Measured
  // that day, both interpreters on this box: 1,774,873 bytes in 3 s and 3,948,442 in 6 s — about
  // 640 KB/s, 2.2 GB an hour. Three background Bash tasks ran a bare `python` (one of them a
  // `python - <<'PY'` whose delimiter never closed) and the harness wrote that loop into their own
  // `tasks/<id>.output`: 12.5 GB, 5.4 GB and 2.4 GB on 9, 10 and 15 Oct 2026, which took C: down to
  // 12 GB free. A FOREGROUND call is refused too — the flood is the same, only the ceiling differs.
  // `PYTHON_BASIC_REPL=1` is accepted because it is the fix, not a bypass: it turns _pyrepl off, and
  // the same command then writes 176 bytes and exits.
  const PYTHON_REPL_STAND_DOWN =
    /(?:^|[\s;&|(])\s*(?:\$env:)?(?:PHX_PYTHON_REPL_OK|PYTHON_BASIC_REPL)\s*=\s*['"]?1['"]?(?![\w.])/i;
  if (
    !PYTHON_REPL_STAND_DOWN.test(cmd) &&
    process.env.PHX_PYTHON_REPL_OK !== '1' &&
    process.env.PYTHON_BASIC_REPL !== '1'
  ) {
    const repl = interactivePython(cmd);
    if (repl) {
      const standDown =
        input.tool_name === 'PowerShell'
          ? '$env:PHX_PYTHON_REPL_OK=1; <the same command>'
          : 'PHX_PYTHON_REPL_OK=1 <the same command>';
      deny(
        (repl.kind === 'heredoc'
          ? `C19 — this python heredoc never closes its \`${repl.delimiter}\` delimiter, so python gets no script ` +
            'and lands in the INTERACTIVE REPL, which no session here can type into:\n'
          : 'C19 — this would land in Python\'s INTERACTIVE REPL — no script, no `-c`, no `-m` and nothing ' +
            'piped or redirected into it — and no session here can type into one:\n') +
          `  ${repl.segment.length > 160 ? repl.segment.slice(0, 160) + ' …' : repl.segment}\n` +
          'With no console attached it does not wait quietly. 3.13/3.14 _pyrepl dies in ' +
          'windows_console.py getheightwidth (`OSError: [WinError 123]`) and reprints that traceback for ' +
          'ever: measured 2026-10-15, 1,774,873 bytes in 3 seconds — about 2.2 GB an hour. Three ' +
          'background tasks did exactly this into their own tasks/<id>.output on 9, 10 and 15 Oct 2026 and ' +
          'left 12.5 GB, 5.4 GB and 2.4 GB behind, which filled C:.\n\n' +
          'Give python something to run:\n' +
          '  python script.py                 (write the file first, then run it)\n' +
          '  python -c "print(1)"\n' +
          '  python -m <module> …\n' +
          "  python - <<'PY'   …   PY         (the closing PY on a line of its own)\n" +
          'or, if the REPL itself is what you want, PYTHON_BASIC_REPL=1 turns _pyrepl off — the same ' +
          'command then writes 176 bytes and exits.\n\n' +
          `If the owner asked for this, stand it down for one command: ${standDown}`,
      );
    }
  }

  // C7 — a raw `next dev`, anywhere: primary and worktrees alike. Checked BEFORE C6 so that
  // `pnpm exec next dev` in a worktree is pointed at the launcher, not at node_modules' own copy of
  // Next's binary, which is the very form this refuses.
  //
  // Why it matters (measured 2026-09-21 on the start-server.js child that does the growing): a raw
  // `next dev` hands that server a heap limit of 8,278 MB — Next's own default of half of RAM — and
  // Next restarts it only past 80% of that, so a busy one grows to 7-8 GB; the watchdog stopped one
  // at 8.14 GB that morning. Through the launcher the limit is 4,288 MB and Next restarts it in place
  // near 3.4 GB. The launcher is also the only thing that refuses a second dev server.
  const rawLaunch = rawNextDevLaunch(cmd);
  if (rawLaunch) {
    const port = /(?:--port|-p)[=\s,'"]+(\d{2,5})/.exec(rawLaunch)?.[1] ?? '3000';
    deny(
      'A raw `next dev` is refused here: it skips scripts/dev-server.mjs, so Next gives the server half ' +
        'of RAM (8,086 MB on this machine) and restarts it only near 6.6 GB, and nothing stops a second ' +
        'server starting beside it. Start it through the launcher, which passes every flag on to Next:\n' +
        `  node scripts/dev-server.mjs --port ${port}\n` +
        'It picks --webpack on Windows, caps the heap at 4,096 MB (Next then restarts the server in place ' +
        'near 3.4 GB), and refuses a second server. PHOENIX_DEV_HEAP_MB=3072 sets a tighter cap, ' +
        'PHOENIX_DEV_HEAP_MB=0 hands the choice back to Next, and PHOENIX_ALLOW_MULTIPLE_DEV_SERVERS=1 ' +
        'allows a second server.',
    );
  }

  // C8 — a LOCAL typecheck, anywhere. Checked BEFORE C6 so that `pnpm run typecheck` in a worktree
  // gets this reason rather than the pnpm one, which would send the session to the node-direct form
  // of the very command being refused.
  //
  // Why a hook and not a rule. The rule already existed — AGENTS.md §7 has said "CI is the gate, do
  // not run a local full validation" since check:harden was retired — and it did not hold, because a
  // reaped typecheck prints NOTHING and exits non-zero. That is indistinguishable from a command the
  // session typed wrong, so the session tries another spelling: measured 2026-09-25, six kills in ten
  // minutes at 04:17, 04:19, 04:21, 04:24, 04:25 and 04:27, walking `.bin/tsc` -> `typescript/bin/tsc`
  // -> `-p tsconfig.json` -> `--max-old-space-size=6144` -> `lib/tsc.js` -> a backslash spelling.
  // A markdown rule also only loads at session start, so it never reaches the dozen sessions already
  // open; this file is re-read by node on EVERY tool call, so a session gets it on its next command.
  //
  // This is the job the heavy-job gate used to do. Its own log shows 15 plain `tsc` refusals, the
  // last three at 20:44 on 2026-09-17 ("needs 5000 MB | available 2,321 MB"), and it was retired that
  // evening for holding jobs in a queue nothing could ever release on a 16 GB box. An instant, honest
  // refusal is the half of it that was worth keeping — no queue, no waiting, no 5,000 MB floor.
  //
  // The stand-down reads both dialects, because half the commands here arrive as PowerShell, and
  // `PHX_TYPECHECK_OK=1 <cmd>` is not something PowerShell can run.
  const STAND_DOWN = /(?:^|[\s;&|(])\s*(?:\$env:)?PHX_TYPECHECK_OK\s*=\s*['"]?1['"]?(?![\w.])/i;
  if (!STAND_DOWN.test(cmd) && process.env.PHX_TYPECHECK_OK !== '1') {
    // The root is the folder the command runs in: that is where its package.json is, and so
    // where a script name resolves to a body.
    const typecheck = localTypecheckLaunch(cmd, String(input?.cwd || process.cwd()));
    if (typecheck) {
      const once =
        input.tool_name === 'PowerShell'
          ? `$env:PHX_TYPECHECK_OK=1; ${typecheck.trim()}`
          : `PHX_TYPECHECK_OK=1 ${typecheck.trim()}`;
      // The refusal used to stop at "push the branch", which is no answer for a session with no PR
      // yet — so it reached for the stand-down printed under it and froze the laptop, or gave up
      // (owner, 2026-11-18: "fix this blockage"). It now hands over the two commands that DO answer,
      // and says what the stand-down costs. Never print the LIVE free RAM here: the dispatcher's test
      // requires this answer byte-identical across two runs, and a moving figure reddened it (PR 529).
      deny(
        'A local typecheck is refused on this machine - it does not fail, it gets KILLED, and silently. ' +
          '`tsc` over this repo needs 4.0-4.5 GB of heap; node\'s own default ceiling is about 4.1 GB, and ' +
          'with the desktop app holding ~4.2 GB across its processes, mem-watchdog.ps1 reaps tsc as the ' +
          'largest node job once free RAM drops under its floor. Raising --max-old-space-size makes it the ' +
          'BIGGEST job and so the FIRST victim: 4096, 5120, 6144 and 7168 were all tried and all reaped.\n' +
          'Push the branch and let GitHub answer instead - commit first, then these two commands, the ' +
          'second with run_in_background: true:\n' +
          '  git push -u origin HEAD\n' +
          '  node scripts/remote-check.mjs typecheck --dispatch\n' +
          'It reads the open PR\'s own CI run for this commit, or starts ONE ci.yml run when there is no ' +
          'PR yet, and exits 0 PASS, 1 FAIL, 2-9 NO VERDICT (never a pass). The PR\'s required `checks` ' +
          'job runs the same typecheck cold and is what blocks the merge (AGENTS.md §7).\n' +
          'The stand-down below freezes the laptop unless about 6,000 MB of RAM is free - read free RAM ' +
          'first, and use it only for a one-off you will sit and watch:\n' +
          `  ${once}`,
      );
    }
  }

  // C9 — a REPEAT workflow_dispatch in one session, on a branch that a dispatch cannot help.
  //
  // WHY. On 2026-09-27 one session ran `gh workflow run` against ci.yml on
  // codex/backup-tables-out-of-public SEVENTY-ONE times between 07:04 and 10:11 Cairo. Every run came
  // back startup_failure: GitHub creates the run, refuses to compile the workflow, and returns no
  // logs, no job list and no workflow name (it files them under a synthetic `BuildFailed` workflow,
  // id 303299204, state "deleted"). There was nothing to read, so the session simply tried again —
  // 58% of that day's failed runs, from one loop. Same shape as C8: an outcome carrying NO diagnostic
  // reads as a command typed wrong, so the session retries instead of trying something else.
  //
  // The real cause was nothing the session could have fixed by retrying. The repository had lost its
  // Pro entitlement: branches/main/protection returned 403 "Upgrade to GitHub Pro or make this
  // repository public to enable this feature" and branches/main read protected:false, so Actions
  // could not compile any workflow AND protection could not be enforced. #4524, #4525 and #4526
  // merged inside 25 seconds at 10:12Z with ZERO check-runs on their head SHAs.
  //
  // WHAT THIS IS NOT. It is not a cost control. Measured the same day: a ci.yml dispatch averages 1.2
  // billable minutes and a startup_failure bills essentially nothing, so those 71 runs cost about
  // zero. Arguing this clause from money would get it deleted by the next person who measured it.
  // The argument is that a dispatch on a PR branch is USELESS BY CONSTRUCTION — its check runs never
  // enter the PR's statusCheckRollup, so branch protection ignores them however green they are.
  //
  // WHAT IT MUST NEVER TOUCH, each one a real recovery someone needed:
  //   * `main` — exempt entirely, no counter. A dispatch there is AGENTS.md §2.1's own outage
  //     recovery, main is not gated by a PR so the rollup caveat does not apply, and since #4537
  //     main's CI run is the production deploy gate: a commit already serving production with no
  //     verdict is worse than any number of wasted runs. One session needed exactly this at 14:37 on
  //     2026-09-27, after a push run was stranded with self-hosted labels baked in at creation.
  //   * `gh run rerun <id>` — never counted. It is the sanctioned recovery, keeps the original
  //     event, and so its checks DO reach the rollup. This deny points at it.
  //   * the FIRST dispatch of anything, and the second — the cap starts at the third, so a workflow
  //     meant to be fired by hand (staging-migrate, mobile-build, apps-script-push,
  //     direct-orders-sweeps, synthetic-journeys, migration-drift-check's test_alert) is untouched in
  //     normal use, and a legitimate retry after a real fix still goes through.
  //
  // FAIL OPEN, ALWAYS. No session id, no state directory, an unreadable or corrupt or wrong-version
  // state file: all of them count as ZERO dispatches and allow. The deny can only ever come from a
  // record that parsed. A counter that cannot be read must never block a command — and a fail-closed
  // read would refuse a legitimate first dispatch during an outage, which is exactly when it is
  // needed. State lives under HOME keyed by session id, not beside this hook, because a session's
  // project dir can move mid-session (EnterWorktree) and a repo-relative counter would silently
  // reset on every hop.
  const DISPATCH_SHAPED = /\bworkflow\s+run\b|\/dispatches\b/i;
  const DISPATCH_STAND_DOWN = /(?:^|[\s;&|(])\s*(?:\$env:)?PHX_DISPATCH_OK\s*=\s*['"]?1['"]?(?![\w.])/i;
  if (DISPATCH_SHAPED.test(cmd)) {
    const DISPATCH_STATE_VERSION = 1;
    const DISPATCH_MAX_AGE_DAYS = 7;
    const DISPATCH_MAX_ENTRIES = 20;
    const DISPATCH_PER_TARGET_CAP = 2;

    // Flags that CONSUME the next token, so `--ref main ci.yml` never reads `main` as the workflow.
    const VALUE_FLAGS =
      /^(?:-r|--ref|-f|-F|--field|--raw-field|-R|--repo|-X|--method|-H|--header|-q|--jq|--input|--hostname|-d|--data|-o|--output|-u|--user|-w|--write-out)$/i;
    const positionals = (tokens) => {
      const out = [];
      for (let i = 0; i < tokens.length; i += 1) {
        if (VALUE_FLAGS.test(tokens[i])) {
          i += 1;
          continue;
        }
        if (tokens[i].startsWith('-')) continue;
        out.push(tokens[i]);
      }
      return out;
    };
    const flagValue = (tokens, names) => {
      for (let i = 0; i < tokens.length; i += 1) {
        for (const name of names) {
          if (tokens[i] === name) return tokens[i + 1] ?? null;
          if (tokens[i].startsWith(name + '=')) return tokens[i].slice(name.length + 1);
        }
      }
      return null;
    };
    const DISPATCH_URL = /(?:repos\/([^/\s"']+\/[^/\s"']+)\/)?actions\/workflows\/([^/\s"']+)\/dispatches/i;
    // ci.yml, .github/workflows/ci.yml, CI and ci are ONE workflow. A NUMERIC id stays its own key:
    // resolving it needs a network call, which a PreToolUse hook must never make.
    const workflowKey = (value) =>
      String(value ?? '')
        .replace(/^.*[\\/]/, '')
        .replace(/\.ya?ml$/i, '')
        .trim()
        .toLowerCase() || '(prompted)';

    const rawCommand = cmd;
    const readsAsDispatch = (text) => {
      const tokens = argvTokens(text);
      let i = 0;
      while (i < tokens.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(tokens[i])) i += 1;
      if (i >= tokens.length) return null;
      const bin = binName(tokens[i]);
      const rest = tokens.slice(i + 1);
      const words = positionals(rest);
      if (/^gh(?:\.exe)?$/.test(bin)) {
        // The VERB PAIR, so `gh workflow list|view|enable|disable` can never match.
        if (words[0] === 'workflow' && words[1] === 'run') {
          return {
            workflow: words[2] ?? '(prompted for)',
            ref: flagValue(rest, ['--ref', '-r']),
            how: 'gh workflow run',
          };
        }
        if (words[0] === 'api') {
          const hit = words.slice(1).map((w) => DISPATCH_URL.exec(w)).find(Boolean);
          if (hit) {
            const refField = rest.find((t) => /^ref=/.test(t));
            return { workflow: hit[2], ref: refField ? refField.slice(4) : null, how: 'gh api … /dispatches' };
          }
        }
        return null;
      }
      if (/^(?:curl(?:\.exe)?|wget(?:\.exe)?|invoke-restmethod|invoke-webrequest|irm|iwr)$/.test(bin)) {
        const hit = rest.map((w) => DISPATCH_URL.exec(w)).find(Boolean);
        if (hit) {
          // Read the ref from the RAW command, not from `text`: by the time a segment reaches here,
          // withoutHeredocBodies/withoutHereStringBodies have removed the very body that carries
          // {"ref":"main"} — so a heredoc-fed curl reported NO ref and silently lost the main
          // exemption. `-d @file.json` can never carry a readable ref at all (and per §2.1 that is
          // the only form that works on Windows), which is why an unreadable ref falls back to the
          // default branch rather than to a countable key.
          const inBody = /["']ref["']\s*:\s*["']([^"']+)["']/.exec(rawCommand) ?? /["']ref["']\s*:\s*["']([^"']+)["']/.exec(text);
          return { workflow: hit[2], ref: inBody ? inBody[1] : null, how: bin + ' … /dispatches' };
        }
      }
      return null;
    };

    // Both readings of each segment, as C8 does: unwrapped() strips a leading quote and so
    // unbalances a line whose first token is a quoted path — and on this machine it often is.
    let dispatch = null;
    for (const segment of commandSegments(withoutHereStringBodies(withoutHeredocBodies(cmd)))) {
      for (const text of [segment.trim(), unwrapped(segment)]) {
        const hit = readsAsDispatch(text);
        if (hit) {
          dispatch = { ...hit, segment: segment.trim() };
          break;
        }
      }
      if (dispatch) break;
    }

    // `main` is exempt before any state is touched: nothing about a main dispatch is countable.
    //
    // 🔴 AN ABSENT `--ref` IS MAIN, AND MISSING THAT DEFEATED THE WHOLE EXEMPTION. `gh workflow run
    // ci.yml` with no flag targets the repository's DEFAULT branch, which is `main` here — and that
    // bare form is exactly what a session already working on main types during an outage, because
    // there is no reason to pass a ref it is already on. The first version of this clause keyed it as
    // `ci@(default)`, counted it, and denied the third one: measured 2026-09-27, bare form
    // allow/allow/DENY while `--ref main` stayed allow/allow/allow. Since #4537 that denial would
    // land on a commit already serving production with no verdict — the exact case the exemption
    // exists for. The suite missed it because all fifteen of its cases passed an explicit --ref.
    const ref = dispatch ? (dispatch.ref ?? '(default)') : null;
    const exemptRef = ref === 'main' || ref === 'refs/heads/main' || ref === '(default)';
    const sessionId = String(input?.session_id ?? '').replace(/[^A-Za-z0-9_-]/g, '');
    const home = process.env.USERPROFILE || process.env.HOME || '';
    const stateDir = process.env.PHX_DISPATCH_STATE_DIR
      ? process.env.PHX_DISPATCH_STATE_DIR
      : home
        ? join(home, '.claude', 'relay', 'state')
        : '';

    if (dispatch && !exemptRef && sessionId && stateDir) {
      const stateFile = join(stateDir, 'dispatch-' + sessionId + '.json');
      // Sweep, filtered on the `dispatch-` prefix: this directory is shared with trap-injector.mjs's
      // `traps-<session>.json`, and an unfiltered sweep would delete every session's cluster state.
      try {
        const cutoff = Date.now() - DISPATCH_MAX_AGE_DAYS * 86400000;
        for (const name of readdirSync(stateDir)) {
          if (!name.startsWith('dispatch-')) continue;
          const f = join(stateDir, name);
          if (statSync(f).mtimeMs < cutoff) rmSync(f, { force: true });
        }
      } catch {
        /* the directory does not exist yet — nothing to clean */
      }

      let state = null;
      try {
        const parsed = JSON.parse(readFileSync(stateFile, 'utf8'));
        // A version this clause did not write is not a count this clause would have made.
        if (parsed && parsed.version === DISPATCH_STATE_VERSION && Array.isArray(parsed.dispatches)) {
          state = parsed;
        }
      } catch {
        state = null; // absent, unreadable, corrupt, half-written — all mean "nothing recorded"
      }
      if (!state) state = { version: DISPATCH_STATE_VERSION, sessionId, dispatches: [] };

      const key = workflowKey(dispatch.workflow) + '@' + ref;
      const prior = state.dispatches.find((entry) => entry.key === key) ?? null;
      const already = prior ? Number(prior.count) || 0 : 0;
      const standDown = DISPATCH_STAND_DOWN.test(cmd) || process.env.PHX_DISPATCH_OK === '1';

      if (!standDown && already >= DISPATCH_PER_TARGET_CAP) {
        const once =
          input.tool_name === 'PowerShell'
            ? '$env:PHX_DISPATCH_OK=1; ' + dispatch.segment
            : 'PHX_DISPATCH_OK=1 ' + dispatch.segment;
        deny(
          'A repeat workflow_dispatch is refused - `' +
            dispatch.workflow +
            '` on `' +
            ref +
            '` has already been dispatched ' +
            already +
            ' time' +
            (already === 1 ? '' : 's') +
            ' in this session, and one more will not help.\n' +
            'A dispatch CANNOT unblock a PR: its check runs never enter the PR\'s statusCheckRollup, so ' +
            'branch protection ignores them however green they are - and ci.yml already triggers on push ' +
            'and pull_request, so the head has its own run.\n' +
            'On 2026-09-27 a session ran one of these 71 times between 07:04 and 10:11 and every run came ' +
            'back startup_failure: GitHub creates the run, refuses to compile the workflow, and returns no ' +
            'logs, no jobs and no workflow name, so there was nothing to read and retrying felt like ' +
            'progress. It was 58% of that day\'s failed runs, and the real cause was the repository losing ' +
            'its Pro entitlement - nothing a retry could reach.\n' +
            'Do this instead:\n' +
            '  gh api repos/sato-pharma/phoenix-people-workforce/branches/main --jq .protected   # false = the gate is off, entitlement lapsed\n' +
            '  gh run list --workflow=ci.yml --branch <branch> --limit 5 --json databaseId,event,status,conclusion\n' +
            '  gh run rerun <id>   # the pull_request-sourced run: it keeps the event, so its checks reach the rollup\n' +
            'Then WAIT - dispatch lags 20-30 minutes during an Actions outage and events are not dropped. ' +
            'A dispatch on `main` is never refused here, because main is not gated by a PR and its CI run ' +
            'is the production deploy gate.\n' +
            'If this really is a different thing - a workflow meant to be fired by hand, or the same one ' +
            'again after a real fix - stand this guard down for that one command:\n' +
            '  ' +
            once,
        );
      }

      // Allowing. Record it on the allow path only: a denied command never ran, and counting it
      // would inflate the number the next deny quotes. A stood-down dispatch IS recorded, so the
      // count stays truthful for the moment the stand-down lapses.
      const now = new Date().toISOString();
      if (prior) {
        prior.count = already + 1;
        prior.lastAt = now;
      } else {
        state.dispatches.push({ key, workflow: dispatch.workflow, ref, how: dispatch.how, count: 1, firstAt: now, lastAt: now });
      }
      state.updatedAt = now;
      if (state.dispatches.length > DISPATCH_MAX_ENTRIES) {
        // Evict the LEAST RECENTLY TOUCHED, never by array position: a positional slice can drop the
        // entry that was just incremented, which silently resets that target's count to zero and
        // hands the loop back its third, fourth and fifth attempt.
        state.dispatches.sort((a, b) => String(a.lastAt).localeCompare(String(b.lastAt)));
        state.dispatches = state.dispatches.slice(-DISPATCH_MAX_ENTRIES);
      }
      try {
        mkdirSync(stateDir, { recursive: true });
        const tmp = stateFile + '.' + process.pid + '.tmp';
        writeFileSync(tmp, JSON.stringify(state), 'utf8');
        renameSync(tmp, stateFile);
      } catch {
        /* a counter that cannot be persisted must never block a command */
      }
    }
  }

  // C6 — pnpm inside a linked worktree. AGENTS.md §5 has said "never" since the junction layout
  // existed, and until now nothing enforced it: there is no .npmrc, no other hook reads pnpm, and
  // the user-level heavy-job gate classifies `pnpm install` as not heavy. Meanwhile the command is
  // AUTO-APPROVED from several directions — `Bash(pnpm run *)` and `Bash(pnpm exec *)` sit in the
  // gitignored .claude/settings.local.json that scripts/sync-worktree-env.mjs copies into every
  // new worktree, and ~/.claude/settings.json adds `Bash(pnpm run build)` and friends. Deleting
  // allow-rules cannot close this: a wildcard grant elsewhere still auto-approves, and a missing
  // prompt is not a refusal. Only a hook deny is a gate.
  //
  // What it costs when it goes wrong: a worktree's node_modules is a JUNCTION to the primary
  // checkout's. pnpm sees a lockfile that has "moved", so its deps check offers to delete
  // node_modules — deleting the PRIMARY's install and breaking every session on this machine.
  // CLAUDE.md records that prompt being answered `N` with one second to spare on 2026-09-05.
  //
  // Any of the session's candidate folders being a linked worktree is enough: the Bash tool's cwd
  // persists across calls, so a session that cd'd into a worktree runs there whatever
  // CLAUDE_PROJECT_DIR says, and CLAUDE_PROJECT_DIR answers when the cwd is somewhere unrelated
  // (a scratchpad). Erring toward the deny is the cheap direction — one round trip against an
  // install the whole machine shares.
  if (PNPM_AT_COMMAND_POSITION.test(withoutHeredocBodies(cmd))) {
    const seen = new Set();
    for (const candidate of [input?.cwd, process.env.CLAUDE_PROJECT_DIR, process.cwd()]) {
      if (!candidate || seen.has(normPath(candidate))) continue;
      seen.add(normPath(candidate));
      const dir = String(candidate);
      try {
        if (!statSync(dir).isDirectory()) continue;
      } catch {
        continue;
      }
      const { linked, primary, root } = linkedWorktree(dir);
      if (!linked) continue;

      const advice = pnpmAdvice(withoutHeredocBodies(cmd), root || dir);
      // The placeholder below says `<file>`, never `<script>`: Semgrep's
      // unknown-value-with-script-tag rule reads any string holding "<script" as an HTML tag and
      // flags every value passed beside it as XSS — five false findings on 2026-09-16. This text
      // reaches the agent as JSON on stdout, never a web page.
      deny(
        'pnpm is refused inside a linked worktree (AGENTS.md §5). node_modules here is a JUNCTION ' +
          "to the primary checkout's, so pnpm sees the lockfile as moved and its deps check offers " +
          "to delete node_modules — which deletes the PRIMARY's install and breaks every session " +
          'on this machine. That prompt was answered `N` with one second to spare on 2026-09-05.\n' +
          `  worktree: ${dir.replace(/\\/g, '/')}\n` +
          (primary ? `  primary:  ${primary}\n` : '') +
          (advice?.run
            ? `Run instead:\n  ${advice.run}\n`
            : advice?.note
              ? `${advice.note}\n`
              : 'No node-direct equivalent is recorded for that one — invoke the script itself ' +
                '(`node scripts/<file>`, see package.json), or run it from the primary checkout.\n') +
          'Invoke node directly here; pnpm belongs in the primary folder only.',
      );
    }
  }

  // C5 — a command that looks like it removes a worktree. NOT a denial: hand the command to the
  // backup guard so the unpushed-commit check is written to .claude/worktree-exit.log while the
  // directory still exists. The SessionEnd guard cannot do this — by the time it runs, the worktree
  // (and the guard script inside it) may already be deleted, which is exactly how three weeks of
  // exits went unlogged. Measured 2026-08-23.
  //
  // The regex is only a cheap pre-filter so the common command pays nothing; the guard itself
  // decides whether a real registered worktree is actually targeted.
  // C12 — the secret scan moved OFF the pull request and onto this machine, at the owner's
  // instruction (2026-09-29). `secret-scan` took ~23s and billed a full minute on every one of ~186
  // PR runs a day, purely because GitHub rounds each job up; the scan itself was never the cost.
  //
  // Running it here is strictly EARLIER protection, not less: gitleaks fires before the push leaves
  // the machine, so a leaked key never reaches GitHub at all — where, once pushed, it is in the
  // remote history whatever the PR check then says. The daily scheduled scan over `main` stays as
  // the backstop for anything that arrives another way.
  //
  // 🔴 IT SCANS THE COMMITS THIS BRANCH ADDS, NOT THE WORKING TREE, AND THE DIFFERENCE IS THE WHOLE
  // CLAUSE. CI runs `gitleaks detect --source . --no-git`, which is correct THERE because a runner
  // has no env files. Locally it is useless: `new-session.mjs` copies `.env.local` and friends into
  // every worktree by design, and that same command reports 54 findings here — 16 in `.env.local`,
  // 16 in each dated copy, all of them real keys that are gitignored and can never be pushed. A
  // guard that fires on every push of every branch is one nobody keeps. `gitleaks git --log-opts
  // origin/main..HEAD` scans exactly what the push contributes: measured 0.85s over 3 commits here,
  // against 4.8s and 99 MB for the tree scan. `--redact` keeps the value out of this hook's own
  // output, which would otherwise become the leak.
  //
  // 🔴 IF GITLEAKS IS NOT INSTALLED THIS WARNS AND ALLOWS, it does not block. A guard that refuses
  // every push on a machine missing a tool is a guard that gets switched off within the hour — and
  // the daily scan still covers main. `scoop install gitleaks` is the fix, and the warning says so.
  //
  // 🔴 IT SCANS THE FOLDER THE PUSH RUNS IN, SKIPS A BRANCH WITH NOTHING NEW, AND GIVES UP AFTER 20s.
  // On 23 Oct 2026 every push for 1.5 hours spent 30–95s here, three crossed the dispatcher's 90s
  // budget, and each of those took EVERY guard's answer down with it. The account, and the run that
  // can never outlast its caller, are in `lib/secret-scan.mjs`. A timed-out scan warns and allows.
  //
  // 🔴 ONE COMMAND THAT COMMITS AND PUSHES IS REFUSED BEFORE THE SCAN, BECAUSE THE SCAN CANNOT READ IT.
  // This hook runs before the whole command starts, so the new commit does not exist: the range is
  // empty on a fresh branch (3 Nov 2026, a JWT went out that way) and short of that commit on any
  // other. Splitting the command is the fix, and the second command's scan reads the commit.
  //
  // 🔴 AND IT SCANS WHAT EACH PUSH SENDS, FROM WHERE IT RUNS. `pushScanPlan` reads the command word by
  // word, so `timeout 90 git push`, `git -C "$WT" push`, `git push origin other` and a push from a
  // subfolder all reach the scan. What it cannot name yet (a loop variable, a `$(…)`) is refused.
  //
  // `PHX_SECRETS_OK=1 <cmd>` pushes anyway — for a finding you have read and judged to be a fixture
  // or a test vector, which is the only honest reason to override a secret scanner.
  const SECRETS_STAND_DOWN =
    /(?:^|[\s;&|(])\s*(?:\$env:)?PHX_SECRETS_OK\s*=\s*['"]?1['"]?(?![\w.])/i;
  // C20's reading, which reads only the session's folder; C12 reads through `pushScanPlan`.
  const GIT_PUSH =
    /(?:^|[\n|&;(])\s*(?:[A-Za-z_]\w*=\S+\s+)*git(?:\.exe)?\s+(?:-[^\s]+\s+|--[^\s]+\s+)*push(?:\s|$)/i;

  const pushText = withoutHeredocBodies(cmd);
  if (/\bpush\b/.test(pushText) && !SECRETS_STAND_DOWN.test(cmd) && process.env.PHX_SECRETS_OK !== '1') {
    const standDown = String(input?.tool_name ?? '').toLowerCase().includes('powershell')
      ? '$env:PHX_SECRETS_OK=1; <the same command>'
      : 'PHX_SECRETS_OK=1 <the same command>';
    let sessionDir = '';
    for (const candidate of [input?.cwd, process.env.CLAUDE_PROJECT_DIR, process.cwd()]) {
      if (!candidate) continue;
      try {
        if (statSync(String(candidate)).isDirectory()) {
          sessionDir = String(candidate);
          break;
        }
      } catch {
        /* not a directory we can see */
      }
    }

    // Whole-line comments go first: an apostrophe in one would otherwise open a quote and hide the rest.
    const plan = pushScanPlan(
      commandSegments(withKnownSubstitutions(withoutHereStringBodies(pushText)).replace(/^[ \t]*#.*$/gm, '')),
      sessionDir,
    );
    // A commit then a push: where every part is work the repo already pre-approves, the scan goes
    // INSIDE the command, between the two, instead of refusing it (owner, 20 Nov 2026). The scan in
    // the command covers every commit the push sends, so no scan runs here for it.
    if (plan.refuse === 'commit') {
      scanRewrite = commitPushRewrite({ command: cmd, tool: input?.tool_name, baseCwd: sessionDir });
    }
    if (plan.refuse && !scanRewrite) {
      deny(
        pushRefusalReason(plan) +
          '\n\nThe stand-down also skips the scan and sends the commits unread, so it is only for a ' +
          `finding you have already read and judged a fixture:\n  ${standDown}`,
      );
    }

    // `.gitleaks.toml` at the root is what identifies THIS repo; the hook is global and must not
    // scan someone else's checkout. A push with no commits past origin/main has nothing to scan.
    for (const { root: scanRoot, range } of plan.targets ?? []) {
      if (commitsAhead(scanRoot, range) === 0) continue;
      const scan = scanBranchCommits(scanRoot, { range });
      const output = scan.output;
      const found = scan.status === 'found';
      const missing = scan.status === 'missing';

      if (scan.status === 'timed-out') {
        process.stdout.write(
          `C12 — the secret scan did not finish within ${SECRET_SCAN_TIMEOUT_MS / 1000}s, so this push ` +
            'was NOT scanned for secrets and goes ahead unscanned. The daily scheduled scan over main ' +
            `still runs; to scan this branch by hand: \`gitleaks git . "--log-opts=${range}" ` +
            '--redact` in ' +
            scanRoot +
            '\n',
        );
      } else if (missing) {
        process.stdout.write(
          'gitleaks is not installed, so this push was NOT scanned for secrets. The per-PR ' +
            'secret-scan was moved onto this machine on 2026-09-29; install it with ' +
            '`scoop install gitleaks` to get that protection back. The daily scheduled scan over ' +
            'main still runs.\n',
        );
      } else if (found) {
        // Strip ANSI colour: this text is JSON on stdout for the agent, not a terminal.
        const lines = output
          .replace(/\u001b\[[0-9;]*m/g, '')
          .split(/\r?\n/)
          .filter((l) => l.trim())
          .slice(-25)
          .join('\n');
        deny(
          'C12 — gitleaks found a secret in the commits this push would send, so it is refused.\n\n' +
            lines +
            '\n\nThis runs BEFORE the push, which is the whole point: once a key reaches GitHub it ' +
            'is in the remote history whatever any check says afterwards, and the fix is then ' +
            'rotation, not a revert.\n\n' +
            `Scanned: the commits this push adds (${range}), which is exactly what it contributes. ` +
            'The tree itself is NOT scanned locally \u2014 every worktree carries real ' +
            '.env files by design, and they are gitignored, so they can never be pushed.\n\n' +
            `If you have read the finding and it is a fixture or a test vector, push again as:\n  ${standDown}`,
        );
      }
    }
  }

  // C20 — a push that touches `.claude/` must carry a FRESH cloud mirror (owner, 2026-10-23: "make
  // it mechanical", after "refresh the cloud mirror in the next PR that touches .claude").
  //
  // WHY A GUARD AND NOT A RULE. `.claude/cloud-context/memory-mirror/` IS the Phoenix memory a cloud
  // session wakes up with — it never sees `~/.claude` — so it is only ever as fresh as its last
  // MERGED refresh. The drift is measured already (`scripts/cloud-mirror-drift-refresh.mjs` writes a
  // reading the SessionStart guard prints), but nothing acted on it, so the mirror went stale between
  // refreshes and a cloud session was handed facts the laptop had already overtaken: on 2026-10-02
  // the mirror still said an `analytics.sos_fact` price gap was OPEN 86 minutes after it was fixed and
  // shipped. A `.claude` PR is the natural vehicle for the fix, which is what makes this the moment
  // to enforce it rather than a thing to remember.
  //
  // 🔴 IT COMPARES LIVE MEMORY AGAINST THE MIRROR IN **HEAD**, NOT IN `origin/main`, AND THE
  // DIFFERENCE IS WHAT MAKES THE CLAUSE FIXABLE. The question here is not "has the merged mirror
  // drifted" (that is the SessionStart reading's question, answered off a possibly stale ref and from
  // a 24-hour cache); it is "does the branch I am pushing carry a current mirror". Read off HEAD, the
  // refusal clears the moment `sync-cloud-context.mjs` has run and been committed — the session fixes
  // it and pushes again. Keyed off the cache instead, it would still refuse after the fix, because
  // that reading is throttled to 30 minutes, and a guard nobody can satisfy is a guard switched off.
  //
  // Narrow on purpose, and cheap in the common case: the two modules are loaded only after a push has
  // been seen to touch `.claude/`, so an ordinary push and every other Bash call pay one `git diff`
  // of names and nothing else. A cloud runner has no live memory directory at all, so the reading
  // fails and the clause allows — the same way every other reading here fails open.
  //
  // `PHX_MIRROR_OK=1 <cmd>` pushes anyway — for a `.claude` change that must go out before the
  // refresh (a hook fix mid-incident), the honest reason to override it.
  const MIRROR_STAND_DOWN =
    /(?:^|[\s;&|(])\s*(?:\$env:)?PHX_MIRROR_OK\s*=\s*['"]?1['"]?(?![\w.])/i;

  // 🔴 C12's rewrite of a commit-and-push with `.claude/` pending (`scanRewrite.mirror`) carries this
  // same question INSIDE the command, after the commit (scripts/check-cloud-mirror.mjs), because read
  // here, before the commit, HEAD is not what the push ships. So C20 stands down for that command only.
  if (
    !scanRewrite?.mirror &&
    GIT_PUSH.test(pushText) &&
    !/--dry-run|--help|(?:^|\s)-h(?:\s|$)/.test(pushText) &&
    !MIRROR_STAND_DOWN.test(cmd) &&
    process.env.PHX_MIRROR_OK !== '1'
  ) {
    let pushRoot = '';
    for (const candidate of [input?.cwd, process.env.CLAUDE_PROJECT_DIR, process.cwd()]) {
      if (!candidate) continue;
      try {
        if (statSync(String(candidate)).isDirectory()) {
          pushRoot = String(candidate);
          break;
        }
      } catch {
        /* not a directory we can see */
      }
    }

    // `scripts/sync-cloud-context.mjs` is what identifies THIS repo — the clause names that command
    // as the fix, so a checkout without it is not a checkout this clause has anything to say about.
    if (pushRoot && existsSync(join(pushRoot, 'scripts', 'sync-cloud-context.mjs'))) {
      let touchesClaude = false;
      try {
        const names = execFileSync('git', ['diff', '--name-only', 'origin/main...HEAD'], {
          cwd: pushRoot,
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'ignore'],
          timeout: 20000,
        });
        touchesClaude = names
          .split(/\r?\n/)
          .some((name) => name.trim().startsWith('.claude/'));
      } catch {
        /* no origin/main, a detached head, a fresh clone: nothing to say, allow */
      }

      if (touchesClaude) {
        let drift = null;
        try {
          // Dynamic, and inside this try, exactly as C13 loads its own module: a missing or broken
          // one allows the push rather than taking the hook down at load, and nothing is parsed on
          // the hot path of an ordinary Bash call.
          const { readMirrorFromRef } = await import(
            new URL('../../scripts/cloud-mirror-source.mjs', import.meta.url).href
          );
          const { cloudMirrorDrift } = await import(
            new URL('../../scripts/cloud-mirror-drift.mjs', import.meta.url).href
          );
          const { resolveMemoryDir } = await import(
            new URL('../../scripts/lib/memory-dir.mjs', import.meta.url).href
          );

          const memoryDir = resolveMemoryDir(pushRoot);
          const live = new Map();
          for (const name of readdirSync(memoryDir)) {
            if (!name.toLowerCase().endsWith('.md') || name.includes('.bak')) continue;
            live.set(name, readFileSync(join(memoryDir, name), 'utf8'));
          }
          // The mirror as the PUSH would ship it. `null` is "could not read", never "current", and
          // this reader hands back the `Map` itself — `readCloudMirror`'s `{files, source}` wrapper
          // is the one that reports which source it used, and taking `.files` off this one silently
          // compares against `undefined`, which reads as EVERY file missing.
          const mirror = readMirrorFromRef({ root: pushRoot, ref: 'HEAD' });
          if (mirror !== null && mirror.size > 0 && live.size > 0) {
            drift = cloudMirrorDrift({ live, mirror });
          }
        } catch {
          drift = null; /* no live memory (a cloud runner), unreadable mirror: allow */
        }

        if (drift && drift.drifted > 0) {
          const some = (list) => list.slice(0, 4).join(', ') + (list.length > 4 ? ', …' : '');
          const detail = [
            drift.missing.length ? `${drift.missing.length} missing (${some(drift.missing)})` : '',
            drift.stale.length ? `${drift.stale.length} stale (${some(drift.stale)})` : '',
            drift.extra.length ? `${drift.extra.length} retired but still shipping (${some(drift.extra)})` : '',
          ]
            .filter(Boolean)
            .join('\n  ');

          deny(
            'C20 — this push touches `.claude/`, and the cloud mirror it would ship has drifted from ' +
              'the laptop\'s live memory, so it is refused.\n\n  ' +
              detail +
              `\n\nOf ${drift.compared} live memory file(s), ${drift.drifted} would reach a cloud ` +
              'session WRONG. The mirror is the whole of the Phoenix memory a cloud session wakes up ' +
              'with — it never sees ~/.claude — and it is only ever as fresh as its last merged ' +
              'refresh, which is why a PR that already touches `.claude/` is the one that carries it.\n\n' +
              'Refresh it into this branch and commit, then push again:\n  ' +
              'node scripts/sync-cloud-context.mjs\n\n' +
              'That also files any new note under its module and rebuilds the notes blocks, which is ' +
              'what keeps the required `validate` job off an orphan.\n\n' +
              'Measured against the mirror in HEAD, not origin/main: this refusal clears as soon as ' +
              'the refresh is committed here.\n\n' +
              'If this `.claude` change has to go out before the refresh, push again as:\n  ' +
              (String(input?.tool_name ?? '').toLowerCase().includes('powershell')
                ? '$env:PHX_MIRROR_OK=1; <the same command>'
                : 'PHX_MIRROR_OK=1 <the same command>'),
          );
        }
      }
    }
  }

  // C11 — `synthetic-journeys` is the production smoke suite, and its cadence is a COST decision
  // that was already taken: it ran hourly until 2026-08-29 (17 runs/day) and was deliberately cut to
  // every three hours (6 runs/day) to save Actions minutes, at the stated price of worst-case
  // detection latency going from ~1h to ~3h. The workflow file carries that reasoning in full.
  //
  // Measured 2026-09-29: it ran 21 times that day — 2 from its schedule and 19 fired BY HAND from
  // sessions. Each run is ~120s, so it bills 3 minutes: the manual ones alone were ~57 billable
  // minutes, roughly three times the whole schedule, quietly undoing the August decision.
  //
  // The existing C9 cannot see this: it counts dispatches PER SESSION and exempts `main` entirely,
  // and these are main dispatches spread across fifteen sessions. So this cap is MACHINE-WIDE and
  // per DAY, like the merge rule above — the same reason, that the volume comes from many windows
  // each behaving reasonably on its own.
  //
  // It caps the MANUAL ones only. The schedule is untouched, and so is any dispatch of any other
  // workflow. `PHX_SMOKE_OK=1 <cmd>` allows one through when production is actually suspect — which
  // is the case the suite exists for, and the case a hard block would break.
  //
  // FAILS OPEN: an unreadable or unwritable state file allows the dispatch.
  const SMOKE_STAND_DOWN =
    /(?:^|[\s;&|(])\s*(?:\$env:)?PHX_SMOKE_OK\s*=\s*['"]?1['"]?(?![\w.])/i;
  const SMOKE_DISPATCH =
    /(?:^|[\n|&;(])\s*(?:[A-Za-z_]\w*=\S+\s+)*gh(?:\.exe)?\s+workflow\s+run\s+\S*synthetic-journeys(?:\.yml)?/i;

  const smokeText = withoutHeredocBodies(cmd);
  if (
    SMOKE_DISPATCH.test(smokeText) &&
    !SMOKE_STAND_DOWN.test(cmd) &&
    process.env.PHX_SMOKE_OK !== '1'
  ) {
    const maxPerDay = Number(process.env.PHX_SMOKE_MAX_PER_DAY ?? 2);
    const smokeHome = process.env.USERPROFILE || process.env.HOME || '';
    const smokeDir = process.env.PHX_SMOKE_STATE_DIR
      ? process.env.PHX_SMOKE_STATE_DIR
      : smokeHome
        ? join(smokeHome, '.claude', 'relay', 'state')
        : '';

    if (smokeDir && Number.isFinite(maxPerDay) && maxPerDay >= 0) {
      const smokeFile = join(smokeDir, 'smoke-dispatch.json');
      const today = new Date().toISOString().slice(0, 10);
      let count = 0;
      try {
        const raw = JSON.parse(readFileSync(smokeFile, 'utf8'));
        if (raw && raw.day === today && Number.isFinite(Number(raw.count))) count = Number(raw.count);
      } catch {
        /* no state yet, or unreadable — today has no dispatches on record */
      }

      if (count >= maxPerDay) {
        deny(
          'C11 — `synthetic-journeys` has already been dispatched by hand ' +
            count +
            ' time' +
            (count === 1 ? '' : 's') +
            ' today, across all sessions on this machine. The cap is ' +
            maxPerDay +
            '.\n\n' +
            'Its cadence is a cost decision already taken: hourly until 2026-08-29 (17 runs/day), cut ' +
            'to every 3 hours (6/day) to save Actions minutes, accepting ~3h worst-case detection ' +
            'latency. Each run bills 3 minutes.\n\n' +
            'Measured 2026-09-29: 21 runs that day — 2 scheduled and 19 by hand, ~57 billable minutes ' +
            'of unplanned spend, about three times the entire schedule.\n\n' +
            'The scheduled runs are untouched and still cover production every 3 hours. If production ' +
            'is actually suspect right now — which is the case this suite exists for — run it again as:' +
            '\n  ' +
            (String(input?.tool_name ?? '').toLowerCase().includes('powershell')
              ? '$env:PHX_SMOKE_OK=1; <the same command>'
              : 'PHX_SMOKE_OK=1 <the same command>'),
        );
      }

      try {
        if (!existsSync(smokeDir)) mkdirSync(smokeDir, { recursive: true });
        writeFileSync(smokeFile, JSON.stringify({ day: today, count: count + 1 }), 'utf8');
      } catch {
        /* cannot record — allow anyway */
      }
    }
  }

  // C10 — a merge costs TWO full CI runs whatever its size: one on the PR, one on `main`. GitHub
  // rounds every JOB up to a whole minute, so a nine-second job bills a minute and a three-file
  // change costs almost exactly what a three-hundred-file change costs.
  //
  // Measured 2026-09-29 on this repository: 110 merges in a single day, 280 ci.yml runs (185
  // pull_request + 95 push), 634 runs across all workflows — and over the preceding week 41% of
  // merges touched 3 files or fewer. The owner's Actions spend that day was $65 by his own reading
  // of the invoice, on a month whose previous record was $300.88. No runner change reaches this:
  // where the jobs execute does not alter how many of them there are, which is why the self-hosted
  // pool was stood down the same evening having carried no CI at all.
  //
  // 🔴 THE RULE IS ABOUT SIZE, NOT TIMING, AND THAT IS THE OWNER'S OWN NARROWING (2026-09-29). A
  // cooldown between merges was built first and he cut it the same evening: merges must go through
  // when they are ready. So nothing here delays a merge, queues one, or counts how many have run —
  // a finished PR of any size merges the moment it is green. The only thing refused is shipping a
  // change too small to have been worth its own two CI runs.
  //
  // 🔴 AN ALREADY-OPEN, ALREADY-GREEN PR GOES STRAIGHT THROUGH — no stand-down, no click (owner,
  // 2026-10-01: "make the merge guard stop blocking an already-green PR"). Until then the only way
  // past this on a small PR was `PHX_MERGE_OK=1`, and the auto-mode classifier refuses THAT as a
  // `[Safety Bypass Flag]` — so the two guards deadlocked and a 3-file PR could not be merged by a
  // session at all. Measured 2026-10-01 on #4988: both refusals fired, the denial then tightened the
  // session's own Bash (a plain `git status` came back `[Auto-Mode Bypass]`), and the owner had to
  // press Squash and merge himself. The clause never meant that: once the PR is green its run is
  // ALREADY PAID, so refusing the merge saves nothing and only risks the work being rebuilt later at
  // the cost of a second PR run. This clause is about what is OPENED.
  //
  // So the size refusal now applies only while the PR is still NOT green — which is exactly when
  // "fold it into a wider branch" is still possible, because the branch has not shipped yet.
  //
  // `CLEAN` alone counts as green: GitHub sets it when the PR is mergeable AND every REQUIRED check
  // has passed. `UNSTABLE` (a non-required check red — `mobile` and `secret-scan` no longer gate
  // here) is deliberately NOT accepted: something is red and deserves a look, and the stand-down
  // still covers it. And if the state cannot be read at all, TODAY'S REFUSAL STANDS rather than
  // failing open — otherwise one `gh` hiccup would retire the clause silently, which is the failure
  // mode a guard cannot report on itself.
  //
  // `PHX_MERGE_OK=1 <cmd>` (`$env:PHX_MERGE_OK=1; <cmd>` in PowerShell) still allows one merge
  // through — for the urgent one-file fix, the locked file, the migration that needs its own
  // approval. That is why this denies rather than blocks outright: a guard with no way past it gets
  // deleted instead of used.
  //
  // FAILS OPEN in every direction: an unreachable `gh`, a PR number it cannot parse, a merge of the
  // CURRENT branch with no number at all — every one of them allows the merge. A guard that blocks
  // a real merge on its own blind spot costs more than the runs it saves.
  const MERGE_STAND_DOWN =
    /(?:^|[\s;&|(])\s*(?:\$env:)?PHX_MERGE_OK\s*=\s*['"]?1['"]?(?![\w.])/i;
  const GH_PR_MERGE =
    /(?:^|[\n|&;(])\s*(?:[A-Za-z_]\w*=\S+\s+)*gh(?:\.exe)?\s+pr\s+merge(?:\s|$)/i;

  /**
   * The repository a `gh pr merge` names with `--repo`/`-R` — `owner/name`, lower-cased — or null
   * when it names none, or names one in a shape gh itself refuses (then it is judged as before).
   * `HOST/OWNER/REPO` and a URL reduce to their last two parts; the last flag wins, as in gh.
   * `-R` is case-sensitive on purpose: `-r` is `--rebase`. Takes the merge's own words.
   */
  const mergeRepoFlag = (words) => {
    let value = null;
    for (let i = 0; i < words.length; i++) {
      const word = words[i];
      if (word === '--repo' || word === '-R') value = words[++i] ?? null;
      else if (word.startsWith('--repo=')) value = word.slice('--repo='.length);
      else if (/^-R./.test(word)) value = word.slice(2).replace(/^=/, '');
    }
    if (!value) return null;
    const parts = value
      .replace(/^[a-z]+:\/\//i, '')
      .replace(/\.git$/i, '')
      .split('/')
      .filter(Boolean);
    if (parts.length < 2 || parts.length > 3) return null;
    return parts.slice(-2).join('/').toLowerCase();
  };

  const mergeText = withoutHeredocBodies(cmd);

  // 🔴 ONE READING OF THE MERGE, FOR EVERY CLAUSE BELOW (23 Dec 2026). `mergeCalls` finds it word by
  // word, wherever it stands in the command, and reads its target from its own words. The older test
  // (`GH_PR_MERGE`) still counts when the word reader sees none — an unbalanced quote earlier in the
  // command swallows the segment — so nothing it caught before is lost. `--help` is read on the merge's
  // own words: `gh pr merge 5 && node x.mjs --help` is a merge.
  const mergeFound = mergeCalls(mergeText);
  if (!mergeFound.some((call) => !call.api) && GH_PR_MERGE.test(mergeText)) {
    const after = mergeText.slice(mergeText.search(/gh(?:\.exe)?\s+pr\s+merge/i));
    const words = shellWords(commandSegments(after)[0] ?? '');
    mergeFound.push({ ...mergeTargetOf(words.slice(3)), words, fed: false, preceded: false });
  }
  const readMerge = (call) => {
    const flagRepo = mergeRepoFlag(call.words);
    const clash = call.urlRepo !== null && flagRepo !== null && flagRepo !== call.urlRepo;
    return {
      prNumber: call.prNumber,
      namedRepo: call.urlRepo ?? flagRepo,
      named: call.named,
      // No PR named after other commands, or with its arguments on stdin: the PR it merges is not the
      // one this folder's branch answers for now.
      blind: call.prNumber === null && !call.unresolved && (call.fed || call.preceded),
      unresolved: call.unresolved || clash || (call.prNumber === null && (call.fed || call.preceded)),
    };
  };
  const apiMerge = mergeFound.some((call) => call.api);
  const mergesRead = mergeFound.filter((call) => !call.api && !call.help).map(readMerge);
  const merge = mergesRead[0] ?? null;
  const severalMerges = mergesRead.some(
    (other) => other.prNumber !== merge.prNumber || other.namedRepo !== merge.namedRepo || other.unresolved !== merge.unresolved,
  );

  // 🔴 EACH GITHUB QUESTION A MERGE RAISES IS ASKED ONCE, AND THEY ARE ASKED TOGETHER (2026-11-13, the
  // owner's "make the Phoenix merge check read GitHub in parallel, one PR"). C21, C13 and C10 asked
  // about nine questions one after another, 1.3–2 s each on this laptop: one merge profiled at 17.0 s
  // in this hook, and merges were 49 of the ~60 Bash hook runs over 3 s in the 50 newest sessions. Twice
  // that day one read in the chain stalled past its 20 s timeout and C21 refused a green merge.
  //
  // Every question still goes out with EXACTLY the arguments it always had — the `gh` stubs in
  // tests/merge-checks-guard.test.ts and tests/merge-cooldown-guard.test.ts answer by argument — but
  // through `ghRead`, which starts it at once and gives every clause asking the same thing the same
  // answer. The reads a clause will certainly make are started before C21 (the prefetch below), so
  // C13's and C10's are back by the time C21 has its verdict. A read nobody ends up using is never
  // looked at, and this hook ends in process.exit, so one still in flight holds nothing up. C10's one
  // retry after UNKNOWN goes through `ghFresh` on purpose: a remembered answer would defeat it.
  const ghCwd = input?.cwd && existsSync(String(input.cwd)) ? String(input.cwd) : process.cwd();
  // 🔴 A PR'S FILE LIST IS LONGER THAN NODE'S DEFAULT 1 MB OF STDOUT. `pulls/<n>/files` carries every
  // file's patch: PR 699 (109 files) answered 1,089,812 bytes, `exec` stopped at 1,048,576 with "stdout
  // maxBuffer length exceeded", and C22 refused a merge whose migration WAS on production (23 Nov
  // 2026). Every read here holds this much; the hand script's reader names the same figure.
  const GH_READ_MAX_BYTES = 64 * 1024 * 1024;
  const ghFresh = (args) =>
    new Promise((resolve, reject) => {
      const options = { cwd: ghCwd, encoding: 'utf8', timeout: 20000, windowsHide: true, maxBuffer: GH_READ_MAX_BYTES };
      const done = (err, out) => (err ? reject(err) : resolve(String(out)));
      // On Windows a PATH lookup without a shell resolves .exe but NOT .cmd, and gh ships both, so it
      // goes through cmd.exe. `exec` of the joined line is what `execFile(…, { shell: true })` ran —
      // the same unescaped concatenation — without node's DEP0190 warning on the hook's stderr. Every
      // argument is fixed text, PR digits, a sha or a repository name checked against SAFE_REPO.
      const child =
        process.platform === 'win32' ? exec(['gh', ...args].join(' '), options, done) : execFile('gh', args, options, done);
      child.stdin?.end();
    });
  const ghReads = new Map();
  const ghRead = (args) => {
    const key = JSON.stringify(args);
    if (!ghReads.has(key)) {
      const read = ghFresh(args);
      read.catch(() => {}); // a prefetched read nobody awaits must not end the hook as an unhandled rejection
      ghReads.set(key, read);
    }
    return ghReads.get(key);
  };
  const SAFE_REPO = /^[\w.-]+\/[\w.-]+$/;
  // Speculative: every PR here targets `main`. C21 asks for its PR's real base and gets this same read
  // when the base is `main`; C10 always asks for `main`.
  const protectionRead = (repo, base = 'main') =>
    ghRead(['api', `repos/${repo}/branches/${base}/protection/required_status_checks`, '--jq', '.contexts']);

  // C21 — a merge of a PR whose checks are RED, STILL RUNNING or NOT REPORTED on its head commit is
  // refused (2026-11-04, the owner's "make all the CI safe and fast in all repos, all sessions").
  //
  // 🔴 GITHUB NO LONGER REFUSES THAT MERGE FOR US. The repository moved to a personal account on the
  // free plan, where a private repository's `branches/main/protection` answers 403 — the required
  // checks are not enforced at merge, so `gh pr merge` goes through on a red PR. The release gate
  // still holds production on a red `main`, but it holds every LATER merge behind it too, and says
  // nothing (docs/deployment.md, "The release gate"). Nothing else here refused it: C10 asks about
  // size and C13 about roll-ups, and both stand down on PHX_MERGE_OK.
  //
  // It runs BEFORE them, and its own stand-down is a different word on purpose: PHX_MERGE_OK says
  // "this small PR may ship alone", which is not "this red PR may ship". `PHX_RED_MERGE_OK=1` is for
  // the owner's own words only — a red merge is his decision, never a session's.
  //
  // The names come from live protection when it answers, else AGENTS.md §2's declaration — never a
  // third copy (scripts/merge-checks-verdict.mjs). Another repository with no readable protection is
  // held to "nothing failing, nothing running"; one with no CI at all goes through.
  //
  // 🔴 IT FAILS CLOSED, UNLIKE C10 AND C13. Those save CI minutes, so a blind spot costs less than a
  // blocked merge. This one is the only thing between a red PR and `main`, so a check it cannot read
  // is a merge it cannot vouch for — and `gh pr merge` needs the same network the reads do.
  const RED_MERGE_STAND_DOWN =
    /(?:^|[\s;&|(])\s*(?:\$env:)?PHX_RED_MERGE_OK\s*=\s*['"]?1['"]?(?![\w.])/i;

  // C22's stand-down, declared here because the prefetch reads it too (its own copy had lost its backslashes).
  const MIGRATION_MERGE_STAND_DOWN =
    /(?:^|[\s;&|(])\s*(?:\$env:)?PHX_MIGRATION_MERGE_OK\s*=\s*['"]?1['"]?(?![\w.])/i;
  const redMergeStoodDown = RED_MERGE_STAND_DOWN.test(cmd) || process.env.PHX_RED_MERGE_OK === '1';
  const migrationMergeStoodDown = MIGRATION_MERGE_STAND_DOWN.test(cmd) || process.env.PHX_MIGRATION_MERGE_OK === '1';

  // 🔴 A MERGE THESE CLAUSES CANNOT PIN TO ONE PR IS REFUSED, NEVER JUDGED ON ANOTHER PR'S CHECKS
  // (23 Dec 2026). A merge through `gh api` is read by none of them. A branch name or a variable is not
  // a number they can ask GitHub about; until this date such a merge was judged on the current branch's
  // own PR, so a red PR merged on a green one's checks. Two merges in one command were judged on the first.
  if (apiMerge) {
    deny(
      'C21 — this command merges a PR through `gh api`, which none of the merge checks read: red or ' +
        'running checks (C21), a migration production does not have (C22), an open roll-up (C13).\n\n' +
        'Merge it with `gh pr merge <number> --squash`, as its own command.',
    );
  }
  if (merge && (merge.unresolved || severalMerges) && !(redMergeStoodDown && migrationMergeStoodDown)) {
    const why = severalMerges
      ? 'it merges more than one PR'
      : merge.blind
        ? 'it names no PR and runs other commands first, so the branch it merges may not be the one this folder is on now'
        : `it names its PR as \`${String(merge.named).slice(0, 80)}\`, not as a number`;
    deny(
      `C21 — the merge checks cannot tell which PR this command merges: ${why}. It is refused rather ` +
        'than judged on another PR’s checks.\n\n' +
        'Run the merge as one command that names one PR by its number: `gh pr merge <number> --squash` ' +
        '(add `--repo <owner>/<name>` for another repository).',
    );
  }

  // The prefetch: the same conditions and the same parse each clause below applies to itself, so it
  // starts exactly the reads those clauses are about to make, and nothing for a merge they stand aside on.
  if (merge) {
    const { prNumber, namedRepo } = merge;
    const phoenixNamed = namedRepo === PHOENIX_REPO.toLowerCase();
    if (!redMergeStoodDown) {
      if (namedRepo === null) ghRead(['repo', 'view', '--json', 'nameWithOwner', '--jq', '.nameWithOwner']);
      else {
        const repoArg = phoenixNamed ? PHOENIX_REPO : namedRepo;
        if (SAFE_REPO.test(repoArg)) {
          ghRead(['pr', 'view', ...(prNumber ? [prNumber] : []), '--json', 'headRefOid,baseRefName', '--repo', repoArg]);
          protectionRead(repoArg);
        }
      }
    }
    // C22's file list, for a numbered Phoenix merge it is about to judge.
    if (prNumber && (namedRepo === null || phoenixNamed) && !migrationMergeStoodDown) {
      ghRead(['api', `repos/${PHOENIX_REPO}/pulls/${prNumber}/files?per_page=100`, '--paginate', '--jq', '.[]']);
    }
    const minFiles = Number(process.env.PHX_MERGE_MIN_FILES ?? 4);
    if (
      !MERGE_STAND_DOWN.test(cmd) &&
      process.env.PHX_MERGE_OK !== '1' &&
      Number.isFinite(minFiles) &&
      minFiles > 0 &&
      prNumber &&
      (namedRepo === null || phoenixNamed)
    ) {
      const repoArgs = namedRepo === null ? [] : ['--repo', PHOENIX_REPO];
      ghRead(['pr', 'list', '--state', 'open', '--limit', '50', '--json', 'number,headRefName,headRefOid,body', ...repoArgs]);
      ghRead(['pr', 'view', prNumber, '--json', 'changedFiles', '--jq', '.changedFiles', ...repoArgs]);
      ghRead(['pr', 'view', prNumber, '--json', 'state,mergeStateStatus', ...repoArgs]);
    }
  }

  if (merge && !redMergeStoodDown) {
    const { prNumber, namedRepo } = merge;
    // No `--jq` carrying spaces or quotes: on Windows `shell: true` hands gh its arguments unescaped
    // (see C10's `readMergeState`). Every argument is fixed text or a value checked below.
    // Not `async`: the in-process contract (tests/hook-dispatch.test.ts) refuses a module-level call to
    // a local async function that is not awaited on the spot, and C21 starts its reads before it awaits
    // them. Every one of them is awaited before the verdict below.
    const gh = (args) => ghRead(args).then((out) => out.trim());
    const standDown = String(input?.tool_name ?? '').toLowerCase().includes('powershell')
      ? '$env:PHX_RED_MERGE_OK=1; <the same command>'
      : 'PHX_RED_MERGE_OK=1 <the same command>';
    const target = prNumber ? `PR #${prNumber}` : 'this branch’s PR';

    let repo = null;
    let verdict = null;
    let unreadable = '';
    try {
      repo = namedRepo ?? (await gh(['repo', 'view', '--json', 'nameWithOwner', '--jq', '.nameWithOwner'])).toLowerCase();
      const isPhoenix = repo === PHOENIX_REPO.toLowerCase();
      const repoArg = isPhoenix ? PHOENIX_REPO : repo;
      if (!SAFE_REPO.test(repoArg)) throw new Error(`a repository name this guard will not pass to gh: ${repoArg}`);
      const prRead = gh(['pr', 'view', ...(prNumber ? [prNumber] : []), '--json', 'headRefOid,baseRefName', '--repo', repoArg]);
      protectionRead(repoArg); // with the PR read, not after it — the prefetch already did when --repo was named
      const pr = JSON.parse((await prRead) || '{}');
      const sha = String(pr.headRefOid ?? '');
      const base = String(pr.baseRefName ?? '');
      if (!/^[0-9a-f]{40}$/i.test(sha)) throw new Error('no head commit came back for the PR');

      // The two head-commit reads and the protection read together. Either head-commit read failing
      // rejects the whole wait, and the catch below refuses the merge exactly as one failing did alone.
      const [contextsOut, runsOut, statusesOut] = await Promise.all([
        /^[\w./-]+$/.test(base) ? protectionRead(repoArg, base).catch(() => null) : null,
        gh(['api', `repos/${repoArg}/commits/${sha}/check-runs?per_page=100`, '--jq', '.check_runs']),
        gh(['api', `repos/${repoArg}/commits/${sha}/status`, '--jq', '.statuses']),
      ]);

      let required = null;
      if (contextsOut !== null) {
        try {
          const contexts = JSON.parse(contextsOut.trim() || '[]');
          if (Array.isArray(contexts) && contexts.length > 0) required = contexts.map(String);
        } catch {
          // 403 on the free plan, 404 when unprotected — the declaration below answers instead.
        }
      }
      if (!required && isPhoenix) {
        const declared = declaredRequiredChecks(readFileSync(new URL('../../AGENTS.md', import.meta.url), 'utf8'));
        if (Array.isArray(declared.names) && declared.names.length > 0) required = declared.names;
      }

      const runs = JSON.parse(runsOut || '[]');
      const statuses = JSON.parse(statusesOut || '[]');
      const { mergeChecksVerdict } = await import(
        new URL('../../scripts/merge-checks-verdict.mjs', import.meta.url).href
      );
      verdict = mergeChecksVerdict({ required, runs, statuses });
    } catch (e) {
      if (e?.[Symbol.for('phx.hook-exit')]) throw e;
      unreadable = String(e?.message ?? e).split('\n')[0].slice(0, 200);
    }

    if (!verdict) {
      deny(
        `C21 — could not read the checks on ${target}${repo ? ` in ${repo}` : ''}, so this merge is refused ` +
          `rather than waved through (${unreadable || 'no answer from gh'}).\n\n` +
          'GitHub does not enforce the required checks on this plan, so this read is the only thing ' +
          'between a red PR and main. Run the same merge again in a moment; if it keeps failing, read ' +
          `the checks yourself with \`gh pr checks ${prNumber ?? ''}\`.\n\n` +
          `Only if the owner said in his own words to merge it anyway: ${standDown}`,
      );
    }
    if (!verdict.ok) {
      const { describeVerdict } = await import(new URL('../../scripts/merge-checks-verdict.mjs', import.meta.url).href);
      deny(
        `C21 — ${target}${repo ? ` in ${repo}` : ''} is not green on its head commit: ${describeVerdict(verdict)}. ` +
          `Judged on ${verdict.judged}.\n\n` +
          '🔴 GITHUB WOULD LET THIS MERGE THROUGH — this plan does not enforce the required checks, so ' +
          'a red merge lands on main, the release gate then holds production, and every merge after it ' +
          'is held too, without a word.\n\n' +
          'Still running: run the merge once the PR is green (start `node scripts/remote-check.mjs all` ' +
          'in the BACKGROUND and act on its notification — never poll). Red: fix it on the branch and ' +
          'push; the merge goes through once it passes.\n\n' +
          `Only if the owner said in his own words to merge it red: ${standDown}`,
      );
    }
  }

  // C22 — a merge of a Phoenix PR whose migration is NOT ON PRODUCTION is refused (2026-11-21, the
  // owner's "Build the guard").
  //
  // 🔴 A MERGE SHIPS THE CODE AND APPLIES NO MIGRATION (AGENTS.md §2.3). On 19 Nov 2026 four PRs moved
  // money steps into single database functions and merged with those functions on staging only; the
  // live code then called functions production did not have, and on 21 Nov the owner's bulk approval
  // of outstation claims failed for seven people with PGRST202. The nightly drift check gives a merged
  // migration 48 hours on purpose, so it spoke only that afternoon. This clause moves the check to the
  // one moment it cannot wait: every `supabase/migrations/*.sql` the PR adds or changes must be in
  // production's ledger (the drift check's own match), or carry an `ACKNOWLEDGED_EXCEPTIONS` entry in
  // the PR head — the evidenced entry `scripts/apply-sql-file.mjs` ends in. scripts/migration-merge-gate.mjs.
  //
  // Phoenix only: another repository has no such ledger. A PR with no migration costs one read.
  //
  // 🔴 IT FAILS CLOSED, LIKE C21. A ledger it cannot read (no production credentials in this checkout,
  // a URL that is not production's ref, a network failure) is a merge it cannot vouch for. Its own
  // stand-down is a different word from C21's and C10's on purpose: `PHX_MIGRATION_MERGE_OK=1` says
  // "ship this code before its database change", which is the owner's decision alone.
  if (merge && !migrationMergeStoodDown) {
    let prNumber = merge.prNumber;
    const namedRepo = merge.namedRepo;
    const gh = (args) => ghRead(args).then((out) => out.trim());
    const standDown = String(input?.tool_name ?? '').toLowerCase().includes('powershell')
      ? '$env:PHX_MIGRATION_MERGE_OK=1; <the same command>'
      : 'PHX_MIGRATION_MERGE_OK=1 <the same command>';
    const target = () => (prNumber ? `PR #${prNumber}` : 'this branch’s PR');

    let verdict = null;
    let unreadable = '';
    let gate = null;
    let judged = true;
    try {
      const repo =
        namedRepo ?? (await gh(['repo', 'view', '--json', 'nameWithOwner', '--jq', '.nameWithOwner'])).toLowerCase();
      if (repo !== PHOENIX_REPO.toLowerCase()) judged = false;
      else {
        if (!prNumber) {
          const n = await gh(['pr', 'view', '--json', 'number', '--jq', '.number', '--repo', PHOENIX_REPO]);
          if (!/^\d{1,7}$/.test(n)) throw new Error('no PR number came back for this branch');
          prNumber = n;
        }
        gate = await import(new URL('../../scripts/migration-merge-gate.mjs', import.meta.url).href);
        const filesOut = await gh(['api', `repos/${PHOENIX_REPO}/pulls/${prNumber}/files?per_page=100`, '--paginate', '--jq', '.[]']);
        const files = filesOut
          .split('\n')
          .filter((line) => line.trim())
          .map((line) => JSON.parse(line));
        // 🔴 A listing that ends on a FULL page may be one `--paginate` cut short (it can stop after a page
        // and say nothing), and migrations sort near the end of the list: confirm it against the PR's own
        // file count before "no migration" is believed. A mismatch is "cannot tell", which refuses.
        if (gate.fileListNeedsCount(files.length)) {
          const changed = Number(await gh(['api', `repos/${PHOENIX_REPO}/pulls/${prNumber}`, '--jq', '.changed_files']));
          if (changed !== files.length) throw new Error(`the PR’s file list came back as ${files.length} of its ${changed} files`);
        }
        const migrations = gate.prMigrationFiles(files);
        if (migrations.length === 0) judged = false;
        else {
          // The ledger first; the PR head's exception list only for a file the ledger does not record
          // (the apply-sql-file route). A ledger that cannot be read only matters for a file the head
          // does not acknowledge either, so its failure is held, not thrown.
          const { ledger, error } = await gate.readProductionLedger().then(
            (read) => ({ ledger: read, error: '' }),
            (e) => ({ ledger: null, error: String(e?.message ?? e).split('\n')[0] }),
          );
          const isRecorded = ledger ? await gate.loadIsRecorded() : () => false;
          let acknowledged = new Set();
          if (migrations.some((m) => !isRecorded(m, ledger))) {
            const pr = JSON.parse(
              (await gh(['pr', 'view', prNumber, '--json', 'headRefOid,baseRefName', '--repo', PHOENIX_REPO])) || '{}',
            );
            const sha = String(pr.headRefOid ?? '');
            if (!/^[0-9a-f]{40}$/i.test(sha)) throw new Error('no head commit came back for the PR');
            const content = await gh([
              'api',
              `repos/${PHOENIX_REPO}/contents/scripts/lib/migration-inventory.ts?ref=${sha}`,
              '--jq',
              '.content',
            ]);
            acknowledged = gate.acknowledgedExceptions(gate.decodeContents(content));
            if (!acknowledged) throw new Error('the PR head’s ACKNOWLEDGED_EXCEPTIONS list could not be parsed');
          }
          verdict = gate.migrationMergeVerdict({ migrations, acknowledged, ledger, isRecorded });
          if (!verdict.ok && !ledger) {
            verdict = null;
            throw new Error(`production’s migration ledger could not be read: ${error}`);
          }
        }
      }
    } catch (e) {
      if (e?.[Symbol.for('phx.hook-exit')]) throw e;
      unreadable = String(e?.message ?? e).split('\n')[0].slice(0, 300);
    }

    if (judged && !verdict) {
      deny(
        `C22 — could not tell whether ${target()}'s migrations are on production, so this merge is ` +
          `refused rather than waved through (${unreadable || 'no answer'}).\n\n` +
          'A merge ships the code within minutes and applies no migration; code that calls a function ' +
          'production does not have fails for everyone who reaches it (21 Nov 2026: seven outstation ' +
          'approvals, PGRST202). Run the merge again in a moment, from a checkout with `.env.local`; or ' +
          `check by hand: \`node scripts/migration-merge-gate.mjs ${prNumber ?? '<pr>'}\`.\n\n` +
          `Only if the owner said in his own words to merge it anyway: ${standDown}`,
      );
    }
    if (judged && verdict && !verdict.ok) {
      deny(
        `C22 — ${target()} carries a migration production does not have — ${gate.describeMigrationVerdict(verdict)}.\n\n` +
          '🔴 A MERGE SHIPS THIS CODE TO PRODUCTION WITHIN MINUTES AND APPLIES NO MIGRATION, so the live ' +
          'app would call what the database does not have (21 Nov 2026: four 19 Nov money functions ' +
          'missing for two days; seven outstation approvals failed with PGRST202).\n\n' +
          'Apply it to production first (the new-migration skill: apply_migration, or ' +
          '`scripts/apply-sql-file.mjs` when the MCP declines it — that route writes no ledger row, so ' +
          'add its evidenced ACKNOWLEDGED_EXCEPTIONS entry on the branch and push). The merge goes ' +
          'through once the ledger or the head names every file.\n\n' +
          `Only if the owner said in his own words to merge it before its migration: ${standDown}`,
      );
    }
  }

  if (merge && !MERGE_STAND_DOWN.test(cmd) && process.env.PHX_MERGE_OK !== '1') {
    const minFiles = Number(process.env.PHX_MERGE_MIN_FILES ?? 4);

    if (Number.isFinite(minFiles) && minFiles > 0) {
      // The number the merge's own words name — `gh pr merge 4790 --squash` and
      // `gh pr merge --squash 4790` both land on 4790, and a merge of the CURRENT branch (no
      // number at all) is allowed rather than guessed at.
      const prNumber = merge.prNumber;
      // 🔴 C10 AND C13 ARE PHOENIX'S OWN CI-COST RULES, SO THEY JUDGE PHOENIX'S PRs AND NO OTHER.
      // Until 2026-10-27 both took the bare number and asked `gh pr view <N>` from the session's
      // folder — this repository — so `gh pr merge 50 --repo <owner>/phoenix-next` was judged
      // as PHOENIX's PR #50: its size, its checks, its roll-ups. Seen that day merging phoenix-next
      // 49, sato-anti-infective-app 6 and FTP-Portal 157. A `--repo`/`-R` naming any other
      // repository now steps both clauses aside; naming Phoenix itself keeps them judging, and their
      // own `gh` calls then carry `--repo` too, so the answer is Phoenix's PR even from a session
      // sitting in another repository's folder. The constant, never the typed value, is what is
      // passed on: on Windows `shell: true` hands gh its arguments unescaped.
      // `--auto` is not this clause's business — settings.json's deny refuses it for every repo.
      const namedRepo = merge.namedRepo;
      const otherRepo = namedRepo !== null && namedRepo !== PHOENIX_REPO.toLowerCase();
      const repoArgs = namedRepo === null ? [] : ['--repo', PHOENIX_REPO];
      if (prNumber && !otherRepo) {
        // C13 — merging a PR that is a MEMBER of an open roll-up is what destroys the roll-up. It
        // runs BEFORE C10's size check because it is the more fundamental refusal: a member is the
        // wrong thing to merge at any size, and C10 would wave through a six-file member.
        //
        // 🔴 IT IS A CLAUSE RATHER THAN A NOTE BECAUSE THE NOTE DID NOT HOLD. AGENTS.md has said
        // "check `gh pr list` for an open `codex/rollup-*` before merging anything small" since
        // 2026-09-30, and the window has been lost at least four times anyway — three members that
        // day (one roll-up lost both of its own within ninety seconds of being commented on), #5092
        // merged eighteen seconds after its roll-up opened, and #5100 merged a minute and fifty-four
        // seconds before the roll-up built to carry it. Every session had the rule loaded. The reason
        // is structural and the rule says it itself: *a comment on a PR is not enforcement*, because
        // the session pressing merge is reading the PR it was told to merge, not the roll-up that
        // quietly became its owner a minute ago.
        //
        // NOTHING EXTRA IS MARKED. The roll-up's own body already lists its members in the fixed
        // shape `rollupMembers()` parses — it is written by `--apply` and by nothing else. A label, a
        // draft flip or a registry file would be a second source of truth free to drift out of step
        // with the body; this one cannot drift, because it IS the body.
        //
        // FAILS OPEN in every direction: `gh` missing or offline, a body it cannot parse, the
        // scripts absent (the hook is copied into worktrees, the modules travel with them) — all
        // allow. A roll-up saves about 28 billable minutes; blocking a real merge on this hook's own
        // blind spot costs more than that. An UNREADABLE roll-up body warns and allows too, which is
        // deliberately the opposite of `overlappingRollup`'s stance on the same input: refusing to
        // BUILD over an unreadable body delays one roll-up, while refusing to MERGE on one would
        // block every merge in the repository until that PR is closed.
        try {
          const ghJson = await ghRead(
            ['pr', 'list', '--state', 'open', '--limit', '50', '--json', 'number,headRefName,headRefOid,body', ...repoArgs],
          );
          // Dynamic, and inside this try, so a missing or broken module allows the merge instead of
          // taking the hook down at load. The outer top-level try would catch it either way; this
          // keeps the failure local to C13.
          const dupUrl = new URL('../../scripts/rollup-duplicate-guard.mjs', import.meta.url).href;
          const guardUrl = new URL('../../scripts/rollup-member-guard.mjs', import.meta.url).href;
          const { isRollupBranch, rollupMemberHeads, rollupMembers } = await import(dupUrl);
          const { rollupHolding, rollupMemberDenial, rollupStaleDenial, staleRollupMembers, unreadableRollups } =
            await import(guardUrl);

          const openPrs = JSON.parse(String(ghJson));
          const rollups = openPrs
            .filter((p) => isRollupBranch(p.headRefName))
            .map((p) => ({ number: p.number, headRefName: p.headRefName, body: p.body, members: rollupMembers(p.body) }));

          const holding = rollupHolding({ merging: Number(prNumber), rollups });
          if (holding) deny(rollupMemberDenial({ merging: prNumber, rollup: holding }));

          // 🔴 MERGING THE ROLL-UP ITSELF IS CORRECT — UNLESS IT NOW CARRIES A COMMIT ITS AUTHOR HAS
          // REPLACED. `--apply` re-reads every member's head right before merging it into the branch
          // and skips one that moved, then stops looking; the owner's approval arrives minutes later.
          // On 2026-10-02 that gap was eighteen minutes: #5191 was built from #5188's `4df18d572`,
          // its session pushed the real fix four minutes later, and the roll-up shipped the broken
          // commit — leaving #5188 CONFLICTING against the squash of its own first commit, which
          // earns NO CI run at all. The carried sha now travels in the body, so this is a comparison
          // rather than a guess, against the same snapshot the member list came from.
          //
          // FAILS OPEN like the rest of C13: a member missing from the open list (merged, closed, or
          // past the 50-PR limit) and a body with no recorded sha both read UNKNOWN and allow.
          const target = rollups.find((r) => Number(r.number) === Number(prNumber));
          if (target) {
            const recorded = rollupMemberHeads(target.body);
            if (recorded.length > 0) {
              const heads = new Map(openPrs.map((p) => [Number(p.number), p.headRefOid ?? null]));
              const live = recorded.map((m) => ({ number: m.number, headRefOid: heads.get(Number(m.number)) ?? null }));
              const { moved } = staleRollupMembers({ recorded, live });
              if (moved.length > 0) deny(rollupStaleDenial({ rollup: target, moved }));
            }
          }

          for (const r of unreadableRollups(rollups)) {
            process.stderr.write(
              `[bash-guard] C13: roll-up #${r.number} lists no members its body can be parsed for — ` +
                'allowing this merge rather than blocking every merge in the repo on one unreadable ' +
                'body. Check it by hand if you built it.\n',
            );
          }
        } catch (e) {
          if (e?.[Symbol.for('phx.hook-exit')]) throw e; // a deny above ended this hook (hook-dispatch.mjs)
          // Unreachable gh, unparseable JSON, modules absent — allow. Never block on a blind spot.
        }

        let changedFiles = null;
        try {
          // Every argument here is fixed text or the digits the regex above extracted, so there is
          // nothing for the Windows shell `ghRead` goes through to re-interpret.
          const out = await ghRead(['pr', 'view', prNumber, '--json', 'changedFiles', '--jq', '.changedFiles', ...repoArgs]);
          const n = Number(String(out).trim());
          if (Number.isFinite(n) && n > 0) changedFiles = n;
        } catch {
          // gh missing, offline, or the PR not readable — allow. Never block on our own blind spot.
        }
        // Asked ONLY when the size check is about to refuse, in a call of its own that never
        // mentions `changedFiles` — so a stub that answers the size question and nothing else leaves
        // this unanswerable, and the refusal below stands exactly as it did before.
        // 🔴 NO `--jq` HERE, DELIBERATELY. `shell: true` on Windows concatenates the arguments
        // UNESCAPED (node's own DEP0190), so a jq expression like `.state + "/" + .mergeStateStatus`
        // reaches gh as three stray positional arguments and the call exits 1 — every time, on this
        // machine. That failure is indistinguishable from "cannot read", so the exemption would have
        // refused every green PR while looking like it worked. The raw JSON needs no quoting.
        // `fresh` is the retry after UNKNOWN: it must ask GitHub again, never the remembered answer.
        const readMergeState = async (fresh = false) => {
          const args = ['pr', 'view', prNumber, '--json', 'state,mergeStateStatus', ...repoArgs];
          const out = await (fresh ? ghFresh(args) : ghRead(args));
          const parsed = JSON.parse(String(out).trim() || '{}');
          return (
            String(parsed.state ?? '').toUpperCase() + '/' + String(parsed.mergeStateStatus ?? '').toUpperCase()
          );
        };

        // 🔴 THE REQUIRED CHECKS ON THE HEAD COMMIT, WHICH IS WHAT THE CLAUSE ACTUALLY ASKS ABOUT.
        // `mergeStateStatus` conflates two different facts — "every required check passed" and
        // "GitHub has finished recomputing mergeability" — and only the first one decides whether
        // this PR's run is already paid. Measured 2026-10-01: twelve merges landed on `main` inside
        // 45 minutes, and `UNKNOWN` was the NORMAL reading for minutes at a time while
        // `gh pr checks` showed both contexts `pass`. So this asks branch protection for the
        // required context names and reads those check-runs on the head sha, exactly as a session
        // does by hand. Unreadable in any part → `null`, and the caller keeps the refusal.
        const requiredChecksGreen = async () => {
          const gh = (args) => ghRead(args).then((out) => String(out).trim());
          try {
            const repo =
              repoArgs.length > 0 ? PHOENIX_REPO : await gh(['repo', 'view', '--json', 'nameWithOwner', '--jq', '.nameWithOwner']);
            if (!repo) return null;
            // The head sha is asked alongside protection rather than after it; neither needs the other.
            const shaRead = gh(['pr', 'view', prNumber, '--json', 'headRefOid', '--jq', '.headRefOid', ...repoArgs]);
            shaRead.catch(() => {}); // awaited below only when the contexts are known
            let contexts = [];
            try {
              contexts = JSON.parse(String(await protectionRead(repo)).trim() || '[]');
            } catch {
              contexts = [];
            }
            // 🔴 Protection answers 403 on the free plan (2026-11-04), which left this returning null
            // on every PR and the green pass-through dead. AGENTS.md §2's declaration answers instead
            // — the same fallback C21 uses (scripts/merge-checks-verdict.mjs).
            if (!Array.isArray(contexts) || contexts.length === 0) {
              contexts = declaredRequiredChecks(readFileSync(new URL('../../AGENTS.md', import.meta.url), 'utf8')).names ?? [];
            }
            if (!Array.isArray(contexts) || contexts.length === 0) return null;
            const sha = await shaRead;
            if (!sha) return null;
            const runs = JSON.parse(
              (await gh(['api', `repos/${repo}/commits/${sha}/check-runs?per_page=100`, '--jq', '.check_runs'])) || '[]',
            );
            if (!Array.isArray(runs)) return null;
            for (const name of contexts) {
              // Last run wins: a re-run leaves the earlier attempt in the list.
              const mine = runs.filter((r) => r && r.name === name);
              const last = mine.length > 0 ? mine[mine.length - 1] : null;
              if (!last) return null;
              if (last.status !== 'completed') return false;
              if (last.conclusion !== 'success') return false;
            }
            return true;
          } catch {
            return null;
          }
        };

        // What alreadyGreen saw, kept for the refusal: it must say WHICH not-green this is. On
        // 2026-11-17 it told a session "THIS PR IS NOT GREEN YET" about #473, whose `validate` and
        // `checks` had both passed — GitHub read it UNSTABLE because a CodeQL scan that is not
        // required was still running. The owner pasted that refusal back.
        const seen = { state: null, required: null };
        const alreadyGreen = async () => {
          try {
            let state = await readMergeState();
            // GitHub computes mergeability lazily and answers UNKNOWN until it has — which is the
            // normal reading for a minute or two after `main` moves, i.e. exactly when a session is
            // merging. Without this retry a green PR is refused for a reason that is about GitHub's
            // bookkeeping and nothing else. One retry, once, so the hook stays fast.
            if (state === 'OPEN/UNKNOWN') {
              await new Promise((resolve) => setTimeout(resolve, 1500));
              state = await readMergeState(true);
            }
            // 🔴 `BLOCKED` IS THE SAME STALE READING AS `UNKNOWN`, AND IT IS THE ONE THAT BIT.
            // This asked the checks only when GitHub said UNKNOWN, on the theory that BLOCKED means
            // "a required check has not passed". It does not always: BLOCKED is also the value
            // GitHub is still HOLDING from before the checks finished, and it clears a beat later.
            // Measured 2026-10-02 on #5125 — `validate` and `checks` both `completed/success` on
            // head `737ed27ba`, read by hand seconds earlier, and C10 refused the merge anyway from
            // a cwd where every one of these calls works. The owner had approved that merge, and
            // the stand-down the refusal then points at is what the classifier refuses as a
            // [Safety Bypass Flag] — the same deadlock the 2026-10-01 exemption was built to end.
            //
            // So the two STALE readings — `UNKNOWN` and `BLOCKED` — both ask the head commit's own
            // required check-runs, which is what this clause is actually about and what a session
            // reads by hand. Only a definite `true` promotes it; `false` and `null` both keep the
            // refusal, so an unreachable API cannot retire the clause, and the PR must be OPEN,
            // because "its run is already paid" is a statement about an open PR.
            //
            // 🔴 `UNSTABLE` IS DELIBERATELY NOT IN THAT SET, and widening this to "any OPEN state
            // that is not CLEAN" would have overturned that silently. UNSTABLE means mergeable with
            // the required checks green and a NON-required one red — `mobile` and `secret-scan`
            // stopped gating here on 2026-09-29 — and it is refused on purpose: something is red and
            // deserves a look. Its shim case only keeps passing today because the check-runs read
            // `absent` there, so the policy lived in the clause's shape rather than in an assertion.
            // It now lives in both.
            //
            // The one thing this does not see is a protection rule that is not a status check — a
            // required review, say. `requiredChecksGreen` asks `required_status_checks` and nothing
            // else, so such a PR would reach `gh pr merge` instead of being refused here. That is
            // safe: GitHub itself refuses that merge. This clause exists to save CI minutes, not to
            // re-implement branch protection.
            seen.state = state;
            if (state === 'OPEN/UNKNOWN' || state === 'OPEN/BLOCKED') {
              seen.required = await requiredChecksGreen();
              if (seen.required === true) return true;
            }
            return state === 'OPEN/CLEAN';
          } catch {
            // Unreadable: keep the refusal. The stand-down is the way past a blind spot here,
            // because failing open would retire the clause on any transient gh error.
            return false;
          }
        };

        if (changedFiles !== null && changedFiles < minFiles && !(await alreadyGreen())) {
          const unstable = seen.state === 'OPEN/UNSTABLE';
          const why = unstable
            ? '🔴 THE REQUIRED CHECKS PASSED, BUT GITHUB READS THIS PR UNSTABLE — a check that is NOT ' +
              'required is red or still running (often a CodeQL `Analyze` scan). That is the only reason ' +
              'you are reading this. Run `gh pr checks ' + prNumber + '`: if that check is still running, ' +
              'wait for it — the merge goes straight through the moment it finishes green, with no ' +
              'stand-down; if it failed, read it before merging past it.'
            : seen.required === false
              ? '🔴 THIS PR IS NOT GREEN YET — a required check on its head commit is still running or ' +
                'failed (`gh pr checks ' + prNumber + '` names it). That is the only reason you are reading this.'
              : '🔴 THIS PR IS NOT GREEN YET as far as this hook can tell — GitHub reads it ' +
                (seen.state ? '`' + seen.state + '`' : 'as unreadable') +
                ', and its required checks could not be read as passed. That is the only reason you are reading this.';
          deny(
            'C10 — PR #' +
              prNumber +
              ' changes ' +
              changedFiles +
              ' file' +
              (changedFiles === 1 ? '' : 's') +
              ', and a merge costs two full CI runs whatever its size (one on the PR, one on ' +
              '`main`, every job rounded up to a whole minute).\n\n' +
              'Measured 2026-09-29: 110 merges in one day, 634 workflow runs, and 41% of the ' +
              'week’s merges touching 3 files or fewer. That volume, not the pipeline, is the ' +
              'Actions bill — the pipeline is already cancelling superseded runs and skipping ' +
              'docs-only work.\n\n' +
              'Fold this into the branch carrying the rest of the task and merge once: the fix, ' +
              'its test, its doc, the follow-up already in view. Nothing here delays a merge — ' +
              'a finished PR of any real size goes the moment it is green.\n\n' +
              why + ' An already-open PR goes straight through, with no stand-down, once GitHub ' +
              'reads it CLEAN — or BLOCKED/UNKNOWN with every required check passed on its head: its ' +
              'PR run is already paid, so refusing the merge saves nothing. You are being stopped while folding is still ' +
              'possible, because this branch has not shipped. NEVER CLOSE IT to satisfy this ' +
              'clause — closing refunds nothing and rebuilding the work later costs a fresh PR ' +
              'run AND the same `main` run. This clause is about what you OPEN.\n\n' +
              'TO SEE WHERE IT CAN GO, run:\n  node scripts/rollup-prs.mjs\n' +
              'It reads every open PR and groups the ones whose file sets are DISJOINT into one ' +
              'branch. A migration, a protected file or a frozen path is never folded in, and a ' +
              'dependabot PR already subsumed by a hand-written one is reported as superseded ' +
              'rather than merged twice. It writes nothing until `--apply`, and it never merges — ' +
              'the roll-up is ONE approval from the owner in place of several.\n\n' +
              'If this one genuinely has to ship alone (an urgent fix, a locked file, a migration ' +
              'needing its own approval)' +
              (unstable ? ' — and a check that is merely still running is not such a reason —' : '') +
              ', run it again as:\n  ' +
              (String(input?.tool_name ?? '').toLowerCase().includes('powershell')
                ? '$env:PHX_MERGE_OK=1; <the same command>'
                : 'PHX_MERGE_OK=1 <the same command>'),
          );
        }
      }
    }
  }

  // C12's rewrite, emitted last for the same reason as C1's below: C20, C21 and the rest have all had
  // their say, and a deny from any of them has already ended this hook.
  if (scanRewrite) {
    process.stdout.write(
      JSON.stringify({
        hookSpecificOutput: {
          hookEventName: 'PreToolUse',
          permissionDecision: 'allow',
          permissionDecisionReason:
            'bash-guard C12 put the secret scan between the commit and the push (gitleaks over ' +
            'origin/main..HEAD in ' + scanRewrite.root + '), so a finding stops the push to ' +
            scanRewrite.branch + ' after the commit exists.' +
            (scanRewrite.mirror
              ? ' Something under `.claude/` was pending, so scripts/check-cloud-mirror.mjs runs first and a ' +
                'drifted cloud mirror stops the push the same way (C20, asked after the commit).'
              : ''),
          updatedInput: { ...input.tool_input, command: scanRewrite.command },
        },
      }),
    );
    process.exit(0);
  }

  // C1's rewrite, emitted last so every other clause above has had its say first. Only read-only
  // commands get here, so the removal logging below has nothing to log.
  if (grepRewrite) {
    process.stdout.write(
      JSON.stringify({
        hookSpecificOutput: {
          hookEventName: 'PreToolUse',
          permissionDecision: 'allow',
          permissionDecisionReason:
            'bash-guard C1 added ' + grepRewrite.flags +
            ' to a recursive grep of a root, so it takes seconds instead of walking ~346k path entries.',
          updatedInput: { ...input.tool_input, command: grepRewrite.command },
        },
      }),
    );
    process.exit(0);
  }

  // `rd`/`ri`/`del`/`erase` are PowerShell's Remove-Item aliases (and cmd's own verbs).
  const removalShaped =
    /worktree\s+remove|\brmdir\b|\bremove-item\b|(?:^|[\s|&;(])(?:rd|ri|del|erase)\s|(?:^|[\s|&;(])rm\s+-[a-zA-Z]*r/i;
  if (removalShaped.test(cmd)) {
    try {
      const guard = fileURLToPath(new URL('./worktree-exit-guard.mjs', import.meta.url));
      const report = execFileSync(process.execPath, [guard, '--pre-removal'], {
        input: cmd,
        encoding: 'utf8',
        stdio: ['pipe', 'pipe', 'ignore'],
        timeout: 20000,
      });
      // Relay the guard's systemMessage as this hook's output so it surfaces in the session, not
      // only in the log. Empty when nothing registered was targeted.
      if (report && report.trim()) process.stdout.write(report.trim() + '\n');
    } catch {
      // A logging failure must never block a real command — same fail-open contract as the rest.
    }
  }

  process.exit(0);
} catch {
  process.exit(0); // fail open
}
