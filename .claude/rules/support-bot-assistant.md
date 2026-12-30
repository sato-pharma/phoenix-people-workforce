---
paths:
  - "src/lib/support-bot/assistant*.ts"
  - "tests/support-bot-assistant*"
  - "supabase/migrations/*support_bot_ai_usage_assistant_purpose*"
---

# Module memory — Phoenix Support — the assistant (Claude walks a rep through a validation, and answers a manager about the closing)

**Scope:** The conversation Claude writes inside Phoenix Support: a validation walk step by step with links from the rep's own List, and a manager's question about his own published closing; what it is handed, the checks before a reply is sent, and how it hands over.

Loaded because this session opened a file of this module (or the module-memory hook matched the work). **It binds exactly like AGENTS.md.** A rule or fact learned here goes into **Rules** below, in the same PR as the work; if a rule changed, EDIT its line — never add a second one that contradicts it. How it all works — the 1,200-byte bullet limit, the first-bold-span rule, the notes and the fold: `docs/module-memory.md`.

<!-- module-memory:rules:begin — hand-written; add this module's rules here -->
## Rules

- 🔒 **The assistant (owner, 9 Dec 2026): a validation message, a Get help press or a manager's closing question opens a conversation Claude writes from facts Phoenix hands it in that call, and a reply is sent only if every link is one Phoenix gave and it passes `supportForbiddenTextProblems`.** His words: "step by step, click by click, with links". Facts: the rep's OWN List as his screen shows it (`loadTerritoryList`: name, AM or PM, the List's status words, the Validate again text), the owner's validation texts, or a manager's PUBLISHED closing in his own bound (`loadPublishedClosingRowsForViewer`; a Medical Rep never). A private matter, a person, sign-in, pay, leave and requests never reach it. A hand-over is saved first, then the fixed text; no sendable reply is `assistant_no_reply`; past 14 replies the owner takes it. `claude-sonnet-5-5`, inside the 250-a-day ceiling, metered as `assistant`. Pinned by `tests/support-bot-assistant.test.ts` and the desk test. Account: `docs/phoenix-support.md`, "The assistant (9 Dec 2026)".
- 🔒 **The guide mode (owner, 9 Dec 2026, later): any other question a MEDICAL REP asks (label `how_to` or `other`, not one of the owner's saved answers) is answered by Claude from the guide pages the owner APPROVED for a rep's menu, and from nothing else.** His words: "whatever the rep asks you, you either answer him, or help him, or guide him, and the last thing, make him talk to the owner". The pages are `SUPPORT_REP_GUIDE_KEYS` in `assistant-guide.ts` passed through `liveSupportGuides`, so a page waiting for his approval is never handed over; with none live the fixed texts answer. A validation question moves to the validation walk (`start_validation`); what the pages cannot answer goes to him. No Payroll, Incentive or ROI Tracker page exists for it. Pinned by `testTheGuideModeUsesOnlyApprovedRepPages` and `testTheAssistantGuidesARepThroughAnyPage`. Account: `docs/phoenix-support.md`, "Any question a medical rep asks".
- 🔴 **The rep's List is read by NAMING each territory they hold (`supportOwnListCustomers`), never `loadTerritoryList(viewer, null)`: it has no default and refuses everybody** (27 Dec 2026). The bot passed none from the day it was built, so no customer was ever found and every walk was guided without one, with only `support_bot_customer_list_failed` in the error table to say so. `ownTerritories`, never `scopeTerritories` (a manager's whole team); nobody's own territory is "could not be read", never an empty List. Pinned by `testTheRepsOwnTerritoryIsTheOneRead`.
<!-- module-memory:rules:end -->

**Memory notes (0):** none filed under this module yet.
