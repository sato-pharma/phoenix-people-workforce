# Phoenix — system inventory

**Audit date:** 13 November 2026 · **Baseline:** `origin/main` at `10e3a1486a6d7422940c555ad0ef7d1c05f6a118` ·
**Production database read:** catalog and statistics only, the same afternoon · **Scope:** the web
application, its database, its scheduled jobs and its integrations.

This inventory was built from the repository, the route tree, the permission code, the navigation
configuration, the migrations and the live database catalog together. The navigation menu was not
used as the list of what exists: 152 of the 516 pages have no navigation entry at all, and every one
of them is accounted for in `modules/navigation-shell.md`, section C.

## 1. What the system is

Phoenix is one Next.js application (version 16, React 19, strict TypeScript) in front of one
Postgres database hosted on Supabase, deployed as a single container. It serves a pharmaceutical
company's people operations, payroll, sales closing, field force, marketing spend, direct orders and
drug-safety reporting.

| Layer | What it is | Where |
| --- | --- | --- |
| Screens | 516 pages in three shells — admin, HR and the employee portal | `app/`, `src/components/` (85 folders, 1,054 component files) |
| API | 1,256 route handlers | `app/api/` |
| Business logic | 149 domain folders and files | `src/lib/` |
| Configuration | navigation, settings, design tokens | `src/config/`, `src/styles/` |
| Database | 559 tables, 570 functions, 526 policies, 31 private storage buckets | Supabase project "Phoenix HR" |
| Schema history | 1,194 migration files (1,549 ledger rows) | `supabase/migrations/` |
| Scheduled work | 50 cron handlers called by an outside scheduler, 8 database jobs | `app/api/cron/`, `pg_cron` |
| Tests | 2,853 unit and integration files, 23 end-to-end specs | `tests/` |
| Pipeline | 24 workflows; two required checks and a release gate | `.github/workflows/` |

**Sign-in and access.** Sign-in is the application's own (employee number and password, a signed
session cookie). Nineteen roles (eighteen that can be assigned and one retired seat) carry a default permission
matrix of 70 resources with run-time overrides; the full matrix is in `PHOENIX_ROLE_ACCESS_MATRIX.md`. Access is
decided in application code: 1,036 of the 1,256 handlers resolve the caller, 603 assert a named
permission in the route file, and most of the rest assert it as the first call of the domain
function. The database is reached almost entirely with the service role (2,671 call sites against fewer
than ten with the caller's own identity), so row-level security is a second fence, not the working boundary.

**Integrations found.** Email providers (Resend, Brevo, a mailbox host's SMTP and console), Telegram,
WhatsApp, web push, Zoom, Google Maps and geocoding, Google Sheets and Apps Script, an AI provider
behind one shared door, a tablet-management server, an attendance-punch agent on the office network,
an outside cron scheduler, error monitoring, and the hosting platform.

## 2. Size by cluster

| Cluster | Prefix | Modules | Record |
| --- | --- | --- | --- |
| Platform, access and operations | PLT | 13 | `modules/platform.md` |
| Navigation, shell and action hubs | NAV | 13 | `modules/navigation-shell.md` |
| People and HR | HR | 26 | `modules/people-hr.md` |
| Recruitment and hiring documents | RCT | 20 | `modules/recruitment.md` |
| Payroll and money | PAY | 10 | `modules/payroll-money.md` |
| Sales and closing | SAL | 17 | `modules/sales.md` |
| Phoenix CRM and field analytics | CRM | 14 | `modules/crm-field.md` |
| Marketing, orders and pharmacovigilance | MKT | 10 | `modules/marketing-orders.md` |
| Communication, mailboxes and devices | COM | 25 | `modules/communication-devices.md` |
| Interface consistency | UXS | cross-cutting | `modules/ux-consistency.md` |
| Database | DB | cross-cutting | `modules/database.md` |
| Engineering, tests and CI | ENG | 9 | `modules/engineering.md` |

The complete route lists are `modules/_all-page-routes.txt` (516) and `modules/_all-api-routes.txt`
(1,256).

## 3. Module register — 157 modules

Every module below has a full 18-field record in section 4, copied from its cluster record so this file stands alone.

| Module ID | Module | Cluster | Proposed home | Audit status | Open findings |
| --- | --- | --- | --- | --- | --- |
| PLT-01 | Request proxy and security headers | Platform, access and operations | Platform | Audited | F-PLT-010, F-PLT-011 |
| PLT-02 | Authentication, sessions and password lifecycle | Platform, access and operations | Platform | Audited | F-PLT-009 |
| PLT-03 | Roles, permission matrix, scopes and overrides | Platform, access and operations | Platform | Audited | F-PLT-004, F-PLT-010 |
| PLT-04 | Seat fences, View as Seat and test personas | Platform, access and operations | Platform | Audited | — |
| PLT-05 | Access registry and route guards | Platform, access and operations | Platform | Audited | F-PLT-002 |
| PLT-06 | Cron, background jobs and in-process timers | Platform, access and operations | Platform | Audited | F-PLT-005, F-PLT-010, F-PLT-012 |
| PLT-07 | Observability, error monitor, System Audit and health | Platform, access and operations | Platform | Audited | F-PLT-012 |
| PLT-08 | Share links, public and token routes | Platform, access and operations | Platform | Audited | F-PLT-001, F-PLT-007, F-PLT-008 |
| PLT-09 | Webhooks | Platform, access and operations | Platform | Audited | — |
| PLT-10 | Imports, uploads and exports | Platform, access and operations | Platform | Partial | F-PLT-006 |
| PLT-11 | AI door | Platform, access and operations | Platform | Audited | — |
| PLT-12 | Supabase client layer and service-role use | Platform, access and operations | Platform | Audited | F-PLT-003 |
| PLT-13 | Platform administration APIs and pages | Platform, access and operations | Platform | Audited | — |
| NAV-01 | Navigation config | Navigation, shell and action hubs | Shell (every page) | Partial | — |
| NAV-02 | Gating and active path | Navigation, shell and action hubs | Shell (every page) | Partial | — |
| NAV-03 | Domain layer | Navigation, shell and action hubs | Shell (every page) | Partial | — |
| NAV-04 | Admin shell | Navigation, shell and action hubs | Shell (every page) | Partial | — |
| NAV-05 | Portal shell | Navigation, shell and action hubs | Shell (every page) | Partial | — |
| NAV-06 | HR shell | Navigation, shell and action hubs | Shell (every page) | Partial | — |
| NAV-07 | Landing | Navigation, shell and action hubs | Shell (every page) | Partial | — |
| NAV-08 | Badges | Navigation, shell and action hubs | Shell (every page) | Partial | — |
| NAV-09 | Approvals hub | Navigation, shell and action hubs | Approvals | Partial | — |
| NAV-10 | Action centre | Navigation, shell and action hubs | Approvals · My Requests | Partial | — |
| NAV-11 | Needs You | Navigation, shell and action hubs | Home | Partial | — |
| NAV-12 | Workflow Control and registry | Navigation, shell and action hubs | Platform — Workflow Control | Partial | — |
| NAV-13 | Notification bell | Navigation, shell and action hubs | Shell (every page) | Partial | — |
| HR-01 | Employee master and directory | People and HR | People | Audited | F-HR-001, F-HR-002, F-HR-016, F-HR-020, F-HR-021, F-HR-025 |
| HR-02 | Lifecycle workflow registry glue | People and HR | People | Audited | — |
| HR-03 | Employee 360 | People and HR | Home — Explore (Employee 360) | Partial | F-HR-016 |
| HR-04 | HR command centre, hub and HR landing logic | People and HR | Home (HR seats) | Partial | F-HR-016, F-HR-020 |
| HR-05 | HR Reminders | People and HR | People — HR Reports | Audited | — |
| HR-06 | HR Daily and Weekly Reports (hr-ops-reports) | People and HR | People — HR Reports | Partial | F-HR-008 |
| HR-07 | Resignations and exit | People and HR | People | Audited | F-HR-003, F-HR-004, F-HR-020 |
| HR-08 | Retention register | People and HR | People | Audited | F-HR-011, F-HR-015 |
| HR-09 | Retention risk (silence detector) | People and HR | People | Partial | — |
| HR-10 | Lifecycle risk (contract and probation deadlines) | People and HR | People | Audited | F-HR-023 |
| HR-11 | Probation (cases, evaluations, intelligence, tracker) | People and HR | People — Probation | Audited | F-HR-005, F-HR-006, F-HR-024 |
| HR-12 | Milestones (birthdays, anniversaries, cards) | People and HR | People — Recognition | Partial | — |
| HR-13 | Contracts (renewal) | People and HR | People | Partial | F-HR-023 |
| HR-14 | Organogram and org helpers | People and HR | Organogram (its own row) | Audited | F-HR-017 |
| HR-15 | Workforce seat logic, classification and HR-id helpers | People and HR | People | Audited | F-HR-009 |
| HR-16 | Field workforce compliance | People and HR | Field Force — Compliance | Partial | F-HR-008, F-HR-024 |
| HR-17 | Vacation and leave | People and HR | Time and Leave — Leave | Audited | F-HR-007, F-HR-010, F-HR-018, F-HR-019 |
| HR-18 | Attendance (fingerprint punches, mapping, policies, reports, weekly digest) | People and HR | Time and Leave — Attendance | Audited | F-HR-008, F-HR-013, F-HR-022 |
| HR-19 | Excuses | People and HR | Time and Leave — Attendance | Audited | F-HR-007 |
| HR-20 | Field absence calendar | People and HR | Time and Leave — Calendars | Partial | F-HR-008 |
| HR-21 | Early Birds | People and HR | Field Force — Early Birds | Partial | — |
| HR-22 | HR calendar | People and HR | Time and Leave — Calendars | Audited | F-HR-008, F-HR-014 |
| HR-23 | Company calendar | People and HR | Time and Leave — Calendars | Partial | — |
| HR-24 | Private calendar (incl. disputes and review requests) | People and HR | Time and Leave — Calendars | Audited | F-HR-007, F-HR-008 |
| HR-25 | PV Training Evidence | People and HR | Safety — Training evidence | Audited | — |
| HR-26 | Local attendance agent (punch source) | People and HR | Time and Leave — Attendance (setup) | Partial | F-HR-022 |
| RCT-01 | Candidate workspace and pool (ATS core) | Recruitment and hiring documents | Hiring | Partial | F-RCT-001, F-RCT-005, F-RCT-013 |
| RCT-02 | Inbound intake (email, WhatsApp bot, careers form, forwarded imports) | Recruitment and hiring documents | Hiring | Partial | F-RCT-007, F-RCT-012 |
| RCT-03 | CV reading (cv/, cv-extraction, cv-ocr, rule-extraction/) | Recruitment and hiring documents | Hiring | Partial | F-RCT-001 |
| RCT-04 | Screening and hiring-manager folders | Recruitment and hiring documents | Hiring | Partial | — |
| RCT-05 | Interview calendar | Recruitment and hiring documents | Hiring | Partial | F-RCT-001, F-RCT-003, F-RCT-004, F-RCT-009, F-RCT-014 |
| RCT-06 | Medical Rep hiring workflow (8 Nov 2026) | Recruitment and hiring documents | Hiring | Partial | F-RCT-011 |
| RCT-07 | Requisitions, seats and vacancies | Recruitment and hiring documents | Hiring | Partial | F-RCT-015 |
| RCT-08 | Job posts and careers publishing | Recruitment and hiring documents | Hiring | Partial | — |
| RCT-09 | WhatsApp inbox, templates and applicant archive | Recruitment and hiring documents | Hiring | Partial | — |
| RCT-10 | Offers and the joining form | Recruitment and hiring documents | Hiring | Partial | F-RCT-002, F-RCT-008, F-RCT-010 |
| RCT-11 | Hiring pack (HR papers, contract, forms) | Recruitment and hiring documents | Hiring — Joining documents | Partial | F-RCT-001, F-RCT-006 |
| RCT-12 | Hiring documents (scans and filing) | Recruitment and hiring documents | Hiring — Joining documents | Partial | F-RCT-012 |
| RCT-13 | Business cards | Recruitment and hiring documents | People — Requests and Support | Partial | — |
| RCT-14 | Email signature | Recruitment and hiring documents | People — Accounts, Mailboxes and Devices | Partial | F-RCT-016 |
| RCT-15 | Spotlight | Recruitment and hiring documents | Sales — Sales vs Target (Spotlight) | Partial | — |
| RCT-16 | Shared document engines (pdf/, export/) | Recruitment and hiring documents | Platform (shared service) | Partial | F-RCT-002 |
| RCT-17 | New hire accounts and mailboxes | Recruitment and hiring documents | People — Accounts, Mailboxes and Devices | Partial | — |
| RCT-18 | Mailbox monitor | Recruitment and hiring documents | People — Accounts, Mailboxes and Devices | Partial | — |
| RCT-19 | Zoom client | Recruitment and hiring documents | Platform (shared service) | Partial | F-RCT-003 |
| RCT-20 | Recruitment crons | Recruitment and hiring documents | Platform (scheduled work) | Partial | — |
| PAY-01 | Automated Payroll (monthly run, Part 1 and Part 2, publish) | Payroll and money | Payroll | Audited | F-PAY-001, F-PAY-002, F-PAY-009, F-PAY-011, F-PAY-012, F-PAY-013, F-PAY-014, F-PAY-016 |
| PAY-02 | Batch payroll, payslips and statutory exports (legacy upload engine) | Payroll and money | Payroll | Audited | F-PAY-009, F-PAY-012 |
| PAY-03 | Payroll Copilot | Payroll and money | Payroll | Partial | — |
| PAY-04 | Deductions module (candidates, decisions, publication, portal ledger) | Payroll and money | Payroll — Deductions and Disputes | Audited | F-PAY-003, F-PAY-004, F-PAY-006, F-PAY-012 |
| PAY-05 | Daily Deductions | Payroll and money | Payroll — Deductions and Disputes | Audited | F-PAY-010 |
| PAY-06 | Dispute Center (deduction, calendar and weekly-review disputes) | Payroll and money | Payroll — Deductions and Disputes | Audited | F-PAY-004, F-PAY-005 |
| PAY-07 | Incentives (portal Incentive tab) | Payroll and money | Payroll — Incentives | Audited | F-PAY-007, F-PAY-008 |
| PAY-08 | Outstation and expenses | Payroll and money | Expenses | Audited | F-PAY-011, F-PAY-012, F-PAY-015 |
| PAY-09 | Finance Command Center, reconciliation and calculator | Payroll and money | Home (Finance seat) | Partial | — |
| PAY-10 | Employee portal money pages | Payroll and money | Payroll — My Pay (portal) | Audited | — |
| SAL-01 | Source of Sales import (monthly import, flat upload, normaliser) | Sales and closing | Sales — Source of Sales | Partial | F-SAL-002, F-SAL-003, F-SAL-004, F-SAL-009 |
| SAL-02 | Customer, brick and area mapping (SoS master data and master map) | Sales and closing | Sales — Source of Sales (mapping) | Partial | F-SAL-004, F-SAL-005, F-SAL-010 |
| SAL-03 | Attribution and rollups (the au engine) | Sales and closing | Sales — Source of Sales | Partial | F-SAL-008, F-SAL-012 |
| SAL-04 | Monthly closing engine, publication, lock and drift | Sales and closing | Sales — Monthly Closing (alone) | Audited | F-SAL-001, F-SAL-007, F-SAL-011 |
| SAL-05 | Closing exports, performance review, rep ranking workbooks | Sales and closing | Sales — Monthly Closing (exports) | Partial | F-SAL-007, F-SAL-013 |
| SAL-06 | Targets, Sales vs Target, rankings, vs-target page | Sales and closing | Sales — Targets (alone) · Sales vs Target | Partial | F-SAL-011 |
| SAL-07 | Source of Sales dashboard and the CEO BI report | Sales and closing | Sales — Source of Sales (dashboard) | Audited | F-SAL-001 |
| SAL-08 | Weekly Sales, Weekly Stock, Weekly Sheet | Sales and closing | Sales — Weekly Sales | Partial | F-SAL-007 |
| SAL-09 | Business Review | Sales and closing | Sales — Sales vs Target (Business Review) | Partial | — |
| SAL-10 | Make It Happen | Sales and closing | Sales — Sales vs Target | Partial | — |
| SAL-11 | Territory management, area consolidation, public preview, drilldown | Sales and closing | Sales — Source of Sales (territory) | Partial | F-SAL-006 |
| SAL-12 | Geo, geocoding, Google Maps | Sales and closing | Platform (shared service) | Partial | — |
| SAL-13 | Customer master data (five folders, plus the directory) | Sales and closing | Master Data — Customers | Partial | F-SAL-010 |
| SAL-14 | Sales–Marketing Intelligence | Sales and closing | Marketing — ROI | Partial | — |
| SAL-15 | Production Planner | Sales and closing | Production Planning (its own row) | Partial | — |
| SAL-16 | Reports (organogram, vacancies, empty seats) and the export kit | Sales and closing | People — HR Reports | Partial | — |
| SAL-17 | Legacy closing-sheet import (frozen) | Sales and closing | Sales — Monthly Closing (history, read-only) | Audited | F-SAL-008 |
| CRM-01 | Phoenix CRM core (the reps' own CRM) | Phoenix CRM and field analytics | Field Force — Visits | Partial | F-CRM-004, F-CRM-005, F-CRM-007, F-CRM-009, F-CRM-010, F-CRM-012, F-CRM-013, F-CRM-014 |
| CRM-02 | Visit recording (form, day start, outbox) | Phoenix CRM and field analytics | Field Force — Visits | Audited | F-CRM-004, F-CRM-005 |
| CRM-03 | Location and camera capture | Phoenix CRM and field analytics | Field Force — Visits | Audited | F-CRM-015 |
| CRM-04 | Plans (rep week and month, edit requests, off-plan) | Phoenix CRM and field analytics | Field Force — Plans | Partial | F-CRM-008 |
| CRM-05 | Manager plans, ride-alongs and training-manager plan | Phoenix CRM and field analytics | Field Force — Plans | Partial | F-CRM-008 |
| CRM-06 | Place validation, signboard, place checks, merges | Phoenix CRM and field analytics | Field Force — Data Quality | Partial | F-CRM-009 |
| CRM-07 | Customer list, doctor lists, list-change requests | Phoenix CRM and field analytics | Field Force — Visits | Partial | F-CRM-001, F-CRM-004 |
| CRM-08 | Boards, reports and silent integrity | Phoenix CRM and field analytics | Field Force — Visits | Partial | — |
| CRM-09 | Unified doors and the vendor layer (src/lib/crm/) | Phoenix CRM and field analytics | Field Force — Visits | Audited | F-CRM-001, F-CRM-002, F-CRM-006, F-CRM-011 |
| CRM-10 | KPIs and reps list (field analytics) | Phoenix CRM and field analytics | Field Force — Visits | Partial | F-CRM-003, F-CRM-004 |
| CRM-11 | Double visits, field activity, plan verification, CRM Master | Phoenix CRM and field analytics | Field Force — Coaching | Partial | — |
| CRM-12 | Phoenix Ranks | Phoenix CRM and field analytics | Field Force — Visits | Audited | — |
| CRM-13 | Weekly planning (the older Plans tab) | Phoenix CRM and field analytics | Field Force — Plans | Partial | F-CRM-008 |
| CRM-14 | Coaching, skills survey, visual aids, verified captures | Phoenix CRM and field analytics | Field Force — Coaching | Partial | F-CRM-007 |
| MKT-01 | Marketing requests (lifecycle, approvals, finance) | Marketing, orders and pharmacovigilance | Marketing | Partial | F-MKT-005, F-MKT-006, F-MKT-007, F-MKT-008, F-MKT-012, F-MKT-016 |
| MKT-02 | Customer validation, venues and pharmacy codes | Marketing, orders and pharmacovigilance | Marketing — Validation and Control | Partial | F-MKT-011 |
| MKT-03 | Marketing ROI (fact rebuild, verdict, tracker, coverage, scorecard) | Marketing, orders and pharmacovigilance | Marketing — ROI | Partial | F-MKT-010, F-MKT-014 |
| MKT-04 | Finance ageing, finance hold, doctor-list check, invoice nudges | Marketing, orders and pharmacovigilance | Marketing | Partial | — |
| MKT-05 | Live sheet and share links (marketing side) | Marketing, orders and pharmacovigilance | Marketing | Audited | — |
| MKT-06 | Direct orders | Marketing, orders and pharmacovigilance | Direct Orders | Partial | F-MKT-005, F-MKT-008, F-MKT-009 |
| MKT-07 | Monthly marketing functions and field feedback | Marketing, orders and pharmacovigilance | Marketing | Partial | — |
| MKT-08 | Market awareness | Marketing, orders and pharmacovigilance | Marketing | Partial | — |
| MKT-09 | Report It (pharmacovigilance — patient data) | Marketing, orders and pharmacovigilance | Safety — Report It | Audited | F-MKT-001 |
| MKT-10 | PV training evidence | Marketing, orders and pharmacovigilance | Safety — Training evidence | Partial | — |
| COM-01 | Notification core (policy, recipients, system sender) | Communication, mailboxes and devices | Platform — Email and Notifications | Partial | F-COM-002, F-COM-009, F-COM-010, F-COM-013 |
| COM-02 | Notification outbox and drain | Communication, mailboxes and devices | Platform — Email and Notifications | Partial | F-COM-001, F-COM-012, F-COM-015, F-COM-016 |
| COM-03 | In-app surfaces (bell, nav badges, session pulse, daily digest, unread notices) | Communication, mailboxes and devices | Shell (every page) | Partial | F-COM-002, F-COM-011 |
| COM-04 | Telegram | Communication, mailboxes and devices | Platform — Email and Notifications | Partial | F-COM-014 |
| COM-05 | Push notifications (OneSignal) | Communication, mailboxes and devices | Platform — Email and Notifications | Partial | — |
| COM-06 | Email infrastructure (providers, send, suppression, webhooks) | Communication, mailboxes and devices | Platform — Email and Notifications | Partial | F-COM-001, F-COM-017 |
| COM-07 | Email templates and control center | Communication, mailboxes and devices | Platform — Email and Notifications | Partial | F-COM-009, F-COM-018 |
| COM-08 | Notification confidence gate | Communication, mailboxes and devices | Platform — Email and Notifications | Partial | — |
| COM-09 | Sato Email composer | Communication, mailboxes and devices | Platform — Email and Notifications | Partial | F-COM-009 |
| COM-10 | CEO Email composer | Communication, mailboxes and devices | Platform — Email and Notifications | Partial | — |
| COM-11 | Email reply composer and AI assist | Communication, mailboxes and devices | Platform — Email and Notifications | Partial | — |
| COM-12 | Distribution lists | Communication, mailboxes and devices | Platform — Email and Notifications | Partial | — |
| COM-13 | Internal messages and record conversations | Communication, mailboxes and devices | Shell (every page) — Messages | Partial | F-COM-004, F-COM-011 |
| COM-14 | Personal mailbox ("My email") | Communication, mailboxes and devices | People — Accounts, Mailboxes and Devices (My Email) | Partial | — |
| COM-15 | Mailbox monitor (page and routes only) | Communication, mailboxes and devices | People — Accounts, Mailboxes and Devices | Partial | — |
| COM-16 | Turbify console driver (shared) | Communication, mailboxes and devices | People — Accounts, Mailboxes and Devices | Partial | F-COM-007, F-COM-019 |
| COM-17 | New-hire mailbox provisioning | Communication, mailboxes and devices | People — Accounts, Mailboxes and Devices | Partial | F-COM-007, F-COM-019, F-COM-020 |
| COM-18 | Mailbox offboarding | Communication, mailboxes and devices | People — Accounts, Mailboxes and Devices | Partial | F-COM-003, F-COM-007 |
| COM-19 | Company device register | Communication, mailboxes and devices | People — Accounts, Mailboxes and Devices | Partial | — |
| COM-20 | Tablet management server and rep tablets | Communication, mailboxes and devices | People — Accounts, Mailboxes and Devices | Partial | F-COM-005, F-COM-006, F-COM-021 |
| COM-21 | Tablet screen recordings | Communication, mailboxes and devices | People — Accounts, Mailboxes and Devices | Partial | F-COM-005, F-COM-006 |
| COM-22 | WhatsApp | Communication, mailboxes and devices | Hiring — WhatsApp inbox · Platform (channel) | Partial | F-COM-010 |
| COM-23 | Support requests (portal) | Communication, mailboxes and devices | My Requests (ask) · People — Requests and Support (answer) | Partial | F-COM-022 |
| COM-24 | Webhooks and integrations | Communication, mailboxes and devices | Platform | Partial | F-COM-014 |
| COM-25 | Notification crons | Communication, mailboxes and devices | Platform (scheduled work) | Partial | F-COM-008, F-COM-013 |
| ENG-01 | Code layout and layering | Engineering, tests and CI | Engineering (not a menu area) | Audited | F-ENG-001, F-ENG-002, F-ENG-003, F-ENG-013 |
| ENG-02 | Type safety and lint | Engineering, tests and CI | Engineering (not a menu area) | Audited | F-ENG-006, F-ENG-007 |
| ENG-03 | Input validation and error handling | Engineering, tests and CI | Engineering (not a menu area) | Partial | F-ENG-004, F-ENG-005 |
| ENG-04 | Rendering model and feedback states | Engineering, tests and CI | Engineering (not a menu area) | Audited | F-ENG-008, F-ENG-009 |
| ENG-05 | Test suite | Engineering, tests and CI | Engineering (not a menu area) | Partial | F-ENG-010, F-ENG-011, F-ENG-012 |
| ENG-06 | Continuous integration and release | Engineering, tests and CI | Engineering (not a menu area) | Audited | F-ENG-014, F-ENG-015 |
| ENG-07 | Migrations and schema management | Engineering, tests and CI | Engineering (not a menu area) | Partial | F-ENG-016 |
| ENG-08 | Scripts, tooling and documentation | Engineering, tests and CI | Engineering (not a menu area) | Partial | F-ENG-017, F-ENG-018 |
| ENG-09 | External-call hygiene | Engineering, tests and CI | Engineering (not a menu area) | Audited | F-ENG-019 |

**Audit status totals:** Audited 49 · Partial 108 · Blocked 0. "Partial" means the module was read in code but not exercised in a browser, or its larger files were sampled rather than read end to end; each record says which.

## 4. Module records

### Platform, access and operations — `modules/platform.md`

#### PLT-01 · Request proxy and security headers
- **Location:** `proxy.ts` (582 lines), `next.config.ts` (headers block lines ~180-240, matcher exclusions), `src/lib/security/{csrf,api-csrf,origins,content-security-policy,csp-nonce,page-cache-control,client-address}.ts`.
- **Parent / submodules:** root of cluster / CSRF layer, page CSP nonce, `/hr` namespace rewrite, signed-out redirect, test-dry-run marker.
- **Purpose:** strips forgeable internal headers on every matched request, mints a per-request CSP nonce for pages, refuses cross-site mutations on `/api/` (Origin or Referer must match an allowed Phoenix origin), redirects signed-out page requests to `/login` with a return address, rewrites `/hr/<x>` onto `/<x>`.
- **Primary users:** every request. **Main features:** CSRF exemptions only for nine named webhook/token paths (`proxy.ts` list around lines 296-330) and the non-browser client header (no cookie, custom header); matcher excludes by exact path the routes that accept bodies over 10 MB (documented rule in `.claude/rules/platform.md`); HSTS preload in production, `X-Frame-Options: DENY`, `nosniff`, strict referrer, camera/mic/geolocation limited to self; page CSP is nonce + `strict-dynamic`, `object-src 'none'`, `frame-ancestors 'none'`.
- **Database / API dependencies:** none (HMAC check only). **Connected modules:** all.
- **Business rules:** `.claude/rules/platform.md` (body-over-10MB rule, `/hr` rewrite, `phoenix_app_shell`).
- **Navigation entry:** none. **Access restrictions:** n/a.
- **Current problems:** F-PLT-010 (inert preview wall), F-PLT-011 (CSP `style-src 'unsafe-inline'`). **Audit status:** Audited. **Evidence:** `proxy.ts:285-370, 392-465`; `next.config.ts:180-240`.

#### PLT-02 · Authentication, sessions and password lifecycle
- **Location:** `src/lib/auth/{session,session-token,app-sessions,server,session-bundle-cache,session-heartbeat,session-lifecycle,credentials,change-password,password-setup*,password-reset-code,temporary-password,login-throttle-policy,ip-blocklist,staging-test-sign-in,webauthn}.ts`; `app/api/auth/*` (15 handlers); pages `app/login`, `app/password-reset`, `app/password-setup/[token]`, `app/join/[token]`.
- **Purpose:** sign in with login id and password (bcrypt hash), mint an HMAC-signed `phoenix_session` cookie (httpOnly, sameSite lax, secure in production) bound to a session row (`sid`, version), refresh via heartbeat/pulse, sign out, change password, one-time password setup links, emailed 6-digit reset code (HMAC-hashed, bound to login id, attempt-limited), WebAuthn biometric sign-in.
- **Primary users:** all employees. **Main features:** login throttle (10 failures / 15 min per account, 15 per address scaled by accounts seen, 30-minute lockout, address blocklist that fails closed); session absolute lifetime from env with a 15-minute floor, no separate idle window (owner decision, comment in `session-token.ts:62-69`); last-accepted-session recall for ten minutes on a failed check (read-only requests only); every rejected session request keeps its own audit row (locked rule); temporary password opens only the choose-password screen (locked rule).
- **Database:** `app_auth_users`, `app_sessions`, `audit_logs`, login-attempt and rate-limit tables, `password_reset_codes`, WebAuthn credential table, Supabase Auth (bridge). **API:** `/api/auth/{login,logout,heartbeat,pulse,web-session,change-password,password-reset/*,password-setup/[token],biometric/*,native-token}`.
- **Connected modules:** every module via `resolveAccessContext`. **Business rules:** `.claude/rules/platform-sessions.md`, `platform.md` (reset code only to `work_email`; weak-password bridge replacement; staging test sign-in).
- **Access restrictions:** public-token entries in the registry for login/logout/heartbeat/reset (credential bootstrap), session for the rest.
- **Current problems:** F-PLT-009 (8-character minimum only). **Audit status:** Audited (login route read at the guard points, not line by line). **Evidence:** `session-token.ts:20-105`, `app/api/auth/login/route.ts:97, 212-300, 655-697`, `login-throttle-policy.ts`, `password-reset-code.ts:35-103`.

#### PLT-03 · Roles, permission matrix, scopes and overrides
- **Location:** `src/lib/auth/permissions.ts` (roles 17-52, resources 126-446, hard boundaries 880-1060, default matrix 1071-1900, scope 2086-2123, overrides 2190-2290, `canAccess` 2292, `assertPermission` 2757), `hr-functions.ts` (939 lines; HR seats are bundles of functions), `seat-page-fences.ts`, `portal-shell-roles.ts`, `admin-shell-roles.ts`.
- **Purpose:** the single permission vocabulary. 19 roles (18 assignable plus the retired `HR Advisory`), 70 permission resources, 7 actions (read, create, update, delete, approve, export, import), 7 access scopes (self, team, hierarchy, line, company, none, system), a database override table `role_permission_overrides` merged over the compiled defaults with a 30-second per-process cache, hard boundaries that strip grants the owner has made impossible, and portal minimum permissions that an override can never remove.
- **Primary users:** all. **Main features:** guests resolve to scope `none`; `Super Admin` resolves to scope `company` (not `system`), so the Super Admin is bound by the matrix, by overrides and by module locks; `scope: "system"` exists only on `systemAccessContext`, used by internal jobs (33 files).
- **Database:** `role_permission_overrides`, module-lock table. **API:** `/api/admin/permissions`, `/api/admin/module-locks`, `/api/admin/users*`.
- **Business rules:** retired-seat rule (locked), per-seat fences (locked), signed-out refusal marking (locked), role coverage in the Super Admin deep audit (locked).
- **Navigation entry:** `/admin/access`, `/admin/module-locks`. **Access restrictions:** `user_admin`, `permission_admin`, `admin_access` (Super Admin only).
- **Current problems:** F-PLT-004, F-PLT-010. **Audit status:** Audited. Matrix in section 3.1. **Evidence:** `permissions.ts:2292-2306, 2246-2285, 880-940`.

#### PLT-04 · Seat fences, View as Seat and test personas
- **Location:** `seat-page-fences.ts` (161 lines), `seat-view*.ts` (≈450 lines), `test-persona*.ts`, `test-dry-run*.ts`, `app/api/admin/{seat-view,test-accounts}/*`.
- **Purpose:** (a) fence pages from two HR seats (HR Resourcing 19 paths, HR Administration 11) even though their permission keys would open them; (b) Super Admin read-only "view as seat" via a signed `sv1` token bound to the owner's login and session; (c) `TEST-` accounts whose writes outside Phoenix CRM run fully and save nothing (proxy marks them, a fetch fence enforces).
- **Access restrictions:** seat view starts only from a real Super Admin session with no test persona or seat view active (`seat-view-service.ts:assertSeatViewOwner`); test accounts managed by `assertTestAccountAdmin`.
- **Current problems:** none beyond the decision record in section 8. **Audit status:** Audited. All 32 fenced pages call `guardSeatPage` (Grep: 32 files) and 13 API routes call `assertPageOpenForRole`.

#### PLT-05 · Access registry and route guards
- **Location:** `src/lib/security/access-registry.ts`, `tests/access-registry-coverage.test.ts`, `tests/csrf-route-coverage.test.ts`, `tests/cron-control-registry.test.ts`, `src/lib/auth/server.ts` (`resolveAccessContext`, `isForbiddenError`).
- **Purpose:** declares for every API route its auth mode (`session`, `public-token`, `webhook-secret`, `cron-secret`, `machine-token`, `dev-only`), CSRF requirement, permission requirement, service-role allowance and audit class. The coverage test walks `app/api`, requires an entry per route and method, and checks by regular expression that the source contains a session guard and a permission guard (`access-registry-coverage.test.ts:62-66, 144-191`).
- **Counts:** 1,008 `sessionApi` entries; 103 `tokenApi` (54 cron-secret, 5 webhook-secret, 35 public-token, 7 machine-token, 1 dev-only plus one-off forms).
- **Current problems:** F-PLT-002. **Audit status:** Audited.

#### PLT-06 · Cron, background jobs and in-process timers
- **Location:** `app/api/cron/*` (50), `app/api/notifications/{birthdays,contract-renewals,holiday-confirmation,daily,process}`, `src/lib/security/cron-auth.ts`, `src/lib/observability/{dead-mans-switch,job-heartbeat,job-schedule,job-refire}.ts`, `src/lib/platform/{job-lease,process-role,in-process-host,write-outbox}.ts`, `src/lib/background-jobs/{service,worker}.ts`, `src/lib/cron-control/job-registry.ts`.
- **Purpose:** scheduled work. The scheduler is cron-job.org calling each route with the shared bearer secret; each route calls `assertCronAuthorized(request, job)` (50 of 50 verified), which fails closed when the secret is unset except under `NODE_ENV=development`, logs every refusal, and honours a time-boxed previous secret. Heavy routes refuse the page server (`PHOENIX_PROCESS_ROLE=web`). In-process timers (Early Birds close, CRM housekeeping, process-health, database-host sampler, write-outbox drain) start only on the worker, in a production build, on the production Railway environment and with the opt-in flag.
- **Current problems:** F-PLT-005, F-PLT-010, F-PLT-012. **Audit status:** Audited (all 50 cron route files read for guard, methods and heartbeat; job bodies are other modules' scope).

#### PLT-07 · Observability, error monitor, System Audit and health
- **Location:** `src/lib/observability/*`, `src/lib/error-monitor/*`, `src/lib/system-audit/*`, `src/lib/synthetic-journeys/`, `app/api/{healthz,readyz,health/email,errors/*,telemetry/page-timing,admin/system-audit/*,admin/synthetic-journeys/*,admin/sentry-check}`, `instrumentation.ts`, pages `/admin/system-audit`, `/admin/synthetic-journeys`, `/admin/sentry-check`.
- **Purpose:** structured logs, Sentry on production only, durable error events, a screenshot of what the employee saw on a block or crash (private bucket, 5-minute signed URLs, every view audited), the daily System Audit message, synthetic journeys, release-gate-aware readiness (`/api/readyz` answers booleans only), liveness (`/api/healthz` revision only).
- **Business rules:** `.claude/rules/platform-observability.md` (22 rules), `platform-system-audit.md` (all locked items respected: board starts 23 Oct 2026 16:22 Cairo, unmasked screenshot, one audit row per screenshot view).
- **Current problems:** F-PLT-012. **Audit status:** Audited at route/guard level; detectors and the 11,600-line System Audit library were not read line by line.

#### PLT-08 · Share links, public and token routes
- **Location:** `app/api/share/*` (8), `app/api/public/*` (3), `app/api/integrations/*` (6), `app/api/email/unsubscribe/[token]`, `app/api/email-signature/[token]`, `app/api/sato-email/media/[token]`, `src/lib/share-links/*`, `src/lib/share/*`, pages `app/share/*`, `app/join/[token]`.
- **Purpose:** unauthenticated-by-design doors: Google-Sheet feeds (256-bit random token, per-link revoke, dead-token polling counter that only updates a row that exists), direct-order live view (two rate limits, optional scrypt passcode), territory map, joiner form (signed token, 10/hour limit), careers application (reCAPTCHA + per-address limit, CORS allow-list), CNS line member hashes (bearer plus HMAC key, 503 when unset), telegram connect.
- **Current problems:** F-PLT-001, F-PLT-007, F-PLT-008. **Audit status:** Audited.

#### PLT-09 · Webhooks
- **Location:** `app/api/webhooks/{brevo,resend,sentry,whatsapp}`, `app/api/integrations/{telegram/webhook,ftp-videos}`, `app/api/mcp-source/authorize`, `app/api/admin/synthetic-journeys/ingest`, `app/api/attendance/raw-punches`.
- **Verification found:** Resend (HMAC signature, up to four account secrets, `timingSafeEqual` in `resend-webhook-events.ts`); Sentry (HMAC-SHA256 of raw body, `sentry-alert-webhook.ts`); WhatsApp (`x-hub-signature-256` plus handshake verify token, `whatsapp-webhook-events.ts`); Brevo (Bearer secret only; `?token=` refused, `brevo-webhook-events.ts`); Telegram (`x-telegram-bot-api-secret-token`, constant-time, 500 if unset outside development, `webhook/route.ts:33-46`); FTP videos, MCP source, synthetic ingest and raw punches (`requiredTokenAuthorized`, 500 when unset, never a dev bypass). **Audit status:** Audited. No defect.

#### PLT-10 · Imports, uploads and exports
- **Location:** `src/lib/imports/` (employee import pipeline, 16 files, ~4,400 lines), `src/lib/uploads/{spreadsheets,exceljs-rows,private-file-cache}.ts`, `src/lib/export/table-workbook.ts`, `app/api/{imports,exports}/*`, `src/lib/http/*`.
- **Purpose:** spreadsheet validation (4 MB inline, 20 MB via Storage; extension or MIME), employee import dry-run/confirm/fix-list, generic table workbook export (any signed-in user posts columns/rows; row cap, body cap, rate limit; strings written as text cells).
- **Current problems:** F-PLT-006. **Audit status:** Partial (76 `formData()` routes surveyed by pattern, 12 read).

#### PLT-11 · AI door
- **Location:** `src/lib/ai/{openai-client,anthropic-fallback,groq-transcription,parse-ai-json,provider-hosts}.ts` (1,772 lines), `tests/ai-one-door.test.ts`.
- **Purpose:** one shared call (`createOpenAiResponseText`) with fail-over to two Anthropic accounts on quota or auth failure; speech through Groq; out-of-credit alarm per account; `hasAiApiKey()` is the availability test. No module posts to a provider itself (locked rule, test-pinned). **Audit status:** Audited at rule level (`.claude/rules/platform.md`); code read for structure only. No finding.

#### PLT-12 · Supabase client layer and service-role use
- **Location:** `src/lib/supabase/{server,rls-server,paginated,row-cap-watch,search-filter,errors}.ts`.
- **Facts:** `getSupabaseAdmin()` caches one service-role client per URL+key (`server.ts:308-322`; a custom timeout builds a fresh client each call); `getSupabaseUserClient()` builds a fresh anon client; `getSupabaseRlsClient()` hydrates a per-request user session from cookies (`rls-server.ts:11-36`). Call sites by Grep count: **2,671** `getSupabaseAdmin(` against **7** `getSupabaseUserClient(`/RLS-client sites (5 in `outstation`, `payroll`, `dashboard`, `early-birds` components, 2 in the wrappers). Top folders: phoenix-crm 409, sales 273, crm 135, direct-orders 130, marketing-requests 116, notifications 106, automated-payroll 77, vacation 76, outstation 73, auth 67, deductions 66, probation 61, attendance 53; `app/api` itself 36. **Current problems:** F-PLT-003. **Audit status:** Audited by count.

#### PLT-13 · Platform administration APIs and pages
- **Location:** 48 platform handlers under `app/api/admin/` (users 5, permissions 1, module-locks 1, seat-view 2, system-audit 8, system-cleanup 2, data-backup 4, synthetic-journeys 4, sentry-check 1, logs 1, workflow-control 7, workflow-registry 2, test-accounts 2, activity 4, scope-visibility 1, profile 1, notification-confidence 4 counted with notifications below is handed off); pages under `app/(admin)/admin/`: access, access-communication, activity-control, data-backup, logs, module-locks, scope-visibility, sentry-check, synthetic-journeys, system-audit (+ redirect stubs data-health, error-monitor, monitoring, system-issues), system-cleanup, test-accounts, view-as-seat, workflow-control, dev-preview, admin-tools, needs-you.
- **Access:** every page in this list performs a server check (`resolveAccessContextFromPage` then `canAccess`/`assert*`/`canAccessSystemAdministratorWorkspace`); the data-reset is switched off by a constant (locked rule, `RESET_SWITCHED_OFF_REASON`); system cleanup requires Super Admin and `system_cleanup:delete` (`system-cleanup.ts:287-295`). **Audit status:** Audited at guard level.

---


### Navigation, shell and action hubs — `modules/navigation-shell.md`

#### NAV-01 — Navigation config

- **Location:** `src/config/system-navigation.ts` (5,904 lines)
- **Role in the system:** Three seed arrays, 21 hub arrays, `promoteHubRows`, `navigationHomePathByMode`
- **Full record:** see `modules/navigation-shell.md`, sections A to E.

#### NAV-02 — Gating and active path

- **Location:** `src/lib/navigation/active-path.ts`, `shell-mode.ts`
- **Role in the system:** `navigationItemVisible`, `getSections`, `dedupeSectionsByHref`, `labelByRole`, shell mode
- **Full record:** see `modules/navigation-shell.md`, sections A to E.

#### NAV-03 — Domain layer

- **Location:** `src/config/sidebar-domains.ts` (373 lines)
- **Role in the system:** 12 domains over 66 admin sections
- **Full record:** see `modules/navigation-shell.md`, sections A to E.

#### NAV-04 — Admin shell

- **Location:** `app/(admin)/layout.tsx`, `sidebar.tsx`, AppShell
- **Role in the system:** Rail, search, command palette, favourites, personal layout
- **Full record:** see `modules/navigation-shell.md`, sections A to E.

#### NAV-05 — Portal shell

- **Location:** `app/employee-portals/layout.tsx`, `employee-portal-layout.tsx`, `src/lib/employee-portal/navigation.ts`, `portal-chrome.ts`, `employee-portal-nav-registry.ts`
- **Role in the system:** Own sidebar, own command bar, breadcrumbs, bottom bar
- **Full record:** see `modules/navigation-shell.md`, sections A to E.

#### NAV-06 — HR shell

- **Location:** `proxy.ts` `/hr/*` rewrite, `hrNavigationSectionSeeds`
- **Role in the system:** Third rail over the same pages
- **Full record:** see `modules/navigation-shell.md`, sections A to E.

#### NAV-07 — Landing

- **Location:** `src/lib/auth/landing.ts`, `app/page.tsx`, `app/overview/page.tsx`, `portal-shell-roles.ts`, `portal-twins.ts`
- **Role in the system:** Where each role lands, portal twin redirects
- **Full record:** see `modules/navigation-shell.md`, sections A to E.

#### NAV-08 — Badges

- **Location:** `nav-badge.tsx`, `/api/approvals/badge-counts`, `loadBadgeCounts`
- **Role in the system:** 11 badge keys
- **Full record:** see `modules/navigation-shell.md`, sections A to E.

#### NAV-09 — Approvals hub

- **Location:** `src/lib/approvals-hub/`, `/admin/approvals/*`
- **Role in the system:** Leave, excuse, plan inboxes, Stuck Approvals
- **Full record:** see `modules/navigation-shell.md`, sections A to E.

#### NAV-10 — Action centre

- **Location:** `src/lib/action-center/`, `/admin/approvals-hub`
- **Role in the system:** Residual "Other Approvals", My Requests, History
- **Full record:** see `modules/navigation-shell.md`, sections A to E.

#### NAV-11 — Needs You

- **Location:** `src/lib/needs-you/sources.ts` (26 adapters, line 1360)
- **Role in the system:** Super Admin board
- **Full record:** see `modules/navigation-shell.md`, sections A to E.

#### NAV-12 — Workflow Control and registry

- **Location:** `src/lib/workflow-control/definitions.ts` (1,199 lines), `workflow_registry_modules`
- **Role in the system:** Read-only map plus DB-governed transitions
- **Full record:** see `modules/navigation-shell.md`, sections A to E.

#### NAV-13 — Notification bell

- **Location:** `in-app-notifications-bell.tsx`, `/api/notifications/in-app`
- **Role in the system:** Topbar bell
- **Full record:** see `modules/navigation-shell.md`, sections A to E.


### People and HR — `modules/people-hr.md`

#### HR-01 — Employee master and directory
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

#### HR-02 — Lifecycle workflow registry glue
- **Location:** `src/lib/employee-lifecycle/workflow.ts` (90 lines).
- **Purpose:** maps resignation, probation and contract statuses to workflow-registry keys and asserts a transition is allowed (`assertWorkflowRegistryRuntimeTransition`).
- **Users:** system. **Features:** status-to-key mapping only. **Database:** workflow registry tables (owned by the platform cluster). **Connected:** HR-07, HR-11, HR-13.
- **Rules / navigation / access:** none of its own. **Problems:** none found. **Status:** Audited. **Evidence:** `workflow.ts:1-90`.

#### HR-03 — Employee 360
- **Location:** `src/lib/employee-360/` (21 files, 6.7k), `src/components/employee-360/`, `app/(admin)/employee-360/` (+ `[hrId]`), `app/employee-portals/employee-360/` (index and `[hrId]`, 424-line page).
- **Purpose:** one role-tailored report per field-force person (sales, double visits, expenses, coaching, team health).
- **Users:** every manager rung up to CEO and Super Admin; HR Operations and Training Manager see records without another person's incentive/device money (`canViewPersonMoney`).
- **Features:** searchable card list with manager-subtree filter, per-role report, re-hire carries earlier field work (not sales), "No data" rather than zero.
- **Database:** `employees`, `app_auth_users`, `coaching_reports(_summary)`, `coaching_score_items`, `deductions_candidates`, `outstation_expense*`, `phoenix_crm_plans`, `pm_product_assignments`, `source_of_sales_products`, view `au_v_employee_seat_drift`, `au_v_line_area_map`.
- **API:** no API group; server-rendered pages calling domain functions. **Connected:** sales closing, CRM, outstation, coaching, org.
- **Rules:** `.claude/rules/employee-360.md`. **Navigation:** admin rail and portal rail. **Access:** `guardSeatPage` plus `resolveEmployee360VisibleRows` (scope by role and tree).
- **Problems:** F-HR-016 (file size). **Status:** Partial — list page and access read; `deep-service.ts` figures not re-derived. **Evidence:** `app/(admin)/employee-360/page.tsx:1-60`.

#### HR-04 — HR command centre, hub and HR landing logic
- **Location:** `src/lib/hr/` (7 files, 5.5k: `command-center.ts` 1,767; `job-workbook.ts` 989; `today-tasks.ts` 945; `talent-acquisition-logic.ts` 884), `src/components/hr/`, `app/(admin)/admin/hr-command-center/`, `app/(admin)/admin/people-management/`.
- **Purpose:** the HR seats' landing pages, task list, on-vacation-today strip, conversion boards, job workbooks.
- **Users:** HR Operations, Talent Acquisition, Super Admin. **Database:** reads many (employees, vacation, probation, recruitment). **Rules:** employees.md (owner-locked landing page design, drawers expanded for the office coordinator).
- **Navigation:** hub card; the hub page itself has no umbrella permission and relies on per-card filtering (`people-management/page.tsx:25-29` comment). **Problems:** F-HR-016, F-HR-020. **Status:** Partial.

#### HR-05 — HR Reminders
- **Location:** `src/lib/hr-reminders/` (6 files, 1.2k), `src/components/hr-reminders/`, `app/(admin)/hr-reminders/`, `app/api/hr-reminders/` (3 routes).
- **Purpose:** the HR team's shared notes — private, shared with named people or whole team; HR Manager reads all, only author edits; comments.
- **Database:** `hr_reminders`, `hr_reminder_comments` (service-role only, so the service is the boundary; foreign-note requests answer 404). **Access:** `hr_reminders` resource. **Rules:** employees.md. **Problems:** none found. **Status:** Audited (routes and service header). **Evidence:** `service.ts:1-12`.

#### HR-06 — HR Daily and Weekly Reports (`hr-ops-reports`)
- **Location:** `src/lib/hr-ops-reports/` (17 files, 3.9k), `src/components/hr-ops-reports/`, `app/(admin)/hr-reports/`, `app/api/hr-ops-reports/` (7 routes).
- **Purpose:** an office specialist builds a daily/weekly report of field and office absences; she confirms/rejects/recommends days; the HR Manager decides; a decision feeds deductions.
- **Database:** `hr_ops_report_lines`, `deductions_candidates`, RPC `phx_hr_ops_bridge_digest_day`, unique index `hr_ops_report_lines_one_approved_day`. **Access:** `hr_ops_reports` read/approve. **Rules:** employees.md (degraded builds cannot be submitted; actor columns via `hrIdForStorage`).
- **Connected:** HR-18 attendance digest, deductions, HR-24 private calendar. **Problems:** F-HR-008. **Status:** Partial.

#### HR-07 — Resignations and exit
- **Location:** `src/lib/resignations/` (7 files, 3.7k; `service.ts` 2,536), `src/components/resignations/`, `app/(admin)/resignations/`, `app/employee-portals/resignations/`, `app/api/resignations/` (5 routes), `app/api/employees/[hrId]/{resign,decline-offer}`.
- **Purpose:** record, review and complete an exit; open the replacement vacancy; vacate the seat; switch off access on the effective date; cancel or reject restores the person.
- **Users:** HR/Talent Acquisition (create), Super Admin (decide), CEO (read), employee (own).
- **Features:** submit, mark review, approve, reject, cancel, reopen, complete, change dates, SLA reminders, history export, CRM-work-after-last-day warning, declined-offer shortcut, payroll resignation candidates.
- **Database:** `employee_resignations`, `payroll_resignation_candidates`, `position_vacancies`, `employees`, `app_auth_users`, `user_access_profiles`, `audit_logs`; RPCs `phx_resign_employee_and_open_vacancy`, `phx_decline_offer_and_open_vacancy`, `phx_restore_employee_after_cancelled_resignation`, `phx_vacate_au_seats_for_employee`.
- **Rules:** employees.md (seat vacated on last working day + 1; cancel gives the job back; line move is a transfer; no clearance checklist).
- **Access:** `resignations` create/read/update/export with per-record `canSeeEmployee` inside the workflow. **Problems:** F-HR-003, F-HR-004, F-HR-020. **Status:** Audited.
- **Evidence:** `service.ts:2247-2470`, `app/api/employees/[hrId]/resign/route.ts:57-87`.

#### HR-08 — Retention register
- **Location:** `src/lib/retention/` (2 files, 0.7k), `src/components/retention/`, `app/(admin)/retention/`, `app/api/retention/` (1 route: GET, POST, PATCH).
- **Purpose:** confidential stay discussions and exit interviews with themes and a roll-up. **Users:** Super Admin (all), CEO (read/export).
- **Database:** `hr_retention_conversations`, `hr_retention_conversation_themes`, `hr_retention_themes`. **Access:** `retention` resource. **Problems:** F-HR-011, F-HR-015. **Status:** Audited.

#### HR-09 — Retention risk (silence detector)
- **Location:** `src/lib/retention-risk/` (8 files, 1.4k), `src/components/admin/retention-risk-band.tsx`, crons `retention-risk-sweep`, `retention-risk-pre-payroll`.
- **Purpose:** computed signal "rep silent for 3+ working days" from CRM visits, Phoenix CRM work and approved leave; notifies managers. Distinct from HR-08 (people notes) and HR-10 (deadlines).
- **Database:** `v2_vacation_requests`, CRM visits mirror, Phoenix CRM evidence; no own tables seen. **Rules:** employees.md (CRM work counts as activity). **Problems:** none found. **Status:** Partial.

#### HR-10 — Lifecycle risk (contract and probation deadlines)
- **Location:** `src/lib/lifecycle-risk/metrics.ts` (211 lines). **Purpose:** pure windows/alerts for contract anniversaries and probation ends feeding dashboards (HR, CEO, admin, needs-you).
- **Problems:** F-HR-023 (own Cairo-day helper pattern lives beside it). **Status:** Audited.

#### HR-11 — Probation (cases, evaluations, intelligence, tracker)
- **Location:** `src/lib/probation/` (39 files, 8.2k; `service.ts` 1,774; `intelligence/` 33 files), `src/components/probation/`, `app/(admin)/probation/` (+ `analytics`, `dashboard`, `cases/[caseId]`), `app/(admin)/admin/{ceo-probation,probation-settings,probation-tools}`, `app/employee-portals/probation/` (+ `feedback/[dvDayId]`), `app/api/probation/` (18 routes), cron `probation-milestones`.
- **Purpose:** 90-day probation for Medical Representatives: reminders, double-visit feedback tasks, structured assessments (HR, SFE, managers), scorecards, consolidated report, decision (pass / terminate) with side effects.
- **Users:** HR, Super Admin, CEO decision dashboard, line managers, the rep (feedback), evaluators.
- **Database:** `probation_cases`, `probation_assessments`, `probation_dv_days`, `probation_dv_visits`, `probation_feedback(_versions)`, `probation_development_actions`, `probation_config`, `probation_dv_ingest_issues`, `probation_provisioning_failures`, legacy `employee_probation`, `probation_evaluations`, `probation_history`, `notification_events/deliveries`, `deductions_decisions`.
- **Rules:** `.claude/rules/probation.md` (Day 30/60/75 emails go to the Super Admin alone; sales are the territory figure; overdue decision stays on tracker).
- **Problems:** F-HR-005, F-HR-006, F-HR-024. **Status:** Audited (service decision path and provisioning); scoring math not re-derived.
- **Evidence:** `service.ts:1662-1774`; `intelligence/decision.ts:172-238`; `provisioning.ts:1-60`; `intelligence/cases.ts:310`.

#### HR-12 — Milestones (birthdays, anniversaries, cards)
- **Location:** `src/lib/milestones/` (10 files, 4.4k), `src/components/milestones/` (`milestones-workspace.tsx` 1,979), `app/(admin)/milestones/`, `app/employee-portals/milestones/`, `app/api/milestones/` (7 routes), job `runMilestoneDueNotices` in the daily route.
- **Purpose:** who is due a milestone, printable card with an editor (admin) and a rep self-service card editor (portal copy), print marks.
- **Database:** `milestone_card_prints`, `milestone_notice_marks`; reads employees. **Access:** `milestones` read/export (print is Super Admin only). **Rules:** probation.md (the rep's editor deliberately copies the admin geometry). **Problems:** none found. **Status:** Partial.

#### HR-13 — Contracts (renewal)
- **Location:** `src/lib/contracts/` (7 files, 1.3k), `src/components/contracts/`, `app/(admin)/contracts/` (+ `recommend/[hrId]`), `app/employee-portals/contracts/`, `app/api/contracts/` (2 routes), `app/api/notifications/contract-renewals`.
- **Purpose:** annual contract renewal requests, manager recommendation, HR/Super Admin decision, reminder candidates.
- **Database:** `contract_renewal_requests`, `employee_contracts`, `employees`; RPCs `phx_create_contract_renewal_request`, `phx_apply_contract_renewal_workflow`. **Rules:** employees.md note that contract dates are unused company-wide; anniversary math keys off the recorded renewal date. **Problems:** F-HR-023. **Status:** Partial.

#### HR-14 — Organogram and org helpers
- **Location:** `src/lib/org/` (7 files, 1.0k), `src/lib/reports/organogram*.ts` (the report builders, shared with the reports cluster), `src/components/organogram/` (`org-chart.tsx` 1,652), `app/(admin)/organogram/`, `app/(admin)/workspace/organogram/` (retired redirect), `app/employee-portals/organogram/`.
- **Purpose:** the chart of seats (EU/AU seat model), vacancy rows, "view as of month", manager filter, audience/WhatsApp contact, XLSX.
- **Database:** `au_v_org_tree`, `au_v_employee_seat_drift`, `au_v_regions`, `au_f_org_tree_as_of(date)`. **Rules:** `.claude/rules/org.md` (EU organogram is the source of truth; Cairo Pedia is empty on purpose; sales-only seats off the chart).
- **Problems:** F-HR-017. **Status:** Audited at module level (chart internals not read). **Evidence:** `app/(admin)/workspace/organogram/page.tsx:1-26`.

#### HR-15 — Workforce seat logic, classification and HR-id helpers
- **Location:** `src/lib/workforce/` (4 files, 0.7k), `src/lib/workforce-classification.ts` (838), `src/lib/hr-id.ts` (87), `src/lib/employees/hr-id-helper.ts`.
- **Purpose:** pure seat-key/continuity and hierarchy rules (29 importers for `hierarchy-resolver`), node classification (who counts for login, headcount, payroll portal, organogram), canonical HR-id keys with the legacy alias.
- **Layering:** HR-14 reads the AU seat database model; HR-15 is the older TypeScript seat vocabulary used by sales/plans. `docs/area-unification/vacancy-models.md` records the two vacancy models as deliberate. **Problems:** F-HR-009. **Status:** Audited at signature level.

#### HR-16 — Field workforce compliance
- **Location:** `src/lib/field-workforce-compliance/` (14 files, 4.9k), `src/components/field-workforce-compliance/`, `app/(admin)/admin/field-workforce-compliance/` (+ `visits/[hrId]/[date]`), `app/api/admin/field-workforce-compliance/`.
- **Purpose:** monthly matrix of each field person's days (visits, vacation, N = no activity), classifier, recommendations for deduction, head-office attendance panel, archive.
- **Database:** `ireports360_visits` mirror (historical), Phoenix CRM evidence, `v2_vacation_requests`; archive tables via archive.ts. **Rules:** org.md (today is never judged). **Problems:** F-HR-008, F-HR-024. **Status:** Partial.

#### HR-17 — Vacation and leave
- **Location:** `src/lib/vacation/` (31 files, 13.5k; `service.ts` 7,592), `src/components/vacation/`, `app/(admin)/leave-management/` (+ `vacation-control`, `vacation-decision/[id]`, `vacation-report`, `vacation-request`), `app/(admin)/admin/{vacation-report,approvals/vacation,approvals/vacation-day-work,finance-leave-management}`, `app/(admin)/workspace/leave-management/*`, `app/employee-portals/{vacation-request,vacation-report,vacation-control,approvals/vacation,visits/vacation-day-requests}`, `app/api/vacations/` (16), `app/api/vacation/` (2), daily job `runVacationSlaDaily`.
- **Purpose:** request, evidence, multi-step approval, balance, payment split (paid/unpaid), reports, weekly-off policy by job title, holidays (national and company), who-else-is-off, signed email decision links, XLSX audit export.
- **Database:** `v2_vacation_requests` (+ approval steps, events, attachments tables), `attendance_annual_balance_charges`, `attendance_holiday_overrides`, `payroll_copilot_vacation_settlements`, weekly-off policy and holiday tables, RPC `phx_apply_vacation_paid_approval` (advisory lock per employee + status compare).
- **Rules:** `.claude/rules/time-off.md` (recomputed balances, field chain Medical Rep → DM → RM → NSM → HR, HR team has one approval, return for edit, compensatory leave dated, deduction can be taken from annual leave).
- **Access:** `leave` create/read/approve/update/export/delete asserted inside the service (`service.ts:460, 3563, 3657, 5111, 6629, 6911`). **Problems:** F-HR-007, F-HR-010, F-HR-018, F-HR-019. **Status:** Audited (create, decide, permission lines); balance math read only for constants.
- **Evidence:** `service.ts:4636-4780`, `calculations.ts:21-35`.

#### HR-18 — Attendance (fingerprint punches, mapping, policies, reports, weekly digest)
- **Location:** `src/lib/attendance/` (43 files, 12.2k), `src/components/attendance/`, `app/(admin)/attendance/` (analytics, device-user-mapping, disputes, employee-day-report, exceptions, fingerprint-report, holiday-calendar, monthly-summary, policies, weekly-review), `app/employee-portals/attendance/` (+ `digests`), `app/api/attendance/` (25), cron `attendance-weekly-digest`, `local-attendance-agent/`.
- **Purpose:** ingest device punches, map device users to employees, judge days against schedule, plan-office-day and approved leave/excuses, exceptions, weekly digest and review, deduction candidates.
- **Database:** `attendance_raw_punches`, `attendance_device_user_map`, `attendance_device_user_latest_punch`, `attendance_exceptions`, `attendance_policy_groups/rules`, `attendance_digest_*`, `attendance_weekly_digests`, `attendance_settlements`, `deductions_candidates/decisions`, `employee_plan_headers`, `v2_excuse_requests`, `v2_vacation_requests`; RPC `phx_insert_attendance_raw_punches` (batches of 250).
- **Access:** punch ingest by one shared agent token (`requiredTokenAuthorized`, no dev bypass); setup routes `employees:update` plus `assertAttendanceSetupPermission`; day-report decisions Super Admin by role string. **Problems:** F-HR-008, F-HR-013, F-HR-022. **Status:** Audited (ingest route, agent README, permission scan); digest and report maths not re-derived.
- **Evidence:** `app/api/attendance/raw-punches/route.ts:250-392`; `local-attendance-agent/README.md`.

#### HR-19 — Excuses
- **Location:** `src/lib/excuses/` (2 files, 1.3k), `app/(admin)/workspace/excuses`, `app/employee-portals/{excuses,approvals/excuse}`, `app/(admin)/admin/approvals/excuse`, `app/api/excuses/` (4).
- **Purpose:** half-day permission requests by Head Office staff to their direct manager only; DM/RM never decide; SLA job; Super Admin can reassign a stuck approver.
- **Database:** `v2_excuse_requests`. **Access:** inside the service (`employee_profile:read` + eligibility); the two POST routes carry no assertion of their own. **Problems:** none found beyond F-HR-007 (separate request pipeline from leave). **Status:** Audited.

#### HR-20 — Field absence calendar
- **Location:** `src/lib/field-absence/` (5 files, 1.1k), `src/components/field-absence/`, `app/(admin)/admin/field-absence`, `app/employee-portals/field-absence`. **Purpose:** names a field person on a finished working day when no source holds any record; today shown as "so far"; no alert sent.
- **Database:** `au_v_org_tree`, `au_v_seat_occupancy_all`, plus the CRM/leave/punch evidence readers. **Rules:** time-off.md, org.md. **Access:** `field_absence` read. **Problems:** F-HR-008. **Status:** Partial.

#### HR-21 — Early Birds
- **Location:** `src/lib/early-birds/` (18 files, 3.5k), `src/components/early-birds/`, `app/(admin)/admin/early-birds`, `app/employee-portals/{early-birds,approvals/early-bird}`.
- **Purpose:** fortnightly ranking of districts/reps by start-of-day time and consistency; winners, decisions, hall of fame. Uses a rep's first Phoenix CRM visit as the day-start clock.
- **Database:** `early_birds_candidates/decisions/winners/period_snapshots/national_winners`; RPCs `phx_close_early_birds_period`, `phx_decide_early_birds_candidate`. **Status:** Partial; **Problems:** none found. Relationship to HR-18: a separate recognition feature that reads work evidence, not punches (deliberate split).

#### HR-22 — HR calendar
- **Location:** `src/lib/hr-calendar/` (3 files, 0.3k), `src/components/hr-calendar/`, `app/(admin)/hr-calendar/`. **Purpose:** birthdays, work anniversaries and weekly-off view built from employees and milestone periods. **Access:** `hr_calendar` read; print links need `milestones:export`. **Problems:** F-HR-008, F-HR-014. **Status:** Audited.

#### HR-23 — Company calendar
- **Location:** `src/lib/calendar/` (2 files, 0.7k), `app/(admin)/admin/company-calendar`, `app/api/calendar/` (2). **Purpose:** company events with audience scope, merged with leave, plans, holidays. **Database:** `company_calendar_events`, `employee_plan_headers/items`, `v2_vacation_requests`. **Problems:** none found. **Status:** Partial.

#### HR-24 — Private calendar (incl. disputes and review requests)
- **Location:** `src/lib/private-calendar/` (21 files, 6.4k), `src/components/private-calendar/`, `app/(admin)/workspace/private-calendar`, `app/(admin)/admin/{private-calendars,private-calendar-disputes}`, `app/employee-portals/private-calendar`, `app/api/private-calendar/` (7), cron `private-calendar-gap-notice`.
- **Purpose:** one person's month: every source folded onto each day (visits, plans, leave, excuse, trip, interview), no-activity engine, review requests and disputes, weekly gap notice, premium PDF.
- **Database:** `private_calendar_data_disputes`, `private_calendar_dispute_messages`, plus readers of `employee_plan_headers`, `v2_excuse_requests`, `v2_vacation_requests`. **Rules:** `.claude/rules/private-calendar.md`. **Access:** `employee_profile:read` + `attendance:read` in the workspace; company view `deductions:read`; disputes decided by Super Admin only. **Problems:** F-HR-007, F-HR-008. **Status:** Audited (disputes, service gates).
- **Evidence:** `disputes.ts:240-300`, `service.ts:428-443, 652-657`.

#### HR-25 — PV Training Evidence
- **Location:** `src/lib/pv-training/` (3 files, 0.4k), `app/employee-portals/pv-training-evidence`, 30 scanned sheet images under `assets/pv-training-sheets/` (2.2 MB). **Purpose:** the QPPV searches an attendee's name and sees the signed sheet. **Access:** HR id A-3 only (owner-locked, section 8). **Problems:** none found as a defect. **Status:** Audited.

#### HR-26 — Local attendance agent (punch source)
- **Location:** `local-attendance-agent/` (README read only, per the brief). **Purpose:** a Windows service reads the fingerprint device database and posts batches to `/api/attendance/raw-punches`; a separate browser token powers the "Sync Now" button on the mapping page. **Problems:** F-HR-022. **Status:** Partial (README only).


### Recruitment and hiring documents — `modules/recruitment.md`

**RCT-01 — Candidate workspace and pool (ATS core).** Location: `src/lib/recruitment/{candidates,workspace/,candidate-*,applications,selection}.ts`,
`src/components/recruitment/{workspace/,recruitment-workspace.tsx,candidate-*}`, `app/(admin)/recruitment/{page,previous,candidate,candidates}`,
`app/api/recruitment/{candidates,applications,workspace,cv-folders,files}`. Purpose: one table of every applicant, role tabs from the
applicant's own WhatsApp reply, decisions with a 10-second undo, merge, delete, archive after 30 days. Users: HR Manager, Talent
Acquisition (fenced from HR applicants), CEO read-only. Features: see section 3. Database: `ats_candidates`, `ats_candidate_placements`,
`ats_candidate_status_events` (append-only, no FK by design), `ats_files`, `ats_applications`, `ats_candidate_comments`,
`ats_cv_folder_items`, `ats_candidate_manager_folders`; RPCs `ats_workspace_page`, `ats_workspace_counts`, `ats_bulk_set_candidate_status`,
`ats_revert_candidate_status`, `ats_search_candidate_cvs`. API: 39 + 12 + 6 + 4 + 1 handlers. Connected: RCT-02, 03, 05, 10. Shared:
`recruitment-premium.tsx` kit, `fence.ts`. Rules: `recruitment.md` (workspace, fence, undo, archive, table). Navigation: rail section Recruitment.
Access: `requireRecruitmentAccess(…, "candidates", …)` + `assertWorkspaceWorker` + `assertCandidateVisible`; manage list is the Super Admin
alone. Problems: F-RCT-001, 005, 013. Evidence: `app/api/recruitment/candidates/ask-again/route.ts:23-34`, `candidates.ts` (2,406 lines),
`candidate-merge-service.ts:575-625`.

**RCT-02 — Inbound intake (email, WhatsApp bot, careers form, forwarded imports).** Location: `src/lib/recruitment/inbound/` (40 files),
`app/api/{webhooks/whatsapp,public/apply,cron/recruitment-email-intake,cron/inbound-intake}`, `app/api/recruitment/intake`. Purpose: turn a
message or email into a candidate and drive the question flow. Users: system, applicants. Database: `ats_cv_intake_events`,
`ats_whatsapp_classification_sessions`, `ats_whatsapp_screening_questions`, `ats_whatsapp_auto_replies`, `ats_whatsapp_question_prompts`,
`ats_whatsapp_template_sends`, `ats_recruitment_settings`; RPCs `ats_merge_screening_answer`, `ats_set_answer_mark`. External: Meta
WhatsApp Cloud API, IMAP mailboxes, reCAPTCHA, the shared AI door. Rules: `recruitment-inbound.md`. Navigation: none (system) plus
Intake Health and Screening Questions pages. Access: webhook = HMAC `x-hub-signature-256` (`whatsapp-webhook-events.ts:17-24`); apply = reCAPTCHA
(fail closed) + 10 per hour per address (`public/apply/route.ts:93-124`); cron = `assertCronAuthorized`. Problems: F-RCT-007, 012. Evidence as cited.

**RCT-03 — CV reading (`cv/`, `cv-extraction`, `cv-ocr`, `rule-extraction/`).** Text layer in a worker thread (384 MB heap, 30 s), free
OCR with a 60 s deadline (tesseract, no network), a rule pass (`rule-extraction/`), then the model read through `createOpenAiResponseText`
(`cv-extraction.ts:29,887,930`). Without a key the read ends as "unconfigured" and the OCR/rule results remain (`cv-extraction.ts:756,887`).
Public-form model reads capped at 100 a day (`inbound/public-apply-ai-budget.ts:19`). Database: `ats_candidate_cv_extractions`. Rules:
`recruitment-cv-reading.md`. Problems: none found beyond F-RCT-001 (cv-extraction.ts 1,290 lines).

**RCT-04 — Screening and hiring-manager folders.** `screening-workspace.ts` (941 lines), `manager-*`, `app/api/recruitment/hiring-manager/*` (15),
`district-returns`, `manager-engagement`. A person sends a CV to a manager; 45-day return, hourly in-app reminders, call-claim gate on
downloads. Users: HR, DM/RSM/NSM. Database: `ats_candidate_manager_sends`, `ats_candidate_district_returns`, `ats_candidate_call_actions`,
`ats_candidate_views`. Rules: `recruitment.md` (manager hold, call claims, shelves). Problems: none found (read the file route's
call-claim gate only).

**RCT-05 — Interview calendar.** `interview-calendar*.ts` (3,372-line core + ics, export, links, week, zoom-extras), 41 handlers,
`app/share/interview-calendar/[token]`, `app/api/recruitment/interview-calendar/ics/[token]`. Database: `ats_interview_bookings`, `_sessions`,
`_requests`, `_request_items`, `_invitations`, `_scorecards`, `_zoom_polls`, `_poll_sets`, `_zoom_insights`, `_booking_changes`,
`_booking_comments`, `ats_interview_calendar_links`. External: Zoom, email, WhatsApp invitations. Rules: `recruitment-interviews.md`.
Access: domain `requireCalendarAccess` through `interviewCalendarCaller` (not in the route files); calendar owner, editors, viewers, link
guests, per-booking shares. Problems: F-RCT-001, 003, 004, 009, 014.

**RCT-06 — Medical Rep hiring workflow (8 Nov 2026).** `mr-hiring/` (17 files), 7 handlers, `app/(admin)/recruitment/mr-hiring`. Derived
stage, 1st interview area/line confirmation, DSM feedback, proposed salary redacted server-side. Database: `ats_mr_*` fact tables
(`mr-hiring/facts-db.ts`, 14 calls). Rules: `recruitment-mr-hiring.md`. Problems: F-RCT-011 (permission checks sit in the domain, not the route).

**RCT-07 — Requisitions, seats and vacancies.** `requisitions.ts`, `requisition-autopilot.ts`, `requisition-match.ts`, `vacancy-*`, 4 handlers,
hourly cron. Two vacancy models: `position_vacancies` (what is being recruited) and `au.*` seats (who sits where) — see section 6 and 7.
Rules: `recruitment.md` (autopilot). Problems: F-RCT-015.

**RCT-08 — Job posts and careers publishing.** `job-posts/` (service, render, templates 1,073 lines, website, website-cards), 5 + 3 handlers.
Picture rendered through shared Chromium (`job-posts/render.ts:21`); publish is a Super Admin press. Rules: `recruitment-job-posts.md`.

**RCT-09 — WhatsApp inbox, templates and applicant archive.** `whatsapp-inbox/` (11 files), `whatsapp-templates/`, 9 + 3 + 2 handlers,
`app/(admin)/recruitment/{whatsapp-inbox,whatsapp-replies,whatsapp-applicants,whatsapp-templates}`, `app/whatsapp-connect`,
`app/api/whatsapp/embedded-signup/exchange`. Database: `whatsapp_inbox_*` tables, RPCs `whatsapp_inbox_waiting_chats`,
`whatsapp_inbox_link_chats_by_phone`, `whatsapp_inbox_apply_status`; `ats_whatsapp_cv_archive(_files)`. Access: the exchange route is
unauthenticated by design and rate limited per address (`exchange/route.ts:40-60`).

**RCT-10 — Offers and the joining form.** `offers/` (48 files, `service.ts` 1,297, `render.ts` 1,036), 16 handlers,
`app/join/[token]`, `app/api/public/offer-acceptance/[token]`, `src/components/offers` (offer-composer 2,307, joining-form-page 1,511).
Five designs (four frozen), `offer_templates` rows, approval before send, SMTP sender lock. Token: HMAC-SHA256, constant-time compare,
expiry from the start date plus 14 days or 60 days fallback (`offers/accept-token.ts:30-69`). Database: `offers`, `offer_acceptances`,
`offer_templates`, `offer_job_titles`, `employees`, `position_vacancies`. Rules: `recruitment-offers.md`. Problems: F-RCT-002, 008, 010.

**RCT-11 — Hiring pack (HR papers, contract, forms).** `hiring-pack/` (88 files, `service.ts` 1,713), 14 handlers, pages
`(admin)/hiring-pack`; components hiring-pack-manager 3,223 and paper-editor 3,116 lines. Contract text kept in four versions
(`contract-text-v1…v4`); government forms printed as issued. Database: `employee_hiring_profile`, `employee_offboarding_profile`,
`employee_documents`. Access: `employee_documents` permission or the printable-paper seats (`assertMaySaveEmployeeFacts`,
`hiring-pack/[hrId]/facts/route.ts:55-57`). Rules: `hiring-documents.md`. Problems: F-RCT-001, 006.

**RCT-12 — Hiring documents (scans and filing).** `hiring-documents/` (17 files), 8 handlers. Uploads allow-listed to JPEG/PNG/WEBP/PDF, 15 MB
(`hiring-documents/file-storage.ts:17-24,78`); scans normalised to JPEG by sharp (`document-scan.ts:64`). Problems: F-RCT-012.

**RCT-13 — Business cards.** `business-cards/`, 2 handlers, `admin/business-card-requests`; pdf-lib composes a stored template, dates fixed so
the same card prints identically (`render-pdf.ts:74`). Storage uses `hrIdForStorage` (rule in `hiring-documents.md`).

**RCT-14 — Email signature.** `email-signature/` (5 files), 1 public handler `api/email-signature/[token]/signature.png`. Sealed token carries the
HR id (`signature-token.ts:8-43`). Problems: F-RCT-016.

**RCT-15 — Spotlight.** `spotlight/` (15 files), 7 handlers, pages `(admin)/spotlight`, portal spotlight; PDF sheet and award cheques through
shared Chromium (`spotlight/pdf.ts:94`). Fills are an owner-approved exemption. Audit status: Partial (read PDF entry points only).

**RCT-16 — Shared document engines (`pdf/`, `export/`).** `pdf/chromium.ts` (292 lines: binary location, driver load, slot limiter),
`export/` (12 files: workbook styling, CSV safety). See F-RCT-002 and section 7.

**RCT-17 — New hire accounts and mailboxes.** `new-hire-accounts/` (service 214, rules 145), 1 handler, `admin/field-crm/new-hire-accounts`.
Super Admin and SFE Manager only (`service.ts:55-60`); the joining form calls `provisionNewHireAccess` and
`openAndAnnounceNewHireMailboxes`.

**RCT-18 — Mailbox monitor.** `mailbox-monitor/` (6 files), `admin/mailbox-monitor`; IMAP with 20 s socket timeout, logout in `finally`
(`imap-client.ts:34-56`).

**RCT-19 — Zoom client.** `zoom/meetings.ts` (475 lines): server-to-server token cached per process, create/update/delete meeting, polls,
insights. Problems: F-RCT-003.

**RCT-20 — Recruitment crons.** The 11 listed above; all route through `assertCronAuthorized` (checked on the email-intake route); the email
intake cron also hosts the daily CV digest and the WhatsApp health check by design (`recruitment-email-intake/route.ts` header).


### Payroll and money — `modules/payroll-money.md`

#### PAY-01 · Automated Payroll (monthly run, Part 1 and Part 2, publish)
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

#### PAY-02 · Batch payroll, payslips and statutory exports (legacy upload engine)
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

#### PAY-03 · Payroll Copilot
- **Location:** `src/lib/payroll/copilot/`, `src/components/payroll/copilot/` (`payroll-copilot-workbench.tsx` 1,350), `app/(admin)/admin/payroll-copilot` and `/insurance-wages`, `app/api/payroll/copilot/**` (9 handlers).
- **Purpose:** AI-assisted assembly of a payroll sheet that feeds the batch workflow. **Users:** CEO and Super Admin (`src/lib/payroll/copilot/access.ts:17-22`).
- **Connected modules:** PAY-01 (mutually exclusive per month, `run-service.ts:537-564`, fails closed).
- **Current problems:** none separate. **Audit status:** Partial (guards and exclusion read; engine not traced). **Evidence:** `app/api/payroll/copilot/start/route.ts:17-42`, `.../[runId]/actions/route.ts:84-101`.

#### PAY-04 · Deductions module (candidates, decisions, publication, portal ledger)
- **Location:** `src/lib/deductions/` (46 files, 15,251 lines; `service.ts` 1,947, `connectors/crm.ts` 1,120, `connectors/vacation.ts` 813, `portal.ts` 663, `collect.ts`, `cycle.ts`, `proven-worked-days.ts`, `dispute-open.ts`); `app/(admin)/admin/deductions`; `app/api/admin/deductions/**` (19), `app/api/deductions/**` (3); `src/components/deductions/` (171 lines).
- **Purpose:** sole place where a deduction is detected, decided, released and shown to the employee.
- **Primary users:** Super Admin decides (`src/lib/deductions/permissions.ts:8-16`); Finance Manager reads Daily Deductions only; employees read and dispute their own ledger.
- **Main features:** collect by connector (fingerprint, CRM, no-record, vacation, holiday bridge, half day, manual, final settlement); decide (Approved for Payroll, Do Not Take Action, Pending, follow-up); applied days and amount; leave-balance charge; per-line push and withdraw; month publish; master export; employee and company summaries; comments with pictures.
- **Database dependencies:** `deductions_candidates` (guard trigger on locked rows), `deductions_decisions` (upsert, one row per candidate), `deductions_publications`, `deductions_publication_lines` (partial unique index on active candidate, migration `20260922021403`), `deductions_audit` (append-only), `deductions_comments`, `audit_logs`; payroll bridge `src/lib/automated-payroll/deductions-source.ts`.
- **Business rules:** `payroll.md` and `payroll-disputes.md` (about 30 rules). Docs: `docs/deductions-two-cycles.md`, `docs/approved-deductions-that-never-reached-the-sheet.md`.
- **Access restrictions:** `deductions` read, create, approve, export by `assertPermission` plus `resolveAccessContext` from `src/lib/deductions/http.ts`; decisions re-gated in the service to Super Admin (`service.ts:1756`).
- **Current problems:** F-PAY-003, F-PAY-004, F-PAY-006, F-PAY-012. **Audit status:** Audited (decision write, audit, locks); connectors sampled by size and rules only.
- **Evidence:** `service.ts:325-375, 1732-1947`.

#### PAY-05 · Daily Deductions
- **Location:** `src/lib/daily-deductions/` (15 files, 1,981 lines), `app/(admin)/admin/daily-deductions`, `app/api/admin/daily-deductions/**` (6). **Purpose:** day-by-day running tally, released one line at a time, with an employee email carrying amount, reason and days.
- **Database:** `daily_deductions_publications`, `daily_deductions_lines`; RPCs `phx_release_daily_deduction_lines`, `phx_withdraw_daily_deduction_line`, `phx_publish_daily_deductions` (migration `20261012132430`), all `security definer`, service-role only, serialised by `pg_advisory_xact_lock(hashtext('daily_deductions_snapshot'))` (lines 92, 208, 302).
- **Access restrictions:** `deductions` read, create, approve plus Super Admin inside the service. **Current problems:** F-PAY-010. **Audit status:** Audited.

#### PAY-06 · Dispute Center (deduction, calendar and weekly-review disputes)
- **Location:** `src/lib/dispute-center/` (21 files, 4,352 lines; `deduction.ts` 903, `digest.ts` 691, `calendar.ts` 425, `assist.ts`, `refunds.ts`, `charge.ts`); `src/components/disputes/` (4 files); `app/(admin)/admin/disputes`, `app/employee-portals/disputes`, `app/(admin)/admin/private-calendar-disputes`; `app/api/dispute-center/**` (7), `app/api/deductions/{comments,disputes}` (3).
- **Purpose:** one place to dispute and decide; three outcomes (accept, reject, reduce); refunds for paid months become Other additions recommendations.
- **Primary users:** employees dispute and reply; Super Admin decides, reopens and reads the case briefing.
- **Database dependencies:** `deductions_candidates`, `deductions_decisions`, `deductions_publication_lines`, `dispute_refunds` (one live refund per case), dispute case events and attachments (private bucket), `audit_logs`.
- **Business rules:** `payroll-disputes.md`. Decide gate: `deduction.ts:534` (Super Admin only), one decision per reopen `:544`.
- **Current problems:** F-PAY-005, F-PAY-004. **Audit status:** Audited for the deduction kind; calendar and digest kinds read at the guard level only.
- **Evidence:** `deduction.ts:511-805`, `app/api/dispute-center/cases/[kind]/[ref]/decide/route.ts:20-61`.

#### PAY-07 · Incentives (portal Incentive tab)
- **Location:** `src/lib/incentives/` (7 files, 898 lines: `scheme-2026.ts` locked, `pedia-split.ts`, `semester.ts`, `closing-semester-achievement.ts`, `pedia-policy-examples.ts`); `app/employee-portals/incentive`, `app/(admin)/workspace/incentive`; no API route.
- **Purpose:** show each eligible person their semester achievement and computed payout; managers are graded on the published closing. **Users:** medical reps, district, regional and national managers, GPM (Marketing Manager hidden by rule).
- **Database dependencies:** none of its own (no `.from(` in the folder). Inputs come from the portal sales data and `loadPublishedClosingRowsForViewer`.
- **Access restrictions:** `assertPermission(access, "incentive", "read")` on the page (`app/employee-portals/incentive/page.tsx`); the key is lockable.
- **Current problems:** F-PAY-007, F-PAY-008. **Audit status:** Audited at the data-flow level; the curve is locked and not assessed.

#### PAY-08 · Outstation and expenses
- **Location:** `src/lib/outstation/` (102 files across lib and components, 27,809 lines; `service.ts` 7,842, `expenses.ts` 1,806, `expense-import.ts` 904, `chained-journey.ts` 831, `expense-command.ts` 564); `src/components/outstation/` (78 files, 24,264 lines); admin pages `outstation-expenses`, `outstation/{expense-approvals,expense-command,expenses,expenses/dashboard,heatmaps,policy,requests}`; portal pages `submit-expense`, `team-expenses`, `expenses`, `expense-submissions`, `expense-dashboard`, `outstation-review/[id]`, `app/employee/outstation/new`, `app/(admin)/workspace/{submit-expense,expense-dashboard}`; API `app/api/outstation/**` (25) and `app/api/admin/outstation/**` (28); cron `expense-claims-refresh`.
- **Purpose:** claim submission with evidence, HR approval, release into the payroll expenses step.
- **Primary users:** field employees submit; Super Admin decides; CEO reads; managers read their scope.
- **Main features:** submit (fuel, ticket, no ticket), photos, ticket scan, journey stops, departure photo, extra ticket and missing ticket, offline sync; admin approve, reject, adjust, add missed stop, bulk approve and reject; duplicate hold and duplicate-trip refusal; xlsx import and export; heatmaps; policy; manager expenses; expense-against-payslip reconciliation tab (read only).
- **Database dependencies:** `outstation_expense_requests`, `outstation_expenses` (payroll ledger), `expense_claims` (RLS mirror, rebuilt by cron), `phoenix_crm_team_starts`, `audit_logs`; RPC `phx_refresh_expense_claims`, `phx_import_approved_expenses_to_payroll` (additive, hr-id scoped).
- **Business rules:** `expenses.md` (37 rules). Payroll and expenses are separate modules by owner ruling; they meet only at the Expenses step.
- **Access restrictions:** `assertOutstationAdminAccess(access, "approve"|"read")` (`src/lib/outstation/admin-access.ts`) for admin handlers; `assertPermission(access, "outstation", "create")` for the employee handlers; export routes also use `assertSystemAdministratorWorkspaceAccess` and a rate limit.
- **Current problems:** F-PAY-011, F-PAY-012, F-PAY-015. **Audit status:** Audited (approve path, guards); the 7,842-line `service.ts` was read at the money functions only.
- **Evidence:** `service.ts:3675-3820, 4708-4767, 7468-7471`; `app/api/admin/outstation/**`.

#### PAY-09 · Finance Command Center, reconciliation and calculator
- **Location:** `src/lib/finance/command-center.ts` (288), `src/lib/reconciliation/` (19 files, 3,179 lines), `src/lib/calculator/` (519, exact `bigint` decimal engine), `app/(admin)/admin/finance-command-center`, cron `reconciliation-check`.
- **Purpose:** read-only finance overview; 22 scheduled reconciliation checks recorded to the System Audit ledger; desk calculator without float error.
- **Access restrictions:** page redirect plus role set; cron by `assertCronAuthorized`. **Audit status:** Partial (cron guard and ledger path read; the 22 checks not individually reviewed). **Evidence:** `app/api/cron/reconciliation-check/route.ts`.

#### PAY-10 · Employee portal money pages
- **Location:** `app/employee-portals/{deductions,disputes,incentive,payslips,payroll,expenses,submit-expense,team-expenses}`, `app/payslips`, `src/lib/deductions/portal.ts`, `src/lib/employee-portal/service.ts` (5,629 lines, holds the payslip and incentive builders).
- **Purpose:** the employee's own deductions ledger, disputes, payslips, incentive and expense claims. **Access:** each page asserts its own resource (`payslips:read`, `incentive:read`, `employee_profile:read`, `expenses:read`, `outstation:create`); `/payslips` requires a session (`app/payslips/page.tsx`); no token or public link exists in this cluster. **Audit status:** Audited at the page guard level.


### Sales and closing — `modules/sales.md`

**SAL-01 · Source of Sales import (monthly import, flat upload, normaliser)**
- Location: `src/lib/sales/monthly-distributor-import.ts` (4,937), `source-of-sales-upload.ts`, `sales-upload.ts` (1,151), `upload-validation.ts` (684), `parser.ts`, `normalizer/` (46 files; `service.ts`, `customer-map.ts`, `mapping.ts`, `multi-file.ts`, `ai-suggest.ts`), `import-epda-bonus-deduction.ts`, `sos-coverage.ts`, `import-coverage.ts`; pages `/sales/upload`, `/sales/import`, `/sales/normalizer`, `/sales/distributor-profiles`, `/sales/missing-data`, `/sales/diagnostics`; routes `api/sales/{monthly-import (22), normalizer (15), sales-upload (2), imports (3), import, distributors, diagnostics}`.
- Parent: none. Submodules: SAL-02, SAL-03.
- Purpose: turn each distributor's monthly sheet into validated `source_of_sales_import_batches` and `source_of_sales_import_rows`, with recognition by distributor profile, header folding, period detection, bonus handling, and rollup refresh.
- Primary users: Super Admin, SFE Manager, import-capable admins (`sales:import`).
- Main features: see section 3 (upload, validate, preview, commit, accept mappings, AI suggestion, multi-sheet upload, coverage report, template download, batch delete or void).
- Database: `source_of_sales_import_batches`, `_import_rows`, `_import_summaries`, `_distributors`, `_distributor_profile`, `_products`, `_product_aliases`; RPCs `phx_refresh_sos_fact_rollup`, `phx_refresh_sos_channel_rollup`, `phx_refresh_sos_distributor_product_rollup`, `phx_refresh_sos_customer_directory_rollup`, `phx_refresh_sos_import_summaries`, `sos_backfill_import_rows_from_customer_map`.
- API deps: OpenAI and the Claude fallback through `sales/ai/provider.ts` (`runWithSalesAiFailover`) for mapping suggestions; no other external service.
- Connected: SAL-02, SAL-03, SAL-04, SAL-07, SAL-13. Shared: `sales-workbook-kit.ts` for templates.
- Business rules: `sales-imports.md` (EPDA bonus deduction from October 2026 taken at store time; EPDA bulk 2 and pharmacies 2 are screen choices; no distributor bonus counted from September; a number with two readings is refused; several sheets of one distributor are one batch).
- Access: `assertPermission(access, "sales", "import")`; same-origin mutation enforced globally in `proxy.ts`.
- Problems: F-SAL-002, F-SAL-003, F-SAL-004, F-SAL-009. Status: Partial (parsers per distributor not read line by line). Evidence: files above, `sales-upload.ts:569-584,637`.

**SAL-02 · Customer, brick and area mapping (SoS master data and master map)**
- Location: `src/lib/sales/master-data/` (13), `master-map/` (11), `mapping-*.ts`, `customer-channel.ts` (961), `customer-directory.ts` (536), `master-workbook.ts`; pages `/sales/database-mapping`, `/sales/mapping-database`, `/sales/customer-mapping`, `/sales/customer-directory(/[distributor]/[clientCode])`; routes `database-mapping (12)`, `mapping-database (5)`, `customer-mapping (2)`, `customer-directory (4)`, `master-map`, `master-workbook`, `mapping-audit`, `brick-moves`.
- Purpose: the crosswalk from distributor customer code to brick, area and region; the store (warehouse) classification that drives the city split; brick moves and their drain queue.
- Users: Super Admin, SFE Manager (directory has six gates).
- Database: `source_of_sales_customer_map`, `_bricks`, `_areas`, `_regions`, `_blocks`, `_territory_aliases`, `_mapping_audit`, `_brick_move_files`; RPCs `sos_relocate_brick`, `sos_reconcile_import_rows_from_customer_map`, `sos_import_batch_touches_locked_closing`; cron `brick-move-drain`.
- Business rules: `sales-imports.md` (mapping guard retired, brick bin refuses active pharmacies, address first source of trust, store override lists, re-points queued).
- Problems: F-SAL-004, F-SAL-005, F-SAL-010. Status: Partial. Evidence: `normalizer/mapping.ts:250-252`, `normalizer/customer-map.ts:754,830`.

**SAL-03 · Attribution and rollups (the `au` engine)**
- Location: `src/lib/sales/attribution-*.ts`, `attribution-freshness.ts`, `closing-store-split-net.ts`, `store-sales-city-split.ts` (1,867), `contribution-respread.ts`, `closing-office-respread.ts`, `closing-bulk-allocation.ts`, `office-allocation.ts` (LOCKED), `source-of-sales-rollup-rebuild.ts`, `territory/` (11); cron `territory-restamp`, `mapping-guard-notify` (really the attribution freshness sweep); RPCs `phx_refresh_monthly_attribution`, `phx_refresh_attribution_for_period`, `phx_refresh_stale_attribution_periods`, `phx_monthly_store_split_net`, `phx_write_monthly_store_split_net`, `phx_monthly_attribution_reconcile`.
- Purpose: credit each sale to an area, then to the seat holder as of the month, with city split, Office respread, bulk allocation, El Qema.
- Database: `au.monthly_attribution_rollup`, `au.monthly_store_split_net`, `au.line_area_map` (as-of function `au.f_line_area_map_asof`), `au.occupancy_history`, `au.monthly_targets`; `source_of_sales_fact_rollup`, `_distributor_product_rollup`, `_channel_customer_rollup`, `_customer_directory_rollup` (tables rebuilt by RPC under per-batch advisory locks, no materialised views).
- Business rules: `sales-attribution.md`, `sales-closing.md`.
- Problems: F-SAL-008, F-SAL-012. Status: Partial (the SQL bodies were sampled, not read in full). Evidence: migrations named in section 7.

**SAL-04 · Monthly closing engine, publication, lock and drift**
- Location: `closing-engine-data.ts` (1,182), `closing-engine-fill.ts` (4,117), `closing-engine-template-generated.ts` (2,085), `monthly-closing-details.ts` (1,221), `monthly-closing-publication.ts` (493), `monthly-closing-lock.ts` (211), `closing-period-gate.ts`, `closing-publish-split-gate.ts`, `closing-publication-drift.ts` (544), `published-month-guard.ts`, `closing-load-gate.ts`, `unpublished-sales-access.ts`, `closing-area-merges.ts`, `closing-source-mask.ts`; pages `/sales/monthly-closing`, `/sales/closing-corrections`, `/sales/monthly-dashboard`, portal `monthly-closing`; routes `monthly-closing (13: publish, lock, details, go, export, premium-export, consolidated-export, consolidated-premium-export, rep-ranking-export, performance-review)`.
- Purpose: the one source of sales and target truth; publish per line and period; lock; drift detection.
- Users: Super Admin (publish, unpublish, lock, unlock), SFE Manager, CEO, managers by scope (portal read).
- Database: `monthly_closing_publications` (snapshot columns filled by BEFORE INSERT trigger, no delete), `monthly_closing_locks`, `phx_monthly_achievement`, `phx_sales_vs_target_range`, `phx_closing_customers`, `phx_closing_distributor_product`, `phx_closing_drift_overview`, `phx_closing_publication_drift`, `phx_factory_price(code, period)` and `source_of_sales_product_price_history`.
- Business rules: `sales-closing.md`, `sales-closing-screens.md` (all owner-locked).
- Cache invalidation on publish and unpublish: `invalidateClosingStoreSplitCache`, `invalidateCrmDailyForecastCache`, `invalidateAchievementStampedCaches`, `bumpCustomer360Cache` (`monthly-closing-publication.ts`, the block after the upsert and the end of `unpublishClosing`).
- Access: publish and lock routes assert `sales:import` and Super Admin (`publish/route.ts:21,53,68`). Problems: F-SAL-001, F-SAL-007, F-SAL-011. Status: Audited (engine internals Partial).

**SAL-05 · Closing exports, performance review, rep ranking workbooks**
- Location: `monthly-closing-export.ts` (4,219, frozen by owner), `closing-rep-ranking-workbook.ts` (2,177), `closing-performance-review.ts` (1,392), `closing-performance-review-export.ts` (1,179), `closing-consolidated-premium-export.ts`, `monthly-closing-consolidated-export.ts`, `rep-product-achievement-workbook.ts`, `closing-report-pdf.ts`, `closing-executive-look.ts`, `closing-workbook-lock.ts`, `closing-ranking-dress.ts`, `sales-workbook-kit.ts` (300).
- Purpose: the normal, portal, details, consolidated, premium, rep-ranking and performance-review downloads and the closing PDF.
- Business rules: `sales-closing-exports.md` (EPDA tab, Rows tab, the premium keeps its own look, the old export is frozen, unprotected workbooks, names not codes).
- Problems: F-SAL-007, F-SAL-013. Status: Partial.

**SAL-06 · Targets, Sales vs Target, rankings, vs-target page**
- Location: `monthly-targets.ts` (1,095), `vs-target.ts` (1,407), `vs-target-page.ts` (593), `portal-targets.ts`, `rankings.ts` (623), `closing-rep-ranking.ts` (561), `targets-template.ts`, `employee-achievement.ts`, `seat-tenure-credit.ts`; pages `/sales/targets`, `/sales/vs-target`, `/sales/rankings`, portal `sales-vs-target`, `targets`, `team-performance`; routes `targets (6)`, `vs-target`, `channels-by-rep`.
- Database: `au.monthly_targets`, `phx_upsert_monthly_targets`, `phx_monthly_targets`, `phx_sales_vs_target_range`, `phx_sales_vs_target_cache_token`, `phx_sales_channels_by_rep`, `phx_sales_area_trend`. Caches tagged `SALES_ACHIEVEMENT_STAMPED_CACHE_TAG`, keyed on a freshness token.
- Business rules: `sales-attribution.md`. Problems: F-SAL-011 (cache reach only). Status: Partial.

**SAL-07 · Source of Sales dashboard and the CEO BI report**
- Location: `sos-dashboard.ts` (1,680), `portal-sos-dashboard.ts` (681), `sos-bi-workbook.ts` (1,555), `sos-dashboard-export.ts`, `sos-report-delivery.ts`, `sos-region-basis.ts`; pages `/admin/field-sales/source-of-sales`, portal `source-of-sales`; routes `sos-dashboard (3: data, export, email-report)`, `source-of-sales (3)`.
- Purpose: distributor invoice analytics by distributor, channel, region, area, brick, customer and product, value and units over time, with no targets; emailed to the CEO and Super Admin once a period is fully published.
- Database: `phx_exec_sos_trend` and sibling `phx_exec_sos_*` RPCs reading `public.source_of_sales_fact_rollup` (`20261023170300_phx_exec_sos_trend_prices_each_product_once.sql:90,151`); cached 300 s under tag `sos-dashboard` as gzip base64 (`sos-dashboard.ts:575-578`, 1.5 MB cap).
- Problems: F-SAL-001. Status: Audited.

**SAL-08 · Weekly Sales, Weekly Stock, Weekly Sheet**
- Location: `src/lib/sales/weekly/` (64 files, 26.5k lines; `summary-workbook.ts` 3,031, `parser.ts` 2,688, `nsm-dsm-workbook.ts` 1,999, `service.ts` 1,961), `src/components/sales/weekly/` (several 1.5k-2.3k line files); pages `/sales/weekly(/assignments, branch-mapping, dashboard, distributor-editor, mapping, missing, missing-products, product-mapping, stock)`, `/sales/weekly-tools`, portal `weekly-sales`, `weekly-stock`, `weekly-sheet`; routes `sales/weekly (24)`.
- Database: `weekly_sales_rows`, `weekly_sales_batches` (writers must call `bumpWeeklyRowsGeneration`), weekly mapping tables; Weekly Stock cached under `WEEKLY_STOCK_CACHE_TAG`.
- Purpose: the intra-month tracker, a declared carve-out from the closing truth. Business rules: `weekly-sales.md` (BI and NSM/DSM designs password-locked; exports must match the screen; `excludeUnmapped` everywhere).
- Problems: F-SAL-007. Status: Partial (parser and workbook bodies not read).

**SAL-09 · Business Review**
- Location: `src/lib/business-review/` (38 files, 14.8k; `canonical.ts` 1,536; `pack/model.ts`, `pack/link-sections.ts`, `pack/pptx.ts`), `src/components/business-review/` (dashboard.client.tsx 1,859); pages `/business-review`, portal `business-review`; routes `business-review/pack`, `business-review/export`.
- Purpose: the live-engine review (carve-out) with PPTX and workbook pack, scope by rep, seats or company. Access: `loadReviewPortalScope` from the session, 403 on `none` (`pack/route.ts:88-101`); live for Super Admin, CEO, SFE Manager, published-only for others (`readsLiveBusinessReview`). Status: Partial.

**SAL-10 · Make It Happen**
- Location: `src/lib/sales/make-it-happen/` (12), component `make-it-happen-planner.tsx` (2,146); pages `/sales/make-it-happen`, portal `make-it-happen`; routes `make-it-happen (3)`; coach uses `createOpenAiResponseText` (`coach.ts:9,147`, one door). Status: Partial.

**SAL-11 · Territory management, area consolidation, public preview, drilldown**
- Location: `src/lib/territory-management/service.ts` (1,321), `area-consolidation.ts` (674), `preview-links.ts` (344), `src/lib/sales/territory/` (11), components 2.0k lines; pages `/sales/territory-management`, portal `territory-management`, `territory-drilldown`, `app/share/territory/[token]`; routes `territory-management (11)`, `share/territory/[token]/{filters,map}`.
- Purpose: area and brick maps, pins, mis-allocation findings, area consolidation (Super Admin only, enforced in the service), tokenised public preview. Database: `territory_preview_links`, `au.line_area_map`, `au.occupancy_history`, area and brick masters. Business rules: `org.md`, `sales-attribution.md`.
- Problems: F-SAL-006. Status: Partial.

**SAL-12 · Geo, geocoding, Google Maps**
- Location: `src/lib/geo/` (5; `arabic-place-match.ts` 349, generated neighbourhood index 696), `geocoding/locationiq.ts`, `google-maps/server.ts` (943), `browser.ts`. External: Google Places and Routes (billed), LocationIQ. Status: Partial (keys and quotas not inspected).

**SAL-13 · Customer master data (five folders, plus the directory)**
- Location: `pharmacy-master/` (352 lines), `customer-identity/` (2.0k), `customer-pharmacy-mapping/` (1.0k), `customer-360/` (4.5k), `pharmacy-search/` (2.4k), `sales/customer-directory.ts`; pages `/admin/pharmacy-master`, `/admin/customer-links(/[masterId])`, `/admin/customer-pharmacy-mapping`, `/admin/customers-database`, `/admin/pharmacy-search`, `/customer-360` (five detail routes); routes `pharmacy-master/candidates`, `customer-identity/{suggestions,decide}`, `customer-pharmacy-mapping(/[id]/decision)`, `customer-360/{export,pharmacy-matches}`.
- How the job divides (plainly):
  - `pharmacy-master` is a Phase 1, read-only, suggestion-only matcher over the marketing registers (`marketing_pharmacies`, `marketing_pharmacy_distributor_codes`, `marketing_distributors`), Super Admin and CEO only (`pharmacy-matching-service.ts:57`). Its Arabic name normaliser is also the one `pharmacy-search` imports.
  - `customer-pharmacy-mapping` is a read-only readiness view, customer-first, of marketing customer to pharmacy links, plus approve and reject actions; deliberately independent of the marketing business rules.
  - `customer-identity` (Phoenix CRM Wave 2) proposes which CRM doctors or shops in different systems are the same person or shop and records the owner's confirmation in `customer_identity_masters`, `_links`, `_rulings`, `_events`; pessimistic by design.
  - `customer-360` assembles one customer page; its sales come only from the closing (`phx_closing_customers_for_pairs`, `customer-360/server/sales.ts:2-12`); `pharmacy-matcher.ts` ties a pharmacy named on a visit to a closing customer.
  - `pharmacy-search` searches two registers, `source_of_sales_customer_map` (distributor files) and `direct_order_pharmacies` (registered in Phoenix), with a billed Google Places fallback.
  - `customer-directory` is the SoS side: one row per distributor customer from `source_of_sales_customer_directory_rollup`.
- Overlap: at least five registers of "a pharmacy" exist (SoS customer map, direct-order pharmacies, marketing pharmacies with distributor codes, CRM customers and places, identity masters), joined by code strings and fuzzy names, and at least eight independent Arabic name normalisers exist (see F-SAL-010).
- Problems: F-SAL-010. Status: Partial.

**SAL-14 · Sales–Marketing Intelligence**
- Location: `src/lib/sales-marketing-intelligence/service.ts` (866); page `/admin/sales-marketing-intelligence`. Reads the marketing ROI RPCs (`phx_marketing_roi_customer_dashboard`, `phx_marketing_roi_fast`, service lines 703, 733), a declared carve-out; applies sales scope and restricted-product stripping. Status: Partial.

**SAL-15 · Production Planner**
- Location: `src/lib/production-planning/` (23 files, 9.1k; `service.ts` 2,886, `strings.ts` 1,960 for the Arabic and English catalogues, `workbook.ts` 713, `rules.ts`, `requirements.ts`, `geometry.ts`, `costing.ts`, `reorder-sweep.ts`, `expiry-sweep.ts`), `production-planning-workspace.tsx` (3,559); pages `/admin/production-planning`, portal `production-planning`; routes `production-planning (22 handlers across plan, plans, runs, products, materials, prices, fx, settings, stock, stock/expiry, stock/move, workbook, access-grants)`; crons `production-planning-fx`, `production-planning-reorder`.
- Purpose: toll-manufacturing planner (Ivyronc and Guamusin): run geometry, bill of materials, buy list, cost in two currencies, a materials stock ledger with expiry and reorder alarms (two English emails, four fail-safe switches, four named recipients).
- Users: a named list of people (`prodplan_access_grants`), not a role. Database: `prodplan_*` tables (grants, settings, materials, formulas, prices append-only, stock, plans), quantities as BigInt micro units cast to text.
- Connections to sales and stock: none. It reads no sales table and no weekly stock; it imports only `sales-workbook-kit` for the workbook look. Its "stock" is its own materials ledger. Business rules: `production-planning.md` (89 rules).
- Access: `resolveAccessContext` then the service resolves the named-grant level (`access.ts`, `access-db.ts`); every route delegates (none carries `assertPermission` in the handler). Status: Partial (service body sampled).

**SAL-16 · Reports (organogram, vacancies, empty seats) and the export kit**
- Location: `src/lib/reports/` (17; `organogram-view-model.ts` 912, `organogram.ts` 814, `vacancies.ts` 698, `organogram-au-source.ts` 622, `empty-seats.ts` 468), `src/lib/export/` (12; `table-workbook.ts` 501, `house-xlsx-identity.ts` 299, marketing workbooks), `src/lib/reference/reference-lists.ts`; pages `/reports/vacancies(/empty-seats)`, `/admin/brick-coverage`; routes `reports/{organogram (5), vacancies}`, `exports/table`, `exports` (probation only).
- Two vacancy models by design (`docs/area-unification/vacancy-models.md`): `public.position_vacancies` (recruiting) versus `au.line_area_map.area_state` and `au.occupancy_history` (staffing as of a date). Empty seats ranks by the closing's figures only. Status: Partial.

**SAL-17 · Legacy closing-sheet import (frozen)**
- Location: `src/lib/sales/service.ts` (1,626), `import-workflow.ts`, `app/api/sales/imports (3)`; tables `sales_records` (11,267 rows kept as the H1 pay record), `sales_import_batches`, `sales_audit_logs`. The write entry is closed by `LEGACY_SALES_IMPORT_FROZEN = true` (`service.ts:1256-1278`); the read side `getSalesDashboard` now reads the closing through `dashboard-canonical.ts` (`service.ts:852-880`). Problems: F-SAL-008. Status: Audited.


### Phoenix CRM and field analytics — `modules/crm-field.md`

#### CRM-01 · Phoenix CRM core (the reps' own CRM)
- **Location:** `src/lib/phoenix-crm/` (`server/` 158 files), `src/components/phoenix-crm/`, `app/api/phoenix-crm/` (128), `app/employee-portals/phoenix-crm`, `app/(admin)/admin/phoenix-crm` (11 pages).
- **Parent / submodules:** none / CRM-02 to CRM-12.
- **Purpose:** the rep's day, visits, lists, plans and validation on a phone browser, and the manager and SFE boards over them.
- **Primary users:** Medical Rep, District Manager (incl. acting), Product and Group Product Manager, Training Manager, NSM, SFE Manager, Super Admin; CEO and RSM for some boards.
- **Main features:** see section 3.
- **Database:** `phoenix_crm_visits`, `_customers`, `_places`, `_plans`, `_countable_visits` (view), `_location_integrity`, `_photo_uploads`, `_day_starts`, `_settings`, `_team_starts`, `_validation_reviews`, `_shared_places`, `_place_match_answers`, `_visit_companions`, `_rep_entry_days_cache`; function `phoenix_crm_territory_customers`, `phoenix_crm_planned_day`, `phoenix_crm_started_team_seats()`, `phoenix_crm_contact_truth_calc()`; storage bucket `phoenix-crm-photos` (private, 2 MiB, JPEG only, `supabase/migrations/20260916150000_phoenix_crm.sql:481`). Visit indexes seen: `(customer_id, visit_date)`, `(visit_date, is_test)`, `(seat_id, visit_date)`, unique `(photo_path)`.
- **API:** 128 handlers; one AI door (`src/lib/ai/openai-client`) used by `signboard-check.ts`, `schedule-check.ts`, `comment-reading.ts`.
- **Connected modules:** payroll deductions, probation, Employee 360, private calendar, outstation, notifications, org/organogram, sales closing (targets), business review.
- **Business rules:** `.claude/rules/phoenix-crm*.md` (26 files). Key: blind app and four exceptions, 02:00 day, AM · PM · Pharmacies, no email ever, live-team gate, GPS of the live photo is the primary trust.
- **Navigation:** portal hub `/employee-portals/phoenix-crm` and the rep's field-CRM pages; admin rail "Phoenix CRM" (11 pages).
- **Access:** `phoenix_crm` permission with read / create / update, then per-route viewer scope (`resolvePhoenixCrmViewer`); Super Admin-only routes narrowed again in the service (`admin-delete.ts:29`).
- **Problems:** F-CRM-004, 005, 007, 009, 010, 012, 013, 014.
- **Audit status:** Partial (route layer and the visit path read in full; domain bodies sampled). **Evidence:** `app/api/phoenix-crm/visits/route.ts:11-60`, `src/lib/phoenix-crm/server/visits.ts:1544-2100`.

#### CRM-02 · Visit recording (form, day start, outbox)
- **Location:** `src/components/phoenix-crm/visit-log-form.tsx` (1,452), `visit-outbox-*.ts(x)` (4 files, 355), `src/lib/phoenix-crm/visit-outbox.ts` (238), `visit-resend-rules.ts`, `server/visits.ts` (2,100), `app/api/phoenix-crm/{visits,visit-resend-report,day-start,day-activities,today,call-prep}`.
- **Purpose:** save one visit once, from a phone with poor signal.
- **Database:** `phoenix_crm_visits` (id is the client-minted visit id), `phoenix_crm_visit_companions`, `phoenix_crm_day_starts`, `phoenix_crm_photo_uploads`, view `phoenix_crm_countable_visits`.
- **Problems:** F-CRM-004, F-CRM-005. **Status:** Audited (outbox end to end). **Evidence:** `visit-outbox.ts:60-238`, `visit-outbox-engine.ts:1-105`.

#### CRM-03 · Location and camera capture
- **Location:** `capture-location.tsx`, `location-receiver.ts`, `live-photo-capture.tsx`, `use-silent-fix.ts`, `speak.tsx`, `src/lib/phoenix-crm/server/photos.ts`, `capture-client.ts`, `location-integrity.ts`, `app/api/phoenix-crm/{location,photos/*,voice/*,recording/*}`.
- **Purpose:** timestamped live photo with the phone's own GPS, voice notes, recordings.
- **Database:** `phoenix_crm_photo_uploads` (slot row, issue time), `phoenix_crm_location_integrity`, bucket `phoenix-crm-photos`; photo reads are signed for 900 s and memoised (`photos.ts:34-36`).
- **Details:** high accuracy, `maximumAge: 0`, 30 s timeout (`live-photo-capture.tsx:423`, `location-receiver.ts:179`); slot allowance 90 an hour per rep (`photos.ts:31`); path scope check on every signed read (`photos.ts:213-222`); 2 MiB bucket cap.
- **Status:** Audited. **Problems:** F-CRM-015.

#### CRM-04 · Plans (rep week and month, edit requests, off-plan)
- **Location:** `src/lib/phoenix-crm/{plan-*,monthly-plan-rules,plan-copy,plan-suggest}.ts`, `server/{plans,monthly-plans,unplanned}.ts`, `components/phoenix-crm/{plan-board,plan-day-panel}.tsx`, `app/api/phoenix-crm/{plans,monthly-plans,visits/unplanned,forecast}`.
- **Database:** `phoenix_crm_plans`, `phx_weekly_plan_decide` (rpc), `phoenix_crm_planned_day()`.
- **Rules:** a rep plans one week, a sent week changes only by request (DM then SFE), caps 15 PM / 5 AM re-checked on send. **Problems:** F-CRM-008.
- **Status:** Partial.

#### CRM-05 · Manager plans, ride-alongs and training-manager plan
- **Location:** `server/manager-plans.ts` (1,682), `manager-plan-rules.ts` (1,709), `manager-plan-board.tsx` (2,424), `app/api/phoenix-crm/manager-plans/*` (20), `double-visit-plans`, portal `district-manager-plans`, `training-manager/*`.
- **Database:** `employee_plan_headers` (shared with CRM-13, read by `manager-plan-readers.ts`, `manager-plan-queue.ts`), plan items, conversation rows, single-visit-days. **Problems:** F-CRM-008. **Status:** Partial.

#### CRM-06 · Place validation, signboard, place checks, merges
- **Location:** `server/{validation-reviews,signboard-check,signboard-holds,signboard-sweep,schedule-check,place-match-groups,place-move,photo-dupes}.ts`, `signboard-rules.ts` (1,838), `app/api/phoenix-crm/{validation-reviews(8),place-notes,shared-places,refused-readings,venue-caps}`, `list/places/*`, `src/lib/{venues,place-review-deck}`.
- **Database:** `phoenix_crm_validation_reviews` (unique on `place_id`), `phoenix_crm_place_match_answers`, `phoenix_crm_shared_places`, `phoenix_crm_places`. AI through the shared door only (verified: `signboard-check.ts:2,483,654`).
- **Problems:** F-CRM-009. **Status:** Partial.

#### CRM-07 · Customer list, doctor lists, list-change requests
- **Location:** `server/list.ts` (3,859), `list-screens.tsx` (2,304), `list-tab.tsx`, `list-customer.tsx`, `app/api/phoenix-crm/list/*` (25), `src/lib/crm/{contact-lists,contact-master,rep-doctor-lists,doctor-list-*}.ts`, admin `doctor-list`, `doctor-list-changes`, `rep-doctor-lists`.
- **Database:** `crm_contacts`, `crm_contact_assignments` (master), `crm_contact_phoenix_truth` (cache table behind a view), `phoenix_crm_customers`, requests table. **Problems:** F-CRM-001, F-CRM-004. **Status:** Partial.

#### CRM-08 · Boards, reports and silent integrity
- **Location:** `server/{integrity-board,reports,insight-reports,daily-digest,far-visit-safeguards,exceptions,behaviour}.ts`, `reports-tab.tsx` (2,388), `team-tab.tsx` (1,663), `src/lib/crm-integrity/`, crons `phoenix-crm-{integrity-sweep,fraud-scan,visit-rollup,daily-digest,approval-nudge,plan-reminder}`.
- **Database:** `phoenix_crm_location_integrity` (read by 9 detectors and `rep-ranks`). **Status:** Partial.

#### CRM-09 · Unified doors and the vendor layer (`src/lib/crm/`)
- **Location:** `src/lib/crm/` (142 files). Doors: views `crm_visits_unified`, `crm_checkins_unified`, `crm_plan_entries_unified`, `phoenix_crm_countable_visits`; vendor tables `ireports360_visits`, `_checkins`, `_plan_entries`, `_contacts`, sync run, parity and deletion tables (names in `tables.ts`).
- **Status:** Audited for the legacy question. **Problems:** F-CRM-001, 002, 006, 011.

#### CRM-10 · KPIs and reps list (field analytics)
- **Location:** `kpis-board.ts` (1,882), `kpis-board-view.tsx` (4,152, server component), `phoenix-kpi-rules.ts`, `call-rate.ts`, `reps-list*.ts`, `reps-plans.ts`, pages `admin/kpis`, portal `kpis` (5), `reps-list`, `reps-plans`, `app/api/crm/{kpis-export,weekly-sheet,doctor-coverage}`.
- **Problems:** F-CRM-003, F-CRM-004. **Status:** Partial.

#### CRM-11 · Double visits, field activity, plan verification, CRM Master
- **Location:** `src/lib/double-visit-analytics/service.ts` (3,497), `field-activity/`, `src/lib/crm/{master,plan-verification}.ts`, `crm-master-table.tsx` (1,403), admin `double-visit-analytics`, `double-visit-data-integrity`, `field-activity`, `plan-verification`, `crm`.
- **Status:** Partial.

#### CRM-12 · Phoenix Ranks
- **Location:** `src/lib/rep-ranks/` (3,238), `app/api/cron/rep-ranks`, `app/api/rep-ranks/certificate`, admin `ranks`.
- **Database:** reads `phoenix_crm_countable_visits`, `phoenix_crm_location_integrity`, `_places`, `_customers`, `_day_starts`, team starts; writes `rep_rank_standings` (upsert then prune, `compute.ts:716`). Nightly only. **Status:** Audited.

#### CRM-13 · Weekly planning (the older Plans tab)
- **Location:** `src/lib/weekly-planning/` (24 files, `service.ts` 4,799), `app/api/weekly-plans/*` (18), portal `plans`, admin `weekly-plans`.
- **Database:** `employee_plan_headers`, plan item tables, `phx_weekly_plan_decide`. **Problems:** F-CRM-008. **Status:** Partial.

#### CRM-14 · Coaching, skills survey, visual aids, verified captures
- **Location:** `src/lib/coaching/` (17 files), `components/coaching/`, `app/api/coaching/*` (10), `src/lib/visual-aids`, `app/api/visual-aids/*` (5), `src/lib/verified-captures`, `app/api/verified-captures/*` (2), `evidence/`.
- **Rules:** the old coaching form takes no new reports (routes answer 410); the skills survey is never shown to the person rated. **Problems:** F-CRM-007. **Status:** Partial.


### Marketing, orders and pharmacovigilance — `modules/marketing-orders.md`

**MKT-01 · Marketing requests (lifecycle, approvals, finance)** — Location: `src/lib/marketing-requests/{service,workflow,cancel,resubmit-rule,reopen-rule,finance-hold,finance-ageing*,invoice-*,case-file-*,approver-detail,inbox-waiting}.ts`, `src/components/marketing-requests/`, `app/api/marketing-requests/**`, `app/(admin)/admin/marketing-requests/**`, `app/employee-portals/marketing-requests/**`, `app/marketing-requests`. Parent: none. Submodules: MKT-02 to MKT-05. Purpose: raise a spend request for a customer's pharmacy targets, approve it through an assigned ladder (control steps in `marketing_workflow_steps`, instances in `marketing_request_approval_steps`), return, reject, reopen, cancel, hold, Finance evidence, execution. Users: medical reps, managers (district, regional, national sales), Product Managers, Marketing Manager, CEO, Finance Manager and advisor, Super Admin, SFE. Features: section 3. DB: `marketing_requests`, `marketing_request_approval_steps`, `marketing_workflow_steps`, `marketing_request_types`, `marketing_control_settings`, `marketing_request_events` (trigger-written), `marketing_request_finance`, `marketing_customers`, `marketing_customer_pharmacies`, `marketing_request_report_share_links`; RPCs `phx_decide_marketing_request_step`, `phx_resubmit_marketing_request`, `phx_reopen_rejected_marketing_request`, `phx_merge_marketing_customers`, `phx_resolve_marketing_pharmacy_codes`. API: 58 routes. Connected: approvals hub, notifications, direct orders, CRM, sales master, venues. Business rules: `.claude/rules/marketing.md` (area is per line; coded venues only; resubmit restarts chain if cost, customer or targets change; same-pharmacy flag never blocks; notices after the answer). Navigation: rail (Marketing Requests) and portal hub cards. Access: assigned approver per rung, self-decision refused at the database, Finance rungs by role, control by Super Admin. Problems: F-MKT-005, 006, 007, 008, 012, 016. Status: Partial (service sampled). Evidence: `service.ts:4480-4560`, `migrations/20260829180000_marketing_finance_requirement_on_approval.sql:95-125`, `cancel.ts:125-180`.

**MKT-02 · Customer validation, venues and pharmacy codes** — `venue*`, `pharmacy-code-match.ts`, `sales-code-sync.ts`, `master-resolution.ts`, `validated-customer-transfer.ts` (1,779), `customer-merge*.ts`, `direct-order-venue-sync.ts`, crons `marketing-pharmacy-code-sync` (02:47 Cairo), `marketing-assignment-backfill`. Purpose: tie a pharmacy or doctor on a request to a sales customer through the distributor code, GPS photo and licence. Rules: `marketing-pharmacy-codes.md`, `marketing.md` (photo GPS is primary trust; codeless venues never reach Marketing). Problems: F-MKT-011 (resolver runs once). Status: Partial.

**MKT-03 · Marketing ROI (fact rebuild, verdict, tracker, coverage, scorecard)** — `roi-*.ts` (roi-report-service 2,135; coverage-report-service 1,199), `manager-scorecard*.ts`, `src/components/marketing-requests/marketing-roi-*.tsx`, `src/components/sales-marketing-intelligence/`, `app/api/marketing/roi-refresh`, `app/api/marketing-requests/{roi-tracker,roi-tracking,roi-business-report,coverage-report,manager-scorecard}`, pg_cron job `phoenix-marketing-roi-refresh` (hourly `20 * * * *`). DB: fact tables, `marketing_roi_refresh_runs`; RPCs `phx_refresh_marketing_roi_facts` (advisory-lock protected), `phx_marketing_roi_customer_dashboard`, `phx_marketing_roi_fast`, `phx_marketing_roi_latest_validated_period`. Rules: `marketing-roi.md` (verdict computed in three places by design; empty status list means approved only). Locked carve-out: ROI is the one exception to the closing source of truth. Problems: F-MKT-010, 014. Status: Partial.

**MKT-04 · Finance ageing, finance hold, doctor-list check, invoice nudges** — `finance-ageing*.ts`, `finance-hold.ts`, `invoice-overdue-nudge.ts`, `crm-list-check*.ts`, crons `marketing-invoice-overdue-nudge`, `marketing-list-check` (hourly), `marketing-field-capture-nudge`. Rules: `marketing-list-check.md` (flags, never blocks; Ageing has no execute control). Status: Partial.

**MKT-05 · Live sheet and share links (marketing side)** — `sheet-webhook.ts`, `sheet-token-rotation.ts`, `report-share-links.ts`, `app/api/share/marketing-requests/[token]/{feed,file}`, `docs/marketing-request-live-sheet.gs`, cron `marketing-requests-rotate-sheet-token`. Status: Audited (token model); Apps Script not run.

**MKT-06 · Direct orders** — `src/lib/direct-orders` (service 9,200; pharmacy-validation 1,910; approval-fields 835; invoice-extraction 565), `src/components/direct-orders/` (submit form 1,624), `app/api/direct-orders/**` (39), admin `(desks)`, portal, `app/share/direct-orders/[token]`, `app/api/share/direct-orders/[token]/{feed,file,live}`, `docs/direct-orders-live-sheet.gs`, crons `direct-orders-expire-held`, `direct-orders-probation`, `direct-orders-rotate-sheet-token`. DB: `direct_order_requests`, items, steps, events, `direct_order_marketing_offsets`, `direct_order_report_share_links`, pharmacy and venue tables; RPCs `phx_apply_direct_order_decision` (row lock `for update`), `phx_record_direct_order_offset` (locks both rows), `phx_create_direct_order_pharmacy`, `phx_rebuild_direct_order_sos_batch`, `phx_search_direct_order_customers`, `phx_direct_sales_reconciliation`. Rules: `direct-orders.md`; locked: month rule, offset moves no cash, duplicate flag never blocks. Access: `direct_orders` create, approve, read; Finance duties only for one named HR id or Super Admin (`finance-authority.ts:30-60`). Problems: F-MKT-005, 008, 009. Status: Partial.

**MKT-07 · Monthly marketing functions and field feedback** — `src/lib/marketing-functions` (service 731), `src/components/marketing-functions/`, `app/api/marketing-functions/{carry-forward,export,items,review,submit}`, `app/api/marketing-field-feedback`, portal pages. Rules: `marketing-functions.md` (her wording and colours final; product managers fill; bell only). All six routes carry an `assertPermission`. Status: Partial.

**MKT-08 · Market awareness** — `src/lib/market-awareness` (service 1,732; notifications 543; workflow 279; approvers 276), 12 API routes, admin and portal inbox. Approval chain with hold, finance and close steps. Guard: `assertPermission(access, "market_awareness", "read")` plus per-step `canDecideStep` in the service (`service.ts:473,589,637,699`). Status: Partial.

**MKT-09 · Report It (pharmacovigilance — patient data)** — `src/lib/report-it/{service,types}.ts` (373 lines), `src/components/report-it/` (form 897, employee dashboard 676, admin dashboard 486), `app/api/report-it/{submit,list,[id]}`, pages `(admin)/admin/report-it`, `report-it/new`, `(admin)/admin/pharmacovigilance` (hub), `employee-portals/report-it`. DB: `report_it_reports` (patient initials, sex, country, seriousness, outcome, suspected medicines, whole payload as jsonb, submitter identity), `report_it_dashboard_access` (per-person read-all grants, RLS `deny_all`), `report_it_audit_logs` (no code reads or writes it). Access: submit any authenticated user; read-all by `report_it:export` (three roles: Super Admin, and two others per `permissions.ts:1153,1267,1409`) or a row in `report_it_dashboard_access`; everyone else sees only their own rows. Problems: F-MKT-001 to 004. Status: Audited.

**MKT-10 · PV training evidence** — `src/lib/pv-training` (access 21, server 13, training-sheets 406), `app/employee-portals/pv-training-evidence`. Gate is one HR id (the QPPV's own account), by the owner's word. No API route. Status: Partial.


### Communication, mailboxes and devices — `modules/communication-devices.md`

#### COM-01 Notification core (policy, recipients, system sender)
- Location: `src/lib/notifications/{system,policy,recipients,role-recipients,settings,in-app,telegram*,push*,*-channel-guard}.ts` (60 files, 17,657 lines).
- Parent: none. Submodules: COM-02, COM-03, COM-04, COM-05, COM-08.
- Purpose: one door (`createSystemNotification`, `createSystemNotificationForRecipient(s)`) that resolves recipients by a policy row, applies per-module channel guards, writes `notification_events` and `notification_deliveries`, and fans out to in-app, email, Telegram and push.
- Primary users: system; Super Admin configures (notification-recipients, email-control-center).
- Main features: 111 policy rows (exact key or `module.*` wildcard); 17 recipient strategies; channel guards that hard-enforce "no email" (CRM, payslip, marketing SLA, early birds, attendance alert, operator watches); quiet hours; per-user preferences; deferred, Telegram and push retry queues; idempotency by `event_key` and `idempotency_key`.
- Database: `notification_events`, `notification_deliveries`, `notification_event_reads`, `notification_user_states`, `notification_preferences`, `notification_module_channel_policies`, `notification_write_outbox`.
- API: `app/api/notifications/*` (12), `app/api/admin/notification-recipients` (2).
- Connected: every domain module (vacation, outstation/expenses, marketing-requests, direct-orders, weekly-planning, probation, offers, recruitment, resignations, attendance, payroll, CRM, sales).
- Business rules: `.claude/rules/notifications.md` (26 rules): CRM never emails; one Resend and one Brevo account; a button's answer never waits for its notices; a stored notice is never rewritten after it reached somebody; notices not on the bell before their Cairo `scheduled_for` day.
- Navigation: admin hub cards "Notification recipients", "Notification confidence", "Email control center".
- Access: `admin` resource; recipients and control center through `canAccess` (Super Admin).
- Problems: F-COM-002, F-COM-009, F-COM-013, F-COM-010.
- Evidence: `src/lib/notifications/policy.ts:60-200`, `recipients.ts:33`, `system.ts:54`.

#### COM-02 Notification outbox and drain
- Location: `src/lib/notifications/{email,notification-outbox,scheduled-processing,drain-health,drain-health-alert,credential-seal,step-runner}.ts`; `app/api/notifications/process/route.ts`.
- Parent: COM-01. Purpose: durable email queue with retry, plus a second queue (`notification_write_outbox`) protecting the notice and delivery rows themselves against a database restart.
- Main features: dedupe by payload digest; atomic claim; retries at 5, 15, 60, 240 minutes, 5 attempts; Retry-After honoured; stale `processing` reaper (10 min, counts the interrupted attempt); deterministic skips are terminal and do not burn retries; credential emails sealed at rest and redacted when finished; drain-health black-box invariant pings a dead-man's switch; 90-day retention; local, staging and production stamped by `originEnvironment`.
- Database: `notification_outbox` (id, dedupe_key, payload jsonb, status pending/processing/sent/failed/skipped, attempts, max_attempts=5, next_attempt_at, locked_at, provider_message_id, last_error). Migration baseline `20260711135352` lines 18577-18595; `20261109043800_notification_outbox_redact_credentials.sql`.
- API: GET (cron secret) and POST (Super Admin, `admin:update`) on `/api/notifications/process`.
- Problems: F-COM-001, F-COM-012, F-COM-015, F-COM-016.
- Evidence: `email.ts:1593-1604` (back-off), `2066-2260` (enqueue, claim, mark sent/failed/skipped), `2262-2365` (scan paging), `2366-2460` (reaper), `2460-2560` (retention), `2782-2815` (drain).

#### COM-03 In-app surfaces (bell, nav badges, session pulse, daily digest, unread notices)
- Location: `src/lib/notifications/{in-app,unread,hrefs,seat-notice-filter}.ts`, `src/lib/{nav-badge-store,session-pulse-store}.ts`, `src/components/layout/in-app-notifications-bell.tsx` (526 lines), `src/components/notifications/` (4 files, 763 lines), `app/api/notifications/{in-app,daily}`.
- Purpose: the bell lists events (not deliveries) for the viewer; module chooser cards pulse for unread notices; sidebar badges read counts; both ride one 30-second session pulse, with badges refreshed once a minute.
- Main features: mark read, mark all read, archive, archive all; fail-closed visibility double check (SQL filter plus `canViewerSeeNotification` after); future-dated notices hidden until their Cairo day; `scheduled_for` fence; withdraw by event-key prefix; daily HR digest to Telegram.
- Database: `notification_events`, `notification_user_states`, `notification_event_reads`.
- Problems: F-COM-002 (category allow-list), F-COM-011.
- Evidence: `in-app.ts:436-960`, `unread.ts:56-137`, `docs/notification-bell-reconciliation.md`, `nav-badge-store.ts:1-60`.

#### COM-04 Telegram
- Location: `src/lib/notifications/telegram*.ts` (admin, governance, onboarding, operations, templates, delivery-errors); `app/api/integrations/telegram/{connect,disconnect,test,webhook}`; `app/api/admin/notifications/telegram*`; page `admin/notifications/telegram` and templates.
- Purpose: employee-linked Telegram notices, the administrator's mirror of every automated email, daily HR digest, operator watches.
- Main features: connect-by-token link flow; webhook secret header; permanent-failure classification (bot blocked, chat not found) with fallback to other channels; templates with placeholders; governance (generic-only for sensitive).
- API/external: `api.telegram.org` (sendMessage, setWebhook, getWebhookInfo); webhook verified with `x-telegram-bot-api-secret-token` and constant-time compare.
- Access: `communication` resource plus `isSuperAdmin` on admin console; the webhook is a token door.
- Problems: F-COM-014. Evidence: `webhook/route.ts:33-45`, `telegram.ts:318,501`.

#### COM-05 Push notifications (OneSignal)
- Location: `src/lib/notifications/{push,onesignal-client,push-identity,push-opt-in-nudge-rules,push-registration-memo}.ts`; `app/api/notifications/push/{context,nudge,register,test}`.
- Purpose: web push to subscribed browsers and the phone. Channel `push` was added to the delivery check constraint by `20260723150000_web_push_onesignal_subscriptions.sql`.
- Access: `assertPermission` on each push route. Audited; no finding beyond the shared drain.

#### COM-06 Email infrastructure (providers, send, suppression, webhooks)
- Location: `src/lib/email/` (29 files, 5,707 lines), `src/emails/`, `app/api/webhooks/{resend,brevo}`, `app/api/admin/email-suppressions`, `app/api/cron/brevo-keepalive`.
- Purpose: `sendPhoenixEmail` is the one function every send path ends in: kill switch (`EMAIL_NOTIFICATIONS_ENABLED`), testing redirect (`PHOENIX_EMAIL_FORCE_TESTING`), suppression filter, recipient assurance guard, confidence gate, provider chain (Resend primary, Brevo only when Resend deterministically did not send), admin Telegram mirror.
- Main features: duplicate-safe failover (an ambiguous result never crosses providers); job offers through the real `hr@` mailbox by SMTP; per-module Resend accounts (suffix) now receive late bounces only; bounce/complaint ingestion (Resend Svix HMAC with 5-minute tolerance; Brevo bearer secret, query-string secret refused); suppression list lifted by Super Admin; engagement view; one-click unsubscribe tokens.
- Database: `email_delivery_events` (raw_event and recipients blanked after 90 days), `email_suppressions`.
- Problems: F-COM-001, F-COM-017. Evidence: `send-phoenix-email.ts:287-498`, `email-providers.ts:448-529`, `resend-webhook-events.ts:52-82`, `webhooks/brevo/route.ts:16-45`.

#### COM-07 Email templates and control center
- Location: `src/lib/email-templates/` (6 files, 3,646 lines), `src/components/admin/{email-template-manager 1,255, email-body-editor 1,137, email-admin-control-center, email-control-center-dashboard, email-notification-center 434, email-suppression-panel, email-engagement-view}.tsx`; `app/api/admin/email-templates/*` (13), `email-control-center`, `email-notifications`; pages email-templates, email-control-center, email-notifications, notifications/email, notifications/email-tracking.
- Purpose: 47 admin-editable template keys (`key-resolution.ts:10-66`), with history, rollback, preview, simulate recipients, test, custom variables; the control center edits per-type email policy (9 types).
- Access: `assertPermission` on every route; control center `canAccess`.
- Problems: F-COM-009 (file sizes), F-COM-018.

#### COM-08 Notification confidence gate
- Location: `src/lib/notifications/confidence-gate.ts` (937 lines); `app/api/admin/notification-confidence/*`; page notification-confidence.
- Purpose: holds an anomalous automated email (fan-out spike, risky content) for Super Admin review instead of sending; held items expire and are reminded.
- Access: domain function `assertConfidenceGateActor` requires Super Admin (`confidence-gate.ts:672`); routes add CSRF. Audited. No finding.

#### COM-09 Sato Email composer
- Location: `src/lib/sato-email/` (14 files, 3,667 lines), `src/components/admin/{sato-email-composer 1,770, sato-email-list-picker 391}.tsx`, `app/api/admin/sato-email/*` (7), public `app/api/sato-email/media/[token]`.
- Purpose: Super Admin sends company-identity email to distribution lists or typed recipients, with house layout, inline pictures, attachments, AI polish, attachment-promise guard.
- Access: `canUseSatoEmail` = System Administrator workspace only; CSRF, 5/minute rate limit on send. The inline picture route is unauthenticated by construction (token, `kind='inline'` only, uniform 404).
- Problems: F-COM-009. Rules: `email-composers.md`.

#### COM-10 CEO Email composer
- Location: `src/lib/ceo-email/` (8 files, 1,890 lines), `src/components/admin/ceo-email-composer.tsx` (67 lines, a variant of the Sato composer), `app/api/admin/ceo-email/*` (8), page ceo-email.
- Purpose: CEO (and Super Admin) mails a list under the CEO's signature; voice dictation with explicit language; strict/reporting guard chosen server-side.
- Access: `canUseCeoEmail`; CSRF and rate limits on every mutation. Audited, no finding.

#### COM-11 Email reply composer and AI assist
- Location: `src/components/admin/email-reply-composer.tsx` (986), `app/api/admin/email-reply/send`, `app/api/admin/email-composer/*`, `email-ai/draft`, `email-aliases`.
- Access: `assertPermission` on all but `email-aliases` (CSRF + rate limit, role check inside the handler; not opened further). Partial.

#### COM-12 Distribution lists
- Location: `src/lib/distribution-lists/{spec,service,access}.ts` (827 lines), `app/api/admin/distribution-lists`, page distribution-lists, `docs/distribution-lists.md`.
- Purpose: named recipient lists matched by role, line, area, department, position, region, include/exclude HR ids, external emails; empty rule matches nobody; `allEmployees` must be switched on; a list whose roles were all retired is refused, not widened.
- Source of recipients: the employee directory (`app_auth_users`, employees), not the organogram tree itself; mail-server aliases are compared for drift.
- Access: `canManageDistributionLists` / `canManageDistributionList(listKey)`.

#### COM-13 Internal messages and record conversations
- Location: `src/lib/internal-messages/service.ts` (673), `src/lib/conversations/{comments,notify,route-errors}.ts` (563), `src/components/conversations/record-conversation-thread.tsx`, `app/api/messages/{route,recipients,[id]/read}`.
- Purpose: topbar person-to-person message with optional email; append-only thread behind a direct order, a marketing request or a manager plan (`conversations` storage for `direct_orders`, `marketing_requests`, `manager_plans`).
- Problems: F-COM-004, F-COM-011.

#### COM-14 Personal mailbox ("My email")
- Location: `src/lib/personal-mailbox/` (7 files, 1,701 lines), `src/components/layout/personal-mailbox-panel.tsx` (1,091), `app/api/messages/mailbox/*` (6).
- Purpose: an employee connects their own Turbify mailbox with an app password, sealed with `sealSecret`; IMAP read, SMTP send, rate ceilings. No role, Super Admin included, can open another person's row; locked after one refused login.
- Access: owner only by construction (key derived from session, no id in request). Audited.

#### COM-15 Mailbox monitor (page and routes only)
- Location: `app/(admin)/admin/mailbox-monitor`, `app/api/admin/mailbox-monitor/*` (4), `src/components/admin/mailbox-monitor-dashboard.tsx` (840). Domain `src/lib/mailbox-monitor/` belongs to another cluster.
- Access: `mailbox_monitor` resource, Super Admin only. Compliance reading of company mailboxes is the most sensitive surface in the app by the code's own words (`permissions.ts:872-875`). Partial (domain not opened).

#### COM-16 Turbify console driver (shared)
- Location: `src/lib/turbify/` (5 files, 1,298 lines): locators, resolve, control-report, click-delivery, password-policy.
- Purpose: shared page-reading and click primitives for the headless-browser robots, with credential-safe reporting (field length, never value).
- Problems: F-COM-007, F-COM-019.

#### COM-17 New-hire mailbox provisioning
- Location: `src/lib/new-hire-mailbox/` (19 files, 5,451 lines; `robot/turbify-joiner.ts` 1,936), `src/components/new-hire-mailbox/` (5 files), `app/api/new-hire-mailboxes/*` (5), page new-hire-mailboxes.
- Purpose: robot signs in to the Turbify admin console, creates the mailbox, reads the invitation, optionally mints an app password and hands it to Phoenix so "My email" works on day one; adoption of an existing mailbox (resets it) is a human, Super-Admin-only, dry-run-default action; scheduled pass is OFF by default (`PHOENIX_TURBIFY_JOINER_ENABLED`, `..._DRY_RUN`).
- Secrets (names only): `PHOENIX_TURBIFY_ADMIN_USER`, `PHOENIX_TURBIFY_ADMIN_PASSWORD`; initial password sealed on the task row, revealed only to Super Admin (`canReadInitialPassword`).
- Access: `new-hire-mailboxes` POST `assertPermission`; adopt, invite-inbox, app-password-controls, rehearsal require `canReadInitialPassword(role)` plus CSRF plus rate limit.
- Problems: F-COM-007, F-COM-019, F-COM-020.

#### COM-18 Mailbox offboarding
- Location: `src/lib/mailbox-offboarding/` (10 files, 2,817 lines), `src/components/mailbox-offboarding/mailbox-offboarding-workspace.tsx` (1,407), `app/api/mailbox-offboarding`, `app/api/cron/mailbox-offboarding-sweep`, page mailbox-offboarding.
- Purpose: a register of leaver mailboxes (`mailbox_offboarding_tasks`, rows are attestations), daily sweep opens missing tasks and alerts on overdue / forwarding lapsed / password reset with app passwords left alive; robot revokes in the console (OFF by default, dry-run by default).
- Problems: F-COM-003, F-COM-007.

#### COM-19 Company device register
- Location: `src/lib/devices/{service,types,bulk-import,device-identity,handover-queue,actor-names,...}.ts`, `src/components/devices/device-register-workspace.tsx` (2,042), `app/api/devices/{route,identity,import/*,action1/*}`, page `/devices`.
- Purpose: custody register (company_devices, device_assignments) with handover receipt, bulk import with dry run, Action1 confirm, identity lookup.
- Access: `company_devices` — Super Admin all; HR Operations read, create, update, export, import; CEO read and export (`permissions.ts:848-868`). Page redirects when unreadable; routes assert again.

#### COM-20 Tablet management server and rep tablets
- Location: `src/lib/devices/headwind/` (22 files, about 8,000 lines; `configurations.ts` 1,183, `enrollment.ts` 694, `locations.ts` 507), `rep-tablets-*`, `managed-tablets`, `tablet-*`, `android-*`, `rustdesk/`, `src/components/devices/{headwind-tablet-panel 1,435, rep-tablets-console 1,219, headwind-fleet 1,046, headwind-server-settings 827}`, `app/api/devices/{headwind/*, tablets/*, managed-play/*}`, pages `/devices/tablets`, `/devices/tablets/dashboard`, `/devices/managed-play`, `app/api/cron/tablet-fleet-watch`, `docker-compose.headwind.yml`, `infra/headwind-phoenix-actions`.
- Purpose: enrol and police the company rep tablets: enrolment codes per rule set, configurations and app links, wipe, screen lock reset, remote screen id (RustDesk), location history, fleet watch alert to the Super Admin alone.
- Access: all 27 Headwind/tablet mutation routes assert `company_devices:approve` (Super Admin only in effect); every call has a 30 s deadline (upload 5 min); a timeout answers 504 saying the action may have run.
- Infra: Headwind runs on Railway (europe-west4); `docker-compose.headwind.yml` is the optional self-hosted path with RustDesk relay; `infra/` holds `headwind-phoenix-actions`, `fly-standby`, `runtime-extras`, `phoenix-mcp`, `code-backup`.
- Problems: F-COM-005, F-COM-006, F-COM-021.

#### COM-21 Tablet screen recordings
- Location: `src/lib/devices/headwind/recordings.ts` (549), `app/api/devices/headwind/record`, `app/api/devices/recordings/upload`, migration `20261022170000_tablet_screen_recordings.sql`.
- Purpose: Super Admin presses Record; the tablet uploads an mp4/webm up to 256 MB to the private bucket `device-screen-recordings`; played back by signed URL (1 hour).
- Door design: per-recording token (hash only stored, single use, short window, atomic claim), Content-Length cap, per-address rate limit, slot pre-check, magic-byte check, route left out of the proxy matcher on purpose.
- Problems: F-COM-005, F-COM-006.

#### COM-22 WhatsApp
- Location: `app/api/webhooks/whatsapp` (508 lines), `src/lib/whatsapp-videos/` (5 files), `src/lib/whatsapp-inbox/`, `src/lib/approvals/urgent-whatsapp*.ts`, `src/lib/auth/password-setup-whatsapp.ts`, `src/lib/phoenix-crm/forecast-whatsapp.ts`, `src/lib/dispute-center/digest.ts`, recruitment inbound (about 180 files mention it, owned by the recruitment cluster), `app/api/cron/{approval-whatsapp-reminders, whatsapp-handset-reminder}`.
- Purpose: inbound candidate and video intake through the Meta Cloud API webhook; outbound approval reminders (max 8 a tick, one per person per Cairo day, none on Friday/Saturday), password-setup link, CRM forecast, dispute digest.
- Verification: GET handshake with verify token; POST `x-hub-signature-256` HMAC with app secret (no timestamp window — Meta sends none).
- Problems: F-COM-010.

#### COM-23 Support requests (portal)
- Location: `src/lib/support-requests/service.ts`, `app/api/support/requests`, portal pages contact-hr-support, support-requests, admin page support-requests.
- Problems: F-COM-022.

#### COM-24 Webhooks and integrations
- Location: `app/api/webhooks/{resend,brevo,sentry,whatsapp}`, `app/api/integrations/{telegram/*, cns-line/members, ftp-videos}`.
- Verification: Resend Svix HMAC plus 5-minute tolerance and per-account secrets; Brevo bearer; Sentry HMAC-SHA256 header; WhatsApp HMAC; Telegram secret header; CNS line members on its own token with no dev bypass; ftp-videos on cron secret. All fail closed when the secret is unset (500) except Telegram in development.
- Problems: F-COM-014.

#### COM-25 Notification crons
- Location: `app/api/notifications/{process,daily,birthdays,contract-renewals,holiday-confirmation}`, plus per-module crons. `daily` runs 22+ sub-jobs serially (vacation SLA, marketing SLA, recruitment, held notices, needs-you digest and weekly email, Telegram HR digest, outstation, excuses, resignation SLA, drift checks, rate-limit pruning, error pruning, closing report check, milestone notices, inactive users, probation milestone emails).
- Problems: F-COM-008, F-COM-013.


### Engineering, tests and CI — `modules/engineering.md`

#### ENG-01 — Code layout and layering

- **Location:** `app/` (routes), `src/lib/<domain>/` (business logic), `src/components/` (screens),
  `src/config/` (settings, navigation), `lib/utils.ts` (one stray file at the root).
- **Purpose:** the "domain-first" rule in `CLAUDE.md` — pages and handlers call domain services and
  never re-implement business rules.
- **State:** the rule holds almost everywhere. Only 34 files under `app/` call the
  database client directly (39 call sites, against 2,632 in `src`). Fifteen domain files import from
  the component layer, which is the wrong direction.
- **Problems:** F-ENG-001, F-ENG-002, F-ENG-003, F-ENG-013. **Audit status:** Audited (static).

#### ENG-02 — Type safety and lint

- **Location:** `tsconfig.json`, `eslint.config.mjs`.
- **State:** `strict: true`; 178 uses of `any` (170 in `src`, 8 in `app`), concentrated in the two
  CRM domains (46 in `src/lib/crm`, 31 in `src/lib/phoenix-crm`); 180 `eslint-disable` comments, of
  which 47 silence `react-hooks/set-state-in-effect`, 44 `no-explicit-any`, 42
  `react-hooks/exhaustive-deps` and 38 `no-img-element`; 49 `console.log`.
- **Problems:** F-ENG-006, F-ENG-007. **Audit status:** Audited (static).

#### ENG-03 — Input validation and error handling

- **Location:** every `route.ts`; `src/lib/http/api-errors.ts`.
- **State:** `zod` is declared as a runtime dependency and imported nowhere in `src` or `app`.
  Request bodies are cast (`(await request.json()) as {…}`) and checked by hand. Errors are mapped
  to status codes by matching the start of the message text (`"Forbidden:"`, the word
  "authentication") in a helper repeated per route file.
- **Problems:** F-ENG-004, F-ENG-005. **Audit status:** Partial — the pattern was read in a sample
  of handlers and confirmed by the repository-wide import count, not handler by handler.

#### ENG-04 — Rendering model and feedback states

- **Location:** `app/**/loading.tsx`, `error.tsx`; `src/components/`.
- **State:** 888 of 1,054 component files are client components; 13 of 731 files under `app`.
  `next/dynamic` appears in 26 files. 192 `loading.tsx`, 11 error boundaries (one of them
  `global-error.tsx`), no `not-found.tsx` anywhere.
- **Problems:** F-ENG-008, F-ENG-009. **Audit status:** Audited (static); bundle sizes not measured.

#### ENG-05 — Test suite

- **Location:** `tests/`, `tests/run-tests.ts`, `tests/e2e/`, `tests/synthetic/`.
- **State:** a hand-rolled runner — every test file exports a function that `run-tests.ts` imports
  and calls; there is no discovery, so an unregistered file never runs (a wiring test guards this).
  Of 2,853 files, 2,081 read repository source as text, 2,236 import application code, 1,546 do
  both, and 58 mention a database client. CI runs the suite in two parts of about 3.3 minutes each.
- **Problems:** F-ENG-010, F-ENG-011, F-ENG-012. **Audit status:** Partial — counted and sampled,
  not run.

#### ENG-06 — Continuous integration and release

- **Location:** `.github/workflows/` (24 files), `ci.yml` (1,349 lines).
- **State:** jobs `validate`, `static`, `unit` (two parts), `checks`, `release-gate`, `full-e2e`.
  The two required checks are `validate` and `checks`. A merge to `main` deploys; the new container
  stays un-ready until `release-gate` records the checks as passed for that commit. The production
  build is deliberately outside the gate.
- **Problems:** F-ENG-014, F-ENG-015. **Audit status:** Audited (read); no run was triggered.

#### ENG-07 — Migrations and schema management

- **Location:** `supabase/migrations/` (1,194 files), `supabase/*.sql` (63 loose files).
- **State:** migrations are applied by hand through the database tooling, never by a deploy; the
  ledger holds 1,549 rows against 1,194 files (see F-DB-010 in `database.md`).
- **Problems:** F-ENG-016, F-DB-010. **Audit status:** Partial — counted; individual migrations not
  read.

#### ENG-08 — Scripts, tooling and documentation

- **Location:** `scripts/` (299 entries), `package.json` (138 scripts), `docs/` (232 files).
- **State:** a large operational toolbox with no index; documentation is extensive and current but
  organised by incident and by date rather than by reader.
- **Problems:** F-ENG-017, F-ENG-018. **Audit status:** Partial — counted and sampled.

#### ENG-09 — External-call hygiene

- **Location:** every `src/lib` file that calls an outside service.
- **State:** 52 domain files make an outbound HTTP call; 48 carry a timeout or abort signal, four do
  not.
- **Problems:** F-ENG-019. **Audit status:** Audited (static).


## 5. Cross-cutting records without a module block

- **Interface consistency (UXS)** — the shared primitive layer, page anatomy, tables, forms, feedback
  states, accessibility, phone width, tokens and wording are recorded as sections A to K of
  `modules/ux-consistency.md`, with 18 findings.
- **Database (DB)** — the live schema inventory (tables, functions, policies, indexes, storage,
  scheduled jobs, snapshot schemas) is section 2 of `modules/database.md`, with 13 findings.

## 6. What this inventory does not cover

- The top-level application folder that the standing owner rule in `CLAUDE.md` freezes was not
  opened, assessed or listed.
- No page was loaded in a browser; every "Navigation entry" and "Access restrictions" field is read
  from code.
- "Database dependencies" list the tables and functions seen in code and migrations for that module;
  they are not a complete foreign-key map.
- Modules marked **Partial** had their largest files sampled rather than read end to end. Each
  cluster record's section 9 names exactly what was not reached.
