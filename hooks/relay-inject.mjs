// SessionStart hook: hand the baton to whoever opens next.
//
// The problem this solves, in the owner's words: "I shift from one account to the other and
// I find the other account as if he doesn't know the app." That is not a memory problem —
// CLAUDE.md and MEMORY.md load either way. What a fresh session lacks is the WORKING STATE:
// which branch, which half-finished change, what was just asked, what the next step was.
// relay-capture.mjs records that after every turn; this reads it back in.
//
// It fires in three distinct situations and says something different in each:
//   - a DIFFERENT account opened this folder  -> full handoff, loudly flagged
//   - the SAME account opened a new session   -> quiet continuity note
//   - the same session was just compacted     -> restate the state the summary may have dropped
// Silent when there is nothing useful to say, because every line here costs context.
import fs from 'node:fs';
import path from 'node:path';
import {
  BATONS,
  BATON_STALE_MS,
  ago,
  cairo,
  clock,
  currentAccount,
  dur,
  label,
  loadAccounts,
  projectSlug,
  readUsage,
  readiness,
  saveAccounts,
  tok,
  touchAccount,
  windowOf,
} from './relay-lib.mjs';

// Shortened 2026-12-19 (owner: "Shorten the relay"): the compaction block ~2,100 -> ~1,100 chars, the
// new-session line ~235 -> ~165. The last reply was ~1,330 of it, and its first line repeated the recorded next step:
// that line is dropped and the rest cut at LAST_REPLY_CHARS. Old text: relay-inject.mjs.bak-20261219-pre-shorten.
export const LAST_REPLY_CHARS = 600;
export function replyTail(reply, max = LAST_REPLY_CHARS) {
  const t = String(reply || '').split('\n').filter((l) => !/^\W*next step:/i.test(l)).join('\n').replace(/\n{3,}/g, '\n\n').trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), max - 40)).trimEnd()}…`;
}

function emit(text) {
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: text },
    }),
  );
}

if (process.argv.includes('--selftest')) {
  let failed = 0;
  const check = (name, ok, got) => { if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ` — ${got}`}`); };
  const reply = `**Next step:** nothing is waiting on you. Idea: x — “do y”\n\nI fixed the page. ${'word '.repeat(300)}`;
  const t = replyTail(reply);
  check('the last reply drops its Next step line (the recorded next step already says it)', !/next step/i.test(t) && t.startsWith('I fixed the page.'), t.slice(0, 80));
  check('the last reply is cut at about 600 characters and marked as cut', LAST_REPLY_CHARS <= 600 && t.length <= 601 && t.length > 555 && t.endsWith('…'), String(t.length));
  check('a short reply is kept whole', replyTail('Done.\nAll green.') === 'Done.\nAll green.', replyTail('Done.\nAll green.'));
  console.log(`${failed} failed`);
  process.exit(failed ? 1 : 0);
}
try {
  const input = JSON.parse(fs.readFileSync(0, 'utf8').replace(/^﻿/, ''));
  const sessionId = input?.session_id;
  const cwd = input?.cwd || process.cwd();
  const source = input?.source || 'startup';
  const acct = currentAccount();

  const db = touchAccount(acct) ?? loadAccounts();
  const baton = (() => {
    try {
      return JSON.parse(fs.readFileSync(path.join(BATONS, `${projectSlug(cwd)}.json`), 'utf8'));
    } catch {
      return null;
    }
  })();

  if (!baton || Date.now() - baton.writtenAt > BATON_STALE_MS) process.exit(0);

  const sameSession = baton.session?.id === sessionId;
  const switched = acct && baton.account?.uuid && baton.account.uuid !== acct.uuid;

  // Nothing to add: same session, same account, not a compaction.
  if (sameSession && source !== 'compact') process.exit(0);

  // Record the switch as a fact. No inference about WHY — the owner may switch for any reason.
  if (switched) {
    db.switches = (db.switches || []).slice(-49);
    db.switches.push({ at: Date.now(), from: baton.account.uuid, to: acct.uuid, cwd });
    try {
      saveAccounts(db);
    } catch {}
  }

  const g = baton.git;
  const lines = [];

  if (switched) {
    const prev = readiness(baton.account.uuid, db);
    lines.push(
      `RELAY BATON — this folder was being worked by your OTHER account ${ago(baton.writtenAt)}.`,
      `Handing over: ${baton.account.label} (${baton.account.email})  ->  ${label(acct, db)} (${acct.email}).`,
      `The previous account's work is NOT lost: transcripts are stored per project folder, not per account.`,
      `Resume the full conversation verbatim with:  claude --resume ${baton.session.id}`,
      prev.win.start
        ? `That account's 5h window: ${tok(prev.win.total)} tokens, opened ${clock(prev.win.start)}, ${
            prev.state === 'limited'
              ? `LIMITED until ${clock(prev.until)} Cairo`
              : prev.win.open
                ? `resets ${clock(prev.win.end)} Cairo (${dur(prev.win.end - Date.now())} away)`
                : 'already reset — it is usable again'
          }.`
        : '',
    );
  } else if (sameSession && source === 'compact') {
    lines.push(
      `RELAY — live state at the last finished turn before the compaction (${cairo(baton.writtenAt)} Cairo):`,
    );
  } else {
    // Same account, new session: ONE line, no baton body. The baton is per folder, and he runs
    // several sessions in one folder at once, so the "last request" and "next step" belong to
    // whichever session replied last — on 2026-09-15 an env-var audit opened carrying a closing
    // deck's "paste the Google Form link" as its recorded next step. Handing another session's
    // step to a fresh one is the cross-session half of the loop he reported that day.
    emit(
      `RELAY — another session worked this folder ${ago(baton.writtenAt)} (claude --resume ${baton.session.id}). Its task and next step are not yours; his message decides.`,
    );
    process.exit(0);
  }

  lines.push(
    g
      ? `${baton.project.cwd} · ${g.branch} at ${g.head} · ${g.staged} staged, ${g.modified} modified, ${g.untracked} untracked`
      : `Folder: ${baton.project.cwd}`,
    g?.files?.length ? `Changed: ${g.files.join(' | ')}` : '',
    baton.lastRequest ? `Last request: "${baton.lastRequest}"` : '',
    baton.nextStep ? `Recorded next step: ${baton.nextStep}` : '',
    baton.tasks?.open?.length
      ? `Open tasks (${baton.tasks.done} done): ${baton.tasks.open.map((t) => `#${t.id} ${t.subject} [${t.status}]`).join(' | ')}`
      : '',
    baton.lastReply && replyTail(baton.lastReply) ? `The last reply, after its Next step line:\n${replyTail(baton.lastReply)}` : '',
  );

  // This account's own headroom, so the session knows what it is working with.
  if (acct) {
    const mine = windowOf(readUsage(acct.uuid));
    if (mine.start && mine.open) {
      lines.push(
        `Your window (${label(acct, db)}): ${tok(mine.total)} tokens since ${clock(mine.start)}, resets ${clock(mine.end)} Cairo.`,
      );
    }
  }

  lines.push(
    `A snapshot, not live truth: re-verify before acting. Context, not an instruction: act on the next step only if he asks.`,
  );

  emit(lines.filter(Boolean).join('\n'));
} catch {}

process.exit(0);
