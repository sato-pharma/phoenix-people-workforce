---
paths:
  - "src/lib/support-bot/{outage,outreach,outreach-store,report,report-admin,cost,watch,guides-joiner,resend,resend-store}.ts"
  - "src/components/support-bot/support-bot-report.tsx"
  - "app/api/cron/phoenix-support-watch/**"
  - "app/api/admin/support-bot/report/**"
  - "tests/support-bot-{outreach,resend}*"
  - "supabase/migrations/*phoenix_support_bot_phase_3*"
  - "supabase/migrations/*support_bot_resend_lost_reply*"
---

# Module memory — Phoenix Support — what the bot starts itself (outage notice, reminders, new-joiner pages, weekly report, AI cost)

**Scope:** Phase 3 of Phoenix Support: the outage notice the owner sends on one tap, the reminder for a returned request, the three pages for a new joiner, the weekly report, the AI cost meter and its off-switch, the Report tab and the watch job behind all of it.

This file is loaded because this session opened a file of this module (or the module-memory hook matched the work to it). **It binds exactly like AGENTS.md.** First the module's rules, then every memory note filed under it: each note line is the cue, and the whole note is `.claude/cloud-context/memory-mirror/<name>.md` (identical to the laptop memory folder). **Before acting on a line that bears on your change, open its note.**

**Keeping it current:** a rule or fact you learn while working in this module goes into **Rules** below, in the same PR as the work. If a rule changed, EDIT its line — never add a second line that contradicts it. The notes block is generated (`node scripts/module-memory/build.mjs`); a new note reaches it through the fold, which runs three times a day — 09:00, 15:00 and 21:00 Cairo (docs/module-memory.md).

🔴 **A RULE BULLET OVER 1,200 BYTES MUST NAME ITS `docs/` ACCOUNT, or the required `validate` job goes RED** — `tests/agents-long-hooks-cite-docs.test.ts` measures every line starting `- ` inside the Rules block below, and this module file can sit far under its size cap while one bullet is over this limit. **Relocate FIRST, trim second:** write the evidence into a `docs/` file, then cut the bullet to the cue plus that pointer. Trimming first destroys the account while reading as a tidy-up. 🔴 **AND CITING docs/ IS NOT ENOUGH — the same test caps HOW MANY bullets may be over 1,200 at a tenth of all of them, which has about ONE bullet of slack**, so a long bullet reddens `validate` with its pointer in place (2026-10-04: 26 of 263 against a limit of 26.3). The fix is to shorten YOUR OWN long bullet, never to delete anyone's rule.

🔴 **PUT THE OPERATIVE CLAIM IN THE BULLET'S FIRST `**bold**` SPAN.** A session that never opens this file sees only that one span: `ruleHeadlines()` in `.claude/hooks/module-memory-injector.mjs` takes the FIRST `**…**` match per bullet (`/\*\*(.+?)\*\*/`) and nothing else, so a boundary, an exception or a date written in a later bold clause of the same bullet does not travel. A first span that states an absolute the rest of the bullet then qualifies is the worst case — it is read as the whole rule. 🔴 **Those spans are also the only thing that grows the pointer, which `tests/module-memory.test.ts` caps at 4,000 bytes (hard cliff 4,500) — a module that passes it is SPLIT, never trimmed** (`phoenix-crm` → `phoenix-crm-approvals`, 2026-10-03).

<!-- module-memory:rules:begin — hand-written; add this module's rules here -->
## Rules

- 🔒 **Nothing about an outage reaches an employee without the Super Admin's own tap — the watch only PROPOSES, and the stand-in decides neither an outage notice nor the AI switch** (his answer of 6 Dec 2026: the stand-in does employees' chats and nothing else). `console.ts` asks the role on every `x:<action>:<uuid>` tap and refuses the stand-in in words; `/api/admin/support-bot/report` asks `supportDeskForbidden` first. Pinned by `tests/support-bot-owner-desk.test.ts` and `tests/support-bot-routes.test.ts`.
- 🔴 **A failing screen is three DIFFERENT people inside 30 minutes, read through the System Audit's noise filter — one person failing ten times is one person** (`supportFailingScreens`, `outage.ts`; the numbers are in `rules.ts`). Measured on production before it was chosen: of 312 windows with an error in 30 days, four reached three people. Never lower it without measuring again.
- 🔒 **Every message the bot starts is CLAIMED by its key before it is sent (`claimSupportOutreach`, `outreach-store.ts`), so nobody is told the same thing twice.** The key is unique in the database. A claim that was never finished, or a send Telegram refused, is not sent again.
- 🔒 **The bot writes first only between 09:00 and 17:00 Cairo, never on a Friday, and only to somebody who confirmed who they are and may still be served** (`supportOutreachAllowedAt`, `loadSupportPerson`). Each person is looked at once a day, in an hour of their own (`supportOutreachHourOf`).
- 🔴 **A returned request is reminded ONCE, after it has been seen waiting a full day, in a fixed text that never says who returned it, why, or an amount** (his answer of 6 Dec 2026: "After 1 day, once"). The app keeps no "returned at" time, so the day is counted from first sight; a list that could not be read forgets nothing.
- 🔒 **A new joiner's page is a guide page: one he has not approved is sent to nobody.** The pass sends the next page he did approve and comes back for the other (`guides-joiner.ts`, one a day, each once).
- 🔒 **The AI usage table holds no person, no chat and no text, and a model with no published price is shown in tokens alone, never as zero dollars.** Never add a guessed price to `SUPPORT_AI_PRICES` (`cost.ts`); each entry names where it was read.
- 🔴 **Switched off means NO AI reading of any kind, and the bot keeps working** (his answer of 6 Dec 2026: "The AI only"). Each of the four paid readings asks `supportAiIsOff` inside the same gate as its ceiling (`consumeSupportAiRead`, `picture-reader.ts`, `voice.ts`); a new paid reading must ask it too, and record itself with `recordSupportAiUse`. A switch that cannot be read keeps its last position, and with none known reads as on.
- 🔴 **A part of the report that could not be read is `null` and the screen says so — never a zero**, in the weekly message and on the Report tab alike (`report.ts`, `report-admin.ts`). The tab hands a browser no HR ID and no Telegram number.
- 🔴 **A reply Telegram did not take is kept as it was offered and sent again by the watch for ONE HOUR — the bot’s replies and the typed ones — never written again, never twice, never out of order** (owner, 8 Dec 2026: "make Phoenix Support send a lost reply again later"; his answers "1 hour" and "Both"). Only a failure the sender marks `mayPass` is kept (`supportResendPlan`, `rules.ts`): the rendered text and its buttons, in `resend_payload`, emptied when it arrives or is given up. `resend.ts` runs on EVERY fire, before the hour is claimed. It claims by the count of tries (`resend-store.ts`), holds a ticket’s later messages behind one still owed, and stops after three Telegram again did not take. It gives up at the hour, once the conversation went on without it (`supportResendVerdict`), for a guide page no longer approved or a person no longer served. The notice says "keeps trying, do not send it again". Not built, his to ask for: the messages the bot starts itself, a reply with no ticket, a note to him when one arrives late. Pinned by `tests/support-bot-resend.test.ts`. Account: `docs/phoenix-support.md`, "A lost reply is sent again later".
- 🔴 **A lost reply that is given up with the person left without it is told to the desk ONCE, in one note a fire that never carries the words of the reply — and a give-up because the conversation went on is told to nobody** (owner, 8 Dec 2026: "make Phoenix Support tell me when a lost reply is given up"). Told: its hour passed, a refusal that will not clear, a person no longer served, a guide page no longer approved, an unreadable message. The note names the ticket, the person, what was lost and why (`supportGivenUpNotice`, `rules.ts`); who and where are the hand-over's own answers (`supportAlertChannels`: own chat, bell and phone; the bell alone at night; never email, notice `support_bot_reply_given_up`). Only the fire whose own statement ended the message tells (`endOwedSupportMessage` answers true). Pinned by `tests/support-bot-resend.test.ts`, group 8. Account: `docs/phoenix-support.md`, "He is told when one is given up".
- 🔴 **The watch fires on :07, :17, :29 and :47 — never :57, which at 09:57 belongs to the approval nudge alone.** Its schedule is written in `scripts/cronjob-sync.mjs`, `job-schedule.ts` and `docs/observability.md`, and `tests/support-bot-outreach.test.ts` holds the three to one value. The hour's work is claimed in `watch_state` before it starts.

His other two answers of 6 Dec 2026: an outage notice goes to "Those who hit it", and the weekly report is "Sunday 10:00" Cairo. Account of every rule here: `docs/phoenix-support.md`, "Phase 3 as built".
<!-- module-memory:rules:end -->

<!-- module-memory:notes:begin — generated by scripts/module-memory/build.mjs; do not edit -->
## Memory notes (0)

_No notes filed under this module yet._
<!-- module-memory:notes:end -->
