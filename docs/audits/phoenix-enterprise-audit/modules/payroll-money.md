# Cluster audit: Payroll, deductions, disputes, incentives and outstation expenses (prefix `PAY`)

Baseline commit `10e3a1486a6d7422940c555ad0ef7d1c05f6a118` (origin/main), audit date 13 November 2026 (Africa/Cairo).
Read-only audit. Method and format: `modules/README.md`. Module memory read first: `.claude/rules/payroll.md`,
`payroll-disputes.md`, `incentives.md`, `expenses.md`. Owner-locked rules and the two protected files
(`src/lib/incentives/scheme-2026.ts`, `src/lib/payroll/policy.ts`) are not assessed; no finding questions a formula, rate,
threshold or constant in them. No salary, personal amount or employee name appears in this file.

## 1. Cluster summary

This cluster is the money path of the company: the monthly salary run (Automated Payroll, Part 1 and Part 2, publish to
payslips, FAB and CIB bank files), the older batch-upload payroll and its Copilot, the Deductions module (candidate, decision,
publication, portal ledger), Daily Deductions, the Dispute Center, the portal Incentive tab, and the Outstation expense claim
from submission to payroll.

Size at the baseline commit:

| Measure | Count |
| --- | --- |
| Pages (from `_all-page-routes.txt`, names matching payroll, payslip, deduction, dispute, incentive, expense, outstation, finance) | 43 |
| API route handlers in the cluster groups (payroll 21, automated-payroll 33, deductions 2 + admin 19, dispute-center 7, daily-deductions 6, outstation 25 + admin 28, salary-flags 1, cron money handlers 2) | about 147 |
| Domain folders (lines) | automated-payroll 21,433 · outstation 27,809 · deductions 15,251 · payroll 12,605 · dispute-center 4,352 · reconciliation 3,179 · daily-deductions 1,981 · incentives 898 · calculator 519 · finance 288 |
| Component folders (lines) | outstation 24,264 · payroll 7,959 · automated-payroll 5,318 · disputes 1,035 · deductions 171 |
| Tests whose file name matches the cluster words | 305 files under `tests/` |

Biggest files: `src/lib/outstation/service.ts` 7,842; `src/components/payroll/payroll-dashboard.tsx` 4,076;
`src/lib/automated-payroll/run-service.ts` 3,536; `src/components/outstation/mobile-outstation-wizard.tsx` 2,830;
`src/lib/automated-payroll/recommend.ts` 2,388; `app/api/payroll/template/route.ts` 1,947; `src/lib/deductions/service.ts` 1,947;
`src/lib/payroll/service.ts` 1,823; `src/components/outstation/expense-report.tsx` 1,765.

Condition: the money core is the most defended part of the system I have read. Automated Payroll has one claim-based transition
guard in the database, a REQUIRED Part 2 stamp, publish-time re-validation, an append-only audit trail, per-cell history,
a deduction-reconciliation command and a drift gate. Daily Deductions release runs inside advisory-locked SQL functions. The
legacy batch workflow is a compare-and-swap on status with a required audit row. Outstation approval is pinned to the revision the
reviewer saw. Authorization is enforced server-side everywhere I opened (table in section 4). I found no Critical issue and no
pay-data route without a server-side check. The real weaknesses are audit completeness (bank-file downloads, deduction decisions,
the held-salary ledger source), several multi-step money writes that are compensating rather than atomic, three rounding
conventions, an incentive figure that is shown but never persisted or reconciled against what is paid, and very large
files that make the rules hard to hold in one head.

## 2. Module records

### PAY-01 · Automated Payroll (monthly run, Part 1 and Part 2, publish)
- **Location:** `src/lib/automated-payroll/` (61 files, 21,433 lines; `run-service.ts`, `recommend.ts`, `assemble.ts`, `draft-store.ts`, `publish-guard.ts`, `transition-claim.ts`, `run-hold.ts`, `carry-forward.ts`, `held-settlements.ts`, `module-drift.ts`, `deduction-resync.ts`, `resync-outbox.ts`, `exports/`); `src/components/automated-payroll/` (10 files, 5,318 lines); `app/(admin)/admin/automated-payroll` and `/finance`; `app/api/automated-payroll/**` (33 handlers).
- **Parent:** none. **Submodules:** PAY-01a run lifecycle and steps; PAY-01b held salary and Defer Pay (`held-settlements.ts`, 1,171 lines); PAY-01c finance sheets and bank files (`exports/`, `buildFinanceSheet`, `buildFabSheet`, `buildCibSheet`); PAY-01d non-employee payroll and recurring roster; PAY-01e carry-forward ledger.
- **Purpose:** build the month's pay in two instalments from the employee master, the Deductions module, the outstation ledger and typed HR inputs; stamp what finance executes; publish to payslips.
- **Primary users:** Super Admin (HR Manager) builds, confirms and publishes; CEO, Financial Advisor, Finance Manager and Super Admin download finance sheets and bank files.
- **Main features:** start or resume run; per-step recommend, inline edit, xlsx export and re-import, step confirm; Part 1 confirm and reopen; Part 2 confirm (with acknowledgement tokens for overpaid, data-quality and population-difference gates) and reopen; exclude and include a person; hold and release; Defer Pay; module-drift, day-collision, reconciliation, data-quality and population-diff reads; publish; cancel; run sheet; FAB and CIB bank files; Part 1 and full finance sheets; non-employee payroll rows and standing roster.
- **Database dependencies:** `automated_payroll_runs` (phase, `transition_token`, `transition_action`, `transition_started_at`), `automated_payroll_step_states`, `automated_payroll_draft_rows`, `automated_payroll_audit` (append-only), draft cell history, `automated_payroll_carry_forward`, `automated_payroll_held_entered`, `automated_payroll_resync_outbox`, non-employee tables, `salary_batches`, `salary_records`, `payroll_copilot_runs` (mutual exclusion read); RPC `phx_claim_automated_payroll_run_transition` (`supabase/migrations/20260912050000_automated_payroll_run_transition_claim.sql`).
- **API dependencies:** the 33 handlers above; notifications (`notifyPayslipAvailable`, `notifyPublished`); no external service.
- **Connected modules:** PAY-04 deductions (read-only source), PAY-08 outstation (expenses step, paid stamp), PAY-06 disputes (refund recommended into Other additions), PAY-02 payslips, finance command center.
- **Shared components:** `AdminPageHero` and the admin shell design system, `writePayrollWorksheet`.
- **Business rules:** `.claude/rules/payroll.md` (Part 2 stamp, two cycles, held rows, pay-mode ordering, October 2026 medical waiver, no ceiling on typed additions). Docs: `docs/payroll-part2-stamp.md`, `docs/deductions-two-cycles.md`.
- **Navigation entry:** admin rail Payroll section (`/admin/automated-payroll`, `/admin/automated-payroll/finance`); Finance Command Center links.
- **Access restrictions:** HR actor and publisher are Super Admin only (`src/lib/automated-payroll/permissions.ts:17-19`); finance viewers CEO, Financial Advisor, Finance Manager, Super Admin (`permissions.ts:20-25`); a dev-preview or View-as-Seat session cannot decide (`src/lib/auth/preview-session-guard.ts:58-73`).
- **Current problems:** F-PAY-001, F-PAY-002, F-PAY-009, F-PAY-011, F-PAY-012, F-PAY-013, F-PAY-014, F-PAY-016.
- **Audit status:** Audited (state machine, publish, guards, audit); the `recommend.ts` and `assemble.ts` arithmetic was sampled, not traced line by line.
- **Evidence:** `run-service.ts:439-501, 506-587, 667-692, 1077-1114, 1126-1266, 1546-1740, 1780-1912, 1945-2226, 2646-2990, 3374-3536`.

### PAY-02 · Batch payroll, payslips and statutory exports (legacy upload engine)
- **Location:** `src/lib/payroll/` (51 files, 12,605 lines; `service.ts` 1,823, `salary-import.ts` 1,275, `payslip-document.ts`, `payslip-center.ts`, `workflow.ts`); `src/components/payroll/` (15 files, 7,959 lines; `payroll-dashboard.tsx` 4,076); `app/(admin)/payroll`, `app/(admin)/admin/{payroll-management,m-payroll,payslips-center}`, `app/payslips`, `app/employee-portals/{payroll,payslips}`, `app/(admin)/workspace/payslips`; `app/api/payroll/**` (upload, validate, replace, delete, workflow, download, bank-file, payslips, payslips/image, statutory-summary, template, insurance-wages import).
- **Purpose:** upload a salary workbook, validate, move the batch through the workflow, expose approved payslips, produce the bank file and statutory summary.
- **Primary users:** Super Admin, CEO, Finance Manager, HR Operations (read and export); every employee for their own payslip.
- **Main features:** upload and validate; replace and delete (database refused after Part 1 paid); workflow `mark_part1_ready` to `lock`; payslip HTML and image; bank transfer file (audited); statutory summary; ready-sheet template (`ready=1`); insurance wage import.
- **Database dependencies:** `salary_batches`, `salary_records`, `salary_flags`, `audit_logs`; `phx_delete_salary_batch` (migration `20260912120000`), `phx_import_approved_expenses_to_payroll`.
- **Business rules:** `payroll.md`; `src/lib/payroll/workflow.ts:15-60` is the one transition table.
- **Navigation entry:** `/payroll` (company scope only), payslips center, employee portal Payslips tab.
- **Access restrictions:** `payroll` read, import, update, approve, delete, export and `payslips` read, export by `assertPermission`; company scope by `getPayrollScope` (`src/lib/auth/permissions.ts:2353-2378`); employees are narrowed to their own HR ids in `getSalaryBatchExport` (`src/lib/payroll/service.ts:1067-1110`).
- **Current problems:** F-PAY-009, F-PAY-012.
- **Audit status:** Audited. **Evidence:** `app/api/payroll/[id]/workflow/route.ts:20-100`, `src/lib/payroll/service.ts:1714-1823`.

### PAY-03 · Payroll Copilot
- **Location:** `src/lib/payroll/copilot/`, `src/components/payroll/copilot/` (`payroll-copilot-workbench.tsx` 1,350), `app/(admin)/admin/payroll-copilot` and `/insurance-wages`, `app/api/payroll/copilot/**` (9 handlers).
- **Purpose:** AI-assisted assembly of a payroll sheet that feeds the batch workflow. **Users:** CEO and Super Admin (`src/lib/payroll/copilot/access.ts:17-22`).
- **Connected modules:** PAY-01 (mutually exclusive per month, `run-service.ts:537-564`, fails closed).
- **Current problems:** none separate. **Audit status:** Partial (guards and exclusion read; engine not traced). **Evidence:** `app/api/payroll/copilot/start/route.ts:17-42`, `.../[runId]/actions/route.ts:84-101`.

### PAY-04 · Deductions module (candidates, decisions, publication, portal ledger)
- **Location:** `src/lib/deductions/` (46 files, 15,251 lines; `service.ts` 1,947, `connectors/crm.ts` 1,120, `connectors/vacation.ts` 813, `portal.ts` 663, `collect.ts`, `cycle.ts`, `proven-worked-days.ts`, `dispute-open.ts`); `app/(admin)/admin/deductions`; `app/api/admin/deductions/**` (19), `app/api/deductions/**` (3); `src/components/deductions/` (171 lines).
- **Purpose:** sole place where a deduction is detected, decided, released and shown to the employee.
- **Primary users:** Super Admin decides (`src/lib/deductions/permissions.ts:8-16`); Finance Manager reads Daily Deductions only; employees read and dispute their own ledger.
- **Main features:** collect by connector (fingerprint, CRM, no-record, vacation, holiday bridge, half day, manual, final settlement); decide (Approved for Payroll, Do Not Take Action, Pending, follow-up); applied days and amount; leave-balance charge; per-line push and withdraw; month publish; master export; employee and company summaries; comments with pictures.
- **Database dependencies:** `deductions_candidates` (guard trigger on locked rows), `deductions_decisions` (upsert, one row per candidate), `deductions_publications`, `deductions_publication_lines` (partial unique index on active candidate, migration `20260922021403`), `deductions_audit` (append-only), `deductions_comments`, `audit_logs`; payroll bridge `src/lib/automated-payroll/deductions-source.ts`.
- **Business rules:** `payroll.md` and `payroll-disputes.md` (about 30 rules). Docs: `docs/deductions-two-cycles.md`, `docs/approved-deductions-that-never-reached-the-sheet.md`.
- **Access restrictions:** `deductions` read, create, approve, export by `assertPermission` plus `resolveAccessContext` from `src/lib/deductions/http.ts`; decisions re-gated in the service to Super Admin (`service.ts:1756`).
- **Current problems:** F-PAY-003, F-PAY-004, F-PAY-006, F-PAY-012. **Audit status:** Audited (decision write, audit, locks); connectors sampled by size and rules only.
- **Evidence:** `service.ts:325-375, 1732-1947`.

### PAY-05 · Daily Deductions
- **Location:** `src/lib/daily-deductions/` (15 files, 1,981 lines), `app/(admin)/admin/daily-deductions`, `app/api/admin/daily-deductions/**` (6). **Purpose:** day-by-day running tally, released one line at a time, with an employee email carrying amount, reason and days.
- **Database:** `daily_deductions_publications`, `daily_deductions_lines`; RPCs `phx_release_daily_deduction_lines`, `phx_withdraw_daily_deduction_line`, `phx_publish_daily_deductions` (migration `20261012132430`), all `security definer`, service-role only, serialised by `pg_advisory_xact_lock(hashtext('daily_deductions_snapshot'))` (lines 92, 208, 302).
- **Access restrictions:** `deductions` read, create, approve plus Super Admin inside the service. **Current problems:** F-PAY-010. **Audit status:** Audited.

### PAY-06 · Dispute Center (deduction, calendar and weekly-review disputes)
- **Location:** `src/lib/dispute-center/` (21 files, 4,352 lines; `deduction.ts` 903, `digest.ts` 691, `calendar.ts` 425, `assist.ts`, `refunds.ts`, `charge.ts`); `src/components/disputes/` (4 files); `app/(admin)/admin/disputes`, `app/employee-portals/disputes`, `app/(admin)/admin/private-calendar-disputes`; `app/api/dispute-center/**` (7), `app/api/deductions/{comments,disputes}` (3).
- **Purpose:** one place to dispute and decide; three outcomes (accept, reject, reduce); refunds for paid months become Other additions recommendations.
- **Primary users:** employees dispute and reply; Super Admin decides, reopens and reads the case briefing.
- **Database dependencies:** `deductions_candidates`, `deductions_decisions`, `deductions_publication_lines`, `dispute_refunds` (one live refund per case), dispute case events and attachments (private bucket), `audit_logs`.
- **Business rules:** `payroll-disputes.md`. Decide gate: `deduction.ts:534` (Super Admin only), one decision per reopen `:544`.
- **Current problems:** F-PAY-005, F-PAY-004. **Audit status:** Audited for the deduction kind; calendar and digest kinds read at the guard level only.
- **Evidence:** `deduction.ts:511-805`, `app/api/dispute-center/cases/[kind]/[ref]/decide/route.ts:20-61`.

### PAY-07 · Incentives (portal Incentive tab)
- **Location:** `src/lib/incentives/` (7 files, 898 lines: `scheme-2026.ts` locked, `pedia-split.ts`, `semester.ts`, `closing-semester-achievement.ts`, `pedia-policy-examples.ts`); `app/employee-portals/incentive`, `app/(admin)/workspace/incentive`; no API route.
- **Purpose:** show each eligible person their semester achievement and computed payout; managers are graded on the published closing. **Users:** medical reps, district, regional and national managers, GPM (Marketing Manager hidden by rule).
- **Database dependencies:** none of its own (no `.from(` in the folder). Inputs come from the portal sales data and `loadPublishedClosingRowsForViewer`.
- **Access restrictions:** `assertPermission(access, "incentive", "read")` on the page (`app/employee-portals/incentive/page.tsx`); the key is lockable.
- **Current problems:** F-PAY-007, F-PAY-008. **Audit status:** Audited at the data-flow level; the curve is locked and not assessed.

### PAY-08 · Outstation and expenses
- **Location:** `src/lib/outstation/` (102 files across lib and components, 27,809 lines; `service.ts` 7,842, `expenses.ts` 1,806, `expense-import.ts` 904, `chained-journey.ts` 831, `expense-command.ts` 564); `src/components/outstation/` (78 files, 24,264 lines); admin pages `outstation-expenses`, `outstation/{expense-approvals,expense-command,expenses,expenses/dashboard,heatmaps,policy,requests}`; portal pages `submit-expense`, `team-expenses`, `expenses`, `expense-submissions`, `expense-dashboard`, `outstation-review/[id]`, `app/employee/outstation/new`, `app/(admin)/workspace/{submit-expense,expense-dashboard}`; API `app/api/outstation/**` (25) and `app/api/admin/outstation/**` (28); cron `expense-claims-refresh`.
- **Purpose:** claim submission with evidence, HR approval, release into the payroll expenses step.
- **Primary users:** field employees submit; Super Admin decides; CEO reads; managers read their scope.
- **Main features:** submit (fuel, ticket, no ticket), photos, ticket scan, journey stops, departure photo, extra ticket and missing ticket, offline sync; admin approve, reject, adjust, add missed stop, bulk approve and reject; duplicate hold and duplicate-trip refusal; xlsx import and export; heatmaps; policy; manager expenses; expense-against-payslip reconciliation tab (read only).
- **Database dependencies:** `outstation_expense_requests`, `outstation_expenses` (payroll ledger), `expense_claims` (RLS mirror, rebuilt by cron), `phoenix_crm_team_starts`, `audit_logs`; RPC `phx_refresh_expense_claims`, `phx_import_approved_expenses_to_payroll` (additive, hr-id scoped).
- **Business rules:** `expenses.md` (37 rules). Payroll and expenses are separate modules by owner ruling; they meet only at the Expenses step.
- **Access restrictions:** `assertOutstationAdminAccess(access, "approve"|"read")` (`src/lib/outstation/admin-access.ts`) for admin handlers; `assertPermission(access, "outstation", "create")` for the employee handlers; export routes also use `assertSystemAdministratorWorkspaceAccess` and a rate limit.
- **Current problems:** F-PAY-011, F-PAY-012, F-PAY-015. **Audit status:** Audited (approve path, guards); the 7,842-line `service.ts` was read at the money functions only.
- **Evidence:** `service.ts:3675-3820, 4708-4767, 7468-7471`; `app/api/admin/outstation/**`.

### PAY-09 · Finance Command Center, reconciliation and calculator
- **Location:** `src/lib/finance/command-center.ts` (288), `src/lib/reconciliation/` (19 files, 3,179 lines), `src/lib/calculator/` (519, exact `bigint` decimal engine), `app/(admin)/admin/finance-command-center`, cron `reconciliation-check`.
- **Purpose:** read-only finance overview; 22 scheduled reconciliation checks recorded to the System Audit ledger; desk calculator without float error.
- **Access restrictions:** page redirect plus role set; cron by `assertCronAuthorized`. **Audit status:** Partial (cron guard and ledger path read; the 22 checks not individually reviewed). **Evidence:** `app/api/cron/reconciliation-check/route.ts`.

### PAY-10 · Employee portal money pages
- **Location:** `app/employee-portals/{deductions,disputes,incentive,payslips,payroll,expenses,submit-expense,team-expenses}`, `app/payslips`, `src/lib/deductions/portal.ts`, `src/lib/employee-portal/service.ts` (5,629 lines, holds the payslip and incentive builders).
- **Purpose:** the employee's own deductions ledger, disputes, payslips, incentive and expense claims. **Access:** each page asserts its own resource (`payslips:read`, `incentive:read`, `employee_profile:read`, `expenses:read`, `outstation:create`); `/payslips` requires a session (`app/payslips/page.tsx`); no token or public link exists in this cluster. **Audit status:** Audited at the page guard level.

## 3. Feature list

| Feature | Module | Who uses it | Where reached | Notes |
| --- | --- | --- | --- | --- |
| Start or resume a payroll run | PAY-01 | Super Admin | POST `/api/automated-payroll/runs` | Refuses a month already published; refuses while a Copilot run is active (fails closed) |
| Edit a step inline | PAY-01 | Super Admin | PUT `/api/automated-payroll/runs/[runId]/steps/[stepKey]` | Held under the run hold; refused in `ready` |
| Export a step template, re-import it | PAY-01 | Super Admin | GET `.../steps/[stepKey]/export`, POST `.../import` | Template cells locked |
| Confirm a step | PAY-01 | Super Admin | POST `.../steps/[stepKey]/confirm` | Freezes the module figure at that moment |
| Confirm Part 1, reopen Part 1 | PAY-01 | Super Admin | POST `.../part1/confirm`, `.../part1/unconfirm` | Reopen clears everything the confirm stamped |
| Confirm Part 2, reopen Part 2 | PAY-01 | Super Admin | POST `.../part2/confirm`, `.../part2/unconfirm` | Server-minted acknowledgement tokens; required stamp; carry-forward released on reopen |
| Publish to payslips | PAY-01 | Super Admin | POST `.../publish` | Re-validates, claim-guarded, idempotent on retry |
| Cancel a run | PAY-01 | Super Admin | POST `.../cancel` | Releases carry-forward first |
| Exclude and include a person | PAY-01 | Super Admin | POST `.../exclude`, `.../include` | Named on screen |
| Hold review, held settlements, held entered | PAY-01b | Super Admin | GET `.../hold-review`, GET/POST/DELETE `.../held-settlements`, `.../held-entered` | Held balance derives from published audit row |
| Drift, collisions, reconciliation, data-quality, population-diff reads | PAY-01 | Super Admin | GET `.../module-drift`, `.../day-collisions`, `.../reconcile`, `.../data-quality`, `.../population-diff`, `.../cell-history` | Part 2 gates read these |
| Run sheet download | PAY-01c | Super Admin | GET `.../sheet` | Preview-labelled until Part 2 confirmed |
| Finance sheet, FAB and CIB bank files | PAY-01c | CEO, Financial Advisor, Finance Manager, Super Admin | GET `/api/automated-payroll/finance`, `/download`, `/fab-download`, `/cib-download` | Coverage headers; no audit row (F-PAY-001) |
| Non-employee payroll rows and standing roster | PAY-01d | Super Admin | `/api/automated-payroll/non-employee-recurring[/id]`, `.../non-employees[/id\|/sync]` | Seeded into each new run |
| Carry-forward of overpaid money | PAY-01e | system | inside Part 2 confirm and publish | Ledger settled at publish |
| Payroll batch upload, validate, replace, delete | PAY-02 | Super Admin | POST `/api/payroll/upload`, `/validate`, `/[id]/replace`, DELETE `/[id]` | Delete and replace refused after Part 1 paid, in the database |
| Batch workflow transitions | PAY-02 | Super Admin | POST `/api/payroll/[id]/workflow` | Compare-and-swap; approve needs `payroll:approve`; alert notification and payslip notice |
| Payslip HTML and image | PAY-02 | employees (own), HR roles | GET `/api/payroll/[id]/payslips`, `/payslips/image`, `/payslips`, `/employee-portals/payslips` | Published statuses only; `private, no-store` |
| Bank transfer file (legacy) | PAY-02 | finance roles | GET `/api/payroll/[id]/bank-file` | Audited |
| Batch export, statutory summary, ready template | PAY-02 | HR, finance | GET `/api/payroll/[id]/download`, `/statutory-summary`, `/api/payroll/template` | Company scope for `ready=1` |
| Insurance wage import | PAY-02/03 | Super Admin, CEO | POST `/api/payroll/statutory/insurance-wages/import` | Preview then commit |
| Salary flags list and resolve | PAY-02 | admin read/update | GET, PATCH `/api/admin/salary-flags` | Audit write swallowed on failure |
| Payroll Copilot run | PAY-03 | CEO, Super Admin | `/api/payroll/copilot/**` | Feeds the batch workflow |
| Collect deductions by connector | PAY-04 | Super Admin | POST `/api/admin/deductions/collect` | Current-month guard refuses |
| Decide a deduction | PAY-04 | Super Admin | POST `/api/admin/deductions/decisions` | Upsert; resyncs a confirmed payroll step |
| Manual HR deduction, final settlement | PAY-04 | Super Admin | POST `/api/admin/deductions/manual`, `/settlement` | Manual claims no day |
| Push, withdraw, publish a deduction month | PAY-04 | Super Admin | POST/DELETE `/api/admin/deductions/push`, POST `/publish` | Per-line unique index |
| Leave-balance charge | PAY-04 | Super Admin | GET/POST `/api/admin/deductions/leave-balance` | Mutually exclusive with salary charge |
| Deductions exports and summaries | PAY-04 | Super Admin | GET `/api/admin/deductions/export`, `/export/master`, `/summary/*`, `/candidates`, `/employees`, `/filters` | Export permission |
| Deduction comments and pictures | PAY-04/06 | employee, Super Admin | `/api/admin/deductions/comments`, `/api/deductions/comments[/attachments/[id]]` | Private bucket |
| Employee deductions ledger | PAY-10 | employee | `/employee-portals/deductions` | Shows undecided as under review |
| Compute, release, withdraw, supersede, publish daily tally | PAY-05 | Super Admin | `/api/admin/daily-deductions/{compute,release,withdraw,supersede,publish,active}` | Release merges; publish replaces (F-PAY-010) |
| Release notice email to employee | PAY-05 | system | inside release | Amount and reason by email; managers in-app and Telegram |
| Open, reply, decide, reopen a dispute; case briefing | PAY-06 | employee, Super Admin | `/api/dispute-center/cases[...]`, `/employee-portals/disputes`, `/admin/disputes` | Briefing Super Admin only, verified statements |
| Dispute refund recommendation | PAY-06 | system | inside decide | Lands in next open run Other additions |
| Weekly attendance and private-calendar disputes | PAY-06 | employees, reviewers | `/api/attendance/disputes[...]`, `/api/private-calendar/disputes[...]` | Read at guard level only |
| Incentive tab | PAY-07 | reps, managers | `/employee-portals/incentive`, `/workspace/incentive` | Display only |
| Pedia policy and worked examples | PAY-07 | Pedia seats | portal Incentive tab | Computed, not typed |
| Submit an outstation claim | PAY-08 | field staff | POST `/api/outstation/submit`, `/medical-rep-expenses`, `/sync-offline` | Test accounts dry-run |
| Evidence: departure photo, ticket, extra ticket, journey stop, ticket scan | PAY-08 | field staff | `/api/outstation/[id]/{departure-photo,ticket,extra-ticket,journey-stop}`, `/ticket-scan`, `/capture-location`, `/calculate` | Nothing after HR decision except departure photo |
| Approve, reject, adjust, add missed stop | PAY-08 | Super Admin | POST/PATCH `/api/admin/outstation/[id]`, `.../journey-stop`, `/expenses` | Revision-pinned |
| Expense Approvals review deck, bulk approve and reject | PAY-08 | Super Admin | `/admin/outstation/expense-approvals` | One POST per report |
| Expense command, export, import, analyze, reports | PAY-08 | Super Admin, CEO read | `/api/admin/outstation/expense-command[/export]`, `/expenses/{import,export,analyze,reports/[id],note-assist}` | Export rate-limited |
| Expenses-against-payslips tab | PAY-08/01 | Super Admin | `/admin/outstation/expense-command?tab=reconcile` | Reads only |
| Trip PDF, CRM evidence, heatmaps, manager expenses, policy | PAY-08 | Super Admin | `/api/admin/outstation/[id]/{pdf,crm-evidence,attachments}`, `/heatmaps`, `/manager-expenses[/id]`, `/api/outstation/policy` | |
| Expense claims mirror refresh | PAY-08 | cron | GET `/api/cron/expense-claims-refresh` | Dead-man switch pinged on every non-clean outcome |
| Reconciliation checks | PAY-09 | cron | GET `/api/cron/reconciliation-check` | 22 checks, System Audit ledger |
| Finance Command Center | PAY-09 | finance roles | `/admin/finance-command-center` | Read only |
| Desk calculator | PAY-09 | all staff | `src/lib/calculator/` | Exact decimal |
| Reconcile-deductions command | PAY-04/01 | operator | `pnpm run payroll:reconcile-deductions` | Reports, exits 0 unless `--gate` |

## 4. Findings

Authorization sample (31 handlers opened). A route marked "service" has no guard in the route file; the guard is the first call of the service function it invokes.

| # | Route | Method | Guard | Line |
| --- | --- | --- | --- | --- |
| 1 | `/api/automated-payroll/runs/[runId]/publish` | POST | CSRF; service `assertRealSessionForDecision` + `assertAutomatedPayrollPublisher` (Super Admin) | `run-service.ts:2647-2648` |
| 2 | `.../part2/confirm` | POST | CSRF; service Super Admin | `run-service.ts:1954-1955` |
| 3 | `.../part1/confirm` | POST | CSRF; service Super Admin | `run-service.ts:1551-1552` |
| 4 | `.../part2/unconfirm` | POST | service Super Admin | `run-service.ts:1870-1871` |
| 5 | `.../cancel` | POST | service Super Admin | `run-service.ts:668-669` |
| 6 | `.../steps/[stepKey]` | PUT | service Super Admin | `run-service.ts:1139-1140` |
| 7 | `.../held-entered` | GET POST DELETE | service Super Admin | `held-entered/route.ts:25-74` |
| 8 | `/api/automated-payroll/runs` | POST | service | `run-service.ts:510-511` |
| 9 | `/api/automated-payroll/finance/fab-download` | GET | service `assertAutomatedPayrollFinanceActor` | `run-service.ts:3511`, route `fab-download/route.ts:8-10` |
| 10 | `/api/automated-payroll/finance/download` | GET | service finance actor | `run-service.ts:3379` |
| 11 | `/api/automated-payroll/finance/cib-download` | GET | service finance actor | `run-service.ts:3511` |
| 12 | `/api/payroll/[id]/workflow` | POST | CSRF; `assertPermission(payroll, approve or update)` | `workflow/route.ts:46` |
| 13 | `/api/payroll/[id]` | DELETE | `assertPermission(payroll, delete)`; DB refusal after Part 1 | `[id]/route.ts:20` |
| 14 | `/api/payroll/[id]/replace` | POST | `assertPermission(payroll, import)` | `replace/route.ts:28` |
| 15 | `/api/payroll/upload` | POST | `assertPermission(payroll, import)` | `upload/route.ts:47` |
| 16 | `/api/payroll/[id]/bank-file` | GET | `assertPermission(payroll, export)` | `bank-file/route.ts:25` |
| 17 | `/api/payroll/[id]/payslips` | GET | `assertPermission(payslips, read)` + row filter | `payslips/route.ts:54`, `service.ts:1067-1110` |
| 18 | `/api/payroll/[id]/payslips/image` | GET | `assertPermission(payslips, export)` | `image/route.ts:102` |
| 19 | `/api/payroll/template` | GET | `assertPermission(payroll, read)` + `getPayrollScope` COMPANY for `ready=1` | `template/route.ts:1865`, `:1876`, `:1921` |
| 20 | `/api/payroll/copilot/start` | POST | `assertCopilotAccess` (CEO, Super Admin) | `start/route.ts:23` |
| 21 | `/api/payroll/statutory/insurance-wages/import` | POST | `assertCopilotAccess` | `import/route.ts:29` |
| 22 | `/api/admin/deductions/decisions` | POST | `assertPermission(deductions, approve)`; service Super Admin | `decisions/route.ts:27`, `service.ts:1756` |
| 23 | `/api/admin/deductions/export/master` | GET | `assertPermission(deductions, export)` | `master/route.ts:30` |
| 24 | `/api/admin/daily-deductions/release` | POST | `assertPermission(deductions, approve)` | `release/route.ts:29` |
| 25 | `/api/dispute-center/cases/[kind]/[ref]/decide` | POST | CSRF; service `isReviewer` (Super Admin) | `deduction.ts:534` |
| 26 | `/api/deductions/comments` | POST | `assertPermission(employee_profile, read)` + service ownership | `comments/route.ts:39-47` |
| 27 | `/api/admin/outstation/[id]` | GET POST PATCH | `assertOutstationAdminAccess(approve)` | `[id]/route.ts:101,140` |
| 28 | `/api/admin/outstation/held-requests` | GET | service `assertOutstationAdminAccess(read)` | `service.ts:7471` |
| 29 | `/api/admin/outstation/[id]/recalculate-distance` | POST | service `assertOutstationAdminAccess(approve)` | `distance-backfill.ts:158` |
| 30 | `/api/admin/outstation/expenses/export` | GET | `assertSystemAdministratorWorkspaceAccess` + export rate limit | `export/route.ts:75-76` |
| 31 | `/api/outstation/submit` | POST | `assertPermission(outstation, create)` | `submit/route.ts:62` |
| 32 | `/api/admin/salary-flags` | GET PATCH | `canAccess(admin, read/update)` | `salary-flags/route.ts:15,36` |
| 33 | `/api/cron/expense-claims-refresh`, `/reconciliation-check` | GET | `assertCronAuthorized` | both route heads |

Every row has a server-side check; no pay-data route lacked one. Findings follow.

---

**F-PAY-001** · High · Security · VERIFIED
- **Files and lines:** `app/api/automated-payroll/finance/fab-download/route.ts:8-25`, `.../cib-download/route.ts`, `.../download/route.ts`, `app/api/automated-payroll/runs/[runId]/sheet/route.ts`; `src/lib/automated-payroll/run-service.ts:3374-3536` (no audit call in `buildFinanceSheet`, `buildFabSheet`, `buildCibSheet`, `buildRunSheet`); compare `app/api/payroll/[id]/bank-file/route.ts:64-79`; registry `src/lib/security/access-registry.ts:1619-1622`.
- **Description:** the Automated Payroll bank-transfer files (FAB, CIB), the finance sheets and the run sheet carry every employee's account and pay, and are the files the month is executed from. Downloading one writes no audit row and has no rate limit.
- **Evidence:** the thirteen `writeAutomatedPayrollAudit` calls in `run-service.ts` (lines 567-3141) all sit in lifecycle functions; none is in the download builders. The legacy bank file writes an audit row (`bank-file/route.ts:67`, "audit 2026-10-23, F-21"), and the outstation export rate-limits (`export/route.ts:76`). The registry marks these four routes `audit: { required: true, classification: "export" }`, but `tests/access-registry-coverage.test.ts:106-183` only checks that the flag and a classification exist; nothing enforces that the handler writes the row.
- **Root cause:** the audit control was added to the legacy route after an audit finding and was not carried to the newer engine; the registry flag is declarative.
- **Business impact:** after the fact nobody can say who took the bank file, when, or how many times; a leak of the file cannot be traced.
- **Recommended fix:** write one audit row per download (actor, run, scope, row count, total, file name), best-effort like the legacy route, and add the export rate limit. Make the registry test assert the call exists for `required: true` export entries.
- **Possible side effects:** a log table grows by one row per download; a failed audit write must not block finance.
- **Complexity:** Low.
- **Acceptance criteria:** each of the five download routes leaves a row naming actor and run; a second download inside the limit window is refused with a readable page.
- **Regression tests needed:** route-level test that a successful download writes one row; registry test that every `required` export has an audit call.

**F-PAY-002** · High · Reliability · VERIFIED
- **Files and lines:** `src/lib/automated-payroll/audit.ts:18-54`; `src/lib/automated-payroll/run-service.ts:2899-2904` (phase write), `2943-2986` (published audit row); reader `src/lib/automated-payroll/held-settlements.ts:440, 481`; `supabase/migrations/20260912010000_payroll_audit_trail_append_only.sql:1-20`.
- **Description:** who is still owed held salary is reconstructed from the `automated_payroll_audit` row whose action is `published`. That row is written best-effort, after the run is already marked published; `writeAutomatedPayrollAudit` catches and logs every error. Only the Part 2 stamp uses the required writer (`run-service.ts:2177`).
- **Evidence:** `loadHeldBalances` returns early with `[]` when `newestPublishedDetailByRun()` finds no row (`held-settlements.ts:440-441`); the migration comment states the held balances are rebuilt from these rows ("Losing those rows does not lose a record of a payment — it loses the payment").
- **Root cause:** the money ledger is stored in a log row whose write is non-fatal.
- **Business impact:** if that one insert fails (database blip after the batch commit), a published month has no held record and the held people silently disappear from every later release offer. A loud log line exists, so this is recoverable only if someone reads it.
- **Recommended fix:** write the `published` row with the required writer inside the claim, before the phase write, or write the held roster to its own table in the same step. At minimum retry the insert and surface a failure on the run.
- **Possible side effects:** a publish that cannot record its roster would now refuse; the claim-lost recovery text must still be right.
- **Complexity:** Medium.
- **Acceptance criteria:** a publish whose audit insert fails either fails visibly or is retried; held balances for that run still load.
- **Regression tests needed:** break the audit insert after the phase write and assert the held balance is still reconstructable.

**F-PAY-003** · Medium · Database · VERIFIED
- **Files and lines:** `src/lib/deductions/service.ts:1885-1897`; `:325-375`; `supabase/migrations/20260725130500_deductions_module_publish.sql:94-115, 204`.
- **Description:** a deduction decision is an upsert on `deductions_decisions` (one row per candidate), so the previous decision is overwritten. The only trail is a generic `audit_logs` row carrying `newValues` and no `oldValues`; `deductions_audit` is written only by `supersedeCandidate` and the publish RPCs, never by `recordDecision`. The generic writer swallows failures (`src/lib/admin/audit.ts:555-568`).
- **Evidence:** the audit call at `service.ts:1891-1897` has no `oldValues`, although `existingRow` (status, applied value, amount) is in scope at `:1840-1855`. Compare the outstation approval, which records `oldValues` (`outstation/service.ts:3796-3808`).
- **Business impact:** "what did this deduction charge before he changed it, and who changed it" needs the chain of `newValues` rows to be complete; a missing row cannot be rebuilt. Payroll charges the decision, so this is the money-driving record.
- **Recommended fix:** write the previous status, value and amount with every decision, to `deductions_audit` (append-only) with the required writer.
- **Complexity:** Low. **Possible side effects:** more rows in a table already protected as append-only.
- **Acceptance criteria:** every decision change shows before and after.
- **Regression tests needed:** decide twice, assert two rows each with before and after.

**F-PAY-004** · Medium · Reliability · LIKELY (confirm with a concurrent decide against a publish)
- **Files and lines:** `src/lib/deductions/service.ts:1783-1785` (lock check) and `:1885` (write); trigger `supabase/migrations/20260725115137_deductions_module.sql:121-143` guards the candidate, not the decision.
- **Description:** `recordDecision` reads `locked_at`, then reads the existing decision, then upserts, with no expected-version or compare-and-swap. A publication that locks the candidate between the read and the write, or a second tab, is overwritten (last writer wins). Outstation approval, by contrast, requires `expectedRevision` (`outstation/service.ts:3719`).
- **Evidence:** the trigger named above fires on `deductions_candidates` only; no trigger on `deductions_decisions` checks the candidate's lock.
- **Root cause:** the lock rule is enforced in the app, and the decision table has no revision.
- **Business impact:** a decision could change the amount payroll charges for a line already published to the employee's portal. Only one Super Admin exists today, so exposure is a double click or two tabs.
- **Recommended fix:** add a decision revision (the `updated_at` the reviewer saw) and refuse a stale write; add a trigger refusing a decision write while the candidate is locked.
- **Complexity:** Medium. **Acceptance criteria:** a decide carrying a stale revision returns 409. **Regression tests needed:** two decisions with the same revision, second refused.

**F-PAY-005** · Medium · Reliability · VERIFIED
- **Files and lines:** `src/lib/dispute-center/deduction.ts:544-548` (decided check), `600-683` (withdraw, record, push), `729-763` (refund), `765-785` (decided event written last).
- **Description:** a dispute decision is five or six writes (withdraw line, record decision, push line, recommend or cancel refund, write event, notify) with compensating code for the first failure only. "Already decided" is read from events before any write, and the `decided` event is written after the money moves.
- **Evidence:** the guard at `:544` and the event at `:781` are separate statements with no lock between them.
- **Business impact:** a double submit, or a failure after the money changed but before the event, leaves the case reading open while payroll already charges the new figure; deciding again measures against the changed state (the file's own comment at `:540-542` describes exactly that hazard). The one-live-refund rule is a database constraint, which limits the worst case.
- **Recommended fix:** take a per-case advisory lock, or move the decide into one database function; write the event first as the claim.
- **Complexity:** High. **Acceptance criteria:** two simultaneous decides produce one decision and one refund. **Regression tests needed:** concurrent decide, and a failure injected after the decision write.

**F-PAY-006** · Medium · Code quality (money arithmetic) · LIKELY (confirm with a half-cent probe such as 1.005)
- **Files and lines:** `src/lib/payroll/money.ts:13-16` (adds `Number.EPSILON`); `src/lib/outstation/service.ts:406-408` (`Number(value.toFixed(2))`); `src/lib/daily-deductions/compute.ts:17-19` and `lines.ts:14` (`Math.round(x*100)/100`); 63 more inline `Math.round(... * 100) / 100` in payroll, automated-payroll, deductions, dispute-center, outstation and daily-deductions; helper `roundCurrency` is imported in 39 files.
- **Description:** three rounding conventions coexist. They disagree at half-cent boundaries (`Math.round(1.005*100)` gives 100, `toFixed(2)` gives "1.00", the epsilon form gives 1.01) and on negatives.
- **Business impact:** the same figure computed in two places (an on-screen total versus an export, or a day-rate amount in Daily Deductions versus the Deductions module) can differ by 0.01 per row, which shows up as a reconciliation difference. The reconcile tolerance is 0.5 (`expense-reconciliation.ts`), so it would not be flagged. The file comment at `money.ts:7-10` already names the consolidation as a deferred cleanup.
- **Recommended fix:** one shared money helper (integer piastres or a decimal type like `src/lib/calculator/decimal.ts`) and a lint ban on the inline form; move sums to integer piastres.
- **Complexity:** Medium. **Possible side effects:** figures can move by 0.01 on some rows; run the reconcile command before and after.
- **Acceptance criteria:** one helper; a test pins half-cent and negative behaviour. **Regression tests needed:** parameterised rounding test used by every caller.

**F-PAY-007** · Medium · Architecture · VERIFIED
- **Files and lines:** `src/lib/incentives/` (no `.from(` call in any file); `src/lib/automated-payroll/step-definitions.ts:595` (`incentive` is a typed money column); no import of `incentives/` anywhere in `src/lib/automated-payroll` or `src/lib/payroll`.
- **Description:** the incentive a person is shown (portal tab) is computed on read and stored nowhere. There is no approval, no payout record and no link to the payroll Additions column where HR types the incentive by hand. The owner ruled that typed additions have no ceiling; that is not questioned here.
- **Business impact:** nothing records what the system calculated for a person in a semester, so "paid versus calculated" cannot be reconciled and the figure on the portal can change after the fact when the closing is restated.
- **Recommended fix:** persist the calculated figure per person per semester at a named moment, behind approval, and add a read-only reconciliation beside the typed Additions (the same pattern as the expenses-against-payslips tab). Do not touch the locked scheme.
- **Complexity:** High. **Acceptance criteria:** a stored figure with its inputs and revision; a report of calculated versus paid. **Regression tests needed:** snapshot stays after a closing restatement.

**F-PAY-008** · Medium · Integration · REFUTED on 19 November (UNVERIFIED at the audit, when it needed the portal sales-row builder read, or a production comparison for one rep)
- **Files and lines:** `src/lib/employee-portal/service.ts:3792-3822`; `src/lib/incentives/closing-semester-achievement.ts:1-60`.
- **Description:** a manager's semester achievement is read from the published closing; a rep ("own bound") keeps the portal per-person rows (`allTimeTrend`). The 2026-10-26 incident (60.5% versus 55.8%) came from exactly this divergence for managers. I did not confirm that the rep path reads published months only or that its direct-order handling equals the closing.
- **Business impact:** a rep's pay figure could differ from Monthly Closing for the same months.
- **Recommended fix:** confirm; if different, route reps through the same closing reader or add a parity check to the reconciliation cron.
- **Complexity:** Medium. **Acceptance criteria:** a rep's total equals the closing total for the same rows. **Regression tests needed:** parity test per bound kind.
- **19 November 2026 — Refuted (checked in #401).** A rep's figures come from the closing engine, cut to the months published per line (`src/lib/employee-portal/portal-sales-canonical.ts:222-239`), and `tests/incentive-shown-figures.test.ts:163-169` pins it. One latent difference remains: the rep path divides all sales in the semester window, while the managers' path counts only months that carry a target. It cannot bite today, because every line has a target in every month from July to October 2026. Owner question, his alone: when a semester month has sales but no target, should a rep's figure count those sales? Severity on re-check: Low (latent).

**F-PAY-009** · Medium · Architecture · VERIFIED
- **Files and lines:** `src/lib/automated-payroll/run-service.ts:2560-2579` (`finalizeApproved`) versus `src/lib/payroll/service.ts:1749-1819` (`runPayrollWorkflow`, registry transition plus required audit row); `app/api/payroll/[id]/workflow/route.ts:46`.
- **Description:** three producers write `salary_batches` (batch upload, Copilot, Automated Payroll). Automated publish sets the batch to `approved` with a direct update, without the `payroll:approve` permission, the workflow registry transition or the generic `payroll_batch` audit row; its record is in `automated_payroll_audit` and `salary_batches.approved_by`.
- **Business impact:** "who approved this batch" has two answers depending on engine; tools reading `audit_logs` for `payroll_batch` approvals miss Automated Payroll months.
- **Recommended fix:** write the same generic audit row at publish, and document the supported producer; plan to retire the legacy upload path once unused.
- **Complexity:** Medium. **Acceptance criteria:** every approved batch has one `payroll_batch` audit row. **Regression tests needed:** publish test asserts the row.

**F-PAY-010** · Medium · Functional · LIKELY (confirm by calling the route)
- **Files and lines:** `app/api/admin/daily-deductions/publish/route.ts:26-55`; `supabase/migrations/20261012132430_daily_deductions_per_line_release.sql:303-310` (supersedes the whole published snapshot); registry `access-registry.ts:567`.
- **Description:** the replace-everything publish route is still live and has no caller in `app/` or `src/components`; the owner ruled that release merges and never replaces (`payroll.md`, first Production hook).
- **Business impact:** a direct call by the Super Admin session, or a stale client, supersedes every line released one at a time.
- **Recommended fix:** retire the route or require an explicit "replace" confirmation with a line-count diff.
- **Complexity:** Low. **Acceptance criteria:** no route can supersede the snapshot without naming what is dropped. **Regression tests needed:** route test.

**F-PAY-011** · Medium · Integration · LIKELY (module memory note `closed-payout-month-pays-nobody`; confirm with a late-approved trip on a closed month)
- **Files and lines:** `src/lib/automated-payroll/recommend.ts:534`, `expense-reconciliation-server.ts:64`, `expense-stamp.ts:122`, `src/lib/outstation/expenses.ts:739`.
- **Description:** payroll selects outstation expenses by the trip's own payout month. A trip approved after its payout month was published is read by no later run, and nothing carries it forward. The expenses-against-payslips tab reports gaps but only when opened, and its "may have been carried" is an inference.
- **Business impact:** an approved claim can be reimbursed to nobody, silently.
- **Recommended fix:** a scheduled read-only check that lists approved, unpaid claims whose payout month is published, surfaced in the System Audit daily message. Payroll and expenses stay separate modules.
- **Complexity:** Low. **Acceptance criteria:** such a claim appears in the daily report. **Regression tests needed:** fixture of an approved claim in a closed month.

**F-PAY-012** · Medium · Code quality · VERIFIED
- **Files (lines):** `src/lib/outstation/service.ts` (7,842), `src/components/payroll/payroll-dashboard.tsx` (4,076), `src/lib/automated-payroll/run-service.ts` (3,536), `src/components/outstation/mobile-outstation-wizard.tsx` (2,830), `src/lib/automated-payroll/recommend.ts` (2,388), `app/api/payroll/template/route.ts` (1,947), `src/lib/deductions/service.ts` (1,947), `src/lib/employee-portal/service.ts` (5,629), `src/lib/payroll/service.ts` (1,823).
- **Description:** the transition engine, the publish, the money rules and the workbook builders sit in single files. `run-service.ts` mixes lifecycle, exports, finance sheets and notifications; a 1,947-line API route builds the whole payroll workbook.
- **Business impact:** each change needs the whole file in mind; review is slow and a rule can be missed (the memory index shows repeated incidents of a rule stated in a comment and implemented half).
- **Recommended fix:** split by responsibility (lifecycle, publish, finance exports, step save) behind the existing exports; move the template builder out of the route into `src/lib/payroll/`.
- **Complexity:** High. **Possible side effects:** import-path churn; do it behind the existing tests.
- **Acceptance criteria:** no money file over about 1,500 lines. **Regression tests needed:** the existing 305 tests unchanged.

**F-PAY-013** · Low · Architecture · VERIFIED
- **Files and lines:** `app/api/automated-payroll/runs/[runId]/publish/route.ts:11-22`, `app/api/admin/outstation/held-requests/route.ts:17-34`, `.../[id]/recalculate-distance/route.ts:25-68`, `app/api/dispute-center/cases/[kind]/[ref]/decide/route.ts:20-61`; registry entries use `permission: null, guard: "domain-helper"`.
- **Description:** about 40 handlers in the cluster have no guard in the route file; the guard is the service's first call. Every one I opened has it, so this is not a hole, but a new route that forgets the call has no second line of defence, and `unauthenticatedSessionResponse` is the only route-level check on held-requests.
- **Recommended fix:** a route wrapper that requires a declared guard, and a test that fails for a route with neither a route guard nor a registry domain-helper entry naming a function that exists.
- **Complexity:** Medium. **Regression tests needed:** registry-versus-handler parity test.

**F-PAY-014** · Low · Reliability · LIKELY
- **Files and lines:** `supabase/migrations/20260912050000_automated_payroll_run_transition_claim.sql:51` (15-minute lapse); `run-service.ts:2658-2686` (assembly and gates) before `:2764` (claim).
- **Description:** publish assembles rows and runs every gate before it takes the claim, so the figures written come from a read a few seconds old; a claim older than 15 minutes can be taken over while its first holder is still writing. The stamp comparison and the claim-lost message cover the common cases.
- **Business impact:** a very slow publish (database stall) could be overtaken by a cancel or reopen; the recovery text warns the operator to reconcile by hand.
- **Recommended fix:** re-run the stamp comparison under the claim, and have a long transition renew its claim.
- **Complexity:** Low. **Regression tests needed:** claim-expiry test.

**F-PAY-015** · Low · Functional · VERIFIED on 19 November (UNVERIFIED at the audit, when it needed `pushAcceptedOutstationExpenseToPayroll` read)
- **Files and lines:** `src/lib/outstation/service.ts:3706-3716`.
- **Description:** an approve on a claim already accepted skips the workflow registry check, so a second approve re-runs the push to payroll. The in-payroll check at `:3697-3699` stops it after import; before import it relies on the push being idempotent, which I did not read.
- **Recommended fix:** confirm the push is an upsert keyed on the request; otherwise refuse a re-approve of an unchanged accepted claim.
- **Complexity:** Low.
- **19 November 2026 — Fixed (#315, REC-035).** Approving a claim that is already accepted, with no new comment and its payroll row already queued, now returns “already approved” with no write, push or audit row (`src/lib/outstation/service.ts:3726-3751`). A re-approve that carries a comment still pushes, but the push upserts on the trip (`src/lib/outstation/expenses.ts:1198`), so it changes nothing.

**F-PAY-016** · Low · Functional · VERIFIED
- **Files and lines:** `src/lib/automated-payroll/run-service.ts:667-692`; `app/api/automated-payroll/runs/[runId]/cancel/route.ts`.
- **Description:** cancelling a run is allowed in `ready`, when finance may already have executed the bank files; the carry-forward is released but nothing warns that money may have left. Step saves in `ready` are refused with exactly that reasoning (`:1080-1097`).
- **Recommended fix:** the same refusal or an acknowledgement token for cancel in `ready` once a finance file has been downloaded (which needs F-PAY-001 audit rows).
- **Complexity:** Low.

**F-PAY-017** · Low · Database · LIKELY
- **Files and lines:** `src/lib/automated-payroll/run-service.ts:1224-1257`.
- **Description:** step saves write draft rows without a per-row version, so two sessions editing the same step overwrite each other. The per-cell history table records who wrote what and mitigates the loss of trace.
- **Recommended fix:** a row `updated_at` check on save. Exposure is low while one Super Admin exists.
- **Complexity:** Medium.

Totals: Critical 0 · High 2 · Medium 10 · Low 5.

## 5. Cross-module integrations

| Source → Destination | Shared information | Trigger | Expected result | Implementation | Failure scenarios | Consistency risks | Authorization boundary |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Deductions → Automated Payroll | approved decision amount, applied days | Part 1 and Part 2 step recommend; decision resync | payroll charges the decision | `deductions-source.ts`, `deduction-resync.ts`, `module-sourced-steps.ts` | resync parked when run busy (`resync-outbox.ts`); Part 2 skips resync (`part2_already_confirmed`) | decision after confirm freezes the zero; drift gate and reconcile command catch it | service-level Super Admin |
| Outstation → Automated Payroll | approved expense by payout month | Expenses step; publish stamps trips paid | one payment per trip | `recommend.ts:534`, `expense-stamp.ts`, RPC `phx_import_approved_expenses_to_payroll` | closed payout month pays nobody (F-PAY-011); duplicate hold | no carry-forward ledger for expenses | admin approve Super Admin |
| Dispute Center → Deductions | decision and line withdraw, re-push | decide | charge changes | `dispute-center/deduction.ts:600-683` | non-atomic (F-PAY-005) | event written last | Super Admin |
| Dispute Center → Automated Payroll | refund recommendation | decide on a paid month | Other additions pre-filled | `refunds.ts`, `p2_additions` module-fed | refund already paid | one live refund per case (DB) | Super Admin |
| Sales closing → Incentive | published closing rows | portal load | manager achievement equals closing | `closing-semester-achievement.ts` | closing unreadable shows "No target yet" | rep path uses another reader (F-PAY-008) | `incentive:read` |
| Incentive → Payroll | none | none | none | typed Additions only | no link (F-PAY-007) | calculated versus paid unreconciled | n/a |
| Automated Payroll → Payslips | salary batch and records | publish | employees see payslips | `publishToPayslips`, `notifyPayslipAvailable` | batch half-written; claim lost; notice failure reported not thrown | batch compared record by record before finalising | `payslips:read` plus own-row filter |
| Automated Payroll → Finance | finance sheet, FAB, CIB | download after confirm | files match the confirmed stamp | `assertFileMatchesPart2Confirm` (`run-service.ts:3334`) | no audit row (F-PAY-001) | account fingerprint in stamp refuses a changed bank | finance actor set |
| Deductions → Employee portal | ledger with HR answer | decision, push | employee sees every non-cleared item | `deductions/portal.ts` | none found | outcome derived from decision not line | `employee_profile:read` plus own id |
| Copilot ↔ Automated Payroll | month exclusion | start | no double write to shared decision tables | `run-service.ts:537-564` | read failure refuses | none | CEO, Super Admin |
| Reconciliation cron → System Audit | 22 check results | daily | breaches become issues | `reconciliation-check/route.ts` | ledger write best-effort | none | cron secret |

## 6. End-to-end workflows

**A. Monthly payroll, start to publish (Super Admin).**
1. Open `/admin/automated-payroll`; page redirects non-Super Admin (`app/(admin)/admin/automated-payroll/page.tsx:15-23`). POST `/api/automated-payroll/runs` → `startOrResumeRun` writes `automated_payroll_runs`, audit `run_started`, seeds the recurring non-employee roster.
2. Steps (Part 1: joiners, resignations, held release, deductions tabs, special situations; Part 2: additions, deductions, expenses, held release): PUT step → `saveStep` writes `automated_payroll_draft_rows` and step state under `holdRun`, audit `step_saved`, cell history; POST confirm → `confirmStep` freezes module figures.
3. POST `part1/confirm` → `confirmPart1` claims the run, freezes first instalments, phase `part2`, notifies CEO, Financial Advisor and Finance Manager. Finance downloads Part 1 FAB and CIB files.
4. Decisions made after this point reopen the deduction step through `deduction-resync.ts`; Part 2 cannot confirm while one is open (`run-service.ts:1998-2003`).
5. POST `part2/confirm` → `confirmPart2`: lands parked resyncs, gates (acknowledgement tokens), validates rows, writes the REQUIRED stamp inside the claim (`:2177`), carry-forward, phase `ready`. Finance downloads Part 2 files, matched to the stamp.
6. POST `publish` → `publishToPayslips`: re-assembles, re-validates, compares to the stamp, claims the run, creates and proves the `salary_batches` and `salary_records`, approves the batch, settles carry-forward and held releases, writes phase `published`, stamps paid trips, notifies employees, writes the `published` audit row (F-PAY-002), notifies finance.
Double confirm: refused by `phase` check plus the claim (`:1957-1960`, `claimTransition`). Double publish: second call returns the published run (`:2651-2653`) or is refused by the claim. Two people: claim in the database, run hold for saves; no per-row version (F-PAY-017).

**B. A deduction from evidence to dispute outcome.**
Attendance, CRM visits, plans, leave, outstation trips → connectors (`collect.ts`) write `deductions_candidates` (day collisions held, `proven-worked-days.ts` suppresses proven days) → Super Admin decides (`recordDecision`, F-PAY-003/004) → payroll reads the decision (`deductions-source.ts`), resync if a step was confirmed → push writes the portal line (`deductions_publication_lines`) and notice → employee sees the ledger (`portal.ts`) and disputes any non-cleared item (`dispute-open.ts`) → Super Admin decides in the Dispute Center (accept, reduce, reject; F-PAY-005) → decision and line change, a paid month produces a refund recommendation into Other additions → reconciliation: `payroll:reconcile-deductions` (reports), module-drift gate at Part 2 confirm. Silent-drop risks: a decision after Part 2 confirm (guarded by re-confirm), a leaver's earlier months (known, owner-accepted), a connector failure (named on the page).

**C. Expense claim to payroll.** Field staff submit (`/api/outstation/submit`, evidence, duplicate-trip refusal) → claim waits as `submitted` (never auto-approved) → Super Admin approves with the `updated_at` he saw (`service.ts:3719`) → status written, then the two-photo and workload gate decides the push to `outstation_expenses` → Expenses step reads by payout month → publish stamps trips paid → read-only expenses-against-payslips tab. The status write, the push and the audit row are three steps without one transaction; a failed push leaves an accepted claim that the release path retries when evidence lands.

**D. Incentive.** Portal load → closing rows (managers) or portal rows (reps) → semester window → payout curve (locked) → on-screen figure; HR types the incentive in Additions. Nothing stored (F-PAY-007).

## 7. Duplicated or conflicting business rules

- Three rounding conventions for the same money (F-PAY-006).
- Two readers of a semester achievement: closing for managers, portal rows for reps (F-PAY-008).
- Two engines approving a salary batch with different permission and audit shapes (F-PAY-009).
- Replace-everything and per-line release for Daily Deductions (F-PAY-010).
- Decision charged versus line shown: payroll and the Dispute Center share `charge.ts` by design (owner rule), but the portal line is a third representation that can lag (`approved-is-not-pushed` note); this is the designed state and is reconciled by the reconcile command.
- Held salary: balance derived from audit row versus `automated_payroll_held_entered` for months published before names were kept (owner rule; two sources by design).
- Month window: calendar month versus the 22nd to 21st cycle by pay mode (owner rule, one module `cycle.ts`).

## 8. Owner-locked — decision records

- **One Super Admin builds, confirms, publishes, decides deductions and decides disputes** (`permissions.ts:8-16`, comment at `deductions/permissions.ts:18-21`, "a known, owner-visible judgment call"). Risk noted: no maker-checker on money. The code already names a single function to change if the owner splits it.
- **Typed payroll Additions have no ceiling** (`payroll.md`, 2026-09-15). Risk noted: a typed figure has no ceiling and, with F-PAY-007, no calculated figure beside it. Not proposed for change.
- **A held payroll row is dropped at publish with no salary record** (`payroll.md`). Risk noted: the permanent record is the audit row (F-PAY-002 is about that row's write, not the rule).
- **Reject on an undecided disputed deduction approves it for payroll** (2026-11-13). Risk noted: a reject click moves money; the case event records it (`deduction.ts:650-674`).
- **A decision is what payroll charges, not the published line** (2026-10-09). Risk noted: the employee's portal can differ from the sheet until pushed.
- **The Office golden rule and the two protected files** were not opened for assessment.

## 9. Not inspected, and why

- **Rendered screens and browser behaviour** (fits-the-screen, 375px, square edges): no dev server or browser was run (README rule). UX observations here are from code only: refused downloads render a readable HTML page (`src/lib/automated-payroll/http.ts:62-100`), payroll downloads are plain anchors, the step lock is both browser-side and server-side (`run-service.ts:1091-1097`). Needs a role sweep at desktop and 375px.
- **Database state:** no query was run. Row counts, whether `deductions_decisions` has a lock trigger beyond the migrations read, live RLS on `expense_claims`, and whether production holds any `published` audit row missing for a published run (the F-PAY-002 check) are unverified.
- **Line-by-line arithmetic** in `recommend.ts`, `assemble.ts`, `split.ts`, `calculations.ts` and the deduction connectors (`crm.ts`, `vacation.ts`, `dsm-no-record.ts`): sampled by rules and size, not traced. Needs the test suite and a month of data.
- **`src/lib/outstation/service.ts`** beyond the approve, reject and held-list functions; the chained-journey and fare logic (`chained-journey.ts`, `train-fares-data.ts`) not reviewed.
- **Calendar and weekly-digest dispute kinds**, private-calendar disputes, and `/api/attendance/disputes`: read at the guard level only.
- **Handlers not opened** (about 110 of the 147): the table in section 4 samples 33. Every unopened handler in these groups is listed in the registry with a guard class but was not read.
- **The 22 reconciliation checks** in `src/lib/reconciliation/`, `finance/command-center.ts` queries, the Payroll Copilot engine, the statutory summary and insurance-wage import internals.
- **Components:** `payroll-dashboard.tsx`, `recommendation-step.tsx`, `automated-payroll-wizard.tsx`, outstation components were measured for size only.
- **Token and public surfaces:** none found in this cluster (`app/payslips` requires a session; no payslip share link route exists in `_all-api-routes.txt`). Anything under `app/api/hiring-pack/bank-account-letter` belongs to another cluster.
