#!/usr/bin/env node
// A session that is asked something mid-way answers like someone who was there.
//
// WHY (2026-12-16, owner: in the middle of a session he asks a question and it feels like the first time
// it has ever worked on the project). Measured over the four days before:
//   1. A long session is compacted over and over (385 times in four days, one session 34 times). 300,000
//      tokens become a ~9,000-character summary, and nothing sent the session back to the full transcript
//      before it answered. His own earlier messages were the first thing to go.
//   2. The module-memory and trap hooks deliver "once per session" and remember that in
//      ~/.claude/relay/state. A compaction wiped the text out of the context but not the "seen" mark, so
//      those rules never came back for the rest of the session.
//   3. He writes in Egyptian Arabic. Of 1,010 module keywords 20 were Arabic: 8 of 84 Arabic messages
//      reached a module, against 355 of 988 English ones. And nothing searched the memory notes at all.
//   4. (found the same night) WHAT A SESSION TAKES BACK IS LOST. Every compaction writes a new summary from
//      the last one, under a size cap. In a court case a session told him at 01:57 that a claim was wrong and
//      must never be used; four summaries carried that, the fifth dropped it, and at 03:40 it gave him the same
//      claim as "new, in your favour", with a line for the lawyer. And the story came only with his NEXT
//      message, so a session compacted in the middle of its work finished that work without it.
//
// WHAT
//   compact (SessionStart, source compact): clears the "seen" marks (keeps "touched", which the memory
//     fold files notes by), scans the transcript once and hands over, AT ONCE, so work it was in the middle
//     of goes on with it: WHAT IT TOOK BACK (the sentences where a reply withdrew a claim, word for word,
//     English and Egyptian Arabic) and THE STORY (every message he typed with the line each answer opened
//     with). It has its own entry in settings.json, not a seat in session-start-hooks.json: that runner holds
//     all its hooks under one 9,000-character cap, and after a compaction it is already full.
//   prompt (UserPromptSubmit): hands the same over with his next message if the transcript does not show it
//     arrived at the compaction; with any message, names the modules and memory notes it is about, Arabic
//     included (lib/recall-glossary.mjs). Each note or module is named once until the next compaction.
//
// Only ever adds context, under CAP characters (Claude Code swaps anything over ~10,000 for a 2 KB
// preview). Fails open and silent. PHX_RECALL_OFF=1 stands it down.
//
//   node session-recall.mjs --explain "<message>" [folder]   what a message would bring up there
//   node session-recall.mjs --story <transcript>      the story of a transcript
//   node session-recall.mjs --selftest
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { toEnglish, lookup, plainArabic, slips } from './lib/recall-glossary.mjs';

const HOME = process.env.USERPROFILE || os.homedir();
// A cloud session is a clone of the repo with no laptop behind it: it reads the memory mirror the repo
// carries, and its own rules files, which are as new as its clone. There this file runs as the copy
// `scripts/sync-cloud-context.mjs` pins in .claude/cloud-context/laptop-hooks/, started by the repo's
// .claude/hooks/session-recall-cloud.mjs. Change it HERE, on the laptop; the mirror carries it over.
const CLOUD = process.env.CLAUDE_CODE_REMOTE === 'true';
const PRIMARY = CLOUD ? (process.env.CLAUDE_PROJECT_DIR || process.cwd()) : 'F:\\Phoenix Workforce\\phoenix-workforce';
const MEMORY = CLOUD
  ? path.join(PRIMARY, '.claude', 'cloud-context', 'memory-mirror')
  : path.join(HOME, '.claude', 'projects', 'F--Phoenix-Workforce-phoenix-workforce', 'memory');
const PROJECTS = path.join(HOME, '.claude', 'projects');
const KIN_MAX = 45;
const STATE_DIR = path.join(HOME, '.claude', 'state', 'recall');
const SEEN_DIR = path.join(HOME, '.claude', 'relay', 'state');
const RULES_INDEX = path.join(STATE_DIR, 'rules-index.json');
const VOCAB_INDEX = path.join(STATE_DIR, 'vocab-index.json');
const CAP = 9000;
// Story shortened 2026-12-19 (owner: "shorten the story-so-far block"): rows ~400 -> ~300 chars and a shorter
// header, so 3,900 chars carry as many messages as 5,200 did. Old code: session-recall.mjs.bak-20261219-pre-story.
const STORY_CAP = 3900;
const LEDGER_CAP = 3200;
const HANDED = 'YOU ARE MID-SESSION WITH THE OWNER';
export const TOOK_BACK_HEADER = 'WHAT YOU TOOK BACK HERE — said here, checked, found WRONG (your summary may have dropped it). Never state one again, even if the same data seems to show it; only newer evidence can overturn one, and then say so openly.';
const KEEP_MS = 14 * 864e5;
const SCAN_MS = 9000;

const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const writeJson = (f, v) => {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const tmp = `${f}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(v));
  fs.renameSync(tmp, f);
};
const cleanId = (s) => String(s || '').replace(/[^\w.-]/g, '').slice(0, 64);
const oneLine = (s, n) => { const t = String(s || '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n).trimEnd()}…` : t; };

/** His own words: harness envelopes (<task-notification>, <system-reminder>, …) and file blobs cut out. */
export function ownWords(prompt) {
  let t = String(prompt || '');
  t = t.replace(/<([a-z][a-z0-9]*(?:-[a-z0-9]+)+)(?=[\s/>])[^>]*>[\s\S]*?(<\/\1>|$)/g, ' ').replace(/<\/?pasted_content[^>]*>/g, ' ');
  t = t.replace(/\[SYSTEM NOTIFICATION[^\]\n]*\][\s\S]*?(?:\n[ \t]*\n|$)/g, ' ').trim();
  return /^(\[Request interrupted|Tool loaded\.|Stop hook feedback|This session is being continued|Caveat:)/.test(t) ? '' : t;
}

// ---------------------------------------------------------------- the story of this session

const cairo = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Cairo', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false });
const textOf = (c) => (typeof c === 'string' ? c : Array.isArray(c) ? c.filter((x) => x?.type === 'text').map((x) => x.text).join(' ') : '');

/** The line an answer opened with: his "**Next step:**" line names what finished; else its first words. */
export function gist(text) {
  const lines = String(text).split('\n').map((l) => l.replace(/[*#>`]/g, '').trim()).filter((l) => l && !l.startsWith('⚠'));
  const step = lines.find((l) => /^next step:/i.test(l));
  // An offer ("still open", "Idea:") is not something that was done: the story takes the reply's next line.
  const offer = /^next step:\s*(still open|nothing is waiting on you)/i.test(step || '');
  const did = offer ? '' : step?.replace(/^next step:\s*(nothing needs you\s*[—-]\s*)?/i, '') || '';
  const rest = lines.find((l) => !/^next step:/i.test(l)) || '';
  return oneLine([did, rest].filter(Boolean).join(' | '), 190);
}

/**
 * A sentence that withdraws something the session had said. Not his own words, and not a fix it describes.
 * Widened 2026-12-16: over 12,986 replies of seven days, the first net missed about one self-correction in three —
 * "I told you 11, but it is 9", "I had that wrong", "slightly under my earlier figure", "كنت غلطان". It stays a NET:
 * the wording rule and the summary's WITHDRAWN lines (~/.claude/CLAUDE.md) are what carry one worded vaguely.
 */
const TOOK_BACK = new RegExp([
  /\bi (was|got (it|that|this|them)|had (it|that|this|them)) wrong\b/,
  /\b(things?|something|parts?|figures?|numbers?|claims?|one|what) i (got|had) wrong\b|\bgot (one|two|three|some|a few) (things?|figures?|parts?) wrong\b/,
  /\b(that|this|it|they|these|those|both) (was|were) (wrong(?! of me)|not true|incorrect|my mistake|a mistake)\b/,
  /\b(that|this)( one)? (is|was) my (own )?(mistake|error)\b/,
  /\bi (told you|said|reported|wrote)\b.{0,160}\b(wrong|not true|incorrect|so i don't know that)\b/,
  /\bi (told you|said|reported|gave you)\b[^.]{1,140}[,;] ?(but )?(it|that|they|there|he|she)( is|'s|’s| are|'re|’re| was| were)\b/,
  /\bi (told you|said|reported|gave you)\b.{0,60}\b(that )?i (hadn't|hadn’t|had not|didn't|didn’t|did not|never) (check|verif|read|open)/,
  /\bmy (earlier|previous|last|own|first (answer|count|figure|number|reading|claim|diagnosis|report|estimate)) [^.]{0,110}\b(wrong|incorrect|missed|overclaim\w*|overstat\w*|too (high|low|broad|strong)|was off)\b/,
  /\b(under|over|above|below|than|from|not) (my (earlier|previous|last|first) (answer|count|figure|number|estimate|claim|total)|the \S+ i (reported|told you|gave you|quoted))\b/,
  /\b(not|isn't|isn’t|wasn't|wasn’t) (what|as) i (said|told you|reported|wrote)\b|\bcontrary to what i\b/,
  /\b(take|taking) (that|it|this) back\b|\b(ignore|disregard) (what i|my (earlier|last|previous))\b|\bscratch that\b/,
  /\bi (over(claimed|stated|counted)|under(stated|counted)|double.?counted|misread|misjudged|misreported|was too (broad|quick|strong|confident|optimistic|sure))\b|\b(my|the) \w+ overclaims?\b/,
  /\bcorrect(ing|ed)? (one |a |my |that |this )?(wrong |earlier |own |false )?(claim|statement|myself)\b|\b(one|a|two|three) (wrong|false|incorrect) (claims?|statements?)\b/,
  /\bcorrections? to (what i|my|an earlier)\b|[…—–:;,.(] ?correction:/,
  /^(a |one |my )?correction\b(?! (is|was|has|plan|letter|form|notice))/,
  // "I said D: would keep 5 GB. It leaves 2.6." — a claim brought back up in the past tense is being revised.
  /(^|: )(earlier,? |before,? )?i (said|told you|reported|guessed|assumed|thought)\b(?! (so|yes|no|above|that above|in)\b)/,
  /\bi (said|told you|reported) [^.]{1,60}\b(before|earlier|a moment ago)\b/,
  /\bwhat i (said|told you|reported|flagged|wrote|claimed)( \w+)? (turns? out|turned out|was|were|is|isn't|wasn't)\b/,
  /^\W*withdrawn\b/,
  /غلط مني|غلطة مني|(^|[^ء-ي])(و|ف)?(أنا |انا )?غلطت|(^|[^ء-ي])(و|ف)?كانت? غلط|(^|[^ء-ي])(و|ف)?(أنا |انا )?كنت غلطان|غلطتي|تصحيح ?لكلامي|^تصحيح\b|حسبت .{0,40}غلط|قلت ?لك.{0,160}(غلط|مش صح|مش مظبوط|مش دقيق|(بس|لكن|و) ?طلع|والصح|والحقيقة)/,
  /كلامي.{0,40}(غلط|مش صح|مش دقيق|مش مظبوط)|اللي (قلته|قلتها|قلتهولك|اديته|اديتهولك|ادتهولك).{0,90}(غلط|مش صح|مش مظبوط|مش دقيق)|(برجع|رجعت|راجع|هرجع) في (كلامي|الكلام)|(بسحب|سحبت|اسحب|أسحب) (كلامي|الكلام)|مش زي ما قلت|(أنا |انا )?اتلخبطت/,
].map((r) => r.source).join('|'), 'i');

/** Every passage of a reply where it took something back: the sentence, with the ones around it that say what. */
export function tookBack(text) {
  const parts = [];
  for (const raw of String(text).replace(/```[\s\S]*?```/g, ' ').split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    if (/^\|/.test(line)) { parts.push({ t: '', gap: true }); continue; } // a table row reads as noise on its own
    const head = /^#{1,6}\s/.test(line);
    const plain = line.replace(/^#{1,6}\s+|^[-*]\s+|^\d+[.)]\s+/g, '').replace(/[*`]/g, '');
    for (const t of plain.split(/(?<=[.!?؟])\s+/)) if (t.trim()) parts.push({ t: t.trim(), head });
  }
  const keep = new Set();
  parts.forEach((p, i) => {
    if (p.gap || !TOOK_BACK.test(p.t)) return;
    const opens = p.head || /:$/.test(p.t); // "## Correction to my report": what follows says what
    keep.add(i);
    if (!opens && i && !parts[i - 1].gap && !parts[i - 1].head) keep.add(i - 1);
    for (let k = i + 1; k <= i + (opens ? 5 : 1) && k < parts.length && !parts[k].gap && !parts[k].head; k++) keep.add(k);
  });
  const out = [];
  let last = -2;
  for (const i of [...keep].sort((a, b) => a - b)) {
    if (i === last + 1) out[out.length - 1] += ` ${parts[i].t}`; else out.push(parts[i].t);
    last = i;
  }
  return out.map((t) => oneLine(t, 460));
}

const tokens = (t) => new Set(String(t).toLowerCase().replace(/withdrawn/g, ' ').match(/[\p{L}\p{N}]{3,}|\p{N}+/gu) || []);
const alike = (a, b) => { let n = 0; for (const w of a) if (b.has(w)) n++; return n / Math.max(1, Math.min(a.size, b.size)); };

/**
 * The withdrawn claims as text under `cap`: the summaries' own WITHDRAWN lines first (the model wrote them with the
 * whole window in view, so they carry the claims the word net cannot see, and each says what is true instead), then
 * the sentences told to him in a finished answer, the newest first. Every summary of the session counts, not only
 * the last: a mark one summary made stays, even when the next one drops it.
 */
export function ledgerText(rows, cap = LEDGER_CAP) {
  const uniq = [];
  for (const r of [...rows].reverse()) { // the newest wording wins
    const w = tokens(r.text);
    // A mark shares only half its words with the sentence it came from; two marks that close are two claims.
    const twin = uniq.find((u) => alike(u.w, w) >= (Boolean(u.mark) !== Boolean(r.mark) ? 0.5 : 0.75));
    if (twin) {
      // A mark says both halves in one line: it stands for the sentence it was made from, never the other way round.
      if (r.mark && !twin.mark) Object.assign(twin, r, { w });
      twin.final ||= r.final;
      continue;
    }
    uniq.push({ ...r, w });
  }
  const line = (r) => `- ${r.at ? `${cairo.format(new Date(r.at))} — ` : ''}${r.text}`;
  const picked = [];
  let used = 0;
  for (const r of [...uniq.filter((x) => x.mark), ...uniq.filter((x) => !x.mark && x.final), ...uniq.filter((x) => !x.mark && !x.final)]) {
    const n = line(r).length + 1;
    if (used + n > cap) continue;
    used += n;
    picked.push(r);
  }
  const left = uniq.length - picked.length;
  picked.sort((a, b) => String(a.at).localeCompare(String(b.at)));
  return [...picked.map(line), ...(left ? [`- (${left} more in the transcript: Grep it for "was wrong", "correction", "غلط مني")`] : [])].join('\n');
}

/** Every message he typed, in order, with what the session answered. Reads a transcript once. */
export async function scanStory(file, deadline = Date.now() + SCAN_MS) {
  const turns = [];
  turns.compactions = 0;
  turns.withdrawn = [];
  const seen = new Set();
  let reply = '';
  const close = () => { if (turns.length && reply) turns[turns.length - 1].did = gist(reply); reply = ''; };
  const add = (raw, at) => {
    const said = ownWords(raw);
    if (!said) return;
    const key = `${at}|${said.slice(0, 80)}`;
    if (seen.has(key)) return;
    seen.add(key);
    close();
    turns.push({ at, said: oneLine(said, 400), did: '' });
  };
  let n = 0;
  for await (const l of readline.createInterface({ input: fs.createReadStream(file, { highWaterMark: 1 << 20 }), crlfDelay: Infinity })) {
    if ((++n & 1023) === 0 && Date.now() > deadline) break;
    if (l.includes('"subtype":"compact_boundary"')) { turns.compactions++; continue; }
    const user = l.includes('"type":"user"');
    const said = l.includes('"type":"assistant"') && l.includes('"type":"text"');
    const queued = l.includes('"queued_command"');
    if (!user && !said && !queued) continue;
    if (user && l.includes('"tool_use_id"') && !queued) continue;
    let j;
    try { j = JSON.parse(l); } catch { continue; }
    if (j.isCompactSummary && !j.isSidechain) {
      // The compaction rules in ~/.claude/CLAUDE.md have a summary mark a claim it took back "WITHDRAWN — …".
      for (const w of textOf(j.message?.content).match(/^[^\p{L}\n]*WITHDRAWN\b.*$/gmu) || []) turns.withdrawn.push({ at: j.timestamp, text: oneLine(w.replace(/^[^\p{L}]+|[*`]/gu, ''), 460), final: true, mark: true });
      continue;
    }
    if (j.isSidechain || j.isMeta) continue;
    if (j.type === 'attachment') {
      const a = j.attachment;
      if (a?.type === 'queued_command' && a.origin?.kind === 'human') add(textOf(a.prompt), a.timestamp || j.timestamp);
    } else if (j.type === 'user' && !j.toolUseResult) add(textOf(j.message?.content), j.timestamp);
    else if (j.type === 'assistant') {
      const t = textOf(j.message?.content);
      if (!t.trim()) continue;
      reply = t;
      for (const w of tookBack(t)) turns.withdrawn.push({ at: j.timestamp, text: w, final: /next step:/i.test(t) });
    }
  }
  close();
  return turns;
}

/** The story as text under `cap`: the first two messages, then as many of the latest as fit. */
export function storyText(turns, cap = STORY_CAP) {
  const row = (t) => `- ${t.at ? `${cairo.format(new Date(t.at))} ` : ''}“${oneLine(t.said, 140)}”${t.did ? ` → ${oneLine(t.did, 140)}` : ''}`;
  if (!turns.length) return '';
  const head = turns.slice(0, 2).map(row);
  let used = head.join('\n').length;
  const tail = [];
  let i = turns.length - 1;
  for (; i >= 2; i--) {
    const r = row(turns[i]);
    if (used + r.length + 1 > cap) break;
    used += r.length + 1;
    tail.unshift(r);
  }
  const left = i - 1;
  return [...head, ...(left > 0 ? [`- (${left} more — in the transcript)`] : []), ...tail].join('\n');
}

// ---------------------------------------------------------------- what memory holds about a message

const STOP = new Set(('the a an and or of to in on at for with from by is are was be it its this that these those as not no never always only every each one two '
  + 'he she his her him they them their you your we our i me my do does did done how what why when where who which can could will would should must may might '
  + 'make made get got give show tell see look read check find fix add new now then than so if but all any some more most very also just still yet too into out up down over '
  + 'use used using need needs want work works working works run runs page pages screen thing things please ok yes go let same other own set put time day days '
  + 'after before again first last next back off own per via has have had been being were there here about deep audit full real live open close closed close '
  + 'merge green pr branch worktree retire delete continue send put start stop ready ok thing way many much because since while phoenix owner rule rules file files note word words 2026 system list manager result error cause session saved told person people message question answer asked sent date company production account dec nov oct sep aug jul jun apr mar feb jan anyone someone everyone anything something nothing enter entered bring create created change changed exactly outside under local locally main automate took didn').split(/\s+/));

const stem = (w) => (w.length > 4 && w.endsWith('ies') ? `${w.slice(0, -3)}y` : w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w);
export const words = (s) => [...new Set((String(s).toLowerCase().match(/[a-z][a-z0-9]{2,}/g) || []).filter((w) => !STOP.has(w)).map(stem).filter((w) => !STOP.has(w)))];

/**
 * The memory a folder's sessions call their own: the folder's, or the nearest folder above it that has one (a
 * worktree, a sub-folder), else Phoenix's. Since 31 Dec 2026 it only says which notes are AT HOME: every
 * folder's notes are searched (allNotes).
 */
export function memoryFor(cwd, projects = PROJECTS) {
  const c = String(cwd || '');
  if (CLOUD || !c || /phoenix workforce/i.test(c)) return { dir: MEMORY, phoenix: true };
  for (let at = path.resolve(c); path.dirname(at) !== at; at = path.dirname(at)) {
    const own = path.join(projects, at.replace(/[^A-Za-z0-9]/g, '-'), 'memory');
    if (fs.existsSync(path.join(own, 'MEMORY.md'))) return { dir: own, phoenix: false };
  }
  return { dir: MEMORY, phoenix: true };
}

/** A folder's notes as one family: the module family its first word names, else a family of its own. */
export function folderFamily(key, families) {
  const first = String(key).replace(/^[A-Za-z]--/, '').split('-')[0].toLowerCase();
  return families.has(first) ? first : `~${key.replace(/-/g, '_')}`;
}

/** What a folder is about, in one word: the first of its name, as `words` writes it. */
const firstWord = (dir) => path.basename(path.dirname(dir)).replace(/^[A-Za-z]--(Users-[^-]+-)?((Downloads|Desktop|Documents)-)?/, '').split('-')[0];
export const subjectOf = (dir) => words(firstWord(dir))[0] || '';

/**
 * The notes on this session's subject that were written in OTHER folders, by name: the folder's own subject
 * once, and any folder's subject he names. No matching to miss: most of his messages are short or in Arabic, and
 * over 45 real ones the word search alone found a note for four.
 */
export function kin(pool, own, ask, shown) {
  const about = new Set(own === MEMORY ? [] : [subjectOf(own)]);
  const folders = new Set(pool.map((n) => n.dir).filter((d) => d !== MEMORY).map(subjectOf));
  for (const w of ask.flat()) if (folders.has(w)) about.add(w);
  about.delete('');
  const lines = [];
  for (const s of about) {
    if (shown.has(`k:${s}`)) continue;
    const called = firstWord([own, ...pool.map((n) => n.dir)].find((d) => d !== MEMORY && subjectOf(d) === s));
    const by = new Map();
    for (const n of pool) {
      if (n.dir === own || !(words(n.f.replace(/[-.]/g, ' ')).includes(s) || (n.dir !== MEMORY && subjectOf(n.dir) === s))) continue;
      by.set(n.dir, [...(by.get(n.dir) || []), n]);
    }
    if (by.size) shown.add(`k:${s}`);
    for (const [dir, notes] of by) {
      const names = notes.sort((a, b) => b.t - a.t).map((n) => n.f.slice(0, -3));
      lines.push(`- Also written on ${called}, in another folder (${names.length}, newest first) ${dir}${path.sep}: ${names.slice(0, KIN_MAX).join(', ')}${names.length > KIN_MAX ? `, and ${names.length - KIN_MAX} older` : ''}`);
    }
  }
  return lines;
}

/** Every folder that keeps notes, the session's own first. A throwaway run in a temp folder is not his work. */
function noteFolders(own, projects = PROJECTS) {
  if (CLOUD) return [MEMORY];
  const out = new Set([own, MEMORY]);
  try {
    for (const d of fs.readdirSync(projects)) {
      if (/AppData-Local-Temp/i.test(d)) continue;
      const dir = path.join(projects, d, 'memory');
      if (fs.existsSync(path.join(dir, 'MEMORY.md'))) out.add(dir);
    }
  } catch {}
  return [...out];
}

/**
 * One pool of notes, whatever folder they were written in (owner, 31 Dec 2026: "why do I feel that your memory
 * is zero"). Until then a session searched ONE folder. Two things went wrong. A subject worked on from two
 * folders was split, and neither half saw the other. And a word's weight is ln(number of notes): the limits in
 * rankNotes were set on 2,000 notes, and in a folder of 10 or 60 no message could reach them, so those sessions
 * were handed nothing at all. In one pool a word weighs the same everywhere.
 */
export function allNotes(own, projects = PROJECTS) {
  const filed = readJson(path.join(PRIMARY, 'scripts', 'module-memory', 'assignments.json'), {});
  const families = new Set(Object.values(filed).map(family));
  const seen = new Set();
  const pool = [];
  for (const dir of noteFolders(own, projects)) {
    const m = dir === MEMORY ? null : folderFamily(path.basename(path.dirname(dir)), families);
    for (const n of notesIndex(dir)) {
      const twin = `${n.f}|${n.d}`; // a folder copied to another drive carries its notes with it
      if (seen.has(twin)) continue;
      seen.add(twin);
      pool.push({ ...n, dir, away: dir === MEMORY && own !== MEMORY, m: m ?? filed[n.f.slice(0, -3)] });
    }
  }
  return { pool, home: own === MEMORY ? null : folderFamily(path.basename(path.dirname(own)), families) };
}

/** name + description of every memory note, cached until the folder changes. */
function notesIndex(dir = MEMORY) {
  const INDEX = path.join(STATE_DIR, `notes-index-${path.basename(path.dirname(dir)).slice(0, 80)}.json`);
  let stamp = 0;
  try { stamp = fs.statSync(dir).mtimeMs; } catch { return []; }
  const hit = readJson(INDEX, null);
  if (hit?.stamp === stamp && hit.v === 3) return hit.notes;
  const notes = [];
  for (const f of fs.readdirSync(dir)) {
    if (!f.endsWith('.md') || /^MEMORY/.test(f)) continue;
    let head = '', t = 0;
    try {
      const fd = fs.openSync(path.join(dir, f), 'r');
      const b = Buffer.alloc(1600);
      head = b.toString('utf8', 0, fs.readSync(fd, b, 0, 1600, 0));
      t = Math.round(fs.fstatSync(fd).mtimeMs / 1000);
      fs.closeSync(fd);
    } catch { continue; }
    const d = /^description:\s*(.+)$/m.exec(head);
    notes.push({ f, t, d: oneLine((d?.[1] || '').replace(/^["']|["']\s*$/g, ''), 230) });
  }
  try { writeJson(INDEX, { v: 3, stamp, notes }); } catch {}
  return notes;
}

/** The commit origin/main points at, read from .git without starting git. */
function mainRev() {
  const git = path.join(PRIMARY, '.git');
  try { return fs.readFileSync(path.join(git, 'refs', 'remotes', 'origin', 'main'), 'utf8').trim(); } catch {}
  try { return /^([0-9a-f]{40}) refs\/remotes\/origin\/main$/m.exec(fs.readFileSync(path.join(git, 'packed-refs'), 'utf8'))?.[1] || ''; } catch { return ''; }
}

/** One rule bullet as an index entry: its bold headline names it. */
function ruleOf(module, line) {
  const head = /\*\*(.+?)\*\*/.exec(line)?.[1];
  return head ? { m: module, f: head.replace(/[*`]/g, ''), d: oneLine(line.replace(/[*`]/g, ''), 900) } : null;
}

/** The rules of the checkout this session runs in (cloud: the clone is the newest copy it has). */
function rulesOnDisk() {
  const dir = path.join(PRIMARY, '.claude', 'rules');
  return fs.readdirSync(dir).filter((f) => f.endsWith('.md')).flatMap((f) => fs.readFileSync(path.join(dir, f), 'utf8').split(/\r?\n/)
    .filter((l) => l.startsWith('- ')).map((l) => ruleOf(f.slice(0, -3), l.slice(2))).filter(Boolean));
}

/**
 * Every module rule as it stands on origin/main — the shared checkout can sit days behind, and a session
 * there reads the old files. One git call per new commit, then cached.
 */
function rulesIndex() {
  if (CLOUD) return rulesOnDisk();
  const rev = mainRev();
  if (!rev) return [];
  const hit = readJson(RULES_INDEX, null);
  if (hit?.rev === rev) return hit.rules;
  const out = execFileSync('git', ['-C', PRIMARY, 'grep', '-E', '^- ', rev, '--', '.claude/rules'], { encoding: 'utf8', windowsHide: true, timeout: 5000, maxBuffer: 64 << 20, stdio: ['ignore', 'pipe', 'ignore'] });
  const rules = [];
  for (const l of out.split(/\r?\n/)) {
    const m = /^[0-9a-f]{40}:\.claude\/rules\/([\w-]+)\.md:- (.*)$/.exec(l);
    const rule = m && ruleOf(m[1], m[2]);
    if (rule) rules.push(rule);
  }
  try { writeJson(RULES_INDEX, { rev, rules }); } catch {}
  return rules;
}

/** Every word the notes, the rules and the module keywords use, and in how many entries; kept until they change. */
async function vocabulary(pool) {
  let rules = [];
  try { rules = rulesIndex(); } catch {}
  const stamp = `${pool.length}|${pool.reduce((t, n) => Math.max(t, n.t || 0), 0)}|${rules.length}`;
  const hit = readJson(VOCAB_INDEX, null);
  if (hit?.stamp === stamp) return { count: new Map(hit.words), keys: new Set(hit.keys) };
  const count = new Map();
  const add = (t) => { for (const w of new Set(String(t).toLowerCase().match(/[a-z]{3,}/g) || [])) count.set(w, (count.get(w) || 0) + 1); };
  for (const n of pool) add(`${n.f.replace(/[-.]/g, ' ')} ${n.d}`);
  for (const r of rules) add(`${r.f} ${r.d}`);
  const keys = new Set(pool.filter((n) => n.dir !== MEMORY).map((n) => firstWord(n.dir).toLowerCase()));
  try {
    const lib = await import(pathToFileURL(path.join(PRIMARY, 'scripts', 'module-memory', 'modules.mjs')).href);
    for (const m of lib.MODULES) for (const k of m.keywords) if (/^[a-z]{5,}$/i.test(k)) keys.add(k.toLowerCase());
  } catch {}
  for (const k of keys) if (!count.has(k)) count.set(k, 1);
  try { writeJson(VOCAB_INDEX, { stamp, words: [...count], keys: [...keys] }); } catch {}
  return { count, keys };
}

// One letter typed for another is a slip when the keys touch or both are vowels ("aegus", "womething"). Any other
// swap makes a different word ("attack" is not "attach"), so it costs two.
const KEYS = new Map(['qwertyuiop', 'asdfghjkl', 'zxcvbnm'].flatMap((r, y) => [...r].map((k, x) => [k, [x + y * 0.5, y]])));
const swapCost = (a, b, vowels = true) => {
  if (vowels && /[aeiou]/.test(a) && /[aeiou]/.test(b)) return 1;
  const [p, q] = [KEYS.get(a), KEYS.get(b)];
  return p && q && Math.abs(p[0] - q[0]) <= 1 && Math.abs(p[1] - q[1]) <= 1 ? 1 : 2;
};
// Real words the notes happen not to use, one slip from a word they do.
const REAL = new Set('doable specially'.split(' '));

/**
 * His spelling, forgiven (owner, 31 Dec 2026: "Forgive my spelling"): "aegus" found nothing, and "pharamcy",
 * "datbase" and "missisng" are all his. Only a word nothing here has ever used is touched, and it becomes the
 * nearest word that is used: one slip from it, two in a word of nine letters or more. A name, or Arabic typed in
 * English letters, sits near an ordinary word by accident, so a short word may only become a subject (a folder or
 * a module keyword), and a longer one only a word at least three entries use. Paths, branches and codes stay.
 */
export function respell(text, { count, keys }) {
  const stems = new Set([...count.keys()].map(stem));
  const known = (w) => REAL.has(w) || STOP.has(w) || STOP.has(stem(w)) || stems.has(stem(w));
  const fixed = [];
  const out = String(text).replace(/(?<![\w/\\.@-])[A-Za-z]{4,24}(?![\w/\\@]|[.-]\w)/g, (raw) => {
    const w = raw.toLowerCase();
    if (known(w)) return raw;
    let best = '';
    for (const t of [w.replace(/(.)\1{2,}/g, '$1$1'), w.replace(/(.)\1{2,}/g, '$1')]) if (t !== w && known(t)) { best = t; break; }
    if (!best && w.length >= 5) {
      const max = w.length >= 9 ? 2 : 1;
      let near = max + 1, uses = 0;
      const consider = (k, n) => {
        if (Math.abs(k.length - w.length) > max || (k[0] !== w[0] && w.length < 7)) return;
        const d = slips(w, k, max, (x, y) => swapCost(x, y, w.length !== 6)); // six letters, one vowel apart: two people's names
        if (d > max || (d > 1 && k[0] !== w[0])) return;
        if (d < near || (d === near && n > uses)) { near = d; uses = n; best = k; }
      };
      if (w.length === 5) for (const k of keys) consider(k, count.get(k) || 1);
      else {
        for (const [k, n] of count) if (n >= 3 && k.length >= 5) consider(k, n);
        for (const k of STOP) if (k.length >= 5) consider(k, 1e6);
      }
    }
    if (!best) return raw;
    if (!STOP.has(best) && !STOP.has(stem(best))) fixed.push(`${w} → ${best}`);
    return best;
  });
  return { text: out, fixed: [...new Set(fixed)] };
}

/** The message as IDEAS: one word each, and an Arabic word with all its English is still one idea. */
export function ideas(text) {
  const out = words(text).map((w) => [w]);
  const have = new Set(out.flat());
  for (const t of plainArabic(text).match(/[ء-ي]{3,}/g) || []) {
    const en = words(lookup(t) || '').filter((w) => !have.has(w));
    if (en.length) { out.push(en); en.forEach((w) => have.add(w)); }
  }
  return out;
}

/** A module's family: "payroll" for payroll-disputes, "phoenix" for every Phoenix CRM module. */
const family = (id) => String(id || '').split('-')[0];

/** word -> the module family most entries using it belong to, and what share of them that is. */
function homesOf(docs, asked) {
  const out = new Map();
  for (const w of asked) {
    const by = new Map();
    let n = 0;
    for (const d of docs) if (d.n.m && d.all.has(w)) { n++; by.set(family(d.n.m), (by.get(family(d.n.m)) || 0) + 1); }
    const top = [...by].sort((x, y) => y[1] - x[1])[0];
    if (top) out.set(w, { fam: top[0], share: top[1] / n });
  }
  return out;
}

/**
 * The entries this message is really about, best first. Until 2026-12-16 any two shared words were
 * enough, so a vague message pulled in rules that only happened to use the same ordinary words
 * ("office spare laptop" brought the badge-signing key). Three things decide now:
 *   cover — how much of what he said the entry shares; an idea nothing here knows counts against it.
 *   named — at least one shared idea is in the entry's own name.
 *   home  — the entry is in a module he named, or in the one family a word of his belongs to: "receipt"
 *           and "hexagon" live in one module, "trace" and "card" are everywhere. Away from home an
 *           entry must share more; one shared idea is enough only at home, when it is most of the message.
 *           From ANOTHER folder a Phoenix note is home only when the folder or the message names its subject:
 *           measured 31 Dec 2026, one word of its own brought a database note to "update the test tool".
 * Thresholds were set on 226 hand-marked lines from his real messages and checked on fresh ones.
 */
export function rankNotes(notes, ask, max = 5, mods = [], size = 8) {
  if (!ask.length || !notes.length) return [];
  const docs = notes.map((n) => {
    const nm = words(n.f.replace(/[-.]/g, ' '));
    return { n, name: new Set(nm), all: new Set([...nm, ...words(n.d)]) };
  });
  const asked = [...new Set(ask.flat())];
  const idf = new Map(asked.map((w) => [w, Math.log(docs.length / Math.max(1, docs.filter((d) => d.all.has(w)).length))]));
  const homes = homesOf(docs, asked);
  const fams = new Set(mods.map(family));
  const whole = ask.map((i) => Math.max(...i.map((w) => idf.get(w)))).sort((x, y) => y - x).slice(0, 7).reduce((t, w) => t + w, 0);
  const out = [];
  for (const d of docs) {
    let hits = 0, named = 0, plain = 0, score = 0, own = false;
    const fam = family(d.n.m);
    for (const i of ask) {
      let best = 0, bare = 0, inName = false;
      for (const w of i) {
        if (!d.all.has(w)) continue;
        const v = idf.get(w) * (d.name.has(w) ? 1.6 : 1);
        if (v > best) { best = v; bare = idf.get(w); inName = d.name.has(w); }
        const h = homes.get(w);
        if (!d.n.away && idf.get(w) >= 4 && h?.fam === fam && h.share >= 0.5) own = true;
      }
      if (bare < 2.2) continue; // a word one entry in nine uses says nothing
      hits++; score += best; plain += bare; if (inName) named++;
    }
    if (!hits || !named) continue;
    const home = own || fams.has(fam);
    const cover = plain / whole;
    const enough = hits >= 2
      ? (home ? score >= 8 && cover >= 0.34 : score >= 11 && cover >= 0.5)
      : own && plain >= 4.5 && cover >= (size <= 12 ? 0.4 : 0.5);
    if (enough) out.push({ ...d.n, score: score * (home ? 1.3 : 1), hits, cover });
  }
  out.sort((x, y) => y.score - x.score);
  return out.filter((x) => x.score >= out[0].score * 0.6).slice(0, size > 60 ? Math.min(2, max) : max);
}

/** Modules this message is about: the repo's own keywords, matched on his words and on their English. */
async function modulesFor(said, english) {
  const lib = await import(pathToFileURL(path.join(PRIMARY, 'scripts', 'module-memory', 'modules.mjs')).href);
  const both = `${said} ${english}`;
  return lib.MODULES
    .map((m) => ({ id: m.id, title: m.title, n: m.keywords.filter((k) => lib.mentions(both, k)).length, long: Math.max(0, ...m.keywords.filter((k) => lib.mentions(both, k)).map((k) => k.length)) }))
    .filter((m) => m.n)
    .sort((a, b) => b.n - a.n || b.long - a.long)
    .slice(0, 3);
}

/** The shared checkout can sit days behind main, and the session reads ITS rules files. Say so when it does. */
function newerOnMain(id) {
  if (CLOUD) return false;
  const rel = `.claude/rules/${id}.md`;
  try {
    const main = execFileSync('git', ['-C', PRIMARY, 'show', `origin/main:${rel}`], { encoding: 'utf8', windowsHide: true, timeout: 1500, stdio: ['ignore', 'pipe', 'ignore'] });
    return main.replace(/\r/g, '') !== fs.readFileSync(path.join(PRIMARY, rel), 'utf8').replace(/\r/g, '');
  } catch { return false; }
}

/** Landing or tidying finished work ("merge 1199 when green", "retire _wt-x") asks memory nothing. */
export const housekeeping = (t) => /^\s*merge\b/i.test(t) || (/^\s*(retire|strip|delete|remove)\b/i.test(t) && /worktree|branch|_wt-/i.test(t));

export async function recall(said, shown, { phoenix = true, dir = MEMORY } = {}) {
  const { pool, home } = allNotes(dir);
  let text = said.slice(0, 1500).replace(/\bphx\b/gi, 'phoenix');
  let fixed = [];
  try { ({ text, fixed } = respell(text, await vocabulary(pool))); } catch {}
  const english = toEnglish(text);
  // A worktree or branch name is a label he is tidying away, not what the message is about.
  const ask = ideas(text.replace(/(_wt-|codex\/|claude\/)\S+|\S*-worktrees\S*/gi, ' '));
  const size = (text.match(/[\p{L}\p{N}]+/gu) || []).length;
  const lines = [];
  let about = [];
  try { about = await modulesFor(text, english); } catch {}
  // Another folder's session hears of a Phoenix module only when it is that folder's own subject.
  if (!phoenix) about = about.filter((m) => family(m.id) === home);
  const ids = [...about.map((m) => m.id), ...(home ? [home] : [])];
  const mods = about.filter((m) => !shown.has(`m:${m.id}`));
  for (const m of mods) {
    shown.add(`m:${m.id}`);
    lines.push(`- Module **${m.title}**: ${path.join(PRIMARY, '.claude', 'rules', `${m.id}.md`)}${newerOnMain(m.id) ? ` — this copy is OLDER than main; read MSYS_NO_PATHCONV=1 git show origin/main:.claude/rules/${m.id}.md instead` : ''}`);
  }
  const tidy = housekeeping(text) && size <= 25;
  let rules = [];
  if ((phoenix || about.length) && !tidy) { try { rules = rankNotes(rulesIndex(), ask, 4, ids, size).filter((r) => !shown.has(`r:${r.f.slice(0, 60)}`)); } catch {} }
  for (const r of rules) { shown.add(`r:${r.f.slice(0, 60)}`); lines.push(`- Rule (${r.m}): ${oneLine(r.f, 260)}`); }
  const notes = (tidy ? [] : rankNotes(pool, ask, 4, ids, size)).filter((n) => !shown.has(`n:${n.f}`));
  for (const n of notes) { shown.add(`n:${n.f}`); lines.push(`- Note ${n.dir === dir ? n.f : path.join(n.dir, n.f)}: ${n.d}`); }
  if (!tidy && !CLOUD) lines.push(...kin(pool, dir, ask, shown));
  return { lines, english, ask, mods, notes, fixed };
}

// ---------------------------------------------------------------- the two hook modes

const stateFile = (sid) => path.join(STATE_DIR, `${sid}.json`);

/** Compaction took the delivered text away: forget that it was delivered, keep what was touched. */
export function clearSeen(sid, dir = SEEN_DIR) {
  const key = String(sid).slice(0, 36);
  let cleared = 0;
  let names = [];
  try { names = fs.readdirSync(dir).filter((f) => f.endsWith('.json') && f.includes(key) && !f.includes('.tmp')); } catch { return 0; }
  for (const f of names) {
    const p = path.join(dir, f);
    const s = readJson(p, null);
    if (!s || !Array.isArray(s.seen) || !s.seen.length) continue;
    try { writeJson(p, { ...s, seen: [] }); cleared++; } catch {}
  }
  return cleared;
}

/** What a compacted session is handed: that it is mid-work, what it took back, and its story. */
export function handover(turns, transcript, cap = CAP) {
  if (!turns.length) return '';
  const ledger = ledgerText(turns.withdrawn || []);
  const head = [
    `${HANDED} — compacted; below is YOUR work with him here (${turns.length} messages, Cairo time). Go on as the one who did it.`,
    `What your summary does not settle: Grep ${transcript} first (his words, a file, PR or person). Never answer as new, never ask him to repeat, never say you do not remember before searching.`,
  ];
  if (ledger) {
    head.push(
      '',
      // Shortened 2026-12-19 (owner: "shorten the what-you-took-back header"): ~370 -> ~200 chars, the same four rules.
      TOOK_BACK_HEADER,
      ledger,
    );
  }
  head.push('', 'THE STORY SO FAR (“what he typed” → how you answered):');
  const top = head.join('\n');
  return `${top}\n${storyText(turns, Math.max(1200, Math.min(STORY_CAP, cap - top.length - 120)))}`;
}

/** Did the handover printed at the compaction reach the session? The transcript records what did. */
export function arrived(file, since) {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const { size } = fs.fstatSync(fd);
    const from = Math.max(0, (since.size || 0) - (1 << 20));
    const b = Buffer.alloc(Math.min(size - from, 6 << 20));
    fs.readSync(fd, b, 0, b.length, from);
    for (const l of b.toString('utf8').split('\n')) {
      if (!l.includes('"hook_additional_context"') || !l.includes(HANDED)) continue;
      let j;
      try { j = JSON.parse(l); } catch { continue; }
      if (j.attachment?.type === 'hook_additional_context' && Date.parse(j.timestamp) >= (since.at || 0) - 30000) return true;
    }
  } catch {} finally { if (fd !== undefined) try { fs.closeSync(fd); } catch {} }
  return false;
}

async function onCompact(input) {
  const sid = cleanId(input.session_id);
  if (!sid) return '';
  clearSeen(sid);
  let turns = [];
  let size = 0;
  try { size = fs.statSync(input.transcript_path).size; turns = await scanStory(input.transcript_path); } catch {}
  const text = handover(turns, input.transcript_path);
  // Kept for the next message, which hands over a shorter copy only if this one is not in the transcript.
  writeJson(stateFile(sid), { pending: true, story: handover(turns, input.transcript_path, 6500), size, count: turns.length, n: turns.length, shown: [], at: Date.now() });
  for (const f of fs.readdirSync(STATE_DIR)) {
    const p = path.join(STATE_DIR, f);
    try { if (!/-index/.test(f) && Date.now() - fs.statSync(p).mtimeMs > KEEP_MS) fs.unlinkSync(p); } catch {}
  }
  return text;
}

// Shortened 2026-12-19 (owner: "shorten the mid-session note"): ~250 -> ~150 chars plus the path, same rule.
export function midSessionNote(n, transcriptPath) {
  return `MID-SESSION (his message ${n} here): answer from your own work above; if it is not in view, Grep ${transcriptPath} before saying you do not know or asking him to repeat it.`;
}

async function onPrompt(input) {
  const said = ownWords(input.prompt);
  const sid = cleanId(input.session_id);
  if (!said || !sid) return '';
  let state = readJson(stateFile(sid), null);
  let unread = false;
  if (!state || state.unread) {
    // First message this hook sees here. A session compacted before the hook existed, or a fork of one,
    // has no story saved: read its transcript once. A session never compacted still has it all in context.
    state = { shown: [], ...state };
    unread = true; // a resumed copy's file may not be on disk yet: look again at the next message
    try {
      const turns = await scanStory(input.transcript_path, Date.now() + 5000);
      if (turns.length) { unread = false; state.n = turns.length; }
      if (turns.compactions) { clearSeen(sid); state = { pending: true, story: handover(turns, input.transcript_path, 6500), count: turns.length, n: turns.length, shown: [] }; }
    } catch {}
  }
  const shown = new Set(state.shown || []);
  const parts = [];
  if (state.pending && state.story && !(state.size && arrived(input.transcript_path, state))) parts.push(state.story);
  const n = (state.n || 0) + 1;
  if (!parts.length && n > 1) {
    // Measured 2026-12-16: asked about its own earlier work, a resumed session holding 238,000 tokens of it
    // answered "this session opened with your question and nothing before it".
    parts.push(midSessionNote(n, input.transcript_path));
  }
  const mem = memoryFor(input.cwd);
  const r = await recall(said, shown, mem);
  if (r.lines.length) {
    parts.push([
      `WHAT YOUR MEMORY ALREADY HOLDS ABOUT THIS MESSAGE (matched by words, so ignore a line that is off the subject). Read the ones that bear on it BEFORE you answer.${r.fixed.length ? ` His spelling was read as: ${r.fixed.join(', ')}.` : ''}${fs.existsSync(mem.dir) ? ` Notes are in ${mem.dir}${path.sep} unless a line gives the full path.` : ''}`,
      ...r.lines,
    ].join('\n'));
  }
  writeJson(stateFile(sid), { ...state, n, unread, pending: false, story: '', shown: [...shown], at: Date.now() });
  const text = parts.join('\n\n');
  return text.length > CAP ? `${text.slice(0, CAP)}…` : text;
}

async function selftest() {
  let bad = 0;
  const check = (label, ok, got = '') => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}${ok ? '' : ` — ${got}`}`); };
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'recall-'));
  check('an Arabic word is found under its article and joined letter', lookup('والمرتبات').includes('salary') && lookup('بالاجازات').includes('leave'));
  check('English written in Arabic letters is found', toEnglish('الكاستمر بوتنشال').includes('customer potential'));
  check('a word that is not in the glossary says nothing', toEnglish('يعني كده بقى') === '', toEnglish('يعني كده بقى'));
  check('harness text is not his words', ownWords('<task-notification>payroll</task-notification>') === '' && ownWords('[Request interrupted by user]') === '');
  const note = midSessionNote(7, 'C:\\t\\s.jsonl');
  check('the mid-session note names the message, the transcript to Grep, and stays short', note.startsWith('MID-SESSION') && note.includes('message 7') && note.includes('Grep C:\\t\\s.jsonl') && /do not know/.test(note) && note.length <= 200, `${note.length}: ${note}`);
  fs.writeFileSync(path.join(tmp, 'modules-abc.json'), JSON.stringify({ seen: ['payroll'], touched: ['payroll'] }));
  clearSeen('abc', tmp);
  const after = readJson(path.join(tmp, 'modules-abc.json'), {});
  check('a compaction clears seen and keeps touched', after.seen.length === 0 && after.touched[0] === 'payroll', JSON.stringify(after));
  const pool = [
    { f: 'A RECEIPT PROVES ONE ORDER', m: 'direct-order-receipts', d: 'a receipt proves one order for ever' },
    { f: 'EVERY RECEIPT SHEET HAS A SEAL', m: 'direct-order-receipts', d: 'the receipt sheet carries a seal' },
    { f: 'THE SIGNING KEY WAS MADE ON THE LAPTOP', m: 'open-badges', d: 'the spare key for badges was made on a laptop in the office' },
    ...Array.from({ length: 400 }, (_, i) => ({ f: `FILLER ${i}`, m: `mod${i % 20}`, d: `filler entry ${i} ${i % 30 ? '' : 'laptop'}` })),
  ];
  const named = (q, size = 4) => rankNotes(pool, ideas(q), 4, [], size).map((x) => x.m);
  check('a word that lives in one module finds it', named('change the receipt').includes('direct-order-receipts'), named('change the receipt').join());
  check('ordinary words that happen to meet find nothing', !named('find why the laptop crashed').includes('open-badges'), named('find why the laptop crashed').join());
  check('one Arabic word is one idea', ideas('السبير').length === 1, JSON.stringify(ideas('السبير')));
  check('a merge or a worktree clean-up asks memory nothing; a page does', housekeeping('merge 1199 when green') && housekeeping('retire _wt-receipt and delete its branch') && !housekeeping('remove the receipt column'));
  const voc = { count: new Map(Object.entries({ aegis: 50, pharmacy: 40, database: 30, missing: 20, attach: 9, hamid: 9, karim: 9, nadeem: 9, product: 9 })), keys: new Set(['aegis']) };
  const spelt = (x) => respell(x, voc);
  check('his spelling is forgiven: a letter wrong, swapped, added, dropped or held down', spelt('the aegus pharamcy datbase, missisng and pharmaccy').text === 'the aegis pharmacy database, missing and pharmacy' && spelt('pharmacyyyy').text === 'pharmacy', spelt('the aegus pharamcy datbase, missisng and pharmaccy').text);
  check('a real word, a short name and a path are never respelt', ['attack', 'hamed', 'nadeam', 'src/pharamcy/x', '_wt-pharamcy', 'pharamcy.ts'].every((x) => spelt(x).text === x), ['attack', 'hamed', 'nadeam', 'src/pharamcy/x', '_wt-pharamcy', 'pharamcy.ts'].map((x) => spelt(x).text).join(' '));
  check('the session is told how a word was read', spelt('aegus').fixed.join() === 'aegus → aegis', spelt('aegus').fixed.join());
  check('Satoslim and AEGIS are found however the dictation writes them', ['ستسلم', 'ساتسليم', 'ساتو سليم', 'الساتوسليم'].every((x) => toEnglish(x) === 'satoslim') && toEnglish('ايجس') === 'aegis' && toEnglish('البروجكت') === 'project', ['ستسلم', 'ساتسليم', 'ساتو سليم', 'الساتوسليم', 'ايجس', 'البروجكت'].map(toEnglish).join(' '));
  if (!CLOUD) {
    // Two folders on one subject, and one on another. The first folder has a worktree.
    const projects = path.join(tmp, 'projects');
    const write = (key, notes) => {
      const dir = path.join(projects, key, 'memory');
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'MEMORY.md'), '# Memory Index');
      for (const [f, d] of notes) fs.writeFileSync(path.join(dir, `${f}.md`), `---\nname: ${f}\ndescription: ${d}\n---\n`);
      return dir;
    };
    const zebra = write('Q--Zebra-Farm', [['zebra-fence-height', 'how high the fence stands']]);
    const giraffe = write('Q--Giraffe', [['zebra-vaccine-dates', 'which month each one is due'], ['giraffe-ladder', 'the ladder is in the barn']]);
    const { pool: every, home } = allNotes(zebra, projects);
    const farm = every.filter((n) => n.dir.startsWith(tmp));
    check('one pool holds every folder\'s notes', farm.length === 3 && home === '~Q__Zebra_Farm', `${farm.length} ${home}`);
    const first = kin(farm, zebra, [], new Set());
    check('a folder\'s first message is told what other folders wrote on its subject, and nothing else', first.length === 1 && first[0].includes('zebra-vaccine-dates') && !first[0].includes('giraffe-ladder') && !first[0].includes('zebra-fence'), first.join(' / '));
    const told = new Set();
    const asked = kin(farm, giraffe, ideas('check the zebra'), told);
    check('naming another folder\'s subject brings its notes, once', asked.some((l) => l.includes('zebra-fence-height')) && kin(farm, giraffe, ideas('the zebra again'), told).length === 0, asked.join(' / '));
    const tree = memoryFor('Q:\\Zebra-Farm\\.claude\\worktrees\\kind-one', projects);
    check('a worktree keeps its folder\'s own memory', process.platform !== 'win32' || (tree.dir === zebra && !tree.phoenix), JSON.stringify(tree));
    const lone = [...pool, { f: 'a-production-update-is-refused.md', d: 'the update is refused by the tool', m: 'git', dir: 'x', away: true }];
    check('one ordinary word never brings a Phoenix note to another folder', rankNotes(lone, ideas('update it'), 4, [], 2).length === 0);
    for (const key of ['Q--Zebra-Farm', 'Q--Giraffe']) fs.rmSync(path.join(STATE_DIR, `notes-index-${key}.json`), { force: true });
  }
  const t = path.join(tmp, 't.jsonl');
  const at = '2026-12-16T00:00:00Z';
  fs.writeFileSync(t, [
    { type: 'user', timestamp: at, message: { content: 'fix the closing page' } },
    { type: 'assistant', timestamp: at, message: { content: [{ type: 'text', text: '**Next step:** nothing needs you — the closing page is fixed' }] } },
    { type: 'user', timestamp: at, toolUseResult: {}, message: { content: [{ type: 'tool_result', tool_use_id: 'x' }] } },
    { type: 'attachment', timestamp: at, attachment: { type: 'queued_command', prompt: 'and the mobile one', origin: { kind: 'human' } } },
    { type: 'attachment', timestamp: at, attachment: { type: 'queued_command', prompt: 'a helper reports', origin: { kind: 'peer' } } },
  ].map((x) => JSON.stringify(x)).join('\n'));
  const s = await scanStory(t);
  check('the story holds his messages, one typed mid-work included, and nobody else\'s', s.length === 2 && s[1].said === 'and the mobile one', JSON.stringify(s));
  check('the story says what was answered', s[0].did === 'the closing page is fixed', s[0].did);
  check('an idea offered is never recorded as work done', gist('**Next step:** nothing is waiting on you. Idea: faster — “add a board row”\n\nThe page is fixed.') === 'The page is fixed.', gist('**Next step:** nothing is waiting on you. Idea: faster — “add a board row”\n\nThe page is fixed.'));
  // What a session takes back: his real case of 16 Dec 2026, with the name changed.
  const en = tookBack('Her pay claim is strong.\n## Correction to my earlier report\nI told you Mona signed in on 15 days. **That was wrong.** The sign-ins came from your own line. Never use them against her.\n\n| a | that was wrong |');
  check('a correction under its heading is kept whole, and a table row is not', en.length === 1 && en[0].includes('signed in on 15 days') && en[0].includes('That was wrong') && en[0].includes('your own line') && !en[0].includes('| a'), JSON.stringify(en));
  const ar = tookBack('قلت لك إنها دخلت على السيستم 15 يوم، **وده كان غلط مني.** الدخول كان من خط النت بتاعك.');
  check('a correction in Egyptian Arabic is kept', ar.length === 1 && ar[0].includes('15 يوم') && ar[0].includes('خط النت'), JSON.stringify(ar));
  const quiet = ['Committing the correction.', 'Your correction: one place.', 'I had switched off the reminder, which was wrong of me.', 'That correction is confirmed.', 'The total is wrong on the page, so I fixed it.', 'الرقم الغلط اتصلح في الصفحة.'].filter((x) => tookBack(x).length);
  check('work on somebody else\'s mistake is not a claim taken back', quiet.length === 0, quiet.join(' / '));
  const many = ledgerText([
    { at, text: 'I told you the claim about ALPHA sign-ins was true. That was wrong.', final: true },
    ...Array.from({ length: 60 }, (_, i) => ({ at, text: `Correction: step ${i} item${i} word${i * 7} thing${i * 13} failed ${'y'.repeat(60)}${i}`, final: false })),
  ]);
  check('what he was told outranks passing notes, under the cap', many.includes('ALPHA') && many.length < LEDGER_CAP + 120 && /more in the transcript/.test(many), String(many.length));
  const worded = ['I told you 11 reviews, but it is 9.', 'I had that wrong: the deadline is Monday.', 'That is slightly under my earlier figure.', 'I overcounted the branches.', 'Scratch that, the lease ends in May.', 'I said D: would keep 5 GB. It leaves 2.6.',
    'قلت لك إن الرصيد 11 يوم، بس طلع 8.', 'كنت غلطان في معاد الإخطار.', 'برجع في كلامي عن العقد.'].filter((x) => !tookBack(x).length);
  check('a correction in softer words is caught too', worded.length === 0, worded.join(' / '));
  const mark = (text) => ({ at, text: `WITHDRAWN — ${text}`, final: true, mark: true });
  const marks = ['nine reviews in January; it is eleven', 'the lease needs 60 days; page six asks for 90', 'the budget holds EGP 72,000; it is EGP 58,500', 'the draft is ready Thursday; it is Monday'];
  const crowd = ledgerText([...marks.map(mark), ...Array.from({ length: 60 }, (_, i) => ({ at, text: `I told you item${i} word${i * 7} thing${i * 13} was fine. That was wrong. ${'z'.repeat(60)}${i}`, final: true }))]);
  check('the summary\'s marks go in before anything the word net found', marks.every((m) => crowd.includes(m)) && /more in the transcript/.test(crowd), crowd.slice(0, 400));
  const karim = ledgerText([mark('Karim has 11 days of leave left; it is 8'), mark('Karim has 6 days of leave after the trip; it is 3')]);
  check('two claims about the same person stay two', karim.includes('it is 8') && karim.includes('it is 3'), karim);
  const lease = [{ at, text: 'I told you the Maadi lease needs 60 days notice. That was wrong: page 6 asks for 90 days.', final: true }, mark('the Maadi lease needs 60 days notice; page 6 asks for 90 days')];
  const one = [ledgerText(lease), ledgerText([...lease].reverse())];
  check('a mark stands in for the sentence it was made from, whichever came last', one.every((x) => x.split('\n').length === 1 && x.includes('WITHDRAWN')), one.join(' / '));
  const t3 = path.join(tmp, 't3.jsonl');
  fs.writeFileSync(t3, [
    { type: 'user', timestamp: at, message: { content: 'check the lease' } },
    { type: 'user', timestamp: at, isCompactSummary: true, message: { content: `## Proven\n- ${mark(marks[1]).text}\n- **WITHDRAWN — ${marks[2]}**` } },
    { type: 'user', timestamp: at, isCompactSummary: true, message: { content: '## Proven\n- the lease letter went out' } },
  ].map((x) => JSON.stringify(x)).join('\n'));
  const kept = ledgerText((await scanStory(t3)).withdrawn);
  check('a mark one summary made stays when the next one drops it', kept.includes(marks[1]) && kept.includes(marks[2]) && !kept.includes('*'), kept);
  const t2 = path.join(tmp, 't2.jsonl');
  const later = new Date(Date.now() - 1000).toISOString();
  const told = [
    { type: 'user', timestamp: at, message: { content: 'audit the sign-ins' } },
    { type: 'assistant', timestamp: at, message: { content: [{ type: 'text', text: '**Next step:** nothing needs you — checked\n\nI told you she signed in 15 times. That was wrong.' }] } },
    { type: 'user', timestamp: at, isCompactSummary: true, message: { content: '## Proven\n- WITHDRAWN — the bridge is open; it closed in May' } },
  ].map((x) => JSON.stringify(x)).join('\n');
  fs.writeFileSync(t2, told);
  const s2 = await scanStory(t2);
  const gave = handover(s2, t2);
  check('a compacted session is handed what it took back, its summary\'s marks included, and its story', gave.startsWith(HANDED) && gave.includes('signed in 15 times') && gave.includes('closed in May') && gave.includes('audit the sign-ins') && gave.length < CAP, gave);
  const since = { at: Date.now(), size: fs.statSync(t2).size };
  check('nothing in the transcript = not handed over yet', !arrived(t2, since));
  fs.appendFileSync(t2, `\n${JSON.stringify({ type: 'attachment', timestamp: later, attachment: { type: 'hook_additional_context', content: [gave] } })}`);
  check('handed over once: the transcript shows it arrived', arrived(t2, since) && !arrived(t2, { at: Date.now() + 864e5, size: since.size }));
  const long = storyText(Array.from({ length: 200 }, (_, i) => ({ at, said: `message ${i} ${'x'.repeat(150)}`, did: 'done' })));
  check('the took-back header keeps its rules and stays short', TOOK_BACK_HEADER.length < 230 && gave.includes(TOOK_BACK_HEADER) && /found WRONG/.test(TOOK_BACK_HEADER) && /Never state one again/.test(TOOK_BACK_HEADER) && /newer evidence/.test(TOOK_BACK_HEADER) && /openly/.test(TOOK_BACK_HEADER), String(TOOK_BACK_HEADER.length));
  check('a long story keeps the first and the latest and stays under its cap', long.length < STORY_CAP + 200 && long.includes('message 0 ') && long.includes('message 199 ') && /more — in the transcript/.test(long), String(long.length));
  const oneRow = storyText([{ at, said: 'w'.repeat(400), did: 'd'.repeat(400) }]);
  check('one message of the story stays short (his words and the answer cut at 140 each)', oneRow.length < 320 && oneRow.includes('”') && oneRow.includes(' → '), String(oneRow.length));
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(`${bad} failed`);
  process.exitCode = bad ? 1 : 0;
}

async function main() {
  const mode = process.argv[2];
  if (mode === '--selftest') return selftest();
  if (mode === '--story') { const t = await scanStory(process.argv[3], Infinity); console.log(`${t.length} messages\n${handover(t, process.argv[3])}`); return; }
  if (mode === '--explain') { const r = await recall(process.argv[3] || '', new Set(), memoryFor(process.argv[4])); console.log(`english: ${r.english}${r.fixed.length ? `\nspelling: ${r.fixed.join(', ')}` : ''}\n${r.lines.join('\n') || '(nothing)'}`); return; }
  if (process.env.PHX_RECALL_OFF === '1') return;
  const input = JSON.parse(fs.readFileSync(0, 'utf8').replace(/^﻿/, '') || '{}');
  const compact = mode === 'compact';
  const ctx = compact ? await onCompact(input) : await onPrompt(input);
  if (ctx) process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: compact ? 'SessionStart' : 'UserPromptSubmit', additionalContext: ctx } }));
}

// Awaited at top level: hook-dispatch.mjs needs the work finished when this module finishes loading.
await main().catch((e) => { if (process.argv[2]?.startsWith('--')) console.error(e); });
