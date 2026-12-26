#!/usr/bin/env node
// PreToolUse(Bash|PowerShell|Read): refuses six things sessions did over and over and points out two more, measured from
// 224 session transcripts, 4-19 Dec 2026 (account: docs/repeat-audit-2026-12-19.md):
//
//   R1 a SECOND read of a background task's output (`…/tasks/<id>.output`) before that task has
//      ended — 906 re-reads in two weeks. The harness notifies the session when a task ends (the
//      transcript then holds `<task-id><id></task-id>`), so a re-read before that is a poll. The
//      first read, and every read after the notification, pass. PHX_POLL_OK=1 stands it down. So do a
//      read of a job whose output says it exited, and a look inside a command that does other work.
//   R2 reading the SAME PR's checks or run again within CI_REPOLL_SECONDS — 1,504 repeat CI reads —
//      and any foreground `gh pr checks --watch` / `gh run watch`. Run remote-check once in the
//      background and act on its notification. Logs (`--log`, `--log-failed`) and merges pass.
//      PHX_POLL_OK=1 stands it down. A push or a re-run starts the count again, and a look inside a
//      command that does other work passes.
//   R3 a shell command that only reads ONE source file (`cat F`, `sed -n 'a,bp' F`, `head`/`tail`,
//      `Get-Content F`) — 1,043 of them, and 120 of the 124 "file has not been read yet" Edit
//      refusals came right after one. The Read tool takes the same range and lets Edit work. Logs,
//      task output and data files pass. PHX_SHELL_READ_OK=1 stands it down.
//   R4 the long `--experimental-strip-types … register-alias-loader` line (1,022 runs) is refused
//      once a session, naming `node scripts/run-ts.mjs`, which runs a file, a test or a line of code. It
//      was a pointer until 26 Dec 2026, and the line was typed 965 times in the week after.
//   R5 the get-my-bearings git reads (`git status`, `git branch --show-current`, `git worktree
//      list`, `git log -1`: 3,159 calls in 183 sessions) are never refused; once a session the first
//      one adds a pointer to `node scripts/orient.mjs`, which answers all of them and main's distance.
//   R6 a FOREGROUND wait of WAIT_LIMIT_SECONDS or more: a `sleep`/`Start-Sleep` that long, a `for`
//      loop whose sleeps add up to it, or any `while`/`until` loop that sleeps (681 sleeps, 281 of
//      them loops, 4-19 Dec). Background it and act on the notification, or use the Monitor tool.
//      A background command passes. PHX_WAIT_OK=1 stands it down. Waits of WAIT_COUNTS_FROM seconds or
//      more add up over five minutes, so 27 s twice is refused like 54 s once.
//   R7 a hand-written script that parses saved chats (643 in 140 sessions, 19-26 Dec) and
//   R8 one that writes a line into the memory index's inbox (96 in 58 sessions) are each refused ONCE
//      a session, with the command that does it: `scripts/chat-search.mjs` and
//      `scripts/module-memory/note-line.mjs`. A pointer alone did not hold (R4, R5). The same command
//      sent again passes, for the odd job neither one covers.
//
// With the argument `elsewhere` it answers R1, R2 and R6 for sessions outside this repository, which had
// none of them: ~/.claude/hooks/repeat-guard-elsewhere.mjs runs it so (314 waits, 9.5 hours, 19-26 Dec).
//
// Only fs: no process, no network (tests/hook-hot-path.test.ts). Fails open on every error.
// Pinned by tests/repeat-guards.test.ts.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  CI_REPOLL_SECONDS,
  WAIT_COUNTS_FROM,
  WAIT_LIMIT_SECONDS,
  WAIT_WINDOW_SECONDS,
  bearingsCommand,
  ciReadKey,
  foregroundWait,
  handParsedChat,
  handWrittenInboxLine,
  longTsLine,
  onlyAsksGitHub,
  onlyPollsOutput,
  restartsChecks,
  singleFileRead,
  windowsPath,
} from './lib/repeat-guard-rules.mjs';

const ELSEWHERE = process.argv[2] === 'elsewhere';
const HOME = process.env.USERPROFILE || os.homedir();
const STATE_DIR = path.join(HOME, '.claude', 'relay', 'state');

function deny(reason) {
  process.stdout.write(
    JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason } }),
  );
  process.exit(0);
}

function readState(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return { outputs: [], ci: {} };
  }
}

function writeState(file, state) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(state));
  } catch {
    /* fails open */
  }
}

/** The end of a background task's output file: `{ over, last }`, its last line and whether it says it exited. */
function outputEnd(file) {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const { size } = fs.fstatSync(fd);
    const buf = Buffer.alloc(Math.min(size, 2000));
    fs.readSync(fd, buf, 0, buf.length, size - buf.length);
    const text = buf.toString('utf8').trimEnd();
    return { over: /\[exited with code -?\d+\]$/.test(text), last: text.split('\n').pop().trim().slice(0, 200) };
  } catch {
    return { over: false, last: '' };
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

/** Whether the transcript holds the end notification of task `id`, scanned from the end in 4 MB chunks. */
function taskEnded(transcript, id) {
  if (!transcript) return false;
  const needle = Buffer.from(`<task-id>${id}</task-id>`);
  let fd;
  try {
    fd = fs.openSync(transcript, 'r');
    const size = fs.fstatSync(fd).size;
    const CHUNK = 4 * 1024 * 1024;
    for (let end = size; end > 0; end -= CHUNK - needle.length) {
      const start = Math.max(0, end - CHUNK);
      const buf = Buffer.alloc(end - start);
      fs.readSync(fd, buf, 0, buf.length, start);
      if (buf.includes(needle)) return true;
      if (start === 0) break;
    }
    return false;
  } catch {
    return true; // cannot tell: let the read through
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

try {
  const input = JSON.parse(fs.readFileSync(0, 'utf8') || '{}');
  const tool = String(input?.tool_name || '');
  const ti = input?.tool_input || {};
  const command = String(ti.command || '');
  const background = ti.run_in_background === true;
  const stateFile = path.join(STATE_DIR, `repeat-guard-${String(input?.session_id || 'none').replace(/[^\w-]/g, '')}.json`);
  const ps = tool === 'PowerShell';
  const standDown = (name) => (ps ? `$env:${name}=1; <the same command>` : `${name}=1 <the same command>`);
  const pollOk = process.env.PHX_POLL_OK === '1' || /\bPHX_POLL_OK=1\b/.test(command);

  // R1 — a re-read of a background task's output before the task has ended.
  const PATH = /(?:"([^"\n]*)|'([^'\n]*)|([^\s"';&|=]*))[\\/]tasks[\\/](\w+)\.output\b/g;
  const files = new Map();
  if (tool === 'Read' || !background) {
    for (const m of String(tool === 'Read' ? `"${ti.file_path || ''}"` : command).matchAll(PATH)) {
      files.set(m[4], `${windowsPath(m[1] ?? m[2] ?? m[3], '')}/tasks/${m[4]}.output`);
    }
  }
  const ids = [...files.keys()];
  if (ids.length && !pollOk) {
    const state = readState(stateFile);
    const again = ids.filter((id) => state.outputs.includes(id));
    const running = again.length && (tool === 'Read' || onlyPollsOutput(command))
      ? again.filter((id) => !outputEnd(files.get(id)).over && !taskEnded(input?.transcript_path, id))
      : [];
    if (running.length) {
      const last = outputEnd(files.get(running[0])).last;
      deny(
        `R1 — background task ${running.join(', ')} has not ended: this session has read its output already and ` +
          'no end notification for it has arrived. The harness tells this session the moment it ends, so ' +
          'reading again now is a poll. Do other work, or end the turn saying what is running.' +
          (last ? ` Its last line now: ${last}` : '') +
          '\n\n' +
          'If the owner asked to look at it now: ' +
          (tool === 'Read' ? 'read it through Bash as `PHX_POLL_OK=1 tail -40 <file>`.' : standDown('PHX_POLL_OK')),
      );
    }
    state.outputs = [...new Set([...state.outputs, ...ids])].slice(-200);
    writeState(stateFile, state);
  }

  // R2 — the same PR's checks again within CI_REPOLL_SECONDS, or a blocking watch.
  if ((tool === 'Bash' || ps) && !background && !pollOk) {
    const key = ciReadKey(command);
    const waitForIt = ELSEWHERE
      ? 'Run `gh pr checks <number> --watch` once with run_in_background and act on its notification. '
      : 'Run `node scripts/remote-check.mjs all` once with run_in_background and act on its notification (exit 0 pass, 1 fail, 2-9 no verdict). ';
    if (restartsChecks(command)) {
      const state = readState(stateFile);
      if (Object.keys(state.ci || {}).length) writeState(stateFile, { ...state, ci: {} });
    }
    if (key === 'watch') {
      deny(
        `R2 — a foreground CI watch is refused: it holds this session until CI ends. ${waitForIt}` +
          standDown('PHX_POLL_OK'),
      );
    }
    if (key) {
      const state = readState(stateFile);
      const last = state.ci?.[key];
      const now = Date.now();
      if (last && now - last < CI_REPOLL_SECONDS * 1000 && onlyAsksGitHub(command)) {
        deny(
          `R2 — this session read ${key.replace(':', ' ')}'s checks ${Math.round((now - last) / 1000)} s ago; CI does not ` +
            `move that fast. About to merge? Then merge: the merge reads the checks itself and refuses a PR ` +
            `that is not green. Still waiting? ${waitForIt}` +
            standDown('PHX_POLL_OK'),
        );
      }
      state.ci = { ...(state.ci || {}), [key]: now };
      writeState(stateFile, state);
    }
  }

  // R6 — a foreground wait the session would sit through.
  if ((tool === 'Bash' || ps) && !background && process.env.PHX_WAIT_OK !== '1' && !/\bPHX_WAIT_OK=1\b/.test(command)) {
    const wait = foregroundWait(command, ps, WAIT_COUNTS_FROM);
    const now = Date.now();
    const state = wait ? readState(stateFile) : null;
    const before = (state?.waits || []).filter((w) => now - w.at < WAIT_WINDOW_SECONDS * 1000);
    const total = !wait ? 0 : wait.loop ? wait.seconds : before.reduce((sum, w) => sum + w.seconds, wait.seconds);
    if (wait && !wait.loop && total < WAIT_LIMIT_SECONDS) writeState(stateFile, { ...state, waits: [...before, { at: now, seconds: wait.seconds }] });
    if (total >= WAIT_LIMIT_SECONDS) {
      const what = wait.seconds < WAIT_LIMIT_SECONDS
        ? `${wait.seconds} s, ${total} s with the waits of the last ${WAIT_WINDOW_SECONDS / 60} minutes`
        : wait.loop
        ? wait.seconds === Infinity
          ? 'a loop that sleeps until something changes'
          : `a loop that sleeps ${wait.seconds} s in all`
        : `${wait.seconds} s of sleep`;
      deny(
        `R6 — this command waits in the foreground (${what}; the limit is ${WAIT_LIMIT_SECONDS} s), which holds this ` +
          'session while the owner sees nothing. Run the work itself with run_in_background and act on its ' +
          'notification, or wait on a condition with the Monitor tool (an until-loop). ' +
          standDown('PHX_WAIT_OK'),
      );
    }
  }

  if (ELSEWHERE) process.exit(0); // the rules below are about this repository's own files and commands

  // R3 — a shell read of one source file: the Read tool does the same and lets Edit work afterwards.
  if ((tool === 'Bash' || ps) && !background && process.env.PHX_SHELL_READ_OK !== '1' && !/\bPHX_SHELL_READ_OK=1\b/.test(command)) {
    const read = singleFileRead(command, input?.cwd);
    if (read) {
      let range = '';
      if (read.offset) range = `, offset ${read.offset}, limit ${read.limit}`;
      if (read.tail) {
        try {
          const lines = fs.readFileSync(read.file, 'utf8').split('\n').length;
          range = `, offset ${Math.max(1, lines - read.tail)}, limit ${read.tail}`;
        } catch {
          range = '';
        }
      }
      deny(
        `R3 — use the Read tool for this file: file_path "${read.file}"${range}. It reads the same lines, and an ` +
          'Edit later needs the file read by Read (120 of 124 refused Edits in Dec 2026 followed a shell read). ' +
          'Several files at once stay fine in one shell command. ' +
          standDown('PHX_SHELL_READ_OK'),
      );
    }
  }

  // R4, R7 and R8 — a line or a script written by hand for a job one command does: refused once a session, then let through.
  if (tool === 'Bash' || ps) {
    const refuseOnce = (flag, reason) => {
      const state = readState(stateFile);
      if (state[flag]) return;
      writeState(stateFile, { ...state, [flag]: true });
      deny(`${reason} This is said once a session: if that command cannot answer it, send yours again.`);
    };
    if (longTsLine(command)) {
      refuseOnce(
        'tsRefused',
        'R4 — this repo has a short form of that line, with the same flags and loader and node\'s warnings silenced: ' +
          '`node scripts/run-ts.mjs [--env] <file.ts> [args]` for a file anywhere, `node scripts/run-ts.mjs tests/<name>.test.ts` ' +
          'to run a test and print PASS or FAIL, `node scripts/run-ts.mjs -e \'<code>\'` for a line of code with `@/…` imports. ' +
          '--env adds .env.local (PRODUCTION), --import <file.mjs> one more loader.',
      );
    }
    if (handParsedChat(command)) {
      refuseOnce(
        'chatRefused',
        'R7 — one command searches saved chats: `node scripts/chat-search.mjs "<words>" ["<more words>"] [--session <id>] ' +
          '[--days 7] [--only you,claude,call,result] [--full]`. It prints who said or ran it, the Cairo time and the chat, ' +
          'each message once even when a fork copied it. With --session and no words it lists what the owner typed there. ' +
          'Outside this repository: `node "F:/Phoenix Workforce/phoenix-workforce/scripts/chat-search.mjs" …`.',
      );
    }
    if (handWrittenInboxLine(command)) {
      refuseOnce(
        'noteRefused',
        'R8 — one command adds a note to the memory index: `node scripts/module-memory/note-line.mjs <note>.md "<title>" ' +
          '["<what to know>"]`. It puts the line at the top of the inbox with today\'s Cairo date, and refuses a missing ' +
          'note, a second line for the same note (--replace changes it) and a line that is too long. Write the note file first.',
      );
    }
  }

  // R5 — a pointer, never a refusal, once a session.
  const pointers = [];
  if ((tool === 'Bash' || ps) && !background && bearingsCommand(command)) {
    const state = readState(stateFile);
    if (!state.orientHinted) {
      state.orientHinted = true;
      writeState(stateFile, state);
      pointers.push(
        'R5 — one command answers all the get-my-bearings reads: `node scripts/orient.mjs` prints this folder\'s ' +
          'branch and last commit, its status, how far it is behind and ahead of a freshly fetched origin/main, ' +
          'its upstream, and every worktree with its branch (`--no-fetch` skips the fetch).',
      );
    }
  }
  if (pointers.length) {
    process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', additionalContext: pointers.join('\n\n') } }));
  }
  process.exit(0);
} catch (e) {
  if (e?.[Symbol.for('phx.hook-exit')]) throw e;
  process.exit(0);
}
