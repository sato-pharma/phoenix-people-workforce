// The pure rules repeat-guard.mjs applies, apart so a test can import them without running the hook.
// Account: docs/repeat-audit-2026-12-19.md.
import path from 'node:path';
import { REPO as PHOENIX_REPO } from '../../../scripts/required-check-names.mjs';

export const CI_REPOLL_SECONDS = 120;
export const SOURCE_EXT = /\.(?:ts|tsx|js|jsx|mjs|cjs|mts|cts|json|md|mdx|sql|css|scss|ya?ml|ps1|psm1|py|sh|toml|html)$/i;

/** `/f/x` → `F:/x`; a relative path against `dir`. */
export function windowsPath(p, dir) {
  let s = String(p).replace(/^["']|["']$/g, '');
  const msys = s.match(/^\/([a-zA-Z])\/(.*)$/);
  if (msys) s = `${msys[1].toUpperCase()}:/${msys[2]}`;
  if (!/^[a-zA-Z]:[\\/]/.test(s) && dir) s = path.join(windowsPath(dir), s);
  return s.replace(/\\/g, '/');
}

/** R3: the file and Read range when `command` only reads one source file, else null. */
export function singleFileRead(command, cwd) {
  let cmd = String(command || '').trim();
  let dir = cwd;
  const cd = cmd.match(/^cd\s+("[^"]+"|'[^']+'|[^\s;&|]+)\s*(?:&&|;)\s*/);
  if (cd) {
    dir = cd[1];
    cmd = cmd.slice(cd[0].length).trim();
  }
  const FILE = `("[^"]+"|'[^']+'|[^\\s|;&<>$\`*?]+)`;
  const forms = [
    [new RegExp(`^cat\\s+${FILE}$`), () => ({})],
    [new RegExp(`^sed\\s+-n\\s+['"]?(\\d+)(?:,(\\d+))?p['"]?\\s+${FILE}$`), (m) => ({ offset: +m[1], limit: (m[2] ? +m[2] : +m[1]) - +m[1] + 1, file: m[3] })],
    [new RegExp(`^head(?:\\s+-n)?(?:\\s+-?(\\d+))?\\s+${FILE}$`), (m) => ({ offset: 1, limit: m[1] ? +m[1] : 10, file: m[2] })],
    [new RegExp(`^tail(?:\\s+-n)?\\s+-?(\\d+)\\s+${FILE}$`), (m) => ({ tail: +m[1], file: m[2] })],
    [new RegExp(`^(?:Get-Content|gc)\\s+(?:-Path\\s+)?${FILE}(?:\\s+-(?:TotalCount|Head|First)\\s+(\\d+))?$`, 'i'), (m) => ({ file: m[1], ...(m[2] ? { offset: 1, limit: +m[2] } : {}) })],
  ];
  for (const [re, pick] of forms) {
    const m = cmd.match(re);
    if (!m) continue;
    const got = pick(m);
    const file = got.file ?? m[1];
    if (!SOURCE_EXT.test(file.replace(/["']$/, '')) || /[\\/]tasks[\\/]/.test(file)) return null;
    return { ...got, file: windowsPath(file, dir) };
  }
  return null;
}

/** Quoted strings and heredoc bodies blanked, so a word inside a message or an echo is never read as a command. */
function withoutHeredocs(command) {
  return String(command || '').replace(/<<-?\s*(['"]?)([A-Za-z_]\w*)\1[\s\S]*?^[ \t]*\2[ \t]*$/gm, ' ');
}
function codeOnly(command) {
  return withoutHeredocs(command)
    .replace(/"(?:\\.|[^"\\])*"|'[^']*'/g, '""');
}

const FILLER = /^(?:cd|echo|printf|date|sleep|true|export|set|break|done|do|then|else|fi|for|while|until|if|exit)\b|^\[|^(?:export\s+)?\w+=\S*(?:\s+\w+=\S*)*$/;
const TEXT_TOOL = /^(?:tail|head|cat|grep|egrep|cut|sort|uniq|wc|tr|awk|sed|ls|jq|tee|Get-Content|Select-Object|Select-String)\b/;

/**
 * Whether `command` does nothing but look: every part prints, waits, sets a variable, filters text or
 * matches `look`. A look inside a command that does other work costs no step of its own, so refusing
 * it would throw that work away to save nothing (221 of 315 R1 refusals, 88 of 177 R2, 19-26 Dec 2026).
 */
export function onlyLooks(command, look) {
  // A quoted path stays a path: reading another file is work of its own.
  const paths = String(command || '').replace(/"(?:\\.|[^"\\])*"|'[^']*'/g, (q) => (/[\\/][\w.-]|\.\w{1,5}.$/.test(q) ? 'a/b' : q));
  const code = codeOnly(paths).replace(/\d?>&\d|\d?>>?\s*\/dev\/null/g, ' ');
  return code
    .split(/&&|\|\||[;|\n&(){}]|\$\(/)
    .map((part) => part.trim().replace(/^(?:(?:do|then|else|if|while|until|!)\s+)+/, '').replace(/^timeout\s+\d+\w?\s+/, ''))
    .filter(Boolean)
    .every((part) => FILLER.test(part) || look.test(part) || (TEXT_TOOL.test(part) && !/[\w)"]\.(?!output\b)[a-z]{1,5}\b|\w\/\w/i.test(part)));
}

/** R1: the command only looks at background output. The path is blanked first: it is what is being looked at. */
export function onlyPollsOutput(command) {
  return onlyLooks(String(command || '').replace(/"[^"\n]*[\\/]tasks[\\/]\w+\.output"|'[^'\n]*[\\/]tasks[\\/]\w+\.output'|[^\s"';&|]*[\\/]tasks[\\/]\w+\.output/g, 'TASK'), /^TASK$/);
}

/** R2: the command only asks GitHub. */
export function onlyAsksGitHub(command) {
  return onlyLooks(command, /^(?:\w+=\S*\s+)*(?:timeout\s+\d+\s+)?gh\s/);
}

/** R2: after one of these the PR's checks start over, so the next read is not a repeat. */
export function restartsChecks(command) {
  return /\bgit\s+(?:-C\s+\S+\s+)?push\b|\bgh\s+(?:run\s+rerun|pr\s+(?:create|reopen|ready|update-branch))\b/.test(codeOnly(command));
}

/** R4: the long TypeScript line, typed as a command of this repository (not a search for it, not the spare's). */
export function longTsLine(command) {
  const cmd = String(command || '');
  return /\bnode\b[^\n]*--import[= ]\S*register-alias-loader/.test(withoutHeredocs(cmd)) && !/office-rule-unlock|\bgrep\b[^|;\n]*register-alias-loader|\bssh\b|--cpu-prof|--test-/.test(cmd);
}

/** R5: the command is one of the get-my-bearings git reads `scripts/orient.mjs` answers at once. */
export function bearingsCommand(command) {
  return /(?:^|[;&|\n]\s*)git\s+(?:status\b|branch\s+--show-current\b|worktree\s+list\b|log\s+-1\b|log\s+-n\s*1\b)/.test(codeOnly(command));
}

/** R7: a hand-written script that parses saved chats (`~/.claude/projects/…/<session>.jsonl`), as `scripts/chat-search.mjs` does. */
export function handParsedChat(command) {
  const cmd = String(command || '');
  if (/chat-search\.mjs|repeat-audit[\\/]weekly\.mjs/.test(cmd)) return false;
  return (
    /JSON\.parse\(|json\.loads\(/.test(cmd) &&
    /\.jsonl\b/.test(cmd) &&
    /\.claude["'\s,]*[\\/]?["'\s,]*projects\b|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jsonl/.test(cmd)
  );
}

/** R8: a hand-written script that puts a line into the memory index's inbox, as `scripts/module-memory/note-line.mjs` does. */
export function handWrittenInboxLine(command) {
  const cmd = String(command || '');
  return /MEMORY\.md/.test(cmd) && /## Inbox/.test(cmd) && /writeFileSync\(|\.write\(|write_text\(|\bsed\s+-i/.test(cmd);
}

/** R6 refuses a foreground wait of this many seconds or more. */
export const WAIT_LIMIT_SECONDS = 30;
/**
 * And this many in several plain waits: one of WAIT_COUNTS_FROM seconds or more adds to those of the last
 * WAIT_WINDOW_SECONDS. A loop is judged alone, because it may stop early. A limit on one command alone taught sessions to wait 25 to 29 s again and again
 * (115 of the 287 long waits R6 let through, 19-26 Dec 2026).
 */
export const WAIT_COUNTS_FROM = 10;
export const WAIT_WINDOW_SECONDS = 300;

const SECONDS = { '': 1, s: 1, m: 60, h: 3600 };

/** How many times a bash `for` header runs its body: `{1..20}`, `$(seq 1 20)`, `$(seq 20)` or a plain word list. */
function forIterations(header) {
  let m = header.match(/\{\s*(-?\d+)\s*\.\.\s*(-?\d+)/);
  if (m) return Math.abs(+m[2] - +m[1]) + 1;
  m = header.match(/\$\(\s*seq\s+(-?\d+)(?:\s+(-?\d+))?(?:\s+(-?\d+))?\s*\)/);
  if (m) {
    const [first, step, last] = m[3] !== undefined ? [+m[1], +m[2], +m[3]] : m[2] !== undefined ? [+m[1], 1, +m[2]] : [1, 1, +m[1]];
    return step ? Math.max(0, Math.floor((last - first) / step) + 1) : Infinity;
  }
  m = header.match(/\bin\s+(.*)$/);
  if (m && !/[$`*?]/.test(m[1])) return m[1].trim().split(/\s+/).filter(Boolean).length;
  if (/^\s*\(\(/.test(header) || /\bin\b/.test(header)) return Infinity; // `for ((…))` or a list it cannot count
  return Infinity;
}

/**
 * R6: a foreground wait the session would sit through — `{ seconds, loop }` — or null. A `while` or
 * `until` loop that sleeps is unbounded; a `for` loop counts its iterations; plain sleeps add up.
 */
export function foregroundWait(command, powershell = false, limit = WAIT_LIMIT_SECONDS) {
  // A wait handed to another shell in quotes holds the session just the same.
  const inner = [...withoutHeredocs(command).matchAll(/(?:^|[;&|\n({]|\b(?:do|then|else|timeout\s+\d+)\s)\s*(bash|sh|ssh|powershell(?:\.exe)?|pwsh)\s[^\n;|&"']*?(?:"((?:\\.|[^"\\])*)"|'([^']*)')/g)];
  for (const [, shell, a, b] of powershell ? [] : inner) {
    const wait = foregroundWait(a ?? b, /^p/.test(shell), limit);
    if (wait) return wait;
  }
  const code = codeOnly(command);
  if (powershell) {
    const sleepsIn = (text) =>
      [...text.matchAll(/\b(?:Start-Sleep|sleep)\s+(?:-(?:Seconds|s)\s+)?(\d+(?:\.\d+)?)\b|\bStart-Sleep\s+-(?:Milliseconds|m)\s+(\d+)/gi)].reduce(
        (sum, m) => sum + (m[1] ? +m[1] : +m[2] / 1000),
        0,
      );
    // Only a wait INSIDE the loop's own braces is repeated: `1..254 | % { … }; Start-Sleep 4` waits 4 s.
    const loop = code.match(/\b(?:while|until|for|foreach)\b\s*\(|\d\s*\.\.\s*\d+\s*\)?\s*\|/i);
    const open = loop ? code.indexOf('{', loop.index) : -1;
    if (open >= 0) {
      let depth = 0;
      let close = open;
      for (; close < code.length; close++) {
        if (code[close] === '{') depth++;
        else if (code[close] === '}' && --depth === 0) break;
      }
      const inside = sleepsIn(code.slice(open, close));
      if (inside) {
        const range = code.slice(loop.index, open).match(/(\d+)\s*\.\.\s*(\d+)/) ?? loop[0].match(/(\d+)\s*\.\.\s*(\d+)/);
        const times = range ? Math.abs(+range[2] - +range[1]) + 1 : +(code.slice(loop.index, open).match(/-lt\s+(\d+)/i)?.[1] ?? Infinity);
        const total = inside * times + sleepsIn(code.slice(0, open)) + sleepsIn(code.slice(close));
        return total >= limit ? { seconds: total, loop: true } : null;
      }
    }
    const seconds = sleepsIn(code);
    return seconds >= limit ? { seconds, loop: false } : null;
  }
  const SLEEP = /(?:^|[;&|\n({]|\bdo|\bthen|\belse)\s*sleep\s+(\d+(?:\.\d+)?)([smh]?)\b/g;
  const loopRe = /\b(while|until|for)\b([\s\S]*?)\bdo\b([\s\S]*?)\bdone\b/g;
  let total = 0;
  let loop = false;
  let rest = code;
  for (const m of code.matchAll(loopRe)) {
    const inner = [...m[3].matchAll(SLEEP)].reduce((sum, s) => sum + +s[1] * SECONDS[s[2]], 0);
    if (!inner) continue;
    loop = true;
    total += m[1] === 'for' ? inner * forIterations(m[2]) : Infinity;
    rest = rest.replace(m[0], ' ');
  }
  total += [...rest.matchAll(SLEEP)].reduce((sum, s) => sum + +s[1] * SECONDS[s[2]], 0);
  return total >= limit ? { seconds: total, loop } : null;
}

/**
 * M1: the PR a `gh pr merge` command merges — `{ pr, repo }` — or null.
 *
 * 🔴 The FIRST number that stands as a word of its own. The flags before it are skipped lazily (`??`), and
 * the number must end at a space or the end of the command: on 19 Dec 2026 a greedy skip read
 * `gh pr merge 1350 … 2>&1 | tail -3` as PR 2, and M1 told the session the merge had NOT landed.
 */
export function mergeTarget(command) {
  const code = codeOnly(command);
  const m = code.match(/(?:^|[;&|\n]\s*)(?:[A-Z_]+=\S*\s+)*gh\s+pr\s+merge\s+(?:[^;&|\n]*?\s)??#?(\d+)(?=\s|$)([^;&|\n]*)/);
  if (!m) return null;
  const whole = m[0];
  const repo = whole.match(/(?:--repo|-R)[\s=]+([\w.-]+\/[\w.-]+)/);
  return { pr: +m[1], repo: repo ? repo[1] : null };
}

/** M1: what the session is told right after a merge command, from `gh pr view --json state,mergedAt,mergeCommit`. */
export function settleMessage(pr, view) {
  if (!view || typeof view !== 'object') return null;
  if (view.state === 'MERGED') {
    const when = view.mergedAt
      ? new Date(view.mergedAt).toLocaleString('en-GB', { timeZone: 'Africa/Cairo', dateStyle: 'medium', timeStyle: 'short' })
      : 'an unknown time';
    const sha = view.mergeCommit?.oid ? view.mergeCommit.oid.slice(0, 9) : 'unknown';
    return (
      `M1 — PR ${pr} IS MERGED (read just now): ${when} Cairo, merge commit ${sha}. That holds whatever exit code the ` +
      `merge command printed, so no separate "did it land?" read is needed. Prove it live with ONE background ` +
      `command: \`node scripts/after-merge.mjs ${pr}\` (verify-shipped, then post-deploy-errors).`
    );
  }
  return `M1 — PR ${pr} is ${String(view.state || 'in an unknown state')} after the merge command (read just now): it did NOT merge. Read the merge command's own error before trying again.`;
}

/**
 * R2: the PR/run a foreground CI read is about ('watch' for a blocking watch), or null. Read from the code
 * only: a commit message, a grep or a heredoc that MENTIONS a watch runs none. Another repository's PR is
 * named with it, because PR 12 there is not PR 12 here.
 */
export function ciReadKey(command) {
  const raw = String(command || '');
  const c = codeOnly(raw);
  const named = c.match(/(?:--repo|-R)[\s=]+([\w.-]+\/[\w.-]+)/)?.[1] ?? raw.match(/(?:--repo|-R)[\s=]+["']([\w.-]+\/[\w.-]+)["']/)?.[1];
  const of = named && named.toLowerCase() !== PHOENIX_REPO.toLowerCase() ? ` of ${named}` : '';
  if (/\bgh\s+pr\s+merge\b|--log(?:-failed)?\b/.test(c)) return null;
  if (/\bgh\s+run\s+watch\b|\bgh\s+pr\s+checks\b[^\n;&|]*--watch\b/.test(c)) return 'watch';
  let m = c.match(/\bgh\s+pr\s+checks(?:\s+(\d+))?/);
  if (m) return `pr:${m[1] ?? 'current'}${of}`;
  m = /statusCheckRollup/.test(raw) && c.match(/\bgh\s+pr\s+view(?:\s+(\d+))?/);
  if (m) return `pr:${m[1] ?? 'current'}${of}`;
  m = c.match(/\bgh\s+run\s+view\s+(\d+)/);
  if (m) return `run:${m[1]}`;
  return null;
}
