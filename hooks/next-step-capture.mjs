// Stop hook: ENFORCE the "Next step:" line on every reply, and capture it so
// statusline.mjs can print it on the bar the owner is typing at.
//
// This runs after EVERY reply, so it has to be cheap and it has to be silent.
// Two constraints drove the shape of it:
//   1. Transcripts here reach tens of MB (sessions run for days), so it reads only
//      the tail of the file, never the whole thing.
//   2. A Stop hook that throws is noise on every single turn. Everything is wrapped;
//      on any failure the previous value simply stays on screen.
//
// MODE: `node ~/.claude/hooks/next-step-capture.mjs selftest` runs the decision table against the
// REAL hook as a child process and prints `0 failed` — 57 cases as of 2026-10-19 (clause 8, a target
// that is no longer there, added that day; clause 7, the turn box, 2026-10-15). Added originally on 2026-10-06
// because this file lives OUTSIDE the repository, so no CI job and no repo test could ever see it
// weaken: every clause below was added after a measured failure reached his input box, and a
// regression would simply let that failure through again, silently, on every reply.
//
// Nothing here may be verified by reading it. Break a clause, run the selftest, and watch the
// assertion that OWNS that clause fire alone — proved 2026-10-06 on three separate breaks
// (isMoneyMove's clause loop, isHisOwnClick's clause loop, and the stop_hook_active guard), and
// restore from a copy, never from git, since this file is not in git at all.
//
// The hourly off-machine backup (~/.claude/scripts/claude-scripts-backup.mjs, HOOK_SELFTESTS) runs
// that mode AFTER pushing the source, so a weakened hook reaches the backup branch and only then
// fails the task into one Telegram message.
import { execFileSync as runLive } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const HOME = process.env.USERPROFILE || os.homedir();
const DIR = path.join(HOME, '.claude', '.next-step');
// Where a warned verdict waits for the next turn (read and deleted by task-rules-reminder.mjs).
// A separate folder, never DIR: statusline.mjs and relay-capture.mjs read DIR/<session>.txt.
export const VERDICT_DIR = path.join(HOME, '.claude', 'state', 'next-step-verdict');
const TAIL_BYTES = 512 * 1024;
const PRUNE_AFTER_MS = 7 * 24 * 3600 * 1000;

/** Read only the last TAIL_BYTES of a file, dropping the half-line at the seam. */
function tail(file) {
  const fd = fs.openSync(file, 'r');
  try {
    const size = fs.fstatSync(fd).size;
    const len = Math.min(size, TAIL_BYTES);
    const buf = Buffer.alloc(len);
    fs.readSync(fd, buf, 0, len, size - len);
    const text = buf.toString('utf8');
    return size > len ? text.slice(text.indexOf('\n') + 1) : text;
  } finally {
    fs.closeSync(fd);
  }
}

/**
 * Walk the transcript backwards to the last thing the main assistant actually SAID.
 * Skipped on the way: sidechain entries (those are subagent output, not the reply)
 * and tool-only turns (real content, but no text block to search).
 */
function lastAssistantText(jsonl) {
  const lines = jsonl.split('\n');
  for (let i = lines.length - 1; i >= 0; i--) {
    const raw = lines[i].trim();
    if (!raw) continue;
    let entry;
    try {
      entry = JSON.parse(raw);
    } catch {
      continue;
    }
    if (entry.type !== 'assistant' || entry.isSidechain) continue;
    const blocks = entry.message?.content;
    if (!Array.isArray(blocks)) continue;
    const text = blocks
      .filter((b) => b.type === 'text')
      .map((b) => b.text)
      .join('\n')
      .trim();
    if (text) return text;
  }
  return '';
}

/**
 * Pull the recommendation out of "**Next step:** do the thing".
 *
 * Takes the FIRST match, and only on a line that STARTS with the phrase.
 *
 * Both halves changed on 2026-09-08, when the owner moved the recommendation to the
 * TOP of the reply ("okkay but put ur recommendation first", 2026-09-07 — AGENTS.md §4).
 * This used to keep the LAST match on a line matching anywhere, which was right while
 * the rule said "closing line": the real one came last, so last-wins made the phrase
 * safe to use mid-reply.
 *
 * Under the new ordering that inverts, and it fails silently in the one direction
 * nobody notices — the reply looks correct and the bar shows something else. Measured
 * against the old rule on 2026-09-08, with a correct opening line present:
 *
 *   "...after that the next step: is yours to choose."   -> bar read "is yours to choose."
 *   a quoted table row of BAD examples                    -> bar read 'run the tests, or open the PR." |'
 *
 * Anchoring kills both: prose starts with a word, a table row starts with "|", and
 * neither is the recommendation. Leading whitespace and the "**" of the bold marker are
 * allowed because they are part of the documented format.
 *
 * NO FALLBACK to the old loose match, deliberately. A reply that does not carry the
 * format leaves the bar EMPTY, and empty is meaningful here (see the write below) — the
 * statusline nudges about it. A blank bar is a visible failure; the wrong sentence
 * confidently displayed is not.
 */
function extractNextStep(text) {
  let found = null;
  for (const line of text.split('\n')) {
    // The `\**` before the separator is what lets "**Next step** — do the thing" match. The doc
    // promises `:`, `—` and `-` all work; without it, only the colon-inside-the-bold form did, and
    // the other two blanked the bar while looking exactly like the documented format.
    const m = /^\s*\**\s*next step\s*\**\s*[:—-]\s*\**\s*(.+)$/i.exec(line);
    if (m) {
      found = m[1];
      break;
    }
  }
  if (!found) return '';
  return found
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1') // markdown link -> its label
    .replace(/[`*_]/g, '') // the statusline is ANSI, it cannot render markdown
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Count the "**Next step:**" lines the reply actually SAID (not ones it quoted while
 * explaining this hook - stripQuoted blanks those). The owner rule is exactly one, at the
 * very top, NEVER repeated at the bottom. It has to be enforced here because extractNextStep
 * reads only the FIRST match: a second line therefore escapes every content check below, which
 * is precisely how a placeholder ("<the thing you wanted to do>") reached his box on
 * 2026-09-29 - the good opening line passed, the bad repeat was never looked at.
 */
function countNextSteps(text) {
  let n = 0;
  for (const line of stripQuoted(text).split('\n')) {
    if (/^\s*\**\s*next step\s*\**\s*[:—-]/i.test(line)) n++;
  }
  return n;
}

/** Old sessions never come back; do not let their files pile up forever. */
function prune() {
  const cutoff = Date.now() - PRUNE_AFTER_MS;
  for (const name of fs.readdirSync(DIR)) {
    const file = path.join(DIR, name);
    try {
      if (fs.statSync(file).mtimeMs < cutoff) fs.unlinkSync(file);
    } catch {}
  }
}

/**
 * THE RULE IS MECHANICAL FROM 2026-09-17, NOT BEHAVIORAL: every reply opens with a
 * "**Next step:**" line, whatever the model, the effort level or the permission mode.
 *
 * Until today the only thing carrying it was prose — the UserPromptSubmit TASK RULES and
 * ~/.claude/CLAUDE.md — and prose loses on a tired model. A reply that skipped the line just
 * blanked the bar (an empty capture file prints nothing, since the 2026-09-15 loop fix), so
 * the miss was INVISIBLE and nothing corrected it. The owner asked for it back on 2026-09-17:
 * "after each message ... any type any model any effort he show me a suggested next step".
 *
 * IT WARNS, IT NEVER BLOCKS (owner, 2026-10-15: "never stop suggestions from appearing in the
 * text box even if the usuage is 99.99%"). It used to answer {decision:"block"}, which hands
 * `reason` to the model and makes it keep going. That lever cost the very thing it protected:
 * a blocked Stop hook makes the desktop app auto-continue, and the app's Agent-SDK suggestion
 * gate skips any turn whose origin is "auto_continuation" BY NAME - so every block silently
 * spent the suggestion this hook exists to fill. It blocked twice on 2026-10-15 and he watched
 * the box come up empty both times. It emitted a `systemMessage` from then until 2026-11-19 - but
 * a Stop hook's systemMessage is shown to HIM, not the model, so the nag sat in his chat and he had
 * to paste it back ("fix this", 2026-11-19). It now writes the verdict to VERDICT_DIR, and
 * task-rules-reminder.mjs gives it to the model with his next message: the NEXT reply carries the
 * line, the reply already on screen stands, and the turn ENDS normally - which is the only state in
 * which the app offers a suggestion at all.
 *
 * IT STILL FIRES AT MOST ONCE PER TURN. `stop_hook_active` stays honoured, so a continuation
 * started for any other reason is not warned at a second time.
 *
 * It FAILS OPEN everywhere else — no transcript, no text, a throw, a tool-only turn: the turn
 * ends. A hook that can strand a reply is worse than a missing line.
 */
// Shortened 2026-12-19 (owner: "shorten"): ~1,300 -> ~650 chars, same three forms and same bans.
const NUDGE = `Your reply is missing its opening line (required on EVERY reply). Use the FIRST true form (owner, 2026-12-16):
- **Next step:** <what needs him: a merge, decision, approval or fact only he has> — “<his words, real target>”
- **Next step:** still open — <his own unfinished request, checked live> — “<his words, real target>”
- **Next step:** nothing is waiting on you. Idea: <what he gains> — “<his words, real target>”
Never quote: the next surface of what just shipped, an idea he passed over, work you could do yourself (commit, push, PR, re-check, status, show or send), "continue", a closing word, or a money move (decided on its own screen, owner 2026-09-18).`;

/**
 * CONTENT CHECKS - added 2026-09-17, after the owner watched his input box show
 * "<no suggestion>" on the one turn where something really did need him.
 *
 * The reply that produced it read:
 *   "**Next step:** nothing waits on you - the agent fixes are pushed and I'll merge
 *    #3956 on this green and verify production."
 *
 * Two rules broke in one sentence and nothing mechanical was watching either. A session
 * NEVER merges without his approval (CLAUDE.md, "ALWAYS ask before merge"), and the
 * "nothing waits on you" form deliberately carries no quoted words - so the suggester did
 * exactly what it is told and offered nothing, at the precise moment "merge 3956 when
 * green" was owed. The line read fine, the box sat empty, and no part of the machine
 * disagreed. Prose had been carrying this since 2026-09-15, and prose lost again.
 *
 * Each check costs one extra model turn when it fires, so each one fires only on evidence
 * of its own specific failure, never on a shape it merely dislikes. All are skipped on the
 * continuation pass (stop_hook_active), exactly like the missing-line block.
 */
const MERGE_CLAIM = /\b(?:i(?:'|\u2019)?ll|i\s+will|i(?:'|\u2019)?m\s+going\s+to|going\s+to)\s+(?:then\s+)?(?:squash[-\s])?merge\b/i;
const NOTHING_WAITS = /nothing\s+waits\s+on\s+you/i;
const PR_NUMBER = /(?:#|\bPR\s*#?\s*)(\d{3,5})\b/;

// A closing word, or work the session should have finished itself. Echoed verbatim into the
// box, each of these costs him a turn typing something back that changes nothing.
const BANNED_EXACT = new Set([
  'done', 'thanks', 'thank you', 'ok', 'okay', 'k', 'cool', 'perfect', 'nice', 'great',
  'yes', 'yep', 'yeah', 'go', 'go ahead', 'continue', 'close', 'stop', 'exit', 'quit',
  'bye', 'finish', 'wrap up', 'sounds good', 'no', 'nothing',
]);
const BANNED_START =
  /^(?:re-?check|check\s+(?:it|that|them|again|the\b)|verify\b|status\b|run\s+the\s+tests\b|show\s+me\s+the\s+diff\b|polish\b|nothing\s+waits\s+on\s+you)/i;
const PLACEHOLDER = /[<>[\]{}]|\bpr number\b|\bthe number\b|\bname here\b/i;

/**
 * A MONEY MOVE IN THE BOX - owner rule, 2026-09-18: "things that have money ... don't tell me
 * to approve it from here". Money is decided on its own screen, by his click, never by words he
 * sends back to a session.
 *
 * The reply that produced it quoted "pay Nahed's Tanta trip in September's payroll" - a trip
 * move on production, offered as a one-line OK. Every rule it needed already existed in prose
 * ("never approve on anyone's behalf - and never suggest it"), and the box offered it anyway.
 *
 * Read per CLAUSE, by the verb that opens it ("open X and pay Y" still carries the pay):
 *   - a verb that moves money on its own blocks alone (pay, refund, deduct ...);
 *   - a decision verb blocks only beside a money noun ("hold the 23 outstation requests",
 *     never "hold off on the rename");
 *   - an amount verb needs a money noun AND a digit ("add 511 to Nahed's expenses", never
 *     "add the salary column to the export").
 * Code work passes: merge, fix, build, make, open, investigate and retire are none of these,
 * which is also the escape the block message offers for a rule or a screen worded as a move.
 */
const MONEY_NOUN =
  /\b(?:payroll|salar(?:y|ies)|expenses?|claims?|trips?|allowances?|deductions?|bonus(?:es)?|incentives?|payouts?|payslips?|batch(?:es)?|egp|pounds?|amounts?|reimbursements?|per[\s-]?diem|overtime|loans?|refunds?|money|fuel|outstation)\b/i;
const MONEY_ALWAYS = new Set(['pay', 'repay', 'refund', 'reimburse', 'deduct', 'disburse', 'credit', 'debit', 'dock']);
const MONEY_DECIDE = new Set([
  'approve', 'accept', 'reject', 'decline', 'release', 'hold', 'unhold', 'un-hold', 'move', 'redate',
  're-date', 'rebook', 'waive', 'settle', 'reopen', 'override', 'restore', 'zero', 'apply', 'publish',
  'unpublish', 'carry',
]);
const MONEY_AMOUNT = new Set(['add', 'raise', 'increase', 'reduce', 'lower', 'trim', 'cut', 'set', 'change']);
const LEAD_FILLER = /^(?:(?:now|then|please|also|ok|okay|yes|go ahead and)\s+)+/;

function isMoneyMove(plain) {
  const noun = MONEY_NOUN.test(plain);
  for (const clause of plain.split(/\s*(?:[,;]|\band\b|\bthen\b)\s*/)) {
    const verb = (clause.replace(LEAD_FILLER, '').match(/^[a-z-]+/) || [''])[0];
    if (MONEY_ALWAYS.has(verb)) return true;
    if (noun && MONEY_DECIDE.has(verb)) return true;
    if (noun && MONEY_AMOUNT.has(verb) && /\d/.test(plain)) return true;
  }
  return false;
}

/** The words he would actually type: the LAST quoted span on the line. */
/**
 * HIS OWN CLICK IN THE BOX - the mechanical cause of the 2026-09-26 loop, measured at six dead turns.
 *
 * The box echoes the quoted words verbatim, so whatever goes there is what he SENDS BACK. An approval
 * of work already done lands perfectly ("merge 4460", "retire the worktree"): his sending it IS the
 * approval, and the session acts on it. An instruction to go and DO something in a system the session
 * cannot reach - Railway's variable screen, the Headwind console, his own terminal, his browser - lands
 * as a request the session must then decline, and the turn buys nothing.
 *
 * On 2026-09-26 that happened six times in a row: "set the HEADWIND_MDM variables on the Phoenix
 * service", "create the phoenix account and set the login and password", "apply the two variables and
 * press Deploy in railway", "run node scripts/headwind-bootstrap.mjs", "run node
 * scripts/headwind-bootstrap.mjs in the repo root", "open the rep tablets page on production". Each
 * one came straight back and each one was answered with a paragraph explaining why it could not be
 * done. Prose had already said not to; prose lost, the same way it lost on the money move.
 *
 * The rule the block encodes: the box carries an APPROVAL of the session's own work, or a DECISION he
 * answers in words. What he must do with his own hands is named in the reply's BODY, never quoted for
 * him to send. So this fires only on an imperative that also names an unreachable surface, and never on
 * an approval verb.
 */
const APPROVAL_START =
  /^(?:merge|retire|delete|remove|publish|announce|unlock|approve|reopen|rename|fix|build|make|add|write|use|keep|drop|investigate|audit|open\s+(?:a\s+)?(?:pr|issue))\b/i;
const OUTSIDE_SURFACE =
  /\b(?:railway|railway's|headwind\s+console|the\s+console|console's|cloudflare|zero\s+trust|dashboard|terminal|powershell|chrome|browser|supabase\s+dashboard|play\s+console|app\s+store|managed\s+(?:google\s+)?play|private\s+apps|iframe|play\s+developer|google\s+cloud|cloud\s+console|api\s+access|billing|expo\.dev|app\s+settings|settings\s+page|aab)\b/i;
const OUTSIDE_IMPERATIVE =
  /^(?:set|apply|press|click|type|paste|enter|put|store|save|update|copy|switch|create|sign\s+in|log\s+in|login|run|install|configure|choose|pick|select|scan|tap|toggle|turn\s+on|turn\s+off|upload|download|restart|reboot|open)\b/i;

/**
 * Verbs that are ALWAYS his hands, whatever surface (if any) they name.
 *
 * 🔴 ADDED 2026-09-29, after `upload the code-5 aab in the Managed Play iframe on Oct 1` reached his
 * input box and he sent it straight back. OUTSIDE_IMPERATIVE matched `upload`, but the surface was
 * written as the "Managed Play iframe" — and OUTSIDE_SURFACE only knew `play console`, so the
 * surface test returned false and the whole check passed a physical act. That screen is now in the
 * list, along with the other places he is sent to click (Private apps, Play developer / API access,
 * Google Cloud, billing, expo.dev).
 *
 * But a surface list can only ever be as complete as the last incident, which is why these verbs no
 * longer need one. Pressing, clicking, tapping, scanning a QR and physically handling hardware are
 * things this session cannot do at all — the owner's standing rule is never to control his screen —
 * so an imperative starting with one of them is his hands by definition, named surface or not. That
 * closes `press edit beside app file` and `scan the config 3 QR`, neither of which named a surface
 * the list knew either.
 *
 * Deliberately NOT here: upload, download, install, run, set. Each is something this session really
 * does — it uploaded the mdm APK to Headwind over the API and installed it on a tablet remotely — so
 * those stay gated on naming a surface it cannot reach.
 *
 * `aab` sits in OUTSIDE_SURFACE for the same reason, even though it is an artifact rather than a
 * screen: that list is really "places this session cannot reach", and an .aab has exactly one
 * destination — the managed-Play Private apps iframe. Proved 2026-09-29 by opening the Play Console
 * in his own Chrome: the account has no developer account at all (it redirects to /console/u/0/signup),
 * so there is no API-access page, no service account and no `eas submit` — the upload is his click or
 * it does not happen. An .apk is the opposite and stays unguarded, because Headwind takes one over
 * the REST API. If automated Play publishing ever becomes real, drop `aab` from the list.
 */
// 🔴 The tick family joined on 2026-10-01, after `untick صيدلية العروبة - عابدين before you confirm
// the rest` reached his box — the FOURTH physical act of that session and the second to defeat this
// clause, this time because the verb was simply not listed. These are GUI-only words with no second
// reading. `select`, `choose` and `pick` are deliberately NOT here: he really does say "pick the
// september month" and "choose option A" as decisions this session then acts on.
const ALWAYS_HIS_HANDS =
  /^(?:press|click|double-click|right-click|tap|untick|tick|deselect|toggle|drag|hover|scan|plug|unplug|swipe|photograph|factory\s+reset|power\s+(?:on|off)|hold\s+(?:down\s+)?the\b)/i;

const ENV_VAR_NAME = /\b[a-z0-9]+_[a-z0-9]+(?:_[a-z0-9]+)*\b/;

/**
 * Telling a PERSON something — the other half of "his hands", added 2026-09-29.
 *
 * ALWAYS_HIS_HANDS covers what he does with a screen or a device. This covers what he does with his
 * phone: `tell HR to start scanning the hiring documents`, then `tell HR to work the pedia checklist
 * first` TWICE, in one session, all three offered as ghost text by the model that then had to
 * decline them. It is the HARDER case, because it passes every test the physical one fails — it is a
 * real next action, it genuinely needs him, it is unambiguously his call, and it contains no
 * physical verb and no surface. The only thing separating `tell HR to work the pedia checklist
 * first` from `merge 4729 when green` is who performs it.
 *
 * This session cannot send it: nothing outbound reaches staff from a business system on Claude's own
 * say-so (AGENTS.md §4, and the standing ban on bulk or test sends). Drafting the message is the
 * model's work and belongs in the reply body, in full and ready to paste; sending it is his.
 *
 * SCOPED TO AN IMPERATIVE ABOUT A THIRD PARTY, so the ordinary instructions survive. `tell me what
 * the closing shows` is him asking the model for something and is not matched (the recipient is
 * `me`/`us`); `ask him about the Saginko price` is not matched for the same reason. What is matched
 * is tell/ask/remind/message/email/whatsapp/call/chase/notify/inform/announce/escalate aimed at
 * somebody who is not this conversation.
 */
const MESSAGE_TO_A_PERSON =
  /^(?:please\s+)?(?:tell|ask|remind|message|text|email|e-mail|whatsapp|call|ring|chase|notify|inform|announce\s+to|escalate\s+to|follow\s+up\s+with|check\s+with|confirm\s+with|reply\s+to|answer)\s+(?!me\b|us\b|myself\b)[a-z0-9@._'-]/i;

function isMessageToAPerson(plain) {
  return MESSAGE_TO_A_PERSON.test(plain);
}

/**
 * An APPROVAL VERB whose object is a set of records on a screen — the fourth failure class, and the
 * one that defeated every clause above because approvals are what this box is FOR.
 *
 * 🔴 FIVE TIMES ON 2026-10-01, all mine, all on the Phoenix CRM customer-links screen: `decide those
 * 21`, `confirm the 17 mechanical pharmacy names`, `open customer links and press The certain ones`,
 * `untick صيدلية العروبة - عابدين before you confirm the rest`, `confirm the 26 certain pharmacy
 * links on production`. The last was written with this very rule in view, which is why it stopped
 * being a behavioural matter.
 *
 * `APPROVAL_START` deliberately lets `approve` through, and rightly: `merge 5036` and `approve the
 * batch` are the box's whole purpose. What separates the bad ones is not the verb but the OBJECT —
 * and behind that, WHERE THE RECORD OF THE APPROVAL GETS WRITTEN. `merge 5036` is recorded by this
 * session acting on his message; confirming an identity link is recorded by his press inside his own
 * authenticated session, which writes `admin_approved`, the field that exists to mean A PERSON
 * LOOKED as against `system_validated`. A session pressing it forges who looked.
 *
 * So the test is for an approval verb with NOTHING THIS SESSION CAN ACT ON: no PR number, no branch,
 * no worktree, no file path, no command. A surface list was tried first and rejected — the five lines
 * above name five different things ("those 21", "pharmacy names", "the rest", "links on production"),
 * and a list is only ever as complete as the last incident.
 */
// 🔴 `link` and `unlink` were in this list for one test run and came straight out: they blocked
// `link the phoenix app to config 3 and push the rules`, which is the GOOD example this memory
// itself recommends — the instruction that FOLLOWS a physical act. The verb is too overloaded (link
// an app to a config, link a branch to a PR) and a false positive here costs a real suggestion.
// `link the two victoria rows` therefore still passes; that is the accepted price.
const APPROVAL_OF_RECORDS = /^(?:confirm|decide|accept|reject|tick\s+off|sign\s+off)\b/i;
const SOMETHING_TO_ACT_ON = /\b(?:\d{3,6}|codex\/[a-z0-9-]+|_wt-[a-z0-9-]+|[\w.-]+\.(?:ts|tsx|mjs|sql|json|md)|node\s+scripts|gh\s+pr)\b/i;

function isApprovalWithNothingToActOn(plain) {
  if (!APPROVAL_OF_RECORDS.test(plain)) return false;
  return !SOMETHING_TO_ACT_ON.test(plain);
}

function isHisOwnClick(plain) {
  // A GUI/hardware verb is his hands even when no surface is named — see ALWAYS_HIS_HANDS.
  // Checked BEFORE the approval allow-list: "press" is never an approval, whatever follows it.
  if (ALWAYS_HIS_HANDS.test(plain)) return true;
  // 🔴 AND IN ANY CLAUSE, NOT ONLY THE FIRST — measured 2026-10-01. `ALWAYS_HIS_HANDS` is
  // `^`-anchored, so one conjunction defeated it: "open customer links and press The certain ones"
  // starts with `open`, which is surface-gated, and the `press` behind the `and` was invisible.
  // He sent it back verbatim, the third physical act of that session. Each clause is tested with
  // the SAME regex rather than un-anchoring it, so "add a press release page" still passes — the
  // verb has to open a clause, exactly as it had to open the line.
  for (const clause of plain.split(/\b(?:and|then|after\s+that)\b|[,;]/i)) {
    if (ALWAYS_HIS_HANDS.test(clause.trim())) return true;
  }
  if (isApprovalWithNothingToActOn(plain)) return true;
  if (APPROVAL_START.test(plain)) return false;
  if (!OUTSIDE_IMPERATIVE.test(plain)) return false;
  // Naming a variable is naming his Railway screen, even when the screen is not named.
  if (ENV_VAR_NAME.test(plain)) return true;
  // `run node scripts/...` and `run pnpm ...` are his terminal even when no surface is named.
  if (/^run\s+(?:node|pnpm|npm|npx|git|railway|gh)\b/i.test(plain)) return true;
  return OUTSIDE_SURFACE.test(plain);
}

function quotedWords(step) {
  const re = /[\u201c"]([^\u201d"]{1,200})[\u201d"]/g;
  let m;
  let last = '';
  while ((m = re.exec(step))) last = m[1];
  return last.trim();
}

/**
 * Blank out what a reply QUOTES, leaving only what it SAYS: fenced blocks, blockquotes,
 * inline code, and quoted spans in either straight or curly doubles.
 *
 * The whole-reply scan below exists to catch a claim the session made in its OWN voice, and it
 * could not tell a claim from a quotation. The most quotable text on this machine is the
 * comment directly above, which carries "I'll merge #3956" verbatim.
 *
 * Measured 2026-09-18: explaining this hook to the owner reproduced its own block. The reply
 * quoted the 2026-09-17 case, MERGE_CLAIM matched inside the quotation, NOTHING_WAITS matched
 * an opening line that correctly owed him nothing, and the turn was ordered to offer
 * "merge 3956 when green" - an approval for a PR that did not exist in that session. A wrong
 * number in his input box is the same harm check 2 already guards against.
 *
 * Replaced with a space, not removed, so nothing new abuts across the gap. Deliberately does
 * NOT strip indented blocks: a 4-space list continuation is ordinary prose in a reply, and a
 * missed real claim costs more than a stray quotation does.
 */
function stripQuoted(text) {
  return text
    .replace(/```[\s\S]*?```/g, ' ') // fences first, before inline code sees them
    .replace(/(^|\n)[ \t]*>[^\n]*/g, '$1 ')
    .replace(/`[^`\n]*`/g, ' ')
    .replace(/“[^”\n]{0,400}”/g, ' ')
    .replace(/"[^"\n]{0,400}"/g, ' ');
}

const DO_NOT_REDO =
  'That reply has ended: redo none of its work.';

/**
 * CLAUSE 7 - THE TURN BOX ATE THE GHOST TEXT (measured 2026-10-15, after he reported
 * "since this update the suggestions are not appearing" across several sessions).
 *
 * The desktop app 44.7.0 (app.asar written 2026-10-13 20:46 Cairo; the first session carrying
 * the turn box started 2026-10-14 19:55) mounts the TURN BOX - the mcp__ccd_turn__update_plan /
 * wrap_up pair - in every Code session, and in the same breath it switches the suggestion request
 * OFF for that session:
 *
 *     let Ot = n.bu() && i.turnBox === true && re?.turnBox !== false;   // turn box wanted
 *     ... turnBoxMounted: Rt = await setupMcpAndPlugins(..., { turnBox: Ot, ... })
 *     let zt = Rt;
 *     zt && (Q.promptSuggestions = void 0);                            // <- the ghost text dies here
 *
 * The CLI then returns on the FIRST line of its own gate (`if (!this.promptSuggestions()) return`),
 * so none of the nine rungs in [[the-turn-box-took-the-ghost-text]] is ever
 * reached and no `tengu_prompt_suggestion` event is even emitted. Every switch stays ON and proves
 * nothing: there is no ghost text to accept with Tab in an app session any more.
 *
 * So the ONLY one-action words he has left are the wrap_up REPLY BUTTONS, whose `message` is sent
 * verbatim as his next message - the click that replaced Tab+Enter. A turn that keeps a task list or
 * edits a file and then ends without wrap_up draws no box at all, and a wrap_up whose actions do not
 * carry the line's quoted words leaves him a box he cannot send. Both are the 2026-09-18 rule
 * (words he is asked for must reach him) failing in the new surface, so both warn here. A line with NO
 * quoted words asks nothing of him, needs no button, and is the normal ending since 2026-12-15.
 *
 * It stays conservative on purpose: no quoted words (clause 1b owns that), no tool use at all, or a
 * turn that only read things, and this clause says nothing.
 */
const BOX_EDIT_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);

/** The tool calls of the CURRENT turn only - back to the last real user message, newest first. */
function turnToolUses(jsonl) {
  const lines = jsonl.split('\n');
  const uses = [];
  for (let i = lines.length - 1; i >= 0; i--) {
    const raw = lines[i].trim();
    if (!raw) continue;
    let entry;
    try {
      entry = JSON.parse(raw);
    } catch {
      continue;
    }
    if (entry.isSidechain) continue;
    if (entry.type === 'user') {
      const c = entry.message?.content;
      // A tool_result wears type "user" too; only a real message closes the turn.
      if (Array.isArray(c) && c.some((b) => b && b.type === 'tool_result')) continue;
      break;
    }
    if (entry.type !== 'assistant') continue;
    const blocks = entry.message?.content;
    if (!Array.isArray(blocks)) continue;
    for (const b of blocks) {
      if (b && b.type === 'tool_use') uses.push({ name: String(b.name || ''), input: b.input || {} });
    }
  }
  return uses;
}

/** Compare a button's words with the line's: case, quotes and punctuation are noise. */
function sameWords(a) {
  return String(a || '')
    .toLowerCase()
    .replace(/[\u201c\u201d\u2018\u2019"']/g, '')
    .replace(/[^a-z0-9\u0600-\u06ff ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * 🔴 IS THE TURN BOX EVEN THERE? He put the OLD app build back on 2026-10-15 (package
 * `Claude_2.31226.1.0_x64`, read off the machine the same evening), and that build mounts no turn
 * box at all: `mcp__ccd_turn__update_plan` / `wrap_up` are gone from the session, `zt` is false, so
 * the app never zeroes `promptSuggestions` and THE GHOST TEXT IS BACK. Warning about a missing
 * wrap_up button there would be the worst outcome this hook has: a warned line is deliberately NOT
 * captured, so the clause written to fill his box would be the one emptying it, every turn.
 *
 * The session's own recorded tool list is the discriminator, and it is exact: a transcript from the
 * turn-box build carries `"name":"mcp__ccd_turn__update_plan"` and `…__wrap_up` inside its `tools[]`
 * attachment (measured 2026-10-15: 4 matches in that day's worktree session), and one from this
 * build carries none (0 matches). It fails SILENT, never loud — no positive sign of the turn box
 * means no warning, because on this build clause 1b and the ghost text carry the words themselves.
 */
const TURN_BOX_TOOL = /"name":"mcp__ccd_turn__/;

function boxViolation(step, jsonl) {
  const quoted = quotedWords(step);
  if (!quoted) return '';
  if (!TURN_BOX_TOOL.test(jsonl)) return '';
  let uses;
  try {
    uses = turnToolUses(jsonl);
  } catch {
    return '';
  }
  if (!uses.length) return '';

  const wrapUps = uses.filter((u) => u.name.endsWith('__wrap_up'));
  const planned = uses.some((u) => u.name.endsWith('__update_plan'));
  const edited = uses.some((u) => BOX_EDIT_TOOLS.has(u.name));

  // 2026-12-19 (owner: "Fix the hook"): the app's wrap_up now REFUSES a button `message` ("A reply takes no
  // message: a click sends its label alone") - 165 refusals and 183 false warnings in 50 sessions. A reply
  // button (a label, no app action) is now how he answers; the quoted words stay in the Next step line.
  const WHY =
    'There is no ghost text in an app session: the wrap_up box is the one place he answers with a click. A reply button sends its LABEL when clicked (1-3 words, at most 24 characters); the app refuses a `message` field, so never pass one.';

  if (!wrapUps.length) {
    if (!planned && !edited) return '';
    return [
      'Your opening line ends in words he cannot send: this turn ' +
        (edited ? 'changed files' : 'kept a task list') +
        ' and then ended without mcp__ccd_turn__wrap_up, so the app drew no box and his input box is empty.',
      '',
      WHY,
      '',
      'Call mcp__ccd_turn__wrap_up now - recap (2-3 sentences, what is true and what is not verified), ask (the one decision the line offers, ' +
        JSON.stringify(quoted) +
        ', as a question under 100 chars), and actions[0] = { label: <1-3 words that answer yes to it> } - no message field.',
      '',
      DO_NOT_REDO,
    ].join('\n');
  }

  const last = wrapUps[0].input || {};
  const actions = Array.isArray(last.actions) ? last.actions : [];
  const want = sameWords(quoted);
  // A reply button with no message field is the current app's button: its label is the answer, so it carries the offer.
  if (actions.some((a) => a && !a.action && a.message === undefined && sameWords(a.label))) return '';
  const carried = actions.some((a) => {
    const t = sameWords(a?.message || a?.label || '');
    if (!t || !want) return false;
    return t === want || t.includes(want) || (want.includes(t) && t.length >= 10);
  });
  if (carried) return '';

  return [
    'Your wrap_up carries no reply button with the line\'s quoted words, so his input box has nothing in it: ' +
      (actions.length === 0
        ? 'you sent a recap with no actions at all, and the app then draws no box.'
        : 'none of its ' + actions.length + ' action(s) sends those words.'),
    '',
    WHY,
    '',
    'Call mcp__ccd_turn__wrap_up again with the same recap, ask (the one decision the line offers, ' +
      JSON.stringify(quoted) +
      ', as a question under 100 chars), and actions[0] = { label: <1-3 words that answer yes to it> } - no message field, his pick first.',
    '',
    DO_NOT_REDO,
  ].join('\n');
}

/**
 * CLAUSE 8 - A TARGET THAT IS NO LONGER THERE (owner, 2026-10-19: "add the live PR and worktree
 * check before every Next step line").
 *
 * His usage report for 22 Aug - 18 Oct 2026 put this first among the handoff frictions: a session
 * quoted "merge 6101 when green" for a PR that did not exist, and offered to merge 6099 and remove two
 * worktrees that other sessions - or his own click - had already handled. He sent the words back and
 * the turn bought nothing. Each session knows only the state IT last saw, and he runs a dozen.
 *
 * So the quoted words are read against LIVE state before they are captured:
 *   - a merge-family verb (merge, widen, rebase, close, roll up) makes every bare 3-6 digit number in
 *     the words a PR that must exist AND be open - a date (2026-10-20) or a time (01:43) is not one;
 *   - an explicit `#N` / `PR N` anywhere else must exist;
 *   - a `_wt-<task>` must still be a registered worktree, or at least a folder on disk (a husk is still
 *     something to retire);
 *   - a `codex/...` or `claude/...` branch must still exist, locally or as origin's.
 * One GraphQL call answers every PR (~0.6 s, measured 2026-10-19); the rest is local git.
 *
 * IT FAILS OPEN, ALWAYS. No repo, no network, no gh auth, a timeout, an answer it cannot parse: no
 * warning. Only a POSITIVE reading is a verdict - GitHub answering NOT_FOUND, MERGED or CLOSED, git
 * listing the worktrees with this one not among them and no folder on disk. A false warning costs a
 * real suggestion (a warned line is not captured), so doubt always resolves toward silence.
 *
 * `NSC_LIVE_FIXTURE=<json file>` replaces every live read with a fixture. The selftest sets it so the
 * suite never touches the network; nothing else does.
 */
const MERGE_FAMILY = /\b(?:merge|widen|rebase|close|roll[\s-]?up)\b/i;
const PR_MENTION = /(?:#|\bpr\s*#?\s*)(\d{3,6})\b/gi;
const BARE_NUMBER = /(?<![\w:/.-])(\d{3,6})(?![\w:/.-])/g;
// The leading underscore is OPTIONAL because extractNextStep strips every `_` (the statusline cannot
// render markdown), so "_wt-gone" arrives here as "wt-gone". It is put back before the lookup.
const WORKTREE_NAME = /(?<![\w-])_?wt-[a-z0-9][a-z0-9-]*/gi;
const BRANCH_NAME = /(?<![\w/-])(?:codex|claude)\/[a-z0-9][a-z0-9._/-]*/gi;

function liveFixture() {
  const file = process.env.NSC_LIVE_FIXTURE;
  if (!file) return null;
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return {};
  }
}

function live(cmd, args, cwd, timeout) {
  try {
    const out = runLive(cmd, args, {
      cwd,
      encoding: 'utf8',
      timeout,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    return { ok: true, out };
  } catch (err) {
    // `gh api graphql` exits 1 on a NOT_FOUND and still prints the JSON - keep it.
    return { ok: false, out: String(err?.stdout || '') };
  }
}

/** number -> { state, mergedAt, closedAt }, or null when GitHub said NOT_FOUND. Absent = unknown. */
function livePrs(numbers, cwd, fixture) {
  const found = new Map();
  if (fixture) {
    const prs = fixture.prs || {};
    for (const n of numbers) if (Object.prototype.hasOwnProperty.call(prs, n)) found.set(n, prs[n]);
    return found;
  }
  const remote = live('git', ['-C', cwd, 'remote', 'get-url', 'origin'], cwd, 3000);
  const slug = /github\.com[:/]([^/\s]+)\/([^/\s]+?)(?:\.git)?\s*$/i.exec(remote.out || '');
  if (!slug) return found;
  const fields = numbers.map((n) => `p${n}: pullRequest(number: ${n}) { state mergedAt closedAt }`).join(' ');
  const query = `{ repository(owner: ${JSON.stringify(slug[1])}, name: ${JSON.stringify(slug[2])}) { ${fields} } }`;
  let body;
  try {
    body = JSON.parse(live('gh', ['api', 'graphql', '-f', `query=${query}`], cwd, 8000).out);
  } catch {
    return found;
  }
  const repo = body?.data?.repository;
  if (!repo) return found;
  const missing = new Set(
    (body.errors || [])
      .filter((e) => e?.type === 'NOT_FOUND' && Array.isArray(e.path))
      .map((e) => e.path[e.path.length - 1]),
  );
  for (const n of numbers) {
    const pr = repo['p' + n];
    if (pr && pr.state) found.set(n, pr);
    else if (pr === null && missing.has('p' + n)) found.set(n, null);
  }
  return found;
}

/** 'registered' | 'husk' (a folder git no longer lists) | 'gone' | null (could not tell). */
function liveWorktree(name, cwd, fixture) {
  const key = name.toLowerCase();
  if (fixture) {
    if (!Array.isArray(fixture.worktrees)) return null;
    if (fixture.worktrees.some((w) => w.toLowerCase() === key)) return 'registered';
    return (fixture.dirs || []).some((d) => d.toLowerCase() === key) ? 'husk' : 'gone';
  }
  const r = live('git', ['-C', cwd, 'worktree', 'list', '--porcelain'], cwd, 4000);
  if (!r.ok) return null;
  // --porcelain, never the plain list: every path here holds a space, and the plain list's first
  // column is "F:/Phoenix" for all of them.
  const paths = r.out
    .split('\n')
    .filter((l) => l.startsWith('worktree '))
    .map((l) => l.slice('worktree '.length).trim());
  if (!paths.length) return null;
  if (paths.some((p) => path.basename(p).toLowerCase() === key)) return 'registered';
  const primary = paths[0];
  const places = [
    path.join(path.dirname(primary), name),
    path.join(primary, name),
    path.join(primary, '.codex-worktrees', name),
    path.join(primary, '.claude', 'worktrees', name),
  ];
  const onDisk = places.some((p) => {
    try {
      return fs.statSync(p).isDirectory();
    } catch {
      return false;
    }
  });
  return onDisk ? 'husk' : 'gone';
}

/** true / false, or null when git could not be read. */
function liveBranch(branch, cwd, fixture) {
  if (fixture) return Array.isArray(fixture.branches) ? fixture.branches.includes(branch) : null;
  const r = live(
    'git',
    ['-C', cwd, 'for-each-ref', '--format=%(refname)', `refs/heads/${branch}`, `refs/remotes/origin/${branch}`],
    cwd,
    3000,
  );
  if (!r.ok) return null;
  return r.out.trim().length > 0;
}

function cairoTime(iso) {
  try {
    const at = new Date(iso).toLocaleString('en-GB', {
      timeZone: 'Africa/Cairo',
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    return at && at !== 'Invalid Date' ? ` (${at} Cairo)` : '';
  } catch {
    return '';
  }
}

function staleTargetViolation(step, cwd) {
  const quoted = quotedWords(step);
  if (!quoted) return '';
  const plain = quoted.toLowerCase().replace(/[.!?]+$/, '').trim();
  const fixture = liveFixture();
  const dir = cwd && fs.existsSync(cwd) ? cwd : process.cwd();
  const gone = [];

  const mustBeOpen = new Set();
  if (MERGE_FAMILY.test(plain)) for (const m of plain.matchAll(BARE_NUMBER)) mustBeOpen.add(m[1]);
  const mustExist = new Set(mustBeOpen);
  for (const m of plain.matchAll(PR_MENTION)) mustExist.add(m[1]);
  if (mustExist.size) {
    const numbers = [...mustExist].slice(0, 6);
    let prs;
    try {
      prs = livePrs(numbers, dir, fixture);
    } catch {
      prs = new Map();
    }
    for (const n of numbers) {
      if (!prs.has(n)) continue;
      const pr = prs.get(n);
      if (pr === null) gone.push(`PR ${n} does not exist on GitHub`);
      else if (mustBeOpen.has(n) && pr.state === 'MERGED') gone.push(`PR ${n} is already merged${cairoTime(pr.mergedAt)}`);
      else if (mustBeOpen.has(n) && pr.state === 'CLOSED') gone.push(`PR ${n} is closed${cairoTime(pr.closedAt)}`);
    }
  }

  const worktrees = [
    ...new Set([...quoted.matchAll(WORKTREE_NAME)].map((m) => '_' + m[0].replace(/^_/, '').replace(/-+$/, ''))),
  ];
  for (const name of worktrees.slice(0, 4)) {
    let state = null;
    try {
      state = liveWorktree(name, dir, fixture);
    } catch {}
    if (state === 'gone') gone.push(`worktree ${name} is no longer registered and no folder of that name is on disk`);
  }

  const branches = [...new Set([...quoted.matchAll(BRANCH_NAME)].map((m) => m[0].replace(/[./-]+$/, '')))];
  for (const branch of branches.slice(0, 4)) {
    let exists = null;
    try {
      exists = liveBranch(branch, dir, fixture);
    } catch {}
    if (exists === false) gone.push(`branch ${branch} no longer exists here or on origin`);
  }

  if (!gone.length) return '';
  return [
    `The quoted words in your opening line are "${quoted}", and live state says that target is gone: ${gone.join('; ')}. Another session, or his own click, got there first - he runs many sessions at once and each one knows only the state it last saw. A stale target in his box is a turn he spends for nothing (his usage report, 22 Aug - 18 Oct 2026: a PR that never existed, PRs already merged, worktrees already removed).`,
    '',
    'Read the live state of that target now (gh pr view with --json state,mergedAt; git worktree list) and replace ONLY the opening line: say what is already done, and quote nothing unless something else really needs him.',
    '',
    'Do not redo the task. The one read allowed is the live state of the target.',
  ].join('\n');
}

function contentViolation(step, text) {
  const quoted = quotedWords(step);
  // Read what the reply SAID, never what it quoted (stripQuoted). The number matters as much
  // as the claim: sourced from a quotation it names the wrong PR in his box.
  const saidStep = stripQuoted(step);
  const said = stripQuoted(text);
  const pr = (PR_NUMBER.exec(saidStep) || PR_NUMBER.exec(said) || [])[1];

  // 1. It announced its OWN merge and asked him for nothing. The 2026-09-17 case itself.
  const claimsMerge =
    MERGE_CLAIM.test(saidStep) || (NOTHING_WAITS.test(step) && MERGE_CLAIM.test(said));
  if (!quoted && claimsMerge) {
    return [
      `Your opening line announces that YOU will merge${pr ? ` ${pr}` : ''}. You never merge anything without his approval - a standing owner rule - and because that line asked him for nothing, his input box was offered no suggestion at the exact moment the merge approval was the one thing waiting on him.`,
      '',
      'Rewrite ONLY that line so it names the approval and ends in the exact words he would type:',
      '',
      `  **Next step:** <the work is ready, the merge is his call> - \u201cmerge ${pr || 'NNNN'} when green\u201d`,
      '',
      DO_NOT_REDO,
    ].join('\n');
  }

  // 1b. "Nothing needs you" with no quoted words leaves his box empty. OWNER RULE 2026-12-16, "make the
  //     suggestion more supporting to me": offered his real open work, or one idea, he took BOTH. It
  //     replaces 2026-12-15 ("keep the Next step box empty unless something really needs me"), which came
  //     from a measurement that still stands: 542 of his 968 prompts on 14-15 Dec were quoted words sent
  //     back, about 18 of the 62 points of the weekly limit. So an idea is LABELLED (clause 9): he sees
  //     which words are his own work and which are Claude's. A line that asks him for something and
  //     quotes nothing (a money screen, his own click, a fact only he has) is still a good line.
  if (!quoted) return NOTHING_NEEDED.test(saidStep) ? EMPTY_BOX : null;

  const plain = quoted.toLowerCase().replace(/[.!?]+$/, '').trim();

  // 2. A placeholder inside the quoted words. The box echoes that span verbatim, brackets
  //    and all: he sent one back unfilled on 2026-09-17.
  if (PLACEHOLDER.test(quoted)) {
    return [
      `The quoted words in your opening line contain a placeholder ("${quoted}"). The input box echoes that span verbatim, so he receives the brackets - it happened on 2026-09-17 and he sent it back unfilled.`,
      '',
      `Rewrite ONLY that line with the REAL target inside the quotes${pr ? ` (the number in this reply is ${pr})` : ''}. If only he knows the target, ask for it in the line and quote nothing at all.`,
      '',
      DO_NOT_REDO,
    ].join('\n');
  }

  // 2b. A money move, offered for him to OK from chat. See isMoneyMove.
  if (isMoneyMove(plain)) {
    return [
      `The quoted words in your opening line are "${quoted}" - a change that pays, moves, holds or re-dates money, offered for him to OK from chat. Owner rule, 2026-09-18 ("things that have money ... don't tell me to approve it from here"): money is never decided in chat. Report what happened and name the screen where it is decided; the decision is his click there, and you never make the change on a chat "yes".`,
      '',
      'Rewrite ONLY that line. Keep the facts, name the screen, and quote nothing:',
      '',
      '  **Next step:** <what happened, and the screen where he decides it>',
      '',
      'If the quoted words describe CODE work (a rule, a screen, a fix) rather than a money move, open them with fix / build / make so they read as the code change they are.',
      '',
      DO_NOT_REDO,
    ].join('\n');
  }

  // 3. A closing word, or work you should have finished yourself.
  if (BANNED_EXACT.has(plain) || BANNED_START.test(plain) || /\bagain\b/.test(plain)) {
    return [
      `The quoted words in your opening line are "${quoted}". He never types a closing message, and never a re-check, a status read or a re-run - anything you could do yourself belongs in this turn, not in his input box.`,
      '',
      'If something genuinely needs him, name it and quote his words for it. If nothing does, offer his own open work, or one labelled idea (owner, 2026-12-16):',
      '',
      '  **Next step:** still open - <what he asked for that is unfinished> - \u201c<his words>\u201d',
      '  **Next step:** nothing is waiting on you. Idea: <what he gains> - \u201c<his words>\u201d',
      '',
      DO_NOT_REDO,
    ].join('\n');
  }

  // 5. His own click, quoted for him to send back. See isHisOwnClick.
  if (isHisOwnClick(plain)) {
    return [
      `The quoted words in your opening line are "${quoted}" - something he must do with his own hands, in a system you cannot reach. The box echoes that span verbatim, so he sends it to YOU and you have to decline it. That happened six times in a row on 2026-09-26 and cost six turns.`,
      '',
      'Name it in the BODY of the reply, with the link or the exact command, and quote words only for an approval of work you have finished (a merge, a retire) or a decision he answers in words. With neither, quote nothing.',
      '',
      '  **Next step:** <what you finished, and what he must do with his own hands - in the body, not here> - \u201c<an approval of your work, or his answer to a decision>\u201d',
      '',
      DO_NOT_REDO,
    ].join('\n');
  }

  // 6. A message he sends to a PERSON. See isMessageToAPerson — same failure as clause 5, but it
  //    reads like a decision, which is why it got through three times on 2026-09-29.
  if (isMessageToAPerson(plain)) {
    return [
      `The quoted words in your opening line are "${quoted}" - a message HE sends to a person, which you cannot send for him. The box echoes that span verbatim, so it comes back to YOU as an instruction to do the one thing no session may do: nothing outbound reaches staff on Claude's own say-so. It happened three times in one session on 2026-09-29.`,
      '',
      'Put the DRAFT in the body of the reply, in full and ready to paste - that part is your work. Quote words only for an approval of work you have finished (a merge, a retire) or a decision he answers in words; with neither, quote nothing.',
      '',
      '  **Next step:** <what you finished, and the message drafted below for him to send>',
      '',
      DO_NOT_REDO,
    ].join('\n');
  }

  // 4. "merge it" while this reply names the number. A terse approval can reach several of
  //    his live sessions at once, so the target is always named.
  if (/^merge\s+it\b/i.test(plain) && pr) {
    return [
      `Your opening line quotes "${quoted}" while this reply names PR ${pr}. A bare "merge it" can land in the wrong one of his live sessions, so the number always goes inside the words he types.`,
      '',
      `Rewrite ONLY that line ending in \u201cmerge ${pr} when green\u201d (or "when CI is green", matching what you said about the checks).`,
      '',
      DO_NOT_REDO,
    ].join('\n');
  }

  // 9. Work Claude could have done in the turn, or new work that does not say it is new. See NEW_WORK.
  if (OWN_WORK.test(plain)) {
    return [
      `The quoted words in your opening line are "${quoted}" - something you could have done in the turn: showing, sending, opening or reading. He sends whatever is in the box, so it costs him a whole turn. No label excuses it (owner, 2026-12-16).`,
      '',
      'Do it now, then end the line on his own open work, or on one labelled idea that changes something:',
      '',
      '  **Next step:** still open - <what he asked for that is unfinished> - \u201c<his words>\u201d',
      '  **Next step:** nothing is waiting on you. Idea: <what he gains> - \u201c<his words>\u201d',
      '',
      DO_NOT_REDO,
    ].join('\n');
  }
  if (NEW_WORK.test(plain) && !LABELLED.test(saidStep)) {
    return [
      `The quoted words in your opening line are "${quoted}" - that reads as new work, and the line does not say whose idea it is. He sends whatever is in the box, so he must see at a glance which words are his own work and which are yours (owner, 2026-12-16).`,
      '',
      'If it is an unfinished part of what he asked and you can do it, do it now. Otherwise label it - his own open work, or your idea with what he gains:',
      '',
      '  **Next step:** still open - <what he asked for that is unfinished> - \u201c<his words>\u201d',
      '  **Next step:** nothing is waiting on you. Idea: <what he gains> - \u201c<his words>\u201d',
      '',
      DO_NOT_REDO,
    ].join('\n');
  }

  return null;
}

/** Clause 1b - the line that says nothing is wanted and stops there. */
const NOTHING_NEEDED = /nothing\s+(?:else\s+)?(?:needs|is\s+waiting\s+(?:on|for)|waits\s+(?:on|for)|is\s+needed\s+from)\s+(?:from\s+)?you|nothing\s+(?:is\s+needed|for\s+you\s+to\s+do)|(?:مفيش|مافيش)\s+(?:حاجة|حاجه)\s+(?:مطلوبة|مطلوبه|محتاجاك)/i;
const EMPTY_BOX = `Your opening line says nothing needs him and stops there, so his input box was empty. Owner rule, 2026-12-16: the box always helps him. After a finished task it carries the FIRST of these that is true:

  1. Something HE asked for that is still open: an unfinished part, a fault you reported that he has not answered, his own PR or worktree left waiting. Read its live state first.
       **Next step:** still open - <what it is> - \u201c<his words, naming the real target>\u201d

  2. Otherwise ONE idea about what he is working on in this conversation, marked as an idea, with what he gains:
       **Next step:** nothing is waiting on you. Idea: <what he gains> - \u201c<his words, naming the real target>\u201d

Never a next surface for the feature that just shipped, never an idea he already passed over, never housekeeping read off a start-up notice (memory mirror, RAM, other sessions), never a re-check, a status read or a closing word.`;

/** Clause 9 - the two labels that tell him whose work the quoted words are. */
const LABELLED = /\bidea:|\bstill\s+open\b|فكرة:|فكره:|لسه\s+مفتوح/i;
/** Never in the box, labelled or not: things the turn could have done by itself. "send the ticket" is not one: outbound needs his yes. */
const OWN_WORK = /^(?:(?:now|also|then|and)\s+)?(?:show|send\s+(?:me|it\s+to\s+me)|open|read|report|tell)\b/i;

/**
 * CLAUSE 9 - the opening verb of work nobody asked for (owner, 2026-12-15; allowed with a label since 2026-12-16). Of the 542 suggestions he
 * sent back on 14-15 Dec 2026, the costly ones opened with these. Deliberately short: "fix" is absent
 * because it is also the go-ahead on a fault he asked to have diagnosed, and merge / retire / deploy /
 * use / keep / approve are his to give.
 */
const NEW_WORK =
  /^(?:(?:now|also|then|and)\s+)?(?:build|add|make|create|draft|design|write|extend|plan|improve|list|compare|find|look\s+(?:at|into|for))\b/i;

// ── selftest ──────────────────────────────────────────────────────────────────
// `node ~/.claude/hooks/next-step-capture.mjs selftest` — expects `0 failed`.
//
// 🔴 WHY A CHILD PROCESS AND NEVER AN IMPORT. This module's main body runs at import time,
// reads fd 0 and calls process.exit. An import would swallow the runner's own stdin and exit
// out of the middle of the suite, reporting a PREFIX of it as the whole of it. Spawning the
// real hook also proves what a unit test of the predicates cannot: the clause ORDER (a repeated
// line is judged before content, content before the capture is written), and that
// `stop_hook_active` really does disarm every block.
//
// USERPROFILE and HOME are redirected at the child, so the hook's capture directory AND its
// 7-day prune land in a temp folder. Without that, a selftest run would prune the owner's live
// ~/.claude/.next-step while he is working.
if (process.argv[2] === 'selftest') {
  const { execFileSync } = await import('node:child_process');
  const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'nsc-selftest-'));
  const HOME_T = path.join(TMP, 'home');
  fs.mkdirSync(path.join(HOME_T, '.claude'), { recursive: true });

  let ran = 0;
  let failed = 0;

  // Clause 8's live reads come from this fixture, never the network - so every case below is
  // deterministic, and GOOD's PR 5371 is OPEN here whatever it is on GitHub today. A key ABSENT from
  // `prs` is a lookup that could not be read; a key holding null is GitHub answering NOT_FOUND.
  const LIVE = {
    prs: {
      5371: { state: 'OPEN' },
      6099: { state: 'MERGED', mergedAt: '2026-10-18T22:43:34Z' },
      6090: { state: 'CLOSED', closedAt: '2026-10-18T10:00:00Z' },
      6101: null,
    },
    worktrees: ['phoenix-workforce', '_wt-cloud-mirror-sync', '_wt-weekly-plan-rulings'],
    dirs: ['_wt-old-husk'],
    branches: ['codex/weekly-plan-rulings', 'codex/cloud-mirror-sync'],
  };

  const decide = (reply, opts = {}) => {
    const sessionId = opts.sessionId || 'selftest-' + ran;
    const tp = path.join(TMP, sessionId + '.jsonl');
    const entries = opts.entries || [{ type: 'assistant', message: { content: [{ type: 'text', text: reply }] } }];
    fs.writeFileSync(tp, entries.map((e) => JSON.stringify(e)).join('\n') + '\n', 'utf8');
    const fixture = path.join(TMP, sessionId + '.live.json');
    fs.writeFileSync(fixture, JSON.stringify(opts.live || LIVE), 'utf8');
    const out = execFileSync(process.execPath, [process.argv[1]], {
      input: JSON.stringify({
        session_id: sessionId,
        transcript_path: tp,
        stop_hook_active: opts.stopHookActive === true,
      }),
      encoding: 'utf8',
      env: { ...process.env, USERPROFILE: HOME_T, HOME: HOME_T, NSC_LIVE_FIXTURE: fixture },
    });
    const capFile = path.join(HOME_T, '.claude', '.next-step', sessionId + '.txt');
    const captured = fs.existsSync(capFile) ? fs.readFileSync(capFile, 'utf8') : null;
    if (!out.trim()) return { blocked: false, reason: '', captured };
    const parsed = JSON.parse(out);
    // `blocked` here means "the hook objected", which since 2026-10-15 it does by WARNING
    // (nextStepVerdict: 'warn') rather than {decision:"block"}. Every case below asserts on the
    // VERDICT, not on its force, so the table is unchanged.
    return {
      blocked: parsed.nextStepVerdict === 'warn' || parsed.decision === 'block',
      reason: String(parsed.reason || ''),
      captured,
      decision: parsed.decision,
      systemMessage: parsed.systemMessage,
    };
  };

  const check = (label, ok, detail) => {
    ran += 1;
    if (ok) {
      console.log('  pass  ' + label);
    } else {
      failed += 1;
      console.log('  FAIL  ' + label + (detail ? '\n          ' + detail : ''));
    }
  };

  const GOOD = '**Next step:** the branch is pushed and both checks are green — “merge 5371 when green”';

  // Every row is a measured failure this hook exists to catch. `needle` is a fragment of the block
  // message, so a clause that starts firing for the WRONG reason fails too — which is exactly how a
  // weak test passed the delete guard's first deliberate break on 2026-10-06.
  const CASES = [
    // the line itself
    ['no Next step line at all', 'The fix is pushed and CI is green.', 'block', 'missing its opening line'],
    ['a table row is not the line (it starts with a pipe)', '| **Next step:** merge it | shipped |', 'block', 'missing its opening line'],
    ['two Next step lines', GOOD + '\n\nbody\n\n**Next step:** and again — “merge 5371 when green”', 'block', 'more than one'],
    // clause 1b, 2026-12-16 — the box always helps him
    ['no quoted words at all, and nothing offered', '**Next step:** nothing needs you — the fixes are live.', 'block', 'input box was empty'],
    ['the same emptiness in other words', '**Next step:** nothing is waiting on you; 1218 is live.', 'block', 'input box was empty'],
    ['a line that needs him but names a screen, not words', '**Next step:** the trip is ready; you decide it on the Outstation Payments screen.', 'allow', ''],
    ['his own open work', '**Next step:** still open — the two reports you asked for on Monday — “build the November expense report”', 'allow', ''],
    ['one idea, marked as an idea', '**Next step:** nothing is waiting on you. Idea: managers would see late plans at once — “add a late-plans row to the Needs You board”', 'allow', ''],
    ['a list he never asked for, marked as an idea', '**Next step:** nothing is waiting on you. Idea: you see who is due — “list who hits probation Day 30, 60 or 75 in the next two weeks”', 'allow', ''],
    ['an Arabic reply that offers nothing', '**Next step:** مفيش حاجة مطلوبة منك. الملخص جاهز.', 'block', 'input box was empty'],
    ['an Arabic idea, marked', '**Next step:** مفيش حاجة مطلوبة منك. فكرة: المديرين يشوفوا التأخير — “add a late-plans row to the Needs You board”', 'allow', ''],
    ['his yes to something outbound', '**Next step:** the ticket is drafted below — “send the Railway ticket”', 'allow', ''],
    ['a label does not excuse work the turn could have done', '**Next step:** nothing is waiting on you. Idea: see it live — “show me the new location card”', 'block', 'could have done in the turn'],
    ['a label does not excuse a money move', '**Next step:** still open — the trips — “approve the 23 outstation payments”', 'block', 'money'],
    // clause 9 — new work, or work the turn could have done
    ['new work Claude thought of', '**Next step:** the forms are stamped — “add the stamp to the Arabic experience certificate too”', 'block', 'new work'],
    ['a draft of the next paper on the list', '**Next step:** QAS002-F03 is filed — “draft QAS002-F04”', 'block', 'new work'],
    ['something the turn could have shown him itself', '**Next step:** it is live — “show me the new location card in Direct Orders”', 'block', 'could have done in the turn'],
    ['the go-ahead on a fault he had diagnosed', '**Next step:** the cause is found — “fix the employees reads that doubled today”', 'allow', ''],
    ['a decision in his own words', '**Next step:** two layouts are ready — “use option A for the certificate”', 'allow', ''],
    // clause 1 — a merge the session will do
    ['a merge YOU will do, with no quoted words', '**Next step:** nothing waits on you — I will merge 3956 on this green and verify production.', 'block', 'announces that YOU will merge'],
    // clause 2 — a placeholder
    ['a placeholder inside the quoted words', '**Next step:** ready — “merge <PR number> when green”', 'block', 'placeholder'],
    // clause 2b — money
    ['a money move in the quoted words', '**Next step:** the trip is recorded — “pay Nahed’s Tanta trip in September’s payroll”', 'block', 'money'],
    ['a decision verb beside a money noun', '**Next step:** they are queued — “hold the 23 outstation requests”', 'block', 'money'],
    // clause 3 — closing words and re-checks
    ['a closing word', '**Next step:** all shipped — “done”', 'block', 'closing message'],
    ['a re-check', '**Next step:** the deploy is building — “check the deploy again”', 'block', 'closing message'],
    // clause 5 — his own hands
    ['his own click on a surface this session cannot reach', '**Next step:** the variables are ready — “set the HEADWIND_MDM variables in railway”', 'block', 'his own hands'],
    ['a GUI verb with no surface named at all', '**Next step:** the config is ready — “scan the config 3 QR”', 'block', 'his own hands'],
    ['a GUI verb hiding behind a conjunction', '**Next step:** the list is ready — “open customer links and press the certain ones”', 'block', 'his own hands'],
    ['an approval with nothing this session can act on', '**Next step:** 26 are mechanical — “confirm the 26 certain pharmacy links on production”', 'block', 'his own hands'],
    // clause 6 — a message to a person
    ['a message HE sends to a person', '**Next step:** the pack is assembled — “tell HR to start scanning the hiring documents”', 'block', 'message HE sends to a person'],
    // clause 4 — a bare "merge it" beside a number
    ['a bare "merge it" while the reply names the PR', 'PR #5371 is green.\n\n**Next step:** it is ready — “merge it”', 'block', 'merge 5371'],
    // clause 8 — a target that is no longer there (owner, 2026-10-19)
    ['a merge of a PR that does not exist', '**Next step:** it is pushed — “merge 6101 when green”', 'block', 'PR 6101 does not exist'],
    ['a merge of a PR another session already merged', '**Next step:** both checks are green — “merge 6099 when green”', 'block', 'PR 6099 is already merged (19 Oct, 01:43 Cairo)'],
    ['a merge of a closed PR', '**Next step:** it is green — “merge 6090 when green”', 'block', 'PR 6090 is closed'],
    ['two merges where the second is already done', '**Next step:** both are green — “merge 5371 and 6099 when green”', 'block', 'PR 6099 is already merged'],
    ['retiring a worktree another session already removed', '**Next step:** it is merged — “retire _wt-gone-already and delete its branch”', 'block', 'worktree _wt-gone-already is no longer registered'],
    ['deleting a branch that is already gone', '**Next step:** it is merged — “delete codex/gone-branch”', 'block', 'branch codex/gone-branch no longer exists'],
    ['an explicit #N that never existed, outside a merge', '**Next step:** the cause is found — “fix the export bug from #6101”', 'block', 'PR 6101 does not exist'],
    // clause 8's allow path — a live target, a husk, a mention, an unreadable lookup
    ['retiring a live worktree and its live branch', '**Next step:** it is merged — “retire _wt-weekly-plan-rulings and delete codex/weekly-plan-rulings”', 'allow', ''],
    ['retiring a husk that is still a folder on disk', '**Next step:** git no longer lists it — “retire _wt-old-husk”', 'allow', ''],
    ['a merged PR named outside a merge verb only has to exist', '**Next step:** the cause is found — “fix the export bug that #6099 left behind”', 'allow', ''],
    ['a PR the lookup could not read fails open', '**Next step:** it is pushed — “merge 7777 when green”', 'allow', ''],
    ['a date beside a live merge is not a PR', '**Next step:** it is green — “merge 5371 before 2026-10-20 at 09:00”', 'allow', ''],
    // the allow path — none of these may fire
    ['a merge approval naming its number', GOOD, 'allow', ''],
    ['retiring a worktree', '**Next step:** it is merged — “retire _wt-cloud-mirror-sync and delete its branch”', 'allow', ''],
    ['a money NOUN with no money verb and no digit', '**Next step:** the cause is found — “fix the salary column in the export”', 'allow', ''],
    ['code work whose words merely mention payroll', '**Next step:** the rounding is reproduced — “fix the payroll rounding bug”', 'allow', ''],
    ['an overloaded verb the rule deliberately allows', '**Next step:** both rows match — “link the two victoria rows”', 'allow', ''],
    ['"next step:" mid-prose is not a second line', GOOD + '\n\nafter that the next step: is yours to choose.', 'allow', ''],
    ['a QUOTED merge claim in the body is not a claim', GOOD + '\n\nThe 2026-09-17 case read: “nothing waits on you — I will merge 3956 on this green.”', 'allow', ''],
    ['non-ASCII inside the quoted words does not throw', '**Next step:** the list is ready — “fix صيدلية العروبة in the customer map”', 'allow', ''],
  ];

  for (const [label, reply, expect, needle] of CASES) {
    let r;
    try {
      r = decide(reply);
    } catch (err) {
      check(label, false, 'the hook threw: ' + err.message);
      continue;
    }
    if (expect === 'block') {
      if (!r.blocked) check(label, false, 'expected a BLOCK, the hook allowed it');
      else {
        check(
          label,
          r.reason.toLowerCase().includes(needle.toLowerCase()),
          'blocked, but for the wrong reason — expected ' + JSON.stringify(needle) + ', got: ' + r.reason.slice(0, 160),
        );
      }
    } else {
      check(label, !r.blocked, 'expected ALLOW, the hook blocked: ' + r.reason.slice(0, 160));
    }
  }

  // The capture is what the statusline prints, so an allowed reply must leave the real words on
  // disk — markdown stripped, a link reduced to its label, whitespace collapsed.
  const cap = decide('**Next step:** ready — “merge 5371 when green”', { sessionId: 'cap' });
  check(
    'an allowed reply writes the captured line',
    cap.captured === 'ready — “merge 5371 when green”',
    'captured ' + JSON.stringify(cap.captured),
  );

  const capLink = decide('**Next step:** [#5371](https://example/x) is green — “merge 5371 when green”', { sessionId: 'caplink' });
  check(
    'a markdown link is captured as its label',
    capLink.captured !== null && capLink.captured.startsWith('#5371 is green'),
    'captured ' + JSON.stringify(capLink.captured),
  );

  // THE 2026-10-15 CHANGE, pinned both ways. A wrong line must still be answered — and it must
  // NEVER be answered with {decision:"block"}, because a block makes the app auto-continue and the
  // suggestion gate skips an "auto_continuation" turn by name. Restoring the block to "make it
  // stick" is precisely what these two catch.
  const warned = decide('**Next step:** ready — “merge <PR> when green”', { sessionId: 'warned' });
  check(
    'a wrong line is answered by a WARNING, never a block',
    warned.blocked && warned.decision === undefined,
    'decision ' + JSON.stringify(warned.decision),
  );
  // THE 2026-11-19 CHANGE: a Stop hook's systemMessage is printed on HIS screen ("Stop says: ...")
  // and never reaches the model. The verdict must go to the next turn's file instead.
  check(
    'a warning prints NOTHING he sees (no systemMessage)',
    warned.systemMessage === undefined,
    'systemMessage ' + JSON.stringify(warned.systemMessage),
  );
  const verdictFile = path.join(HOME_T, '.claude', 'state', 'next-step-verdict', 'warned.txt');
  check(
    'a warning leaves its verdict for the next turn',
    fs.existsSync(verdictFile) && fs.readFileSync(verdictFile, 'utf8').length > 0,
    'no file at ' + verdictFile,
  );
  check(
    'a warned line is NOT captured, so a placeholder never becomes his ghost text',
    warned.captured === null,
    'captured ' + JSON.stringify(warned.captured),
  );

  // Clause 8, beyond the table: a stale target never reaches the bar, the continuation pass makes no
  // live read at all, and a fixture with nothing in it (every read failed) says nothing.
  const staleCap = decide('**Next step:** it is green — “merge 6099 when green”', { sessionId: 'stalecap' });
  check(
    'a stale target is warned AND not captured, so it never becomes his ghost text',
    staleCap.blocked && staleCap.captured === null,
    'blocked ' + staleCap.blocked + ', captured ' + JSON.stringify(staleCap.captured),
  );
  const staleCont = decide('**Next step:** it is green — “merge 6099 when green”', { sessionId: 'stalecont', stopHookActive: true });
  check('the continuation pass makes no live read and warns nothing', !staleCont.blocked, 'it warned on the continuation pass');
  const blind = decide('**Next step:** it is pushed — “merge 6101 and retire _wt-gone-already”', { sessionId: 'blind', live: {} });
  check('when every live read fails, clause 8 fails open', !blind.blocked, 'it warned with nothing read: ' + blind.reason.slice(0, 160));

  // stop_hook_active is the infinite-loop guard: the continuation pass must never block again,
  // however wrong the reply still is.
  const cont = decide('no line here at all', { sessionId: 'cont', stopHookActive: true });
  check('stop_hook_active disarms the block', !cont.blocked, 'it blocked on the continuation pass');
  check(
    'stop_hook_active still captures, empty and meaningfully so',
    cont.captured === '',
    'captured ' + JSON.stringify(cont.captured),
  );

  // A tool-only turn has no text to judge: it must fail OPEN, never block.
  const toolOnly = decide('', {
    sessionId: 'toolonly',
    entries: [{ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Bash', input: {} }] } }],
  });
  check('a tool-only turn is left alone', !toolOnly.blocked, 'it blocked a turn that said nothing');

  // A subagent's reply is not the session's reply.
  const sidechain = decide('', {
    sessionId: 'side',
    entries: [
      { type: 'assistant', isSidechain: true, message: { content: [{ type: 'text', text: 'no line in here' }] } },
      { type: 'assistant', message: { content: [{ type: 'text', text: GOOD }] } },
    ],
  });
  check(
    'a sidechain entry is skipped and the real reply is read',
    !sidechain.blocked,
    'it blocked although the last main-assistant reply carried the line',
  );

  // CLAUSE 7 - the turn box. A reply whose quoted words never reach a wrap_up button leaves his
  // input box empty, which since the 2026-10-13 app update is the ONLY surface those words have.
  const asst = (blocks) => ({ type: 'assistant', message: { content: blocks } });
  const userMsg = { type: 'user', message: { content: 'do the thing' } };
  const planUse = { type: 'tool_use', name: 'mcp__ccd_turn__update_plan', input: { items: [] } };
  const editUse = { type: 'tool_use', name: 'Write', input: { file_path: 'x' } };
  const wrapUse = (actions) => ({
    type: 'tool_use',
    name: 'mcp__ccd_turn__wrap_up',
    input: { recap: 'it is pushed', ...(actions ? { ask: 'merge it?', actions } : {}) },
  });

  const noBox = decide('', {
    sessionId: 'nobox',
    entries: [userMsg, asst([planUse]), asst([{ type: 'text', text: GOOD }])],
  });
  check(
    'a task-list turn that never called wrap_up is warned',
    noBox.blocked && noBox.reason.includes('without mcp__ccd_turn__wrap_up'),
    'reason: ' + noBox.reason.slice(0, 160),
  );
  check(
    'a box miss still captures the line, because the line itself is good',
    noBox.captured !== null && noBox.captured.includes('merge 5371 when green'),
    'captured ' + JSON.stringify(noBox.captured),
  );

  const recapOnly = decide('', {
    sessionId: 'recaponly',
    entries: [userMsg, asst([editUse, wrapUse(null)]), asst([{ type: 'text', text: GOOD }])],
  });
  check(
    'a recap with no actions is warned',
    recapOnly.blocked && recapOnly.reason.includes('no actions at all'),
    'reason: ' + recapOnly.reason.slice(0, 160),
  );

  const wrongWords = decide('', {
    sessionId: 'wrongwords',
    entries: [
      userMsg,
      asst([editUse, wrapUse([{ label: 'Not now', message: 'park it for tomorrow' }])]),
      asst([{ type: 'text', text: GOOD }]),
    ],
  });
  check(
    'a button that sends other words is warned',
    wrongWords.blocked && wrongWords.reason.includes('none of its 1 action'),
    'reason: ' + wrongWords.reason.slice(0, 160),
  );

  const carried = decide('', {
    sessionId: 'carried',
    entries: [
      userMsg,
      asst([editUse, wrapUse([{ label: 'Merge it', message: 'merge 5371 when green' }, { action: 'commit' }])]),
      asst([{ type: 'text', text: GOOD }]),
    ],
  });
  check(
    'a button carrying the quoted words verbatim is left alone',
    !carried.blocked,
    'it warned although the words reached a button: ' + carried.reason.slice(0, 160),
  );

  const labelOnly = decide('', {
    sessionId: 'labelonly',
    entries: [userMsg, asst([editUse, wrapUse([{ label: 'Merge it' }])]), asst([{ type: 'text', text: GOOD }])],
  });
  check(
    'a reply button with only a label (the app refuses a message field) is left alone',
    !labelOnly.blocked,
    'it warned a label-only reply button: ' + labelOnly.reason.slice(0, 160),
  );
  check(
    'the warning never asks for the message field the app refuses',
    recapOnly.reason.includes('no message field') && !/message: "/.test(recapOnly.reason),
    'reason: ' + recapOnly.reason.slice(0, 400),
  );

  const readOnly = decide('', {
    sessionId: 'readonly',
    entries: [userMsg, asst([{ type: 'tool_use', name: 'Bash', input: {} }]), asst([{ type: 'text', text: GOOD }])],
  });
  check(
    'a read-only turn is never asked for a box',
    !readOnly.blocked,
    'it warned a turn that only looked at things: ' + readOnly.reason.slice(0, 160),
  );

  const priorTurn = decide('', {
    sessionId: 'priorturn',
    entries: [
      userMsg,
      asst([editUse, wrapUse([{ label: 'Merge it', message: 'merge 5371 when green' }])]),
      asst([{ type: 'text', text: GOOD }]),
      { type: 'user', message: { content: 'and now this' } },
      asst([{ type: 'text', text: GOOD }]),
    ],
  });
  check(
    'a wrap_up from the PREVIOUS turn does not count for this one',
    !priorTurn.blocked,
    'it read across the turn boundary: ' + priorTurn.reason.slice(0, 160),
  );

  // 🔴 AND ON THE OLD APP BUILD THERE IS NO TURN BOX TO ASK FOR. He put `Claude_2.31226.1.0_x64`
  // back on 2026-10-15; it mounts no `mcp__ccd_turn__*` pair, so the ghost text is back and this
  // clause must say NOTHING. A warning is deliberately not captured, so warning here would empty
  // the very box the clause exists to fill - on every turn that edits a file.
  const noTurnBox = decide('', {
    sessionId: 'noturnbox',
    entries: [userMsg, asst([editUse]), asst([{ type: 'text', text: GOOD }])],
  });
  check(
    'a session whose app mounts no turn box is never asked for a box',
    !noTurnBox.blocked,
    'it warned a session that has no wrap_up tool at all: ' + noTurnBox.reason.slice(0, 160),
  );
  check(
    'and its line is still captured, so the ghost text has the words',
    noTurnBox.captured !== null && noTurnBox.captured.includes('merge 5371 when green'),
    'captured ' + JSON.stringify(noTurnBox.captured),
  );

  // The owner's live capture directory must be untouched by a selftest run.
  const LIVE_DIR = path.join(process.env.USERPROFILE || os.homedir(), '.claude', '.next-step');
  check(
    'the live capture directory gained no selftest file',
    !fs.existsSync(path.join(LIVE_DIR, 'cap.txt')) && !fs.existsSync(path.join(LIVE_DIR, 'cont.txt')),
    'a selftest session id reached ' + LIVE_DIR,
  );

  try {
    fs.rmSync(TMP, { recursive: true, force: true });
  } catch {}

  console.log('\n' + ran + ' cases, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
}

try {
  const input = JSON.parse(fs.readFileSync(0, 'utf8').replace(/^﻿/, ''));
  const sessionId = input?.session_id;
  const transcript = input?.transcript_path;
  if (sessionId && transcript && fs.existsSync(transcript)) {
    const jsonl = tail(transcript);
    const text = lastAssistantText(jsonl);
    const step = extractNextStep(text);

    // Only a reply that actually SAID something can be missing its line - and only a line
    // that EXISTS can be wrong. One shot for both: never on the continuation pass.
    //
    // A repeat is checked BEFORE content, because only the first line is ever read: a second
    // "Next step:" line is both a rule violation on its own (one line, never repeated) and the
    // hole a placeholder slipped through on 2026-09-29.
    let reason;
    // A box miss is the one verdict where the LINE is fine - only the surface it has to reach is
    // missing - so it still captures (see the write below).
    let boxMiss = false;
    if (!step) {
      reason = NUDGE;
    } else if (countNextSteps(text) > 1) {
      reason = [
        'Your reply has more than one "**Next step:**" line. The rule is exactly one, at the very top, NEVER repeated at the bottom. Only the first line is ever read for the input box, so a second line escapes every content check - that is how a placeholder reached his box on 2026-09-29.',
        '',
        'Keep ONLY the opening line and delete every later "Next step:" line. ' + DO_NOT_REDO,
      ].join('\n');
    } else {
      reason = contentViolation(step, text);
      boxMiss = reason === EMPTY_BOX; // the line is harmless and true: the bar shows it, not an old one
      // Clause 8 reads the network, so it runs only when every cheap check passed, and never on the
      // continuation pass (which is never warned anyway).
      if (!reason && input?.stop_hook_active !== true) {
        try {
          reason = staleTargetViolation(step, input?.cwd) || null;
        } catch {
          reason = null;
        }
      }
      if (!reason) {
        const miss = boxViolation(step, jsonl);
        if (miss) {
          reason = miss;
          boxMiss = true;
        }
      }
    }
    // WARN, NEVER BLOCK - see the head of this file - and NEVER ON HIS SCREEN (owner, 2026-11-19,
    // "fix this"). A Stop hook's `systemMessage` is shown to the USER, not the model: from
    // 2026-10-15 to 2026-11-19 every verdict landed in his chat as "Stop says: Your reply is
    // missing its opening line..." and the model never read it, so he copied it back by hand
    // (twice in one afternoon, in two sessions). The verdict is now LEFT for the next turn in
    // VERDICT_DIR/<session>.txt; task-rules-reminder.mjs (UserPromptSubmit) hands it to the model
    // as additionalContext and deletes it. Nothing is printed that Claude Code shows him.
    // `nextStepVerdict` is inert to Claude Code (an unknown key is ignored) and is the field
    // the selftest reads to tell a warned verdict from a clean one.
    let warned = false;
    if (reason && text && input?.stop_hook_active !== true) {
      try {
        fs.mkdirSync(VERDICT_DIR, { recursive: true });
        fs.writeFileSync(path.join(VERDICT_DIR, `${String(sessionId).replace(/[^\w.-]/g, '')}.txt`), reason, 'utf8');
      } catch {}
      process.stdout.write(JSON.stringify({ nextStepVerdict: 'warn', reason }));
      warned = true;
    }

    // A WARNED line is NEVER captured, and that is deliberate - it is the box's last guard, not a
    // leftover of the blocking era. Every content check exists to keep one specific string out of
    // his input box: a placeholder he would send unfilled (he did, 2026-09-17), a money move, a
    // bare "merge it" that reaches the wrong session, a closing word, a re-check. Writing the bad
    // line anyway would hand him exactly that as ghost text. So the file is left untouched and the
    // bar keeps its last GOOD line, which is never one of those strings.
    //
    // An empty file is meaningful and different from a missing one: it means the reply carried no
    // next step, and the bar prints nothing.
    if (!warned || boxMiss) {
      fs.mkdirSync(DIR, { recursive: true });
      fs.writeFileSync(path.join(DIR, `${sessionId}.txt`), step, 'utf8');
      try {
        prune();
      } catch {}
    }
  }
} catch {}
process.exit(0);
