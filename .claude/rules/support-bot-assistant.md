---
paths:
  - "src/lib/support-bot/assistant*.ts"
  - "tests/support-bot-assistant*"
  - "supabase/migrations/*support_bot_ai_usage_assistant_purpose*"
---

# Module memory — Phoenix Support — the assistant (Claude walks a rep through a validation, and answers a manager about the closing)

**Scope:** The conversation Claude writes inside Phoenix Support: a validation walk step by step with links from the rep's own List, and a manager's question about his own published closing; what it is handed, the checks before a reply is sent, and how it hands over.

This file is loaded because this session opened a file of this module (or the module-memory hook matched the work to it). **It binds exactly like AGENTS.md.** First the module's rules, then every memory note filed under it: each note line is the cue, and the whole note is `.claude/cloud-context/memory-mirror/<name>.md` (identical to the laptop memory folder). **Before acting on a line that bears on your change, open its note.**

**Keeping it current:** a rule or fact you learn while working in this module goes into **Rules** below, in the same PR as the work. If a rule changed, EDIT its line — never add a second line that contradicts it. The notes block is generated (`node scripts/module-memory/build.mjs`); a new note reaches it through the fold, which runs three times a day — 09:00, 15:00 and 21:00 Cairo (docs/module-memory.md).

🔴 **A RULE BULLET OVER 1,200 BYTES MUST NAME ITS `docs/` ACCOUNT, or the required `validate` job goes RED** — `tests/agents-long-hooks-cite-docs.test.ts` measures every line starting `- ` inside the Rules block below, and this module file can sit far under its size cap while one bullet is over this limit. **Relocate FIRST, trim second:** write the evidence into a `docs/` file, then cut the bullet to the cue plus that pointer. Trimming first destroys the account while reading as a tidy-up. 🔴 **AND CITING docs/ IS NOT ENOUGH — the same test caps HOW MANY bullets may be over 1,200 at a tenth of all of them, which has about ONE bullet of slack**, so a long bullet reddens `validate` with its pointer in place (2026-10-04: 26 of 263 against a limit of 26.3). The fix is to shorten YOUR OWN long bullet, never to delete anyone's rule.

🔴 **PUT THE OPERATIVE CLAIM IN THE BULLET'S FIRST `**bold**` SPAN.** A session that never opens this file sees only that one span: `ruleHeadlines()` in `.claude/hooks/module-memory-injector.mjs` takes the FIRST `**…**` match per bullet (`/\*\*(.+?)\*\*/`) and nothing else, so a boundary, an exception or a date written in a later bold clause of the same bullet does not travel. A first span that states an absolute the rest of the bullet then qualifies is the worst case — it is read as the whole rule. 🔴 **Those spans are also the only thing that grows the pointer, which `tests/module-memory.test.ts` caps at 4,000 bytes (hard cliff 4,500) — a module that passes it is SPLIT, never trimmed** (`phoenix-crm` → `phoenix-crm-approvals`, 2026-10-03).

<!-- module-memory:rules:begin — hand-written; add this module's rules here -->
## Rules

- 🔒 **The assistant (owner, 9 Dec 2026): a validation message, a Get help press or a manager's closing question opens a conversation Claude writes from facts Phoenix hands it in that call, and a reply is sent only if every link is one Phoenix gave and it passes `supportForbiddenTextProblems`.** His words: "step by step, click by click, with links". Facts: the rep's OWN List as his screen shows it (`loadTerritoryList`: name, AM or PM, the List's status words, the Validate again text), the owner's validation texts, or a manager's PUBLISHED closing in his own bound (`loadPublishedClosingRowsForViewer`; a Medical Rep never). A private matter, a person, sign-in, pay, leave and requests never reach it. A hand-over is saved first, then the fixed text; no sendable reply is `assistant_no_reply`; past 14 replies the owner takes it. `claude-sonnet-5-5`, inside the 250-a-day ceiling, metered as `assistant`. Pinned by `tests/support-bot-assistant.test.ts` and the desk test. Account: `docs/phoenix-support.md`, "The assistant (9 Dec 2026)".
- 🔒 **The guide mode (owner, 9 Dec 2026, later): any other question a MEDICAL REP asks (label `how_to` or `other`, not one of the owner's saved answers) is answered by Claude from the guide pages the owner APPROVED for a rep's menu, and from nothing else.** His words: "whatever the rep asks you, you either answer him, or help him, or guide him, and the last thing, make him talk to Omar Gawish". The pages are `SUPPORT_REP_GUIDE_KEYS` in `assistant-guide.ts` passed through `liveSupportGuides`, so a page waiting for his approval is never handed over; with none live the fixed texts answer. A validation question moves to the validation walk (`start_validation`); what the pages cannot answer goes to him. No Payroll, Incentive or ROI Tracker page exists for it. Pinned by `testTheGuideModeUsesOnlyApprovedRepPages` and `testTheAssistantGuidesARepThroughAnyPage`. Account: `docs/phoenix-support.md`, "Any question a medical rep asks".
<!-- module-memory:rules:end -->

<!-- module-memory:notes:begin — generated by scripts/module-memory/build.mjs; do not edit -->
## Memory notes (0)

_No notes filed under this module yet._
<!-- module-memory:notes:end -->
