#!/usr/bin/env node
// The weekly repeat audit's measurement: what sessions did over and over in the last N days, read from the
// Claude Code transcripts (~/.claude/projects/*/<session>.jsonl). Read-only; it writes nothing but stdout.
//
//   node ~/.claude/scripts/repeat-audit/weekly.mjs [--days 7]
//
// The same counts the 19 Dec 2026 audit was built from (its account: F:\Phoenix Workforce\phoenix-workforce\
// docs\repeat-audit-2026-12-19.md), kept here so a scheduled run does not depend on a temp scratchpad:
//   1. totals: sessions, tool calls, failed calls;
//   2. HOLDING? — each repeat already fixed, counted again, so a fix that stopped working shows up;
//   3. the most repeated commands, files, SQL shapes and error messages, as candidates for the next fix.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';

const args = process.argv.slice(2);
for (const a of args) if (a.startsWith('-') && a !== '--days') { console.error(`weekly.mjs: unknown flag ${a} (it accepts --days N)`); process.exit(2); }
const days = Number(args[args.indexOf('--days') + 1]) || 7;
const since = Date.now() - days * 86400000;
const root = path.join(os.homedir(), '.claude', 'projects');

const calls = []; // { sid, ts, folder, tool, key, id }
const errors = new Map(); // tool_use_id -> text
const seen = new Set(); // tool_use ids already counted: a forked chat's file holds a copy of the chat it came from
let copies = 0;
const charmap = new Set(); // tool_use_ids whose result shows a Python cp1252 crash, failed or not (a crash before an echo exits 0)
let files = 0;
const chats = [];
for (const d of fs.readdirSync(root)) {
  const dp = path.join(root, d);
  let list;
  try { list = fs.readdirSync(dp).filter((f) => f.endsWith('.jsonl')); } catch { continue; }
  for (const f of list) {
    const fp = path.join(dp, f);
    const st = fs.statSync(fp);
    if (st.mtimeMs >= since) chats.push({ d, f, fp, born: st.birthtimeMs });
  }
}
// Oldest file first, so a call copied into a fork is credited to the chat that made it.
chats.sort((a, b) => a.born - b.born);
for (const { d, f, fp } of chats) {
  files++;
  const sid = f.slice(0, 8);
  const rl = readline.createInterface({ input: fs.createReadStream(fp), crlfDelay: Infinity });
  for await (const line of rl) {
    if (line.length > 400000) continue;
    const isUse = line.includes('"tool_use"') && line.includes('"type":"assistant"');
    const isErr = line.includes('"is_error":true');
    if (!isUse && !isErr && !line.includes("'charmap' codec")) continue;
    let j;
    try { j = JSON.parse(line); } catch { continue; }
    if (Date.parse(j.timestamp) < since) continue;
    const c = j.message?.content;
    if (!Array.isArray(c)) continue;
    for (const b of c) {
      if (b.type === 'tool_use') {
        if (seen.has(b.id)) { copies++; continue; }
        seen.add(b.id);
        const i = b.input || {};
        const key = String(i.command ?? i.file_path ?? i.pattern ?? i.query ?? i.prompt?.slice(0, 200) ?? i.skill ?? i.url ?? JSON.stringify(i).slice(0, 200));
        calls.push({ sid, ts: j.timestamp, folder: d, tool: b.name, key, id: b.id });
      } else if (b.type === 'tool_result' && JSON.stringify(b.content ?? '').includes("'charmap' codec can't encode")) charmap.add(b.tool_use_id);
      if (b.type === 'tool_result' && b.is_error) {
        const txt = Array.isArray(b.content) ? b.content.map((x) => x.text || '').join(' ') : String(b.content ?? '');
        errors.set(b.tool_use_id, txt.replace(/\s+/g, ' ').slice(0, 400));
      }
    }
  }
}

const sessions = new Set(calls.map((c) => c.sid));
const failed = calls.filter((c) => errors.has(c.id));
const out = [];
const say = (s = '') => out.push(s);
const top = (title, rows, n) => {
  say(`\n## ${title}`);
  if (!rows.length) return say('  (none)');
  for (const [k, v] of rows.slice(0, n)) say(`${String(v).padStart(6)}  ${k.slice(0, 170)}`);
};
const count = (arr) => [...arr.reduce((m, k) => m.set(k, (m.get(k) || 0) + 1), new Map())].sort((a, b) => b[1] - a[1]);
const errOf = (re) => [...errors.values()].filter((t) => re.test(t)).length;

say(`# Repeat audit — the last ${days} days (to ${new Date().toLocaleString('en-GB', { timeZone: 'Africa/Cairo' })} Cairo)`);
say(`${files} transcripts, ${sessions.size} sessions, ${calls.length} tool calls, ${failed.length} failed. Each call is counted once: ${copies} copies in forked chats were left out.`);
if (Date.now() < Date.parse('2027-01-10')) say('(Comparing? The report of 19 Dec 2026 counted copies too, and so did the Totals line of 26 Dec: about 105,000 calls that week, not 142,426.)');

say('\n## HOLDING? — the repeats already fixed, counted again (a fix that works keeps these low)');
const sql = calls.filter((c) => /__execute_sql$/.test(c.tool));
const sqlFail = sql.filter((c) => errors.has(c.id));
const rows = [
  ['R1 re-read of a running background task (refusals)', errOf(/\bR1\b/)],
  ['R2 the same PR checks within two minutes (refusals)', errOf(/\bR2\b/)],
  ['R3 a one-file shell read (refusals)', errOf(/\bR3 —/)],
  ['R6 a foreground wait of 30 s or more (refusals)', errOf(/\bR6\b/)],
  ['"File has not been read yet" Edit refusals', errOf(/has not been read yet/i)],
  ['schema-answer: column lookup answered / pre-flight turned back', errOf(/Answered from supabase\/schema|Not run: supabase\/schema/)],
  ['production execute_sql calls / failed', `${sql.filter((c) => /production/.test(c.tool)).length} / ${sqlFail.filter((c) => /production/.test(c.tool)).length}`],
  ['  of the failures, a column or relation that does not exist', [...sqlFail].filter((c) => /does not exist/.test(errors.get(c.id))).length],
  ['staging Supabase permission refusals', errOf(/You do not have permission to perform this action/)],
  ['C12 commit-and-push refusals', errOf(/C12 — this command both commits and pushes/)],
  ['C20 mirror refusals', errOf(/C20 — this push touches/)],
  ['hand-run merge settles (gh pr view … mergedAt)', calls.filter((c) => c.tool === 'Bash' && /gh pr view\b[^\n]*mergedAt/.test(c.key)).length],
  ['hand-run verify-shipped / post-deploy-errors (not after-merge)', calls.filter((c) => c.tool === 'Bash' && /verify-shipped|post-deploy-errors/.test(c.key) && !/after-merge/.test(c.key)).length],
  ['Python \'charmap\' crashes on Arabic (fixed 19 Dec: PYTHONIOENCODING=utf-8, Windows user setting)', charmap.size],
  ['commands typing PYTHONIOENCODING by hand', calls.filter((c) => /^(Bash|PowerShell)$/.test(c.tool) && /PYTHONIOENCODING/.test(c.key)).length],
  ['PDF page reads refused "pdftoppm is not installed" (fixed 16 Dec 05:16 Cairo: poppler installed)', errOf(/pdftoppm is not installed/)],
  ['foreground sleeps (sleep / Start-Sleep)', calls.filter((c) => /^(Bash|PowerShell)$/.test(c.tool) && /\b(?:sleep|Start-Sleep)\s+\d/.test(c.key)).length],
];
for (const [k, v] of rows) say(`${String(v).padStart(9)}  ${k}`);

const norm = (c) => c.replace(/^cd\s+("[^"]+"|\S+)\s*(&&|;)\s*/, '').replace(/"[^"]*"/g, '"S"').replace(/'[^']*'/g, "'S'")
  .replace(/\b[0-9a-f]{7,40}\b/g, 'SHA').replace(/\b\d+\b/g, 'N').replace(/\s+/g, ' ').trim();
const lead = (c) => { const n = norm(c).split(/\s*(?:&&|\|\||;|\|)\s*/)[0]; const w = n.split(' '); return w.slice(0, /^(git|gh|node|pnpm|powershell|pwsh)$/.test(w[0]) ? 3 : 2).join(' '); };
const shell = calls.filter((c) => /^(Bash|PowerShell)$/.test(c.tool));
top('Tools (calls)', count(calls.map((c) => c.tool.replace(/^mcp__[0-9a-f-]{36}__/, 'mcp__<uuid>__'))), 20);
top('Shell: leading command (calls)', count(shell.map((c) => lead(c.key))), 40);
top('Shell: exact normalized commands (calls)', count(shell.map((c) => norm(c.key).slice(0, 170))), 30);
const rel = (f) => f.replace(/\\/g, '/').replace(/^.*?(?:phoenix-workforce|_wt-[^/]+)\//i, '').replace(/^C:\/Users\/satoh\//i, '~/');
top('Read: files read in the most sessions', [...calls.filter((c) => c.tool === 'Read').reduce((m, c) => m.set(rel(c.key), (m.get(rel(c.key)) || new Set()).add(c.sid)), new Map())].map(([k, s]) => [k, s.size]).sort((a, b) => b[1] - a[1]), 25);
top('SQL shapes (first 140 characters)', count(sql.map((c) => c.key.replace(/'[^']*'/g, "'S'").replace(/\b\d+\b/g, 'N').replace(/\s+/g, ' ').slice(0, 140))), 20);
top('Failed calls by tool', count(failed.map((c) => c.tool.replace(/^mcp__[0-9a-f-]{36}__/, 'mcp__<uuid>__'))), 15);
top('Error messages (first 120 characters, numbers and paths blanked)', count([...errors.values()].map((t) => t.replace(/[A-Z]:[\\/][^\s"']+/g, '<path>').replace(/\b\d+\b/g, 'N').slice(0, 120))), 30);
top('Skills', count(calls.filter((c) => c.tool === 'Skill').map((c) => c.key)), 15);

console.log(out.join('\n'));
