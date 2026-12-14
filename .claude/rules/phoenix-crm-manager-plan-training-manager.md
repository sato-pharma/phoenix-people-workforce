---
paths:
  - "src/lib/phoenix-crm/manager-plan-rules.ts"
  - "src/lib/phoenix-crm/server/manager-plan-reach.ts"
  - "src/lib/phoenix-crm/server/manager-plans.ts"
  - "src/components/phoenix-crm/manager-plan-board.tsx"
  - "supabase/migrations/*phoenix_crm_manager_plan_training_manager*"
  - "tests/phoenix-crm-manager-plan*"
  - "tests/phoenix-crm-training-manager-plan*"
---

# Module memory — Phoenix CRM — the Training Manager's weekly plan

**Scope:** The Training Manager's own week in Phoenix CRM: her plan kind with no seat, a region then a rep, an area or the Office per half-day, never a doctor, and her place as the companion on a rep's visit on every line.

Loaded because this session opened a file of this module (or the module-memory hook matched the work). **It binds exactly like AGENTS.md.** A rule or fact learned here goes into **Rules** below, in the same PR as the work; if a rule changed, EDIT its line — never add a second one that contradicts it. How it all works — the 1,200-byte bullet limit, the first-bold-span rule, the notes and the fold: `docs/module-memory.md`.

<!-- module-memory:rules:begin — hand-written; add this module's rules here -->
## Rules

Moved out of `phoenix-crm-manager-plan` on 2026-10-24 so its injected pointer stays under the 4,000-byte margin.

His words: *"set up the weekly plan but he never choose dr he choose the region then the area/rep only … add training manager option in dv and everywhere it should be"*. Account: `docs/phoenix-crm-manager-plan.md`, "The Training Manager".

- 🔴 **A FIFTH KIND, `'tm'` — THE TRAINING MANAGER ROLE, NO SEAT, AFTER EVERY SEAT** (`managerPlanWriterOf`, `TRAINING_MANAGER_PLAN_ROLES`). Salma Labib is the only one. A district manager seat still wins. Her approvers are the legacy ones with HR's automatic acknowledgement, her legacy form stays, and her `manager_seat_id` is NULL like a product manager's.
- 🔴 **SHE CHOOSES A REGION, THEN EACH HALF A REP OF IT, AN AREA OF IT, OR THE OFFICE — NEVER A DOCTOR** (his answer: *"Rep, area or Office"*). Scopes are `region:<code>` from the seats' `regionCode`, the Others region never offered; a half stores `scope_region_code` (`phoenix_crm_manager_plan_slots_region`), and the slot kind `with_area` is hers alone. `managerSlotScopeError` refuses a rep outside the region and an area that is not one of its territories; the database refuses a region on any other kind.
- 🔴 **A VISIT WITH A REP IS A VISIT FOR THE REP AND A VISIT FOR HER** (his answer, typed). She is the companion in `product_manager_hr_id`, offered on EVERY line because she owns no products (`families: null`), titled "Product or training manager"; her visits never add to the district manager's `double_visits`. Her Office halves are not read by `attendance/plan-office-days.ts`, which reads only RSM and NSM weeks.
- 🔴 **HER DOOR IS "WEEKLY PLAN" IN HER OWN TRAINING MANAGER SIDEBAR SECTION, NOT THE PHOENIX CRM ROW** (owner, 2026-10-24: *"she doesnt have a phx crm from where does she make the plan"*, then chose "Tab in Training Manager"). The Phoenix CRM row shows only to a viewer with a territory (`phoenixCrmHasSomethingToSay`), and she has none; the tab (`showTrainingManagerWeeklyPlanTab`) opens `/employee-portals/field-crm/plan`, which her planner kind already opens. Mirrored in `sidebar-rows.ts`, `native-module-directory.ts`, the nav registry and the portal catalog.
- 🔒 **A PLANNED HALF-DAY IS MET BY ANY VISIT THAT LISTS THE PLANNER, NOT ONLY ONE IN A FIXED PLACE** (owner, 2026-10-27: "Everything is applicable"). `countsAsManagersDoubleVisit` credits anyone in a chain's `companionHrIds`, and `countsAsPlannersVisitWithRep` credits a product-side planner listed past the fixed place — the Training Manager beside the Group Product Manager. Matching stays KIND-based: a product-side visit never meets a district manager's double-visit half. A district manager's own-visit companions are recorded (`phoenix_crm_visit_companions.manager_visit_id`) and shown on his day, but are NOT yet credited on each companion's own day — his own visits still reach no view or KPI (`tests/phoenix-crm-manager-plan-source.test.ts`, `linksOwnVisitsOnly`).

<!-- module-memory:rules:end -->

**Memory notes (0):** none filed under this module yet.
