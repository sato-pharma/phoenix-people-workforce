#!/usr/bin/env node
// Build (or check) module memory: `.claude/rules/<id>.md` for every module, its notes list in
// `.claude/module-notes/<id>.md`, the module directory in AGENTS.md §2.2, and docs/module-memory/history.md.
//
//   node scripts/module-memory/build.mjs            write every generated part
//   node scripts/module-memory/build.mjs --check    exit 1 only on REAL damage; writes nothing
//   node scripts/module-memory/build.mjs --health   list the upkeep the memory fold will do; writes nothing
//   node scripts/module-memory/build.mjs --notes <module>   that module's notes with their one-line descriptions, read
//                                                   from the laptop: the public lists hold only their names
//
// WHAT IS GENERATED AND WHAT IS NOT. In each rules file only the frontmatter (`paths:` from the
// module map), the short header and the one-line pointer to the notes file are generated. The
// `## Rules` section between the RULES markers is hand-written and PRESERVED — that is where a session
// adds a rule it learned in this module, in the same PR as its work. A rule written OUTSIDE the markers is
// moved back inside them and named, never deleted (misplacedRules below). The notes list itself (the block
// between the NOTES markers) is generated into `.claude/module-notes/<id>.md`, which carries NO
// `paths:` and so is never auto-loaded: Claude Code loads the WHOLE rules file the moment a session
// reads one of the module's files, and the notes list was most of its bytes (2026-12-14, 18-35k tokens
// per load on the big modules). Never hand-edit a generated part: the next build rewrites it and
// `--check` (in the required `validate` job) fails until you do.
//
// 🔴 TWO LISTS, AND ONLY THE FIRST EVER STOPS A PR (owner, 2026-12-21: "memory upkeep must never
// block development … strict tests only for real problems"). Until that day --check refused an
// orphan note, a stale generated file and a size margin — upkeep, most of it caused by ANOTHER
// session's notes — and memory tests were 5 of the 77 red CI runs since 8 Dec.
//
// STRICT — checkModuleMemory(), `--check`, the required `validate` job. Real damage only:
//   - an assignment to a bucket that is not a module (the note is filed into nothing)
//   - a rules file missing, with no `paths:` (it loads at STARTUP for every session), or with its
//     markers or frontmatter broken or doubled (a copy spliced into it — devices.md, 2026-10-22)
//   - a notes file carrying `paths:` (it would auto-load)
//   - a rules file over MODULE_FILE_MAX_BYTES (100,000), closing on Claude Code's own cut
//   - a module NONE of whose globs matches a tracked file (it can never load)
//   - a broken continuations.json, or the AGENTS.md / docs markers the build writes between
//
// HEALTH — memoryHealth(), `--health`; never a failure. The memory fold (three times a day) fixes
// what it can in its own PR and lists the rest:
//   - inbox: a laptop note no module claims yet (it was an ORPHAN, and a red PR, until 2026-12-21)
//   - a dangling assignment, a stale generated file, a stray notes file, one dead glob of several
//   - a rule written outside the RULES markers (the next build moves it back inside)
//   - a rules or notes file past the SOFT (40,000) or SPLIT (80,000) size
//   - a module rule over LONG_RULE_BYTES that names no docs/ file
//   - rule duplicates and contradictions across files (scripts/module-memory/rules-text.mjs)
// Account: docs/module-memory.md, "Self-managing memory".
import { groupedModules, groupNotes } from "./groups.mjs";
import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  MODULES, MODULE_IDS, HAND_MODULE_IDS, CONTINUATIONS, CONTINUATIONS_FILE, GLOBAL, HISTORY, NOTES_HOME,
  MODULE_FILE_SOFT_BYTES, MODULE_FILE_SPLIT_BYTES, MODULE_FILE_MAX_BYTES, rulesFileOf, globToRegExp,
  MODULE_NOTES_DIR, notesFileOf, NOTES_FILE_SOFT_BYTES, NOTES_FILE_SPLIT_BYTES, NOTES_FILE_MAX_BYTES,
} from "./modules.mjs";
import { blockText, blocksOf, findRuleClashes, ruleBullets } from "./rules-text.mjs";

import { resolveMemoryDir } from "../lib/memory-dir.mjs";
import { refuseUnknownFlags } from "../lib/refuse-arguments.mjs";

// A flag this script does not know is refused, never ignored (scripts/lib/refuse-arguments.mjs).
refuseUnknownFlags({
  name: "module-memory/build",
  entry: import.meta.url,
  known: ["--check", "--health", "--file-new", "--seed-rules", "--notes"],
  hints: [
    "--check reads and writes nothing and fails only on real damage; --health lists the upkeep; a bare run rebuilds the module files",
  ],
});

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
export const ASSIGNMENTS_FILE = "scripts/module-memory/assignments.json";
export const HISTORY_FILE = "docs/module-memory/history.md";
const RULES_BEGIN = "<!-- module-memory:rules:begin — hand-written; add this module's rules here -->";
const RULES_END = "<!-- module-memory:rules:end -->";
const NOTES_BEGIN = "<!-- module-memory:notes:begin — generated by scripts/module-memory/build.mjs; do not edit -->";
const NOTES_END = "<!-- module-memory:notes:end -->";
const DIR_BEGIN = "<!-- module-memory:directory:begin — generated by scripts/module-memory/build.mjs -->";
const DIR_END = "<!-- module-memory:directory:end -->";
// The directory TABLE lives in docs/, read on demand; AGENTS.md carries only the pointer between the
// markers above. The table is derivable (`ls .claude/rules/`, each file's own `paths:`) and a session
// never needs it to reach a module — Claude Code auto-loads the matching rules file, and
// module-memory-injector.mjs covers work that opens no file — so 5.4 KB of it was leaving the
// always-loaded share on every single request. Account: docs/module-memory.md, "The module directory".
export const DIRECTORY_DOC = "docs/module-memory.md";
const DOC_DIR_BEGIN = "<!-- module-memory:directory-table:begin — generated by scripts/module-memory/build.mjs -->";
const DOC_DIR_END = "<!-- module-memory:directory-table:end -->";
const INDEX_FILES = new Set(["MEMORY.md", "MEMORY-ARCHIVE.md"]);

/**
 * A module rule longer than this carries an account, not a cue, and should name the docs/ file that
 * holds the account. Reported by --health, never a failure; AGENTS.md's own hooks stay strict
 * (tests/agents-long-hooks-cite-docs.test.ts, which reads this constant).
 */
export const LONG_RULE_BYTES = 1_200;
const DOCS_POINTER = /docs\/[A-Za-z0-9._-]+\.md/;

// Line endings normalised: a Windows checkout with core.autocrlf hands back CRLF for files git
// stores as LF, and a byte comparison would call every module file "stale" on that laptop alone.
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8").replace(/\r\n/g, "\n");
const exists = (rel) => fs.existsSync(path.join(ROOT, rel));

/** The note's own description — the line its index pointer is built from. */
export function noteDescription(text) {
  const m = /^description:\s*(.*)$/m.exec(text);
  if (!m) return "";
  let d = m[1].trim();
  if ((d.startsWith('"') && d.endsWith('"')) || (d.startsWith("'") && d.endsWith("'"))) d = d.slice(1, -1);
  return d.replace(/\\"/g, '"').replace(/\s+/g, " ").trim();
}

/** The laptop's own memory folder, or null where there is none (CI, a cloud session, a fresh clone). */
export function laptopNotesDir(root = ROOT) {
  return process.env.PHX_MEMORY_DIR || resolveMemoryDir(root);
}

/** Every note by slug -> description, read from the laptop. Empty where there are none to read. */
export function loadNotes(root = ROOT) {
  const dir = laptopNotesDir(root);
  const notes = new Map();
  if (!dir || !fs.existsSync(dir)) return notes;
  for (const f of fs.readdirSync(dir)) {
    if (!f.endsWith(".md") || INDEX_FILES.has(f)) continue;
    notes.set(f.slice(0, -3), noteDescription(fs.readFileSync(path.join(dir, f), "utf8")));
  }
  return notes;
}

export function loadAssignments(root = ROOT) {
  return JSON.parse(fs.readFileSync(path.join(root, ASSIGNMENTS_FILE), "utf8"));
}

function trackedFiles(root = ROOT) {
  return execSync("git ls-files", { cwd: root, maxBuffer: 1 << 28 }).toString().split("\n").filter(Boolean);
}

function frontmatter(mod) {
  return ["---", "paths:", ...mod.globs.map((g) => `  - "${g}"`), "---"].join("\n");
}

// The rules file's header is kept SHORT on purpose: it is re-read in full on every load of the module,
// across 119 files. Its long how-it-works paragraphs (the 1,200-byte bullet limit, the first-bold-span
// rule, the pointer cap) live word for word in docs/module-memory.md, "The rules-file header".
/** The continuation modules of a module, in order (empty for most). */
export function continuationsOf(id) {
  return Object.keys(CONTINUATIONS).filter((c) => CONTINUATIONS[c] === id).sort(continuationOrder);
}

/** `x-continued` before `x-continued-2` before `x-continued-10`. */
export function continuationOrder(a, b) {
  const n = (id) => Number(/-continued-(\d+)$/.exec(id)?.[1] ?? (/-continued$/.test(id) ? 1 : 0));
  return n(a) - n(b);
}

function header(mod) {
  const more = mod.continues ? [] : continuationsOf(mod.id);
  return [
    `# Module memory — ${mod.title}`,
    "",
    `**Scope:** ${mod.scope}`,
    "",
    ...(more.length
      ? [`**Continued in:** ${more.map((c) => `\`${rulesFileOf(c)}\``).join(", ")} — the memory fold moved this module's newest rules or notes there when this file grew past its split size. Same paths, so it loads with this file; its rules bind exactly like these.`, ""]
      : []),
    "Loaded because this session opened a file of this module (or the module-memory hook matched the work). **It binds exactly like AGENTS.md.** A rule or fact learned here goes into **Rules** below, in the same PR as the work; if a rule changed, EDIT its line — never add a second one that contradicts it. How it all works — the 1,200-byte bullet limit, the first-bold-span rule, the notes and the fold: `docs/module-memory.md`.",
  ].join("\n");
}

/** The slugs filed under one module, sorted. */
function slugsOf(mod, assignments) {
  return Object.keys(assignments).filter((s) => assignments[s] === mod.id).sort();
}

/** The one line in the rules file that stands in for the notes list. */
function notesPointer(mod, assignments) {
  const n = slugsOf(mod, assignments).length;
  return n
    ? `**Memory notes (${n}):** \`${notesFileOf(mod.id)}\` — open it before acting on anything this module's notes may cover.`
    : "**Memory notes (0):** none filed under this module yet.";
}

// 🔴 NAMES ONLY, NEVER A DESCRIPTION. This list is in a public repository, and a description names people, hospitals and
// amounts as freely as the note does. `--notes <module>` prints the descriptions from the laptop.
function notesBlock(mod, assignments) {
  const slugs = slugsOf(mod, assignments);
  const lines = slugs.map((s) => `- \`${s}\``);
  return [
    NOTES_BEGIN,
    `## Memory notes (${slugs.length})`,
    "",
    ...(lines.length ? lines : ["_No notes filed under this module yet._"]),
    NOTES_END,
  ].join("\n");
}

const NO_RULES_YET = "_No module rules yet. Add one here, in the PR that teaches it._";

/** The preserved part of a rules file, markers included; null when they are missing or out of order. */
function preservedRules(existing) {
  const a = existing.indexOf(RULES_BEGIN);
  const b = existing.indexOf(RULES_END);
  return a !== -1 && b > a ? { a, end: b + RULES_END.length, text: existing.slice(a, b + RULES_END.length) } : null;
}

/**
 * The blocks written by hand OUTSIDE the preserved part — a rule bullet, a heading, a paragraph, a table —
 * whole and in order.
 *
 * 🔴 THE BUILD MUST NEVER DELETE A RULE. Everything outside the markers is generated again, so a rule added
 * one line below the end marker was gone at the next build, with nothing said: two recruitment rules merged
 * that way on 23 Dec 2026 (#1482), and a mirror refresh in another branch dropped both within the hour. Until
 * later that day only bullets were kept, so a file with a lost marker still lost its headings and paragraphs.
 * A generated line is known by its opening words (GENERATED_LINE), never by its whole text: the module map can
 * change a title or a scope, and the old line must not then read as something a person wrote.
 */
const GENERATED_LINE = /^(?:# Module memory — |\*\*Scope:\*\* |\*\*Continued in:\*\* |Loaded because this session opened a file of this module |## Rules$|_No module rules yet\. |\*\*Memory notes \(\d+\):\*\*|<!-- module-memory:)/;

export function misplacedRules(existing) {
  if (!existing) return [];
  const kept = preservedRules(existing);
  const outside = kept ? `${existing.slice(0, kept.a)}\n\n${existing.slice(kept.end)}` : existing;
  // A bullet takes in the lines right under it, so the generated lines go first or one would end a rule.
  const written = (text) => blocksOf(text.split("\n").filter((line) => !GENERATED_LINE.test(line)).join("\n"))
    .filter((block) => block.type !== "blank").map(blockText);
  const byHand = outside
    .replace(/^---\npaths:\n[\s\S]*?\n---\n/gm, "")
    .replace(/<!-- module-memory:notes:begin[\s\S]*?<!-- module-memory:notes:end -->/g, "");
  const inside = new Set(kept ? written(kept.text) : []);
  return [...new Set(written(byHand))].filter((rule) => !inside.has(rule));
}

/** The hand-written rules section of an existing file, or a seed, or an empty one; a misplaced rule joins it. */
function rulesSection(existing, seed) {
  const kept = existing ? preservedRules(existing) : null;
  const body = seed && seed.trim() ? seed.trim() : NO_RULES_YET;
  const section = kept ? kept.text : [RULES_BEGIN, "## Rules", "", body, RULES_END].join("\n");
  const misplaced = misplacedRules(existing);
  if (!misplaced.length) return section;
  let text = section.slice(0, -RULES_END.length).replace(`${NO_RULES_YET}\n`, "").trimEnd();
  // Two bullets sit on touching lines; anything else needs a blank line, or it reads as part of the block above.
  let afterBullet = blocksOf(text).at(-1)?.type === "bullet";
  for (const block of misplaced) {
    const bullet = block.startsWith("- ");
    text += (bullet && afterBullet ? "\n" : "\n\n") + block;
    afterBullet = bullet;
  }
  return [text, RULES_END].join("\n");
}

/** A rule's opening words, to name it in a report. */
const ruleName = (rule) => (/\*\*(.+?)\*\*/.exec(rule)?.[1] ?? rule.split("\n")[0].replace(/^(?:- |#{1,6} )/, "")).slice(0, 90);

export function renderModuleFile(mod, assignments, notes, existing, seed) {
  return [frontmatter(mod), "", header(mod), "", rulesSection(existing, seed), "", notesPointer(mod, assignments), ""].join("\n");
}

/**
 * The module's notes file, or null when no note is filed under it (then no file exists). No
 * frontmatter: it must never auto-load — a session opens it from the rules file's pointer line.
 */
export function renderNotesFile(mod, assignments, notes) {
  if (!slugsOf(mod, assignments).length) return null;
  return [
    `# Module memory notes — ${mod.title}`,
    "",
    `The memory notes filed under \`${mod.id}\`; its rules are in \`${rulesFileOf(mod.id)}\`, which binds exactly like AGENTS.md. Generated by \`node scripts/module-memory/build.mjs\` — never edit by hand. The names alone are here, because this repository is public: \`node scripts/module-memory/build.mjs --notes ${mod.id}\` prints each with its description, and the whole note is \`${NOTES_HOME}/<name>.md\` on the owner's laptop. **Before acting on a line that bears on your change, open its note.** A cloud session has no notes and goes by the rules file.`,
    "",
    notesBlock(mod, assignments),
    "",
  ].join("\n");
}

export function renderHistory(assignments, notes) {
  const slugs = Object.keys(assignments).filter((s) => assignments[s] === HISTORY).sort();
  return [
    "# Module memory — history (never loaded)",
    "",
    "Memory notes about retired platforms (Vercel, Google Cloud Run/GCP, the npm era), retired",
    "tools, and areas frozen by the owner. **Nothing here is current guidance — do not act on it.** It is",
    "kept so a question about the past can still be answered. Generated by",
    "`node scripts/module-memory/build.mjs`; the full notes are on the owner's laptop, in `" + NOTES_HOME + "/`.",
    "",
    ...slugs.map((s) => `- \`${s}\``),
    "",
  ].join("\n");
}

export function renderDirectory() {
  return [
    DIR_BEGIN,
    `**${MODULES.length} modules**, each one a `
      + "`.claude/rules/<id>.md` whose own `paths:` holds every glob. The id → title → globs table is in "
      + `\`${DIRECTORY_DOC}\` ("The module directory"); \`ls .claude/rules/\` lists them. You do not need `
      + "either to reach a module — Claude Code loads the matching file the moment you open one of its "
      + "files, and `.claude/hooks/module-memory-injector.mjs` matches work that opens no file.",
    DIR_END,
  ].join("\n");
}

export function renderDirectoryTable() {
  return [
    DOC_DIR_BEGIN,
    // Under the owner's groups (groups.mjs), in his order; a module in none yet is listed last.
    ...groupedModules(MODULES).flatMap((group, at) => [
      ...(at ? [""] : []),
      `### ${at + 1}. ${group.title} (${group.modules.length})`,
      "",
      "| Module | Loads when a session touches |",
      "| --- | --- |",
      ...group.modules.map((m) => `| \`${m.id}\` — ${m.title} | \`${m.globs[0]}\` and ${m.globs.length - 1} more |`),
    ]),
    DOC_DIR_END,
  ].join("\n");
}

const splice = (text, begin, end, body) => {
  const a = text.indexOf(begin);
  const b = text.indexOf(end);
  if (a === -1 || b < a) return null;
  return text.slice(0, a) + body + text.slice(b + end.length);
};

function withDirectory(agents) {
  return splice(agents, DIR_BEGIN, DIR_END, renderDirectory());
}

function withDirectoryTable(doc) {
  return splice(doc, DOC_DIR_BEGIN, DOC_DIR_END, renderDirectoryTable());
}

const FRONTMATTER_PATHS = /^---\r?\n(?:[\s\S]*?\n)?paths:/;

/**
 * Everything the two checks read, gathered once. Both checks are PURE over it, so a test can add an
 * orphan note or splice a doubled marker into a copy and ask which list it lands in — without writing
 * a file into a tree other test shards are reading.
 */
export function memorySnapshot(root = ROOT) {
  const rd = (rel) => fs.readFileSync(path.join(root, rel), "utf8").replace(/\r\n/g, "\n");
  const ex = (rel) => fs.existsSync(path.join(root, rel));
  const md = (dir) => (ex(dir) ? fs.readdirSync(path.join(root, dir)).filter((f) => f.endsWith(".md")).sort() : []);
  return {
    notes: loadNotes(root),
    assignments: loadAssignments(root),
    files: trackedFiles(root),
    rules: new Map(md(".claude/rules").map((f) => [`.claude/rules/${f}`, rd(`.claude/rules/${f}`)])),
    notesFiles: new Map(md(MODULE_NOTES_DIR).map((f) => [`${MODULE_NOTES_DIR}/${f}`, rd(`${MODULE_NOTES_DIR}/${f}`)])),
    history: ex(HISTORY_FILE) ? rd(HISTORY_FILE) : null,
    agents: ex("AGENTS.md") ? rd("AGENTS.md") : "",
    doc: ex(DIRECTORY_DOC) ? rd(DIRECTORY_DOC) : null,
  };
}

/**
 * The structure a rules file carries exactly once. More than one means a COPY of the file was spliced
 * into it (devices.md, 2026-10-22), which severs the rule it landed in; none means the build cannot
 * find the hand-written part. Either is corruption, so it is strict.
 */
export function markerProblems(rel, text) {
  const problems = [];
  if (!text.startsWith("---\npaths:")) problems.push(`${rel} does not OPEN with its paths: frontmatter — it would load for everyone at startup, or not at all`);
  for (const [label, needle] of [
    ["its paths: frontmatter line", /^paths:$/gm],
    ["its # Module memory heading", /^# Module memory/gm],
    ["the rules:begin marker", /<!-- module-memory:rules:begin/g],
    ["the rules:end marker", /<!-- module-memory:rules:end/g],
    ["its **Memory notes (N):** pointer line", /^\*\*Memory notes \(\d+\):\*\*/gm],
  ]) {
    const seen = (text.match(needle) || []).length;
    if (seen !== 1) problems.push(`${rel} carries ${label} ${seen} times, not once — repair it by hand (a copy spliced in severs the rule it landed in); build.mjs will not`);
  }
  if (/<!-- module-memory:notes:(begin|end)/.test(text)) problems.push(`${rel} carries the notes markers — the notes list belongs in its .claude/module-notes/ file, never in the auto-loaded rules file`);
  return problems;
}

/** continuations.json: every child is `<hand module>-continued[-N]` and names that hand module. */
export function continuationProblems(pairs = CONTINUATIONS, handIds = HAND_MODULE_IDS) {
  const problems = [];
  if (!pairs || typeof pairs !== "object" || Array.isArray(pairs)) return [`${CONTINUATIONS_FILE} is not a JSON object of { "<child>": "<parent>" }`];
  for (const [child, parent] of Object.entries(pairs)) {
    if (!handIds.includes(parent)) problems.push(`${CONTINUATIONS_FILE}: ${child} continues "${parent}", which is not a hand-written module`);
    else if (!new RegExp(`^${parent.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}-continued(?:-\\d+)?$`).test(child)) problems.push(`${CONTINUATIONS_FILE}: ${child} must be named ${parent}-continued or ${parent}-continued-<n>`);
    if (handIds.includes(child)) problems.push(`${CONTINUATIONS_FILE}: ${child} is already a hand-written module`);
  }
  return problems;
}

const globLives = (files) => (g) => { const re = globToRegExp(g); return files.some((f) => re.test(f)); };

/**
 * 🔴 STRICT — WHAT --check AND THE REQUIRED `validate` JOB REFUSE. Real damage only, and every item is
 * caused by the change in front of it — never by another session's notes. Empty = healthy.
 */
export function checkModuleMemory(snap = memorySnapshot(), { modules = MODULES, continuations = CONTINUATIONS, handIds = HAND_MODULE_IDS } = {}) {
  const problems = [];
  const ids = modules.map((m) => m.id);
  const buckets = new Set([...ids, GLOBAL, HISTORY]);

  for (const [slug, bucket] of Object.entries(snap.assignments)) {
    if (!buckets.has(bucket)) problems.push(`assignment ${slug} -> "${bucket}" is not a module, "${GLOBAL}" or "${HISTORY}" — the note is filed into nothing`);
  }
  problems.push(...continuationProblems(continuations, handIds));

  const lives = globLives(snap.files);
  for (const mod of modules) {
    if (!mod.globs.some(lives)) problems.push(`module ${mod.id}: none of its ${mod.globs.length} glob(s) matches a tracked file — it can never load`);
    const rel = rulesFileOf(mod.id);
    const current = snap.rules.get(rel);
    if (current === undefined) {
      problems.push(`module ${mod.id}: ${rel} is missing — run node scripts/module-memory/build.mjs`);
      continue;
    }
    problems.push(...markerProblems(rel, current));
    const size = Buffer.byteLength(current);
    if (size > MODULE_FILE_MAX_BYTES) {
      problems.push(`module ${mod.id}: ${rel} is ${size} bytes, over the hard limit of ${MODULE_FILE_MAX_BYTES} — the memory fold splits a file at ${MODULE_FILE_SPLIT_BYTES}, so this one grew past both in one change: run node scripts/module-memory/maintain.mjs --apply, which moves its newest rules into a continuation word for word`);
    }
  }
  for (const [rel, text] of snap.notesFiles) {
    if (FRONTMATTER_PATHS.test(text)) problems.push(`${rel} carries paths: — a notes file must never auto-load`);
  }
  for (const [rel, text] of snap.rules) {
    if (!FRONTMATTER_PATHS.test(text)) problems.push(`${rel} has no paths: — it would load at STARTUP for every session`);
  }
  if (withDirectory(snap.agents) === null) problems.push("AGENTS.md has no module directory markers (§2.2) — the build has nowhere to write");
  if (snap.doc === null) problems.push(`${DIRECTORY_DOC} is missing — it holds the module directory table`);
  else if (withDirectoryTable(snap.doc) === null) problems.push(`${DIRECTORY_DOC} has no module directory-table markers — the build has nowhere to write`);
  return problems;
}

/**
 * HEALTH — the upkeep the memory fold does or reports. Never a failure: each item is
 * `{ kind, fix, text }`, where `fix` says whether the fold fixes it by itself ("fold") or only lists it
 * for a session to settle ("report").
 */
export function memoryHealth(snap = memorySnapshot(), { modules = MODULES } = {}) {
  const items = [];
  const add = (kind, fix, text) => items.push({ kind, fix, text });
  const { notes, assignments } = snap;
  const ids = modules.map((m) => m.id);

  for (const text of groupNotes(modules)) add("group", "report", text);
  for (const slug of notes.keys()) {
    if (!(slug in assignments)) add("inbox", "fold", `${slug} is waiting to be filed under a module`);
  }
  // Where there is no memory folder there is nothing to compare: that is not 1,800 vanished notes.
  if (notes.size) {
    for (const slug of Object.keys(assignments)) {
      if (!notes.has(slug)) add("dangling", "fold", `assignment ${slug} names a note that is not in ${NOTES_HOME}/`);
    }
  }

  const lives = globLives(snap.files);
  for (const mod of modules) {
    const dead = mod.globs.filter((g) => !lives(g));
    if (dead.length && dead.length < mod.globs.length) for (const g of dead) add("dead-glob", "report", `module ${mod.id}: glob ${g} matches no tracked file (its other globs still load it)`);
    const rel = rulesFileOf(mod.id);
    const current = snap.rules.get(rel);
    if (current === undefined) continue;
    const misplaced = misplacedRules(current);
    for (const rule of misplaced) add("misplaced", "fold", `${rel}: "${ruleName(rule)}" is written outside the rules:begin and rules:end markers — the next build moves it inside`);
    if (!misplaced.length && current !== renderModuleFile(mod, assignments, notes, current, null)) add("stale", "fold", `${rel} — its generated parts are behind the module map`);
    const size = Buffer.byteLength(current);
    if (size > MODULE_FILE_SPLIT_BYTES) add("split", "fold", `${rel} is ${size} bytes, past the split size ${MODULE_FILE_SPLIT_BYTES} — the fold moves its newest rules to a continuation`);
    else if (size > MODULE_FILE_SOFT_BYTES) add("size", "report", `${rel} is ${size} bytes, past the soft size ${MODULE_FILE_SOFT_BYTES} (split at ${MODULE_FILE_SPLIT_BYTES})`);
    // Measured on the bullet's own line, as tests/agents-long-hooks-cite-docs.test.ts measures AGENTS.md.
    for (const r of ruleBullets(current)) {
      const lineBytes = Buffer.byteLength(r.text.split("\n")[0]);
      if (lineBytes > LONG_RULE_BYTES && !DOCS_POINTER.test(r.text)) add("long-rule", "report", `${rel}: "${r.head.slice(0, 90)}" is ${lineBytes} bytes and names no docs/ file — move its account to docs/, keep the cue`);
    }

    const notesRel = notesFileOf(mod.id);
    const wantNotes = renderNotesFile(mod, assignments, notes);
    const notesText = snap.notesFiles.get(notesRel);
    if (wantNotes === null) {
      if (notesText !== undefined) add("stale", "fold", `${notesRel} exists but no note is filed under ${mod.id}`);
      continue;
    }
    if (notesText === undefined) { add("stale", "fold", `${notesRel} is missing`); continue; }
    if (notesText !== wantNotes) add("stale", "fold", `${notesRel} is behind the assignments`);
    const notesSize = Buffer.byteLength(notesText);
    if (notesSize > NOTES_FILE_SPLIT_BYTES) add("split", "fold", `${notesRel} is ${notesSize} bytes, past the split size ${NOTES_FILE_SPLIT_BYTES} — the fold moves notes to a continuation`);
    else if (notesSize > NOTES_FILE_SOFT_BYTES) add("size", "report", `${notesRel} is ${notesSize} bytes, past the soft size ${NOTES_FILE_SOFT_BYTES} (split at ${NOTES_FILE_SPLIT_BYTES})`);
  }

  for (const rel of snap.notesFiles.keys()) {
    if (!ids.includes(path.basename(rel, ".md"))) add("stray", "report", `${rel} is not a module in scripts/module-memory/modules.mjs`);
  }
  for (const rel of snap.rules.keys()) {
    if (!ids.includes(path.basename(rel, ".md"))) add("stray", "report", `${rel} is not a module in scripts/module-memory/modules.mjs (it still loads by its own paths:)`);
  }

  if (snap.history !== renderHistory(assignments, notes)) add("stale", "fold", `${HISTORY_FILE} is behind the assignments`);
  const rebuilt = withDirectory(snap.agents);
  if (rebuilt !== null && rebuilt !== snap.agents) add("stale", "fold", "AGENTS.md module directory line is behind the module map");
  if (snap.doc !== null) {
    const rebuiltDoc = withDirectoryTable(snap.doc);
    if (rebuiltDoc !== null && rebuiltDoc !== snap.doc) add("stale", "fold", `${DIRECTORY_DOC} module directory table is behind the module map`);
  }

  const ruleFiles = modules.filter((m) => snap.rules.has(rulesFileOf(m.id))).map((m) => ({ id: m.id, text: snap.rules.get(rulesFileOf(m.id)) }));
  const clashes = findRuleClashes(ruleFiles);
  for (const p of clashes.duplicates) add("duplicate", "report", `the same rule in ${[...new Set(p.map((x) => x.id))].join(", ")}: "${p[0].head.slice(0, 90)}"`);
  for (const p of clashes.conflicts) add("conflict", "report", `one headline, ${p.length} different texts — ${p.map((x) => x.id).join(", ")}: "${p[0].head.slice(0, 90)}" — edit the stale one`);
  for (const p of clashes.polarity) add("polarity", "report", `headlines that differ only by a never/not — ${p.map((x) => `${x.id}: "${x.head.slice(0, 60)}"`).join(" vs ")} — check they do not contradict`);
  return items;
}

/** One line per kind, for --check and the fold's log. */
export function healthSummary(items) {
  const counts = new Map();
  for (const it of items) counts.set(it.kind, (counts.get(it.kind) || 0) + 1);
  return [...counts.entries()].map(([k, n]) => `${n} ${k}`).join(", ");
}

function build(seedDir) {
  const notes = loadNotes();
  const assignments = loadAssignments();
  fs.mkdirSync(path.join(ROOT, ".claude/rules"), { recursive: true });
  const report = [];
  const moved = [];
  for (const mod of MODULES) {
    const rel = rulesFileOf(mod.id);
    const existing = exists(rel) ? read(rel) : null;
    for (const rule of misplacedRules(existing)) moved.push(`${rel}: "${ruleName(rule)}"`);
    const seedPath = seedDir ? path.join(seedDir, `${mod.id}.md`) : null;
    const seed = seedPath && fs.existsSync(seedPath) ? fs.readFileSync(seedPath, "utf8") : null;
    const text = renderModuleFile(mod, assignments, notes, existing, seed);
    fs.writeFileSync(path.join(ROOT, rel), text);
    // The notes file is generated whole; one for a module with no notes left is a generated file
    // gone stale, removed here so --check stays clean (it is never a hand-written document).
    const notesRel = notesFileOf(mod.id);
    const notesText = renderNotesFile(mod, assignments, notes);
    if (notesText === null) {
      if (exists(notesRel)) fs.rmSync(path.join(ROOT, notesRel));
    } else {
      fs.mkdirSync(path.join(ROOT, MODULE_NOTES_DIR), { recursive: true });
      fs.writeFileSync(path.join(ROOT, notesRel), notesText);
    }
    report.push(`${mod.id.padEnd(17)} ${String(Buffer.byteLength(text)).padStart(6)} bytes  ${Object.values(assignments).filter((b) => b === mod.id).length} notes${notesText ? ` (${Buffer.byteLength(notesText)} bytes in ${notesRel})` : ""}`);
  }
  fs.mkdirSync(path.join(ROOT, path.dirname(HISTORY_FILE)), { recursive: true });
  fs.writeFileSync(path.join(ROOT, HISTORY_FILE), renderHistory(assignments, notes));
  const agents = read("AGENTS.md");
  const rebuilt = withDirectory(agents);
  if (rebuilt !== null && rebuilt !== agents) fs.writeFileSync(path.join(ROOT, "AGENTS.md"), rebuilt);
  const doc = exists(DIRECTORY_DOC) ? read(DIRECTORY_DOC) : null;
  const rebuiltDoc = doc === null ? null : withDirectoryTable(doc);
  if (rebuiltDoc !== null && rebuiltDoc !== doc) fs.writeFileSync(path.join(ROOT, DIRECTORY_DOC), rebuiltDoc);
  console.log(report.join("\n"));
  for (const line of moved) console.log(`NOTE: moved a misplaced rule back between the markers — ${line}`);
  if (rebuilt === null) console.log("NOTE: AGENTS.md has no module directory markers yet — the directory was not written.");
  if (rebuiltDoc === null) console.log(`NOTE: ${DIRECTORY_DOC} has no module directory-table markers yet — the table was not written.`);
}

/**
 * File every laptop note no assignment claims (by the fold's classifier) and drop assignments
 * whose note no longer exists. `scripts/sync-cloud-context.mjs` runs this after every refresh.
 * Returns the counts. With no memory folder it changes nothing: every note would read as vanished.
 */
export async function fileNewNotes() {
  const { classify } = await import("./fold.mjs");
  const lib = await import("./modules.mjs");
  const dir = laptopNotesDir();
  const assignments = loadAssignments();
  let filed = 0;
  let dropped = 0;
  if (!dir || !fs.existsSync(dir)) return { filed, dropped };
  for (const f of fs.readdirSync(dir)) {
    if (!f.endsWith(".md") || INDEX_FILES.has(f)) continue;
    const slug = f.slice(0, -3);
    if (slug in assignments) continue;
    const { module, how } = classify(slug, fs.readFileSync(path.join(dir, f), "utf8"), lib);
    assignments[slug] = module;
    filed++;
    console.log(`module memory: filed ${slug} -> ${module} (${how})`);
  }
  for (const slug of Object.keys(assignments)) {
    if (!fs.existsSync(path.join(dir, `${slug}.md`))) { delete assignments[slug]; dropped++; }
  }
  const sorted = Object.fromEntries(Object.keys(assignments).sort().map((k) => [k, assignments[k]]));
  fs.writeFileSync(path.join(ROOT, ASSIGNMENTS_FILE), JSON.stringify(sorted, null, 2) + "\n");
  return { filed, dropped };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes("--notes")) {
    const id = process.argv[process.argv.indexOf("--notes") + 1];
    const mod = MODULES.find((m) => m.id === id);
    if (!mod) { console.error(`module memory: "${id ?? ""}" is not a module — ls .claude/rules/ lists them`); process.exit(2); }
    const notes = loadNotes();
    if (!notes.size) { console.error("module memory: no memory folder on this machine, so there are no descriptions to print"); process.exit(1); }
    for (const slug of slugsOf(mod, loadAssignments())) console.log(`- ${slug} — ${notes.get(slug) || "(the note is gone from the laptop)"}`);
  } else if (process.argv.includes("--file-new")) {
    const { filed, dropped } = await fileNewNotes();
    console.log(`module memory: ${filed} new note(s) filed, ${dropped} vanished note(s) dropped`);
    build(null);
  } else if (process.argv.includes("--check") || process.argv.includes("--health")) {
    const problems = checkModuleMemory();
    const items = memoryHealth();
    if (process.argv.includes("--health")) {
      for (const fix of ["fold", "report"]) {
        const mine = items.filter((it) => it.fix === fix);
        console.log(`\n${fix === "fold" ? "The memory fold fixes these by itself" : "Reported for a session to settle (never a failure)"} — ${mine.length}`);
        for (const it of mine) console.log(`  [${it.kind}] ${it.text}`);
      }
      console.log("");
    }
    if (problems.length) {
      console.error(`module memory: ${problems.length} problem(s) — real damage, so the required check refuses it\n- ${problems.join("\n- ")}`);
      process.exit(1);
    }
    console.log("module memory: healthy");
    if (items.length) console.log(`module memory: ${items.length} upkeep item(s) for the fold, never a failure (${healthSummary(items)}) — node scripts/module-memory/build.mjs --health lists them`);
  } else {
    const i = process.argv.indexOf("--seed-rules");
    build(i !== -1 ? process.argv[i + 1] : null);
  }
}
