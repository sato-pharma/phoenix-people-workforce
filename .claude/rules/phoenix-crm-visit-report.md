---
paths:
  - "src/lib/phoenix-crm/{visit-report-*,server/visit-report*}.ts"
  - "src/components/phoenix-crm/visit-report/**"
  - "app/**/phoenix-crm/visit-report/**"
  - "app/employee-portals/visit-report/**"
  - "tests/phoenix-crm-visit-report*"
---

# Module memory — Phoenix CRM — the Visit Report generator

**Scope:** The Visit Report: who may run it and for whom (a rep, a district or a manager), the fields each reader tier may see, the participants filter, and a manager's own visits listed but counted nowhere.

Loaded because this session opened a file of this module (or the module-memory hook matched the work). **It binds exactly like AGENTS.md.** A rule or fact learned here goes into **Rules** below, in the same PR as the work; if a rule changed, EDIT its line — never add a second one that contradicts it. How it all works — the 1,200-byte bullet limit, the first-bold-span rule, the notes and the fold: `docs/module-memory.md`.

<!-- module-memory:rules:begin — hand-written; add this module's rules here -->
## Rules

Moved out of `phoenix-crm-boards` on 2026-10-20 so its injected pointer stays under the 4,000-byte margin `tests/module-memory.test.ts` enforces. **`phoenix-crm-boards` keeps every glob it had**, so a session working on these files loads both modules and nothing that used to arrive stops arriving.

- 🔒 **THE VISIT REPORT GENERATOR IS THE SUPER ADMIN'S AND THE SFE MANAGER'S ACROSS THE COMPANY AND THE DISTRICT MANAGER'S ACROSS HIS OWN TEAM, A PAGE OF ITS OWN (`/admin/phoenix-crm/visit-report`, `/employee-portals/visit-report` for a district manager), NEVER A TAB OF `PhoenixCrmApp`, AND THE SFE MANAGER NEVER RECEIVES THE MOCK-LOCATION EVIDENCE** (owner, 2026-10-15). `canReadVisitReport` gates both pages, both routes and the loader. **THREE SIGHTS in `visit-report-fields.ts` — `manager` (the default), `sfe`, `superAdmin`:** the district manager is offered 97 of 116 fields and never the 18 `sfe`-sight ones nor `mockDevice` (**keep the two rulings**, owner 2026-10-15 — never widen them without his word); a field with no sight is a district manager's. One loader feeds the screen, dashboard and one-tab workbook; the result filters narrow screen and file alike, the file always leads with date, who visited and customer, and saved views are their owner's only (2026-10-16). A row names `personOnTheVisit`, never the seat occupant; a DM reads a weak reading as at the place. Pinned by `tests/phoenix-crm-visit-report.test.ts`; account: `docs/phoenix-crm-visit-report.md`.
- 🔒 **THE VISIT REPORT RUNS FOR A REP, A DISTRICT OR A MANAGER, AND "WHO VISITED" MATCHES EVERYONE ON THE VISIT** (owner, 2026-10-20). The manager choice is `managersInScope` plus the lines' product managers (`loadScopeProductManagers`), never upward; a manager not on the picker gets a 404, and the manager kind keeps the 31-day cap. It reads his visits by `manager_hr_id`, `senior_hr_id` and `product_manager_hr_id` on readable territories, and adds his OWN single visits as `ownVisit` rows under his name — no distance, flag, position or photo asked of them, and every tile and panel leaves them out (the Visits tile says so in words). An all-vacant district is no longer hidden. Measured by the Role Coverage audit (`phoenix-crm-visit-report-managers`). Pinned by `tests/phoenix-crm-visit-report.test.ts`.
- 🔒 **A REP OR A DISTRICT MAY BE NARROWED TO ONE DOCTOR OR ACCOUNT, READ BY THE CUSTOMER ON THE SEAT FOR UP TO 365 DAYS** (owner, 2026-11-04: "filter by rep or area then filter by dr or polyclinic"). `loadVisitReportCustomers` (GET `/api/phoenix-crm/visit-report/customers`) lists the seats' active, pending and outside customers behind `canReadVisitReport`, and `resolveReportCustomer` returns a 404 for a customer who is not on the chosen seats. The visits are read by `customer_id` on the SEAT, so every rep who held it is in the history. A manager's report refuses a customer and keeps its 31 days. The day-order fields read the other visits of each of the customer's days for the sequence alone, never as rows. The screen, the link and the Excel file carry the same `customer`. Its ready-made set is Customer history. Account: `docs/phoenix-crm-visit-report.md`.
<!-- module-memory:rules:end -->

**Memory notes (0):** none filed under this module yet.
