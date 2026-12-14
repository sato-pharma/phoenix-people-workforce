---
paths:
  - "src/lib/support-bot/{fix-rules,fix-store,fixes,fix-session,fixes-admin}.ts"
  - "src/lib/ai/claude-code-routine.ts"
  - "src/components/support-bot/support-bot-fixes.tsx"
  - "app/api/admin/support-bot/fixes/**"
  - "tests/support-bot-fixes*"
  - "supabase/migrations/*phoenix_support_bot_phase_4*"
---

# Module memory — Phoenix Support — Claude fixes (a person's own mobile number and home address, and Claude sessions from a ticket)

**Scope:** Phase 4 of Phoenix Support: a correction a person asks the bot for on their OWN mobile number or home address, shown to the Super Admin old beside new with Approve, Do not approve and Undo for 24 hours; and "Ask Claude to look into it", which starts a Claude Code session that may open a draft pull request.

Loaded because this session opened a file of this module (or the module-memory hook matched the work). **It binds exactly like AGENTS.md.** A rule or fact learned here goes into **Rules** below, in the same PR as the work; if a rule changed, EDIT its line — never add a second one that contradicts it. How it all works — the 1,200-byte bullet limit, the first-bold-span rule, the notes and the fold: `docs/module-memory.md`.

<!-- module-memory:rules:begin — hand-written; add this module's rules here -->
## Rules

- 🔒 **The bot may change only a person's OWN mobile number or home address, and only on the Super Admin's Approve** (owner, 6 Dec 2026: "Mobile and home address"). Any other detail is a new decision of his. The stand-in never decides one and never starts Claude: the console refuses by role on every tap, the route asks `supportDeskForbidden`. Account: `docs/phoenix-support.md`, "Phase 4 as built".
- 🔴 **The detail never enters the chat or the bell: the chat keeps `SUPPORT_FIX_ANSWERED_LINE`, `lastSaid` is not set to it, and `supportFixNoticeText` names no value** — a notification row and a hand-over summary are kept for ever. Only his own Telegram card and the Fixes tab show values, the tab only while the change can still be decided or undone (`supportFixView`). No model reads the detail. Pinned by `tests/support-bot-fixes.test.ts` and `tests/support-bot-desk.test.ts`.
- 🔴 **Approve re-reads the record, writes through the app's own employee save naming him, and a failed write puts the RECORD back before the decision goes back to waiting** — the record is never left between two values, and the person is told nothing then. The audit row (`support_bot_fix`) names the detail and who decided, never the value.
- 🔴 **The two values are WIPED at once on Do not approve or Undo (in the same statement), and by every watch fire once an approved change's 24 hours have passed** (`wipeDueSupportFixValues`). Undo is time-checked in the statement that moves the row. A waiting request keeps its values until decided; a card already in his Telegram keeps its text. 🔒 Undo puts "it was" back ONLY while the record still holds what the change wrote (`supportFixAlreadyHeld`, 8 Dec 2026): a correction made on the record since is newer, so Undo refuses in plain words and nothing moves.
- 🔒 **"Ask Claude to look into it" starts a Claude Code TASK over HTTPS with that one task's token — never a model call, never `ANTHROPIC_API_KEY`** (`src/lib/ai/claude-code-routine.ts`, under `src/lib/ai/` for `tests/ai-one-door.test.ts`). `PHOENIX_SUPPORT_FIX_FIRE_URL` must be exactly a task's `/fire` address or nothing is sent; with either setting unset the button is never offered. A failure is a short code, never the body; the token and address are never logged. A test account's start is answered and never sent (`isClaudeCodeWorkAddress`).
- 🔴 **A start is CLAIMED before it is sent (one per ticket or screen; a failed one may be asked again) and at most `SUPPORT_CLAUDE_SESSIONS_PER_DAY` (5) start in any 24 hours** — his own subscription pays. 🔴 What Claude is told names nobody (`supportClaudeBrief`): links, email addresses, HR IDs and long numbers are removed from the person's words, because the repository is public. The task opens a DRAFT pull request at most; merging stays his word. 🔴 A claim still unfinished after `SUPPORT_CLAUDE_CLAIM_STALE_MINUTES` (10) is a start that never happened: every press first writes those as failed, `never_finished` (`releaseStaleSupportFixClaims`, 8 Dec 2026), or a server that stopped between the claim and the start would hold the ticket on "being started" for ever and count against the day.
<!-- module-memory:rules:end -->

**Memory notes (0):** none filed under this module yet.
