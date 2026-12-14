---
paths:
  - "src/lib/phoenix-crm/manager-week-glance.ts"
  - "src/components/phoenix-crm/manager-week-glance.tsx"
  - "src/components/approvals-hub/manager-plan-request-detail.tsx"
  - "src/lib/phoenix-crm/server/manager-week-workbook.ts"
  - "app/api/phoenix-crm/manager-plans/export/**"
  - "src/components/phoenix-crm/manager-plan-board.tsx"
  - "tests/phoenix-crm-manager-week-glance*"
---

# Module memory — Phoenix CRM — a manager's week at a glance and its Excel file

**Scope:** The week at a glance above a manager's plan board — half-days planned and still to plan, the kind bar, the week grid, the districts, people and customers of the week — the district manager's day pill, and the week downloaded as Excel through the board's own door.

Loaded because this session opened a file of this module (or the module-memory hook matched the work). **It binds exactly like AGENTS.md.** A rule or fact learned here goes into **Rules** below, in the same PR as the work; if a rule changed, EDIT its line — never add a second one that contradicts it. How it all works — the 1,200-byte bullet limit, the first-bold-span rule, the notes and the fold: `docs/module-memory.md`.

<!-- module-memory:rules:begin — hand-written; add this module's rules here -->
## Rules

- 🔴 **EVERY WEEK FIGURE ON THE BOARD AND IN ITS EXCEL FILE COMES FROM `managerWeekGlance`** (`src/lib/phoenix-crm/manager-week-glance.ts`) — a half is planned only with a saved slot that has a kind; a passed empty half is never "still to plan"; a holiday is not a field day; a customer is one customer however many half-days tick them; the kind bar adds up to 100. The district manager's day pill is `districtManagerDayPill`, decided by `standing`, and a returned week is NOT sent. The Excel route has two doors — the board's (`loadManagerPlanBoard`, `scope: null`) and the Approvals Hub's `?plan=` (`loadManagerPlanHubDetail`, 404 for anyone it refuses) — audited `crm_manager_week_export`; the hub page shows the same panel, text only. Send counts through `managerSendTally`. Regions and whole lines are worded as such (`managerGlanceScopeWords`). Account: `docs/phoenix-crm-manager-week-glance.md`; pinned by `tests/phoenix-crm-manager-week-glance.test.ts`.

<!-- module-memory:rules:end -->

**Memory notes (0):** none filed under this module yet.
