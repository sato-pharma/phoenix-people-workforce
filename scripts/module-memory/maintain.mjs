#!/usr/bin/env node
// MEMORY UPKEEP — the part of module memory that used to be a person's job, done by a process.
//
//   node scripts/module-memory/maintain.mjs           dry run: prints the upkeep it would do, writes nothing
//   node scripts/module-memory/maintain.mjs --apply   does it, then rebuilds every generated file
//
// 🔴 WHY IT EXISTS (owner, 2026-12-21: "Auto-Split: split big files automatically in an independent
// process … memory should help Claude work, not become a second project Claude has to work on every
// day"). On 19 Dec he typed 19 "split X" messages between 02:52 and 11:01 and eleven split PRs
// followed (#1328–#1342, #1368), each one a hand-made module that existed only to stay under a size.
// The memory fold (scripts/module-memory/fold.mjs, 09:00, 15:00 and 21:00 Cairo) now runs this in its
// own worktree and carries the result in its ONE PR, so a session never splits a module to make room.
//
// WHAT IT CHANGES — and the one thing it never does, which is reword or drop a rule:
//   1. EXACT DUPLICATES IN ONE FILE: the second copy of a rule written twice in the same file goes;
//      the first stays where it was (rules-text.mjs, dedupeBody).
//   2. AUTO-SPLIT, RULES: a rules file past MODULE_FILE_SPLIT_BYTES has its NEWEST rules moved, word
//      for word, into `<module>-continued` (then `-continued-2`, …) until it is back under
//      MODULE_FILE_SPLIT_TARGET. A continuation copies its parent's paths, so it loads on exactly the
//      same files: nothing a session used to receive stops arriving (modules.mjs, CONTINUATIONS).
//   3. AUTO-SPLIT, NOTES: a notes file past NOTES_FILE_SPLIT_BYTES has notes re-filed, by
//      assignments.json, into the same continuation. No note is edited; its line moves files.
// Duplicates ACROSS files and contradictions are only REPORTED (`build.mjs --health`): which of two
// rules is right is a judgment, and a changed rule is an edited line (AGENTS.md §2.2).
// Account: docs/module-memory.md, "Self-managing memory".
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import {
  MODULES, CONTINUATIONS, CONTINUATIONS_FILE, continuationModules, rulesFileOf,
  MODULE_FILE_SPLIT_BYTES, MODULE_FILE_SPLIT_TARGET, NOTES_FILE_SPLIT_BYTES, NOTES_FILE_SPLIT_TARGET,
} from "./modules.mjs";
import {
  ASSIGNMENTS_FILE, loadAssignments, loadNotes, renderModuleFile, renderNotesFile, continuationOrder,
} from "./build.mjs";
import { appendRules, cutRules, dedupeBody, takeTail } from "./rules-text.mjs";
import { refuseUnknownFlags } from "../lib/refuse-arguments.mjs";

// A flag this script does not know is refused, never ignored (scripts/lib/refuse-arguments.mjs).
refuseUnknownFlags({
  name: "module-memory/maintain",
  entry: import.meta.url,
  known: ["--apply"],
  hints: ["a bare run is a dry run that writes nothing — --apply splits, dedupes and rebuilds"],
});

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const bytes = (s) => Buffer.byteLength(s, "utf8");

/** Room an empty generated file takes (header, markers, pointer): a move leaves this much spare. */
const EMPTY_FILE_BYTES = 1_200;

export const LIMITS = {
  rulesSplit: MODULE_FILE_SPLIT_BYTES,
  rulesTarget: MODULE_FILE_SPLIT_TARGET,
  notesSplit: NOTES_FILE_SPLIT_BYTES,
  notesTarget: NOTES_FILE_SPLIT_TARGET,
};

/** The next continuation id after `chain` (`[root, root-continued, …]`). */
export function nextContinuationId(root, chain, taken = new Set()) {
  for (let n = Math.max(1, chain.length); ; n++) {
    const id = n === 1 ? `${root}-continued` : `${root}-continued-${n}`;
    if (!chain.includes(id) && !taken.has(id)) return id;
  }
}

/**
 * Plan (and, in memory, perform) every upkeep step. Pure: `state` is
 * `{ hand, continuations, rules: Map<id, text>, assignments, notes: Map<slug, description> }` and
 * nothing is read or written. Returns the new `{ continuations, rules, assignments }`, the ids whose
 * rules text changed, and one plain line per action.
 */
export function planUpkeep(state, limits = LIMITS) {
  const hand = state.hand;
  const handIds = new Set(hand.map((m) => m.id));
  const pairs = { ...state.continuations };
  const rules = new Map(state.rules);
  const assignments = { ...state.assignments };
  const notes = state.notes;
  const changed = new Set();
  const actions = [];
  const modOf = (id) => [...hand, ...continuationModules(hand, pairs)].find((m) => m.id === id);
  const chainOf = (root) => [root, ...Object.keys(pairs).filter((c) => pairs[c] === root).sort(continuationOrder)];
  const notesBytes = (id) => {
    const text = renderNotesFile(modOf(id), assignments, notes);
    return text === null ? 0 : bytes(text);
  };
  // Rules always go to the LAST continuation, so the chain stays oldest-first; notes have no order
  // and take the first continuation with room.
  const ensure = (root, chain, wanted, anyMember = false) => {
    const pool = anyMember ? chain.slice(1) : chain.slice(-1);
    const fit = pool.find(wanted);
    if (fit) return fit;
    const id = nextContinuationId(root, chain, new Set([...handIds, ...Object.keys(pairs)]));
    pairs[id] = root;
    rules.set(id, renderModuleFile(modOf(id), assignments, notes, null, null));
    changed.add(id);
    actions.push(`created ${rulesFileOf(id)} — a continuation of \`${root}\`, loading on the same paths`);
    return id;
  };

  // 1. Exact duplicates inside one file.
  for (const [id, text] of rules) {
    const cut = cutRules(text);
    if (!cut) continue;
    const { body, removed } = dedupeBody(cut.body);
    if (!removed.length) continue;
    rules.set(id, cut.head + body + cut.tail);
    changed.add(id);
    for (const r of removed) actions.push(`${rulesFileOf(id)}: removed an exact second copy of "${r.slice(2, 92)}" (the first copy stays)`);
  }

  // 2. Rules past the split size: the newest rules move, word for word, into the continuation.
  for (const root of [...handIds].sort()) {
    for (let guard = 0; guard < 20; guard++) {
      const chain = chainOf(root);
      const over = chain.find((id) => rules.has(id) && bytes(rules.get(id)) > limits.rulesSplit);
      if (!over) break;
      const text = rules.get(over);
      const cut = cutRules(text);
      // One move never carries more than an empty continuation can hold: a bigger excess goes in steps.
      const room = limits.rulesTarget - EMPTY_FILE_BYTES;
      const { kept, moved, count } = cut ? takeTail(cut.body, bytes(text) - limits.rulesTarget, room) : { count: 0 };
      if (!count) {
        actions.push(`${rulesFileOf(over)} is ${bytes(text)} bytes but cannot be split by itself (its last block is prose, or its markers are broken) — a session must move its rules`);
        break;
      }
      const dest = ensure(root, chain, (id) => id !== over && id !== root
        && bytes(rules.get(id) ?? "") + bytes(moved) <= limits.rulesTarget);
      const destCut = cutRules(rules.get(dest));
      rules.set(dest, destCut.head + appendRules(destCut.body, moved) + destCut.tail);
      rules.set(over, cut.head + kept + cut.tail);
      changed.add(dest).add(over);
      actions.push(`moved ${count} rule(s), ${bytes(moved)} bytes, from ${rulesFileOf(over)} to ${rulesFileOf(dest)} word for word (it was ${bytes(text)} bytes, over ${limits.rulesSplit})`);
    }
  }

  // 3. Notes past the split size: the alphabetically last notes are re-filed into the continuation.
  for (const root of [...handIds].sort()) {
    for (let guard = 0; guard < 20; guard++) {
      const chain = chainOf(root);
      const over = chain.find((id) => notesBytes(id) > limits.notesSplit);
      if (!over) break;
      const slugs = Object.keys(assignments).filter((s) => assignments[s] === over).sort();
      const free = notesBytes(over) - limits.notesTarget;
      const moving = [];
      let freed = 0;
      const room = limits.notesTarget - EMPTY_FILE_BYTES;
      while (freed < free && slugs.length > 1) {
        const s = slugs[slugs.length - 1];
        const size = bytes(`- \`${s}\` — ${notes.get(s) || "(note missing from the mirror)"}`) + 1;
        if (moving.length && freed + size > room) break;
        moving.unshift(slugs.pop());
        freed += size;
      }
      const dest = ensure(root, chain, (id) => id !== over && notesBytes(id) + freed <= limits.notesTarget, true);
      for (const s of moving) assignments[s] = dest;
      changed.add(dest).add(over);
      actions.push(`re-filed ${moving.length} note(s) from \`${over}\` to \`${dest}\` (its notes file was over ${limits.notesSplit} bytes): ${moving.join(", ")}`);
    }
  }

  return { continuations: pairs, rules, assignments, changed: [...changed].sort(), actions };
}

function readState() {
  const hand = MODULES.filter((m) => !m.continues);
  const rules = new Map();
  for (const m of MODULES) {
    const file = path.join(ROOT, rulesFileOf(m.id));
    if (fs.existsSync(file)) rules.set(m.id, fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n"));
  }
  return { hand, continuations: CONTINUATIONS, rules, assignments: loadAssignments(), notes: loadNotes() };
}

const sortedJson = (o) => `${JSON.stringify(Object.fromEntries(Object.keys(o).sort().map((k) => [k, o[k]])), null, 2)}\n`;

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const apply = process.argv.includes("--apply");
  const state = readState();
  const plan = planUpkeep(state);
  if (!plan.actions.length) {
    console.log("upkeep: nothing to do — no file past its split size, no duplicate inside a file");
    process.exit(0);
  }
  for (const a of plan.actions) console.log(`upkeep: ${a}`);
  if (!apply) {
    console.log(`upkeep: dry run — ${plan.actions.length} step(s); re-run with --apply to do them`);
    process.exit(0);
  }
  for (const id of plan.changed) fs.writeFileSync(path.join(ROOT, rulesFileOf(id)), plan.rules.get(id));
  fs.writeFileSync(path.join(ROOT, CONTINUATIONS_FILE), sortedJson(plan.continuations));
  fs.writeFileSync(path.join(ROOT, ASSIGNMENTS_FILE), sortedJson(plan.assignments));
  // A fresh process: modules.mjs reads continuations.json once, at import, so only a new build sees
  // the continuations this run just made.
  execFileSync(process.execPath, [path.join(ROOT, "scripts", "module-memory", "build.mjs")], { cwd: ROOT, stdio: ["ignore", "ignore", "inherit"] });
  console.log(`upkeep: applied ${plan.actions.length} step(s) and rebuilt the module files`);
}
