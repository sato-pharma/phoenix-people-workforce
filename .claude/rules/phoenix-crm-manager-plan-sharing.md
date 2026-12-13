---
paths:
  - "src/lib/phoenix-crm/manager-plan-sharing-rules.ts"
  - "src/lib/phoenix-crm/server/manager-plan-sharing.ts"
  - "src/components/phoenix-crm/manager-shared-plans.tsx"
  - "app/employee-portals/plans/managers/**"
  - "app/api/phoenix-crm/manager-plans/shared/**"
  - "app/api/phoenix-crm/manager-plans/conflicts/**"
  - "supabase/migrations/*phoenix_crm_manager_plan_conflicts*"
  - "tests/phoenix-crm-manager-plan-sharing*"
---

# Module memory — Phoenix CRM — Managers' plans and the Conflict Request

**Scope:** The regional and national sales managers, the product managers and the Training Manager see one another's approved weeks, read by the CEO, the Marketing Manager and the Super Admin; one sends another a Conflict Request about the same person on the same day, and the sales manager's plan comes first.

This file is loaded because this session opened a file of this module (or the module-memory hook matched the work to it). **It binds exactly like AGENTS.md.** First the module's rules, then every memory note filed under it: each note line is the cue, and the whole note is `.claude/cloud-context/memory-mirror/<name>.md` (identical to the laptop memory folder). **Before acting on a line that bears on your change, open its note.**

**Keeping it current:** a rule or fact you learn while working in this module goes into **Rules** below, in the same PR as the work. If a rule changed, EDIT its line — never add a second line that contradicts it. The notes block is generated (`node scripts/module-memory/build.mjs`); a new note reaches it through the fold, which runs three times a day — 09:00, 15:00 and 21:00 Cairo (docs/module-memory.md).

🔴 **A RULE BULLET OVER 1,200 BYTES MUST NAME ITS `docs/` ACCOUNT, or the required `validate` job goes RED** — `tests/agents-long-hooks-cite-docs.test.ts` measures every line starting `- ` inside the Rules block below, and this module file can sit far under its size cap while one bullet is over this limit. **Relocate FIRST, trim second:** write the evidence into a `docs/` file, then cut the bullet to the cue plus that pointer. Trimming first destroys the account while reading as a tidy-up. 🔴 **AND CITING docs/ IS NOT ENOUGH — the same test caps HOW MANY bullets may be over 1,200 at a tenth of all of them, which has about ONE bullet of slack**, so a long bullet reddens `validate` with its pointer in place (2026-10-04: 26 of 263 against a limit of 26.3). The fix is to shorten YOUR OWN long bullet, never to delete anyone's rule.

🔴 **PUT THE OPERATIVE CLAIM IN THE BULLET'S FIRST `**bold**` SPAN.** A session that never opens this file sees only that one span: `ruleHeadlines()` in `.claude/hooks/module-memory-injector.mjs` takes the FIRST `**…**` match per bullet (`/\*\*(.+?)\*\*/`) and nothing else, so a boundary, an exception or a date written in a later bold clause of the same bullet does not travel. A first span that states an absolute the rest of the bullet then qualifies is the worst case — it is read as the whole rule. 🔴 **Those spans are also the only thing that grows the pointer, which `tests/module-memory.test.ts` caps at 4,000 bytes (hard cliff 4,500) — a module that passes it is SPLIT, never trimmed** (`phoenix-crm` → `phoenix-crm-approvals`, 2026-10-03).

<!-- module-memory:rules:begin — hand-written; add this module's rules here -->
## Rules

Owner, 2026-12-13: *"implement this"*, on Hossam Reda's email "Plan alignment" of the same day. Account: `docs/phoenix-crm-manager-plan.md`, "Managers' plans and the Conflict Request".

- 🔒 **THE CIRCLE IS THE REGIONAL AND NATIONAL SALES MANAGERS, THE PRODUCT MANAGERS AND THE TRAINING MANAGER, PLUS THREE READERS — THE CEO, THE MARKETING MANAGER AND THE SUPER ADMIN.** A district manager and a rep never see it. `sharedPlansAccess` decides; `mayOpenSharedPlans` shuts the page, and `loadSharedManagerPlans` refuses again. Only a planner sends or answers a request.
- 🔴 **ANOTHER MANAGER'S WEEK SHOWS ONLY ONCE IT IS APPROVED** (*"submit a plan on the system and got approved it shows to others"*); his own week shows in any state, and the planners with no approved week are named, so an empty column is never read as a free week.
- 🔴 **THE SAME PERSON ON THE SAME DAY IS A PLAIN SKY LINE, NEVER A WARNING** (2026-10-24, "chain visit, not a warning"). The same DATE, either half; a rep, a district manager or an area in common (`sameDaySamePerson`). The screen never raises a conflict itself: a Conflict Request is something a manager SENDS, about another's approved, not-yet-passed half-day with a person.
- 🔴 **THE SALES MANAGER'S PLAN COMES FIRST** (*"the sales manager plan and view would have an upper hand"*): when a regional or national sales manager sends the request to a product manager or the Training Manager, the answer "My plan stays" is not offered and the server refuses it (`conflictAnswerChoices`); the other way round, the sales manager may keep his. Two of a kind: all three answers.
- 🔒 **NEVER EMAIL** — the two notices (`manager_plan_conflict_waiting`, `manager_plan_conflict_answered`) go in-app, by Telegram and to the phone; the table `phoenix_crm_manager_plan_conflicts` (RLS on, revoked from anon and authenticated) is read and written only by `server/manager-plan-sharing.ts`, which never touches `phoenix_crm_manager_visits`. Pinned by `tests/phoenix-crm-manager-plan-sharing.test.ts`.
- 🔒 **THE COMPANY BROWSER — ANY WEEK FROM A DROP LIST, THEN LINE → REGIONAL MANAGER → DISTRICT MANAGER → MEDICAL REP, EACH CASCADING FROM THE ONE ABOVE** (owner, 13 Dec 2026). Reach is `planBrowseReach`: Marketing Manager, Training Manager, CEO and Super Admin the whole company; a product or national sales manager his line; a regional manager his tree. A rep's week shows every doctor in full with a clickable Directions link (the daily plan report); a rep's unsent day shows no doctors. Never only four weeks back. Account: `docs/phoenix-crm-manager-plan.md`, "The company browser".
<!-- module-memory:rules:end -->

<!-- module-memory:notes:begin — generated by scripts/module-memory/build.mjs; do not edit -->
## Memory notes (0)

_No notes filed under this module yet._
<!-- module-memory:notes:end -->
