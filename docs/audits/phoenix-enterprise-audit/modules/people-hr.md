# Cluster audit — People and the HR lifecycle, organisation, time off and attendance (prefix `HR`)

Baseline: `origin/main` at the audit commit (13 November 2026). Read-only audit; nothing was run, queried or changed. All
observations are from code, migrations and documents. UX statements are code-based (no browser was opened).

## 1. Cluster summary

**What it is.** The people core of Phoenix: the employee master record and everything that happens to it over a
career — hire, probation, confirmation, contract renewal, leave, excuses, attendance, calendars, resignation and exit —
plus the organogram and seat model that places each person, the HR team's own working tools (command centre, reminders,
daily/weekly reports, retention) and the field-force absence and compliance boards.

**Size.** About 98 page routes (admin shell, workspace shell, employee portal) and 98 API route handlers in the named
groups (employees 9, attendance 25, vacations 16, vacation 2, probation 18, milestones 7, resignations 5, retention 1,
excuses 4, private-calendar 7, calendar 2, hr-reminders 3, hr-ops-reports 7, contracts 2), plus the people handlers under
`app/api/admin/` and `app/api/employee-portals/`. 25 domain folders under `src/lib/` hold roughly 100,000 lines
(vacation 13.5k, attendance 12.2k, employees 12.2k, probation 8.2k, employee-360 6.7k, private-calendar 6.4k,
hr 5.5k, field-workforce-compliance 4.9k, milestones 4.4k, early-birds 3.5k, hr-ops-reports 3.9k, resignations 3.7k);
the 20 matching component folders add at least 38,000 lines. Biggest files: `src/lib/vacation/service.ts` 7,592;
`src/components/employees/employee-management.tsx` 4,787; `src/lib/employees/employee-directory.ts` 3,277;
`src/components/employee-360/employee-360-view.tsx` 2,921; `src/lib/resignations/service.ts` 2,536;
`src/components/vacation/vacation-report.tsx` 2,490; `src/lib/employee-360/deep-service.ts` 2,132;
`src/lib/attendance/digest-service.ts` 2,013.

**Condition.** Mature and carefully reasoned: permission checks are present on every mutation route opened (one inline
role-string gate, see F-HR-013), CSRF is enforced centrally in `proxy.ts`, the dangerous multi-table moves that matter
most (resignation from the Employees page, paid-leave approval, contract renewal, early-birds close) are database
functions with locks or compare-and-swap, and the comments record owner rulings thoroughly. The weaknesses are
structural rather than careless: the employee master has no general change history (F-HR-001); the hire path and the
"complete a resignation" path are chains of independent writes with no compensation (F-HR-002, F-HR-003); probation
runs on two parallel models joined by a mirror (F-HR-005); leave is read directly from its table by about forty files
and the "is this a working day" rule exists in at least six places (F-HR-007, F-HR-008); and several files are very
large. Where a lifecycle step depends on a person remembering something, it is called out in section 6.

## 2. Module records

Common to all records: Primary users are named per record; "Connected modules" lists the main neighbours only.
Navigation entries are taken from the page tree; the exact rail placement is the navigation cluster's record.

### HR-01 — Employee master and directory
- **Location:** `src/lib/employees/` (50 files, 12.1k lines), `src/components/employees/`, `app/(admin)/employees/` (+ `record-gaps`), `app/employee-portals/employees/`, `app/api/employees/` (9 routes), `app/api/imports/employees/*` (import, not audited here), `app/(admin)/admin/people-management/`.
- **Parent / submodules:** none / HR-01a directory cache and reads (`employee-directory.ts`), HR-01b hire chain and access provisioning (`access-provisioning.ts`, `vacancy-closer.ts`), HR-01c CV, photo and hiring-documents card, HR-01d master workbook export and import preview, HR-01e record gaps, HR-01f seat transfer (`seat-transfer.ts`).
- **Purpose:** the master data every other module reads — identity, manager, line, area, seat, pay flags, status.
- **Primary users:** HR Operations seat (record keeping, salary-blind), Talent Acquisition (hire), Super Admin; CEO and managers read.
- **Main features:** list/search/edit, add employee (with CV and offer/candidate hand-over), import preview, XLSX master export, CV upload and bulk upload, profile photo, resign / decline-offer / seat-transfer launchers, record gaps board, national-id autofill, nickname/display-name resolution.
- **Database:** `employees`, `employee_compensation`, `employee_residence_location` (via `upsertEmployeeResidenceLocation`), `app_auth_users`, `position_vacancies`, `ats_candidates`, `ats_applications`, `ats_files`, views `au_v_org_tree`, `au_v_line_area_map`, `au_v_regions`; triggers on `employees` for vacancy autofill, terminal lifecycle flags, hr_id immutability, salary change log (`20260924175023_employee_salary_change_log.sql`).
- **API:** `/api/employees` GET/POST, `/[hrId]/{cv,photo,resign,decline-offer,seat-transfer}`, `cv-staging`, `next-hr-id`, `template`.
- **Connected:** HR-07 resignations, HR-11 probation, HR-14 organogram, payroll, recruitment (offer outcome sync), new-hire mailboxes, CRM identity.
- **Shared components:** `form-kit`, `person-photo`, salary-blind helpers.
- **Business rules:** `.claude/rules/employees.md` (display name vs legal name, `namesByHrId`, salary-blind seat, import never changes a held title, directory cache window).
- **Navigation:** admin rail People/HR drawer and hub card (`people-management`); portal rail for managers.
- **Access:** `employees` read/update/create/import/export; create is checked separately from update (`app/api/employees/route.ts:100-114` area); salary-blind seat has money keys stripped server-side.
- **Problems:** F-HR-001, F-HR-002, F-HR-016, F-HR-020, F-HR-021, F-HR-025.
- **Status:** Audited (route, directory write path, access); the import and CV bulk code were only skimmed.
- **Evidence:** `app/api/employees/route.ts:97-316`; `src/lib/employees/employee-directory.ts:2984-3086`.

### HR-02 — Lifecycle workflow registry glue
- **Location:** `src/lib/employee-lifecycle/workflow.ts` (90 lines).
- **Purpose:** maps resignation, probation and contract statuses to workflow-registry keys and asserts a transition is allowed (`assertWorkflowRegistryRuntimeTransition`).
- **Users:** system. **Features:** status-to-key mapping only. **Database:** workflow registry tables (owned by the platform cluster). **Connected:** HR-07, HR-11, HR-13.
- **Rules / navigation / access:** none of its own. **Problems:** none found. **Status:** Audited. **Evidence:** `workflow.ts:1-90`.

### HR-03 — Employee 360
- **Location:** `src/lib/employee-360/` (21 files, 6.7k), `src/components/employee-360/`, `app/(admin)/employee-360/` (+ `[hrId]`), `app/employee-portals/employee-360/` (index and `[hrId]`, 424-line page).
- **Purpose:** one role-tailored report per field-force person (sales, double visits, expenses, coaching, team health).
- **Users:** every manager rung up to CEO and Super Admin; HR Operations and Training Manager see records without another person's incentive/device money (`canViewPersonMoney`).
- **Features:** searchable card list with manager-subtree filter, per-role report, re-hire carries earlier field work (not sales), "No data" rather than zero.
- **Database:** `employees`, `app_auth_users`, `coaching_reports(_summary)`, `coaching_score_items`, `deductions_candidates`, `outstation_expense*`, `phoenix_crm_plans`, `pm_product_assignments`, `source_of_sales_products`, view `au_v_employee_seat_drift`, `au_v_line_area_map`.
- **API:** no API group; server-rendered pages calling domain functions. **Connected:** sales closing, CRM, outstation, coaching, org.
- **Rules:** `.claude/rules/employee-360.md`. **Navigation:** admin rail and portal rail. **Access:** `guardSeatPage` plus `resolveEmployee360VisibleRows` (scope by role and tree).
- **Problems:** F-HR-016 (file size). **Status:** Partial — list page and access read; `deep-service.ts` figures not re-derived. **Evidence:** `app/(admin)/employee-360/page.tsx:1-60`.

### HR-04 — HR command centre, hub and HR landing logic
- **Location:** `src/lib/hr/` (7 files, 5.5k: `command-center.ts` 1,767; `job-workbook.ts` 989; `today-tasks.ts` 945; `talent-acquisition-logic.ts` 884), `src/components/hr/`, `app/(admin)/admin/hr-command-center/`, `app/(admin)/admin/people-management/`.
- **Purpose:** the HR seats' landing pages, task list, on-vacation-today strip, conversion boards, job workbooks.
- **Users:** HR Operations, Talent Acquisition, Super Admin. **Database:** reads many (employees, vacation, probation, recruitment). **Rules:** employees.md (owner-locked landing page design, drawers expanded for the office coordinator).
- **Navigation:** hub card; the hub page itself has no umbrella permission and relies on per-card filtering (`people-management/page.tsx:25-29` comment). **Problems:** F-HR-016, F-HR-020. **Status:** Partial.

### HR-05 — HR Reminders
- **Location:** `src/lib/hr-reminders/` (6 files, 1.2k), `src/components/hr-reminders/`, `app/(admin)/hr-reminders/`, `app/api/hr-reminders/` (3 routes).
- **Purpose:** the HR team's shared notes — private, shared with named people or whole team; HR Manager reads all, only author edits; comments.
- **Database:** `hr_reminders`, `hr_reminder_comments` (service-role only, so the service is the boundary; foreign-note requests answer 404). **Access:** `hr_reminders` resource. **Rules:** employees.md. **Problems:** none found. **Status:** Audited (routes and service header). **Evidence:** `service.ts:1-12`.

### HR-06 — HR Daily and Weekly Reports (`hr-ops-reports`)
- **Location:** `src/lib/hr-ops-reports/` (17 files, 3.9k), `src/components/hr-ops-reports/`, `app/(admin)/hr-reports/`, `app/api/hr-ops-reports/` (7 routes).
- **Purpose:** an office specialist builds a daily/weekly report of field and office absences; she confirms/rejects/recommends days; the HR Manager decides; a decision feeds deductions.
- **Database:** `hr_ops_report_lines`, `deductions_candidates`, RPC `phx_hr_ops_bridge_digest_day`, unique index `hr_ops_report_lines_one_approved_day`. **Access:** `hr_ops_reports` read/approve. **Rules:** employees.md (degraded builds cannot be submitted; actor columns via `hrIdForStorage`).
- **Connected:** HR-18 attendance digest, deductions, HR-24 private calendar. **Problems:** F-HR-008. **Status:** Partial.

### HR-07 — Resignations and exit
- **Location:** `src/lib/resignations/` (7 files, 3.7k; `service.ts` 2,536), `src/components/resignations/`, `app/(admin)/resignations/`, `app/employee-portals/resignations/`, `app/api/resignations/` (5 routes), `app/api/employees/[hrId]/{resign,decline-offer}`.
- **Purpose:** record, review and complete an exit; open the replacement vacancy; vacate the seat; switch off access on the effective date; cancel or reject restores the person.
- **Users:** HR/Talent Acquisition (create), Super Admin (decide), CEO (read), employee (own).
- **Features:** submit, mark review, approve, reject, cancel, reopen, complete, change dates, SLA reminders, history export, CRM-work-after-last-day warning, declined-offer shortcut, payroll resignation candidates.
- **Database:** `employee_resignations`, `payroll_resignation_candidates`, `position_vacancies`, `employees`, `app_auth_users`, `user_access_profiles`, `audit_logs`; RPCs `phx_resign_employee_and_open_vacancy`, `phx_decline_offer_and_open_vacancy`, `phx_restore_employee_after_cancelled_resignation`, `phx_vacate_au_seats_for_employee`.
- **Rules:** employees.md (seat vacated on last working day + 1; cancel gives the job back; line move is a transfer; no clearance checklist).
- **Access:** `resignations` create/read/update/export with per-record `canSeeEmployee` inside the workflow. **Problems:** F-HR-003, F-HR-004, F-HR-020. **Status:** Audited.
- **Evidence:** `service.ts:2247-2470`, `app/api/employees/[hrId]/resign/route.ts:57-87`.

### HR-08 — Retention register
- **Location:** `src/lib/retention/` (2 files, 0.7k), `src/components/retention/`, `app/(admin)/retention/`, `app/api/retention/` (1 route: GET, POST, PATCH).
- **Purpose:** confidential stay discussions and exit interviews with themes and a roll-up. **Users:** Super Admin (all), CEO (read/export).
- **Database:** `hr_retention_conversations`, `hr_retention_conversation_themes`, `hr_retention_themes`. **Access:** `retention` resource. **Problems:** F-HR-011, F-HR-015. **Status:** Audited.

### HR-09 — Retention risk (silence detector)
- **Location:** `src/lib/retention-risk/` (8 files, 1.4k), `src/components/admin/retention-risk-band.tsx`, crons `retention-risk-sweep`, `retention-risk-pre-payroll`.
- **Purpose:** computed signal "rep silent for 3+ working days" from CRM visits, Phoenix CRM work and approved leave; notifies managers. Distinct from HR-08 (people notes) and HR-10 (deadlines).
- **Database:** `v2_vacation_requests`, CRM visits mirror, Phoenix CRM evidence; no own tables seen. **Rules:** employees.md (CRM work counts as activity). **Problems:** none found. **Status:** Partial.

### HR-10 — Lifecycle risk (contract and probation deadlines)
- **Location:** `src/lib/lifecycle-risk/metrics.ts` (211 lines). **Purpose:** pure windows/alerts for contract anniversaries and probation ends feeding dashboards (HR, CEO, admin, needs-you).
- **Problems:** F-HR-023 (own Cairo-day helper pattern lives beside it). **Status:** Audited.

### HR-11 — Probation (cases, evaluations, intelligence, tracker)
- **Location:** `src/lib/probation/` (39 files, 8.2k; `service.ts` 1,774; `intelligence/` 33 files), `src/components/probation/`, `app/(admin)/probation/` (+ `analytics`, `dashboard`, `cases/[caseId]`), `app/(admin)/admin/{ceo-probation,probation-settings,probation-tools}`, `app/employee-portals/probation/` (+ `feedback/[dvDayId]`), `app/api/probation/` (18 routes), cron `probation-milestones`.
- **Purpose:** 90-day probation for Medical Representatives: reminders, double-visit feedback tasks, structured assessments (HR, SFE, managers), scorecards, consolidated report, decision (pass / terminate) with side effects.
- **Users:** HR, Super Admin, CEO decision dashboard, line managers, the rep (feedback), evaluators.
- **Database:** `probation_cases`, `probation_assessments`, `probation_dv_days`, `probation_dv_visits`, `probation_feedback(_versions)`, `probation_development_actions`, `probation_config`, `probation_dv_ingest_issues`, `probation_provisioning_failures`, legacy `employee_probation`, `probation_evaluations`, `probation_history`, `notification_events/deliveries`, `deductions_decisions`.
- **Rules:** `.claude/rules/probation.md` (Day 30/60/75 emails go to the Super Admin alone; sales are the territory figure; overdue decision stays on tracker).
- **Problems:** F-HR-005, F-HR-006, F-HR-024. **Status:** Audited (service decision path and provisioning); scoring math not re-derived.
- **Evidence:** `service.ts:1662-1774`; `intelligence/decision.ts:172-238`; `provisioning.ts:1-60`; `intelligence/cases.ts:310`.

### HR-12 — Milestones (birthdays, anniversaries, cards)
- **Location:** `src/lib/milestones/` (10 files, 4.4k), `src/components/milestones/` (`milestones-workspace.tsx` 1,979), `app/(admin)/milestones/`, `app/employee-portals/milestones/`, `app/api/milestones/` (7 routes), job `runMilestoneDueNotices` in the daily route.
- **Purpose:** who is due a milestone, printable card with an editor (admin) and a rep self-service card editor (portal copy), print marks.
- **Database:** `milestone_card_prints`, `milestone_notice_marks`; reads employees. **Access:** `milestones` read/export (print is Super Admin only). **Rules:** probation.md (the rep's editor deliberately copies the admin geometry). **Problems:** none found. **Status:** Partial.

### HR-13 — Contracts (renewal)
- **Location:** `src/lib/contracts/` (7 files, 1.3k), `src/components/contracts/`, `app/(admin)/contracts/` (+ `recommend/[hrId]`), `app/employee-portals/contracts/`, `app/api/contracts/` (2 routes), `app/api/notifications/contract-renewals`.
- **Purpose:** annual contract renewal requests, manager recommendation, HR/Super Admin decision, reminder candidates.
- **Database:** `contract_renewal_requests`, `employee_contracts`, `employees`; RPCs `phx_create_contract_renewal_request`, `phx_apply_contract_renewal_workflow`. **Rules:** employees.md note that contract dates are unused company-wide; anniversary math keys off the recorded renewal date. **Problems:** F-HR-023. **Status:** Partial.

### HR-14 — Organogram and org helpers
- **Location:** `src/lib/org/` (7 files, 1.0k), `src/lib/reports/organogram*.ts` (the report builders, shared with the reports cluster), `src/components/organogram/` (`org-chart.tsx` 1,652), `app/(admin)/organogram/`, `app/(admin)/workspace/organogram/` (retired redirect), `app/employee-portals/organogram/`.
- **Purpose:** the chart of seats (EU/AU seat model), vacancy rows, "view as of month", manager filter, audience/WhatsApp contact, XLSX.
- **Database:** `au_v_org_tree`, `au_v_employee_seat_drift`, `au_v_regions`, `au_f_org_tree_as_of(date)`. **Rules:** `.claude/rules/org.md` (EU organogram is the source of truth; Cairo Pedia is empty on purpose; sales-only seats off the chart).
- **Problems:** F-HR-017. **Status:** Audited at module level (chart internals not read). **Evidence:** `app/(admin)/workspace/organogram/page.tsx:1-26`.

### HR-15 — Workforce seat logic, classification and HR-id helpers
- **Location:** `src/lib/workforce/` (4 files, 0.7k), `src/lib/workforce-classification.ts` (838), `src/lib/hr-id.ts` (87), `src/lib/employees/hr-id-helper.ts`.
- **Purpose:** pure seat-key/continuity and hierarchy rules (29 importers for `hierarchy-resolver`), node classification (who counts for login, headcount, payroll portal, organogram), canonical HR-id keys with the legacy alias.
- **Layering:** HR-14 reads the AU seat database model; HR-15 is the older TypeScript seat vocabulary used by sales/plans. `docs/area-unification/vacancy-models.md` records the two vacancy models as deliberate. **Problems:** F-HR-009. **Status:** Audited at signature level.

### HR-16 — Field workforce compliance
- **Location:** `src/lib/field-workforce-compliance/` (14 files, 4.9k), `src/components/field-workforce-compliance/`, `app/(admin)/admin/field-workforce-compliance/` (+ `visits/[hrId]/[date]`), `app/api/admin/field-workforce-compliance/`.
- **Purpose:** monthly matrix of each field person's days (visits, vacation, N = no activity), classifier, recommendations for deduction, head-office attendance panel, archive.
- **Database:** `ireports360_visits` mirror (historical), Phoenix CRM evidence, `v2_vacation_requests`; archive tables via archive.ts. **Rules:** org.md (today is never judged). **Problems:** F-HR-008, F-HR-024. **Status:** Partial.

### HR-17 — Vacation and leave
- **Location:** `src/lib/vacation/` (31 files, 13.5k; `service.ts` 7,592), `src/components/vacation/`, `app/(admin)/leave-management/` (+ `vacation-control`, `vacation-decision/[id]`, `vacation-report`, `vacation-request`), `app/(admin)/admin/{vacation-report,approvals/vacation,approvals/vacation-day-work,finance-leave-management}`, `app/(admin)/workspace/leave-management/*`, `app/employee-portals/{vacation-request,vacation-report,vacation-control,approvals/vacation,visits/vacation-day-requests}`, `app/api/vacations/` (16), `app/api/vacation/` (2), daily job `runVacationSlaDaily`.
- **Purpose:** request, evidence, multi-step approval, balance, payment split (paid/unpaid), reports, weekly-off policy by job title, holidays (national and company), who-else-is-off, signed email decision links, XLSX audit export.
- **Database:** `v2_vacation_requests` (+ approval steps, events, attachments tables), `attendance_annual_balance_charges`, `attendance_holiday_overrides`, `payroll_copilot_vacation_settlements`, weekly-off policy and holiday tables, RPC `phx_apply_vacation_paid_approval` (advisory lock per employee + status compare).
- **Rules:** `.claude/rules/time-off.md` (recomputed balances, field chain Medical Rep → DM → RM → NSM → HR, HR team has one approval, return for edit, compensatory leave dated, deduction can be taken from annual leave).
- **Access:** `leave` create/read/approve/update/export/delete asserted inside the service (`service.ts:460, 3563, 3657, 5111, 6629, 6911`). **Problems:** F-HR-007, F-HR-010, F-HR-018, F-HR-019. **Status:** Audited (create, decide, permission lines); balance math read only for constants.
- **Evidence:** `service.ts:4636-4780`, `calculations.ts:21-35`.

### HR-18 — Attendance (fingerprint punches, mapping, policies, reports, weekly digest)
- **Location:** `src/lib/attendance/` (43 files, 12.2k), `src/components/attendance/`, `app/(admin)/attendance/` (analytics, device-user-mapping, disputes, employee-day-report, exceptions, fingerprint-report, holiday-calendar, monthly-summary, policies, weekly-review), `app/employee-portals/attendance/` (+ `digests`), `app/api/attendance/` (25), cron `attendance-weekly-digest`, `local-attendance-agent/`.
- **Purpose:** ingest device punches, map device users to employees, judge days against schedule, plan-office-day and approved leave/excuses, exceptions, weekly digest and review, deduction candidates.
- **Database:** `attendance_raw_punches`, `attendance_device_user_map`, `attendance_device_user_latest_punch`, `attendance_exceptions`, `attendance_policy_groups/rules`, `attendance_digest_*`, `attendance_weekly_digests`, `attendance_settlements`, `deductions_candidates/decisions`, `employee_plan_headers`, `v2_excuse_requests`, `v2_vacation_requests`; RPC `phx_insert_attendance_raw_punches` (batches of 250).
- **Access:** punch ingest by one shared agent token (`requiredTokenAuthorized`, no dev bypass); setup routes `employees:update` plus `assertAttendanceSetupPermission`; day-report decisions Super Admin by role string. **Problems:** F-HR-008, F-HR-013, F-HR-022. **Status:** Audited (ingest route, agent README, permission scan); digest and report maths not re-derived.
- **Evidence:** `app/api/attendance/raw-punches/route.ts:250-392`; `local-attendance-agent/README.md`.

### HR-19 — Excuses
- **Location:** `src/lib/excuses/` (2 files, 1.3k), `app/(admin)/workspace/excuses`, `app/employee-portals/{excuses,approvals/excuse}`, `app/(admin)/admin/approvals/excuse`, `app/api/excuses/` (4).
- **Purpose:** half-day permission requests by Head Office staff to their direct manager only; DM/RM never decide; SLA job; Super Admin can reassign a stuck approver.
- **Database:** `v2_excuse_requests`. **Access:** inside the service (`employee_profile:read` + eligibility); the two POST routes carry no assertion of their own. **Problems:** none found beyond F-HR-007 (separate request pipeline from leave). **Status:** Audited.

### HR-20 — Field absence calendar
- **Location:** `src/lib/field-absence/` (5 files, 1.1k), `src/components/field-absence/`, `app/(admin)/admin/field-absence`, `app/employee-portals/field-absence`. **Purpose:** names a field person on a finished working day when no source holds any record; today shown as "so far"; no alert sent.
- **Database:** `au_v_org_tree`, `au_v_seat_occupancy_all`, plus the CRM/leave/punch evidence readers. **Rules:** time-off.md, org.md. **Access:** `field_absence` read. **Problems:** F-HR-008. **Status:** Partial.

### HR-21 — Early Birds
- **Location:** `src/lib/early-birds/` (18 files, 3.5k), `src/components/early-birds/`, `app/(admin)/admin/early-birds`, `app/employee-portals/{early-birds,approvals/early-bird}`.
- **Purpose:** fortnightly ranking of districts/reps by start-of-day time and consistency; winners, decisions, hall of fame. Uses a rep's first Phoenix CRM visit as the day-start clock.
- **Database:** `early_birds_candidates/decisions/winners/period_snapshots/national_winners`; RPCs `phx_close_early_birds_period`, `phx_decide_early_birds_candidate`. **Status:** Partial; **Problems:** none found. Relationship to HR-18: a separate recognition feature that reads work evidence, not punches (deliberate split).

### HR-22 — HR calendar
- **Location:** `src/lib/hr-calendar/` (3 files, 0.3k), `src/components/hr-calendar/`, `app/(admin)/hr-calendar/`. **Purpose:** birthdays, work anniversaries and weekly-off view built from employees and milestone periods. **Access:** `hr_calendar` read; print links need `milestones:export`. **Problems:** F-HR-008, F-HR-014. **Status:** Audited.

### HR-23 — Company calendar
- **Location:** `src/lib/calendar/` (2 files, 0.7k), `app/(admin)/admin/company-calendar`, `app/api/calendar/` (2). **Purpose:** company events with audience scope, merged with leave, plans, holidays. **Database:** `company_calendar_events`, `employee_plan_headers/items`, `v2_vacation_requests`. **Problems:** none found. **Status:** Partial.

### HR-24 — Private calendar (incl. disputes and review requests)
- **Location:** `src/lib/private-calendar/` (21 files, 6.4k), `src/components/private-calendar/`, `app/(admin)/workspace/private-calendar`, `app/(admin)/admin/{private-calendars,private-calendar-disputes}`, `app/employee-portals/private-calendar`, `app/api/private-calendar/` (7), cron `private-calendar-gap-notice`.
- **Purpose:** one person's month: every source folded onto each day (visits, plans, leave, excuse, trip, interview), no-activity engine, review requests and disputes, weekly gap notice, premium PDF.
- **Database:** `private_calendar_data_disputes`, `private_calendar_dispute_messages`, plus readers of `employee_plan_headers`, `v2_excuse_requests`, `v2_vacation_requests`. **Rules:** `.claude/rules/private-calendar.md`. **Access:** `employee_profile:read` + `attendance:read` in the workspace; company view `deductions:read`; disputes decided by Super Admin only. **Problems:** F-HR-007, F-HR-008. **Status:** Audited (disputes, service gates).
- **Evidence:** `disputes.ts:240-300`, `service.ts:428-443, 652-657`.

### HR-25 — PV Training Evidence
- **Location:** `src/lib/pv-training/` (3 files, 0.4k), `app/employee-portals/pv-training-evidence`, 30 scanned sheet images under `assets/pv-training-sheets/` (2.2 MB). **Purpose:** the QPPV searches an attendee's name and sees the signed sheet. **Access:** HR id A-3 only (owner-locked, section 8). **Problems:** none found as a defect. **Status:** Audited.

### HR-26 — Local attendance agent (punch source)
- **Location:** `local-attendance-agent/` (README read only, per the brief). **Purpose:** a Windows service reads the fingerprint device database and posts batches to `/api/attendance/raw-punches`; a separate browser token powers the "Sync Now" button on the mapping page. **Problems:** F-HR-022. **Status:** Partial (README only).

## 3. Feature list

| Feature | Module | Who uses it | Where reached | Notes |
| --- | --- | --- | --- | --- |
| Employee list, search, edit | HR-01 | HR Ops, TA, Super Admin | `/employees`, `/api/employees` | Salary-blind seat: money keys dropped server-side |
| Add employee (with CV, offer or candidate hand-over) | HR-01 | TA, Super Admin | `/employees`, POST `/api/employees` | Chain: save, link offer/candidate, login, CV, mailbox task |
| Employee import with change preview | HR-01 | HR Ops | `/api/imports/employees/*` | Never changes a held title |
| Employee master XLSX export | HR-01 | HR Ops, Super Admin | employees page | Unprotected sheets (owner-locked) |
| CV upload, bulk upload, download | HR-01 | HR | `/api/employees/[hrId]/cv`, `cv-staging` | 15 MB, proxy excluded |
| Profile photo upload/normalise | HR-01 | HR, employee | `/api/employees/[hrId]/photo` | Cut by `normalizeEmployeePhoto` |
| Resign (immediate, transactional) | HR-01/07 | HR | POST `/api/employees/[hrId]/resign` | Needs three permissions |
| Decline offer shortcut | HR-01/07 | HR | POST `/decline-offer` | Payroll toggle |
| Seat transfer | HR-01 | HR | `/seat-transfer` | Line move is a transfer |
| Next HR id, import template | HR-01 | HR | `/next-hr-id`, `/template` | |
| Record gaps board | HR-01 | HR | `/employees/record-gaps` | Shows existence, never numbers |
| People Management hub | HR-04 | admin shell | `/admin/people-management` | Cards filtered per permission |
| HR command centre, today list, conversion boards | HR-04 | HR seats | `/admin/hr-command-center`, portal landing | |
| HR reminders (private/shared notes, comments) | HR-05 | HR team | `/hr-reminders`, `/api/hr-reminders` | Manager reads all |
| HR daily/weekly report build, review, decide, price | HR-06 | HR specialist, HR Manager | `/hr-reports`, `/api/hr-ops-reports/*` | Rebuild is manual and scheduled |
| Resignation list, submit, workflow actions | HR-07 | HR, Super Admin | `/resignations`, `/api/resignations/*` | |
| Resignation date change | HR-07 | Super Admin | `/api/resignations/[id]/dates` | |
| Resignation history export | HR-07 | HR, Super Admin | `/api/resignations/export` | Per-tab export kept |
| CRM work after last day check | HR-07 | HR | `/api/resignations/crm-work-after` | |
| Resignation SLA reminders | HR-07 | system | daily route | |
| Retention conversations (stay, exit), themes, roll-up | HR-08 | Super Admin, CEO | `/retention`, `/api/retention` | |
| Retention-risk signals and notices | HR-09 | managers | crons, admin band | |
| Contract and probation deadline tiles | HR-10 | HR, CEO | dashboards | |
| Probation tracker, case page, dashboard, analytics | HR-11 | HR, CEO, managers | `/probation*`, `/admin/ceo-probation` | |
| Probation feedback (double visit) tasks | HR-11 | evaluators, rep | portal `probation/feedback/[dvDayId]` | |
| Probation assessments HR/SFE, scorecards, decision, report | HR-11 | HR, SFE, CEO | `/api/probation/cases/[caseId]/*` | |
| Probation settings, tools, backfill | HR-11 | Super Admin | `/admin/probation-*`, `/api/probation/{config,backfill}` | |
| Probation Day 30/60/75 emails | HR-11 | The Super Admin alone | cron `probation-milestones` | Owner-locked |
| Milestone due list, card editor, print, history, seen | HR-12 | Super Admin, rep (own card) | `/milestones`, `/api/milestones/*` | |
| Contract renewal request, recommendation, workflow | HR-13 | HR, managers | `/contracts`, `/api/contracts` | |
| Contract renewal reminder email | HR-13 | system | `/api/notifications/contract-renewals` | |
| Organogram chart, as-of month, filters, audience, XLSX | HR-14 | everyone by scope | `/organogram`, `/employee-portals/organogram` | |
| Employee 360 list and per-person report | HR-03 | managers up to CEO | `/employee-360`, portal | |
| Field workforce compliance matrix, visits drill, archive | HR-16 | Super Admin, HR | `/admin/field-workforce-compliance` | |
| Vacation request form with evidence | HR-17 | every employee | `/employee-portals/vacation-request`, `/leave-management/vacation-request` | Compensatory needs event photo |
| Vacation approvals (manager, HR, return for edit, override) | HR-17 | managers, HR | `/approvals/vacation/[id]`, `/leave-management/vacation-decision/[id]`, `/api/vacations/*` | Signed email links |
| Vacation report, company report, XLSX | HR-17 | HR, managers | `/vacation-report`, `/api/vacations/*` | |
| Vacation control, weekly-off policy by job title | HR-17 | HR | `/leave-management/vacation-control` | |
| Holiday confirmation and overrides | HR-17/18 | HR | `/attendance/holiday-calendar` | |
| Sick/compensatory evidence review | HR-17 | HR | attachments routes | Append-only history |
| Who is on vacation today strip | HR-17/04 | HR landing | landing | |
| Vacation SLA daily job | HR-17 | system | daily route | |
| Fingerprint punch ingest | HR-18/26 | agent | POST `/api/attendance/raw-punches` | Token door |
| Device-user mapping (manual, XLSX upload, sync now, agent start) | HR-18 | HR | `/attendance/device-user-mapping`, `/api/attendance/*` | |
| Fingerprint report, monthly summary, analytics, exceptions, disputes | HR-18 | HR, hierarchy viewers | `/attendance/*` | |
| Employee day-by-day report and fingerprint deduction decisions | HR-18 | Super Admin | `/attendance/employee-day-report`, `/api/attendance/employee-day-report/*` | Writes deductions tables |
| Attendance policies and groups | HR-18 | HR | `/attendance/policies` | |
| Weekly attendance digest and review, employee digests | HR-18 | HR, employee | cron, `/employee-portals/attendance/digests` | |
| Excuse request, approve/return, reassign, resubmit | HR-19 | Head Office staff, managers | `/employee-portals/excuses`, `/api/excuses/*` | |
| Field absence calendar | HR-20 | managers, HR | `/admin/field-absence` | No alert |
| Early Birds board, winners, hall of fame, decisions | HR-21 | reps, managers, Super Admin | `/admin/early-birds`, portal | |
| HR calendar (birthdays, anniversaries) | HR-22 | HR, calendar desk | `/hr-calendar` | |
| Company calendar events | HR-23 | calendar desk, all | `/admin/company-calendar`, `/api/calendar` | |
| Private calendar month, daily timeline, PDF export | HR-24 | employee, managers | `/workspace/private-calendar`, `/api/private-calendar/export` | |
| Calendar data disputes and review requests, decision, messages | HR-24 | employee, Super Admin | `/api/private-calendar/disputes/*` | |
| Weekly gap notice | HR-24 | employee | cron | Neutral wording |
| PV training evidence search | HR-25 | QPPV only | `/employee-portals/pv-training-evidence` | Owner-locked |
| Sync Now / Run Local Agent | HR-18/26 | HR on agent machine | mapping page | Dev-only spawn |

## 4. Findings

### F-HR-001 — The employee master keeps no change history beyond salary
- **Severity:** High · **Class:** Database · **Confidence:** VERIFIED
- **Files:** `src/lib/employees/employee-directory.ts:2965-2983, 3022-3028`; `supabase/migrations/20260924175023_employee_salary_change_log.sql:129`; trigger list on `employees` in `20260711135352_phoenix_production_schema_baseline.sql:31612-31700`.
- **Description:** an employee save is one upsert (`employees?on_conflict=hr_id`, merge-duplicates). The only audit is the salary-change trigger fed by two request headers. No trigger or code writes a general before/after for manager, title, line, area, status, hire date, payroll flag, bank or CRM fields. `src/lib/employees/` calls neither `writeAuditLog` nor `writeRequiredAuditLog`.
- **Evidence:** the module note on hire-date history says earlier values survive only as reminder metadata; trigger names listed are vacancy, lifecycle flags, immutability and reactivation guards, none an audit.
- **Root cause:** audit was added per risk (salary) rather than for the record.
- **Impact:** payroll and organogram disputes ("who moved her manager, when, who changed the hire date") cannot be answered; the hire date drives probation, leave and payroll.
- **Fix:** a generic AFTER UPDATE trigger writing changed columns (old/new, actor from the existing headers) into an `employee_change_log`, with a Super Admin history tab; exclude sensitive values by naming the column only.
- **Side effects:** write volume on bulk imports; must not log bank numbers in clear.
- **Complexity:** Medium. **Acceptance:** every changed column on a save yields one row with actor and time; salary rows remain.
- **Regression tests:** edit manager and hire date, assert two rows; import does not flood.

### F-HR-002 — Hire and edit are chains of independent writes with no compensation
- **Severity:** High · **Class:** Reliability · **Confidence:** VERIFIED
- **Files:** `src/lib/employees/employee-directory.ts:3022` (row), `:3032` (login name), `:3034` (compensation and residence, parallel), `:3044` (close vacancy), `:3061` (reassign manager ownership), `:3073` (pre-hire deductions); `app/api/employees/route.ts:226` (upsert), `:240` (link offer), `:249` (mark candidate hired), `:256` (provision login), `:269` (attach CV), `:293` (mailbox task, after response).
- **Description:** about ten sequential REST calls with no transaction, RPC or rollback. A failure after the row is written leaves a person with no compensation row, an unclosed vacancy or no login. The code comments call several steps "best effort" and say the route "never fails the save"; the module notes record three silent breaks in this chain ("new-hire-gets-no-organogram-seat…", "new-hire-account-is-empty-until-three-links-are-set").
- **Root cause:** the chain grew by adding follow-ups; the resignation side got a transactional RPC, the hire side did not.
- **Impact:** half-created hires that look "buggy and empty"; the fix is manual HR memory.
- **Fix:** move row + compensation + vacancy close + seat into one database function (as `phx_resign_employee_and_open_vacancy` does); keep login, CV and mail as retried, recorded follow-ups with a visible "hire incomplete" flag.
- **Side effects:** the triggers already seat the person; the function must preserve their order. **Complexity:** High.
- **Acceptance:** killing any step leaves either nothing or a recorded, retryable remainder. **Tests:** failure injection at each step.

### F-HR-003 — "Complete a resignation" marks the record completed before the employee is changed
- **Severity:** High · **Class:** Reliability · **Confidence:** VERIFIED (retry behaviour LIKELY)
- **Files:** `src/lib/resignations/service.ts:2369` (restore RPC for cancel/reject), `:2373-2381` (row update with `updated_at` check), `:2400` (employee lifecycle), `:2406` (access), `:2415` (vacancy link), `:2431` (seat vacate).
- **Description:** the resignation row becomes `completed` first; four further writes follow, each able to throw ("a genuinely failing call throws", `:1279-1282`). A throw leaves a completed resignation with the employee still active, on payroll, in the seat. Re-running "complete" is probably refused by the workflow transition check (`assertResignationWorkflowTransition`), which would need to be confirmed. In the opposite order, cancel/reject runs the restore RPC (`:2369`) before the optimistic row update; if the row update then fails on a stale `updated_at` (`:2378`), the employee is already restored while the resignation still says approved.
- **Impact:** an employee paid and shown as working after the exit is "completed", or a restored employee with a live resignation. The Employees-page resign path does not have this problem (single RPC).
- **Fix:** one database function for the complete step (row + lifecycle + vacancy + seat), or run the side effects first and stamp the row last inside the same function; make the restore and the row update one unit.
- **Complexity:** Medium. **Acceptance:** failure at any step leaves the row unchanged. **Tests:** inject a failing seat vacate; assert status stays approved.

### F-HR-004 — Nothing prevents two open resignations for one person
- **Severity:** Medium · **Class:** Database · **Confidence:** LIKELY (confirm with a duplicate-count query)
- **Files:** `src/lib/resignations/service.ts:1594-1618, 1010-1040`; index list for `employee_resignations` (`20260711135352_phoenix_production_schema_baseline.sql:27196-27244`) shows only plain btree indexes.
- **Description:** `createResignationForEmployee` inserts without checking for an existing active row, and there is no partial unique index. The code itself says the Employees-page path inserts a second row for a person already in the Approvals Hub flow (`:2392-2395` comment).
- **Impact:** duplicate exit records, double vacancy intent, conflicting SLA reminders.
- **Fix:** partial unique index on `employee_hr_id` where status is not cancelled/rejected/completed, plus a guard message. **Complexity:** Low–Medium. **Tests:** second submit refused.

### F-HR-005 — Probation runs on two data models joined by a best-effort mirror
- **Severity:** Medium · **Class:** Architecture · **Confidence:** VERIFIED
- **Files:** `src/lib/probation/service.ts:1662-1774` (legacy decision, `employee_probation`/`probation_evaluations`, mirror at `:1736-1774`); `src/lib/probation/intelligence/decision.ts:172-238` (new `probation_cases` decision with `side_effects_applied_at` claim and rollback); `src/lib/probation/provisioning.ts:1-60`.
- **Description:** two decision doors both terminate or confirm a person. The new path claims side effects once and compensates; the legacy path applies side effects then mirrors, and a mirror failure is only logged to `probation_provisioning_failures`. The dashboard/CEO views read the new model; the tracker and notices read the legacy one.
- **Impact:** a decision recorded in one place can be missing in the other; two sets of reminders; every probation change must be made twice.
- **Fix:** retire the legacy evaluation decision after confirming no live row depends on it; until then a daily reconciliation that lists cases whose two models disagree.
- **Complexity:** High. **Tests:** decide via each door, assert both models.

### F-HR-006 — Automatic probation exists only for Medical Representatives
- **Severity:** Medium · **Class:** Functional · **Confidence:** VERIFIED on 19 November (UNVERIFIED at the audit, when it needed a business answer)
- **Files:** `src/lib/probation/intelligence/cases.ts:310` (`not_medical_representative`), `:225` comment (every manager/admin title excluded); mirror skip at `service.ts:1744`.
- **Description:** other hires (office staff, managers) get no case, no milestone emails and no decision step; only `employees.probation_end_date` and the lifecycle-risk tiles mention them. If office probation is a company policy, it depends on a person remembering.
- **Fix:** confirm policy; if required, a lightweight HR-only case with Day 75 reminder. **Complexity:** Medium.
- **19 November 2026 — Fixed, by owner decision (#369, REC-074).** Automatic probation now covers Medical Reps and District, Senior District, Regional and National Sales Managers; office roles never get a case, by the owner's rule. One list (`src/lib/probation/intelligence/cases.ts:233-239`) and the hire trigger hold the same rule, and a test fails if they differ. In production every field-role joiner of the last 90 days who is still employed has a case (59), and the 4 office joiners have none, as ruled. The owner question in the progress file (section 8, item 7) is answered.

### F-HR-007 — Leave is read directly from its table by about forty files, each with its own status set
- **Severity:** Medium · **Class:** Architecture · **Confidence:** VERIFIED
- **Files:** a code search for `v2_vacation_requests`/`vacationRequestsTable` in `src/lib` lists about 40 files, among them `attendance/fingerprint-report.ts:210` (approved, am/pm parts), `attendance/working-days.ts:263-279` (caller-supplied statuses), `deductions/connectors/vacation.ts:345-349` (approved, unpaid reasons), `private-calendar/service.ts:325-326` (adds pending and submitted for display), `phoenix-crm/server/team-calendar.ts`, `retention-risk/service.ts`, `probation/intelligence/hr-evidence.ts`, `field-workforce-compliance/recommendations.ts`.
- **Description:** `getApprovedLeaveDayMap` (`src/lib/vacation/approved-leave-days.ts`) exists as the intended door and 13 files use the day-map readers, but most others re-query. Different status and day-part filters are deliberate in places and accidental in others; nobody can list them.
- **Impact:** a new leave status or rule must be remembered in each reader; deductions, attendance and calendars can disagree about the same absence.
- **Fix:** a documented set of three readers (approved days, display days, pending) owned by the vacation module; route the others through them; a test that fails on a new direct reader. **Complexity:** High.

### F-HR-008 — "Is this a working day?" is implemented in at least six places
- **Severity:** Medium · **Class:** Code quality · **Confidence:** VERIFIED
- **Files:** `src/lib/field-workforce-compliance/weekend-policy.ts:19` (Friday, plus Saturday for non-reps), `src/lib/field-workforce-compliance/classifier.ts:64` and `ireports360-source.ts:105` (own `isFriday`), `src/lib/attendance/work-schedule.ts` (per-employee weekdays), `src/lib/vacation/service.ts:1096-1125` (per job-title weekly-off, Thursday/Saturday/Friday defaults), `src/lib/hr-calendar/calendar-logic.ts:23-26,172`, `src/lib/hr-ops-reports/periods.ts:32-44` (own `isFriday`), and Phoenix CRM's call-rate day.
- **Description:** Friday is hard-coded in at least four files; the weekly-off default is written twice (hr-calendar and vacation) with the same values; Saturday/Thursday handling differs by module on purpose (owner rules) but with no single table to read.
- **Impact:** the field absence calendar, compliance matrix, fingerprint judgement and HR calendar can disagree on a Saturday or Thursday.
- **Fix:** one `workingDayFor(person, date)` in a neutral module composed of the per-seat rules; the callers import it. **Complexity:** Medium–High.

### F-HR-009 — HR-id normalisation is re-implemented in at least sixteen private copies
- **Severity:** Medium · **Class:** Code quality · **Confidence:** VERIFIED
- **Files:** `function normalizeHrId` in `attendance/device-user-mapping.ts:133`, `attendance/fingerprint-report.ts:347`, `calendar/service.ts:56`, `employees/access-provisioning.ts:26`, `employees/employee-directory.ts:551`, `weekly-planning/*` (three), `payroll/allowance-policy.ts:34`, `marketing-requests/service.ts:1235`, `hiring-documents/service.ts:89`, `coaching/excel-export.ts:123`, `email/recipient-assurance.ts:74`, `auth/permissions.ts:2036`, `imports/employee-normalizers.ts:234`, `vacation/service.ts:431 (canonicalHrId)`, `attendance/metrics.ts:104`.
- **Description:** `src/lib/hr-id.ts` holds the canonical key and the legacy alias (`aaa` to `aa`); private copies do not apply the alias. The module notes record repeated incidents (`hr-id-normalization-fix-2026-07`, mixed-case filters matching nobody without an error).
- **Fix:** delete the private copies, import `canonicalHrIdKey`; add an ESLint/ratchet test against new ones. **Complexity:** Medium (many files, small edits).

### F-HR-010 — Vacation approval writes the step before the request status check in the non-paid branch
- **Severity:** Medium · **Class:** Reliability · **Confidence:** LIKELY (concurrency; confirm by a double-click test)
- **Files:** `src/lib/vacation/service.ts:4636` (step decision), `:4643` (close sibling HR steps), `:4740` (request update `.eq("status", input.request.status)`), `:4688` (paid branch is a single RPC).
- **Description:** only the paid annual/emergency branch is atomic. For sick, compensatory, unpaid and first-six-months requests the approval step row is written, sibling steps closed, then the request is updated under a status compare. If the compare fails (a concurrent decision) the step stays decided and the request does not move.
- **Impact:** a stuck "decided step, pending request" until HR intervenes. **Fix:** route every approval through the same RPC or a step-and-request function. **Complexity:** Medium.

### F-HR-011 — Retention themes are replaced by delete-then-insert after the main update
- **Severity:** Medium · **Class:** Database · **Confidence:** VERIFIED
- **Files:** `src/lib/retention/service.ts:376-392` (`replaceThemes`), `:506-509` (update then replace), `:497-511`.
- **Description:** the conversation row is updated, then every theme row deleted, then re-inserted. A failure between delete and insert loses the confidential themes with no way back; the audit entry is written afterwards and records only that themes were replaced.
- **Fix:** one RPC that replaces themes atomically (or upsert by key and delete the rest). **Complexity:** Low.

### F-HR-012 — One request runs about twenty-five unrelated daily jobs
- **Severity:** Medium · **Class:** Reliability · **Confidence:** VERIFIED (production timing UNVERIFIED)
- **Files:** `app/api/notifications/daily/route.ts:165-320` (a single `Promise.all` of birthdays, contract renewals, holiday confirmation, vacation SLA, excuse SLA, resignation SLA, milestone notices, recruitment, marketing, outstation, pruning, needs-you), 488 lines.
- **Description:** each job is individually `.catch`ed, so one failure does not stop the others, but they share one request's time and database connections and all start at once; an infrastructure timeout loses every job's progress without a per-job record other than `onJobFailure`.
- **Fix:** register each HR job as its own cron entry with heartbeat (the platform already has `job-heartbeat-sweep`). **Complexity:** Medium.

### F-HR-013 — Fingerprint-deduction decisions sit in the attendance module behind a role-name check
- **Severity:** Medium · **Class:** Architecture · **Confidence:** VERIFIED
- **Files:** `app/api/attendance/employee-day-report/decisions/route.ts` (`assertSuperAdmin`, `access.role !== "Super Admin"`), `.../all-summary/route.ts`; `src/lib/attendance/employee-day-report.ts` (`upsertAndDecideEmployeeDayDeduction`); 15 role-string comparisons in the cluster (`git grep 'role === "Super Admin"'`).
- **Description:** a money decision is made by writing `deductions_candidates` and `deductions_decisions` from the attendance domain, gated by the role name instead of `assertPermission("deductions", …)`. The owner rule that money is decided by the Super Admin is respected, but the check bypasses the permission matrix and the error is classified by string-prefix (`message.startsWith("Forbidden:")`).
- **Fix:** move the write behind a deductions-domain function and gate with the matrix. **Complexity:** Low–Medium.

### F-HR-014 — Eleven error messages send the user to a schema file that does not exist
- **Severity:** Low · **Class:** Code quality · **Confidence:** VERIFIED
- **Files:** `src/lib/hr-calendar/service.ts:20`, `app/(admin)/contracts/page.tsx:31`, `app/(admin)/employees/page.tsx:29`, `app/(admin)/organogram/page.tsx:27`, `app/(admin)/probation/page.tsx:35`, and six more (portal pages, vacancies report, employee import confirm). `supabase/phoenix-schema.sql` is absent.
- **Impact:** a deploy-before-migration message that cannot be followed. **Fix:** one shared "schema not ready, contact the administrator" helper. **Complexity:** Low.

### F-HR-015 — The retention register's owning HR function is unassigned
- **Severity:** Low · **Class:** Functional · **Confidence:** VERIFIED
- **Files:** `src/lib/auth/hr-functions.ts:731-733` (`engagement_retention` in `UNASSIGNED_HR_FUNCTIONS`); `src/lib/retention/service.ts:1-12` (comment still names HR Advisory, retired 2026-10-08).
- **Description:** only Super Admin writes and the CEO reads; the HR Business Partner described in the comment no longer exists, so the stay-discussion workflow depends on the HR Manager personally. Not a defect of code; a stale comment and an ownerless function.
- **Fix:** update the comment; the owner decides whether any seat takes it. **Complexity:** Low.

### F-HR-016 — Very large files carry whole modules
- **Severity:** Low · **Class:** Code quality · **Confidence:** VERIFIED
- **Files (lines):** `vacation/service.ts` 7,592; `employee-management.tsx` 4,787 (client, 25 `useState`, 15 `fetch`); `employee-directory.ts` 3,277 (78 functions); `employee-360-view.tsx` 2,921; `resignations/service.ts` 2,536; `vacation-report.tsx` 2,490; `deep-service.ts` 2,132; `digest-service.ts` 2,013; `vacation-request-form.tsx` 2,009; `milestones-workspace.tsx` 1,979; `probation/service.ts` 1,774; `hr/command-center.ts` 1,767; `org-chart.tsx` 1,652.
- **Impact:** review and test cost; merge conflicts (several comments say "files under concurrent edit"). **Fix:** split along the existing sections (directory reads vs writes; vacation request, approval, reports) when each is next touched. **Complexity:** Medium per file.

### F-HR-017 — The same page is mounted three times and dead code is kept
- **Severity:** Medium · **Class:** Architecture · **Confidence:** VERIFIED
- **Files:** `app/(admin)/workspace/organogram/page.tsx:1-26` (retired redirect; says "THIRD copy of one report"); `src/components/workspace/admin-shell-employee-pages.tsx:769` (`WorkspaceOrganogramPage`, no caller; file is 948 lines); vacation request/report and probation exist under `(admin)/leave-management`, `(admin)/workspace/leave-management`, `app/employee-portals/*`.
- **Impact:** three shells to keep in step for permissions and layout; a "findability" test was satisfied by dead code (the file's own words).
- **Fix:** delete the unused export; decide whether the workspace shell copy of leave and probation is still reached. **Complexity:** Low.

### F-HR-018 — Leave policy constants and one per-person exception are written into code
- **Severity:** Low · **Class:** Code quality · **Confidence:** VERIFIED
- **Files:** `src/lib/vacation/calculations.ts:21` (21 annual days), `:31` (`new Set(["a-7"])` calendar-year reset), `:36` (emergency cut-off hour 10), first-year and emergency constants nearby.
- **Description:** the single-employee leave exception is an owner instruction (2026-07-09), recorded in section 8; the point here is that a change needs a deployment and the person is named only by HR id.
- **Fix:** a small `leave_policy_exceptions` table read by the same function. **Complexity:** Low.

### F-HR-019 — The leave closure checklist is stale
- **Severity:** Low · **Class:** Functional · **Confidence:** VERIFIED
- **Files:** `docs/leave-module-closure-checklist.md:1-60` (branch `codex/leave-governance-compliance`, migration `20260531202329…`, every box unchecked, retention purge "dry-run only").
- **Impact:** a gate document nobody can use. **Fix:** replace with current checks or archive. **Complexity:** Low.

### F-HR-020 — Whole-directory reads on single-record actions
- **Severity:** Low · **Class:** Performance · **Confidence:** VERIFIED (cost UNVERIFIED)
- **Files:** `src/lib/resignations/service.ts:1563, 1586` (directory read twice in one create), `:2268` (directory with inactive rows for one workflow action); `app/api/employees/route.ts:151, 303` (directory read again on every save to build the reply).
- **Fix:** a keyed lookup by HR id for scope checks; return the saved row instead of the directory. **Complexity:** Low–Medium.

### F-HR-021 — The employee directory cache is per process
- **Severity:** Low · **Class:** Reliability · **Confidence:** VERIFIED on 19 November (UNVERIFIED at the audit, when it needed the number of production instances)
- **Files:** `src/lib/employees/employee-directory.ts:428, 537-539, 1441-1448`.
- **Description:** invalidation drops only the local copy; with more than one instance another keeps a copy for up to 90 seconds (30 s TTL plus 60 s stale window). Not an access control path (the auth gate reads status itself), but pages and scope filters can lag.
- **19 November 2026 — Fixed (#355, REC-083).** Each copy of the directory cache checks a shared change stamp every 10 seconds (`src/lib/employees/employee-directory.ts:554-578`), so another process now sees a change within about 10 seconds instead of up to 90. The 30-second limit still caps it. How many copies run no longer matters: a worker and a robot service run beside the website, and deploys overlap.

### F-HR-022 — The punch feed depends on one machine and one shared token
- **Severity:** Medium · **Class:** Reliability · **Confidence:** VERIFIED on 19 November (UNVERIFIED at the audit, when it needed the deployment facts)
- **Files:** `local-attendance-agent/README.md`; `app/api/attendance/raw-punches/route.ts:250-292` (device-map rows written one at a time), `:365-392` (single `ATTENDANCE_AGENT_TOKEN`); `src/lib/attendance/ingestion-health.ts`.
- **Description:** a Windows service on a local PC reads the device; if that PC is off, punches stop arriving and attendance judgements for the field force and offices rely on punches downstream (digests, deductions). A health reader exists; whether it alarms an owner was not traced. The token is the only credential and "attendance feeds payroll" (README). The per-row device-map insert/update loops are an N+1 inside a bulk route.
- **Fix:** an alarm when the last punch is older than a working-day threshold; batch the map writes. **Complexity:** Low–Medium.
- **19 November 2026 — Partly fixed (#317, REC-085).** The stalled-feed alarm works and now also reaches Telegram (`src/lib/attendance/ingestion-health.ts:181-257`). The single machine and the single shared token stand. In the last 60 days the alarm fired on 21 days; the feed had 8 gaps over 48 hours, the longest 140 hours; 403 of 1,271 punches arrived more than 24 hours late. Severity stays Medium.

### F-HR-023 — The Cairo-calendar-day helper is copied across modules
- **Severity:** Low · **Class:** Code quality · **Confidence:** VERIFIED
- **Files:** `src/lib/contracts/date-rules.ts:35-45` (comment: "duplicated here rather than shared because none of the three modules are exported for reuse"), `probation/date.ts`, `lifecycle-risk/metrics.ts`.
- **Fix:** one exported helper in `i18n/format`. **Complexity:** Low.

### F-HR-024 — Passing probation sets payroll eligibility and organogram visibility unconditionally
- **Severity:** Low · **Class:** Functional · **Confidence:** LIKELY
- **Files:** `src/lib/probation/service.ts:1669-1672`; `src/lib/probation/intelligence/decision.ts:202-203`.
- **Description:** both doors write `payroll_eligible: true` and `organogram_visible: true` on a pass, overriding a deliberate HR "off payroll" setting made during probation. (Also: `field-workforce-compliance/ireports360-source.ts` still describes a vendor mirror as its source; the file begins with a byte-order mark.)
- **Fix:** only set when the stored value is the probation default; record the change. **Complexity:** Low.

### F-HR-025 — The employee edit route has no per-record scope check
- **Severity:** Low · **Class:** Security · **Confidence:** LIKELY
- **Files:** `app/api/employees/route.ts:99-103` (`employees:update` only); compare `[hrId]/photo/route.ts:48-55`, `[hrId]/cv/route.ts:146-152` (both add `canSeeEmployee`).
- **Description:** edit and create ride on the permission alone. Today `employees:update` is held by HR seats and the Super Admin who see everyone, so nothing leaks; the resignation service says in a comment that a narrow grant was masking the same gap (`resignations/service.ts:1581-1587`).
- **Fix:** add the same scope check before widening any grant. **Complexity:** Low.

## 5. Cross-module integrations

| Source → destination | Shared information | Trigger | Expected result | Implementation | Failure scenarios | Consistency risk | Authorization boundary |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Recruitment offer → Employee master | accepted letter, candidate, seat, hire date | HR opens Add Employee from the offer | record, login, CRM setup, mailbox task | `app/api/employees/route.ts:226-293`, `employees/access-provisioning.ts` | any step after row save fails (F-HR-002) | letter linked but no login | `employees:create` |
| Employee insert → AU seat and vacancy | seat occupancy, area state | DB trigger `phx_employee_insert_autofill_replacement_vacancy` | person seated, vacancy closed | baseline migration `:31612`, `vacancy-closer.ts` | predecessor missing from seat model (module note) | achievement fingerprint goes stale; auto re-stamp every 15 minutes | service role |
| Employee (hire date) → Probation | hire date | DB trigger `20260713131000` and `provisioning.ts` | case created for Medical Reps | `probation/provisioning.ts`, `intelligence/cases.ts:310` | no case for other titles (F-HR-006) | hire date edits keep no history (F-HR-001) | none (system) |
| Probation decision → Employee, Resignations, notifications | pass/terminate | decision on case or legacy evaluation | status, payroll flag, resignation record | `probation/service.ts:1662`, `decision.ts:172` | mirror failure (F-HR-005) | two models | `probation` update; resignation scope check bypassed by design for terminate |
| Resignation → Employee, seat, vacancy, access, payroll | last working day | submit/approve/complete | person leaves, seat vacated day+1 | `resignations/service.ts:2247-2470` | partial complete (F-HR-003) | row completed, person active | `resignations` + `canSeeEmployee` |
| Leave → Attendance, deductions, payroll, calendars, retention risk, probation evidence | approved days by type and part | final approval | absence not deducted; day explained | readers listed in F-HR-007 | status mismatch between readers | calendars vs deductions differ | `leave` approve |
| Excuse → Attendance digest | approved excuse date | manager approval | deduction cancelled for the half day | `attendance/approved-excuse-days.ts` | manager unlinked blocks submit | separate pipeline from leave | assigned manager only |
| Device punch → Attendance → Deductions | raw punch, device map | agent batch | judged day, candidate | `raw-punches/route.ts`, `attendance/digest-service.ts` | agent offline (F-HR-022) | unmapped users have no punches | agent token |
| Private calendar review request → Deductions | accepted review | Super Admin accepts | day shown and not deducted | `private-calendar/disputes.ts:240-300` | notice failure only logged | accepted day vs deduction candidate | Super Admin |
| HR ops report decision → Deductions | approved day count | HR Manager decides | day deducted | `hr-ops-reports/decide.ts`, RPC bridge | degraded build blocks submit (rule) | one approved day per person (unique index) | `hr_ops_reports:approve` |
| Milestones/HR calendar ← Employees | hire date, birth date | daily | due notices, calendar chips | `milestones/service.ts`, `hr-calendar/calendar-logic.ts` | hire date wrong by a day | calendar vs card differ if rules diverge | `milestones`, `hr_calendar` |
| Organogram ← AU seat model | seats, occupancy history | page load | chart, as-of view | `reports/organogram*.ts`, `au_f_org_tree_as_of` | none found | vacancy models are two on purpose | `organogram` read |
| Employee 360 ← Sales, CRM, expenses, coaching | per-person figures | page load | one report | `employee-360/*` | failed read shows "No data" | none (calls source functions) | scope by role and tree |
| Contracts → Resignations | non-renewal | HR/Super Admin decision | exit record | `phx_apply_contract_renewal_workflow`, `employee_resignations.contract_renewal_request_id` | none found | | `contracts` update |

## 6. End-to-end workflows

**A. Hire to confirmation.** Offer accepted (recruitment) → HR/TA opens Add Employee (`/employees`, POST `/api/employees`, `upsertEmployee`) → writes `employees`, `employee_compensation`, residence, closes the matching `position_vacancies` row, trigger seats the person in the AU model → login created by `provisionNewHireAccess` (new account lands as role "Employee" and field titles get their real role) → CRM setup task and mailbox task opened after the reply → DB trigger opens a probation case (Medical Reps only) → cron `probation-milestones` mails Day 30/60/75 to the Super Admin alone, creates double-visit feedback tasks for evaluators → evaluators and HR score; Super Admin/CEO decide on the case page → `decideProbation` claims side effects, sets active/payroll/organogram flags or calls `resignEmployeeAndOpenVacancy`. **Dependence on memory:** completing the offer-joining link, filling the identity block (owner-ruled for HR Operations to do later), assigning the manager on a hire with no predecessor, and (for non-reps) any probation follow-up.

**B. Annual leave.** Employee submits (`/employee-portals/vacation-request`, `createVacationRequest`; type, dates, evidence) → `v2_vacation_requests` row plus approval steps and an event; failure of attachments deletes the request (`service.ts:3854`) → manager (DM, then RM, then NSM for field; direct manager for office; HR Manager only for HR team) approves by page or signed email link → HR acknowledges (needs accepted evidence; separation of duties) → on final approval, paid annual/emergency goes through `phx_apply_vacation_paid_approval` (per-employee lock) else a status-compare update → event and required audit log → notices after the reply → leave readers (F-HR-007) take the approved days into attendance, deductions, calendars and payroll settlement. Return for edit is possible at every step.

**C. Excuse.** Head Office employee picks date and morning/afternoon (`/api/excuses`) → request to the direct manager (refused if no linked manager or manager is DM/RM) → manager approves/returns/rejects → SLA job reminds; Super Admin can reassign → approved date cancels that day's attendance deduction.

**D. Attendance punch to deduction.** Device → local agent → POST `/api/attendance/raw-punches` (token) → device map auto-created inactive for unknown users → `phx_insert_attendance_raw_punches` → fingerprint report, exceptions and weekly digest judge against schedule, plan-office days, approved leave and excuses → HR weekly review and the Super Admin day report create `deductions_candidates` and decisions. Field force without punches is judged through CRM and calendar sources (HR-16, HR-20, HR-24).

**E. Resignation.** Either (1) Employees page resign → one RPC: record, status, vacancy, seat, flags; or (2) `/resignations` submit → review → approve → complete (F-HR-003) → effective-date access cut-off by the auth gate; reject or cancel restores the person before the row is stamped. Notices after the reply to HR recipients; replacement vacancy via trigger; payroll candidate row; retention exit interview is a separate manual record (HR-08).

**F. Private calendar review request.** Employee requests review of a day → Super Admin accepts/rejects (`decidePrivateCalendarDataDispute`, status compare) → audit, case history, notice → accepted day shows on the calendar and is not deducted.

## 7. Duplicated or conflicting business rules

| Rule | Places | Note |
| --- | --- | --- |
| Working day / weekly off | six or more (F-HR-008) | partly intended per seat |
| HR-id normalisation | sixteen (F-HR-009) | alias missing in copies |
| Approved leave days | ~40 readers (F-HR-007) | status sets differ |
| Cairo calendar day | three modules (F-HR-023) | |
| Probation decision | legacy and new (F-HR-005) | |
| Weekly-off default (Friday full, Thursday/Saturday working) | `hr-calendar/calendar-logic.ts:23` and `vacation/service.ts:1106` | identical values, two homes |
| Two vacancy models | `position_vacancies` vs AU seat | documented as deliberate (`docs/area-unification/vacancy-models.md`) |
| Employee exit | Employees-page resign vs resignation workflow | different atomicity |
| Excuse approval vs leave approval | two chains | excuse has no HR step by design |

Pairs asked about: **retention / retention-risk / lifecycle-risk** — a deliberate split of three different things (notes, silence signal, deadline windows) that share a misleading "risk" word. **calendar / hr-calendar / private-calendar / field-absence** — layering: hr-calendar (people dates) and calendar (company events) are small and separate; private-calendar is the per-person fold of every source and the engine deductions read; field-absence is a judgement view over the same evidence — real overlap only in how each reads leave and working days (F-HR-007, F-HR-008). **org / workforce / organogram** — layering: org (helpers), workforce (older pure seat vocabulary), organogram (AU seat reports); two vacancy models deliberate. **attendance / excuses / early-birds** — attendance judges days, excuses is a request feeding it, early-birds is a recognition ranking over work evidence; a deliberate split.

## 8. Owner-locked — decision records

- **One named employee's leave resets on 1 January** (owner, 2026-07-09, `calculations.ts:25-31`): a per-person exception named in code; risk is only that it is invisible to HR (see F-HR-018).
- **PV Training Evidence opens for one account only** (owner, 2026-11-09: "only in Dr. Sama account"): the signed sheets are stored as images in the repository's `assets/` folder and ship in every build; access is by HR id A-3. Noted because the files are part of the source tree, not because the gate is wrong.
- **Probation Day 30/60/75 emails go to the Super Admin alone** (owner, 2026-09-29/2026-10-20): single recipient; if he is away nobody else receives them. Intended.
- **Organogram canvas scrolls sideways when wider than the screen** (`src/components/organogram/org-chart.tsx:1386-1392`): the only live `overflow-x-auto` in the cluster's components, set against the fits-the-screen golden rule; the comment explains it is the pan area of a wide chart. Recorded for the owner, not raised as a defect.
- **The field vacation chain stops at the National Sales Manager; the HR team has one approval** (owner, 2026-10-08, 2026-11-08): intended; the CEO is outside the chain.
- **Cairo Pedia is empty on purpose; Employee 360 is a field-force report** (owner, 2026-09-30; module rule): nothing raised.

## 9. Not inspected, and why

- Employee import and CV bulk code, XLSX workbook builders, photo normalisation (skimmed headers only).
- `deep-service.ts` and `employee-360-view.tsx` figure logic; scoring maths in `probation/intelligence/`; attendance digest/fingerprint report arithmetic; balance and payment calculations beyond constants; holiday override store.
- The 20 component folders beyond file sizes and a horizontal-scroll check; no browser, so phone-width behaviour, computed border radius and empty/loading states are unverified.
- Database reality: no query was run, so index and constraint statements come from migrations only; RLS and grants for the HR tables belong to the database cluster. Duplicate-resignation counts (F-HR-004) and production instance count (F-HR-021) need a query or the host settings.
- `local-attendance-agent/` source (README only, as instructed) — the agent's retry and alarm behaviour is unknown.
- People-related handlers under `app/api/admin/` and `app/api/employee-portals/` were scanned for permission checks (none missing among the mutation routes opened) but not read in full; new-hire mailboxes, test accounts and account activation belong to the platform and recruitment records.
- Cron schedules live in the external scheduler (cron-job.org), not in the repository, so which HR jobs actually fire is unconfirmed.
