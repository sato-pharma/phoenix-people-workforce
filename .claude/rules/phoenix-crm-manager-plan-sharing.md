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

Loaded because this session opened a file of this module (or the module-memory hook matched the work). **It binds exactly like AGENTS.md.** A rule or fact learned here goes into **Rules** below, in the same PR as the work; if a rule changed, EDIT its line — never add a second one that contradicts it. How it all works — the 1,200-byte bullet limit, the first-bold-span rule, the notes and the fold: `docs/module-memory.md`.

<!-- module-memory:rules:begin — hand-written; add this module's rules here -->
## Rules

Owner, 2026-12-13: *"implement this"*, on Hossam Reda's email "Plan alignment" of the same day. Account: `docs/phoenix-crm-manager-plan.md`, "Managers' plans and the Conflict Request".

- 🔒 **THE CIRCLE IS THE REGIONAL AND NATIONAL SALES MANAGERS, THE PRODUCT MANAGERS AND THE TRAINING MANAGER, PLUS THREE READERS — THE CEO, THE MARKETING MANAGER AND THE SUPER ADMIN.** A district manager and a rep never see it. `sharedPlansAccess` decides; `mayOpenSharedPlans` shuts the page, and `loadSharedManagerPlans` refuses again. Only a planner sends or answers a request.
- 🔴 **ANOTHER MANAGER'S WEEK SHOWS ONLY ONCE IT IS APPROVED** (*"submit a plan on the system and got approved it shows to others"*); his own week shows in any state, and the planners with no approved week are named, so an empty column is never read as a free week.
- 🔴 **THE SAME PERSON ON THE SAME DAY IS A PLAIN SKY LINE, NEVER A WARNING** (2026-10-24, "chain visit, not a warning"). The same DATE, either half; a rep, a district manager or an area in common (`sameDaySamePerson`). The screen never raises a conflict itself: a Conflict Request is something a manager SENDS, about another's approved, not-yet-passed half-day with a person.
- 🔴 **THE SALES MANAGER'S PLAN COMES FIRST** (*"the sales manager plan and view would have an upper hand"*): when a regional or national sales manager sends the request to a product manager or the Training Manager, the answer "My plan stays" is not offered and the server refuses it (`conflictAnswerChoices`); the other way round, the sales manager may keep his. Two of a kind: all three answers.
- 🔴 **ONE OPEN REQUEST PER SENDER AND HALF-DAY, ABOUT WHAT THAT HALF SAYS NOW** (review of 23 Dec 2026): keyed by plan, date and half, never the slot id, which a re-save changes; `phoenix_crm_manager_plan_conflicts_one_open_uniq` refuses a second. Once the half is about somebody else (`subject` differs) the old request no longer reads Requested, and a new one withdraws it. A withdraw or an answer that changed no row is refused, never reported as done.
- 🔒 **NEVER EMAIL** — the two notices (`manager_plan_conflict_waiting`, `manager_plan_conflict_answered`) go in-app, by Telegram and to the phone; the table `phoenix_crm_manager_plan_conflicts` (RLS on, revoked from anon and authenticated) is read and written only by `server/manager-plan-sharing.ts`, which never touches `phoenix_crm_manager_visits`. Pinned by `tests/phoenix-crm-manager-plan-sharing.test.ts`.
- 🔒 **THE COMPANY BROWSER — ANY WEEK FROM A DROP LIST, THEN LINE → REGIONAL MANAGER → DISTRICT MANAGER → MEDICAL REP, EACH CASCADING FROM THE ONE ABOVE** (owner, 13 Dec 2026). Reach is `planBrowseReach`: Marketing Manager, Training Manager, CEO and Super Admin the whole company; a product or national sales manager his line; a regional manager his tree. A rep's week shows every doctor in full with a clickable Directions link (the daily plan report); a rep's unsent day shows no doctors. Never only four weeks back. Account: `docs/phoenix-crm-manager-plan.md`, "The company browser".
<!-- module-memory:rules:end -->

**Memory notes (0):** none filed under this module yet.
