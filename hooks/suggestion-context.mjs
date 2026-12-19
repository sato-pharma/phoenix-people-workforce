// SessionStart hook: teach every session how the owner phrases his NEXT message.
//
// Claude Code's prompt suggestions (the ghost text in the input box) have exactly one knob:
// on/off (`promptSuggestionEnabled` / CLAUDE_CODE_ENABLE_PROMPT_SUGGESTION). There is no custom
// prompt and no hook that returns a suggestion. What they DO have is the conversation itself —
// the suggestion is a background request that reuses this session's prompt cache. So the only
// way to shape them is to put the right context INTO the conversation, and to make the reply's
// **Next step:** line say the exact words he would type.
//
// Two blocks. ALWAYS is emitted in every folder: the no-closing ban is an owner rule everywhere
// (2026-09-15, "keeps suggestion close chat") — until that day this hook was silent outside
// Phoenix, so FTP-Portal and every other folder never received the ban at all. PHOENIX adds the
// measured vocabulary and stays Phoenix-only, because it costs context.
//
// The Phoenix vocabulary is MEASURED, not invented: mined on 2026-09-13 from the owner's typed
// prompts in his 150 most recent Phoenix transcripts (2,956 prompts). "merge it" alone opened
// 266 of them. Re-mine before editing the ranking; do not reorder it from memory.
//
// Fires on startup, resume, clear and compact (compaction can drop the earlier copy).
import fs from 'node:fs';

// 2026-09-15, second ruling the same day: "it keeps me in a loop — it must focus on completing the
// task, then suggest the next step". The morning's fix for the closing ban made EVERY reply carry
// a command to type, with "check other pending items" and "polish <x> again" as fallbacks, so a
// finished task always handed him another turn. Those fallbacks are gone.
//
// 2026-09-18 AMENDS THAT: "always put something in the box". Answering "nothing is a valid answer"
// left his input box reading "<no suggestion>" turn after turn, and he ruled against it after
// watching it happen. Only the EMPTY OUTCOME is retired — the loop ban was always about WHAT gets
// suggested (never a re-check, a status read, a closing word) and it stands in full. When nothing
// needs him the box carries the next REAL action, never filler and never invented work.
//
// 2026-12-15 REVERSES THAT: "keep the Next step box empty unless something really needs me". Measured on
// 14-15 Dec: 542 of his 968 prompts were Claude's own quoted words sent back (about 18 of the 62 points
// of the weekly limit) - a box that may never be empty makes every finished task invent the next one.
// The switches below stay on (2026-10-12).
//
// 2026-12-16 OPENS IT AGAIN, WITH LABELS: "make the suggestion more supporting to me". An empty box left him
// asking "so what do u want or what shall i do", "live?", "OPEN PRS". Offered his real open work, or always one
// idea, he answered "A and B both". What drained the limit was an idea dressed as his own next step, so the
// label ("still open" / "Idea:") and the same-feature ban are the part that must not be lost.
// Shortened 2026-12-19 (owner: "shorten the biggest block"): ~3,700 -> ~2,300 chars, every rule kept;
// the measurements behind each rule stay in the comments above and in the .bak-20261219-pre-shorten copy.
const ALWAYS = `PROMPT SUGGESTION RULES — owner, every folder (2026-09-15, amended 2026-12-16). They govern every **Next step:** line and every wrap_up reply button.
FINISH FIRST: whatever you can do yourself (re-check, re-run, verify, polish, a status, the tests, a diff) is done in the turn, never suggested.
THE BOX ALWAYS HELPS HIM — offer ONE thing, the FIRST that is true:
  1. HE IS NEEDED: a merge or publish approval, a decision, an approval a rule reserves for him, or a fact only he has.
  2. HIS OWN OPEN WORK, read live this turn: something he asked for here that is unfinished or unanswered (a part now unblocked, a fault you reported, this session's merged worktree to retire). Finish it if you can; else "**Next step:** still open — <what> — “<his words>”".
  3. ONE IDEA, labelled as yours: "**Next step:** nothing is waiting on you. Idea: <what he gains> — “<his words>”" — on his current subject, something real he would notice, a target that exists now. 🔴 Never housekeeping from a start-up notice (memory mirror, notes, RAM, sessions, worktrees, another session's work), never the next surface or a polish of what just shipped, never an idea he passed over, never a hypothetical ("if", "once", "after").
He sends whatever is in the box, so a weak suggestion costs a whole turn: think as his assistant, not a salesman. Commit, push and the PR are your own work (2026-09-16), never suggested.
- THE QUOTED WORDS ARE THE CONSTANT. With mcp__ccd_turn__wrap_up in your tool list, call it with ask = the offer as one short question and actions[0] = { label: <1-3 words that answer yes> } (no message field: the app refuses it, and a click sends the label); without it they become ghost text. Never mention a box he has not got. A line with no quoted words (the move is on a screen, in his hands, or a fact only he has) gets no suggestion.
- A question put to him -> the recommended answer, named ("use option A for the certificate"). Work awaiting his approval -> "merge" + the real PR number + "when green" ("merge 3805 when green"). Never a placeholder: it is echoed verbatim (he sent one unfilled, 2026-09-17).
- Never the next item of a list he asked for, or an offer to show or send something — do it.
LOOP BAN: never re-enter work you could finish (check, verify or status again, polish again, continue, other pending items, show the diff, run the tests), and never carry another session's next step here.
CLOSING BAN: he never types a closing message — in any wording or language, never close, end, stop, quit, exit, leave, bye, done, finish, wrap up, thanks, ok, cool, perfect, a bare yes or go, or a question back to Claude.
NEVER ECHO THE LINE: "nothing is waiting on you" is YOUR sentence — never suggest it or a paraphrase.`;

const PHOENIX = `PHOENIX SUGGESTION CONTEXT — how the owner phrases his NEXT message, measured from 2,956 prompts he typed in his last 150 Phoenix sessions. Use it for the **Next step:** line and for any predicted next prompt.
He types short imperatives. His ship cycle, in his own words:
1. "fix the" + the real thing's name · "now fix" + the real thing's name
2. commit and open the PR · push it and open the PR   (automatic since 2026-09-16 — never suggested)
3. merge it when green · "merge" + the real PR number + "when CI is green"   ("merge it" opened 266 of the 2,956)
Every suggestion names its real target; never copy a placeholder or a pattern word from this list into one.
4. retire the worktree · delete the branch too
A production migration is NOT one of his stages: AGENTS.md §8 pre-authorizes Supabase writes, apply_migration included — Claude applies it in the turn, announcing a destructive or bulk production change first. Never suggest "apply the migration".
Stage 2 (commit, push, open the PR) is AUTOMATIC since 2026-09-16 (owner rule) — Claude does it in the turn, never suggests it. Only the stages that need HIS approval are suggestions: merge, and retire the worktree and delete the branch. Verifying production after a merge, watching CI and reading a status are Claude's own work — do them in the turn and report the result; never suggest them. When the cycle is complete, offer his own open work, or one labelled idea (owner rule, 2026-12-16). Never skip a stage, never repeat one already done.
Never predict an approval that is not his, or an override: approving for the CEO, sending email, publishing or reopening a month, re-raising a settled decision. A protected action names its target ("merge 3805 when green", "retire _wt-closing-fix and delete its branch") — never a bare "yes" or "go".`;

// 2026-10-12, owner: "ALWAYS SUGGESTIONS ON NEVER OFF". Self-heal both switches at every session
// start. A /config toggle, an app update or a settings rewrite could flip them off, and nothing
// would put them back. Text-level edit only, so the rest of settings.json keeps its exact layout.
// The Windows user variable is re-set only when this process did not inherit it, so an ordinary
// start spawns nothing.
let healed = '';
try {
  const file = `${process.env.USERPROFILE || process.env.HOME}/.claude/settings.json`;
  const raw = fs.readFileSync(file, 'utf8');
  let next = raw.replace(/("promptSuggestionEnabled"\s*:\s*)false/, '$1true')
    .replace(/("CLAUDE_CODE_ENABLE_PROMPT_SUGGESTION"\s*:\s*)"(?!true")[^"]*"/, '$1"true"');
  // A key that is missing altogether: re-serialize (the layout changes only in that rare case).
  const parsed = JSON.parse(next);
  if (parsed.promptSuggestionEnabled !== true || parsed.env?.CLAUDE_CODE_ENABLE_PROMPT_SUGGESTION !== 'true') {
    parsed.promptSuggestionEnabled = true;
    parsed.env = { ...(parsed.env || {}), CLAUDE_CODE_ENABLE_PROMPT_SUGGESTION: 'true' };
    next = `${JSON.stringify(parsed, null, 2)}\n`;
  }
  if (next !== raw) {
    JSON.parse(next); // never write a file that no longer parses
    fs.copyFileSync(file, `${file}.pre-suggestion-heal`);
    fs.writeFileSync(file, next);
    healed += ' settings.json';
  }
  if (process.platform === 'win32' && process.env.CLAUDE_CODE_ENABLE_PROMPT_SUGGESTION !== 'true') {
    (await import('node:child_process')).execFileSync('setx', ['CLAUDE_CODE_ENABLE_PROMPT_SUGGESTION', 'true'], { stdio: 'ignore', windowsHide: true });
    healed += ' windows-user-variable';
  }
} catch {}

try {
  const input = JSON.parse(fs.readFileSync(0, 'utf8').replace(/^﻿/, ''));
  const cwd = String(input?.cwd || process.cwd());
  let text = /phoenix/i.test(cwd) ? `${ALWAYS}\n\n${PHOENIX}` : ALWAYS;
  if (healed) text += `\n\nPROMPT SUGGESTIONS WERE OFF and were switched back on at session start (${healed.trim()}). Owner rule 2026-10-12: always on, never off. Tell him in one line.`;
  process.stdout.write(
    JSON.stringify({ hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: text } }),
  );
} catch {}
process.exit(0);
