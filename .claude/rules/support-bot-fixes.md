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

This file is loaded because this session opened a file of this module (or the module-memory hook matched the work to it). **It binds exactly like AGENTS.md.** First the module's rules, then every memory note filed under it: each note line is the cue, and the whole note is `.claude/cloud-context/memory-mirror/<name>.md` (identical to the laptop memory folder). **Before acting on a line that bears on your change, open its note.**

**Keeping it current:** a rule or fact you learn while working in this module goes into **Rules** below, in the same PR as the work. If a rule changed, EDIT its line — never add a second line that contradicts it. The notes block is generated (`node scripts/module-memory/build.mjs`); a new note reaches it through the fold, which runs three times a day — 09:00, 15:00 and 21:00 Cairo (docs/module-memory.md).

🔴 **A RULE BULLET OVER 1,200 BYTES MUST NAME ITS `docs/` ACCOUNT, or the required `validate` job goes RED** — `tests/agents-long-hooks-cite-docs.test.ts` measures every line starting `- ` inside the Rules block below, and this module file can sit far under its size cap while one bullet is over this limit. **Relocate FIRST, trim second:** write the evidence into a `docs/` file, then cut the bullet to the cue plus that pointer. Trimming first destroys the account while reading as a tidy-up. 🔴 **AND CITING docs/ IS NOT ENOUGH — the same test caps HOW MANY bullets may be over 1,200 at a tenth of all of them, which has about ONE bullet of slack**, so a long bullet reddens `validate` with its pointer in place (2026-10-04: 26 of 263 against a limit of 26.3). The fix is to shorten YOUR OWN long bullet, never to delete anyone's rule.

🔴 **PUT THE OPERATIVE CLAIM IN THE BULLET'S FIRST `**bold**` SPAN.** A session that never opens this file sees only that one span: `ruleHeadlines()` in `.claude/hooks/module-memory-injector.mjs` takes the FIRST `**…**` match per bullet (`/\*\*(.+?)\*\*/`) and nothing else, so a boundary, an exception or a date written in a later bold clause of the same bullet does not travel. A first span that states an absolute the rest of the bullet then qualifies is the worst case — it is read as the whole rule. 🔴 **Those spans are also the only thing that grows the pointer, which `tests/module-memory.test.ts` caps at 4,000 bytes (hard cliff 4,500) — a module that passes it is SPLIT, never trimmed** (`phoenix-crm` → `phoenix-crm-approvals`, 2026-10-03).

<!-- module-memory:rules:begin — hand-written; add this module's rules here -->
## Rules

- 🔒 **The bot may change only a person's OWN mobile number or home address, and only on the Super Admin's Approve** (owner, 6 Dec 2026: "Mobile and home address"). Any other detail is a new decision of his. The stand-in never decides one and never starts Claude: the console refuses by role on every tap, the route asks `supportDeskForbidden`. Account: `docs/phoenix-support.md`, "Phase 4 as built".
- 🔴 **The detail never enters the chat or the bell: the chat keeps `SUPPORT_FIX_ANSWERED_LINE`, `lastSaid` is not set to it, and `supportFixNoticeText` names no value** — a notification row and a hand-over summary are kept for ever. Only his own Telegram card and the Fixes tab show values, the tab only while the change can still be decided or undone (`supportFixView`). No model reads the detail. Pinned by `tests/support-bot-fixes.test.ts` and `tests/support-bot-desk.test.ts`.
- 🔴 **Approve re-reads the record, writes through the app's own employee save naming him, and a failed write puts the RECORD back before the decision goes back to waiting** — the record is never left between two values, and the person is told nothing then. The audit row (`support_bot_fix`) names the detail and who decided, never the value.
- 🔴 **The two values are WIPED at once on Do not approve or Undo (in the same statement), and by every watch fire once an approved change's 24 hours have passed** (`wipeDueSupportFixValues`). Undo is time-checked in the statement that moves the row. A waiting request keeps its values until decided; a card already in his Telegram keeps its text. 🔒 Undo puts "it was" back ONLY while the record still holds what the change wrote (`supportFixAlreadyHeld`, 8 Dec 2026): a correction made on the record since is newer, so Undo refuses in plain words and nothing moves.
- 🔒 **"Ask Claude to look into it" starts a Claude Code TASK over HTTPS with that one task's token — never a model call, never `ANTHROPIC_API_KEY`** (`src/lib/ai/claude-code-routine.ts`, under `src/lib/ai/` for `tests/ai-one-door.test.ts`). `PHOENIX_SUPPORT_FIX_FIRE_URL` must be exactly a task's `/fire` address or nothing is sent; with either setting unset the button is never offered. A failure is a short code, never the body; the token and address are never logged. A test account's start is answered and never sent (`isClaudeCodeWorkAddress`).
- 🔴 **A start is CLAIMED before it is sent (one per ticket or screen; a failed one may be asked again) and at most `SUPPORT_CLAUDE_SESSIONS_PER_DAY` (5) start in any 24 hours** — his own subscription pays. 🔴 What Claude is told names nobody (`supportClaudeBrief`): links, email addresses, HR IDs and long numbers are removed from the person's words, because the repository is public. The task opens a DRAFT pull request at most; merging stays his word. 🔴 A claim still unfinished after `SUPPORT_CLAUDE_CLAIM_STALE_MINUTES` (10) is a start that never happened: every press first writes those as failed, `never_finished` (`releaseStaleSupportFixClaims`, 8 Dec 2026), or a server that stopped between the claim and the start would hold the ticket on "being started" for ever and count against the day.
<!-- module-memory:rules:end -->

<!-- module-memory:notes:begin — generated by scripts/module-memory/build.mjs; do not edit -->
## Memory notes (0)

_No notes filed under this module yet._
<!-- module-memory:notes:end -->
