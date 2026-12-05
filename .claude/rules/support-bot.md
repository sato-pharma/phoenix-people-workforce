---
paths:
  - "src/lib/support-bot/**"
  - "src/components/support-bot/**"
  - "src/components/phoenix-crm/get-help.tsx"
  - "app/**/{phoenix-support,support-bot,telegram-support}/**"
  - "tests/support-bot*"
  - "supabase/migrations/*phoenix_support_bot*"
---

# Module memory — Phoenix Support (the employees' Telegram help desk)

**Scope:** The separate Telegram support bot: its webhook, who is writing, the step-by-step validation helper, hand-overs to the owner, the Phoenix Support desk screen, the texts it sends, and the Get help button in the rep's app.

This file is loaded because this session opened a file of this module (or the module-memory hook matched the work to it). **It binds exactly like AGENTS.md.** First the module's rules, then every memory note filed under it: each note line is the cue, and the whole note is `.claude/cloud-context/memory-mirror/<name>.md` (identical to the laptop memory folder). **Before acting on a line that bears on your change, open its note.**

**Keeping it current:** a rule or fact you learn while working in this module goes into **Rules** below, in the same PR as the work. If a rule changed, EDIT its line — never add a second line that contradicts it. The notes block is generated (`node scripts/module-memory/build.mjs`); a new note reaches it through the fold, which runs three times a day — 09:00, 15:00 and 21:00 Cairo (docs/module-memory.md).

🔴 **A RULE BULLET OVER 1,200 BYTES MUST NAME ITS `docs/` ACCOUNT, or the required `validate` job goes RED** — `tests/agents-long-hooks-cite-docs.test.ts` measures every line starting `- ` inside the Rules block below, and this module file can sit far under its size cap while one bullet is over this limit. **Relocate FIRST, trim second:** write the evidence into a `docs/` file, then cut the bullet to the cue plus that pointer. Trimming first destroys the account while reading as a tidy-up. 🔴 **AND CITING docs/ IS NOT ENOUGH — the same test caps HOW MANY bullets may be over 1,200 at a tenth of all of them, which has about ONE bullet of slack**, so a long bullet reddens `validate` with its pointer in place (2026-10-04: 26 of 263 against a limit of 26.3). The fix is to shorten YOUR OWN long bullet, never to delete anyone's rule.

🔴 **PUT THE OPERATIVE CLAIM IN THE BULLET'S FIRST `**bold**` SPAN.** A session that never opens this file sees only that one span: `ruleHeadlines()` in `.claude/hooks/module-memory-injector.mjs` takes the FIRST `**…**` match per bullet (`/\*\*(.+?)\*\*/`) and nothing else, so a boundary, an exception or a date written in a later bold clause of the same bullet does not travel. A first span that states an absolute the rest of the bullet then qualifies is the worst case — it is read as the whole rule. 🔴 **Those spans are also the only thing that grows the pointer, which `tests/module-memory.test.ts` caps at 4,000 bytes (hard cliff 4,500) — a module that passes it is SPLIT, never trimmed** (`phoenix-crm` → `phoenix-crm-approvals`, 2026-10-03).

<!-- module-memory:rules:begin — hand-written; add this module's rules here -->
## Rules

- 🔒 **Phoenix Support is a SECOND Telegram bot with its own key — it never reads `TELEGRAM_BOT_TOKEN`, never edits `src/lib/notifications/telegram.ts`, and `src/lib/support-bot/telegram-api.ts` is its only door to Telegram** (owner, 5 Dec 2026: "I want a separate Telegram channel rather than the notification channel"). The key is `TELEGRAM_SUPPORT_BOT_TOKEN`, set by him in Railway and never typed into a chat. `tests/unified-notifications.test.ts` names that one file as the single exception to "modules must not call Telegram directly" and still refuses it the notification bot's key. Account: `docs/phoenix-support.md`.
- 🔴 **The webhook fails CLOSED — no support key, no secret or a wrong header answers 500 or 403 before one byte of the update is read, in every environment.** `supportWebhookVerdict` (`webhook-auth.ts`). The secret is `TELEGRAM_SUPPORT_WEBHOOK_SECRET`, else a hash of `NOTIFICATION_WEBHOOK_SECRET` under this bot's own label, so the two bots never share one secret token. Pinned by `tests/support-bot-webhook.test.ts`.
- 🔒 **Who is writing is decided ONLY by a link Phoenix itself made (Get help, or "Confirm in Phoenix") or by exactly ONE connected notification link on that Telegram — never by an HR ID, a name or anything the person types.** A Telegram with two notification links and a stranger both get the Confirm in Phoenix button. `telegram_connections` is read, never written. A dev-header caller, a test account and a seat view get no link (`supportLinkCaller`). The emailed six-digit code is Phase 2 and is not built.
- 🔴 **Nothing is answered about a person unless the account behind the chat is active, is not a test account and has not left** — `loadSupportPerson` returns null for each, and the desk loads the person again on every message, so a login switched off mid-chat stops being served.
- 🔴 **A group is never identified: `isPrivate` is true only when Telegram says "private" AND the chat's number equals the sender's** (`telegram-update.ts`). In a group the chat's number is the group's, and every member would speak as whoever linked it.
- 🔒 **The model only LABELS a message (which topic, confident or not) — it never writes a word the person reads, and it is shown no HR ID, no name, no customer and none of the details the bot asked for.** Every reply is a fixed text from `wording.ts`; a not-confident reading shows buttons; unclear twice goes to the owner. That is his "100% accurate": the bot never guesses. The call goes through the one AI door (`createOpenAiResponseText`), and the bot reads no CRM data of its own.
- 🔴 **A hand-over is SAVED before the person is told, and "passed to the HR Manager" is sent only after the save succeeded** — a failure says so honestly (`handleSupportBotFailure`) and never claims a hand-over that did not happen. A re-delivered Telegram update is taken in once (`claimSupportUpdate`).
- 🔒 **Every text the bot sends exists in Arabic AND English with the same blanks, and none may name distance, GPS, metres, tracking, a flag, a reviewer, a deduction or a penalty** — the rep's-app golden rule reaches the bot. `supportWordingViolations` checks the owner's own edits too: an edit that fails is never sent, the built-in text is. A secret word (password, code) is allowed only on a line that says "never". Pinned by `tests/support-bot-rules.test.ts`.
- 🔒 **The Phoenix Support desk is the Super Admin's alone, by ROLE — `canManageSupportBot` runs at the top of every `/api/admin/support-bot/*` handler and of the page, before anything is read.** Its registry rows carry `permission: null, guard: "domain-helper"` on purpose: there is no permission to grant, so no grant can open it. `tests/support-bot-routes.test.ts` sweeps every role against every route.
- 🔒 **The "Get help" dial is OFF by default and anything unreadable reads as OFF — it decides only where Phoenix ADVERTISES the bot (off → one district manager's team → every rep); it is a dial, never a lock.** Somebody outside it who finds the bot is still answered once identified. Only the portal's List module page computes it (`supportHelpButtonFor`); a failed read shows the button to nobody and is not remembered.
- 🔒 **"Get help" is a way out, never a step: nothing waits on it, nothing is saved by it, and it sends only the six fields the screen already showed** (`parseSupportHelpContext`). It is the one address outside `/api/phoenix-crm` a rep's screen may name — `tests/phoenix-crm-boundary.test.ts` holds that single exception and counts it. A second button, or the button on another screen, is his decision.
- 🔴 **His alerts go through the notification system — in-app, the notification bot and push, NEVER email — inside `afterResponse`, once per hand-over; a follow-up alerts him at most once in 30 minutes.** Module `support_requests`, events `support_bot_handover` and `support_bot_follow_up`, one notice per active Super Admin.
- 🔴 **An actor's HR ID written to a `support_bot_*` row goes through `hrIdForStorage`** — the access context holds the lower-case comparison key, and the first run of the routes test caught `b-10` being stored for `B-10`.
- 🔴 **A new support route is listed in THREE places or the required checks go red: `access-registry.ts`, `src/lib/system-audit/api-page-map.ts`, and the regenerated `scripts/phoenix-inspect/generated/side-effect-routes.json`** — plus `proxy.ts` for an address an outside service POSTs to with no Origin. A uuid is checked with `isUuid` from `@/lib/http/uuid`, never a pattern of the module's own.
- 🔴 **Chats are kept and nothing prunes them yet — `phx_prune_retention()` is the owner's function and Phase 1 does not touch it.** The seven `support_bot_*` tables are service-role only (RLS on, no browser grant). Whether chats join the prune at 12 months is his answer to give.
- 🔒 **Four phases, each ONE PR and one deployment, the next only on his word: 1 the validation helper (built), 2 everything else employees ask plus the emailed code, 3 reaching out and learning, 4 Claude fixes.** Never build ahead of the phase he opened. Account: `docs/phoenix-support.md`.
<!-- module-memory:rules:end -->

<!-- module-memory:notes:begin — generated by scripts/module-memory/build.mjs; do not edit -->
## Memory notes (0)

_No notes filed under this module yet._
<!-- module-memory:notes:end -->
