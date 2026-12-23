// MODULE MEMORY — the guard that keeps it working (owner-approved 2026-10-02; docs/module-memory.md).
//
// WHY THIS EXISTS. The always-loaded rulebook (AGENTS.md + the MEMORY.md index) has a hard ceiling,
// so every new rule pushed an older one out of sight and a session returning to an old module no
// longer knew its rules. Module memory moved each module's rules and notes into
// `.claude/rules/<id>.md`, which Claude Code loads by itself when a session reads one of the
// module's files (`paths:` frontmatter), plus a hook for work that opens no file.
//
// Every way that silently stops working is pinned here, in the required `validate` job — and since
// 2026-12-21 ONLY real damage is (owner: "strict tests only for real problems … memory upkeep must
// never block development"). An orphan note, a stale generated file and a size margin are UPKEEP:
// `build.mjs --health` lists them and the memory fold fixes them in its own PR (sections 8-10).
//   - a note filed into a bucket that is no module; a module none of whose globs matches a file
//   - a rules file with no `paths:` (it would load at STARTUP — the cost this exists to end), or
//     with its structure doubled or broken; a rules file over the 100,000-byte hard limit
//   - the notes list creeping back into the auto-loaded rules file (2026-12-14: it was most of its bytes)
//   - the glob dialect drifting from what the route groups need
//   - the hook losing its routing (prompt, SQL, shell, file tools)
//   - a single-module rule written back into AGENTS.md, which re-grows the startup file
import { strict as assert } from "node:assert";
import { existsSync, readFileSync } from "node:fs";

import {
  MODULES, MODULE_FILE_MAX_BYTES, MODULE_FILE_SPLIT_BYTES, continuationModules, globToRegExp, modulesForPath, mentions, notesFileOf, rootOf,
} from "../scripts/module-memory/modules.mjs";
import { groupedModules, groupNotes, MODULE_GROUPS, UNGROUPED } from "../scripts/module-memory/groups.mjs";
import { checkModuleMemory, continuationProblems, memoryHealth, memorySnapshot, misplacedRules, renderModuleFile } from "../scripts/module-memory/build.mjs";
import { classify, parseUpkeep, settleIndex } from "../scripts/module-memory/fold.mjs";
import { planUpkeep } from "../scripts/module-memory/maintain.mjs";
import { findRuleClashes, ruleBullets, takeTail } from "../scripts/module-memory/rules-text.mjs";
import {
  MODULE_MEMORY_HEADER,
  POINTER_MAX_BYTES,
  modulesFor,
  normalizePath,
  ruleHeadlines,
  renderPointer,
} from "../.claude/hooks/module-memory-injector.mjs";

const lib = { MODULES, mentions, modulesForPath };

/** Cross-cutting modules: a rule citing their files can legitimately be global. */
// `platform-ai` joined on 2026-11-13, the day it was split out of `platform`: the one door every AI
// call goes through binds every module (`tests/ai-one-door.test.ts` reads the whole repo), so the
// AGENTS.md rule that cites its files is a rule for everyone, exactly as it was under `platform`.
const CROSS_CUTTING = new Set(["engineering", "sessions", "database", "platform", "platform-design-tokens", "platform-ai"]);

/**
 * Global rules in AGENTS.md that cite ONE business module's files on purpose. Adding to this list
 * is a decision: the rule must apply to work in EVERY module, not just the one it cites.
 */
const DELIBERATELY_GLOBAL = [
  "THE DOCUMENT IDENTITY", // every company document in every module wears it; its code lives in hiring-pack
  "THE SQUARE-EDGE GOLDEN RULE", // every page in every module; one of its pinning tests sits in hiring-pack
];

export function runModuleMemoryTests() {
  // 1. The system is consistent: no orphan, no dead glob, nothing stale, nothing loading at startup.
  assert.deepEqual(
    checkModuleMemory(),
    [],
    "module memory is broken — run `node scripts/module-memory/build.mjs` and read each problem; "
      + "an ORPHAN note needs a module in scripts/module-memory/assignments.json",
  );

  // 2. The glob dialect. Route groups are reached with `**`, never with literal parentheses.
  const g = (glob: string, p: string) => globToRegExp(glob).test(p);
  assert.ok(g("app/**/payroll/**", "app/(admin)/payroll/page.tsx"), "`**` must cross a route group");
  assert.ok(g("app/**/payroll/**", "app/api/payroll/run/route.ts"));
  assert.ok(!g("app/**/payroll/**", "app/(admin)/admin/m-payroll/page.tsx"), "a segment must match whole");
  assert.ok(g("src/lib/sales/*", "src/lib/sales/closing-period-gate.ts"));
  assert.ok(!g("src/lib/sales/*", "src/lib/sales/weekly/export.ts"), "`*` must not cross a folder");
  assert.ok(g("tests/*{closing,qema}*", "tests/qema-warehouse-split.test.ts"), "braces inside a segment");
  assert.deepEqual(modulesForPath("src/lib/sales/weekly/export.ts"), ["weekly-sales"], "weekly is not closing");
  assert.ok(modulesForPath("src/lib/payroll/policy.ts").includes("payroll"));
  assert.ok(modulesForPath("src/lib/phoenix-crm/visit.ts").includes("phoenix-crm"));

  // 3. The hook routes work that opens no file.
  const root = "F:\\Phoenix Workforce\\_wt-anything";
  const prompt = modulesFor({ hook_event_name: "UserPromptSubmit", prompt: "why did the held payroll row vanish?" }, lib, root);
  assert.ok(prompt.touched.includes("payroll") && prompt.inject, "a payroll question must bring payroll memory");
  const quiet = modulesFor({ hook_event_name: "UserPromptSubmit", prompt: "hello, what time is it in Cairo" }, lib, root);
  assert.deepEqual(quiet.touched, [], "small talk must load nothing");
  const sql = modulesFor(
    { hook_event_name: "PreToolUse", tool_name: "mcp__supabase-production__execute_sql", tool_input: { query: "select * from phoenix_crm_visits" } },
    lib,
    root,
  );
  assert.ok(sql.touched.includes("phoenix-crm"), "SQL on a module's tables must bring that module");
  const shell = modulesFor(
    { hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: "sed -n 1,40p src/lib/sales/closing-period-gate.ts" } },
    lib,
    root,
  );
  assert.ok(shell.touched.includes("sales-closing"), "a shell read of a module file must bring that module");
  const read = modulesFor(
    { hook_event_name: "PreToolUse", tool_name: "Read", tool_input: { file_path: `${root}\\src\\lib\\recruitment\\a.ts` } },
    lib,
    root,
  );
  assert.deepEqual(read, { touched: ["recruitment"], inject: false }, "a Read is recorded, never injected — Claude Code loads it");
  assert.equal(normalizePath("F:\\Phoenix Workforce\\_wt-x\\src\\lib\\vacation\\a.ts", root), "src/lib/vacation/a.ts",
    "a path into ANY checkout — with the space in 'Phoenix Workforce' — must reduce to repo-relative");

  // 3a. 🔴 HARNESS TEXT AND SEARCH PATTERNS ARE NOT THE WORK (.claude/hooks/lib/harness-text.mjs).
  // Measured 2026-10-08: one settings audit that touched no module was handed payroll, sales-closing,
  // sales-attribution, recruitment, notifications and engineering, because a background agent's
  // `<task-notification>` arrives in `prompt` and a quoted grep pattern reads like a command.
  const said = (prompt: string) => modulesFor({ hook_event_name: "UserPromptSubmit", prompt }, lib, root).touched;
  const notice = "<task-notification>\n<summary>Agent finished</summary>\n<result>The payroll batch and the "
    + "monthly closing read src/lib/payroll/policy.ts; one notification email was queued.</result>\n</task-notification>";
  assert.deepEqual(said(notice), [], "a background agent's notification is the harness speaking, not the owner");
  assert.deepEqual(
    said("[SYSTEM NOTIFICATION - NOT USER INPUT]\nThis is an automated background-task event about the payroll run.\n"),
    [],
    "the system banner and its paragraph are harness text",
  );
  const mixed = said(`why did the held payroll row vanish?\n${notice.replace(/payroll/g, "recruitment")}`);
  assert.ok(mixed.includes("payroll") && !mixed.includes("recruitment"),
    `the owner's own sentence still routes, the envelope after it does not: ${JSON.stringify(mixed)}`);
  const shellOf = (command: string) =>
    modulesFor({ hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command } }, lib, root).touched;
  assert.ok(!shellOf('git grep -n "railway run" -- docs/x.md').includes("engineering"),
    "a quoted SEARCH pattern is not railway work");
  assert.ok(shellOf("railway status").includes("engineering"), "a bare railway command still is");
  assert.ok(shellOf('node "F:/Phoenix Workforce/_wt-x/scripts/new-session.mjs" --status').includes("sessions"),
    "a quoted PATH is real work — every path under 'Phoenix Workforce' is quoted for its space");
  assert.deepEqual(
    modulesFor({ hook_event_name: "PreToolUse", tool_name: "Grep", tool_input: { pattern: "src/lib/payroll/" } }, lib, root).touched,
    [],
    "a Grep pattern is what is hunted for; only its path and glob say where the work is",
  );
  assert.ok(
    modulesFor({ hook_event_name: "PreToolUse", tool_name: "Grep", tool_input: { pattern: "x", path: "src/lib/payroll/policy.ts" } }, lib, root)
      .touched.includes("payroll"),
    "a Grep INTO a module's folder still routes",
  );

  // 4. 🔴 THE POINTER FITS ITSELF; A BIG MODULE NEVER TURNS THIS JOB RED (owner, 2026-12-21: "Auto-Summary:
  // generate a summary that fits the Hook limits automatically"). Claude Code shows only a 2,000-character
  // preview of hook context past 10,000 characters, and this hook sends two pointers, so each gets
  // POINTER_MAX_BYTES. Until that day a pointer past 4,000 bytes reddened this required job and the only
  // cure was a hand split — phoenix-crm four times, time-off three, the manager plan five. Now the
  // pointer keeps the headlines that fit, golden and locked rules FIRST, and names how many more the
  // file holds; a session is told to open the file, which delivers every rule.
  for (const m of MODULES) {
    const p = renderPointer(m, readFileSync(`.claude/rules/${m.id}.md`, "utf8"));
    assert.ok(Buffer.byteLength(p) <= POINTER_MAX_BYTES, `${m.id}: its pointer is ${Buffer.byteLength(p)} bytes, over ${POINTER_MAX_BYTES} — renderPointer must fit it by itself`);
  }
  const heavy = { id: "heavy", title: "Heavy" };
  const rulesFixture = (bullets: string[], notes = 3) => [
    "---", "paths:", '  - "src/**"', "---", "", "# Module memory — Heavy", "",
    "<!-- module-memory:rules:begin — hand-written; add this module's rules here -->", "## Rules", "",
    ...bullets, "<!-- module-memory:rules:end -->", "", `**Memory notes (${notes}):** x`, "",
  ].join("\n");
  const many = Array.from({ length: 70 }, (_, i) => `- **ORDINARY RULE ${i} ${"WORD ".repeat(12).trim()}** its body`);
  many.splice(55, 0, "- 🥇 **THE LATE GOLDEN RULE THAT MUST STILL SHOW** its body");
  const fitted = renderPointer(heavy, rulesFixture(many));
  assert.ok(Buffer.byteLength(fitted) <= POINTER_MAX_BYTES, `a 71-rule module's pointer is ${Buffer.byteLength(fitted)} bytes, over ${POINTER_MAX_BYTES}`);
  assert.match(fitted, /THE LATE GOLDEN RULE THAT MUST STILL SHOW/, "a golden rule is shown first, wherever it sits in the file");
  assert.match(fitted, /^ {2}- plus \d+ more rule\(s\) in the file — open it before changing this module$/m, "a trimmed pointer says how many more the file holds");
  const shownCount = (fitted.match(/^ {2}- (?!plus \d)/gm) ?? []).length;
  assert.equal(shownCount + Number(/plus (\d+) more/.exec(fitted)?.[1]), 71, "the headlines shown plus the count left out must be every rule");
  assert.match(fitted, /— 71 rule\(s\) and 3 note\(s\) via/, "the title still counts every rule");
  assert.doesNotMatch(fitted, /…/, "never an ellipsis (AGENTS.md §4)");
  const few = renderPointer(heavy, rulesFixture(many.slice(0, 5)));
  assert.equal((few.match(/^ {2}- /gm) ?? []).length, 5, "a module that fits comes through whole");
  assert.doesNotMatch(few, /more rule/, "and with no closing count");
  // A module the fold split is ONE pointer that counts and names every file.
  const joined = renderPointer(heavy, [rulesFixture(many.slice(0, 3)), rulesFixture(many.slice(3, 5))], POINTER_MAX_BYTES, ["heavy-continued"]);
  assert.match(joined, /— 5 rule\(s\) and 6 note\(s\) via `\.claude\/rules\/heavy\.md` \+ `\.claude\/rules\/heavy-continued\.md`\./, "a split module's pointer must count and name both files");
  assert.ok(ruleHeadlines(readFileSync(".claude/rules/payroll.md", "utf8")).length > 0, "rule headlines must parse");
  // 4a. The header rides on EVERY delivery and comes back after each compaction (1,467 deliveries in 50
  // sessions, 13-19 Dec 2026), so it stays short — and it still carries its three instructions.
  const header = MODULE_MEMORY_HEADER.join("\n");
  assert.ok(header.length <= 260, `the module-memory header is ${header.length} chars; keep it at 260 or under`);
  assert.match(header, /binds like AGENTS\.md/, "the header must say each file binds like AGENTS.md");
  assert.match(header, /Read the file before changing or answering/, "the header must say to read the file first");
  assert.match(header, /\.claude\/module-notes\/<id>\.md/, "the header must name the notes file");
  // The notes count now comes from the rules file's one pointer line, not from an in-file list. A
  // parser left on the old `## Memory notes (N)` heading would report 0 for every module, silently.
  assert.match(
    renderPointer(MODULES.find((m) => m.id === "payroll")!, readFileSync(".claude/rules/payroll.md", "utf8")),
    /— \d+ rule\(s\) and [1-9]\d* note\(s\) via/,
    "the pointer must count payroll's notes from the rules file's `**Memory notes (N):**` line",
  );

  // 5. The fold files a note by its own words when its session left no record.
  const filed = classify("a-held-payroll-row-test", "---\nname: x\n---\nThe salary batch drops a held payroll row at publish.", lib);
  assert.equal(filed.module, "payroll");
  assert.equal(filed.how, "its own words", "a clear winner must still report as a clear winner, not as a tie");

  // 5a. 🔴 A TIE IS NOT A MATCH, and it must not be reported as a confident one. Measured
  // 2026-10-03: `a-not-loaded-assertion-is-satisfied-by-a-refusal` scored 2 across five modules and
  // was filed under `crm` — the one module its session had touched — as a "best match". It is a note
  // about module memory. A shared top score now prefers the fallback when it is among the tied, and
  // the `how` says it was a guess either way, so the fold's own PR shows which rows to check.
  const tie = classify(
    "a-tie-must-not-read-as-a-match",
    "---\nname: x\n---\nOne mentions payroll and the other mentions source of sales, nothing else.",
    lib,
  );
  assert.match(tie.how, /^tied at \d+ with .+ — a guess, move it if wrong$/, `a tie must say so: ${tie.how}`);
  assert.ok(!/best match|its own words|the only module/.test(tie.how), "a tie must not borrow a confident wording");

  // 5b. Settling the index removes ONLY pointers whose notes all load with a module on main: the
  // owner's RULE #1 block stays whole, global notes stay, the inbox heading stays, and an emptied
  // section goes. A pointer to a note NOT yet on main stays — the git half lands first.
  const index = [
    "# Memory Index",
    "## 🥇 RULE #1 - never trim, never forget",
    "- [held row](held-row.md) - payroll, but protected",
    "## In flight",
    "- [held row](held-row.md) - goes: filed under payroll on main",
    "- [owner](owner.md) - stays: global",
    "- [new](new-note.md) - stays: not on main yet",
    "## Old topic",
    "- [crm](crm-note.md) - goes, and the empty section with it",
    "## Inbox",
  ].join("\n");
  const settled = settleIndex(index, { "held-row": "payroll", owner: "global", "crm-note": "crm" });
  assert.equal(settled.removed, 2);
  assert.match(settled.text, /RULE #1[^]*held-row\.md\) - payroll, but protected/);
  assert.match(settled.text, /owner\.md/);
  assert.match(settled.text, /new-note\.md/);
  assert.doesNotMatch(settled.text, /## Old topic/);
  assert.match(settled.text, /## Inbox/);

  // 5c. 🔴 THE FOLD RUNS THREE TIMES A DAY (owner, 2026-10-03), so its branch name must carry the
  // CLOCK and not only the day. `git worktree add -b` fails outright on an existing branch, and the
  // local branch outlives both the temporary worktree it made and the PR's merge (GitHub deletes
  // only the remote one) — so a day-only name breaks every second run of a day that files a note
  // twice, with nothing to show for it but a git error buried in a scheduled run's output.
  const foldSrc = readFileSync("scripts/module-memory/fold.mjs", "utf8");
  assert.match(foldSrc, /const stamp = `\$\{day\}-\$\{clock[^`]*`/, "the fold must build a day+clock stamp");
  assert.match(foldSrc, /hourCycle: "h23"/, "the clock must be 24-hour, or midnight reads as hour 24");
  assert.match(foldSrc, /const branch = `codex\/memory-fold-\$\{stamp\}`/, "the branch must use the day+clock stamp");
  assert.doesNotMatch(foldSrc, /memory-fold-\$\{day\}/, "a day-only branch name cannot survive three runs a day");

  // 5d. 🔴 THE "A FOLD PR IS ALREADY OPEN" THROTTLE KEYS ON THE BRANCH, NOT THE TITLE. A title test
  // matched any open PR with "memory fold" in its name — a PR *about* the fold then stopped every
  // run until it merged, which is exactly what #5215 did to itself on 2026-10-03. Only this script
  // creates `codex/memory-fold-<digits>`, so the branch is the signal a human cannot collide with.
  assert.match(foldSrc, /\/\^codex\\\/memory-fold-\\d\//, "the open-fold throttle must match the fold's own branch");
  assert.doesNotMatch(foldSrc, /test\(p\.title\)/, "the open-fold throttle must not key on a PR title");
  assert.ok(
    !/^codex\/memory-fold-\d/.test("codex/memory-fold-cadence"),
    "the branch pattern must require digits, so a human branch named after the fold is not mistaken for one",
  );

  // 6. A rule that belongs to ONE business module must not grow back into AGENTS.md.
  const agents = readFileSync("AGENTS.md", "utf8");
  const offenders: string[] = [];
  for (const line of agents.split("\n")) {
    if (!/^- /.test(line)) continue;
    if (DELIBERATELY_GLOBAL.some((h) => line.includes(h))) continue;
    const cited = [...line.matchAll(/`((?:src|app|tests)\/[^`\s]+)`/g)].map((m) => m[1]);
    if (!cited.length) continue;
    // Every file the rule cites belongs to a business module (overlapping test-name globs can give
    // one file two owners — phoenix-crm and crm — so judge per file, never by counting owners).
    const owned = cited.map((p) => modulesForPath(p).filter((id: string) => !CROSS_CUTTING.has(id)));
    if (owned.every((o: string[]) => o.length > 0)) offenders.push(`${[...new Set(owned.flat())].join("/")}: ${line.slice(0, 120)}`);
  }
  assert.deepEqual(
    offenders,
    [],
    "These AGENTS.md rules cite only one module's files, so they belong in that module's memory "
      + "(.claude/rules/<id>.md, ## Rules) — AGENTS.md is re-sent on every request and holds only rules true everywhere. "
      + "If a rule truly applies to every module, add its headline to DELIBERATELY_GLOBAL with the reason.",
  );

  // 7. 🔴 EACH RULES FILE CARRIES ITS STRUCTURE EXACTLY ONCE — A DUPLICATED HEADER IS INVISIBLE TO
  // EVERY OTHER CHECK IN THIS FILE. Found on `main` 2026-10-22: `.claude/rules/devices.md` held a
  // second copy of its own frontmatter, H1, scope line and `rules:begin` marker spliced INTO rule
  // bullet #6 — severing the `mdm-console` host-split rule, orphaning its tail (`, never a prefix.`)
  // on a line of its own, and costing ~4.7 KB of always-loaded context on every devices session.
  // Nothing objected: `checkModuleMemory()` asks about orphan notes, dead globs, a stale GENERATED
  // block, the cap and a MISSING `paths:` — and a SECOND `paths:` buried in the hand-written half is
  // none of those. The generated block was byte-perfect, so the file read as healthy.
  //
  // 🔴 COUNTING THE LANDMARKS IS THE WHOLE TEST, AND IT IS DELIBERATELY NOT A SHAPE CHECK ON THE
  // RULES BLOCK. The tempting sharper guard — "every non-empty line in the rules block is a bullet,
  // a heading or a marker", which is exactly what the severed tail violated — was measured against
  // all 56 files first and would have reddened 23 of them on 68 legitimate lines: the `_No module
  // rules yet._` placeholders, the "moved out of X so its pointer stays under the margin" notes, the
  // sibling-module preambles and ordinary wrapped continuations. A splice cannot duplicate a file
  // into another without bringing these markers with it, so counting them catches the real shape
  // without a single false red.
  for (const m of MODULES) {
    const path = `.claude/rules/${m.id}.md`;
    // Normalised: core.autocrlf=true puts CRLF in this working tree and the CI runner checks out LF,
    // so an anchored `^...$` match would be red here and green there (or the reverse).
    const text = readFileSync(path, "utf8").replace(/\r\n/g, "\n");
    assert.ok(
      text.startsWith("---\npaths:"),
      `${path} must OPEN with its \`paths:\` frontmatter — Claude Code reads the globs from there, and a file `
        + "whose frontmatter is not first loads for everyone at startup or not at all",
    );
    for (const [label, needle] of [
      ["its `paths:` frontmatter line", /^paths:$/gm],
      ["its `# Module memory` heading", /^# Module memory/gm],
      ["the rules:begin marker", /<!-- module-memory:rules:begin/g],
      ["the rules:end marker", /<!-- module-memory:rules:end/g],
      ["its `**Memory notes (N):**` pointer line", /^\*\*Memory notes \(\d+\):\*\*/gm],
    ] as const) {
      const seen = (text.match(needle) ?? []).length;
      assert.equal(
        seen,
        1,
        `${path} carries ${label} ${seen} times, not once. More than one means a COPY OF THE FILE was `
          + "spliced into it, which severs whichever rule it landed in and leaves that rule's tail orphaned "
          + "(devices.md, 2026-10-22) — repair the file by hand, rejoining the broken bullet; "
          + "`build.mjs` regenerates only the generated parts and will not fix this.",
      );
    }
    // 🔴 THE NOTES LIST NEVER RETURNS TO THE RULES FILE (2026-12-14). Claude Code loads the WHOLE
    // rules file on every read of a module file; the generated notes list was most of its bytes
    // (sessions: 56 KB of 72 KB). It lives in `.claude/module-notes/<id>.md`, which has no `paths:`
    // and is opened on demand from the pointer line counted above.
    assert.doesNotMatch(text, /<!-- module-memory:notes:(begin|end)/,
      `${path} carries the notes markers — the notes list belongs in ${notesFileOf(m.id)}, never in the auto-loaded rules file`);
    const notesPath = notesFileOf(m.id);
    if (!existsSync(notesPath)) continue;
    const notesText = readFileSync(notesPath, "utf8").replace(/\r\n/g, "\n");
    assert.ok(!notesText.startsWith("---"), `${notesPath} must carry NO frontmatter — with \`paths:\` it would auto-load again`);
    for (const [label, needle] of [
      ["the notes:begin marker", /<!-- module-memory:notes:begin/g],
      ["the notes:end marker", /<!-- module-memory:notes:end/g],
    ] as const) {
      const seen = (notesText.match(needle) ?? []).length;
      assert.equal(seen, 1, `${notesPath} carries ${label} ${seen} times, not once — rebuild it with node scripts/module-memory/build.mjs`);
    }
  }

  // 8. 🔴 ANOTHER SESSION'S NOTES NEVER TURN A PR RED (owner, 2026-12-21: "Memory Isolation … one
  // session's notes never break another session's PR"). Until that day an ORPHAN note — written by any
  // of ~20 sessions and mirrored into whichever PR refreshed next — failed this required job for a PR
  // that had not touched memory at all (PR 1399's red, 21 Dec, was a pins note from another session).
  // Memory tests were 5 of the 77 red CI runs since 8 Dec. Upkeep is now listed by memoryHealth() and
  // fixed by the fold; only REAL damage stays in checkModuleMemory(). Both are pure over a snapshot,
  // so each case below is a copy changed in memory, and nothing is written into the tree.
  // The notes themselves are on the laptop only, so CI has none: every filed name stands for its note here.
  const onDisk = memorySnapshot();
  const snap = { ...onDisk, notes: new Map(Object.keys(onDisk.assignments).map((slug) => [slug, "a note"] as [string, string])) };
  const PAY = ".claude/rules/payroll.md";
  const pay = snap.rules.get(PAY)!;
  const withRules = (rel: string, text: string) => ({ ...snap, rules: new Map([...snap.rules, [rel, text]]) });
  const upkeepOnly = (label: string, s: typeof snap, kind: string, pattern: RegExp) => {
    assert.deepEqual(checkModuleMemory(s), [], `${label} is upkeep — it must never fail the required check`);
    assert.ok(memoryHealth(s).some((i: { kind: string; text: string }) => i.kind === kind && pattern.test(i.text)), `${label} must be listed by memoryHealth() as "${kind}"`);
  };
  upkeepOnly("an orphan note", { ...snap, notes: new Map([...snap.notes, ["a-note-no-module-claims-yet", "filed by nobody"]]) }, "inbox", /a-note-no-module-claims-yet/);
  upkeepOnly("an assignment whose note is gone", { ...snap, assignments: { ...snap.assignments, "a-note-deleted-on-the-laptop": "payroll" } }, "dangling", /a-note-deleted-on-the-laptop/);
  assert.ok(!memoryHealth({ ...snap, notes: new Map() }).some((i: { kind: string }) => i.kind === "dangling"),
    "a machine with no memory folder has nothing to compare — it must not call every note vanished");
  upkeepOnly("a stale generated pointer", withRules(PAY, pay.replace(/\*\*Memory notes \(\d+\):\*\*/, "**Memory notes (999):**")), "stale", /payroll\.md/);
  // Padded to just past the split size and well under the hard limit, whatever payroll.md weighs today.
  const toSplit = MODULE_FILE_SPLIT_BYTES - Buffer.byteLength(pay, "utf8") + 2_000;
  assert.ok(toSplit > 0 && MODULE_FILE_SPLIT_BYTES + 2_000 < MODULE_FILE_MAX_BYTES, "the padding must land between the split size and the hard limit");
  upkeepOnly("a rules file past the split size", withRules(PAY, pay.replace("<!-- module-memory:rules:end", `- **PADDING** ${"x".repeat(toSplit)}\n<!-- module-memory:rules:end`)), "split", /payroll\.md/);
  // REAL DAMAGE STAYS STRICT — each one is caused by the change in front of it.
  const strict = (label: string, s: typeof snap, pattern: RegExp) =>
    assert.ok(checkModuleMemory(s).some((p: string) => pattern.test(p)), `${label} is real damage and must still fail the required check`);
  strict("a rules file over the hard limit", withRules(PAY, pay.replace("<!-- module-memory:rules:end", `- **PADDING** ${"x".repeat(MODULE_FILE_MAX_BYTES)}\n<!-- module-memory:rules:end`)), /payroll\.md is \d+ bytes, over the hard limit/);
  strict("a doubled rules marker", withRules(PAY, `${pay}\n<!-- module-memory:rules:begin -->\n`), /payroll\.md carries the rules:begin marker 2 times/);
  strict("a rules file with no paths:", withRules(PAY, pay.replace(/^---\npaths:/, "---\nname:")), /payroll\.md has no paths:/);
  strict("a notes file that would auto-load", { ...snap, notesFiles: new Map([...snap.notesFiles, [notesFileOf("payroll"), "---\npaths:\n  - \"src/**\"\n---\n"]]) }, /carries paths: — a notes file must never auto-load/);
  strict("a note filed into a bucket that is no module", { ...snap, assignments: { ...snap.assignments, "x-note": "no-such-module" } }, /filed into nothing/);
  assert.deepEqual(continuationProblems({}), [], "no continuation is healthy");
  assert.deepEqual(continuationProblems({ "payroll-continued": "payroll", "payroll-continued-2": "payroll" }), [], "a well-named continuation is healthy");
  assert.ok(continuationProblems({ "payroll-extra": "payroll" }).length, "a continuation must be named <parent>-continued[-n]");
  assert.ok(continuationProblems({ "nope-continued": "nope" }).length, "a continuation must continue a hand-written module");

  // 9. 🔴 THE AUTO-SPLIT MOVES RULES WORD FOR WORD AND LOSES NOTHING (owner, 2026-12-21: "Auto-Split …
  // in an independent process"). On 19 Dec he typed 19 "split X" messages and eleven split PRs
  // followed. The fold now runs scripts/module-memory/maintain.mjs; this pins what it may and may not do.
  const demo = { id: "demo", title: "Demo", scope: "x", globs: ["src/**"], keywords: ["demo"], tables: [] };
  const rule = (i: number) => `- **DEMO RULE ${i} HEADLINE** ${"word ".repeat(60).trim()}`;
  const body = ["### First", "", ...Array.from({ length: 10 }, (_, i) => rule(i)), "", "### Second", "", ...Array.from({ length: 30 }, (_, i) => rule(100 + i)), rule(5)].join("\n");
  const demoText = renderModuleFile(demo, {}, new Map(), null, body);

  // 🔴 A RULE WRITTEN OUTSIDE THE MARKERS IS MOVED BACK IN, NEVER DELETED (owner, 23 Dec 2026: "Protect
  // misplaced rules"). Two rules merged one line below the end marker, and the next build dropped both in silence.
  {
    const END = "<!-- module-memory:rules:end -->";
    const stray = "- 🔴 **A STRAY RULE** written below the marker\n  with a wrapped second line";
    const rebuild = (text: string) => renderModuleFile(demo, {}, new Map(), text, null);
    const insideOf = (text: string) => text.slice(text.indexOf("<!-- module-memory:rules:begin"), text.indexOf(END));
    assert.deepEqual(misplacedRules(demoText), [], "a healthy file has none, and its generated lines are never read as rules");
    assert.equal(rebuild(demoText), demoText, "and a healthy file is rebuilt byte for byte");
    const places: Array<[string, string]> = [
      ["right below the end marker", demoText.replace(END, () => `${END}\n${stray}`)],
      ["at the foot of the file, with no blank line after the notes pointer", `${demoText.trimEnd()}\n${stray}\n`],
      ["above the begin marker", demoText.replace("<!-- module-memory:rules:begin", () => `${stray}\n\n<!-- module-memory:rules:begin`)],
    ];
    for (const [where, text] of places) {
      assert.deepEqual(misplacedRules(text), [stray], `${where}: found whole`);
      const fixed = rebuild(text);
      assert.ok(insideOf(fixed).includes(stray), `🔒 ${where}: the build keeps the rule, inside the markers`);
      assert.equal(fixed.split(stray).length, 2, `${where}: once, not twice`);
      assert.equal(ruleBullets(fixed).length, ruleBullets(demoText).length + 1, `${where}: and every rule already there is still there`);
      assert.equal(rebuild(fixed), fixed, `${where}: a second build changes nothing`);
    }
    // A file whose markers are gone used to be rebuilt as "No module rules yet": all of them lost.
    const unmarked = demoText.replace(/^<!-- module-memory:rules:.*\n/gm, "");
    const rulesIn = (text: string) => [...new Set(ruleBullets(text).map((b: { text: string }) => b.text))].sort();
    assert.deepEqual(rulesIn(rebuild(unmarked)), rulesIn(demoText), "🔒 with the markers lost, every rule is still kept, word for word");
    assert.doesNotMatch(rebuild(unmarked), /No module rules yet/, "and the empty-section line is not printed above real rules");
    // Not only bullets (23 Dec 2026): a heading, a paragraph and a table outside the markers were still dropped.
    const byHand = ["### A HEADING BY HAND", "A paragraph written by hand,\non two lines.", "- **A BULLET BY HAND** after it", "| a table | by hand |\n| --- | --- |"];
    const mixed = demoText.replace(END, () => `${END}\n\n${byHand.join("\n\n")}\n`);
    assert.deepEqual(misplacedRules(mixed), byHand, "every block written by hand is found, whole and in order");
    const mended = rebuild(mixed);
    for (const block of byHand) assert.ok(insideOf(mended).includes(`\n${block}\n`), `🔒 kept inside the markers: ${block.split("\n")[0]}`);
    assert.equal(rebuild(mended), mended, "and a second build changes nothing");
    for (const [rel, text] of snap.rules) {
      assert.deepEqual(misplacedRules(text), [], `${rel}: no generated line may read as one written by hand`);
    }
    const eng = snap.rules.get(".claude/rules/engineering.md")!;
    const engMod = { id: "engineering", title: "Another title", scope: "another scope", globs: ["x/**"], keywords: ["x"], tables: [] };
    const engRebuilt = renderModuleFile(engMod, {}, new Map(), eng.replace(END, ""), null);
    const engRules = eng.slice(eng.indexOf("## Rules"), eng.indexOf(END)).split("\n").filter((l: string) => l.trim());
    assert.deepEqual(engRules.filter((l: string) => !engRebuilt.includes(l)), [], "🔒 a lost end marker loses no line of a real file");
    assert.doesNotMatch(engRebuilt, /\*\*Scope:\*\* CI and the required checks/, "and the old generated header is not carried in as a rule");
    upkeepOnly("a rule written outside the markers", withRules(PAY, pay.replace(END, () => `${END}\n${stray}`)), "misplaced", /payroll\.md: "A STRAY RULE"/);
  }
  const limits = { rulesSplit: 8_000, rulesTarget: 6_000, notesSplit: 3_000, notesTarget: 2_400 };
  const notes = new Map(Array.from({ length: 40 }, (_, i) => [`demo-note-${String(i).padStart(2, "0")}-with-a-name-long-enough-to-fill-a-notes-file-that-lists-names-only`, "a note"] as [string, string]));
  const plan = planUpkeep({ hand: [demo], continuations: {}, rules: new Map([["demo", demoText]]), assignments: Object.fromEntries([...notes.keys()].map((k) => [k, "demo"])), notes }, limits);
  const texts = (t: string) => ruleBullets(t).map((b: { text: string }) => b.text);
  const before = texts(demoText);
  const after = [...plan.rules.values()].flatMap(texts);
  assert.equal(after.length, before.length - 1, "exactly one rule goes: the exact second copy written in the same file");
  assert.deepEqual([...new Set(after)].sort(), [...new Set(before)].sort(), "every rule survives, word for word — none is reworded, merged or dropped");
  assert.ok(plan.actions.some((a: string) => /removed an exact second copy of "\*\*DEMO RULE 5 HEADLINE/.test(a)), "the duplicate removal is reported");
  assert.ok(texts(plan.rules.get("demo")!).includes(rule(5)), "and the FIRST copy stays where it was");
  for (const [id, text] of plan.rules) assert.ok(Buffer.byteLength(text) <= limits.rulesSplit, `${id} is still over the split size after the upkeep`);
  assert.equal(plan.continuations["demo-continued"], "demo", "the first continuation is <module>-continued");
  assert.ok(Object.keys(plan.continuations).every((c) => rootOf(c) === "demo"), "every continuation roots at its parent");
  assert.match(plan.rules.get("demo-continued")!, /### Second\n/, "a rule moved out of a section keeps the section's heading above it");
  const [cont] = continuationModules([demo], plan.continuations);
  assert.deepEqual([cont.globs, cont.keywords, cont.continues], [demo.globs, demo.keywords, "demo"], "a continuation loads on exactly its parent's paths and words");
  assert.deepEqual(Object.keys(plan.assignments).sort(), [...notes.keys()].sort(), "no note is lost — notes only change files");
  assert.ok(Object.values(plan.assignments).some((b) => b !== "demo"), "a notes file past its split size re-files notes into a continuation");
  // Prose is never moved: a body that ends in a paragraph is left for a session, and says so.
  const prose = renderModuleFile(demo, {}, new Map(), null, `${Array.from({ length: 40 }, (_, i) => rule(i)).join("\n")}\n\nA closing paragraph that names a sibling file.`);
  const stuck = planUpkeep({ hand: [demo], continuations: {}, rules: new Map([["demo", prose]]), assignments: {}, notes: new Map() }, limits);
  assert.equal(stuck.rules.get("demo"), prose, "a file whose last block is prose is never cut");
  assert.ok(stuck.actions.some((a: string) => /cannot be split by itself/.test(a)), "and the upkeep says a session must move its rules");
  const tail = takeTail("- **A** one\n- **B** two\n- **C** three\n", 5);
  assert.deepEqual([tail.count, tail.kept, tail.moved], [1, "- **A** one\n- **B** two\n", "- **C** three\n"], "takeTail moves whole bullets from the END");
  assert.deepEqual(parseUpkeep("upkeep: moved 3 rule(s)\nupkeep: applied 1 step(s) and rebuilt\nupkeep: nothing to do — x\n"), ["moved 3 rule(s)"], "the fold carries only real actions into its PR");

  // 9a. 🔴 A CONTINUATION NEVER TAKES A NEW NOTE: it copies its parent's words, so scoring it would
  // tie EVERY note with its parent and file it as "a guess".
  const payroll = MODULES.find((m) => m.id === "payroll")!;
  const withCont = [...MODULES, ...continuationModules([payroll], { "payroll-continued": "payroll" })];
  const contLib = { MODULES: withCont, mentions, modulesForPath: (p: string) => { const ids = modulesForPath(p); return ids.includes("payroll") ? [...ids, "payroll-continued"] : ids; }, rootOf };
  const refiled = classify("a-held-payroll-row-test", "---\nname: x\n---\nThe salary batch drops a held payroll row at publish. src/lib/payroll/policy.ts", contLib);
  assert.equal(refiled.module, "payroll", "a new note goes to the hand-written module, never its continuation");
  assert.doesNotMatch(refiled.how, /tied/, "and a continuation never makes it a tie");

  // 9b. Duplicates and contradictions ACROSS files are REPORTED, never changed: which rule is right is
  // a judgment, and a changed rule is an edited line (AGENTS.md §2.2).
  const clash = findRuleClashes([
    { id: "a", text: rulesFixture(["- **THE SAME RULE IN TWO MODULES** word", "- **A HEADLINE WITH TWO TEXTS** old text"]) },
    { id: "b", text: rulesFixture(["- **THE SAME RULE IN TWO MODULES** word", "- **A HEADLINE WITH TWO TEXTS** new text", "- **A RULE THAT NEVER BENDS** x"]) },
    { id: "c", text: rulesFixture(["- **A RULE THAT BENDS** y"]) },
  ]);
  assert.equal(clash.duplicates.length, 1, "one rule written in two modules is one duplicate");
  assert.equal(clash.conflicts.length, 1, "one headline with two texts is one conflict");
  assert.equal(clash.polarity.length, 1, "headlines differing only by a never are a polarity candidate");

  // 10. THE FOLD RUNS THE UPKEEP IN ITS OWN WORKTREE, after filing the notes and before the strict check,
  // and stages the directory doc a new continuation changes. (Source pins: the fold runs only on the
  // laptop's scheduled task, which no CI job can start.)
  const foldText = readFileSync("scripts/module-memory/fold.mjs", "utf8");
  const order = ["sync-cloud-context.mjs\"]", "const upkeep = runUpkeep(wt)", "module-memory/build.mjs\", \"--check\"]"].map((needle) => foldText.indexOf(needle));
  assert.ok(order.every((at, i) => at > 0 && (i === 0 || at > order[i - 1])), `the fold must sync, then run the upkeep, then the strict check — found at ${order.join(", ")}`);
  assert.match(foldText, /"docs\/module-memory\.md", "AGENTS\.md"\], wt\)/, "the fold must stage docs/module-memory.md, which a new continuation changes");
  // ── The owner's 21 groups (23 Dec 2026): every module is listed exactly once, whatever is added or split off later ──
  const grouped = groupedModules(MODULES);
  assert.deepEqual(grouped.flatMap((group) => group.modules.map((mod) => mod.id)).sort(), MODULES.map((mod) => mod.id).sort(), "each module is in the list once");
  assert.equal(MODULE_GROUPS.length, 21, "his 21 groups");
  assert.equal(new Set(MODULE_GROUPS.flatMap((group) => group.modules)).size, MODULE_GROUPS.flatMap((group) => group.modules).length, "no module is named in two groups");
  const loose = [{ id: "a" }, { id: "new" }, { continues: "b", id: "b-continued" }, { id: "b" }];
  const two = [{ modules: ["b", "gone"], title: "One" }, { modules: ["a"], title: "Two" }];
  assert.deepEqual(
    groupedModules(loose, two).map((group) => [group.title, group.modules.map((mod) => mod.id)]),
    [["One", ["b", "b-continued"]], ["Two", ["a"]], [UNGROUPED, ["new"]]],
    "a split-off module sits with its parent, and a module nobody grouped yet is listed last, never lost",
  );
  assert.deepEqual(groupNotes(loose, two).map((note) => note.split(" ")[0]), ["new", "gone"], "both are named by --health, and neither fails a pull request");
}
