# Phoenix — executive audit report

**Audit date:** 13 November 2026 (started 14:03 Cairo) · **Baseline:** `origin/main` at
`10e3a1486a6d7422940c555ad0ef7d1c05f6a118` · **Scope:** the web application, its database and its
operations.

**This was a read-only audit.** No code, setting, permission, migration or production record was changed.
The only files written are the reports in this folder. Every problem found was recorded, queued for a
later session, and the audit continued.

> **Updated 19 November 2026.** The audit was continued six days later, read-only. Section 17 has what
> `main` has fixed since, the 15 unverified findings settled, two new findings and the measured sales gap.
> The tables below keep the figures of 13 November.

## 1. Executive summary

### Overall assessment

Phoenix is a working, heavily used business system that does what the company needs: it hires, pays,
tracks attendance, plans and records field visits, closes sales each month and handles orders and
marketing spend. Its access boundary is sound and its release process is controlled. **No Critical
finding was recorded.**

Its weaknesses are structural, not functional. The system has grown quickly and its own good rules — one
home for each kind of logic, one source for each figure — are stated but not enforced. The result is
duplication, hand-offs that can stop half-way without telling anyone, and a short route back from a data
mistake.

Across the twelve dimensions that could be scored, the mean is **58 out of 100** — "working, with
confirmed structural weaknesses". Two dimensions, the phone experience and performance, could not be
scored because no page could be opened in a browser during the audit
(`PHOENIX_SYSTEM_HEALTH_SCORECARD.md`). On 19 November a browser pass on production gave the phone
experience a provisional 62 at Low confidence; the mean of the thirteen is still 58 (section 17).

### What was found

| Measure | Result |
| --- | --- |
| Modules discovered | 157 — 49 fully audited, 108 partially, 0 blocked |
| Features recorded | 433 — none proposed for removal |
| Findings | 211 — Critical 0, High 20, Medium 107, Low 84 (215 on 19 November; section 17) |
| Confidence | Verified 150, likely 46, unverified 15 (on 19 November: verified 163, likely 45, unverified 2, refuted 3) |
| Priority | P0 3, P1 25, P2 99, P3 84 |
| Recommendations | 87 — Confirmed 62, Proposed 8, Validation Required 17 (on 19 November: 65, 9 and 13) |
| Follow-up sessions | 14, in five waves |

### Main strengths

- **The access boundary held.** Of 833 routes that change data, none was found without a server-side
  check, and no case was confirmed of a role reading data it is not meant to read.
- **Releases are controlled.** A new version does not serve until its checks have passed, and the running
  system reports which version it is.
- **The business rules that matter most are locked and tested** — the sales truth rule, the Office
  allocation rule, the pay formulas, the navigation rulings and the look of the interface.
- **Nothing listed is broken.** All 366 navigation destinations resolve to a real page.
- **The reliable machinery already exists** — an outbox that retries, a drain monitor, job heartbeats, a
  workflow registry. Most recommendations extend something that is already there.

### Main weaknesses

- **Recovery.** Production has no point-in-time recovery; seven daily backups are the whole route back.
- **Hand-offs between modules are best-effort.** Hiring, exit, late-approved expenses and several money
  changes are chains of separate writes.
- **Shared records have more than one home.** Two plan stores, two probation models, six comment stores,
  three sales import doors, nine customer name-matchers, about forty direct readers of leave.
- **Very large files and repeated helpers.** 28 files of 3,000 lines or more; sixteen private copies of the
  employee-id rule.
- **Tests that read the code instead of running it.** 2,081 of 2,853 test files check source text.

### Most important risks

1. A held salary can be forgotten without trace (F-PAY-002).
2. A bad bulk write could cost up to a day of every module's work (F-DB-011).
3. A person who has left may keep working mail access (F-COM-003).
4. Patient safety reports can be read with no log of who read them (F-MKT-002).
5. Sales figures on five screens are computed beside the published closing and never checked against it
   (F-SAL-001 (verified 19 Nov) — the design is verified; a numeric difference was not measured).

### Greatest improvement opportunities

- **One navigation catalogue and sixteen areas** — every page declared once, each kind of work with one home.
- **One owner per shared record** — one plan store, one customer master, one leave reader.
- **Atomic money changes and a nightly reconciliation** — nothing half-done, nothing missed unseen.
- **Behaviour tests on money and access** — the step that makes every later improvement safe.

## 2. System coverage

| Measure | Count |
| --- | --- |
| Total modules discovered | 157 |
| Total modules inspected | 157 |
| Fully audited | 49 |
| Partially audited | 108 |
| Blocked | 0 |

"Partially audited" means the module was read in code but not exercised in a browser, or its largest files
were sampled, not read end to end. Each module record says which. No module is reported as having passed.

**What was inspected.** 516 pages, 1,256 route handlers, 149 domain folders and files, 1,194 migrations,
2,853 test files, the full navigation configuration, the permission matrix of 19 roles by 70 resources, and
the production database catalogue and usage statistics (559 tables, 570 functions, 3,833 MB), read-only.

**Coverage limits**

| Limit | Effect on the audit |
| --- | --- |
| The local interface gave no answer on three attempts (last at 14:24 Cairo) | No page was opened in a browser. Interface and navigation findings are from code. The phone experience and performance are not scored. No per-role browser sweep was run |
| Live permission overrides, module locks and per-person grants are database rows and were not read | Every access statement describes the compiled defaults, not production today |
| 185 of the 199 services that hold their own access check were not opened | "No unguarded route found" rests on 14 opened services and a 74-route sample |
| The hosting, scheduler and mail-provider dashboards were not opened | The recovery setting, the job schedule and the mail console are described from the repository and its documents |
| The largest files were sampled | Findings inside files of several thousand lines may be incomplete |
| No failure was provoked and no load was applied | Reliability and scalability are judged from the design |
| No row of pay, personal or patient data was read into any report | Data-quality findings are structural; record-level accuracy was not audited |
| One top-level application folder is frozen by a standing owner rule | It was not opened and has no rows in any report |

## 3. Current architecture

### System overview

Phoenix is one web application with one database. People reach it through three shells over the same
pages: an admin shell for the Super Admin, executives and finance; an HR rail for the HR seats; and an
employee portal for everyone else. Nineteen roles each land on their own page. Business rules live in
domain folders that the pages and route handlers call. Scheduled work is triggered from outside by a
scheduler calling 50 routes; email and other notices pass through an outbox that retries.

### Main modules

| Cluster | Modules | Fully audited | Findings |
| --- | --- | --- | --- |
| Platform, access and operations | 13 | 12 | 12 |
| Navigation, shell and action hubs | 13 | 0 | 22 |
| People and HR | 26 | 15 | 25 |
| Recruitment and hiring documents | 20 | 0 | 16 |
| Payroll and money | 10 | 8 | 17 |
| Sales and closing | 17 | 3 | 14 |
| Phoenix CRM and field analytics | 14 | 4 | 15 |
| Marketing, orders and pharmacovigilance | 10 | 2 | 16 |
| Communication, mailboxes and devices | 25 | 0 | 24 |
| Engineering, tests and CI | 9 | 5 | 19 |
| Interface consistency (a review across all modules, not a module) | — | — | 18 |
| Database (a read-only review of the production catalogue, not a module) | — | — | 13 |
| **Total** | **157** | **49** | **211** |

### Integration architecture

Modules are joined in three ways: by shared tables that several modules read directly; by function calls
from one domain folder into another; and by scheduled jobs that carry work from one module to the next.
There is no event bus and no integration layer; the database is the meeting point.
`PHOENIX_MODULE_DEPENDENCY_MAP.md` maps the relationships, the shared services, who owns each shared
record, and the ten most important workflows end to end.

### Major structural weaknesses

1. **The layering rule is not enforced.** 34 files in the page layer open the database themselves; 15
   domain files import from the interface layer.
2. **Shared records have no single owner.** Leave is read directly by about forty files, each with its own
   list of statuses.
3. **Workflows are governed in two ways.** A registry governs nine state machines; five more live only in code.
4. **Multi-step changes are not atomic.** A failure part-way leaves a half-applied result.
5. **File size.** 28 files of 3,000 lines or more, several of them in money and approval paths.

## 4. Module-level findings

Every module has a full record in `PHOENIX_SYSTEM_INVENTORY.md`, section 4, and in its cluster record
under `modules/`. The tables below give each module's audit status and its open findings. A module with
no finding has none recorded; that is not a statement that it passed everything, and its status column
says how far it was inspected.

### Platform, access and operations

The access boundary held in every route opened, and the permission matrix has hard limits that cannot be overridden. The weak points are at the edges: permissions fall back to defaults when the override table cannot be read, and the route test proves a guard is written, not that it runs first.

**13 modules · 12 findings** (High 0, Medium 3, Low 9).

| Module | Name | Audit status | Assessment | Open findings |
| --- | --- | --- | --- | --- |
| PLT-01 | Request proxy and security headers | Audited | Minor points | F-PLT-010, F-PLT-011 |
| PLT-02 | Authentication, sessions and password lifecycle | Audited | Minor points | F-PLT-009 |
| PLT-03 | Roles, permission matrix, scopes and overrides | Audited | Minor points | F-PLT-004, F-PLT-010 |
| PLT-04 | Seat fences, View as Seat and test personas | Audited | No finding recorded | — |
| PLT-05 | Access registry and route guards | Audited | Confirmed weaknesses | F-PLT-002 |
| PLT-06 | Cron, background jobs and in-process timers | Audited | Minor points | F-PLT-005, F-PLT-010, F-PLT-012 |
| PLT-07 | Observability, error monitor, System Audit and health | Audited | Minor points | F-PLT-012 |
| PLT-08 | Share links, public and token routes | Audited | Confirmed weaknesses | F-PLT-001, F-PLT-007, F-PLT-008 (likely) |
| PLT-09 | Webhooks | Audited | No finding recorded | — |
| PLT-10 | Imports, uploads and exports | Partial | Minor points | F-PLT-006 (likely) |
| PLT-11 | AI door | Audited | No finding recorded | — |
| PLT-12 | Supabase client layer and service-role use | Audited | Confirmed weaknesses | F-PLT-003 |
| PLT-13 | Platform administration APIs and pages | Audited | No finding recorded | — |

### Navigation, shell and action hubs

Every listed destination resolves to a real page and most of the owner's rulings are pinned by tests. The portal menu is declared in two places that have drifted, about 19 destinations are listed twice, and only the portal has breadcrumbs.

**13 modules · 22 findings** (High 1, Medium 11, Low 10). High: F-NAV-001 — The portal has two hand-maintained navigation lists that have drifted.

| Module | Name | Audit status | Assessment | Open findings |
| --- | --- | --- | --- | --- |
| NAV-01 | Navigation config | Partial | No finding recorded | — |
| NAV-02 | Gating and active path | Partial | No finding recorded | — |
| NAV-03 | Domain layer | Partial | No finding recorded | — |
| NAV-04 | Admin shell | Partial | No finding recorded | — |
| NAV-05 | Portal shell | Partial | No finding recorded | — |
| NAV-06 | HR shell | Partial | No finding recorded | — |
| NAV-07 | Landing | Partial | No finding recorded | — |
| NAV-08 | Badges | Partial | No finding recorded | — |
| NAV-09 | Approvals hub | Partial | No finding recorded | — |
| NAV-10 | Action centre | Partial | No finding recorded | — |
| NAV-11 | Needs You | Partial | No finding recorded | — |
| NAV-12 | Workflow Control and registry | Partial | No finding recorded | — |
| NAV-13 | Notification bell | Partial | No finding recorded | — |

Findings that apply to the cluster as a whole: F-NAV-001, F-NAV-002, F-NAV-003, F-NAV-004, F-NAV-005, F-NAV-006, F-NAV-007, F-NAV-008, F-NAV-009 (likely), F-NAV-010, F-NAV-011 (likely), F-NAV-012 (likely), F-NAV-013, F-NAV-014, F-NAV-015, F-NAV-016, F-NAV-017, F-NAV-018, F-NAV-019, F-NAV-020, F-NAV-021, F-NAV-022.

### People and HR

The employee lifecycle is complete from hire to exit. The record keeps no change history beyond salary, and the hire and exit chains are sequences of separate writes that can stop half-way without anyone being told.

**26 modules · 25 findings** (High 3, Medium 12, Low 10). High: F-HR-001 — The employee master keeps no change history beyond salary; F-HR-002 — Hire and edit are chains of independent writes with no compensation; F-HR-003 — "Complete a resignation" marks the record completed before the employee is changed.

| Module | Name | Audit status | Assessment | Open findings |
| --- | --- | --- | --- | --- |
| HR-01 | Employee master and directory | Audited | Priority attention | F-HR-001, F-HR-002, F-HR-016, F-HR-020, F-HR-021 (verified 19 Nov), F-HR-025 (likely) |
| HR-02 | Lifecycle workflow registry glue | Audited | No finding recorded | — |
| HR-03 | Employee 360 | Partial | Minor points | F-HR-016 |
| HR-04 | HR command centre, hub and HR landing logic | Partial | Minor points | F-HR-016, F-HR-020 |
| HR-05 | HR Reminders | Audited | No finding recorded | — |
| HR-06 | HR Daily and Weekly Reports (hr-ops-reports) | Partial | Confirmed weaknesses | F-HR-008 |
| HR-07 | Resignations and exit | Audited | Priority attention | F-HR-003, F-HR-004 (likely), F-HR-020 |
| HR-08 | Retention register | Audited | Confirmed weaknesses | F-HR-011, F-HR-015 |
| HR-09 | Retention risk (silence detector) | Partial | No finding recorded | — |
| HR-10 | Lifecycle risk (contract and probation deadlines) | Audited | Minor points | F-HR-023 |
| HR-11 | Probation (cases, evaluations, intelligence, tracker) | Audited | Confirmed weaknesses | F-HR-005, F-HR-006 (verified 19 Nov), F-HR-024 (likely) |
| HR-12 | Milestones (birthdays, anniversaries, cards) | Partial | No finding recorded | — |
| HR-13 | Contracts (renewal) | Partial | Minor points | F-HR-023 |
| HR-14 | Organogram and org helpers | Audited | Confirmed weaknesses | F-HR-017 |
| HR-15 | Workforce seat logic, classification and HR-id helpers | Audited | Confirmed weaknesses | F-HR-009 |
| HR-16 | Field workforce compliance | Partial | Confirmed weaknesses | F-HR-008, F-HR-024 (likely) |
| HR-17 | Vacation and leave | Audited | Confirmed weaknesses | F-HR-007, F-HR-010 (likely), F-HR-018, F-HR-019 |
| HR-18 | Attendance (fingerprint punches, mapping, policies, reports, weekly digest) | Audited | Confirmed weaknesses | F-HR-008, F-HR-013, F-HR-022 (verified 19 Nov) |
| HR-19 | Excuses | Audited | Confirmed weaknesses | F-HR-007 |
| HR-20 | Field absence calendar | Partial | Confirmed weaknesses | F-HR-008 |
| HR-21 | Early Birds | Partial | No finding recorded | — |
| HR-22 | HR calendar | Audited | Confirmed weaknesses | F-HR-008, F-HR-014 |
| HR-23 | Company calendar | Partial | No finding recorded | — |
| HR-24 | Private calendar (incl. disputes and review requests) | Audited | Confirmed weaknesses | F-HR-007, F-HR-008 |
| HR-25 | PV Training Evidence | Audited | No finding recorded | — |
| HR-26 | Local attendance agent (punch source) | Partial | Confirmed weaknesses | F-HR-022 (verified 19 Nov) |

Findings that apply to the cluster as a whole: F-HR-012.

### Recruitment and hiring documents

The pipeline from CV to signed offer works end to end. Its core files are very large, five document engines share no base, and the hand-off to the employee record is best-effort.

**20 modules · 16 findings** (High 1, Medium 10, Low 5). High: F-RCT-001 — Oversized core files.

| Module | Name | Audit status | Assessment | Open findings |
| --- | --- | --- | --- | --- |
| RCT-01 | Candidate workspace and pool (ATS core) | Partial | Priority attention | F-RCT-001, F-RCT-005, F-RCT-013 |
| RCT-02 | Inbound intake (email, WhatsApp bot, careers form, forwarded imports) | Partial | Confirmed weaknesses | F-RCT-007 (likely), F-RCT-012 (likely) |
| RCT-03 | CV reading (cv/, cv-extraction, cv-ocr, rule-extraction/) | Partial | Priority attention | F-RCT-001 |
| RCT-04 | Screening and hiring-manager folders | Partial | No finding recorded | — |
| RCT-05 | Interview calendar | Partial | Priority attention | F-RCT-001, F-RCT-003, F-RCT-004, F-RCT-009, F-RCT-014 (likely) |
| RCT-06 | Medical Rep hiring workflow (8 Nov 2026) | Partial | Confirmed weaknesses | F-RCT-011 (likely) |
| RCT-07 | Requisitions, seats and vacancies | Partial | Minor points | F-RCT-015 (verified 19 Nov) |
| RCT-08 | Job posts and careers publishing | Partial | No finding recorded | — |
| RCT-09 | WhatsApp inbox, templates and applicant archive | Partial | No finding recorded | — |
| RCT-10 | Offers and the joining form | Partial | Confirmed weaknesses | F-RCT-002, F-RCT-008, F-RCT-010 (likely) |
| RCT-11 | Hiring pack (HR papers, contract, forms) | Partial | Priority attention | F-RCT-001, F-RCT-006 (likely) |
| RCT-12 | Hiring documents (scans and filing) | Partial | Minor points | F-RCT-012 (likely) |
| RCT-13 | Business cards | Partial | No finding recorded | — |
| RCT-14 | Email signature | Partial | Minor points | F-RCT-016 |
| RCT-15 | Spotlight | Partial | No finding recorded | — |
| RCT-16 | Shared document engines (pdf/, export/) | Partial | Confirmed weaknesses | F-RCT-002 |
| RCT-17 | New hire accounts and mailboxes | Partial | No finding recorded | — |
| RCT-18 | Mailbox monitor | Partial | No finding recorded | — |
| RCT-19 | Zoom client | Partial | Confirmed weaknesses | F-RCT-003 |
| RCT-20 | Recruitment crons | Partial | No finding recorded | — |

### Payroll and money

The run, payslips, deductions and disputes are in place and guarded. The held-salary record depends on a log write that may fail silently, several money changes are not atomic, and downloads of bank files leave no trace.

**10 modules · 17 findings** (High 2, Medium 10, Low 5). High: F-PAY-001 — Downloading the bank-transfer files and finance sheets of a payroll run writes no audit row and has no rate limit; F-PAY-002 — Held-salary balances are rebuilt from a log row whose write is allowed to fail silently.

| Module | Name | Audit status | Assessment | Open findings |
| --- | --- | --- | --- | --- |
| PAY-01 | Automated Payroll (monthly run, Part 1 and Part 2, publish) | Audited | Priority attention | F-PAY-001, F-PAY-002, F-PAY-009, F-PAY-011 (likely), F-PAY-012, F-PAY-013, F-PAY-014 (likely), F-PAY-016 |
| PAY-02 | Batch payroll, payslips and statutory exports (legacy upload engine) | Audited | Confirmed weaknesses | F-PAY-009, F-PAY-012 |
| PAY-03 | Payroll Copilot | Partial | No finding recorded | — |
| PAY-04 | Deductions module (candidates, decisions, publication, portal ledger) | Audited | Confirmed weaknesses | F-PAY-003, F-PAY-004 (likely), F-PAY-006 (likely), F-PAY-012 |
| PAY-05 | Daily Deductions | Audited | Confirmed weaknesses | F-PAY-010 (likely) |
| PAY-06 | Dispute Center (deduction, calendar and weekly-review disputes) | Audited | Confirmed weaknesses | F-PAY-004 (likely), F-PAY-005 |
| PAY-07 | Incentives (portal Incentive tab) | Audited | Confirmed weaknesses | F-PAY-007, F-PAY-008 (refuted 19 Nov) |
| PAY-08 | Outstation and expenses | Audited | Confirmed weaknesses | F-PAY-011 (likely), F-PAY-012, F-PAY-015 (verified 19 Nov) |
| PAY-09 | Finance Command Center, reconciliation and calculator | Partial | No finding recorded | — |
| PAY-10 | Employee portal money pages | Audited | No finding recorded | — |

Findings that apply to the cluster as a whole: F-PAY-017 (likely).

### Sales and closing

Monthly Closing is built as the single source of sales and target figures. Five readers still compute their own figures beside it and nothing checks, month by month, that they agree.

**17 modules · 14 findings** (High 1, Medium 8, Low 5). High: F-SAL-001 (verified 19 Nov) — Five readers compute sales from the fact rollup, not the closing — area figures can differ from the published month.

| Module | Name | Audit status | Assessment | Open findings |
| --- | --- | --- | --- | --- |
| SAL-01 | Source of Sales import (monthly import, flat upload, normaliser) | Partial | Confirmed weaknesses | F-SAL-002, F-SAL-003, F-SAL-004, F-SAL-009 (likely) |
| SAL-02 | Customer, brick and area mapping (SoS master data and master map) | Partial | Confirmed weaknesses | F-SAL-004, F-SAL-005 (likely), F-SAL-010 |
| SAL-03 | Attribution and rollups (the au engine) | Partial | Confirmed weaknesses | F-SAL-008, F-SAL-012 |
| SAL-04 | Monthly closing engine, publication, lock and drift | Audited | Priority attention | F-SAL-001 (verified 19 Nov), F-SAL-007, F-SAL-011 (verified 19 Nov) |
| SAL-05 | Closing exports, performance review, rep ranking workbooks | Partial | Confirmed weaknesses | F-SAL-007, F-SAL-013 |
| SAL-06 | Targets, Sales vs Target, rankings, vs-target page | Partial | Minor points | F-SAL-011 (verified 19 Nov) |
| SAL-07 | Source of Sales dashboard and the CEO BI report | Audited | Priority attention | F-SAL-001 (verified 19 Nov) |
| SAL-08 | Weekly Sales, Weekly Stock, Weekly Sheet | Partial | Confirmed weaknesses | F-SAL-007 |
| SAL-09 | Business Review | Partial | No finding recorded | — |
| SAL-10 | Make It Happen | Partial | No finding recorded | — |
| SAL-11 | Territory management, area consolidation, public preview, drilldown | Partial | Minor points | F-SAL-006 (likely) |
| SAL-12 | Geo, geocoding, Google Maps | Partial | No finding recorded | — |
| SAL-13 | Customer master data (five folders, plus the directory) | Partial | Confirmed weaknesses | F-SAL-010 |
| SAL-14 | Sales–Marketing Intelligence | Partial | No finding recorded | — |
| SAL-15 | Production Planner | Partial | No finding recorded | — |
| SAL-16 | Reports (organogram, vacancies, empty seats) and the export kit | Partial | No finding recorded | — |
| SAL-17 | Legacy closing-sheet import (frozen) | Audited | Confirmed weaknesses | F-SAL-008 |

Findings that apply to the cluster as a whole: F-SAL-014 (verified 19 Nov).

### Phoenix CRM and field analytics

Visits, plans, coaching and the field boards work and their locked rules are tested. Two plan stores run side by side, a retired vendor's sync layer is still present, and the offline queue is thin.

**14 modules · 15 findings** (High 0, Medium 8, Low 7).

| Module | Name | Audit status | Assessment | Open findings |
| --- | --- | --- | --- | --- |
| CRM-01 | Phoenix CRM core (the reps' own CRM) | Partial | Confirmed weaknesses | F-CRM-004, F-CRM-005 (likely), F-CRM-007, F-CRM-009, F-CRM-010 (likely), F-CRM-012 (likely), F-CRM-013, F-CRM-014 |
| CRM-02 | Visit recording (form, day start, outbox) | Audited | Confirmed weaknesses | F-CRM-004, F-CRM-005 (likely) |
| CRM-03 | Location and camera capture | Audited | Minor points | F-CRM-015 (refuted 19 Nov) |
| CRM-04 | Plans (rep week and month, edit requests, off-plan) | Partial | Confirmed weaknesses | F-CRM-008 |
| CRM-05 | Manager plans, ride-alongs and training-manager plan | Partial | Confirmed weaknesses | F-CRM-008 |
| CRM-06 | Place validation, signboard, place checks, merges | Partial | Minor points | F-CRM-009 |
| CRM-07 | Customer list, doctor lists, list-change requests | Partial | Confirmed weaknesses | F-CRM-001, F-CRM-004 |
| CRM-08 | Boards, reports and silent integrity | Partial | No finding recorded | — |
| CRM-09 | Unified doors and the vendor layer (src/lib/crm/) | Audited | Confirmed weaknesses | F-CRM-001, F-CRM-002 (likely), F-CRM-006 (likely), F-CRM-011 |
| CRM-10 | KPIs and reps list (field analytics) | Partial | Confirmed weaknesses | F-CRM-003, F-CRM-004 |
| CRM-11 | Double visits, field activity, plan verification, CRM Master | Partial | No finding recorded | — |
| CRM-12 | Phoenix Ranks | Audited | No finding recorded | — |
| CRM-13 | Weekly planning (the older Plans tab) | Partial | Confirmed weaknesses | F-CRM-008 |
| CRM-14 | Coaching, skills survey, visual aids, verified captures | Partial | Minor points | F-CRM-007 |

### Marketing, orders and pharmacovigilance

Requests, return-on-investment and direct orders are complete. Patient safety reports are submitted behind sign-in only, are read without a log, and never change status; two service files hold more than nine thousand lines each.

**10 modules · 16 findings** (High 2, Medium 8, Low 6). High: F-MKT-002 — Reading a patient safety report is not logged — the audit table has no reader or writer; F-MKT-008 — Two service files of 10,785 and 9,200 lines hold the marketing and direct-order workflows.

| Module | Name | Audit status | Assessment | Open findings |
| --- | --- | --- | --- | --- |
| MKT-01 | Marketing requests (lifecycle, approvals, finance) | Partial | Priority attention | F-MKT-005, F-MKT-006 (likely), F-MKT-007, F-MKT-008, F-MKT-012 (likely), F-MKT-016 |
| MKT-02 | Customer validation, venues and pharmacy codes | Partial | Confirmed weaknesses | F-MKT-011 (likely) |
| MKT-03 | Marketing ROI (fact rebuild, verdict, tracker, coverage, scorecard) | Partial | Minor points | F-MKT-010, F-MKT-014 (refuted 19 Nov) |
| MKT-04 | Finance ageing, finance hold, doctor-list check, invoice nudges | Partial | No finding recorded | — |
| MKT-05 | Live sheet and share links (marketing side) | Audited | No finding recorded | — |
| MKT-06 | Direct orders | Partial | Priority attention | F-MKT-005, F-MKT-008, F-MKT-009 |
| MKT-07 | Monthly marketing functions and field feedback | Partial | No finding recorded | — |
| MKT-08 | Market awareness | Partial | No finding recorded | — |
| MKT-09 | Report It (pharmacovigilance — patient data) | Audited | Confirmed weaknesses | F-MKT-001 |
| MKT-10 | PV training evidence | Partial | No finding recorded | — |

Findings that apply to the cluster as a whole: F-MKT-002, F-MKT-003, F-MKT-004 (likely), F-MKT-013 (unverified), F-MKT-015 (likely).

### Communication, mailboxes and devices

A retrying outbox and a drain monitor exist. Approval emails for several paths bypass them, the step that removes a leaver's mail passwords cannot run, and there is no list of what the system sends.

**25 modules · 24 findings** (High 3, Medium 12, Low 9). High: F-COM-001 (likely) — Approval-path emails for leave, offers, CEO approvals and interview invitations are sent directly, outside the outbox; F-COM-002 — There is no registry of notice types — 201 literal event types and 111 policy keys are spread across the code; F-COM-003 — The step that removes a leaver's mail app passwords cannot run — its controls were never calibrated.

| Module | Name | Audit status | Assessment | Open findings |
| --- | --- | --- | --- | --- |
| COM-01 | Notification core (policy, recipients, system sender) | Partial | Priority attention | F-COM-002, F-COM-009, F-COM-010, F-COM-013 |
| COM-02 | Notification outbox and drain | Partial | Priority attention | F-COM-001 (likely), F-COM-012, F-COM-015, F-COM-016 (likely) |
| COM-03 | In-app surfaces (bell, nav badges, session pulse, daily digest, unread notices) | Partial | Priority attention | F-COM-002, F-COM-011 |
| COM-04 | Telegram | Partial | Minor points | F-COM-014 |
| COM-05 | Push notifications (OneSignal) | Partial | No finding recorded | — |
| COM-06 | Email infrastructure (providers, send, suppression, webhooks) | Partial | Priority attention | F-COM-001 (likely), F-COM-017 (verified 19 Nov) |
| COM-07 | Email templates and control center | Partial | Confirmed weaknesses | F-COM-009, F-COM-018 (verified 19 Nov) |
| COM-08 | Notification confidence gate | Partial | No finding recorded | — |
| COM-09 | Sato Email composer | Partial | Confirmed weaknesses | F-COM-009 |
| COM-10 | CEO Email composer | Partial | No finding recorded | — |
| COM-11 | Email reply composer and AI assist | Partial | No finding recorded | — |
| COM-12 | Distribution lists | Partial | No finding recorded | — |
| COM-13 | Internal messages and record conversations | Partial | Confirmed weaknesses | F-COM-004, F-COM-011 |
| COM-14 | Personal mailbox ("My email") | Partial | No finding recorded | — |
| COM-15 | Mailbox monitor (page and routes only) | Partial | No finding recorded | — |
| COM-16 | Turbify console driver (shared) | Partial | Confirmed weaknesses | F-COM-007 (verified 19 Nov), F-COM-019 |
| COM-17 | New-hire mailbox provisioning | Partial | Confirmed weaknesses | F-COM-007 (verified 19 Nov), F-COM-019, F-COM-020 |
| COM-18 | Mailbox offboarding | Partial | Priority attention | F-COM-003, F-COM-007 (verified 19 Nov) |
| COM-19 | Company device register | Partial | No finding recorded | — |
| COM-20 | Tablet management server and rep tablets | Partial | Confirmed weaknesses | F-COM-005 (likely), F-COM-006 (likely), F-COM-021 |
| COM-21 | Tablet screen recordings | Partial | Confirmed weaknesses | F-COM-005 (likely), F-COM-006 (likely) |
| COM-22 | WhatsApp | Partial | Confirmed weaknesses | F-COM-010 |
| COM-23 | Support requests (portal) | Partial | Minor points | F-COM-022 (likely) |
| COM-24 | Webhooks and integrations | Partial | Minor points | F-COM-014 |
| COM-25 | Notification crons | Partial | Confirmed weaknesses | F-COM-008 (likely), F-COM-013 |

Findings that apply to the cluster as a whole: F-COM-023, F-COM-024.

### Engineering, tests and CI

The release gate is firm and the suite is large. Most tests check the wording of the code, validation is hand-written, and 28 files are 3,000 lines or longer.

**9 modules · 19 findings** (High 3, Medium 9, Low 7). High: F-ENG-001 — The largest files are too large to change safely; F-ENG-004 — No schema validation at the API boundary; F-ENG-010 (likely) — Most tests pin source text, which blocks refactoring.

| Module | Name | Audit status | Assessment | Open findings |
| --- | --- | --- | --- | --- |
| ENG-01 | Code layout and layering | Audited | Priority attention | F-ENG-001, F-ENG-002, F-ENG-003, F-ENG-013 |
| ENG-02 | Type safety and lint | Audited | Confirmed weaknesses | F-ENG-006, F-ENG-007 |
| ENG-03 | Input validation and error handling | Partial | Priority attention | F-ENG-004, F-ENG-005 |
| ENG-04 | Rendering model and feedback states | Audited | Confirmed weaknesses | F-ENG-008 (likely), F-ENG-009 |
| ENG-05 | Test suite | Partial | Priority attention | F-ENG-010 (likely), F-ENG-011 (likely), F-ENG-012 |
| ENG-06 | Continuous integration and release | Audited | Confirmed weaknesses | F-ENG-014, F-ENG-015 |
| ENG-07 | Migrations and schema management | Partial | Confirmed weaknesses | F-ENG-016 |
| ENG-08 | Scripts, tooling and documentation | Partial | Minor points | F-ENG-017, F-ENG-018 |
| ENG-09 | External-call hygiene | Audited | Minor points | F-ENG-019 |

### Interface consistency (a review across all modules, not a module)

The locked look is pinned by tests. Dialogs, tables, confirmations and empty states are rebuilt page by page.

**18 findings** (High 1, Medium 11, Low 6): F-UXS-001, F-UXS-002, F-UXS-003, F-UXS-004, F-UXS-005, F-UXS-006 (likely), F-UXS-007, F-UXS-008, F-UXS-009, F-UXS-010, F-UXS-011, F-UXS-012, F-UXS-013, F-UXS-014, F-UXS-015 (likely), F-UXS-016 (unverified), F-UXS-017, F-UXS-018. High: F-UXS-001 — No shared dialog primitive; about 60 hand-built overlays.

### Database (a read-only review of the production catalogue, not a module)

Row-level security is nearly everywhere. Keys are mostly unprotected, recovery is seven daily backups, and the repository cannot rebuild the schema.

**13 findings** (High 3, Medium 5, Low 5): F-DB-001, F-DB-002, F-DB-003, F-DB-004, F-DB-005, F-DB-006, F-DB-007, F-DB-008, F-DB-009, F-DB-010, F-DB-011, F-DB-012, F-DB-013. High: F-DB-001 — The employee key is not protected by the database; F-DB-003 — Sequential scans dominate four hot tables; F-DB-011 — No point-in-time recovery on a database that pays people.

## 5. Cross-module findings

The full analysis is in `PHOENIX_MODULE_DEPENDENCY_MAP.md`. The points that matter most:

| Where modules meet | What happens today | Finding | Answer |
| --- | --- | --- | --- |
| Hiring to the employee record, account, mailbox, device and probation | A chain of separate writes; the later steps are best-effort with nothing that retries or reports | F-HR-002, F-RCT-008 | REC-027 |
| Resignation to the employee record | The resignation is marked completed before the employee is changed | F-HR-003 | REC-028 |
| Expenses to payroll | A claim approved after its month was published is picked up by no later run | F-PAY-011 (likely) | REC-029 |
| Monthly Closing to every sales screen | Five readers compute their own figures; nothing checks them against the published month | F-SAL-001 (verified 19 Nov) | REC-065 |
| Closing publish to dashboards | Two dashboard caches are not refreshed | F-SAL-009 (likely) | REC-030 |
| Plans to coverage, approvals and compliance | Two plan stores read by eight or more modules | F-CRM-008 | REC-007 |
| Leave to payroll, attendance and dashboards | About forty direct readers, each with its own status list | F-HR-007 | REC-003 |
| Every module to its approvers | Three different ways of raising an approval notice; several sent outside the outbox | F-COM-024, F-COM-001 (likely) | REC-032, REC-048 |
| Exit to mail access | The step that removes a leaver's mail passwords cannot run | F-COM-003 | REC-052 |

**The pattern behind them.** Modules pass work to each other by writing to each other's tables or by
calling each other, one step at a time, and nothing watches the joins. Three changes answer most of it:
one owner folder per shared record (REC-003), one atomic operation per multi-step change (REC-038), and
one nightly read-only report of hand-offs that did not arrive (REC-076).

## 6. UX and navigation findings

The interface was read in code; no page was opened in a browser (section 2).

**Navigation and information architecture**

- The portal menu is declared in two places that have drifted: 16 sections and 91 rows as built, 11
  sections and 87 rows in the configuration (F-NAV-001).
- About 19 destinations are listed more than once, one label points at different pages, and three
  different things are called "Approvals Hub" (F-NAV-005, F-NAV-006, F-NAV-007).
- The drawer layer contradicts four of the owner's eleven navigation rulings in places — Field Coaching
  and Early Birds under Time and Leave, Expenses inside the Payroll drawer, Direct Orders beside the CRM
  boards, Monthly Closing sharing a heading with Targets (F-NAV-004).
- 152 pages have no navigation row. Most are detail pages, public or printed pages and redirects; 24 are
  reachable only from a link inside another page and 11 appear orphaned (F-NAV-008, F-NAV-022).
- Only the portal has breadcrumbs, and 14 of 516 pages set a page title (F-NAV-020, F-UXS-007).
- For several seats the logo link and the landing page are different places (F-NAV-003).

**Interface consistency**

- There is no shared dialog; about 60 overlays are hand-built, and 22 of 45 use the shared accessibility
  hook (F-UXS-001).
- 58 destructive or money actions are confirmed with the browser's own box, three of them in the payroll
  dashboard (F-UXS-002).
- 157 files draw a raw table with no shared shell (F-UXS-003).
- 11 error boundaries serve 516 pages and there is no not-found page (F-ENG-009, F-UXS-008).
- Form labels and errors are thinly wired for assistive technology; unsaved-change protection exists in six
  files (F-UXS-005, F-UXS-006 (likely)).

**What is in good order.** The look itself — square edges, no sideways scroll, one form design, the
document identity — is locked and pinned by tests (F-UXS-018). The recommendations build the shared
blocks under that look; none changes it.

## 7. Recommended future structure

The structure does not need to be rebuilt. `PHOENIX_PROPOSED_STRUCTURE.md` sets out the current
structure, the proposal, a comparison, the mapping of every menu section, the business case and the
transition plan. In short:

**Sixteen areas, one vocabulary for all three shells.** Each role sees only its own.

| # | Area | What it is for |
| --- | --- | --- |
| 1 | Home | Where the day starts for this seat |
| 2 | Organogram | The company structure |
| 3 | Approvals | Everything waiting for this seat's decision |
| 4 | My Requests | What this seat has asked for |
| 5 | People | The employee record from hire to exit, with accounts, mailboxes and devices |
| 6 | Hiring | From an inbound CV to a signed offer and joining papers |
| 7 | Time and Leave | Attendance and leave, kept as two separate sub-areas |
| 8 | Payroll | Paying people |
| 9 | Expenses | Outstation and expense claims, apart from Payroll |
| 10 | Sales | Five blocks exactly: Source of Sales, Weekly Sales, Sales vs Target, Targets, Monthly Closing |
| 11 | Direct Orders | Direct orders, apart from Sales |
| 12 | Field Force | Visits, plans, coaching, early birds, compliance and field evidence |
| 13 | Marketing | Marketing spend and its return |
| 14 | Safety | Drug-safety reporting — patient data, reading restricted exactly as today |
| 15 | Production Planning | The toll manufacturing plan |
| 16 | Master Data | Customers, areas and territories, products, distributors |
| — | Platform | Running the system — Super Admin only |

**What changes.** Twelve drawers become sixteen areas; sixteen of the 66 admin sections change drawer.
Four areas are new as areas — Expenses and Direct Orders because rulings say the work is separate; Field
Force and Safety because the people and the access are different. All 66 admin section ids, the HR rail
and the portal rail are mapped one by one in Part D of the structure report.

**What does not change.** No address, no access check and no function. The proposal moves menu rows only.

**Three shared patterns** carry the rest: one navigation catalogue feeding every rail, the bottom bar, the
search and the breadcrumbs (REC-012); one approvals interface, with Marketing keeping its own inbox
(REC-032); and one detail-page layout with a "Related" strip linking the same person or customer across
areas.

**The code follows the menu by one rule**, not by moving folders: each area has one owner folder, other
areas read it through that folder's functions, and pages never open the database themselves (REC-001 to
REC-003).

## 8. Feature preservation

`PHOENIX_FEATURE_PRESERVATION_MATRIX.md` lists **433 features**, each with the place it lives
today, the place it would be reached in the proposed structure, how it is kept, what depends on it and
the risk that a restructuring would disturb it. **None is proposed for removal.**

Four things are kept apart, because they are different promises:

| What is preserved | The promise |
| --- | --- |
| The function | Every person can still do the same work with the same result — no exception |
| The address | Every page and endpoint keeps its route; if a route is ever changed later, the old one redirects |
| The access check | No row gains a wider audience; the server-side check is untouched by a menu change |
| The menu position | Not promised — some rows change heading, and every move is named |

**Eleven items look superseded or unused** (a retired vendor's sync layer, a frozen import's write path,
two routes with no caller, ten orphaned portal mirrors and others). None is recommended for deletion. Each
is a decision record, DR-01 to DR-11, and stays exactly as it is until the owner decides: switched off
behind its existing gate for one full monthly cycle first, data exported before anything is dropped.

**Nine owner-locked rules are recorded as not open to restructuring**, so that no later session tidies
them away — among them Monthly Closing as the only sales truth with its three exceptions, the Office
allocation rule, the pay formulas, the eleven navigation rulings and Marketing's own inbox.

**The guard for the navigation change** is a per-role snapshot of every reachable destination, taken
before and compared after: the two must be identical.

## 9. Technical risks

| Area | Risk | Evidence | Confidence | Answer |
| --- | --- | --- | --- | --- |
| Data integrity | A held salary can be forgotten with no trace | F-PAY-002 | Verified | REC-047 |
| Data integrity | Money and status changes can be left half-applied; two people acting at once can produce a wrong balance | F-PAY-005, F-MKT-005 and seven more | Four verified, five likely | REC-038 |
| Data integrity | The employee key is protected by a foreign key in 81 of 330 tables | F-DB-001 | Verified | REC-037 |
| Data integrity | No change history for the employee record or for deduction decisions | F-HR-001, F-PAY-003 | Verified | REC-039 |
| Recovery | No point-in-time recovery; seven daily backups | F-DB-011 | Verified from the repository's own record; the provider setting was not read | REC-036 |
| Recovery | 156 snapshot schemas, the first reaching its limit on 24 November 2026 | F-DB-002 | Verified | REC-040 |
| Security | A leaver's mail passwords are not removed by the system | F-COM-003 | Verified | REC-052 |
| Security | Patient safety reports: submit behind sign-in only, reads not logged | F-MKT-001, F-MKT-002 | Verified | REC-051 |
| Security | Any signed-in account can message any employee | F-COM-004 | Verified | REC-053 |
| Security | Payroll bank-file downloads leave no audit row | F-PAY-001 | Verified | REC-054 |
| Security | Link tokens stored in clear; some links never expire | F-MKT-012 (likely), F-SAL-006 (likely), F-RCT-004 | One verified, two likely | REC-055 |
| Reliability | Approval emails on several paths bypass the retrying outbox | F-COM-001 (likely) | Likely | REC-048 |
| Reliability | One daily request runs more than 22 jobs | F-COM-008 (likely) | Likely | REC-049 |
| Performance | Four tables are read in full tens of thousands of times a month | F-DB-003 | Counters verified; cause likely | REC-042 |
| Performance | A few simultaneous heavy reads can exhaust memory or database time | F-SAL-011 (verified 19 Nov), F-COM-006 (likely) and three more | Three verified, two likely | REC-046 |
| Change safety | Most tests check source text; refactoring is blocked and regressions can pass | F-ENG-010 (likely) | Counts verified; effect likely | REC-078 |

No destructive test was run and nothing was exploited; each security item is a reading of the code.

## 10. Top 15 priority recommendations

Chosen by what they protect — money, access, recovery, patient data — and by what later work depends on.

| # | Recommendation | Priority | Effort (estimate) | Why it is here |
| --- | --- | --- | --- | --- |
| 1 | REC-036 — Close the recovery gap on the database that pays people | P0 | 1 day to configure; 2 days to rehearse a restore | Seven daily backups are the whole route back from a mistake on the database that pays people. It is one decision and one day of set-up. |
| 2 | REC-047 — Make the held-salary record impossible to lose silently | P0 | 1 week | A held salary can be forgotten without any screen showing it. Nothing else in the audit can leave a person unpaid so quietly. |
| 3 | REC-052 — Finish the step that removes a leaver's mail app passwords | P0 | 3 to 5 days | A person who has left may keep a working mail password. The step exists; it has never been able to run. |
| 4 | REC-040 — Decide the snapshot schemas, empty tables and unused indexes — by record, not by sweep | P1 | 3 to 4 days for the review; drops as decided | It has a date. The first snapshot reaches its limit on 24 November 2026, and with no point-in-time recovery a snapshot may be the only copy of a past state. |
| 5 | REC-038 — Make every multi-step money or status change one atomic operation | P1 | 3 weeks | Money and status changes made as several separate writes can be left half-done. One pattern closes nine findings. |
| 6 | REC-039 — Keep a change history for the employee record and for deduction decisions | P1 | 1 week | Today nobody can show who changed an employee record, or what a deduction decision replaced. |
| 7 | REC-054 — Log and limit every download of payroll bank files and finance sheets | P1 | 1 to 2 days | The files that carry every salary and bank account can be downloaded with no trace. One to two days of work. |
| 8 | REC-051 — Bring patient safety data up to the standard its sensitivity needs | P1 | 1 week | Patient safety data is the most sensitive data in the system; access to it must be controlled and provable. |
| 9 | REC-053 — Put a permission and a rate limit on internal messaging | P1 | 2 to 3 days | One careless or compromised account can mail the whole company from a trusted sender. |
| 10 | REC-027 — Make the hire hand-off complete or self-repairing | P1 | 2 weeks | A half-hired employee — no account, no probation case — is found today only when someone complains. |
| 11 | REC-028 — Complete a resignation in the right order | P1 | 3 to 5 days | A resignation can read as completed while the person is still active, still paid and still holding access. |
| 12 | REC-048 — Send every approval-path message through the outbox, with a re-queue and an alert | P1 | 1 week | An approver who never receives the email never knows something is waiting. The reliable pipeline already exists; these paths do not use it. |
| 13 | REC-065 — A scheduled check that every sales reader agrees with the published closing | P1 | 3 to 4 days to measure; the rest depends on the result | The owner's first rule is that Monthly Closing is the only sales truth. This proves it each month instead of assuming it. Measuring takes three to four days. |
| 14 | REC-042 — Index the four hottest tables for the way they are actually read | P1 | 3 to 5 days | The cheapest large gain in the audit: three to five days of work on four tables that are read in full tens of thousands of times a month. |
| 15 | REC-078 — Write behaviour tests for the money and access paths before refactoring anything | P1 | 3 to 4 weeks for the listed paths | Every later structural change depends on tests that check behaviour. Without them the file splits are unsafe. |

The other 7 first-priority recommendations are structural and follow directly: REC-004 (Split the largest files, one at a time, behind tests that prove unchanged behaviour); REC-012 (Declare every destination once — one navigation catalogue for all three rails); REC-019 (One dialog component for every overlay); REC-020 (Replace the browser's confirm box on destructive and money actions); REC-037 (Let the database protect the employee key); REC-060 (Validate every request body against a schema at the API boundary); REC-084 (A registry of notification types).

## 11. Complete recommendation register

All 87 recommendations, with every field, are in `PHOENIX_60_PLUS_RECOMMENDATIONS.md`. The index:

| ID | Recommendation | Priority | Classification | Session |
| --- | --- | --- | --- | --- |
| | **1. System Architecture** | | | |
| REC-001 | Make it a tested rule that pages and route files never open the database themselves | P2 | Confirmed | S11 |
| REC-002 | Stop domain code importing from the component layer | P2 | Confirmed | S11 |
| REC-003 | Give each business area one owner folder, and let other areas read it only through that folder's functions | P2 | Confirmed | S11 |
| REC-004 | Split the largest files, one at a time, behind tests that prove unchanged behaviour | P1 | Confirmed | S11 |
| REC-005 | Put every state machine under the one workflow registry | P2 | Confirmed | S05 |
| REC-006 | Retire superseded layers only through recorded decisions | P2 | Proposed | S11 |
| | **2. Module Organization** | | | |
| REC-007 | Choose one plan store for the field force | P2 | Confirmed | S06 |
| REC-008 | Give sales imports one front door | P2 | Confirmed | S06 |
| REC-009 | One customer master, with one name-matching function | P2 | Confirmed | S06 |
| REC-010 | Run probation on one data model | P2 | Confirmed | S05 |
| REC-011 | One comment-and-thread store | P2 | Proposed | S11 |
| | **3. Navigation and Information Architecture** | | | |
| REC-012 | Declare every destination once — one navigation catalogue for all three rails | P1 | Confirmed | S08 |
| REC-013 | Re-cut the drawer layer into the sixteen areas, finishing the eleven rulings | P2 | Proposed | S08 |
| REC-014 | Remove duplicate rows and shared labels, and pin both by test | P2 | Confirmed | S08 |
| REC-015 | Use one name for approvals | P2 | Confirmed | S08 |
| REC-016 | Make the logo link and the landing page the same place for every seat | P2 | Confirmed | S08 |
| REC-017 | Breadcrumbs and page titles in all three shells | P2 | Confirmed | S08 |
| REC-018 | Add the missing guard: every page has a navigation row or a written reason | P2 | Confirmed | S08 |
| | **4. UI/UX** | | | |
| REC-019 | One dialog component for every overlay | P1 | Confirmed | S09 |
| REC-020 | Replace the browser's confirm box on destructive and money actions | P1 | Confirmed | S09 |
| REC-021 | One table shell | P2 | Confirmed | S09 |
| REC-022 | Wire labels, errors and unsaved-change protection into the form kit | P2 | Confirmed | S09 |
| REC-023 | Error boundaries for every area, and a not-found page | P2 | Confirmed | S09 |
| REC-024 | Shared empty, loading and error states | P3 | Confirmed | S09 |
| REC-025 | Keyboard access for clickable elements | P2 | Confirmed | S09 |
| REC-026 | Close the gaps in the design system: tokens, one formatter, one of each primitive, one wording list | P2 | Confirmed | S09 |
| | **5. Cross-Module Integration** | | | |
| REC-027 | Make the hire hand-off complete or self-repairing | P1 | Confirmed | S05 |
| REC-028 | Complete a resignation in the right order | P1 | Confirmed | S05 |
| REC-029 | Carry an expense approved after the month was published into the next run | P2 | Validation Required | S02 |
| REC-030 | When a closing is published, refresh everything that shows its figures | P2 | Validation Required | S06 |
| REC-031 | Every waiting decision reaches an attention surface | P2 | Validation Required | S05 |
| | **6. Business Process Optimization** | | | |
| REC-032 | One approvals interface, and one way for a module to raise an approval | P2 | Proposed | S05 |
| REC-033 | Give a safety report a lifecycle and an owner | P2 | Validation Required | S05 |
| REC-034 | One vacancy model, so that accepting an offer cannot be blocked by a disagreement | P2 | Validation Required | S05 |
| REC-035 | Guard the two payroll steps that can be repeated or undone too late | P3 | Confirmed | S02 |
| | **7. Database Architecture** | | | |
| REC-036 | Close the recovery gap on the database that pays people | P0 | Confirmed | S03 |
| REC-037 | Let the database protect the employee key | P1 | Confirmed | S03 |
| REC-038 | Make every multi-step money or status change one atomic operation | P1 | Confirmed | S02 |
| REC-039 | Keep a change history for the employee record and for deduction decisions | P1 | Confirmed | S03 |
| REC-040 | Decide the snapshot schemas, empty tables and unused indexes — by record, not by sweep | P1 | Confirmed | S03 |
| REC-041 | Make the repository able to reproduce the production schema | P2 | Confirmed | S03 |
| | **8. Performance** | | | |
| REC-042 | Index the four hottest tables for the way they are actually read | P1 | Confirmed | S10 |
| REC-043 | Fix the database functions that run slow or hit their time limit | P2 | Confirmed | S10 |
| REC-044 | Remove database calls made one at a time inside loops | P2 | Confirmed | S10 |
| REC-045 | Render on the server where a page only shows data, and lighten the client bundles | P2 | Validation Required | S10 |
| REC-046 | Protect the heavy reads with caps and single-flight | P2 | Confirmed | S10 |
| | **9. Reliability** | | | |
| REC-047 | Make the held-salary record impossible to lose silently | P0 | Confirmed | S02 |
| REC-048 | Send every approval-path message through the outbox, with a re-queue and an alert | P1 | Confirmed | S04 |
| REC-049 | Split the long scheduled jobs and give every job a heartbeat | P2 | Confirmed | S04 |
| REC-050 | A time limit on every call to an outside service | P2 | Confirmed | S05 |
| | **10. Security and Permissions** | | | |
| REC-051 | Bring patient safety data up to the standard its sensitivity needs | P1 | Confirmed | S01 |
| REC-052 | Finish the step that removes a leaver's mail app passwords | P0 | Confirmed | S01 |
| REC-053 | Put a permission and a rate limit on internal messaging | P1 | Confirmed | S01 |
| REC-054 | Log and limit every download of payroll bank files and finance sheets | P1 | Confirmed | S01 |
| REC-055 | Hash stored link tokens, expire them, and limit lookups | P2 | Confirmed | S01 |
| REC-056 | Check uploaded files by their content and size at the door | P2 | Confirmed | S07 |
| REC-057 | Replace role-name checks with permissions, and check the record as well as the role | P2 | Confirmed | S01 |
| REC-058 | Fail closed, and tighten the outer defences | P3 | Confirmed | S01 |
| REC-059 | Write retention rules for sensitive stored content | P2 | Confirmed | S01 |
| | **11. Code Quality and Maintainability** | | | |
| REC-060 | Validate every request body against a schema at the API boundary | P1 | Confirmed | S07 |
| REC-061 | One error shape, and status codes that do not depend on message text | P2 | Confirmed | S07 |
| REC-062 | One helper each for the employee id, the working day, the Cairo date and money rounding | P2 | Confirmed | S11 |
| REC-063 | Put the access check where a reader can see it: one wrapper in the route file | P2 | Confirmed | S07 |
| REC-064 | Pay down the type and hook-warning debt where it is concentrated | P2 | Confirmed | S11 |
| | **12. Reporting and Analytics** | | | |
| REC-065 | A scheduled check that every sales reader agrees with the published closing | P1 | Validation Required | S06 |
| REC-066 | Store the incentive figure a person was shown | P2 | Confirmed | S06 |
| REC-067 | Show the age of the data on every return-on-investment and dashboard page | P3 | Validation Required | S09 |
| REC-068 | Build every export on the one workbook kit | P2 | Confirmed | S11 |
| REC-069 | Keep the fingerprint of every uploaded sales file | P2 | Confirmed | S06 |
| | **13. Mobile Experience** | | | |
| REC-070 | Measure the 35 pages with no phone treatment, and fix the ones that fail | P2 | Validation Required | S13 |
| REC-071 | Harden the offline visit queue | P2 | Validation Required | S13 |
| REC-072 | Break the very large phone forms into steps | P3 | Validation Required | S13 |
| REC-073 | One phone-width helper and a width check for new pages | P3 | Proposed | S13 |
| | **14. Automation Opportunities** | | | |
| REC-074 | Confirm whether automatic probation should cover every role | P2 | Validation Required | S05 |
| REC-075 | Reduce the mailbox work's dependence on a vendor's console pages | P2 | Proposed | S04 |
| REC-076 | A nightly reconciliation of the hand-offs between modules | P2 | Proposed | S14 |
| REC-077 | Re-resolve pharmacy codes when the master changes | P2 | Validation Required | S06 |
| | **15. Testing and Quality Assurance** | | | |
| REC-078 | Write behaviour tests for the money and access paths before refactoring anything | P1 | Validation Required | S12 |
| REC-079 | Cover the eleven domain folders no test names | P2 | Validation Required | S12 |
| REC-080 | Test that the guard runs before the first write, not that it is written in the file | P2 | Confirmed | S12 |
| REC-081 | A parallel test runner and a per-role browser smoke | P3 | Confirmed | S12 |
| REC-082 | Report a failed production build without making it a gate again | P2 | Proposed | S14 |
| | **16. Scalability and Future Readiness** | | | |
| REC-083 | Move per-process state to shared state before a second instance is ever needed | P3 | Confirmed | S04 |
| REC-084 | A registry of notification types | P1 | Confirmed | S04 |
| REC-085 | Make the attendance punch feed survive the loss of one machine | P2 | Validation Required | S14 |
| REC-086 | Organise the documentation and scripts by reader | P3 | Confirmed | S14 |
| REC-087 | An archive rule for the large append-only tables | P3 | Validation Required | S10 |

Priorities: P0 3 · P1 19 · P2 55 · P3 10. The count is what the evidence supports; no
recommendation was invented or split to reach a number.

## 12. Follow-up fixing sessions

None was started. Each has a full record and a copy-ready prompt in `PHOENIX_FOLLOW_UP_SESSIONS.md`.

| Order | Session | Wave | Findings | Recommendations | Estimated size |
| --- | --- | --- | --- | --- | --- |
| 1 | S03 — Database integrity and recovery | 1 | 12 | 5 | 3 to 4 weeks, in slices; the recovery decision itself is one day |
| 2 | S02 — Money integrity — payroll, deductions, disputes, collections | 1 | 13 | 4 | 4 to 5 weeks |
| 3 | S01 — Security and authorization hardening | 1 | 26 | 8 | 5 to 6 weeks, in slices |
| 4 | S12 — Testing and continuous integration | 2 | 5 | 4 | 5 to 7 weeks; the money and access paths first |
| 5 | S07 — API boundary — validation, errors, shared guards | 2 | 16 | 4 | 8 to 10 weeks, spread; one week for the money routes |
| 6 | S04 — Notification and communication reliability | 2 | 12 | 5 | 4 to 5 weeks |
| 7 | S05 — Workflow and hand-off fixes | 3 | 17 | 10 | 7 to 9 weeks, in slices |
| 8 | S06 — Sales truth and data consistency | 3 | 9 | 8 | 6 to 8 weeks; the truth check itself is 3 to 4 days |
| 9 | S08 — Navigation restructuring | 4 | 18 | 7 | 5 to 6 weeks |
| 10 | S09 — Interface standardization | 4 | 19 | 9 | 10 to 12 weeks, spread across the pages as they are touched |
| 11 | S13 — Phone-width (web) experience | 4 | 3 | 4 | 5 to 7 weeks |
| 12 | S10 — Performance optimization | 5 | 16 | 6 | 6 to 8 weeks, spread; the indexes are 3 to 5 days |
| 13 | S11 — Technical debt — file splits, layering, dead code | 5 | 35 | 9 | 12 to 16 weeks, in slices of 2 to 4 days |
| 14 | S14 — Operations, observability and housekeeping | 5 | 12 | 4 | 3 to 4 weeks |

Sizes are engineering time for one person and are estimates. Every session starts by confirming its
findings still hold, ships as its own pull request or slices, and is merged only on the owner's word.

## 13. Transformation roadmap

The five waves follow the order the brief sets out, with one change made for risk: integration and
workflow work is placed ahead of navigation and interface work, because it carries confirmed money and
people findings while the navigation work carries usability.

### Wave 1 — Critical risk reduction

Security, integrity and business-critical workflows.

- **Sessions:** S03 (Database integrity and recovery); S02 (Money integrity — payroll, deductions, disputes, collections); S01 (Security and authorization hardening).
- **Delivers:** A rehearsed restore; the held-salary record made safe; atomic money changes; change history; the leaver mail step working; safety-report access controlled and logged; payroll downloads logged; messaging limited.
- **Done when:** The three P0 findings are closed and verified in production; no money change can be left half-applied.
- **Recommendations:** 17 · **Findings:** 51.

### Wave 2 — Structural foundation

The foundation later work stands on.

- **Sessions:** S12 (Testing and continuous integration); S07 (API boundary — validation, errors, shared guards); S04 (Notification and communication reliability).
- **Delivers:** Behaviour tests for the money and access paths; one API boundary with schemas, one error shape and a visible access check; approval emails through the outbox; a registry of notice types; jobs split and monitored.
- **Done when:** Every money, people and access route validates its input and is exercised by a test that calls it; no approval email bypasses the outbox.
- **Recommendations:** 13 · **Findings:** 33.

### Wave 3 — Integration and workflow optimization

Cross-module relationships, redundant processes and automation.

- **Sessions:** S05 (Workflow and hand-off fixes); S06 (Sales truth and data consistency).
- **Delivers:** The hire hand-off with its reconciler; the exit order; one workflow registry; one approvals interface; the monthly sales truth check; one plan store, one customer matcher, one import door.
- **Done when:** A forced failure at any hand-off leaves a visible, retryable item; the truth check reports zero unexplained difference.
- **Recommendations:** 18 · **Findings:** 26.

### Wave 4 — Navigation and interface optimization

Information architecture, navigation and interface standardization.

- **Sessions:** S08 (Navigation restructuring); S09 (Interface standardization); S13 (Phone-width (web) experience).
- **Delivers:** One navigation catalogue; the sixteen areas; breadcrumbs and titles; one dialog, one confirm dialog, one table shell; every page measured at phone width.
- **Done when:** For every role the reachable destinations are identical before and after; no sideways scroll at desktop or 375 pixels.
- **Recommendations:** 20 · **Findings:** 40.

### Wave 5 — Performance, scalability and maintainability

Reliability, maintainability, operational visibility and long-term readiness.

- **Sessions:** S10 (Performance optimization); S11 (Technical debt — file splits, layering, dead code); S14 (Operations, observability and housekeeping).
- **Delivers:** Indexes and capped heavy reads; the largest files split behind tests; shared helpers; decision-record retirements; a nightly reconciliation report; documentation by module.
- **Done when:** Full-scan counters down by 90%; no file over 1,500 lines in money and approval paths; the morning report is empty on clean data.
- **Recommendations:** 19 · **Findings:** 61.

**One slice can move forward at any time** because it depends on nothing: the indexes for the four hot
tables (REC-042, three to five days). **One decision should not wait for any wave:** the recovery option
(REC-036) and the review of the snapshot schemas before 24 November 2026 (REC-040).

**Decisions that are the owner's alone, and that the waves wait on:** the recovery option; the eleven
decision records; the single plan store; the money rounding rule; the rule for late-approved expenses;
who may message whom; who owns safety reports; retention periods; the supported offline window; and the
five structure questions P-1 to P-5.

## 14. Final architectural recommendation

**"If we were redesigning Phoenix CRM's organization today, while preserving every required existing
capability, what would the ideal practical structure look like?"**

It would look very much like the system that exists, with its own rules finished and enforced. The
practical ideal is not a rebuild; it is five commitments.

1. **Sixteen areas named for the work, the same in every shell.** Home, Organogram, Approvals, My Requests,
   People, Hiring, Time and Leave, Payroll, Expenses, Sales, Direct Orders, Field Force, Marketing, Safety,
   Production Planning and Master Data, with Platform apart for the Super Admin. Every destination is
   declared once in one catalogue, and each role sees only its own rows.
2. **One owner for every shared record.** Employees, leave, plans, customers, sales figures and approvals
   each have one folder that owns them. Every other area reads through that folder's functions, and a test
   refuses a direct read.
3. **One way to do each common thing.** One approvals interface, one workflow registry, one outbox for
   every notice, one dialog, one table, one form, one upload door, one schema at the API boundary.
4. **Changes that are whole, and joins that are watched.** A multi-step change to money or status is one
   atomic operation. Every hand-off between modules leaves a record, and a nightly report lists what did
   not arrive.
5. **Monthly Closing as the proven source of every sales and target figure,** with its three deliberate
   exceptions, checked against every reader each month.

**Why this is better than the structure today**

| Today | With the proposal |
| --- | --- |
| The same page is listed in two or three places under different names | Each page is listed once and found in the area named for its work |
| The field force's screens are spread over three drawers | One Field Force area |
| A rule about leave is written in about forty places | It is written once and read everywhere |
| A hire or an exit can stop half-way and nobody is told | It completes, or it shows up the next morning |
| Whether two screens agree on a sales figure is assumed | It is checked every month |
| A change to a large money file is a risk each time | Behaviour tests and smaller files make it routine |
| A data mistake can cost a day | A rehearsed restore to a known point |

**What it costs and what it keeps.** Every function, address and access check that exists today is kept;
`PHOENIX_FEATURE_PRESERVATION_MATRIX.md` is the checklist. The work is 14 sessions in five
waves, the first of which is short and removes the three exposures that matter most.

## 15. Final quality gate

Each confirmation the brief requires, with the evidence and any limit.

| # | Confirmation | Result | Evidence and limit |
| --- | --- | --- | --- |
| 1 | Every discovered module has an audit record | Met | 157 records in `PHOENIX_SYSTEM_INVENTORY.md`; 49 fully audited, 108 partial, none blocked |
| 2 | Every discovered submodule is represented | Met, with a limit | Sub-areas appear as rows of the module records and as 433 features; 152 pages with no navigation row are accounted against their parent modules. One top-level application folder is frozen by a standing owner rule and was not opened |
| 3 | Core business workflows have been traced | Met, with a limit | Ten workflows end to end in `PHOENIX_MODULE_DEPENDENCY_MAP.md`, section 10 — read from code, not run |
| 4 | Cross-module dependencies have been mapped | Met | The same file, sections 2 to 9; points it could not confirm are listed in its section 12 |
| 5 | Authorization and role-based access have been examined | Met, with a limit | `PHOENIX_ROLE_ACCESS_MATRIX.md`: 19 roles by 70 resources. Compiled defaults only — live overrides were not read; no browser role sweep; 185 of 199 delegating services not opened |
| 6 | Navigation and feature discoverability have been assessed | Met | `modules/navigation-shell.md`: every rail, section and row counted; 366 destinations checked against pages |
| 7 | Existing functionality is represented in the preservation matrix | Met | 433 features, none proposed for removal; eleven decision records |
| 8 | The proposed hierarchy includes all required capabilities | Met | All 66 admin section ids, the HR rail and the portal rail are mapped in `PHOENIX_PROPOSED_STRUCTURE.md`, Part D |
| 9 | At least 60 distinct recommendations are documented | Met | 87, across all sixteen categories |
| 10 | Recommendations are prioritized and justified | Met | Each has priority, evidence, business value and acceptance criteria; the eleven raised priorities are explained |
| 11 | Confirmed bugs are included in the fixing backlog | Met | 211 findings in `PHOENIX_AUDIT_FIX_BACKLOG.md`, all queued, none fixed |
| 12 | Future fixing sessions have been organized | Met | 14 sessions with ten fields and a copy-ready prompt each; none started |
| 13 | All available evidence is referenced | Met, with a limit | File and line references are in the cluster records and the backlog. Counts taken from the cluster records were not all recounted during consolidation |
| 14 | Unverified findings are clearly labeled | Met | 15 unverified and 46 likely findings carry their label; 17 recommendations are marked Validation Required |
| 15 | Inaccessible areas are documented | Met | Section 2 of this report and `PHOENIX_AUDIT_PROGRESS.md` |
| 16 | The executive report reflects the actual scope of completed work | Met | Two scorecard dimensions are marked Not Fully Assessed; partial modules are counted as partial. On 19 November none remains: Performance and the phone experience are scored provisionally |

**Requirements not fully satisfied, and the remaining work**

1. **The live interface was not opened.** Remaining: a browser pass of every listed page at desktop and at
   375 pixels, and a per-role sweep with denial paths. Until then the interface findings are from code, and
   the phone experience and performance carry no score. *19 November: 12 of the 27 listed pages were
   measured on production and all fit; eight seats were viewed read-only and every refusal held; the phone
   experience has a provisional score (section 17). The rep portal and Phoenix CRM at 375 pixels, and the
   refusal of a change, remain.*
2. **Live access data was not read.** Remaining: read the permission overrides, module locks and per-person
   grants in production, read-only, and compare with the compiled defaults.
3. **The access conclusion rests on a sample.** Remaining: open the 185 services not yet read, or build the
   guard-before-write harness (REC-080), which proves it for every route.
4. **Three provider dashboards were not opened** — hosting, scheduler and mail. Remaining: confirm the
   recovery setting, the job schedule and the mail console controls on their own screens.
5. **The numeric effect of the sales-truth finding was not measured.** Remaining: the comparison in REC-065.

## 16. The reports

| File | What it holds |
| --- | --- |
| `PHOENIX_EXECUTIVE_AUDIT_REPORT.md` | This report |
| `PHOENIX_SYSTEM_INVENTORY.md` | The system at baseline and the 157 module records |
| `PHOENIX_MODULE_DEPENDENCY_MAP.md` | Relationships, shared services, data ownership and ten workflows |
| `PHOENIX_PROPOSED_STRUCTURE.md` | Current and proposed structure, mapping, justification, transition |
| `PHOENIX_FEATURE_PRESERVATION_MATRIX.md` | 433 features and the eleven decision records |
| `PHOENIX_ROLE_ACCESS_MATRIX.md` | 19 roles: what each sees and may do |
| `PHOENIX_60_PLUS_RECOMMENDATIONS.md` | The 87 recommendations in full |
| `PHOENIX_SYSTEM_HEALTH_SCORECARD.md` | Fourteen dimensions, method, evidence, confidence |
| `PHOENIX_AUDIT_FIX_BACKLOG.md` | The findings in full — 215 since 19 November, with their status on `main` |
| `PHOENIX_FOLLOW_UP_SESSIONS.md` | 14 sessions with copy-ready prompts |
| `PHOENIX_AUDIT_PROGRESS.md` | Coverage, limits and the continuation checkpoint |
| `PHOENIX_AUDIT_CONTINUATION_2026-11-19.md` | The 19 November continuation: status of every finding, the guard census, the sales gap |
| `modules/` | The twelve cluster records and the two complete route lists |

## 17. Update — 19 November 2026

The audit was continued on 19 November 2026 from 00:50 Cairo, read-only, against `main` at `cb31e8821`.
Production was read with SELECT statements only, and its pages with GET only. The full account is
`PHOENIX_AUDIT_CONTINUATION_2026-11-19.md`.

**What changed in six days.**

- **The top priority list is a third done.** Of the 28 P0 and P1 findings, 11 are fixed, 7 partly fixed
  and 10 still hold. Two of the three P0 items are fixed: the leaver app-password step is calibrated
  (F-COM-003) and a published month can no longer lose its record of who was held (F-PAY-002). The
  third, point-in-time recovery (F-DB-011), is the owner's decision and has not moved.
- **Across all findings,** 45 were re-checked: 18 fixed, 10 partly fixed, 11 still hold, 4 not defects,
  2 unsettled. A commit names 63 more, not re-checked; 103 show no change on `main`.
- **The 15 unverified findings are down to 2.** Ten were verified and three refuted. Two were worse than
  rated: the resignation email has dropped its update text, status and details since a template edit
  on 10 September — 155 emails in 60 days (F-COM-018); and the sales-versus-target pile-up caused 504s on
  18 November before #542 capped it (F-SAL-011, now fixed).

**What the continuation measured that the audit could not.**

- **The access boundary held.** All 352 mutating route files with no permission call in their own file
  were traced to their first write. None is open to a signed-out visitor or the wrong role: 242 check a
  permission or role first, 24 limit the write to the caller's own record, 82 verify a secret first, and
  4 check something other than what the access registry declares.
- **One real access gap — F-CRM-016 (P2, Medium, new).** The Early Birds decision route checks district
  scope but not the approve permission, so a Medical Rep can decide the fortnight's pick in their own
  district, and seven read-only company-wide roles can decide any district.
- **The registry is documentation — F-PLT-013 (P3, Low, new).** Nothing applies it when a request
  arrives, and it disagrees with the code in both directions.
- **The sales dashboard and the published closing disagree by area — F-SAL-001 now VERIFIED.** October
  line totals agree to the piastre, but 2.40 million EGP (16.3% of company value) shows in a different
  area on the Source of Sales dashboard than in the published closing: 41% of Pedia and 41% of Anti
  Infective. Pedia's Qalubeya shows 1,153,322 against 73,405. The cause is attribution as uploaded
  against the closing's El Qema, EPDA, city-split and Office rules at read time. The nightly truth
  check cannot see it, because it applies the same rules on purpose.
- **The database is healthy, but its heaviest full-table reads have not fallen (F-DB-003).** A 99.46%
  cache hit rate and 29 of 200 connections; in six days the four hot tables were read in full for
  another 2.7 billion rows.
- **The live access settings are clean.** One override, which changes nothing; three open-ended module
  locks on two accounts; one read-all grant with its grantor recorded.

**Page times — production's own record, read at 03:00 Cairo.** Production keeps an hourly record of how
long each page takes, with no names; 14 days were read (continuation, section 15).

- **Taps are fast; full page loads are slow — F-PLT-014 (P2, Medium, new).** A tap inside the app reaches
  its page in 0.12 to 0.32 seconds. A full load of the rep portal waits 1.7 to 2.0 seconds for the server
  at the median and looks ready after 3.1 to 3.3 seconds, past the usual lines of 0.8 and 2.5, so more than
  half of loads miss both; one in ten waits 8 to 11 seconds. Most of the wait is the server's work, not
  the phone. Performance gets a **provisional 52, Medium confidence**; with it all fourteen dimensions are
  scored and the mean stays 58.
- **The office sections are never timed — F-PLT-015 (P3, Low, new).** The record keeps only portal and
  admin pages: 173 of the 533 pages fall outside, 106 of them office pages such as sales, recruitment and
  attendance.
- **The resignation email carries its details again — F-COM-018, now partly fixed.** The owner answered
  "Bring details back"; the live template was restored at 02:42, and PR 557, which makes the editor refuse
  a body that drops the details, has been live since 02:53 with no new error in its first 15 minutes.

**The browser pass and role sweep — production, in the owner's Chrome, 01:45 to 02:05 Cairo.** The spare
laptop's server was offline, so the pass ran on production as the Super Admin, reading only.

- **The pages the code feared for fit a phone.** Twelve of the 27 pages F-UXS-016 listed were opened at
  1440 and 375 pixels wide. None scrolls sideways and every main area is exactly as wide as the screen; the
  only sideways scroll is 4 pixels inside the admin menu drawer. Corners draw square. Mobile Experience gets
  a **provisional 62, Low confidence**: the rep portal and Phoenix CRM, the phone pages used every day,
  were not laid out at 375 pixels.
- **Every refusal held.** Through the read-only View as seat, eight seats were viewed — CEO, Finance
  Manager, the three HR seats, SFE Manager, one Medical Rep and one District Manager. No seat opened a page
  outside its role, and the portal seats were turned away from every admin page before it was built.
  Security's score stays 68, now at High confidence.
- **One navigation defect seen live (F-NAV-003).** A refused office seat is sent to one of five places
  written into each page; a CEO refused Workflow Control is first sent to the employee portal. Nothing
  opens that should not.
- Each view wrote its two audit rows by design (20 rows); nothing else was written. The refusal of a
  change was not tested: that means sending a write to production.

**Still outstanding:** the rest of the browser pass (the rep portal and Phoenix CRM at 375 pixels, four
named pages and ten unnamed ones), the script size of each signed-in page, the providers' own screens,
and three business answers: the two unpaired Medical Representative seats (F-RCT-015), whether a rep's semester figure counts sales in a month with no target (F-PAY-008),
and whether the deployed sheet scripts match `docs/` (F-MKT-013). The first snapshot-schema decision
falls due on 24 November.
