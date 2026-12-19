#!/usr/bin/env node
// PostCompact: record how long each compaction summary actually came out, so the short-summary rule
// is measured and never assumed. Added 2026-10-09 — the rule went into ~/.claude/CLAUDE.md at 00:30
// Cairo and the next three summaries were 27,212 / 25,201 / 13,603 characters, i.e. no shorter than
// the 19,218-character baseline, and the documentation says only the PROJECT-root CLAUDE.md is
// re-injected from disk after a compaction (the user-level file is not named either way).
//
// 2026-10-09 06:55 Cairo, deep slowness audit: transcripts show the user-level CLAUDE.md IS
// re-injected after every compaction, and the rule was in context for 17 of the 23 compactions
// after 00:30 — they still wrote a median 19,000 characters. `compact_summary` here is the model's
// WHOLE output: the hidden <analysis> block (stripped before the summary lands in the transcript)
// plus the summary — 400 to 11,000 characters more than the transcript copy. The freeze tracks that
// whole output (about 5 s per 1,000 characters), so the rule was rewritten the same morning to cap
// the analysis and replace the nine default sections, and this hook now records each part and the
// template the summary used, so the rewrite is judged by the numbers.
//
// It writes one line per compaction to ~/.claude/logs/compact-summary-length.jsonl and nothing else:
// no stdout (PostCompact stdout reaches no one), no decision, no side effect on the session.
// PostCompact gives `trigger` (auto|manual) and `compact_summary`.
import { appendFileSync, createReadStream, mkdirSync } from 'node:fs';
import readline from 'node:readline';
import { homedir } from 'node:os';
import path from 'node:path';

const LOG = process.env.COMPACT_LOG_TEST_FILE || path.join(homedir(), '.claude', 'logs', 'compact-summary-length.jsonl'); // the env var: tests only

const read = () =>
  new Promise((resolve) => {
    let s = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (c) => { s += c; });
    process.stdin.on('end', () => resolve(s));
    process.stdin.on('error', () => resolve(s));
    setTimeout(() => resolve(s), 4000).unref?.();
  });

// Split the model's output into the thrown-away analysis and the summary that is kept. Null when the
// output carries no <analysis> block, so a missing tag is never read as a zero-length analysis.
const split = (text) => {
  const m = text.match(/<analysis>([\s\S]*?)<\/analysis>/i);
  if (!m) return { analysisChars: null, summaryChars: text.length };
  return { analysisChars: m[1].trim().length, summaryChars: text.replace(m[0], '').trim().length };
};

// Which shape did the summary take: the four headings the rule asks for, or the built-in nine.
// Judged on the kept summary only, and the default only by a heading at the start of a line
// ("1. Primary Request and Intent:", "## 1. …", "1. **…:**") — 2026-10-09: a four-heading summary
// that quoted the phrase mid-sentence was tagged default-nine, and the daily slowness check alarms
// on any default-nine summary. Same pattern as DEFAULT_SUMMARY_TEMPLATE in phoenix-workforce's
// scripts/slow-audit.mjs.
const DEFAULT_HEADING =
  /^[ \t]*(?:#{1,6}[ \t]*)?(?:\*\*)?(?:\d+\.[ \t]*)?(?:\*\*)?(?:Primary Request and Intent|Key Technical Concepts)\b/im;
const template = (whole) => {
  const text = whole.replace(/<analysis>[\s\S]*?<\/analysis>/i, '');
  if (DEFAULT_HEADING.test(text)) return 'default-nine';
  if (/His words/i.test(text) && /Open items/i.test(text) && /Next step/i.test(text)) return 'rule-four';
  return text ? 'other' : null;
};

// WITHDRAWN lines (owner, 19 Dec 2026: "Add that check"). The summary format (hooks/compact-instructions.txt) asks
// for one "- WITHDRAWN — <claim>; <what is true instead>" line per claim taken back, and every earlier one copied
// word for word. So each compaction counts its own lines and the session's earlier ones, and names any it dropped.
// Same match as session-recall.mjs: a line whose first letters are WITHDRAWN.
const MARK = /^[^\p{L}\n]*WITHDRAWN\b.*$/gmu;
// A "WITHDRAWN — none other." line is a placeholder, not a claim.
const NONE = /^[^\p{L}]*WITHDRAWN\W+(none|nothing|no other|n\/a)\b/iu;
// A heading names no claim: the claims are the bullets under it (19 Dec 2026 scan, all seen in real summaries:
// "**WITHDRAWN (never state again):**", "**Withdrawn claims** (never state again):", "## WITHDRAWN claims").
const HEADING = /^[^\p{L}\n]*withdrawn\b(?:\s+claims?)?[^\p{L}\n]*(?:\([^)\n]*\))?[^\p{L}\n]*$/iu;
const BULLET = /^\s*[-*•]\s+/;
// Several claims may share one line, joined by " · " ("WITHDRAWN (earlier): A (…) · B (…)").
// The list ends at a blank line after its items, at any other line, or at a bullet less indented than its first item
// (19 Dec 2026: "- **Mistake this window:** …" right after an indented list was read as a claim).
const indentOf = (line) => line.match(/^\s*/)[0].length;
const marks = (text) => { const out = []; let under = false; let seen = false; let depth = -1;
  for (const line of String(text).replace(/<analysis>[\s\S]*?<\/analysis>/i, '').split('\n')) {
    if (HEADING.test(line)) { under = true; seen = false; depth = -1; continue; }
    if (under && BULLET.test(line)) { if (depth < 0) depth = indentOf(line); else if (indentOf(line) < depth) under = false; }
    const item = under && BULLET.test(line);
    if (/^[^\p{L}\n]*WITHDRAWN\b/u.test(line)) { if (!item) under = false; else seen = true;
      if (!NONE.test(line)) line.split(' · ').forEach((p, i) => out.push(i ? 'WITHDRAWN — ' + p : p)); continue; }
    if (item) { seen = true; const t = line.replace(BULLET, ''); if (!/^(none|nothing)\b/i.test(t)) t.split(' · ').forEach((p) => out.push('WITHDRAWN — ' + p)); continue; }
    if (under && (line.trim() || seen)) under = false; }
  return out.filter((m) => keyOf(m)); }; // a bare "WITHDRAWN —" names nothing
// Only the CLAIM is compared - the part before ";" or "That was wrong" - since what is true instead gets reworded most.
const claimOf = (m) => m.replace(/^[^\p{L}]+/u, '').replace(/^WITHDRAWN\W*/i, '').split(/;|\bthat was wrong\b|\bwhat is true\b/i)[0];
const keyOf = (m) => claimOf(m).replace(/[*`]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim().slice(0, 160);
// The same claim reworded is still kept (2026-12-19: one session's three summaries wrote "122 module rule files"
// three different ways).
const STOPW = new Set(['the', 'and', 'was', 'were', 'that', 'this', 'with', 'for', 'already', 'taken', 'back', 'plainly', 'said', 'reply', 'him', 'his', 'not', 'are', 'but']);
const wordsOf = (k) => [...new Set(k.split(' ').filter((w) => (w.length > 2 || /^\d+$/.test(w)) && !STOPW.has(w)))].slice(0, 20);
// CONSERVATIVE on purpose (19 Dec scan of 509 summaries: every looser rule flagged claims that were kept, only
// reworded - "the spare restarted (17:47)" for a 20-word original). A claim counts as kept when it shares two
// meaningful words with one WITHDRAWN line of the new summary, so a drop it names is a real one; it can miss some.
const sameClaim = (a, b) => { const wa = wordsOf(a); const wb = wordsOf(b); if (!wa.length || !wb.length) return a === b; const B = new Set(wb); const shared = wa.filter((w) => B.has(w)).length; return shared >= 2 || (shared >= 1 && Math.min(wa.length, wb.length) === 1); };
const distinct = (keys) => keys.reduce((out, k) => (out.some((o) => sameClaim(o, k) || sameClaim(k, o)) ? out : [...out, k]), []);
const textOf = (c) => (typeof c === 'string' ? c : Array.isArray(c) ? c.filter((x) => x?.type === 'text').map((x) => x.text).join('\n') : '');

/** WITHDRAWN keys from the session's EARLIER summaries; null when the transcript cannot be read in time. */
export async function earlierMarks(file, current, deadline = Date.now() + 4500) {
  if (!file) return null;
  const now = String(current).trim();
  // This compaction's own summary may already be in the transcript: it is the one holding a passage from the
  // MIDDLE of it. Never the end - every stored summary ends in the same "If you need specific details…" trailer.
  const mid = Math.floor(now.length / 2);
  const own = now.length > 400 ? now.slice(mid, mid + 160) : now;
  const keys = [];
  try {
    let n = 0;
    for await (const l of readline.createInterface({ input: createReadStream(file, { highWaterMark: 1 << 20 }), crlfDelay: Infinity })) {
      if ((++n & 1023) === 0 && Date.now() > deadline) return null;
      if (!l.includes('"isCompactSummary":true')) continue;
      let j;
      try { j = JSON.parse(l); } catch { continue; }
      if (j.isSidechain) continue;
      const t = textOf(j.message?.content);
      if (own && t.includes(own)) continue; // this compaction's own summary, if already written
      for (const m of marks(t)) keys.push(keyOf(m));
    }
  } catch { return null; }
  return distinct(keys);
}

export function withdrawnCheck(summary, prior) {
  const mine = marks(summary).map(keyOf);
  const dropped = prior ? prior.filter((k) => !mine.some((m) => sameClaim(k, m))) : null;
  return {
    withdrawnLines: mine.length,
    priorWithdrawn: prior ? prior.length : null,
    droppedWithdrawn: dropped ? dropped.length : null,
    droppedSample: dropped?.length ? dropped[0].slice(0, 120) : undefined,
  };
}

try {
  const raw = await read();
  let j = {};
  try { j = JSON.parse(raw || '{}'); } catch { /* a shape we do not know is still worth a line */ }
  const summary = typeof j.compact_summary === 'string' ? j.compact_summary : '';
  const parts = split(summary);
  const withdrawn = withdrawnCheck(summary, await earlierMarks(j.transcript_path, summary));
  const cairo = new Date().toLocaleString('en-GB', { timeZone: 'Africa/Cairo', hour12: false });
  mkdirSync(path.dirname(LOG), { recursive: true });
  appendFileSync(
    LOG,
    JSON.stringify({
      atCairo: cairo,
      at: new Date().toISOString(),
      trigger: j.trigger ?? null,
      chars: summary.length, // the whole output, analysis included - comparable with older lines
      words: summary ? summary.trim().split(/\s+/).length : 0,
      analysisChars: parts.analysisChars,
      summaryChars: parts.summaryChars,
      template: template(summary),
      sessionId: j.session_id ?? null,
      cwd: j.cwd ?? null,
      // the targets the rule asks for, so a later reader needs no other file to judge the line
      targetChars: 8000,
      ceilingChars: 10000,
      overCeiling: summary.length > 10000,
      summaryOverCeiling: parts.summaryChars > 10000,
      sawSummaryField: typeof j.compact_summary === 'string',
      ...withdrawn,
    }) + '\n',
    'utf8',
  );
} catch {
  // a logging hook never interferes with a compaction
}
process.exit(0);
