# Phoenix — module dependency map

**Audit date:** 13 November 2026 · **Baseline:** origin/main at 10e3a1486a6d7422940c555ad0ef7d1c05f6a118 · read-only; nothing was changed.

## 1. How to read this file

- **Module IDs** (HR-01, PAY-04, SAL-04, CRM-02 and so on) are the stable IDs from the twelve cluster
  records in `modules/`. The human name is given with the ID on first use.
- **Finding IDs** (F-PAY-002, F-HR-007 and so on) are defined in the cluster records and listed in
  `PHOENIX_AUDIT_FIX_BACKLOG.md`. This file adds no finding of its own; it only points at them.
- **Evidence.** "payroll-money §5" means section 5 of `modules/payroll-money.md`. A `path:line`
  points at application code at the baseline commit.
- **Confidence labels.** VERIFIED: the cluster record or the code shows it. LIKELY: strong evidence,
  not fully traced. UNVERIFIED: it needs a running system, data or a business answer.
- **Owner-locked rules are design, not defects.** Monthly Closing is the only source of sales and
  target truth; Weekly Sales, Marketing ROI and the Business Review pack are deliberate carve-outs,
  and the Business Review reads the live engine on purpose. Head Office products are not tracked
  weekly or monthly. Direct Orders are separate from Sales. Payroll and Expenses are separate
  modules. Marketing keeps its own inbox. Nothing below proposes changing any of these.

## 2. Existing module relationships

Cluster-level view. Platform, communication and the approval surfaces serve every business cluster,
so they are drawn once against the group.

```mermaid
flowchart LR
    PLT["Platform: sign-in, permissions, scheduled jobs"]
    COM["Communication and notifications"]
    NAV["Navigation and approvals"]
    MBX["Mailboxes and devices"]

    subgraph BIZ["Business modules"]
        RCT["Recruitment"]
        HR["People and HR"]
        TAL["Time, attendance and leave"]
        PAY["Payroll and deductions"]
        EXP["Expenses"]
        SAL["Sales and closing"]
        ORD["Direct orders"]
        CRM["Phoenix CRM and field force"]
        MKT["Marketing"]
        PV["Pharmacovigilance"]
        MD["Master data: customers, bricks, products"]
    end

    PLT -->|"session, permission, scope"| BIZ
    PLT -->|"permission lookup hides rail rows"| NAV
    BIZ -->|"workflow events"| COM
    BIZ -->|"pending approvals and badges"| NAV

    RCT -->|"accepted offer and joining form"| HR
    HR -->|"vacancy opened on exit"| RCT
    HR -->|"new hire: mailbox task"| MBX
    HR -->|"leaver: mailbox task, devices still held"| MBX
    HR -->|"joiners, leavers, pay flags"| PAY
    HR -->|"seat holder as of the month"| SAL
    TAL -->|"approved leave, judged days"| PAY
    TAL -->|"approved leave days"| CRM
    CRM -->|"worked-day evidence, plan sent time"| PAY
    CRM -->|"visits and coaching for Employee 360 and probation"| HR
    EXP -->|"approved claims by payout month"| PAY
    PAY -->|"paid stamp on trips"| EXP
    SAL -->|"published closing for the incentive view"| PAY
    SAL -->|"targets and brick sales"| CRM
    SAL -->|"attribution ledger for ROI"| MKT
    ORD -->|"sales booked in the chosen month"| SAL
    MKT -->|"settlement offset against an order debt"| ORD
    MKT -->|"validated pharmacy becomes a venue"| ORD
    CRM -->|"doctor lists for the list check"| MKT
    MD -->|"customer, brick, area, product"| SAL
    MD -->|"pharmacy codes"| MKT
    MD -->|"doctors and places"| CRM
    PV -.->|"no notice raised today"| COM
    PAY -.->|"deduction disputes missing from Needs You"| NAV
```

Sources: platform §5, navigation-shell §5, people-hr §5, recruitment §5, payroll-money §5, sales §5,
crm-field §5, marketing-orders §5, communication-devices §5. The two dotted edges are gaps
(F-MKT-004, F-NAV-011).

### The money path

```mermaid
flowchart TD
    ATT["Fingerprint punches (HR-18)"]
    LEAVE["Approved leave (HR-17)"]
    VIS["Phoenix CRM visits and plans (CRM-02, CRM-04)"]
    HRREP["HR daily and weekly reports (HR-06)"]
    PCAL["Private calendar reviews (HR-24)"]
    DED["Deductions module (PAY-04)"]
    DD["Daily Deductions (PAY-05)"]
    DISP["Dispute Center (PAY-06)"]
    EXPC["Outstation and expense claims (PAY-08)"]
    EMPM["Employee master (HR-01)"]
    RES["Resignations (HR-07)"]
    CLOSE["Monthly Closing, published (SAL-04)"]
    INC["Incentive tab (PAY-07)"]
    RUN["Automated Payroll run (PAY-01)"]
    BANK["Bank files and finance sheets"]
    SLIP["Payslips (PAY-02)"]

    ATT --> DED
    LEAVE --> DED
    VIS --> DED
    HRREP --> DED
    PCAL -->|"accepted day is not deducted"| DED
    DED --> DD
    DED -->|"approved decision amount"| RUN
    DISP -->|"withdraw, reduce or keep the line"| DED
    DISP -->|"refund into Other additions"| RUN
    EXPC -->|"approved claims by payout month"| RUN
    EMPM -->|"pay flags and joiners"| RUN
    RES -->|"leavers and last working day"| RUN
    CLOSE -->|"achievement"| INC
    INC -.->|"no link: typed by hand in Additions"| RUN
    RUN -->|"Part 1 and Part 2 confirm"| BANK
    RUN -->|"publish"| SLIP
    RUN -->|"paid stamp"| EXPC
```

Source: payroll-money §5 and §6; people-hr §5. The dotted edge is F-PAY-007.

## 3. Direct dependencies

Each row is one hand-off. "Boundary" is the authorization check that guards it.

| Source module | Destination module | Shared information | Triggering event | Expected business result | Actual implementation | Failure scenario | Data-consistency risk | Authorization boundary | Related findings |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Authentication and sessions (PLT-02) | Every module | Identity, role, scope for the request | Each request | One identity per request | `resolveAccessContext`, `src/lib/auth/server.ts:763` | Session read fails: recent copy for reads only, otherwise 503 (platform §5) | Seat view layered by hand in one route | Server-side only | none |
| Permission matrix (PLT-03) | Every module | Resource and action lookup | `assertPermission` or `canAccess` | Refusal as 403 before any change | `src/lib/auth/permissions.ts:2757` | 199 of 833 mutating route files hold no check in the file; the service function carries it | A dropped check in a service passes the registry test | The security boundary | F-PLT-002, F-PLT-004 |
| Scheduled jobs (PLT-06) | Job bodies in every cluster | Shared bearer secret, job name | External scheduler call | Each job runs once | `assertCronAuthorized` on all 50 routes (platform §2) | A job stops and nothing alarms unless its health read is watched | Three overlapping job manifests | Cron secret | F-PLT-005, F-HR-012 |
| Offers and joining form (RCT-10) | Employee master (HR-01) | All joining-form answers, seat, start date | Candidate submits the form | Employee record created, HR types nothing | `offers/joining-form-service.ts:718-775` through `upsertEmployee` (`employees/employee-directory.ts:2984`) | Seat not open, existing ID or number, photo missing; candidate sees a refusal | Employee exists while the offer still reads sent | Signed, expiring token only | F-RCT-008, F-RCT-010, F-HR-002 |
| Employee master (HR-01) | Login and access (PLT-02) | HR id, role by job title | After the employee row is saved | Person can sign in on day one | `provisionNewHireAccess`, `employees/access-provisioning.ts:31` | Step swallows its own failure | Employee without a login | Create-only door for the HR seat | F-HR-002 |
| Joining form (RCT-10) | New-hire mailbox (COM-17) | HR id, proposed address | After the employee row is saved | Mailbox task opened, HR told | `openAndAnnounceNewHireMailboxes`, `new-hire-mailbox/notify.ts:41` | Robot refusal; vendor console change | Typed address against generated address | Super Admin for adoption | F-RCT-008, F-COM-019 |
| Employee master (HR-01) | Seat model and vacancies (HR-14, RCT-07) | Seat occupancy, vacancy state | Database trigger on employee insert | Person seated, vacancy closed | Trigger `phx_employee_insert_autofill_replacement_vacancy`, `vacancy-closer.ts` (people-hr §5) | Predecessor missing from the seat model | Two vacancy models can disagree | Service role | F-RCT-010, F-RCT-015 |
| Employee master (HR-01) | Probation (HR-11) | Hire date | Database trigger and provisioning | Case opened for Medical Representatives | `probation/provisioning.ts`, `intelligence/cases.ts:310` | No case for any other job title | Hire-date edits keep no history | None (system) | F-HR-006, F-HR-001 |
| Probation (HR-11) | Employee master, Resignations (HR-07) | Pass or terminate | Decision on the case | Status, payroll flag, or an exit record | `probation/service.ts:1662`, `intelligence/decision.ts:172` | Mirror between the two probation models fails | Decision present in one model only; pass resets a deliberate off-payroll flag | `probation` update | F-HR-005, F-HR-024 |
| Resignations (HR-07) | Employee master, seat, vacancy, access | Last working day | Submit, approve, complete | Person leaves; seat vacated the day after | `resignations/service.ts:2247-2470`; single database function on the Employees-page path | Record marked completed before four later writes | Completed exit with an active, paid employee | `resignations` plus per-record scope | F-HR-003, F-HR-004 |
| Resignations (HR-07) | Mailbox off-boarding (COM-18) | Leaver HR id | Resignation recorded | Revocation task opened | `resignations/service.ts:1381-1390`, `mailbox-offboarding/service.ts:364` | Call is best-effort and swallowed; daily sweep opens missing tasks | App passwords cannot be cleared by the robot | `mailbox_offboarding` | F-COM-003 |
| Resignations (HR-07) | Company device register (COM-19) | Devices still held by the leaver | Resignations board load | HR sees what must come back | `resignations/service.ts:754-757`, `devices/service.ts:738` | Read only; no return task is opened (LIKELY, no writer found) | Device stays assigned to a leaver | `resignations` read | none recorded |
| Resignations (HR-07) | Automated Payroll (PAY-01) | Leaver, last working day | Payroll Resignations step | Final pay prorated | `payroll_resignation_candidates`; step `p1_resignations`, `automated-payroll/step-definitions.ts:163` | Exit record and employee status disagree | Person paid after a completed exit | Super Admin | F-HR-003 |
| Leave (HR-17) | Attendance, deductions, calendars, payroll, retention risk | Approved days by type and part | Final approval | Absence explained and not deducted | About 40 files read the leave table directly; the intended door is `vacation/approved-leave-days.ts` | A new status is missed by some readers | Calendars and deductions disagree on one absence | `leave` approve | F-HR-007, F-HR-010 |
| Attendance (HR-18) | Deductions (PAY-04) | Judged day, candidate | Agent batch, weekly review, day report | Candidate raised for decision | `app/api/attendance/raw-punches/route.ts`, `attendance/digest-service.ts`, `attendance/employee-day-report.ts` | Punch agent offline | Attendance writes deduction tables itself | Agent token; role-name check on the decision | F-HR-013, F-HR-022 |
| Phoenix CRM visits (CRM-02) | Deductions (PAY-04) | Worked-day evidence | Daily deduction run | Proven days are not deducted | `src/lib/crm/phoenix-work-evidence.ts` (crm-field §5) | Counting view used where evidence is needed | Each reader interprets partner slots | System | F-CRM-001 |
| Plans (CRM-04, CRM-13) | Daily Deductions (PAY-05) | Plan sent time | Daily | No-plan deduction raised | `daily-deductions/no-weekly-plan.ts` reads both plan stores | A status rule fixed in one store only | Two plan stores | System | F-CRM-008 |
| Deductions (PAY-04) | Automated Payroll (PAY-01) | Approved amount, applied days | Step recommend; decision resync | Payroll charges the decision | `automated-payroll/deductions-source.ts`, `deduction-resync.ts` | Resync parked while the run is busy; Part 2 skips it once confirmed | Decision overwritten with no before-value; last writer wins | Super Admin in the service | F-PAY-003, F-PAY-004 |
| Dispute Center (PAY-06) | Deductions and Payroll | Decision, line withdraw, refund | Super Admin decides | Charge changes; paid month refunded | `dispute-center/deduction.ts:600-785`, `refunds.ts` | Five or six separate writes; decided event written last | Case reads open while payroll already charges the new figure | Super Admin | F-PAY-005 |
| Outstation and expenses (PAY-08) | Automated Payroll (PAY-01) | Approved claim by payout month | Expenses step; publish stamps trips paid | One payment per trip | `automated-payroll/recommend.ts:534`, `expense-stamp.ts` | Trip approved after its payout month was published | Approved claim paid to nobody | Super Admin approves | F-PAY-011, F-PAY-015 |
| Automated Payroll (PAY-01) | Payslips (PAY-02) | Salary batch and records | Publish | Employees see payslips | `publishToPayslips`, `automated-payroll/run-service.ts:2646` | Published audit row is best-effort yet holds the held-salary record | Two engines approve a batch with different trails | `payslips` read plus own-row filter | F-PAY-002, F-PAY-009 |
| Automated Payroll (PAY-01) | Finance viewers | Finance sheet and bank transfer files | Download after confirm | Files match the confirmed stamp | `run-service.ts:3334`, `:3374-3536` | Download leaves no audit row and has no rate limit | Cancel allowed after files may have been executed | Finance actor set | F-PAY-001, F-PAY-016 |
| Monthly Closing (SAL-04) | Incentive tab (PAY-07) | Published closing rows | Portal load | Manager achievement equals the closing | `incentives/closing-semester-achievement.ts` | Closing unreadable shows "No target yet" | Representatives use another reader | `incentive` read | F-PAY-008 |
| Sales import (SAL-01) | Attribution and rollups (SAL-03) | Batch rows with brick, area, region | Commit of a validated batch | Rollups rebuilt | Refresh functions under per-batch locks (sales §5) | Function returns an error object; file queued for the drain | Rollup lags rows; duplicate file detected per period only | `sales` import | F-SAL-002, F-SAL-003 |
| Customer and brick mapping (SAL-02) | Attribution (SAL-03) | Customer to brick | Map save or brick move | History re-pointed | `normalizer/mapping.ts:250-252`, `customer-map.ts:830-835`, drain job | One database call per row inside a request | Part-healed state until the queue finishes | `sales` import | F-SAL-004 |
| Attribution (SAL-03) | Monthly Closing (SAL-04) | Area credit, split net, seat as of month | Every closing read | One figure per cell | `phx_monthly_achievement` (sales §5) | Stale rollup after a mapping change until the sweep | Reads recompute meanwhile | Data layer | F-SAL-012 |
| Monthly Closing (SAL-04) | Targets, rankings, portal, Spotlight, Employee 360, Customer 360 | Achievement and brick sales | Read | One truth on every screen | Readers import `monthly-targets`, `vs-target`, `closing-brick-sales` (sales §5) | Cache-miss storms on a heavy month | Five readers use the import rollup instead | Viewer scope | F-SAL-001, F-SAL-011 |
| Closing publish (SAL-04) | Caches, manager email, executive report | Publication row | Super Admin publishes | Readers refresh; managers told | `publishClosing`, `sales/monthly-closing-publication.ts:361` | Notice failure is logged, never fails publish | Two cache families not invalidated | Super Admin | F-SAL-009, F-SAL-001 |
| Direct orders (MKT-06) | Monthly Closing (SAL-04) | Order value in the booked month | Finance books the month | Order counts at the pharmacy's brick and area | `phx_monthly_closing_direct`, named at `sales/monthly-closing-details.ts:43` | Not traced in this audit | Month rule is owner-locked | Finance duty holder | none |
| Marketing requests (MKT-01) | Direct orders (MKT-06) | Settlement offset, same-pharmacy flag | Finance action | Debt lowered without cash | `marketing-offset-service.ts`; offset function locks both rows | Collection path has no lock | Remainder out of step with cash and offsets | Finance duty holder | F-MKT-005 |
| Sales attribution (SAL-03) | Marketing ROI (MKT-03) | Attribution ledger | Hourly rebuild | ROI verdict per request | `phx_refresh_marketing_roi_facts` (marketing-orders §2) | Reader may not see the age of the data | Verdict computed in three places by design | Role set on refresh | F-MKT-010, F-MKT-014 |
| Visit recording (CRM-02) | KPIs (CRM-10), Ranks (CRM-12) | Countable visits, integrity cases | Save and nightly | Boards and ranks | View `phoenix_crm_countable_visits`; `rep-ranks/server/compute.ts` | Every reader must repeat the KPI filter | A counting-rule change does not reach the ranks (by rule) | Viewer scope | F-CRM-003 |
| Any business module | Notification core (COM-01) | Event type, recipients, channels | A workflow event | Notice on the chosen channels, never blocking the button | `createSystemNotification`, `notifications/system.ts:2645` | Unregistered type or category reaches nobody | Free-text event types | Recipients resolved by policy | F-COM-002, F-COM-024 |
| Notification core (COM-01) | Outbox and email providers (COM-02, COM-06) | Rendered email | Email channel chosen | Queued, sent, retried | `notifications/email.ts` (communication-devices §5) | Five attempts, then no re-queue | Leave, offer and executive-approval emails skip the queue | System | F-COM-001, F-COM-016 |
| Approval-carrying modules | Approvals hub, badges, Needs You (NAV-08 to NAV-11) | Pending counts, queue items | Rail render, board load | Approver sees every waiting item | `/api/approvals/badge-counts`; `needs-you/sources.ts:1360` | Board shows empty while disputes wait | Badge keys and adapters are separate lists | Per loader | F-NAV-010, F-NAV-011 |

## 4. Indirect dependencies

Chains of three or more modules. A break early in the chain shows up late, in a different module.

1. **Resignation reaches five modules.** Resignations (HR-07) → employee status, seat and vacancy
   (HR-01, HR-14) → access cut-off on the effective date (PLT-02) → mailbox off-boarding (COM-18) →
   payroll Resignations step (PAY-01) → organogram and territory attribution as of the month
   (SAL-03). If "complete" stops half way (F-HR-003) the person stays active, seated and paid while
   the exit reads completed. Sources: people-hr §6 E, communication-devices §6.6, sales §6 D.
2. **A mapping change reaches pay.** Customer mapping (SAL-02) → attribution (SAL-03) → Monthly
   Closing (SAL-04) → published achievement → incentive figure on the portal (PAY-07) → the amount
   HR types by hand into payroll Additions (PAY-01). The last link is manual (F-PAY-007), so a
   restated closing changes the portal figure with no trace of what was paid against it.
3. **A punch reaches a payslip.** Local punch agent (HR-26) → attendance judgement (HR-18) →
   deduction candidate and decision (PAY-04) → payroll step (PAY-01) → payslip (PAY-02) → dispute
   (PAY-06) → refund into a later run. An offline agent (F-HR-022) or a divergent working-day rule
   (F-HR-008) surfaces weeks later as a dispute.
4. **A hire reaches sales credit.** Joining form (RCT-10) → employee and seat (HR-01, HR-14) →
   attribution restamp (SAL-03) → closing achievement for the seat holder (SAL-04) → probation
   evidence and Employee 360 (HR-11, HR-03). A lagging seat state blocks the form (F-RCT-010).
5. **A visit reaches a deduction and a rank.** Visit (CRM-02) → countable view → KPIs (CRM-10),
   Ranks (CRM-12), deduction evidence (PAY-04), probation double-visit feedback (HR-11), Early
   Birds (HR-21). Source: crm-field §5 and §6.

## 5. Shared services

| Shared service | Where it lives | Who uses it | One implementation or several | Findings |
| --- | --- | --- | --- | --- |
| Session and identity | `src/lib/auth/server.ts:763` | Every route and page | One | none |
| Permission matrix | `src/lib/auth/permissions.ts:2757` | Every module | One matrix, plus role-name gates in many routes that an override does not move (platform §7) | F-PLT-002, F-HR-013, F-MKT-010 |
| Service-role database client | `src/lib/supabase/server.ts:308` | Every module (2,671 call sites) | One client; the user-scoped client is used at 7 sites | F-PLT-003, F-ENG-003 |
| Notification door and outbox | `src/lib/notifications/system.ts:2645`, `email.ts` | Every workflow module | One door, bypassed by direct email senders and by five or more WhatsApp senders | F-COM-001, F-COM-002, F-COM-010, F-COM-024 |
| The one AI door | `src/lib/ai/openai-client.ts:398`; sales fail-over wrapper | Recruitment, Phoenix CRM, sales mapping, direct orders, Make It Happen | One, pinned by a test (platform §2) | none |
| Workflow registry | `src/lib/workflow-registry/runtime.ts:7` | Leave, coaching, marketing, outstation, resignations, probation, contracts, offers, payroll, direct orders | One registry plus five code-only transition tables; marketing guards four actions only | F-NAV-012, F-NAV-013, F-MKT-007 |
| Employee directory | `src/lib/employees/employee-directory.ts:1439` | Every module that shows or scopes people | One, with a per-process cache and whole-directory reads on single-record actions | F-HR-020, F-HR-021 |
| HR-id key | `src/lib/hr-id.ts` | Every module | One canonical helper and at least sixteen private copies | F-HR-009, F-DB-001 |
| Customer and pharmacy master | Five folders (sales §2, SAL-13) | Sales, marketing, direct orders, Phoenix CRM | No single owner; nine name-folding functions | F-SAL-010 |
| Audit log writers | `src/lib/admin/audit.ts:555` and `:570`; `automated-payroll/audit.ts:18` and `:64`; `sales/mapping-audit.ts:20`; append-only deduction and candidate event tables | Every module | Several; best-effort and required writers coexist, and some money actions write none | F-PAY-001, F-PAY-002, F-PAY-003, F-HR-001, F-MKT-002 |
| Request validation | Hand-written per handler | Every API route | No shared schema layer | F-ENG-004, F-UXS-004 |

## 6. Shared data ownership

The risk column is "Other modules that write it": every entry there is a second hand on the record.
Table names are as given in the cluster records.

| Data object | Owning module | Main tables | Other modules that read it | Other modules that WRITE it | Finding |
| --- | --- | --- | --- | --- | --- |
| Employee | Employee master (HR-01) | `employees`, `app_auth_users` | Every module | Joining form (through the owner's function), hiring pack facts, probation decision (flags), resignation functions, employee import | F-HR-001, F-HR-024, F-DB-001 |
| Seat and organogram | Organogram (HR-14) | Seat model views `au_v_org_tree`, `au.line_area_map`, `au.occupancy_history`; `position_vacancies` | Sales attribution, Phoenix CRM, recruitment, reports | Employee insert trigger, resignation functions, seat transfer, area consolidation | F-RCT-010, F-RCT-015 |
| Leave request | Leave (HR-17) | `v2_vacation_requests` and its step, event and attachment tables | About 40 files in attendance, deductions, calendars, Phoenix CRM, retention risk, probation | Deductions charges the leave balance (LIKELY, `deductions/leave-balance.ts`; writer not traced) | F-HR-007 |
| Attendance day | Attendance (HR-18) | `attendance_raw_punches`, `attendance_exceptions`, digest tables | Deductions, HR reports, private calendar | Punch agent through the ingest route only | F-HR-022 |
| Deduction | Deductions (PAY-04) | `deductions_candidates`, `deductions_decisions`, `deductions_publication_lines` | Payroll, portal, Employee 360, probation | Attendance day report, HR reports bridge, Dispute Center | F-HR-013, F-PAY-003, F-PAY-004, F-PAY-005 |
| Payroll run | Automated Payroll (PAY-01) | `automated_payroll_runs`, `automated_payroll_draft_rows`, `automated_payroll_audit` | Finance views, reconciliation | None found; the Copilot shares decision tables and is excluded per month | F-PAY-017 |
| Salary master | Employee master (HR-01) | `employee_compensation`, salary change log | Payroll, offers | Hiring pack facts, through `upsertEmployee` (`hiring-pack/service.ts:1436`); employee import, directly (`app/api/imports/employees/confirm/route.ts:986`) | F-HR-001 |
| Salary batch and payslip | Batch payroll (PAY-02) | `salary_batches`, `salary_records` | Employee portal, finance | Three producers: upload, Copilot, Automated Payroll | F-PAY-009 |
| Expense claim | Outstation and expenses (PAY-08) | `outstation_expense_requests`, `outstation_expenses`, `expense_claims` | Payroll, Employee 360, private calendar | Payroll publish stamps trips paid; a job rebuilds the mirror table | F-PAY-011 |
| Sales fact | Sales import (SAL-01) | `source_of_sales_import_batches`, `source_of_sales_import_rows`, rollup tables | Closing, dashboards, marketing ROI, Phoenix CRM brick board | Three import doors; mapping re-point functions; a direct-order batch function (UNVERIFIED what it writes) | F-SAL-002, F-SAL-003 |
| Monthly closing | Closing engine (SAL-04) | `monthly_closing_publications`, `monthly_closing_locks` | Targets, rankings, portal, incentives, Spotlight, Employee 360, Customer 360 | None found | F-SAL-001 |
| Target | Targets (SAL-06) | `au.monthly_targets` | Closing, Sales vs Target, incentives | None found | none |
| Customer and pharmacy | No single owner (SAL-13) | `source_of_sales_customer_map`, `direct_order_pharmacies`, `marketing_pharmacies`, `phoenix_crm_customers`, `customer_identity_masters` | Sales, marketing, direct orders, Phoenix CRM, Customer 360 | Each of the five owners writes its own register | F-SAL-010 |
| Territory (brick, area, region) | Mapping and territory (SAL-02, SAL-11) | `source_of_sales_bricks`, `source_of_sales_areas`, `source_of_sales_regions`, `au.line_area_map` | Attribution, Phoenix CRM, marketing, organogram | HR seat transfer (occupancy), brick-move drain job | none |
| Product | Sales import (SAL-01) | `source_of_sales_products`, `source_of_sales_product_aliases`, price history | Closing, Employee 360, marketing, direct orders | Not traced (UNVERIFIED) | none |
| Visit | Visit recording (CRM-02) | `phoenix_crm_visits`; retired vendor archive tables | KPIs, ranks, deductions, Employee 360, probation, calendars | None found beyond the Super Admin delete | F-CRM-001, F-CRM-010 |
| Plan | Two owners: rep plans (CRM-04), weekly planning (CRM-13) | `phoenix_crm_plans`, `employee_plan_headers` | Deductions, approvals hub, private calendar, Employee 360 | Manager plans (CRM-05) write the weekly-planning headers | F-CRM-008 |
| Candidate | Candidate pool (RCT-01) | `ats_candidates`, `ats_candidate_status_events`, `ats_files` | Interviews, offers, hiring-manager folders | Inbound intake, CV reading (gap-fill), joining form (hired status), employee create route | F-RCT-005, F-RCT-008 |
| Offer | Offers (RCT-10) | `offers`, `offer_acceptances` | Employee master, new-hire mailbox | Employee create route links the offer (`app/api/employees/route.ts:240`) | F-RCT-008 |
| Marketing request | Marketing requests (MKT-01) | `marketing_requests`, `marketing_request_approval_steps`, `marketing_request_events` | ROI, approvals, direct orders | Direct-order offset function locks both rows (marketing-orders §2) | F-MKT-006 |
| Direct order | Direct orders (MKT-06) | `direct_order_requests`, `direct_order_marketing_offsets` | Closing, marketing ROI | Marketing settlement offset | F-MKT-005 |
| Safety report | Report It (MKT-09) | `report_it_reports`, `report_it_dashboard_access`, `report_it_audit_logs` | Read-all holders | Nothing in code writes the access table or the audit table | F-MKT-002, F-MKT-009 |
| Notification | Notification core (COM-01) | `notification_events`, `notification_deliveries`, `notification_outbox` | Bell, badges, daily digest | Direct email senders and WhatsApp senders act outside these tables | F-COM-001, F-COM-010 |
| Mailbox | Mailbox provisioning and off-boarding (COM-17, COM-18) | `mailbox_offboarding_tasks`, new-hire task rows | HR, personal mailbox | Resignations and joining form, through the owner's functions | F-COM-003 |
| Device | Company device register (COM-19) | `company_devices`, `device_assignments` | Resignations board, Employee 360 | None found | none |

## 7. Missing connections

Places where a hand-off should exist and does not.

| Gap | What is missing | Evidence |
| --- | --- | --- |
| Incentive to payroll | The calculated incentive is stored nowhere and has no link to the Additions column | F-PAY-007 |
| Expense approved after its payout month closed | No later run reads the trip and nothing carries it forward | F-PAY-011 |
| Deduction disputes to the Needs You board | The dispute queue has a rail badge but no board adapter | F-NAV-011 |
| Adverse drug reaction report to anyone | Status never changes after submit and no notice is raised; reads are not logged | F-MKT-004, F-MKT-002 |
| Hire hand-off repair | Steps after the employee insert are best-effort with no job that re-runs a failed one | F-RCT-008, F-HR-002 |
| Probation for office staff and managers | No case, no reminders and no decision step outside Medical Representatives; needs a business answer | F-HR-006 |
| Closing publish to every cache | Two cache families are not invalidated on publish or unpublish | F-SAL-009 |
| Sales truth check on a clock | The check that compares the import rollup with the closing runs only by hand | F-SAL-001 |
| WhatsApp and approval emails in the notification ledger | WhatsApp sends, and leave, offer and executive-approval emails, have no queue row and no retry | F-COM-010, F-COM-001 |
| Leaver's app passwords | The robot step that removes them cannot run; a person must do it | F-COM-003 |
| Leaver's devices | The resignations board shows devices still held, but no return task or block was found (LIKELY; confirm with HR) | `resignations/service.ts:754-757` |
| Change and download trails | No before and after record for employee changes; bank-file downloads write no audit row | F-HR-001, F-PAY-001 |
| Marketing pharmacy code re-check | The resolver runs once at capture and never again | F-MKT-011 |

## 8. Unnecessary coupling

| Coupling | Why it matters | Evidence |
| --- | --- | --- |
| Fifteen domain files import from the screen layer | A visual change can break a business rule | F-ENG-002 |
| 34 route and page files reach the database directly | Rules live where nobody looks for them | F-ENG-003 |
| About 40 files read the leave table directly | A new leave status must be remembered in each | F-HR-007 |
| Attendance writes deduction tables behind a role-name check | A money decision outside the Deductions module and the matrix | F-HR-013 |
| Held-salary balances rebuilt from a best-effort log row | A log write failure loses a money record | F-PAY-002 |
| Generic email sender holds payslip, probation and attendance special cases | A change to one notice risks all | F-COM-009 |
| One request runs about twenty-five unrelated daily jobs | One slow job delays or starves the rest | F-HR-012 |
| Mailbox robots run inside the web container | A browser automation shares the container that holds database keys | F-COM-020 |

## 9. Duplicate functionality across modules

| Function | Where it exists | Intended or accidental | Finding |
| --- | --- | --- | --- |
| "Is this a working day" | Six or more places across attendance, leave, calendars, compliance | Partly intended per seat | F-HR-008 |
| Cairo calendar day | Contracts, probation, lifecycle risk | Accidental | F-HR-023 |
| Probation decision | Legacy model and case model | Transitional | F-HR-005 |
| Employee exit | Employees-page resign (one database function) and the resignation workflow (separate writes) | Two doors with different safety | F-HR-003 |
| Money rounding | Three conventions | Accidental | F-PAY-006 |
| Semester achievement | Closing reader for managers, portal rows for representatives | Needs confirming | F-PAY-008 |
| Salary batch approval | Legacy workflow and Automated Payroll publish | Transitional | F-PAY-009 |
| Daily Deductions publish | Replace-everything route and per-line release | Old route still live | F-PAY-010 |
| Sales value by area | Closing engine and the import-rollup dashboards | Predates the closing rules | F-SAL-001 |
| Import money rules | Three front doors | Accidental | F-SAL-003 |
| Pharmacy and Arabic name folding | Nine functions | Accidental | F-SAL-010 |
| Plan status and deadlines | Two plan stores | Historical | F-CRM-008 |
| Call-rate targets | Three literals | Accidental | F-CRM-003 |
| Approval state machines | Registry, database functions, code tables | Three styles | F-MKT-007, F-NAV-013 |
| Document engines and browser launcher | Five engines, two launchers | Accidental | F-RCT-002, F-RCT-006 |
| Comment threads | Six stores | Accidental | F-COM-011 |
| Public share-token handling | Territory preview, marketing and direct-order sheets, interview calendar | Each stores or expires tokens its own way | F-SAL-006, F-MKT-012, F-RCT-004 |

## 10. The ten most important end-to-end business workflows

Each trace names the role, the permission, the route or service, the tables, the notices and the
audit trail, then where it can break and a confidence label.

### 10.1 Hire to first payslip

1. **Applicant applies** by careers form, WhatsApp or email. No sign-in: captcha and a per-address
   limit, webhook signature, or cron secret. `POST /api/public/apply` writes `ats_candidates`,
   `ats_files`, `ats_cv_intake_events`. The confirmation email skips the outbox (F-COM-001).
2. **HR or Talent Acquisition screens and books interviews.** `requireRecruitmentAccess` plus the
   candidate fence. `createInterviewBooking` writes `ats_interview_bookings`; invitation by email
   and WhatsApp. Trail: `ats_candidate_status_events` (append-only).
3. **Offer.** Talent Acquisition composes; the Super Admin approves (`offers:approve`). Writes
   `offers`. Approval notices use the notification door; the letter is a direct email.
4. **Candidate accepts on the joining form.** Signed, expiring token; no session.
   `offers/joining-form-service.ts:718-775` calls `upsertEmployee`, which writes `employees` and
   `employee_compensation` and closes the `position_vacancies` row; a trigger seats the person.
   Trail: `offer_acceptances` row.
5. **Account and mailbox.** `provisionNewHireAccess` creates the login; the mailbox task opens and
   HR is told in-app and on Telegram. No hire-to-device hand-off was found (UNVERIFIED).
6. **Probation.** A trigger opens a case for Medical Representatives; a scheduled job sends the
   Day 30, 60 and 75 emails to one recipient (owner rule); the Super Admin or CEO decides.
7. **First payslip.** The person appears in the payroll Joiners step; publish writes
   `salary_records` and raises the payslip notice.

**Where it can break:** steps after the employee insert are best-effort with no repair job
(F-RCT-008, F-HR-002); a lagging seat state blocks the form (F-RCT-010); no probation outside
Medical Representatives (F-HR-006); two probation models (F-HR-005); later edits to the hire date
keep no history (F-HR-001); the mailbox robot depends on a vendor console (F-COM-019).
**Confidence:** VERIFIED in code for steps 3, 4 and 6; LIKELY for step 7; UNVERIFIED for the device
step.

### 10.2 Monthly payroll run to bank file

```mermaid
sequenceDiagram
    autonumber
    actor SA as Super Admin
    participant RUN as Automated Payroll
    participant DED as Deductions module
    participant EXP as Outstation ledger
    participant DB as Database claim and audit
    participant FIN as Finance viewers
    participant EMP as Employees
    SA->>RUN: Start or resume the month run
    SA->>RUN: Save and confirm each step
    SA->>RUN: Confirm Part 1
    RUN->>DB: Claim the transition and freeze first instalments
    RUN-->>FIN: Notice that Part 1 files are ready
    DED-->>RUN: A late decision reopens the deduction step
    SA->>RUN: Confirm Part 2 with acknowledgements
    RUN->>DB: Required stamp written inside the claim
    FIN->>RUN: Download files matched to the stamp
    SA->>RUN: Publish
    RUN->>DB: Create and prove the salary batch and records
    RUN->>EXP: Stamp trips paid
    RUN-->>EMP: Payslip available notice
    RUN->>DB: Published audit row, best effort
```

1. **Start.** Super Admin only (`automated-payroll/permissions.ts:17-19`).
   `POST /api/automated-payroll/runs` writes `automated_payroll_runs`; audit `run_started`.
2. **Steps.** Save writes `automated_payroll_draft_rows` under a run hold; audit `step_saved` plus
   per-cell history. Confirm freezes the figures read from Deductions and the outstation ledger.
3. **Confirm Part 1.** Claims the run in the database, freezes first instalments, notifies the
   CEO, Financial Advisor and Finance Manager, who download the Part 1 bank files.
4. **Late decisions** reopen the deduction step; Part 2 cannot confirm while one is open
   (`run-service.ts:1998-2003`).
5. **Confirm Part 2.** `confirmPart2` (`run-service.ts:1945`) runs the gates and writes the
   required stamp inside the claim (`:2177`). Finance files are matched to the stamp.
6. **Publish.** `publishToPayslips` (`run-service.ts:2646`) re-validates against the stamp, writes
   `salary_batches` and `salary_records`, stamps paid trips, notifies employees and finance, then
   writes the `published` audit row.

**Where it can break:** bank-file downloads leave no trail (F-PAY-001); the held-salary record
rides on a best-effort row (F-PAY-002); no generic approval row for the batch (F-PAY-009); a slow
publish can be overtaken after 15 minutes (F-PAY-014); cancel is allowed after files may have been
executed (F-PAY-016); no per-row version on step saves (F-PAY-017).
**Confidence:** VERIFIED in code (payroll-money §6 A); the step arithmetic was sampled, not traced.

### 10.3 Leave request to approval to attendance and deduction

```mermaid
sequenceDiagram
    autonumber
    actor E as Employee
    participant LV as Leave service
    participant M as Manager chain
    participant HR as HR acknowledgement
    participant N as Notification door
    participant RD as Leave readers
    participant DED as Deductions module
    E->>LV: Submit type, dates and evidence
    LV-->>M: Direct email to the first approver
    LV->>N: In-app and Telegram notice to approvers
    M->>LV: Approve by page or signed email link
    LV->>HR: Next step once managers have approved
    HR->>LV: Acknowledge with accepted evidence
    LV->>LV: Paid leave through one locked database function
    LV->>N: Decision notices after the reply
    RD->>LV: Attendance, calendars and compliance read approved days
    DED->>LV: Vacation connector reads approved and unpaid days
```

1. **Submit.** Employee on the portal; `leave` create is asserted inside the service
   (`vacation/service.ts:460`). Writes `v2_vacation_requests`, approval steps and an event; a
   failed attachment deletes the request (`:3854`).
2. **Notify.** One direct email to the first approver (`service.ts:2361`) plus in-app and Telegram
   notices through the door (`:2393`).
3. **Manager chain.** District, regional, then national manager for the field force; direct
   manager for office staff. `leave` approve. Return for edit is possible at every step.
4. **HR acknowledgement,** with accepted evidence.
5. **Final approval.** Paid annual and emergency leave go through `phx_apply_vacation_paid_approval`
   (a per-employee lock); other types use a status-compare update. Trail: event row and a required
   audit row.
6. **Readers.** Attendance, deductions, calendars and payroll pick up the approved days.

**Where it can break:** the non-paid branch writes the step before the status check (F-HR-010);
about 40 readers with different status sets (F-HR-007); the manager email has no retry
(F-COM-001); policy constants live in code (F-HR-018).
**Confidence:** VERIFIED in code (people-hr §6 B, communication-devices §6.1).

### 10.4 Daily attendance punch to deduction to dispute

1. **Punch.** A local agent reads the device and posts batches to `/api/attendance/raw-punches`
   with one shared token. Writes `attendance_raw_punches`.
2. **Judgement.** Reports and the weekly digest judge the day against schedule, approved leave and
   excuses. The field force is judged from Phoenix CRM and calendar evidence.
3. **Candidate.** Connectors write `deductions_candidates`; proven worked days are suppressed.
4. **Decision.** `deductions:approve` on the route and Super Admin again in the service
   (`deductions/service.ts:1756`). `recordDecision` (`:1732`) upserts `deductions_decisions`.
   Trail: a generic audit row with new values only.
5. **Release.** A push writes the portal line in `deductions_publication_lines` and a notice;
   Daily Deductions releases one line at a time under a database lock and emails the employee.
6. **Dispute.** The employee disputes any non-cleared item (`employee_profile` read plus
   ownership). The Super Admin decides (`dispute-center/deduction.ts:529`): accept, reduce or
   reject. A paid month becomes a refund in Other additions. Trail: case events, `dispute_refunds`.

**Where it can break:** agent offline (F-HR-022); attendance decides money outside the module
(F-HR-013); decisions overwrite with no before-value and no revision (F-PAY-003, F-PAY-004); the
dispute decision is several separate writes (F-PAY-005); disputes are absent from the Needs You
board (F-NAV-011); working-day rules differ (F-HR-008); the old publish route is still live
(F-PAY-010).
**Confidence:** VERIFIED in code for steps 4 to 6; connectors were sampled only (LIKELY for step 3).

### 10.5 Sales import to mapping to monthly closing to publish to incentives

```mermaid
sequenceDiagram
    autonumber
    actor SFE as SFE Manager or Super Admin
    participant IMP as Sales import
    participant MAP as Customer and brick mapping
    participant ATT as Attribution and rollups
    participant CLO as Closing engine
    actor SA as Super Admin
    participant RDR as Published readers
    participant INC as Incentive tab
    SFE->>IMP: Upload and validate a distributor sheet
    IMP->>IMP: Commit batch and rows, supersede the old batch
    IMP->>MAP: Resolve customer to brick, area and region
    IMP->>ATT: Rebuild rollups under per-batch locks
    CLO->>ATT: Read rollups and apply the closing rules
    SA->>CLO: Publish the line and period
    CLO->>CLO: Period gate, split check, snapshot by trigger
    CLO-->>RDR: Invalidate caches and email managers
    RDR->>CLO: Targets, rankings, portal and exports read the closing
    INC->>CLO: Managers graded on the published closing
```

1. **Upload and validate.** SFE Manager or Super Admin; `sales:import`. Three front doors write
   `source_of_sales_import_batches` and `source_of_sales_import_rows`.
2. **Map.** `source_of_sales_customer_map` resolves brick, area and region; unmapped customers
   surface in Missing Data. Trail: mapping audit rows (`sales/mapping-audit.ts:20`).
3. **Rollups and attribution.** Refresh functions run under locks; the restamp job credits the
   seat holder as of the month. The closing engine reads the rollups and applies the owner-locked
   rules.
4. **Publish.** Super Admin and `sales:import` (`monthly-closing/publish/route.ts:21,53,68`).
   `publishClosing` (`sales/monthly-closing-publication.ts:361`) checks the period gate and the
   split, upserts `monthly_closing_publications` (a trigger takes the snapshot), invalidates
   caches, emails managers best-effort.
5. **Readers.** Sales vs Target, rankings, portal, Spotlight, Employee 360, Customer 360, exports.
6. **Incentives.** The portal computes each figure on read; HR types the amount into payroll
   Additions by hand.

**Where it can break:** duplicate files detected per period only (F-SAL-002); money rules wired per
front door (F-SAL-003); per-row database calls on mapping saves (F-SAL-004); five readers use the
import rollup, not the closing (F-SAL-001); two cache families not invalidated (F-SAL-009); the
incentive is never stored or reconciled (F-PAY-007); representatives may read a different source
from managers (F-PAY-008).
**Confidence:** VERIFIED for publish and its guards; LIKELY for the engine internals and for
F-SAL-001's numeric effect (sales §6 A).

### 10.6 A representative's visit day in Phoenix CRM

1. **Plan.** The representative sends a week; the district manager and then the SFE Manager
   decide. Writes `phoenix_crm_plans`. A sent week changes only by an edit request.
2. **Open Today.** `GET /api/phoenix-crm/today` reads the planned day.
3. **Capture.** The form mints a visit id, takes a live photo with the device's own location and
   stores it in a private bucket through a one-time upload slot.
4. **Save.** `POST /api/phoenix-crm/visits`: same-origin check, `phoenix_crm` create, viewer scope,
   then `saveVisit` (`phoenix-crm/server/visits.ts:1544`) applies the day, distance, cap and
   duplicate rules and writes `phoenix_crm_visits`. A failed send stays in the browser and retries
   while a page is open.
5. **After the reply.** Silent integrity detectors (`phoenix_crm_location_integrity`), first-visit
   notice, double-visit request. Notices are in-app, Telegram and push, never email (owner rule).
6. **Downstream.** Countable view, KPI board, nightly ranks, deduction evidence, manager boards.

**Where it can break:** the offline queue covers representatives only and drops entries after two
hours (F-CRM-005); two plan stores (F-CRM-008); call-rate targets written three times
(F-CRM-003); the visit report pages a view the module's own rule says not to page (F-CRM-002).
**Confidence:** VERIFIED for the visit path (crm-field §6); LIKELY for board and rank internals.

### 10.7 Direct order from capture to approval to collection

1. **Validate the venue.** The representative proves the pharmacy with a located photo and a code
   or licence.
2. **Raise the order.** `direct_orders` create. Writes `direct_order_requests` and items.
3. **Approval ladder.** Each decision calls `phx_apply_direct_order_decision` under a row lock;
   `direct_orders` approve. Notices in-app, by email, Telegram and push. Trail: order events.
4. **Finance.** A named finance authority or the Super Admin books the sales month (owner-locked
   month rule), uploads the invoice, records collections and fees. A marketing settlement lowers
   the debt without cash.
5. **Closing.** The order counts in the booked month at the pharmacy's brick and area.
6. **Housekeeping.** A scheduled job expires held orders; a nightly check compares order value
   with its sums.

**Where it can break:** collection updates the remainder with no lock while the offset path locks
(F-MKT-005); the share token is stored in clear (F-MKT-012); every route delegates its permission
check to the service (F-MKT-016).
**Confidence:** VERIFIED for the decision and collection paths; LIKELY for the closing hand-off
(named in code, not traced).

### 10.8 Marketing request to approval to ROI

1. **Draft.** The representative picks a validated customer and its coded pharmacies. Writes
   `marketing_requests`.
2. **Submit.** Approval steps are built from `marketing_workflow_steps`; the first approver is
   notified through the notification door.
3. **Decide.** The service checks the step is assigned to the actor and that the actor is not the
   requester; `phx_decide_marketing_request_step` stamps the step and moves the request. Trail:
   `marketing_request_events` (written by trigger).
4. **Finance.** CEO approval, execution, finance evidence, invoice status, hold and ageing.
   Reminders never use email (owner rule).
5. **ROI.** An hourly job rebuilds fact tables from the attribution ledger. ROI is the declared
   carve-out from the closing truth.

**Where it can break:** a cancel can be overwritten by a decide in a narrow window (F-MKT-006);
the workflow registry guards only four actions (F-MKT-007); pharmacy codes are resolved once
(F-MKT-011); readers may not see the age of ROI data (F-MKT-014); the executive-approval
announcement is a direct email with no retry (F-COM-001).
**Confidence:** VERIFIED for the decide path; LIKELY for ROI internals (service sampled).

### 10.9 Expense and outstation claim to approval to payroll

1. **Submit.** Field staff; `outstation` create (`/api/outstation/submit`). Writes
   `outstation_expense_requests`; a duplicate trip is refused. Notice to the direct manager
   through the door. Nothing auto-approves.
2. **Approve.** Super Admin; `assertOutstationAdminAccess` with approve. The decision is pinned to
   the revision the reviewer saw (`outstation/service.ts:3719`). Trail: an audit row with old and
   new values (`:3796-3808`).
3. **Release to payroll.** An evidence and workload gate decides the push into
   `outstation_expenses`.
4. **Payroll.** The Expenses step reads by payout month; publish stamps the trips paid.
5. **Check.** A read-only expenses-against-payslips tab.

**Where it can break:** a trip approved after its payout month was published is paid to nobody
(F-PAY-011); status write, push and audit are three steps without one transaction (payroll-money
§6 C); a second approve may re-run the push (F-PAY-015, UNVERIFIED at the audit; fixed by #315, re-checked 19 November); the expense decision appears
to have no notice of its own (F-COM-024, LIKELY).
**Confidence:** VERIFIED for approve and its guards; UNVERIFIED for push idempotency.

### 10.10 Resignation to off-boarding to final settlement

1. **Record the exit.** Either the Employees-page resign (one database function) or the workflow
   on the resignations page: submit, review, approve, complete. `resignations` create and update
   with a per-record scope check. Writes `employee_resignations`,
   `payroll_resignation_candidates`, `position_vacancies`, `employees`.
2. **Notify.** `workflow_updated` and SLA reminders through the notification door to HR.
3. **Vacancy and seat.** The replacement vacancy opens; the seat is vacated the day after the last
   working day (owner rule).
4. **Access.** The sign-in gate switches access off on the effective date.
5. **Mailbox.** A revocation task is opened best-effort (`resignations/service.ts:1381-1390`); the
   daily sweep (08:15 Cairo) opens any that are missing and alarms on overdue ones.
6. **Devices.** The board lists devices the leaver still holds (`resignations/service.ts:754-757`).
7. **Final settlement.** The payroll Resignations step prorates the last pay; the Deductions
   module has a final-settlement connector.
8. **Reverse.** Reject or cancel restores the person before the record is stamped.

**Where it can break:** "complete" marks the record before four later writes (F-HR-003); two open
resignations for one person are possible (F-HR-004); app passwords survive (F-COM-003); no device
return task was found (LIKELY); the resignation workflow carries no clearance checklist, by owner
rule (people-hr §2); employee changes keep no history (F-HR-001).
**Confidence:** VERIFIED for steps 1 to 6; LIKELY for step 7 (step definition read, arithmetic
not traced).

### Also noted: adverse drug reaction reporting

Any signed-in employee submits a report; one row is stored in `report_it_reports`; read-all
holders see a dashboard. There is no status change, no notice and no log of who read a report
(F-MKT-001 to F-MKT-004, F-MKT-009). The flow is too short to be one of the ten, but its gaps
concern patient data.

## 11. Recommended integration architecture

**Design proposal. Nothing in this section was implemented, and no code was changed.** It
describes a target the findings above point to and keeps every owner-locked rule as it is.

1. **One owner module per data object, with read services for the rest.** The owner is the only
   writer; others call a named read function. First candidates: approved-leave days (F-HR-007),
   deductions (F-HR-013), plan status (F-CRM-008), customer and pharmacy name keys (F-SAL-010),
   and one persist function behind the three sales import doors (F-SAL-003).
2. **One event and notification door.** A typed register of notice types (F-COM-002); every
   approval email through the outbox (F-COM-001); WhatsApp as a channel with a delivery row and
   retry (F-COM-010); one approval-notice helper (F-COM-024).
3. **One workflow register for every state machine.** One transition table per workflow, used by
   the database functions, the screens and Workflow Control alike (F-MKT-007, F-NAV-013); the
   missing queues feed the Needs You board from the loaders the badges use (F-NAV-011).
4. **Transactional or compensating multi-write operations.** One database function per chain, or
   a recorded claim and a repair job: hire (F-HR-002, F-RCT-008), complete a resignation
   (F-HR-003), dispute decision (F-PAY-005), non-paid leave approval (F-HR-010), direct-order
   collection (F-MKT-005), candidate merge (F-RCT-005).
5. **One audit writer with two strengths.** A required writer for money, access and patient-data
   actions that fails the action when the row cannot be written, and a best-effort writer for the
   rest; before and after values on every decision (F-PAY-001, F-PAY-002, F-PAY-003, F-HR-001,
   F-MKT-002).
6. **Scheduled reconcilers for hand-offs that stay manual.** Approved claims in a published payout
   month (F-PAY-011); calculated against paid incentive (F-PAY-007); import rollup against the
   closing (F-SAL-001); employee without login, mailbox or candidate status (F-RCT-008).
7. **Guards the build can check.** A test that every delegating route reaches a permission check
   (F-PLT-002), a shared request schema at the API boundary (F-ENG-004), and database links to the
   employee key added table by table (F-DB-001).

Suggested order: 5 and 6 first (they add visibility and change no behaviour), then 4 on the money
and lifecycle chains, then 1 to 3.

## 12. Limits of this map

- No page was opened in a browser, at desktop or phone-width (web), and nothing was run. Flows are
  read from code and from the twelve cluster records.
- The cluster records mark several modules "Partial": engine arithmetic, deduction connectors,
  closing database functions and board internals were sampled, not traced line by line.
- The payroll Joiners and Resignations step arithmetic was not traced (LIKELY).
- Items marked LIKELY or UNVERIFIED in this file:
  - no device hand-off on hire, and no device return task on exit (code search only; HR can
    confirm);
  - what the direct-order batch function writes into the sales import tables;
  - that the Deductions module is the writer of leave-balance charges;
  - which screens write products and prices;
  - the direct-order to closing hand-off (named in code, not traced);
  - the numeric effect of F-SAL-001 and the representative path in F-PAY-008;
  - push idempotency on a second expense approval (F-PAY-015).
- The two cluster records that describe leave use different table names for the same request
  store; this file follows people-hr.
- Counts (call sites, files, readers) are taken from the cluster records and were not recounted.
