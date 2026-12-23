// UserPromptSubmit + PreToolUse hook: point a session at a module's memory when its WORK touches
// that module but no file of it has been opened yet.
//
// WHY
// Module memory (`.claude/rules/<id>.md`, its notes list in `.claude/module-notes/<id>.md`,
// docs/module-memory.md) is loaded by Claude Code itself the
// moment a session READS a file matching the module's `paths:`. That covers most work — but not a
// question in chat, a SQL query through the Supabase MCP, a shell `cat`/`git grep`, or a Write of a
// brand-new file. This hook covers those: it matches the owner's message (keywords), shell commands
// (paths, COMMAND_MODULES words), Grep/Glob paths and SQL text (table names) against
// scripts/module-memory/modules.mjs. It never matches harness text in the prompt or a command's quoted
// strings and search patterns (lib/harness-text.mjs) — those are not the work.
//
// WHAT IT INJECTS — A POINTER AND THE RULE HEADLINES, NEVER THE WHOLE FILE. Claude Code persists any
// hook context over ~10 KB to a file and shows the model a 2 KB preview (measured 2026-10-02: a 12.5 KB
// trap cluster arrived as "Output too large … Preview (first 2KB)"). A 60 KB module pasted here would
// arrive as a truncated preview that READS complete. So it names the module, lists each rule's bold
// headline, and tells the session to Read the file — which delivers the full text.
//
// ONCE PER SESSION PER MODULE. A Read of a module's file marks it seen without injecting (Claude
// Code already loaded the rules file for that read). The state also records every module a session
// TOUCHED, which `scripts/module-memory/fold.mjs` uses to file that session's new memory notes.
//
// FAILS OPEN AND SILENT: it only ever adds context, never blocks, exits 0 on every error path.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { ownerText, commandForKeywords } from './lib/harness-text.mjs';

const HOME = process.env.USERPROFILE || os.homedir();
export const STATE_DIR = path.join(HOME, '.claude', 'relay', 'state');
const MAX_MODULES_PER_CALL = 2;
const MAX_HEADLINES = 40;

/** Commands that mean engineering or session work even with no path in them. */
const COMMAND_MODULES = [
  [/\bgh\s+(pr\s+(merge|checks)|run|workflow)\b|\brailway\b|healthz|verify-shipped|rollup-prs|remote-check/i, 'engineering'],
  [/new-session\.mjs|repo-doctor|repo:doctor|sync-worktree-env|module-memory\/|MEMORY\.md|\bworktree\b/i, 'sessions'],
  [/apply_migration|supabase\s+(db|migration)|supabase\/migrations/i, 'database'],
];

function findProject(start) {
  let dir = path.resolve(start || process.cwd());
  for (let i = 0; i < 8; i++) {
    if (fs.existsSync(path.join(dir, 'AGENTS.md'))) return dir;
    const up = path.dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  return null;
}

export function statePath(sessionId) {
  return path.join(STATE_DIR, `modules-${String(sessionId || 'nosession').slice(0, 36)}.json`);
}

export function readState(sessionId) {
  try {
    const s = JSON.parse(fs.readFileSync(statePath(sessionId), 'utf8'));
    return { seen: new Set(s.seen || []), touched: new Set(s.touched || []) };
  } catch {
    return { seen: new Set(), touched: new Set() };
  }
}

function writeState(sessionId, state) {
  try {
    fs.mkdirSync(STATE_DIR, { recursive: true });
    const f = statePath(sessionId);
    const tmp = `${f}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ seen: [...state.seen], touched: [...state.touched], at: Date.now() }), 'utf8');
    fs.renameSync(tmp, f);
  } catch {
    /* state is an optimisation, never a requirement */
  }
}

const TOP_DIRS = '(?:src|app|tests|scripts|supabase|docs|\\.claude|\\.github|infra|public|templates)';
const REPO_RELATIVE = new RegExp(`^${TOP_DIRS}/`);
const FROM_TOP_DIR = new RegExp(`(?:^|/)(${TOP_DIRS}/.*)$`);

/**
 * One path -> repo-relative with forward slashes, or null. An absolute path into ANY checkout of
 * this repo (the primary, a worktree, "F:\Phoenix Workforce\..." with its space) keeps the part
 * from the first known top-level folder, so a worktree's path matches the same globs.
 */
export function normalizePath(p, projectDir) {
  if (!p) return null;
  const t = String(p).replace(/\\/g, '/').replace(/^\.\//, '');
  const root = projectDir ? projectDir.replace(/\\/g, '/').toLowerCase() : '';
  if (root && t.toLowerCase().startsWith(root + '/')) return t.slice(root.length + 1);
  if (REPO_RELATIVE.test(t)) return t;
  const m = FROM_TOP_DIR.exec(t);
  return m ? m[1] : null;
}

/** Repo-relative forms of everything path-like in free text (a command, a prompt). */
export function pathTokens(text, projectDir) {
  const out = [];
  for (const raw of String(text || '').split(/[\s"'`=,;|<>()]+/)) {
    if (!raw.includes('/') && !raw.includes('\\')) continue;
    const p = normalizePath(raw, projectDir);
    if (p) out.push(p);
  }
  return out;
}

export function tableMatches(text, mod) {
  const t = String(text || '').toLowerCase();
  return mod.tables.some((tb) => new RegExp(`(^|[^a-z0-9_])${tb.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`).test(t));
}

/** Decide which modules this event touches. Returns { touched: string[], inject: boolean }. */
export function modulesFor(input, lib, projectDir) {
  const { MODULES, mentions, modulesForPath } = lib;
  const event = input?.hook_event_name || (input?.prompt !== undefined ? 'UserPromptSubmit' : 'PreToolUse');
  const found = new Set();
  const add = (ids) => ids.forEach((id) => found.add(id));

  if (event === 'UserPromptSubmit') {
    // The owner's words only: a task notification, a system reminder or a slash-command echo rides in
    // this same field, and its text is not his work (lib/harness-text.mjs).
    const prompt = ownerText(input?.prompt);
    for (const m of MODULES) if (m.keywords.some((k) => mentions(prompt, k))) found.add(m.id);
    for (const p of pathTokens(prompt, projectDir)) add(modulesForPath(p));
    return { touched: [...found], inject: true };
  }

  const tool = String(input?.tool_name || '');
  const ti = input?.tool_input || {};
  if (/^(Read|NotebookRead)$/.test(tool)) {
    { const p = normalizePath(ti.file_path || ti.notebook_path, projectDir); if (p) add(modulesForPath(p)); }
    return { touched: [...found], inject: false }; // Claude Code loads the rules file for this read itself
  }
  if (/^(Edit|Write|MultiEdit|NotebookEdit)$/.test(tool)) {
    { const p = normalizePath(ti.file_path || ti.notebook_path, projectDir); if (p) add(modulesForPath(p)); }
    return { touched: [...found], inject: true };
  }
  if (/^(Grep|Glob)$/.test(tool)) {
    // Where the search looks, never what it looks FOR: a pattern is text being hunted, not work done.
    for (const p of pathTokens([ti.path, ti.glob].filter(Boolean).join(' '), projectDir)) add(modulesForPath(p));
    return { touched: [...found], inject: true };
  }
  if (/^(Bash|PowerShell)$/.test(tool)) {
    const cmd = String(ti.command || '');
    for (const p of pathTokens(cmd, projectDir)) add(modulesForPath(p));
    // Command words are matched on the command's own words: a quoted search pattern, commit message
    // or heredoc body is blanked first, so `git grep "railway run"` is not railway work. SQL keeps the
    // raw command — a query run from the shell is nearly always the quoted argument.
    const own = commandForKeywords(cmd);
    for (const [re, id] of COMMAND_MODULES) if (re.test(own)) found.add(id);
    if (/\b(select|insert|update|delete)\b[\s\S]*\b(from|into|set)\b/i.test(cmd)) {
      for (const m of MODULES) if (tableMatches(cmd, m)) found.add(m.id);
    }
    return { touched: [...found], inject: true };
  }
  if (/^mcp__supabase/.test(tool)) {
    const sql = String(ti.query || ti.sql || ti.name || '');
    for (const m of MODULES) if (tableMatches(sql, m)) found.add(m.id);
    if (/apply_migration/.test(tool)) { found.add('database'); found.add('database-migrations'); }
    return { touched: [...found], inject: true };
  }
  return { touched: [], inject: false };
}

/** Every rule bullet in a module file's Rules section: its bold headline and the whole line it came from. */
export function ruleEntries(text) {
  const a = text.indexOf('<!-- module-memory:rules:begin');
  const b = text.indexOf('<!-- module-memory:rules:end');
  const rules = a !== -1 && b > a ? text.slice(a, b) : '';
  const out = [];
  for (const line of rules.split(/\r?\n/)) {
    if (!/^- /.test(line)) continue;
    const m = /\*\*(.+?)\*\*/.exec(line);
    const head = (m ? m[1] : line.slice(2, 140)).replace(/[`*]/g, '').trim();
    if (head) out.push({ head, line });
  }
  return out;
}

/** The bold headline of every rule bullet in a module file's Rules section. */
export function ruleHeadlines(text) {
  return ruleEntries(text).map((e) => e.head);
}

/**
 * 🔴 THE POINTER FITS ITSELF; IT NEVER FAILS A PR (owner, 2026-12-21: "Auto-Summary: generate a summary
 * that fits the Hook limits automatically"). Claude Code caps a hook message at 10,000 characters and
 * shows only a 2,000-character preview of anything longer (code.claude.com/docs/en/hooks, "JSON
 * output"); this hook sends at most MAX_MODULES_PER_CALL = 2 pointers plus MODULE_MEMORY_HEADER, so each
 * pointer gets 4,000 bytes. Until 2026-12-21 a pointer past that turned the required check red and the
 * only cure was splitting the module by hand — CRM four times, Time off three, the manager plan five.
 * Now the pointer keeps as many headlines as fit, GOLDEN and locked rules first, and names how many
 * more the file holds. A byte is never fewer than a character, so bytes are the safe count.
 */
export const POINTER_MAX_BYTES = 4_000;
const GOLDEN_LINE = /🥇|🔒|GOLDEN RULE/i;

/**
 * `text` is the module's rules file, or an array of it followed by its CONTINUATION files
 * (scripts/module-memory/modules.mjs, CONTINUATIONS): a module the memory fold split is still ONE
 * pointer, counting every rule and note across its files, and it names each file.
 */
export function renderPointer(mod, text, maxBytes = POINTER_MAX_BYTES, continuationIds = []) {
  const texts = Array.isArray(text) ? text : [text];
  const entries = texts.flatMap(ruleEntries);
  const notes = texts.reduce((n, t) => n + noteCount(t), 0);
  const via = [mod.id, ...continuationIds].map((id) => `\`.claude/rules/${id}.md\``).join(' + ');
  const title = `**${mod.title}** (\`${mod.id}\`) — ${entries.length} rule(s) and ${notes} note(s) via ${via}.`;
  const tail = (n) => `  - plus ${n} more rule(s) in the file — open it before changing this module`;
  const size = (s) => Buffer.byteLength(s, 'utf8');
  // Golden and locked rules are offered first; the rest in file order. MAX_HEADLINES still bounds it.
  const order = entries
    .map((e, i) => ({ ...e, i, gold: GOLDEN_LINE.test(e.line) }))
    .sort((x, y) => (y.gold - x.gold) || (x.i - y.i));
  const whole = size(title) + entries.reduce((n, e) => n + 1 + size(`  - ${e.head}`), 0);
  const fitsWhole = entries.length <= MAX_HEADLINES && whole <= maxBytes;
  // Room for the "plus N more" line is held back only when something will be left out, so a module
  // that fits whole is never trimmed by the reserve — and a trimmed one can never pass maxBytes.
  const reserve = fitsWhole ? 0 : 1 + size(tail(entries.length));
  const kept = new Set();
  let bytes = size(title);
  for (const e of order) {
    if (kept.size >= MAX_HEADLINES) break;
    const add = 1 + size(`  - ${e.head}`);
    if (bytes + add + reserve > maxBytes) continue;
    kept.add(e.i);
    bytes += add;
  }
  const shown = entries.filter((e, i) => kept.has(i));
  const hidden = entries.length - shown.length;
  return [
    title,
    ...shown.map((e) => `  - ${e.head}`),
    ...(hidden ? [tail(hidden)] : []),
  ].join('\n');
}

// The rules file carries one pointer line, `**Memory notes (N):** .claude/module-notes/<id>.md`, since
// 2026-12-14 (the list itself moved out so the auto-loaded file stays small). The older in-file heading
// `## Memory notes (N)` is still read, so a checkout from before the move counts right too.
function noteCount(text) {
  const m = /\*\*Memory notes \((\d+)\):\*\*|## Memory notes \((\d+)\)/.exec(text);
  return m ? Number(m[1] ?? m[2]) : 0;
}

// The two lines above every pointer. They ride on every delivery, and a session gets them again after
// each compaction: 1,467 deliveries across 50 sessions (13-19 Dec 2026), so the old ~420 chars cost
// ~150k tokens there. Shortened on 2026-12-19 with the same three instructions — the file binds; read
// it before changing or answering; then open its notes file — and pinned by tests/module-memory.test.ts.
export const MODULE_MEMORY_HEADER = [
  'MODULE MEMORY (AGENTS.md §2.2; once per session) — each file below binds like AGENTS.md.',
  '**Read the file before changing or answering about its module**, then its notes file (`.claude/module-notes/<id>.md`) where they may apply.',
];

async function main() {
  // Stand-down switch, like the repo's other hooks. scripts/module-memory/proof.mjs sets it so its
  // proof measures Claude Code's own `paths:` loading, never this hook.
  if (process.env.PHX_MODULE_MEMORY_HOOK_OFF === '1') return;
  const input = JSON.parse(fs.readFileSync(0, 'utf8').replace(/^﻿/, ''));
  const projectDir = process.env.CLAUDE_PROJECT_DIR || findProject(input?.cwd);
  if (!projectDir) return;
  const libPath = path.join(projectDir, 'scripts', 'module-memory', 'modules.mjs');
  if (!fs.existsSync(libPath)) return;
  const lib = await import(pathToFileURL(libPath).href);

  const { touched, inject } = modulesFor(input, lib, projectDir);
  if (!touched.length) return;
  const state = readState(input?.session_id);
  touched.forEach((id) => state.touched.add(id));

  // A continuation module (the memory fold's auto-split) is shown inside its parent's pointer, so a
  // split module still takes ONE of the MAX_MODULES_PER_CALL slots.
  const rootOf = typeof lib.rootOf === 'function' ? lib.rootOf : (id) => id;
  const continuationsOf = (id) => lib.MODULES.filter((m) => m.continues === id).map((m) => m.id);
  const fresh = [];
  for (const id of [...new Set(touched.map(rootOf))]) {
    if (state.seen.has(id)) continue;
    if (!inject) { state.seen.add(id); continuationsOf(id).forEach((c) => state.seen.add(c)); continue; }
    if (fresh.length < MAX_MODULES_PER_CALL) fresh.push(id);
  }
  const parts = [];
  const rulesFile = (id) => path.join(projectDir, '.claude', 'rules', `${id}.md`);
  for (const id of fresh) {
    const mod = lib.MODULES.find((m) => m.id === id);
    if (!mod || !fs.existsSync(rulesFile(id))) continue;
    const more = continuationsOf(id).filter((c) => fs.existsSync(rulesFile(c)));
    parts.push(renderPointer(mod, [id, ...more].map((c) => fs.readFileSync(rulesFile(c), 'utf8')), POINTER_MAX_BYTES, more));
    state.seen.add(id);
    more.forEach((c) => state.seen.add(c));
  }
  writeState(input?.session_id, state);
  if (!parts.length) return;

  const event = input?.hook_event_name === 'UserPromptSubmit' ? 'UserPromptSubmit' : 'PreToolUse';
  process.stdout.write(JSON.stringify({
    hookSpecificOutput: {
      hookEventName: event,
      additionalContext: [...MODULE_MEMORY_HEADER, '', ...parts].join('\n'),
    },
  }));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  // Awaited at top level, so the work is finished when this module finishes loading — the contract
  // .claude/hooks/hook-dispatch.mjs needs to run it in-process.
  await main().catch(() => {});
  process.exit(0);
}
