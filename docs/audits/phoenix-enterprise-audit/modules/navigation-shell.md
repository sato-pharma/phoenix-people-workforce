# Navigation, IA, the two shells, home pages, approvals and action hubs (prefix NAV)

Audit of 2026-11-13, read-only, worktree `_wt-enterprise-audit`. Method: the navigation config was loaded under the repo's alias loader and dumped per role (counts below are measured, not read off the file); the 516 page routes were reconciled against every navigation source by script; gating logic was read in `src/lib/navigation/active-path.ts` and `shell-mode.ts`. Nothing was run in a browser and no database row was read.

## 1. Cluster summary

Navigation is one 5,904-line config (`src/config/system-navigation.ts`) feeding three rails (admin, HR, portal catalog), plus a second, separately maintained portal sidebar built inside `employee-portal-layout.tsx`. A 12-domain presentation layer (`src/config/sidebar-domains.ts`) groups the admin rail. Gating is role plus permission plus page fence, evaluated in `getSections`.

What holds up: zero navigation hrefs point at a missing page (366 distinct destinations across every source, 0 dead); every resolved admin section is placed in exactly one domain (66 ids, 0 unplaced, 0 phantom); most of the eleven rulings in `docs/navigation-restructure.md` are pinned by tests; the approvals boards have dedicated inboxes with a residual inbox for the rest.

What does not: the portal carries two nav lists that have already drifted (F-NAV-001); the Super Admin rail grew to 235 rows after the 2026-09-05 hub promotion while the governing doc still says 47 (F-NAV-002); the logo link and landing page disagree for several seats (F-NAV-003); about 19 destinations are listed twice and several labels point at different pages (F-NAV-005, F-NAV-006); ten portal pages are orphaned mirrors of admin tools (F-NAV-008); workflow governance is split between the DB registry and five code-only tables, and the Workflow Control map covers eight domains (F-NAV-013).

Findings: 22 (0 Critical, 1 High, 11 Medium, 10 Low).

## 2. Module records

| ID | Module | Files | Role |
|---|---|---|---|
| NAV-01 | Navigation config | `src/config/system-navigation.ts` (5,904 lines) | Three seed arrays, 21 hub arrays, `promoteHubRows`, `navigationHomePathByMode` |
| NAV-02 | Gating and active path | `src/lib/navigation/active-path.ts`, `shell-mode.ts` | `navigationItemVisible`, `getSections`, `dedupeSectionsByHref`, `labelByRole`, shell mode |
| NAV-03 | Domain layer | `src/config/sidebar-domains.ts` (373 lines) | 12 domains over 66 admin sections |
| NAV-04 | Admin shell | `app/(admin)/layout.tsx`, `sidebar.tsx`, AppShell | Rail, search, command palette, favourites, personal layout |
| NAV-05 | Portal shell | `app/employee-portals/layout.tsx`, `employee-portal-layout.tsx`, `src/lib/employee-portal/navigation.ts`, `portal-chrome.ts`, `employee-portal-nav-registry.ts` | Own sidebar, own command bar, breadcrumbs, bottom bar |
| NAV-06 | HR shell | `proxy.ts` `/hr/*` rewrite, `hrNavigationSectionSeeds` | Third rail over the same pages |
| NAV-07 | Landing | `src/lib/auth/landing.ts`, `app/page.tsx`, `app/overview/page.tsx`, `portal-shell-roles.ts`, `portal-twins.ts` | Where each role lands, portal twin redirects |
| NAV-08 | Badges | `nav-badge.tsx`, `/api/approvals/badge-counts`, `loadBadgeCounts` | 11 badge keys |
| NAV-09 | Approvals hub | `src/lib/approvals-hub/`, `/admin/approvals/*` | Leave, excuse, plan inboxes, Stuck Approvals |
| NAV-10 | Action centre | `src/lib/action-center/`, `/admin/approvals-hub` | Residual "Other Approvals", My Requests, History |
| NAV-11 | Needs You | `src/lib/needs-you/sources.ts` (26 adapters, line 1360) | Super Admin board |
| NAV-12 | Workflow Control and registry | `src/lib/workflow-control/definitions.ts` (1,199 lines), `workflow_registry_modules` | Read-only map plus DB-governed transitions |
| NAV-13 | Notification bell | `in-app-notifications-bell.tsx`, `/api/notifications/in-app` | Topbar bell |

## 3. Feature list

- Three rails (admin, HR, portal) selected by `resolveShellNavigationMode`; `/hr/x` is a rewrite of `/x`.
- Twelve-domain drawer for the admin rail; collapsible sections; personal layout at `/admin/sidebar-layout`; pinned favourites.
- Sidebar search (admin only), Cmd+K palette (admin AppShell only), a separate portal command bar and portal rail filter.
- Hub promotion: a hub-door row becomes the hub's cards as headed bands (owner ruling 2026-09-05).
- Per-role labels (`labelByRole`), flat sidebar for SFE Manager, section drawers for the three HR seats.
- Approvals badges on 11 keys, batched by one endpoint.
- Portal breadcrumbs ("Section > Page"), bottom bar and profile grid from `PORTAL_NAV_REGISTRY`.
- Role landing pages; portal twins for portal-mode viewers who open an admin URL.
- Dedicated approval inboxes (vacation, excuse, plan), residual Other Approvals inbox, Stuck Approvals, Needs You board, Workflow Control map.

## A. Current structure, complete

Headline counts (measured from the loaded config):

| Source | Sections | Items | Unique destinations | Lines |
|---|---|---|---|---|
| Admin seeds (`adminNavigationSectionSeeds`) | 41 | 82 | 80 | 288-1705 |
| Admin as resolved (`adminNavigationSections`) | 66 | 251 | 235 | line 5904 |
| of which promoted bands | 25 | 124 | | `promoteHubRows` line 5838 |
| Portal sidebar as built (layout function) | 16 | 91 | 91 | `employee-portal-layout.tsx:339-759` |
| Portal catalog (`employeePortalNavigationSectionSeeds`) | 11 | 87 | 85 | 1706-2284 |
| HR (`hrNavigationSectionSeeds`) | 11 | 72 | 65 | 2285 on |
| Hub arrays | 21 | 193 cards | 189 | `hubPageItemGroups` line 5106 (20 groups) |
| Distinct href strings, all sources | | | 418 | |
| Destinations after normalising `/hr/x` to `/x` | | | 366 | |

Per-role resolved admin rails (sections / items / visual rows): Super Admin 58/235/280; CEO 38/85/102; SFE Manager 30/87/106; Finance Manager 18/21/23; HR Operations (admin) 17/40/52, (hr) 9/40/48; HR Resourcing (hr) 9/39/47; HR Administration (hr) 5/22/25; Financial Advisor 7/12/14.

Approvals rail section (`id: "approvals-hub"`, line 590), 11 rows: Leave Excuse and Plan Approvals, Expense Approvals (`/admin/outstation/expense-approvals`, Super Admin only), D.Orders Approvals, Marketing Inbox, Awareness Inbox, Other Approvals, Dispute Center, Calendar Disputes, Deduction Disputes (and others the promotion adds).

Full tables follow, generated from the config with line numbers.

### A.1 Mode 1 — Admin shell rail, as authored (`adminNavigationSectionSeeds`, lines 288-1705)

Counts read from the loaded config: **41 sections, 82 items, 80 unique destinations** (query strings ignored). Before the hub promotion described in A.2 this is the whole rail.

**Command Center** (section id `command-center`, 6 items, line 292)

| Label | Href | Gate | Line |
|---|---|---|---|
| Needs You | `/admin/needs-you` | roles: Super Admin | 309 |
| CEO Command Center | `/admin/ceo-command-center` | roles: CEO; perm: admin:read / overview:read | 310 |
| SFE Manager Overview | `/admin/sfe-command-center` | roles: SFE Manager; not: Super Admin, CEO; perm: admin:read / overview:read | 315 |
| Finance Overview | `/admin/finance-command-center` | roles: Finance Manager; not: Super Admin, CEO | 324 |
| Business Review | `/business-review` | roles: CEO, SFE Manager, Super Admin; perm: admin:read / overview:read | 325 |
| Command Center | `/admin` | not: CEO, SFE Manager, Finance Manager, HR Operations, HR Resourcing, HR Administration; perm: admin:read / overview:read | 338 |

**Organogram** (section id `organogram`, 1 item, line 362)

| Label | Href | Gate | Line |
|---|---|---|---|
| Organogram | `/organogram` | not: Marketing Manager; perm: organogram:read | 364 |

**Probation** (section id `ceo-probation`, 1 item, line 369)

| Label | Href | Gate | Line |
|---|---|---|---|
| Probation | `/admin/ceo-probation` | roles: CEO, HR Resourcing; perm: probation:read | 373 |

**Planning Calendar** (section id `ceo-company-calendar`, 1 item, line 389)

| Label | Href | Gate | Line |
|---|---|---|---|
| Planning Calendar | `/admin/weekly-plans/calendar` | roles: CEO, SFE Manager, Finance Manager; perm: weekly_plans:read | 411 |

**Hiring** (section id `ceo-recruitment-candidates`, 4 items, line 416)

| Label | Href | Gate | Line |
|---|---|---|---|
| My Candidates | `/recruitment/candidates` | roles: CEO, HR Resourcing; perm: hiring_interviews:read | 420 |
| Manager CV Engagement | `/recruitment/manager-engagement` | roles: CEO, HR Resourcing; perm: hiring_interviews:read | 426 |
| Medical Rep Hiring | `/recruitment/mr-hiring` | roles: CEO; not: Super Admin; perm: hiring_interviews:read | 431 |
| Hiring Analytics | `/recruitment/hiring-analytics` | perm: candidates:read | 441 |

**Employee 360** (section id `employee-360`, 1 item, line 452)

| Label | Href | Gate | Line |
|---|---|---|---|
| Employee 360 | `/employee-360` | not: Finance Manager; perm: employee_profile:read | 455 |

**Customer 360** (section id `customer-360`, 1 item, line 474)

| Label | Href | Gate | Line |
|---|---|---|---|
| Customer 360 | `/customer-360` | perm: sales:read | 477 |

**PM Product Master** (section id `pm-product-master`, 1 item, line 498)

| Label | Href | Gate | Line |
|---|---|---|---|
| PM Product Master | `/admin/pm-products` | roles: Super Admin, CEO; not: SFE Manager; perm: employee_profile:read | 501 |

**My Requests** (section id `my-requests`, 3 items, line 533)

| Label | Href | Gate | Line |
|---|---|---|---|
| Request Vacation | `/workspace/leave-management/vacation-request` | roles: SFE Manager, Finance Manager, Financial Advisor, HR Operations, HR Resourcing, HR Administration; not: Finance Manager; perm: leave:create | 547 |
| Submit Excuse | `/workspace/excuses` | roles: SFE Manager, Finance Manager, Financial Advisor, HR Operations, HR Resourcing, HR Administration; not: Finance Manager | 548 |
| My Workspace | `/workspace` | roles: SFE Manager, Finance Manager, Financial Advisor; perm: employee_profile:read | 569 |

**Approvals Hub** (section id `approvals-hub`, 11 items, line 590)

| Label | Href | Gate | Line |
|---|---|---|---|
| Leave Approvals | `/admin/approvals/vacation` | roles: Super Admin, CEO, Finance Manager, Financial Advisor; not: Finance Manager; perm: leave:read; badge: vacation-approvals-pending | 595 |
| Excuse Approvals | `/admin/approvals/excuse` | roles: Super Admin, CEO, Finance Manager, Financial Advisor; not: Finance Manager; perm: leave:read; badge: excuse-approvals-pending | 596 |
| Plan Approvals | `/admin/approvals/plan` | roles: Super Admin, CEO; perm: weekly_plans:read; badge: plan-approvals-pending | 601 |
| Expense Approvals | `/admin/outstation/expense-approvals` | roles: Super Admin; perm: expenses:read | 619 |
| D.Orders Approvals | `/admin/direct-orders?view=needs-action` | perm: direct_orders:read; badge: direct-orders-approvals-pending | 631 |
| Marketing Inbox | `/admin/marketing-requests/inbox` | roles: CEO, District Manager, Super Admin, SFE Manager, Finance Manager; badge: marketing-approvals-pending | 637 |
| Awareness Inbox | `/admin/market-awareness/inbox` | roles: CEO, Super Admin; perm: market_awareness:read; badge: market-awareness-approvals-pending | 639 |
| Other Approvals | `/admin/approvals-hub` | not: SFE Manager, Finance Manager; perm: leave:read; badge: approvals-hub-pending | 648 |
| Dispute Center | `/admin/disputes` | perm: attendance:read | 665 |
| Calendar Disputes | `/admin/private-calendar-disputes` | roles: Super Admin; badge: calendar-disputes-pending | 666 |
| Deduction Disputes | `/admin/deductions?tab=disputes` | roles: Super Admin, CEO, HR Operations; perm: deductions:read; badge: deduction-disputes-pending | 685 |

**Leave Management** (section id `finance-leave-management`, 1 item, line 701)

| Label | Href | Gate | Line |
|---|---|---|---|
| Leave Management | `/admin/finance-leave-management` | roles: Finance Manager; not: Super Admin, CEO | 703 |

**Resignations** (section id `finance-resignations`, 1 item, line 725)

| Label | Href | Gate | Line |
|---|---|---|---|
| Resignations | `/resignations` | roles: Finance Manager; not: Super Admin, CEO; perm: resignations:read | 727 |

**Payslips Center** (section id `finance-payslips-center`, 1 item, line 732)

| Label | Href | Gate | Line |
|---|---|---|---|
| Payslips Center | `/admin/payslips-center` | roles: Finance Manager; not: Super Admin, CEO; perm: payslips:read | 734 |

**Fingerprint Report** (section id `finance-fingerprint-report`, 1 item, line 742)

| Label | Href | Gate | Line |
|---|---|---|---|
| Fingerprint Report | `/workspace/fingerprint-report` | roles: Finance Manager; not: Super Admin, CEO; perm: attendance:read | 756 |

**Admin Tools** (section id `admin-tools`, 1 item, line 770)

| Label | Href | Gate | Line |
|---|---|---|---|
| Admin Tools | `/admin/admin-tools` | roles: Super Admin | 777 |

**Marketing Workspace** (section id `workspace-marketing-requests`, 2 items, line 789)

| Label | Href | Gate | Line |
|---|---|---|---|
| Marketing & ROI | `/admin/marketing-roi` | roles: Super Admin, CEO, SFE Manager, District Manager, Financial Advisor | 809 |
| Requests Workspace | `/workspace/marketing-requests` | roles: Super Admin, CEO, SFE Manager, Finance Manager, Financial Advisor | 847 |

**Compliance** (section id `people-management`, 3 items, line 917)

| Label | Href | Gate | Line |
|---|---|---|---|
| People Management | `/admin/people-management` | not: SFE Manager, Finance Manager; perm: leave:read / employees:read / vacancies:read / contracts:read / resignations:read / weekly_plans:read / support_requests:read; badge: approvals-hub-pending | 920 |
| Probation Tools | `/admin/probation-tools` | not: CEO; perm: probation:read | 974 |
| Field Compliance | `/admin/field-workforce-compliance` | not: SFE Manager; perm: hr_calendar:read | 979 |

**CV Tools** (section id `recruitment-hiring`, 10 items, line 994)

| Label | Href | Gate | Line |
|---|---|---|---|
| Recruitment & Hiring | `/admin/recruitment-hiring` | roles: Super Admin, HR Operations, HR Resourcing; perm: recruitment:read | 1001 |
| Screening Queue | `/recruitment/screening` | roles: Super Admin, HR Operations, HR Resourcing; perm: recruitment:read | 1032 |
| Returned CVs | `/recruitment/returned-cvs` | roles: Super Admin, HR Operations, HR Resourcing; perm: recruitment:read | 1038 |
| WhatsApp Applicants | `/recruitment/whatsapp-applicants` | roles: Super Admin, HR Operations, HR Resourcing; perm: recruitment:read | 1042 |
| Interview Calendar | `/recruitment/interview-calendar` | roles: Super Admin, HR Operations, HR Resourcing; perm: recruitment:read | 1049 |
| Medical Rep Hiring | `/recruitment/mr-hiring` | roles: Super Admin, HR Resourcing; perm: recruitment:read | 1055 |
| CV Sheet Links | `/recruitment/cv-lifecycle-sheet` | roles: Super Admin, HR Operations, HR Resourcing; perm: recruitment:export | 1066 |
| WhatsApp Templates | `/recruitment/whatsapp-templates` | roles: Super Admin, HR Resourcing; perm: recruitment:update | 1078 |
| WhatsApp Inbox | `/recruitment/whatsapp-inbox` | roles: Super Admin, HR Resourcing; perm: recruitment:update | 1085 |
| Job Posts | `/recruitment/job-posts` | roles: Super Admin, HR Resourcing; perm: recruitment:update | 1090 |

**Attendance Management** (section id `attendance-management`, 1 item, line 1107)

| Label | Href | Gate | Line |
|---|---|---|---|
| Attendance | `/attendance` | not: SFE Manager, Finance Manager, HR Administration; perm: employees:read / employees:update / attendance:read / hr_calendar:read | 1110 |

**Leave Management** (section id `leave-management`, 1 item, line 1148)

| Label | Href | Gate | Line |
|---|---|---|---|
| Leave Management | `/leave-management` | roles: Super Admin, CEO, HR Operations | 1150 |

**Vacation Sources** (section id `vacation-sources`, 1 item, line 1172)

| Label | Href | Gate | Line |
|---|---|---|---|
| Vacation Sources | `/admin/vacation-report` | roles: SFE Manager; not: Super Admin, CEO; perm: leave:read | 1174 |

**Company Activity Report** (section id `company-activity-report`, 1 item, line 1189)

| Label | Href | Gate | Line |
|---|---|---|---|
| Activity Report | `/admin/company-activity-report` | roles: SFE Manager; not: Super Admin, CEO; perm: leave:read | 1191 |

**Payroll Management** (section id `payroll`, 1 item, line 1205)

| Label | Href | Gate | Line |
|---|---|---|---|
| Payroll Management | `/admin/payroll-management` | not: SFE Manager, Finance Manager; perm: payroll:read / payslips:read / deductions:read | 1208 |

**Automated Payroll** (section id `automated-payroll`, 2 items, line 1232)

| Label | Href | Gate | Line |
|---|---|---|---|
| Automated Payroll | `/admin/automated-payroll` | roles: Super Admin | 1235 |
| Payroll — Finance | `/admin/automated-payroll/finance` | roles: CEO, Financial Advisor, Finance Manager, Super Admin | 1241 |

**Outstation Expenses** (section id `expenses-outstation`, 1 item, line 1265)

| Label | Href | Gate | Line |
|---|---|---|---|
| Outstation Expenses | `/admin/outstation-expenses` | roles: Super Admin, CEO | 1267 |

**Field Coaching** (section id `field-coaching`, 1 item, line 1279)

| Label | Href | Gate | Line |
|---|---|---|---|
| Field Coaching | `/admin/field-coaching` | perm: coaching:read / coaching:create / coaching_skills_survey:read / double_visit_analytics:read | 1282 |

**Early Birds** (section id `early-birds`, 2 items, line 1325)

| Label | Href | Gate | Line |
|---|---|---|---|
| Early Birds | `/admin/early-birds` | roles: Super Admin, CEO, SFE Manager, HR Resourcing; perm: early_birds:read | 1327 |
| Phoenix Ranks | `/admin/ranks` | roles: Super Admin, CEO, SFE Manager, HR Resourcing; perm: early_birds:read | 1329 |

**CRM** (section id `crm`, 1 item, line 1377)

| Label | Href | Gate | Line |
|---|---|---|---|
| CRM | `/admin/crm-tools` | not: Finance Manager; perm: crm_visits:read / double_visit_analytics:read / hr_calendar:read | 1391 |

**Source of Sales** (section id `sales-source-of-sales`, 1 item, line 1399)

| Label | Href | Gate | Line |
|---|---|---|---|
| Source of Sales | `/sales/source-of-sales-tools` | not: Marketing Manager; perm: sales:read | 1411 |

**Sales vs Target** (section id `sales-vs-target-module`, 5 items, line 1428)

| Label | Href | Gate | Line |
|---|---|---|---|
| Sales vs Target | `/sales/vs-target` | roles: Super Admin, SFE Manager, CEO; perm: sales:read | 1430 |
| Rankings | `/sales/rankings` | roles: Super Admin, SFE Manager, CEO; perm: sales:read | 1436 |
| Make It Happen | `/sales/make-it-happen` | roles: Super Admin, SFE Manager; perm: sales:read | 1440 |
| Daily Forecast | `/admin/field-crm?tab=forecast` | roles: Super Admin, CEO, SFE Manager; perm: phoenix_crm:read | 1446 |
| Field Absence Calendar | `/admin/field-absence` | roles: Super Admin, CEO, SFE Manager; perm: field_absence:read | 1451 |

**Direct Orders** (section id `sales-direct-orders`, 1 item, line 1456)

| Label | Href | Gate | Line |
|---|---|---|---|
| Direct Orders | `/admin/direct-orders` | perm: direct_orders:read; badge: direct-orders-needs-action | 1469 |

**Weekly Sales** (section id `sales-weekly-module`, 1 item, line 1480)

| Label | Href | Gate | Line |
|---|---|---|---|
| Weekly Sales | `/sales/weekly-tools` | not: Marketing Manager; perm: weekly_sales:read | 1482 |

**Targets** (section id `sales-targets-module`, 1 item, line 1490)

| Label | Href | Gate | Line |
|---|---|---|---|
| Targets | `/sales/targets` | roles: Super Admin, SFE Manager, CEO; perm: sales:read | 1496 |

**Spotlight** (section id `sales-spotlight-module`, 2 items, line 1508)

| Label | Href | Gate | Line |
|---|---|---|---|
| Spotlight | `/spotlight` | roles: Super Admin, CEO, HR Resourcing; perm: spotlight:read | 1511 |
| Award cheques | `/spotlight/cheques` | roles: Super Admin, CEO; perm: spotlight:export | 1512 |

**Milestones** (section id `people-milestones-module`, 1 item, line 1524)

| Label | Href | Gate | Line |
|---|---|---|---|
| Milestones | `/milestones` | roles: Super Admin, HR Resourcing; perm: milestones:read | 1527 |

**Monthly Closing** (section id `monthly-closing`, 2 items, line 1540)

| Label | Href | Gate | Line |
|---|---|---|---|
| Monthly Closing | `/sales/monthly-closing` | roles: Super Admin, CEO; perm: sales:read | 1568 |
| Monthly Closing | `/admin/analytics/monthly-closing/details` | roles: Finance Manager; not: Super Admin, CEO; perm: sales:read | 1590 |

**Master Data** (section id `master-data`, 1 item, line 1615)

| Label | Href | Gate | Line |
|---|---|---|---|
| Master Data | `/admin/master-data` | roles: Super Admin, SFE Manager | 1626 |

**Production Planner** (section id `production-planning`, 1 item, line 1641)

| Label | Href | Gate | Line |
|---|---|---|---|
| Production Planner | `/admin/production-planning` | roles: Super Admin, CEO, Finance Manager; perm: production_planning:read | 1644 |

**Verified Captures** (section id `verified-captures`, 1 item, line 1661)

| Label | Href | Gate | Line |
|---|---|---|---|
| Verified Captures | `/admin/verified-captures` | roles: Super Admin, SFE Manager | 1663 |

**Access & Communication** (section id `access-communication`, 1 item, line 1676)

| Label | Href | Gate | Line |
|---|---|---|---|
| Access & Comms | `/admin/access-communication` | not: CEO; perm: admin_access:read / communication:read | 1679 |

**Pharmacovigilance** (section id `pharmacovigilance`, 2 items, line 1690)

| Label | Href | Gate | Line |
|---|---|---|---|
| Pharmacovigilance | `/admin/pharmacovigilance` | not: Finance Manager | 1696 |
| Report It | `/admin/report-it/new` | roles: Finance Manager; not: Super Admin | 1700 |

### A.2 Mode 1 — Admin rail as resolved (`adminNavigationSections` = `promoteHubRows(seeds)`, line 5904)

`promoteHubRows` removes every hub-door row (a rail row that opened a page of cards) and inserts that hub's cards as headed bands (owner ruling 2026-09-05, `system-navigation.ts:5133`). Result for the unfiltered config: **66 sections, 251 items, 235 unique destinations**. 25 of the 66 sections are new bands created by promotion (124 items); the other 41 are authored seeds, some with their hub rows removed. Each promoted band carries a `gate` chain = the hub row's own gate AND-ed with each card's gate; the card gates are the ones in A.5.

| Promoted band (section id) | Heading | Items (label -> href) |
|---|---|---|
| `admin-tools-comms` | Email & Notifications | Email Control Center -> `/admin/email-control-center`; Notification Recipients -> `/admin/notification-recipients`; Distribution Lists -> `/admin/distribution-lists`; Sato Email Composer -> `/admin/sato-email`; CEO Email Composer -> `/admin/ceo-email`; Notification Confidence -> `/admin/notification-confidence`; Email Delivery -> `/admin/notifications/email`; Email Activity -> `/admin/notifications/email-tracking`; Mailbox Compliance -> `/admin/mailbox-monitor` |
| `admin-tools-data` | Data & Maintenance | Audit Logs -> `/admin/logs`; Data Backup -> `/admin/data-backup`; System Cleanup -> `/admin/system-cleanup`; Workflow Control -> `/admin/workflow-control` |
| `admin-tools-personal` | My Tools | Navigation Layout -> `/admin/sidebar-layout`; View as Seat -> `/admin/view-as-seat`; Dev Preview (Real Data) -> `/admin/dev-preview` |
| `hub-marketing-roi` | ROI | ROI Tracker -> `/admin/marketing-roi-tracker`; ROI Dashboard -> `/admin/sales-marketing-intelligence`; ROI Tracking -> `/admin/marketing-requests/roi-tracking`; Manager Scorecard -> `/admin/marketing-requests/manager-scorecard`; Marketing ROI Report -> `/admin/marketing-roi-report`; PM Product Master -> `/admin/pm-products` |
| `hub-marketing-requests` | Requests & Inbox | Marketing Requests -> `/admin/marketing-requests`; All Marketing Requests -> `/admin/marketing-requests/all`; Bulk Upload -> `/admin/marketing-requests/bulk-upload`; Finance Ageing -> `/admin/marketing-requests/finance-ageing`; CEO Approvals -> `/admin/marketing-requests/ceo-approvals`; Doctor-List Check -> `/admin/marketing-requests/list-check`; Market Awareness -> `/admin/market-awareness`; Marketing Functions -> `/admin/marketing-functions`; Field Visit Feedback -> `/admin/marketing-feedback`; Visual Aids -> `/admin/visual-aids` |
| `hub-marketing-control` | Validation & Control | Coverage Report -> `/admin/marketing-requests/coverage-report`; Customer Validation -> `/admin/marketing-requests/validation`; Marketing Control -> `/admin/marketing-requests/control` |
| `hub-people-management` | Employee Records | Employees -> `/employees`; Record Gaps -> `/employees/record-gaps`; Contract Renewal -> `/contracts`; Resignations -> `/resignations`; Retention Register -> `/retention`; Mailbox Revocation -> `/mailbox-offboarding`; New Hire Mailboxes -> `/new-hire-mailboxes`; Device Custody -> `/devices`; Managed Google Play -> `/devices/managed-play`; Rep Tablets -> `/devices/tablets`; Tablet Dashboard -> `/devices/tablets/dashboard` |
| `hub-people-reports` | HR Reports | Vacancies Report -> `/reports/vacancies`; Company Vacations -> `/admin/vacation-report`; Company Activity Report -> `/admin/company-activity-report` |
| `hub-people-plans` | Plans & Support | Weekly / Monthly Plans -> `/admin/weekly-plans`; HR Support Requests -> `/admin/support-requests`; Business Card Requests -> `/admin/business-card-requests` |
| `hub-people-cv-lookup` | Candidate CVs | CV Lookup -> `/cv-lookup` |
| `hub-probation-tools` | Probation Tools | Probation Cases -> `/probation`; Probation Dashboard -> `/probation/dashboard`; Probation Analytics -> `/probation/analytics`; Probation Settings -> `/admin/probation-settings` |
| `hub-recruitment-hiring` | Recruitment & Hiring | Recruitment -> `/recruitment`; CV Database -> `/cv-database`; Job Offers -> `/offers`; Hiring Documents -> `/hiring-documents`; HR Forms -> `/hiring-pack`; Business Cards -> `/business-cards` |
| `hub-recruitment-pipeline` | CV Pipeline | Inbound Intake Health -> `/recruitment/intake-health`; Missing Contact Details -> `/recruitment/contact-review`; WhatsApp Replies -> `/recruitment/whatsapp-replies` |
| `attendance-management-calendars` | Calendars | HR Calendar -> `/hr-calendar`; HR Reminders -> `/hr-reminders`; Company Calendar -> `/admin/company-calendar`; Private Calendars -> `/admin/private-calendars`; Holiday Calendar -> `/attendance/holiday-calendar`; Planning Calendar -> `/admin/weekly-plans/calendar` |
| `attendance-management-setup` | Attendance Setup | Device User Mapping -> `/attendance/device-user-mapping`; Attendance Policies -> `/attendance/policies` |
| `expenses-outstation-records` | Expense Records | Expenses Dashboard -> `/admin/outstation/expenses/dashboard`; Historical Upload -> `/admin/outstation/expenses`; Outstation Policy -> `/admin/outstation/policy` |
| `crm-integrity` | CRM Data Quality | Double Visit Analytics -> `/admin/double-visit-analytics`; Double Visit Integrity -> `/admin/double-visit-data-integrity`; Brick Coverage -> `/admin/brick-coverage`; Field Compliance -> `/admin/field-workforce-compliance`; Field Activity -> `/admin/field-activity`; Location Integrity -> `/admin/phoenix-crm/integrity`; Duplicate Customers -> `/admin/phoenix-crm/duplicates`; Master List -> `/admin/phoenix-crm/master-list`; Refused Readings -> `/admin/phoenix-crm/refused-readings`; Visits Held for SFE -> `/admin/phoenix-crm/far-visit-holds`; Visits archive -> `/admin/phoenix-crm/visits-archive`; Place Checks -> `/admin/field-crm/validation-reviews`; Visit Recording -> `/admin/field-crm/visit-recording`; Polyclinic Caps -> `/admin/field-crm/venue-caps`; Rep Exceptions -> `/admin/field-crm/rep-exceptions`; New Hire Accounts -> `/admin/field-crm/new-hire-accounts`; Load a Customer List -> `/admin/phoenix-crm/list-template`; Customer Links -> `/admin/customer-links` |
| `sales-sos-imports` | Sales Imports | Sales Upload -> `/sales/upload`; Sales Import (Advanced) -> `/sales/import`; SoS Magic -> `/sales/normalizer`; Missing Data -> `/sales/missing-data` |
| `sales-sos-mapping` | Sales Mapping | SoS Mapping -> `/sales/mapping-database`; Master Database -> `/sales/database-mapping`; Territory Management -> `/sales/territory-management`; Distributor Profiles -> `/sales/distributor-profiles` |
| `sales-sos-integrity` | Sales Integrity | Sales Diagnostics -> `/sales/diagnostics`; Sales Truth Check -> `/sales/truth-check` |
| `sales-direct-orders-pharmacies` | Direct Order Pharmacies | Pharmacy Registry -> `/admin/direct-orders/pharmacies`; Pharmacy Validation -> `/admin/direct-orders/validations`; Pharmacy Variances -> `/admin/direct-orders/pharmacy-variances`; Duplicate Cleanup -> `/admin/direct-orders/cleanup` |
| `sales-direct-orders-setup` | Direct Order Setup | Bonus & Discount Caps -> `/admin/direct-orders/caps`; Direct Reconciliation -> `/admin/direct-orders/reconciliation` |
| `hub-customers-database` | Customers Database | Pharmacy Search -> `/admin/pharmacy-search`; Customer Directory -> `/sales/customer-directory`; Customer Mapping -> `/sales/customer-mapping`; Pharmacy Master -> `/admin/pharmacy-master`; Customer Database -> `/admin/marketing-requests/customer-database`; Validated Customers -> `/admin/marketing-requests/validated-customers` |
| `access-communication-templates` | Comms Templates | Email Composer -> `/admin/email-reply-composer`; Email Templates -> `/admin/email-templates`; Telegram -> `/admin/notifications/telegram`; Telegram Templates -> `/admin/notifications/telegram/templates`; Notification Confidence -> `/admin/notification-confidence` |
| `hub-pharmacovigilance` | Pharmacovigilance | Reports Dashboard -> `/admin/report-it`; Report It -> `/admin/report-it/new` |

Seed sections whose hub row was removed or kept as a module anchor, with the items they still hold after promotion:

| Section id | Heading | Items after promotion |
|---|---|---|
| `admin-tools` | Platform Health | 4 (authored 1) |
| `workspace-marketing-requests` | Marketing Workspace | 1 (authored 2) |
| `people-management` | Compliance | 1 (authored 3) |
| `recruitment-hiring` | CV Tools | 9 (authored 10) |
| `attendance-management` | Attendance Reports | 8 (authored 1) |
| `leave-management` | Leave Management | 3 (authored 1) |
| `payroll` | Payroll Management | 7 (authored 1) |
| `expenses-outstation` | Expense Desk | 3 (authored 1) |
| `field-coaching` | Field Coaching | 4 (authored 1) |
| `crm` | CRM Boards | 9 (authored 1) |
| `sales-source-of-sales` | Closing & Achievement | 5 (authored 1) |
| `sales-direct-orders` | Order Desk | 6 (authored 1) |
| `sales-weekly-module` | Weekly Sales | 6 (authored 1) |
| `master-data` | Master Data | 2 (authored 1) |
| `access-communication` | Access Control | 5 (authored 1) |
| `pharmacovigilance` | Pharmacovigilance | 1 (authored 2) |

### A.3 The 12-domain presentation layer over the admin rail

`src/config/sidebar-domains.ts` (373 lines) places every one of the 66 resolved admin section ids in exactly one of **12 domains** (Overview, Approvals Hub, Requests, People, Hiring, Time & Leave, Payroll, Sales, Orders & CRM, Marketing, Platform, Master Data). It holds no hrefs or gates. A script run over the file confirms 66 ids listed, 66 unique, 0 resolved ids unplaced, 0 phantom ids. The file's own header says "eleven groups"/"ELEVEN DOORS" (lines 29, 65) but the array has twelve entries since the Approvals Hub domain was split out on 2026-10-08 (finding F-NAV-017).

### A.4 Mode 2 — Employee-portal rail

There are **two** hand-maintained portal lists (finding F-NAV-005). The one a person actually sees is built by `buildEmployeePortalSections` in `src/components/employee-portal/employee-portal-layout.tsx` (function at line 339, items gated by about 100 `show…Tab` visibility flags computed in `src/lib/employee-portal/navigation.ts`). The second is the catalog in `system-navigation.ts` (`employeePortalNavigationSectionSeeds`), read only by the command palette, the document-title resolver and the module-lock catalog.

#### A.4.1 The portal sidebar as built (layout function): **16 sections, 91 items, 91 unique destinations**


**Training Manager** (layout line 441, 5 items)

| Label | Href | Visibility flag | Badge | Line |
|---|---|---|---|---|
| Overview | `/employee-portals/training-manager` | `showTrainingManagerDashboardTab` |  | 443 |
| Coaching Dashboard | `/employee-portals/training-manager/coaching` | `showTrainingManagerDashboardTab` |  | 444 |
| Field Coaching | `/employee-portals/training-manager/field-coaching` | `showTrainingManagerFieldCoachingTab` |  | 445 |
| Rep Achievement | `/employee-portals/training-manager/rep-achievement` | `showTrainingManagerDashboardTab` |  | 446 |
| Weekly Plan | `/employee-portals/field-crm/plan` | `showTrainingManagerWeeklyPlanTab` |  | 450 |

**Phoenix CRM** (layout line 465, 5 items)

| Label | Href | Visibility flag | Badge | Line |
|---|---|---|---|---|
| Phoenix CRM | `/employee-portals/field-crm` | `showPhoenixCrmTab` |  | 474 |
| Place checks | `/employee-portals/place-checks` | `showTeamPlaceChecksTab` |  | 484 |
| Visit report | `/employee-portals/visit-report` | `showTeamPlaceChecksTab` |  | 489 |
| Double visit requests | `/employee-portals/double-visit-requests` | `showDoubleVisitRequestsTab` |  | 495 |
| My map | `/employee-portals/my-map` | `showMyMapTab` |  | 499 |

**My Workspace** (layout line 503, 10 items)

| Label | Href | Visibility flag | Badge | Line |
|---|---|---|---|---|
| Command Center | `/employee-portals` | `showDashboardTab` |  | 505 |
| Interview Calendar | `/employee-portals/interview-calendar` | `showInterviewCalendarTab` |  | 508 |
| Organogram | `/employee-portals/organogram` | `showOrganogramTab` |  | 509 |
| Employee 360 | `/employee-portals/employee-360` | `showOrganogramTab` |  | 511 |
| Business Review | `/employee-portals/business-review` | `showBusinessReviewTab` |  | 513 |
| Private Calendar | `/employee-portals/private-calendar` | `showPrivateCalendarTab` |  | 516 |
| Weekly / Monthly Plan | `/employee-portals/plans` | `showPlansTab` |  | 517 |
| Planning Calendar | `/employee-portals/plans/calendar` | `showPlanningCalendarTab` |  | 518 |
| Production Planner | `/employee-portals/production-planning` | `showProductionPlanningTab` |  | 522 |
| PV Training Evidence | `/employee-portals/pv-training-evidence` | `showPvTrainingEvidenceTab` |  | 525 |

**Social** (layout line 532, 4 items)

| Label | Href | Visibility flag | Badge | Line |
|---|---|---|---|---|
| Business Cards | `/employee-portals/business-cards` | always |  | 535 |
| Email Signature | `/employee-portals/email-signature` | always |  | 537 |
| My Milestones | `/employee-portals/milestones` | `showMilestonesTab` |  | 540 |
| Spotlight | `/employee-portals/spotlight` | `showSpotlightTab` |  | 543 |

**Approvals Hub** (layout line 547, 6 items)

| Label | Href | Visibility flag | Badge | Line |
|---|---|---|---|---|
| Leave Approvals | `/employee-portals/approvals/vacation` | `showVacationApprovalsTab` | vacation-approvals-pending | 549 |
| Excuse Approvals | `/employee-portals/approvals/excuse` | `showExcuseApprovalsTab` | excuse-approvals-pending | 550 |
| Plan Approvals | `/employee-portals/approvals/plan` | `showPlanApprovalsTab` | plan-approvals-pending | 551 |
| Marketing Inbox | `/employee-portals/marketing-requests/inbox` | `showMarketingInboxTab` | marketing-approvals-pending | 552 |
| Awareness Inbox | `/employee-portals/market-awareness/inbox` | `showMarketAwarenessInboxTab` | market-awareness-approvals-pending | 553 |
| Other Approvals | `/employee-portals/approvals-hub` | `showActionsTab` | approvals-hub-pending | 554 |

**Sales Data** (layout line 558, 6 items)

| Label | Href | Visibility flag | Badge | Line |
|---|---|---|---|---|
| Source of Sales | `/employee-portals/source-of-sales` | `showSourceOfSalesTab` |  | 560 |
| Weekly Sales | `/employee-portals/weekly-sales` | `showWeeklyTab` |  | 561 |
| Weekly Stock | `/employee-portals/weekly-stock` | `showWeeklyStockTab` |  | 562 |
| Sales Drilldown | `/employee-portals/territory-drilldown` | `showTerritoryDrilldownTab` |  | 563 |
| Direct Orders | `/employee-portals/direct-orders` | `showDirectOrdersTab` | direct-orders-needs-action | 566 |
| Area Direct Orders | `/employee-portals/direct-orders-in-my-area` | `showAreaDirectOrdersTab` |  | 569 |

**Performance** (layout line 573, 9 items)

| Label | Href | Visibility flag | Badge | Line |
|---|---|---|---|---|
| Sales vs Target | `/employee-portals/sales-vs-target` | `showSalesVsTargetTab` |  | 576 |
| Monthly Closing | `/employee-portals/monthly-closing` | `showMonthlyClosingTab` |  | 577 |
| Performance Review | `/employee-portals/monthly-closing/performance-review` | `showPerformanceReviewTab` |  | 579 |
| Team Performance | `/employee-portals/team-performance` | `showTeamPerformanceTab` |  | 580 |
| MRs Performance | `/employee-portals/med-reps-performance` | `showMedRepsPerformanceTab` |  | 581 |
| DSMs Performance | `/employee-portals/dsms-performance` | `showDsmsPerformanceTab` |  | 582 |
| Incentive | `/employee-portals/incentive` | `showIncentiveTab` |  | 583 |
| Probation Tracker | `/employee-portals/probation` | `showProbationTab` |  | 584 |
| Coaching Skills Survey | `/employee-portals/coaching-skills-survey` | `showCoachingSkillsSurveyTab` |  | 587 |

**Forecast & Target** (layout line 591, 3 items)

| Label | Href | Visibility flag | Badge | Line |
|---|---|---|---|---|
| Make It Happen | `/employee-portals/make-it-happen` | `showMakeItHappenTab` |  | 593 |
| Daily Forecast | `/employee-portals/field-crm/forecast` | `showDailyForecastTab` |  | 598 |
| Targets | `/employee-portals/targets` | `showTargetsTab` |  | 601 |

**Recruitment** (layout line 605, 4 items)

| Label | Href | Visibility flag | Badge | Line |
|---|---|---|---|---|
| Vacancies | `/employee-portals/vacancies` | `showVacanciesTab` |  | 607 |
| My Candidates | `/employee-portals/recruitment-candidates` | `showMyCandidatesTab` |  | 609 |
| Territory Management | `/employee-portals/territory-management` | `showTerritoryManagementTab` |  | 611 |
| Manager CV Engagement | `/employee-portals/recruitment-engagement` | `showManagerEngagementTab` |  | 613 |

**Field Work** (layout line 619, 10 items)

| Label | Href | Visibility flag | Badge | Line |
|---|---|---|---|---|
| My Visits | `/employee-portals/visits` | `showMyVisitsTab` |  | 622 |
| Early Birds | `/employee-portals/early-birds` | `showEarlyBirdsTab` |  | 623 |
| Phoenix Ranks | `/employee-portals/ranks` | `showRanksTab` |  | 625 |
| CRM | `/employee-portals/crm` | `showCrmMasterTab` |  | 627 |
| Reps List | `/employee-portals/reps-list` | `showRepsListTab` |  | 628 |
| DV Planner | `/employee-portals/dv-planner` | `showDoubleVisitReportTab` |  | 629 |
| Double Visit Report | `/employee-portals/double-visit-report` | `showDoubleVisitReportTab` |  | 630 |
| Field Activity | `/employee-portals/field-activity` | `showFieldActivityTab` |  | 640 |
| Team Calendar | `/employee-portals/team-calendar` | `showTeamCalendarTab` |  | 643 |
| Field Absence Calendar | `/employee-portals/field-absence` | `showFieldAbsenceTab` |  | 646 |

**KPIs** (layout line 655, 4 items)

| Label | Href | Visibility flag | Badge | Line |
|---|---|---|---|---|
| Summary | `/employee-portals/kpis` | `showKpisTab` |  | 657 |
| Frequency | `/employee-portals/kpis/frequency` | `showKpisTab` |  | 658 |
| Coverage | `/employee-portals/kpis/coverage` | `showKpisTab` |  | 659 |
| Call Rate | `/employee-portals/kpis/call-rate` | `showKpisTab` |  | 660 |

**Marketing & ROI** (layout line 664, 11 items)

| Label | Href | Visibility flag | Badge | Line |
|---|---|---|---|---|
| Customer Validation | `/employee-portals/marketing-requests/validation` | `showMarketingValidationTab` |  | 668 |
| Marketing Requests | `/employee-portals/marketing-requests` | `showMarketingRequestsTab` |  | 669 |
| ROI Tracker | `/employee-portals/roi-tracker` | `showMarketingRoiTrackingTab\|showMarketingCoverageReportTab` |  | 673 |
| Market Awareness | `/employee-portals/market-awareness` | `showMarketAwarenessTab` |  | 675 |
| Marketing Functions | `/employee-portals/marketing-functions` | `showMarketingFunctionsTab` |  | 677 |
| Field Visit Feedback | `/employee-portals/marketing-feedback` | `showMarketingFeedbackTab` |  | 678 |
| ROI Dashboard | `/employee-portals/roi` | `showRoiIntelligenceTab` |  | 680 |
| Marketing Control | `/employee-portals/marketing-requests/control` | `showMarketingControlTab` |  | 681 |
| All Marketing Requests | `/employee-portals/marketing-requests/all` | `showMarketingAllRequestsTab` |  | 683 |
| CEO Approvals | `/employee-portals/marketing-requests/ceo-approvals` | `showMarketingCeoApprovalsTab` |  | 685 |
| Customer Database | `/employee-portals/marketing-requests/customer-database` | `showMarketingCustomerDatabaseTab` |  | 686 |

**Payroll** (layout line 690, 3 items)

| Label | Href | Visibility flag | Badge | Line |
|---|---|---|---|---|
| Payslips | `/employee-portals/payslips` | always |  | 692 |
| Deductions | `/employee-portals/deductions` | `showDeductionsTab` |  | 693 |
| My Disputes | `/employee-portals/disputes` | `showDeductionsTab` |  | 697 |

**Outstation Expenses** (layout line 701, 5 items)

| Label | Href | Visibility flag | Badge | Line |
|---|---|---|---|---|
| My Outstation Expenses | `/employee-portals/expenses` | `showMedicalRepExpensesTab` |  | 703 |
| Expense Dashboard | `/employee-portals/expense-dashboard` | `showExpenseDashboardTab` |  | 704 |
| Expense Submissions | `/employee-portals/expense-submissions` | `showExpenseSubmissionsTab` |  | 705 |
| Submit Expense | `/employee-portals/submit-expense` | `showExpenseActionTab` |  | 706 |
| Team Expenses | `/employee-portals/team-expenses` | `showTeamExpensesTab` |  | 707 |

**Leaves Management** (layout line 711, 4 items)

| Label | Href | Visibility flag | Badge | Line |
|---|---|---|---|---|
| Vacation Request | `/employee-portals/vacation-request` | always |  | 713 |
| Vacation Report | `/employee-portals/vacation-report` | always |  | 714 |
| Excuses | `/employee-portals/excuses` | `showExcusesTab` |  | 715 |
| Attendance Analytics | `/employee-portals/fingerprint-analytics` | `showFingerprintReportTab` |  | 716 |

**Other** (layout line 720, 2 items)

| Label | Href | Visibility flag | Badge | Line |
|---|---|---|---|---|
| Report It | `/employee-portals/report-it` | `showReportItDashboardTab\|showReportItTab` |  | 725 |
| Request Support | `/employee-portals/contact-hr-support` | `showSupportTab` |  | 726 |

#### A.4.2 The portal catalog in `system-navigation.ts` (lines 1706-2284): **11 sections, 87 items, 85 unique destinations**

**Medical Rep Portal** (section id `employee-portal`, 25 items, line 1708)

| Label | Href | Gate | Line |
|---|---|---|---|
| Overview | `/employee-portals` | not: Training Manager; perm: employee_profile:read | 1710 |
| Employee 360 | `/employee-portals/employee-360` | perm: employee_profile:read | 1711 |
| Private Calendar | `/employee-portals/private-calendar` | perm: employee_profile:read | 1712 |
| My Milestones | `/employee-portals/milestones` | roles: Medical Rep; perm: employee_profile:read | 1717 |
| Weekly / Monthly Plans | `/employee-portals/plans` | roles: District Manager, Regional Manager, National Sales Manager, Product Manager, Group Product Manager, Marketing Manager, Manager; perm: weekly_plans:read | 1718 |
| Organogram | `/employee-portals/organogram` | roles: District Manager, National Sales Manager, Regional Manager, Product Manager, Group Product Manager, Marketing Manager, Training Manager; perm: organogram:read | 1724 |
| Vacancies Report | `/employee-portals/vacancies` | roles: District Manager, Regional Manager, National Sales Manager, Product Manager, Group Product Manager, Marketing Manager, Training Manager; perm: vacancies:read | 1725 |
| My Candidates | `/employee-portals/recruitment-candidates` | roles: District Manager, Regional Manager, National Sales Manager, Manager, Product Manager, Group Product Manager, Marketing Manager; perm: hiring_interviews:read | 1726 |
| Manager CV Engagement | `/employee-portals/recruitment-engagement` | roles: National Sales Manager; perm: hiring_interviews:read | 1733 |
| Probation | `/employee-portals/probation` | roles: District Manager, Regional Manager, National Sales Manager, Product Manager, Group Product Manager, Marketing Manager, Training Manager, Manager; perm: probation:read | 1734 |
| Coaching Dashboard | `/employee-portals/training-manager` | roles: Training Manager; perm: coaching:read | 1737 |
| Coaching Skills Survey | `/employee-portals/coaching-skills-survey` | roles: District Manager, Regional Manager, National Sales Manager, Training Manager; perm: coaching_skills_survey:read | 1739 |
| Field Coaching | `/employee-portals/training-manager/field-coaching` | roles: Training Manager; perm: coaching:read | 1740 |
| Rep Achievement | `/employee-portals/training-manager/rep-achievement` | roles: Training Manager; perm: rep_product_achievement:read | 1742 |
| Weekly Plan | `/employee-portals/field-crm/plan` | roles: Training Manager; perm: phoenix_crm:read | 1744 |
| My Coaching Reports | `/employee-portals/coaching` | roles: Medical Rep; perm: coaching:read | 1745 |
| Team Coaching Reports | `/employee-portals/coaching` | roles: District Manager, National Sales Manager; perm: coaching:read | 1746 |
| HR Support | `/employee-portals/contact-hr-support` | perm: support_requests:create | 1747 |
| My Outstation Expenses | `/employee-portals/expenses` | roles: Medical Rep; perm: expenses:read | 1748 |
| Expense Dashboard | `/employee-portals/expense-dashboard` | roles: District Manager, Regional Manager, National Sales Manager, Product Manager, Group Product Manager, Marketing Manager, Training Manager, Manager; perm: expenses:read | 1749 |
| Expense Submissions | `/employee-portals/expense-submissions` | roles: Finance Manager, CEO; perm: expenses:read | 1750 |
| Submit Expense | `/employee-portals/submit-expense` | roles: District Manager, Regional Manager, National Sales Manager, Product Manager, Group Product Manager, Marketing Manager; perm: outstation:create | 1751 |
| Team Expenses | `/employee-portals/team-expenses` | roles: National Sales Manager; perm: expenses:read | 1752 |
| Early Birds | `/employee-portals/early-birds` | roles: Medical Rep, District Manager, Regional Manager, National Sales Manager, Product Manager, Group Product Manager, Marketing Manager, Training Manager; perm: early_birds:read | 1756 |
| Phoenix Ranks | `/employee-portals/ranks` | roles: Medical Rep, District Manager, Regional Manager, National Sales Manager, Product Manager, Group Product Manager, Marketing Manager, Training Manager; perm: early_birds:read | 1757 |

**Approvals Hub** (section id `approvals-hub`, 4 items, line 1766)

| Label | Href | Gate | Line |
|---|---|---|---|
| Leave Approvals | `/employee-portals/approvals/vacation` | roles: District Manager, Regional Manager, National Sales Manager, Product Manager, Group Product Manager, Marketing Manager, Manager; perm: leave:read; badge: vacation-approvals-pending | 1768 |
| Excuse Approvals | `/employee-portals/approvals/excuse` | roles: Product Manager, Group Product Manager, Marketing Manager, Manager; perm: leave:read; badge: excuse-approvals-pending | 1769 |
| Plan Approvals | `/employee-portals/approvals/plan` | roles: District Manager, Regional Manager, National Sales Manager, Product Manager, Group Product Manager, Marketing Manager, Manager; perm: weekly_plans:read; badge: plan-approvals-pending | 1771 |
| Other Approvals | `/employee-portals/approvals-hub` | perm: leave:read; badge: approvals-hub-pending | 1772 |

**Payroll** (section id `payroll`, 2 items, line 1777)

| Label | Href | Gate | Line |
|---|---|---|---|
| Payslips | `/payslips` | perm: payroll:read / payslips:read | 1779 |
| Deductions | `/employee-portals/deductions` | perm: employee_profile:read | 1780 |

**Sales Operations** (section id `sales-operations`, 20 items, line 1793)

| Label | Href | Gate | Line |
|---|---|---|---|
| Source of Sales | `/employee-portals/source-of-sales` | roles: District Manager, Regional Manager, National Sales Manager, Product Manager, Group Product Manager, Marketing Manager, Medical Rep; perm: sales:read | 1795 |
| Direct Orders | `/employee-portals/direct-orders` | roles: District Manager, Regional Manager, National Sales Manager, Product Manager, Group Product Manager; perm: direct_orders:read; badge: direct-orders-needs-action | 1799 |
| Area Direct Orders | `/employee-portals/direct-orders-in-my-area` | roles: Medical Rep; perm: sales:read | 1803 |
| Weekly Sales | `/employee-portals/weekly-sales` | roles: District Manager, Regional Manager, National Sales Manager, Product Manager, Group Product Manager, Marketing Manager, Medical Rep; perm: sales:read | 1806 |
| Weekly Stock | `/employee-portals/weekly-stock` | roles: Medical Rep, District Manager, Regional Manager, National Sales Manager, Product Manager, Group Product Manager, Marketing Manager; perm: sales:read | 1809 |
| Monthly Closing | `/employee-portals/monthly-closing` | roles: Medical Rep, District Manager, Regional Manager, National Sales Manager, Product Manager, Group Product Manager, Marketing Manager; perm: sales:read | 1817 |
| Performance Review | `/employee-portals/monthly-closing/performance-review` | roles: District Manager, Regional Manager, National Sales Manager; perm: sales:read | 1827 |
| Sales vs Target | `/employee-portals/sales-vs-target` | roles: Medical Rep, District Manager, Regional Manager, National Sales Manager, Product Manager, Group Product Manager, Marketing Manager; perm: sales:read | 1832 |
| Make It Happen | `/employee-portals/make-it-happen` | roles: Medical Rep, District Manager, National Sales Manager, Product Manager, Group Product Manager, Marketing Manager; perm: sales:read | 1834 |
| Business Review | `/employee-portals/business-review` | roles: Medical Rep, District Manager, Regional Manager, National Sales Manager, Product Manager, Group Product Manager, Marketing Manager; perm: sales:read | 1841 |
| Sales Drilldown | `/employee-portals/territory-drilldown` | roles: Medical Rep, District Manager, Regional Manager, National Sales Manager, Super Admin, CEO; perm: sales:read | 1851 |
| Territory Management | `/employee-portals/territory-management` | roles: District Manager, Regional Manager, National Sales Manager; perm: territory:read | 1855 |
| Targets | `/employee-portals/targets` | roles: Medical Rep, District Manager, Regional Manager, National Sales Manager; perm: sales:read | 1859 |
| Spotlight | `/employee-portals/spotlight` | roles: Medical Rep, District Manager; perm: spotlight_self:read | 1865 |
| CRM | `/employee-portals/crm` | roles: Medical Rep, District Manager, Regional Manager, National Sales Manager, Product Manager, Group Product Manager; perm: crm_visits:read | 1870 |
| Reps List | `/employee-portals/reps-list` | roles: National Sales Manager, Product Manager, Group Product Manager, Marketing Manager, Training Manager, Regional Manager, District Manager; perm: crm_visits:read | 1886 |
| KPIs | `/employee-portals/kpis` | roles: Medical Rep, District Manager, Regional Manager, National Sales Manager, Product Manager, Group Product Manager, Marketing Manager, Training Manager; perm: crm_visits:read | 1900 |
| Frequency | `/employee-portals/kpis/frequency` | roles: Medical Rep, District Manager, Regional Manager, National Sales Manager, Product Manager, Group Product Manager, Marketing Manager, Training Manager; perm: crm_visits:read | 1904 |
| Coverage | `/employee-portals/kpis/coverage` | roles: Medical Rep, District Manager, Regional Manager, National Sales Manager, Product Manager, Group Product Manager, Marketing Manager, Training Manager; perm: crm_visits:read | 1905 |
| Call Rate | `/employee-portals/kpis/call-rate` | roles: Medical Rep, District Manager, Regional Manager, National Sales Manager, Product Manager, Group Product Manager, Marketing Manager, Training Manager; perm: crm_visits:read | 1906 |

**Coaching** (section id `coaching`, 6 items, line 1915)

| Label | Href | Gate | Line |
|---|---|---|---|
| Double-Visit Analytics | `/employee-portals/double-visit-analytics` | roles: Product Manager, Group Product Manager, Marketing Manager; perm: double_visit_analytics:read | 1917 |
| DV Planner | `/employee-portals/dv-planner` | roles: District Manager, Regional Manager, National Sales Manager, Product Manager, Group Product Manager, Training Manager; perm: double_visit_analytics:read | 1918 |
| Double Visit Report | `/employee-portals/double-visit-report` | roles: District Manager, Regional Manager, National Sales Manager, Product Manager, Group Product Manager, Training Manager; perm: double_visit_analytics:read | 1919 |
| Field Activity | `/employee-portals/field-activity` | roles: District Manager, Regional Manager, National Sales Manager, Product Manager, Group Product Manager; perm: double_visit_analytics:read | 1934 |
| Field Absence Calendar | `/employee-portals/field-absence` | roles: National Sales Manager; perm: field_absence:read | 1937 |
| Coaching Analytics | `/employee-portals/coaching-analytics` | roles: Product Manager, Group Product Manager, Marketing Manager; perm: coaching:read | 1940 |

**Market Awareness** (section id `employee-market-awareness`, 2 items, line 1945)

| Label | Href | Gate | Line |
|---|---|---|---|
| Market Awareness | `/employee-portals/market-awareness` | roles: Product Manager, Group Product Manager, Marketing Manager, National Sales Manager, SFE Manager, Finance Manager, CEO, Super Admin; perm: market_awareness:read | 1948 |
| Awareness Inbox | `/employee-portals/market-awareness/inbox` | roles: Group Product Manager, Marketing Manager, National Sales Manager, CEO, Super Admin; perm: market_awareness:read; badge: market-awareness-approvals-pending | 1971 |

**Marketing Functions** (section id `employee-marketing-functions`, 2 items, line 2004)

| Label | Href | Gate | Line |
|---|---|---|---|
| Marketing Functions | `/employee-portals/marketing-functions` | roles: Product Manager, Group Product Manager, Marketing Manager, CEO, Super Admin; perm: marketing_functions:read | 2007 |
| Field Visit Feedback | `/employee-portals/marketing-feedback` | roles: Product Manager, Group Product Manager, Marketing Manager, National Sales Manager, CEO, Super Admin; perm: marketing_field_feedback:read | 2014 |

**Visual Aids** (section id `employee-visual-aids`, 1 item, line 2024)

| Label | Href | Gate | Line |
|---|---|---|---|
| Visual Aids | `/employee-portals/visual-aids` | roles: Medical Rep, District Manager, Regional Manager, National Sales Manager, Group Product Manager, Marketing Manager; perm: visual_aids:read | 2027 |

**Marketing Requests** (section id `employee-marketing-requests`, 11 items, line 2048)

| Label | Href | Gate | Line |
|---|---|---|---|
| Customer Validation | `/employee-portals/marketing-requests/validation` | roles: Medical Rep, District Manager, Regional Manager, National Sales Manager, Product Manager, Group Product Manager, Marketing Manager, SFE Manager, CEO, Super Admin | 2051 |
| Marketing Requests | `/employee-portals/marketing-requests` | roles: District Manager, Regional Manager, National Sales Manager, Product Manager, Group Product Manager, Marketing Manager, SFE Manager, CEO, Super Admin | 2073 |
| Approval Inbox | `/employee-portals/marketing-requests/inbox` | roles: District Manager, Regional Manager, National Sales Manager, Product Manager, Group Product Manager, Marketing Manager, SFE Manager, CEO, Super Admin; badge: marketing-approvals-pending | 2089 |
| All Marketing Requests | `/employee-portals/marketing-requests/all` | roles: Marketing Manager, SFE Manager, Super Admin | 2112 |
| Doctor-List Check | `/employee-portals/marketing-requests/list-check` | roles: Marketing Manager, SFE Manager, Super Admin | 2118 |
| CEO Approvals | `/employee-portals/marketing-requests/ceo-approvals` | roles: Marketing Manager, CEO, Super Admin | 2125 |
| Marketing Control | `/employee-portals/marketing-requests/control` | roles: SFE Manager, Super Admin | 2131 |
| Customer Database | `/employee-portals/marketing-requests/customer-database` | roles: SFE Manager, Super Admin | 2139 |
| Coverage Report | `/employee-portals/marketing-requests/coverage-report` | roles: Medical Rep, District Manager, Regional Manager, National Sales Manager, Product Manager, Group Product Manager, Marketing Manager, SFE Manager, Finance Manager, Financial Advisor, CEO, Super Admin | 2145 |
| ROI Tracker | `/employee-portals/roi-tracker` | roles: Medical Rep, District Manager, Regional Manager, National Sales Manager, Product Manager, Group Product Manager, Marketing Manager, SFE Manager, CEO, Super Admin | 2168 |
| ROI Dashboard | `/employee-portals/roi` | roles: Product Manager, Group Product Manager, Marketing Manager; perm: sales:read | 2184 |

**Leave Management** (section id `leave-management`, 12 items, line 2189)

| Label | Href | Gate | Line |
|---|---|---|---|
| Vacation Request | `/leave-management/vacation-request` | perm: leave:create | 2191 |
| Vacation Report | `/leave-management/vacation-report` | perm: leave:read | 2192 |
| Vacation Control | `/leave-management/vacation-control` | roles: Super Admin, HR Operations, HR Resourcing; perm: leave:update | 2193 |
| Fingerprint Report | `/employee-portals/attendance` | perm: attendance:read | 2195 |
| Weekly Attendance | `/employee-portals/attendance/digests` | perm: attendance:read | 2200 |
| My Disputes | `/employee-portals/disputes` | perm: attendance:read | 2203 |
| My Visits | `/employee-portals/visits` | perm: crm_visits:read | 2204 |
| Phoenix CRM | `/employee-portals/field-crm` | perm: phoenix_crm:read | 2210 |
| Place checks | `/employee-portals/place-checks` | perm: phoenix_crm:read | 2222 |
| Visit report | `/employee-portals/visit-report` | perm: phoenix_crm:read | 2226 |
| Double visit requests | `/employee-portals/double-visit-requests` | perm: phoenix_crm:read | 2231 |
| My map | `/employee-portals/my-map` | perm: phoenix_crm:read | 2235 |

**Pharmacovigilance** (section id `pharmacovigilance`, 2 items, line 2240)

| Label | Href | Gate | Line |
|---|---|---|---|
| Reports Dashboard | `/employee-portals/report-it` | roles: Manager | 2242 |
| Report It | `/employee-portals/report-it` | not: Manager | 2243 |

### A.5 Mode 3 — HR shell rail (`hrNavigationSectionSeeds`, lines 2285-2802): **11 sections, 72 items, 65 unique destinations**

Every href carries the `/hr` prefix; `proxy.ts` rewrites `/hr/x` to the page at `/x` and sets the shell header (the pages are the same files the admin shell serves). Rendered only for the three HR seats and the Super Admin at `/hr/*` addresses.

**Overview** (section id `hr-overview`, 1 item, line 2287)

| Label | Href | Gate | Line |
|---|---|---|---|
| Overview | `/hr/admin/hr-command-center` | open to any role that reaches the shell | 2306 |

**People** (section id `hr-people`, 15 items, line 2311)

| Label | Href | Gate | Line |
|---|---|---|---|
| Employee Directory | `/hr/employees` | perm: employees:read | 2320 |
| Record Gaps | `/hr/employees/record-gaps` | perm: employees:read | 2321 |
| Employee 360 | `/hr/employee-360` | perm: employee_profile:read | 2322 |
| Organogram | `/hr/organogram` | perm: organogram:read | 2323 |
| Vacancies Report | `/hr/reports/vacancies` | perm: vacancies:read | 2326 |
| Hiring Documents | `/hr/hiring-documents` | roles: HR Operations, HR Administration; not: Super Admin; perm: employee_documents:read | 2359 |
| HR Forms | `/hr/hiring-pack` | roles: HR Operations, HR Administration; not: Super Admin; perm: employee_documents:read | 2360 |
| Business Cards | `/hr/business-cards` | roles: HR Operations, HR Administration; not: Super Admin; perm: employee_documents:read | 2363 |
| Interview Calendar | `/hr/recruitment/interview-calendar` | roles: HR Operations; not: Super Admin | 2371 |
| CV Lookup | `/hr/cv-lookup` | perm: cv_lookup:read | 2386 |
| Contract Renewal | `/hr/contracts` | perm: contracts:read | 2390 |
| Resignations | `/hr/resignations` | perm: resignations:read | 2391 |
| Mailbox Revocation | `/hr/mailbox-offboarding` | perm: mailbox_offboarding:read | 2400 |
| New Hire Mailboxes | `/hr/new-hire-mailboxes` | perm: mailbox_offboarding:read | 2403 |
| Device Custody | `/hr/devices` | perm: company_devices:read | 2408 |

**Recruitment** (section id `hr-recruitment`, 12 items, line 2423)

| Label | Href | Gate | Line |
|---|---|---|---|
| Recruitment | `/hr/recruitment` | perm: recruitment:read | 2429 |
| Screening Queue | `/hr/recruitment/screening` | roles: HR Resourcing; not: Super Admin; perm: recruitment:read | 2431 |
| My Candidates | `/hr/recruitment/candidates` | roles: HR Resourcing; not: Super Admin; perm: hiring_interviews:read | 2432 |
| Interview Calendar | `/hr/recruitment/interview-calendar` | perm: recruitment:read | 2437 |
| Medical Rep Hiring | `/hr/recruitment/mr-hiring` | roles: HR Resourcing; not: Super Admin; perm: recruitment:read | 2440 |
| CV Database | `/hr/cv-database` | perm: recruitment:read | 2447 |
| Job Offers | `/hr/offers` | perm: offers:read | 2448 |
| Hiring Analytics | `/hr/recruitment/hiring-analytics` | roles: HR Resourcing; not: Super Admin; perm: candidates:read | 2449 |
| Manager CV Engagement | `/hr/recruitment/manager-engagement` | roles: HR Resourcing; perm: recruitment:read | 2459 |
| Hiring Documents | `/hr/hiring-documents` | not: HR Administration; perm: employee_documents:read | 2462 |
| HR Forms | `/hr/hiring-pack` | not: HR Administration; perm: employee_documents:read | 2463 |
| Business Cards | `/hr/business-cards` | not: HR Administration; perm: employee_documents:read | 2464 |

**WhatsApp & Posts** (section id `hr-outreach`, 6 items, line 2484)

| Label | Href | Gate | Line |
|---|---|---|---|
| WhatsApp Applicants | `/hr/recruitment/whatsapp-applicants` | perm: recruitment:read | 2494 |
| WhatsApp Replies | `/hr/recruitment/whatsapp-replies` | perm: recruitment:read | 2495 |
| WhatsApp Inbox | `/hr/recruitment/whatsapp-inbox` | roles: HR Resourcing; not: Super Admin; perm: recruitment:update | 2498 |
| WhatsApp Templates | `/hr/recruitment/whatsapp-templates` | roles: HR Resourcing; perm: recruitment:update | 2513 |
| Job Posts | `/hr/recruitment/job-posts` | roles: HR Resourcing; not: Super Admin; perm: recruitment:update | 2516 |
| Screening Questions | `/hr/admin/screening-questions` | perm: recruitment:update | 2521 |

**Employee Requests** (section id `hr-requests`, 3 items, line 2526)

| Label | Href | Gate | Line |
|---|---|---|---|
| HR Support Requests | `/hr/admin/support-requests` | perm: support_requests:read | 2532 |
| Business Card Requests | `/hr/admin/business-card-requests` | perm: business_card_requests:read | 2533 |
| Business Cards | `/hr/business-cards` | roles: HR Resourcing; not: Super Admin; perm: business_card_requests:update | 2543 |

**Attendance & Calendars** (section id `hr-attendance`, 13 items, line 2548)

| Label | Href | Gate | Line |
|---|---|---|---|
| Daily & Weekly Reports | `/hr/hr-reports` | roles: HR Administration; not: Super Admin; perm: hr_ops_reports:read | 2568 |
| Monthly Summary | `/hr/attendance/monthly-summary` | perm: employees:read | 2569 |
| Fingerprint Report | `/hr/attendance/fingerprint-report` | roles: HR Operations; perm: employees:read | 2570 |
| Holiday Calendar | `/hr/attendance/holiday-calendar` | roles: HR Operations; perm: employees:read | 2571 |
| Activity Report | `/hr/admin/company-activity-report` | roles: HR Operations; perm: leave:read | 2578 |
| Device User Mapping | `/hr/attendance/device-user-mapping` | perm: employees:update | 2579 |
| Attendance Policies | `/hr/attendance/policies` | perm: employees:update | 2580 |
| Company Calendar | `/hr/hr-calendar` | perm: hr_calendar:read | 2581 |
| HR Reminders | `/hr/hr-reminders` | perm: hr_reminders:read | 2584 |
| Events Calendar | `/hr/admin/company-calendar` | roles: HR Resourcing, HR Administration; not: Super Admin; perm: attendance:read | 2589 |
| Interview Calendar | `/hr/recruitment/interview-calendar` | roles: HR Administration; not: Super Admin | 2592 |
| Private Calendars | `/hr/admin/private-calendars` | roles: HR Resourcing, HR Administration; not: Super Admin; perm: attendance:read | 2594 |
| Planning Calendar | `/hr/admin/weekly-plans/calendar` | perm: weekly_plans:read | 2611 |

**Leave Management** (section id `hr-leave`, 3 items, line 2621)

| Label | Href | Gate | Line |
|---|---|---|---|
| Vacation Report | `/hr/leave-management/vacation-report` | roles: HR Operations; perm: leave:read | 2632 |
| Vacation Control | `/hr/leave-management/vacation-control` | perm: leave:update | 2633 |
| Company Vacations | `/hr/admin/vacation-report` | roles: HR Operations, HR Administration; perm: leave:read | 2646 |

**Payroll** (section id `hr-payroll`, 4 items, line 2667)

| Label | Href | Gate | Line |
|---|---|---|---|
| Payroll Report | `/hr/payroll` | perm: payroll:read | 2680 |
| Payslips Center | `/hr/admin/payslips-center` | perm: payslips:read | 2691 |
| Deductions | `/hr/admin/deductions` | perm: deductions:read | 2713 |
| Payslips Center | `/hr/admin/payslips-center` | perm: payslips:read | 2721 |

**Probation** (section id `hr-probation`, 3 items, line 2732)

| Label | Href | Gate | Line |
|---|---|---|---|
| Probation | `/hr/probation` | perm: probation:read | 2736 |
| Probation Dashboard | `/hr/probation/dashboard` | perm: probation:read | 2739 |
| Probation Analytics | `/hr/probation/analytics` | roles: HR Resourcing; not: Super Admin; perm: probation:read | 2748 |

**Performance** (section id `hr-performance`, 7 items, line 2753)

| Label | Href | Gate | Line |
|---|---|---|---|
| Field Coaching | `/hr/coaching` | perm: coaching:read | 2757 |
| Coaching Analytics | `/hr/coaching/analytics` | perm: coaching:read | 2763 |
| KPIs | `/hr/admin/kpis` | roles: HR Resourcing; not: Super Admin; perm: crm_visits:read | 2766 |
| Early Birds | `/hr/admin/early-birds` | roles: HR Resourcing; not: Super Admin; perm: early_birds:read | 2770 |
| Phoenix Ranks | `/hr/admin/ranks` | roles: HR Resourcing; not: Super Admin; perm: early_birds:read | 2771 |
| Spotlight | `/hr/spotlight` | roles: HR Resourcing; not: Super Admin; perm: spotlight:read | 2772 |
| Milestones | `/hr/milestones` | roles: HR Resourcing; not: Super Admin; perm: milestones:read | 2773 |

**My Requests** (section id `hr-self`, 5 items, line 2789)

| Label | Href | Gate | Line |
|---|---|---|---|
| My Workspace | `/hr/workspace` | roles: HR Resourcing; not: Super Admin; perm: employee_profile:read | 2794 |
| Request Vacation | `/hr/workspace/leave-management/vacation-request` | perm: leave:create | 2795 |
| Submit Excuse | `/hr/workspace/excuses` | open to any role that reaches the shell | 2796 |
| Fingerprint Report | `/hr/workspace/fingerprint-report` | roles: HR Resourcing, HR Administration; not: Super Admin; perm: attendance:read | 2798 |
| Report It | `/hr/admin/report-it/new` | open to any role that reaches the shell | 2799 |

### A.6 Hub pages and their cards (Layer 2)

21 `*PageItems`/`*Items` arrays hold **193 cards, 189 unique destinations**. `hubPageItemGroups` (line 5106) registers 20 groups over them (two groups both labelled "Leave Management"; `archivedMarketingPageItems` is a group of one card; `financeLeaveManagementVacationItems` and `...ExcuseItems` are joined into one group). The hub pages themselves are still real routes (e.g. `/admin/people-management`) but no rail row opens them any more for the roles that matter (A.2); they are reached by deep link, Cmd+K, or the "Back" of a card.

**`leaveManagementPageItems`** (line 2836, 3 cards)

| Label | Href | Gate | Line |
|---|---|---|---|
| Vacation Request | `/leave-management/vacation-request` | roles: Super Admin, CEO; perm: leave:create | 2838 |
| Vacation Report | `/leave-management/vacation-report` | roles: Super Admin, CEO, HR Operations; perm: leave:read | 2846 |
| Vacation Control | `/leave-management/vacation-control` | roles: Super Admin, HR Operations, HR Resourcing; perm: leave:update | 2856 |

**`financeLeaveManagementVacationItems`** (line 2872, 3 cards)

| Label | Href | Gate | Line |
|---|---|---|---|
| Request Vacation | `/workspace/leave-management/vacation-request` | roles: Finance Manager; perm: leave:create | 2874 |
| Vacation Approvals | `/admin/approvals/vacation` | roles: Finance Manager; perm: leave:read | 2882 |
| Vacation Report | `/leave-management/vacation-report` | roles: Finance Manager; perm: leave:read | 2890 |

**`financeLeaveManagementExcuseItems`** (line 2899, 2 cards)

| Label | Href | Gate | Line |
|---|---|---|---|
| Submit Excuse | `/workspace/excuses` | roles: Finance Manager | 2901 |
| Excuse Approvals | `/admin/approvals/excuse` | roles: Finance Manager; perm: leave:read | 2908 |

**`sourceOfSalesPageItems`** (line 2920, 15 cards)

| Label | Href | Gate | Line |
|---|---|---|---|
| Source of Sales Dash | `/sales` | not: Marketing Manager; perm: sales:read | 2922 |
| Achievement Dash | `/sales/monthly-dashboard` | not: CEO, Marketing Manager, Finance Manager; perm: sales:read | 2930 |
| Monthly Closing | `/sales/monthly-closing` | perm: sales:import | 2948 |
| Performance Review | `/sales/monthly-closing/performance-review` | perm: sales:import | 2958 |
| Closing Corrections | `/sales/closing-corrections` | not: SFE Manager; perm: sales:import | 2968 |
| Sales Upload | `/sales/upload` | perm: sales:import | 2978 |
| Sales Import (Advanced) | `/sales/import` | perm: sales:import | 2985 |
| SoS Mapping | `/sales/mapping-database` | not: SFE Manager; perm: sales:import | 2992 |
| Master Database | `/sales/database-mapping` | not: SFE Manager; perm: sales:import | 3002 |
| Territory Management | `/sales/territory-management` | roles: CEO, SFE Manager, Super Admin; perm: territory:read | 3026 |
| Distributor Profiles | `/sales/distributor-profiles` | not: SFE Manager; perm: sales:import | 3036 |
| Missing Data | `/sales/missing-data` | not: SFE Manager; perm: sales:import | 3045 |
| SoS Magic | `/sales/normalizer` | not: SFE Manager; perm: sales:import | 3054 |
| Sales Diagnostics | `/sales/diagnostics` | not: SFE Manager; perm: sales:import | 3063 |
| Sales Truth Check | `/sales/truth-check` | not: SFE Manager; perm: sales:read | 3072 |

**`masterDataPageItems`** (line 3086, 3 cards)

| Label | Href | Gate | Line |
|---|---|---|---|
| Customer Pharmacy Mapping | `/admin/customer-pharmacy-mapping` | roles: Super Admin, CEO | 3088 |
| Customers Database | `/admin/customers-database` | roles: Super Admin, SFE Manager, CEO | 3095 |
| Area Consolidation | `/admin/master-data/area-consolidation` | roles: Super Admin | 3102 |

**`adminToolsPageItems`** (line 3112, 20 cards)

| Label | Href | Gate | Line |
|---|---|---|---|
| Navigation Layout | `/admin/sidebar-layout` | roles: Super Admin | 3119 |
| System Audit | `/admin/system-audit` | roles: Super Admin | 3129 |
| Audit Logs | `/admin/logs` | not: CEO; perm: admin:read | 3136 |
| Notification Recipients | `/admin/notification-recipients` | roles: Super Admin | 3148 |
| Distribution Lists | `/admin/distribution-lists` | roles: Super Admin | 3155 |
| Sato Email Composer | `/admin/sato-email` | roles: Super Admin | 3165 |
| CEO Email Composer | `/admin/ceo-email` | roles: Super Admin, CEO | 3178 |
| Email Control Center | `/admin/email-control-center` | roles: Super Admin, CEO | 3189 |
| Mailbox Compliance Monitor | `/admin/mailbox-monitor` | roles: Super Admin; perm: mailbox_monitor:read | 3196 |
| Notification Confidence Center | `/admin/notification-confidence` | roles: Super Admin; perm: communication:read | 3204 |
| Activity Control | `/admin/activity-control` | roles: Super Admin; perm: user_activity:read | 3212 |
| Synthetic Journeys | `/admin/synthetic-journeys` | roles: Super Admin; perm: synthetic_journeys:read | 3220 |
| Sentry Check | `/admin/sentry-check` | roles: Super Admin | 3228 |
| Data Backup | `/admin/data-backup` | roles: Super Admin | 3235 |
| System Cleanup | `/admin/system-cleanup` | roles: Super Admin | 3242 |
| Workflow Control | `/admin/workflow-control` | roles: Super Admin; perm: workflow_registry:read | 3249 |
| Email Delivery | `/admin/notifications/email` | perm: communication:read | 3257 |
| Email Activity | `/admin/notifications/email-tracking` | roles: Super Admin; perm: communication:read | 3264 |
| View as Seat | `/admin/view-as-seat` | roles: Super Admin | 3277 |
| Dev Preview (Real Data) | `/admin/dev-preview` | roles: Super Admin | 3286 |

**`accessCommunicationPageItems`** (line 3300, 10 cards)

| Label | Href | Gate | Line |
|---|---|---|---|
| Users & Access | `/admin/access` | not: CEO; perm: admin_access:read | 3302 |
| Scope & Visibility | `/admin/scope-visibility` | roles: Super Admin | 3310 |
| Temporary Module Locks | `/admin/module-locks` | roles: Super Admin | 3317 |
| Test Accounts | `/admin/test-accounts` | roles: Super Admin | 3324 |
| WhatsApp Screening Questions | `/admin/screening-questions` | roles: Super Admin, HR Resourcing | 3331 |
| Email Composer | `/admin/email-reply-composer` | perm: communication:read | 3338 |
| Email Templates | `/admin/email-templates` | perm: communication:read | 3345 |
| Telegram | `/admin/notifications/telegram` | perm: communication:read | 3352 |
| Notification Confidence Center | `/admin/notification-confidence` | roles: Super Admin; perm: communication:read | 3359 |
| Telegram Templates | `/admin/notifications/telegram/templates` | perm: communication:read | 3367 |

**`weeklySalesToolsPageItems`** (line 3378, 6 cards)

| Label | Href | Gate | Line |
|---|---|---|---|
| Weekly Sales Dashboard | `/sales/weekly/dashboard` | not: Marketing Manager; perm: weekly_sales:read | 3380 |
| Weekly Stock | `/sales/weekly/stock` | not: Marketing Manager; perm: weekly_sales:read | 3388 |
| Weekly Sales Upload | `/sales/weekly` | perm: weekly_sales:import | 3396 |
| Weekly Mapping | `/sales/weekly/mapping` | not: SFE Manager; perm: weekly_sales:update | 3403 |
| Weekly Distributor Column Editor | `/sales/weekly/distributor-editor` | not: SFE Manager; perm: weekly_sales:import | 3413 |
| Weekly Product Access | `/sales/weekly/assignments` | perm: weekly_sales:update | 3423 |

**`customersDatabasePageItems`** (line 3436, 6 cards)

| Label | Href | Gate | Line |
|---|---|---|---|
| Pharmacy Search | `/admin/pharmacy-search` | perm: sales:import | 3438 |
| Customer Directory | `/sales/customer-directory` | perm: sales:import | 3447 |
| Customer Mapping | `/sales/customer-mapping` | not: SFE Manager; perm: sales:import | 3456 |
| Pharmacy Master | `/admin/pharmacy-master` | roles: Super Admin, CEO | 3466 |
| Customer Database | `/admin/marketing-requests/customer-database` | roles: SFE Manager, Super Admin | 3473 |
| Validated Customers | `/admin/marketing-requests/validated-customers` | roles: SFE Manager, Super Admin | 3480 |

**`attendanceManagementPageItems`** (line 3495, 16 cards)

| Label | Href | Gate | Line |
|---|---|---|---|
| Fingerprint Report | `/attendance/fingerprint-report` | roles: CEO, Super Admin, HR Operations; perm: employees:read / attendance:read | 3497 |
| Employee Day-by-Day Report | `/attendance/employee-day-report` | roles: Super Admin; perm: attendance:read | 3522 |
| Attendance Review | `/attendance/weekly-review` | roles: Super Admin; perm: attendance:read | 3530 |
| Attendance Disputes | `/attendance/disputes` | roles: Super Admin; perm: attendance:read | 3544 |
| Daily & Weekly Reports | `/hr-reports` | roles: Super Admin, HR Administration; perm: hr_ops_reports:read | 3561 |
| Monthly Summary | `/attendance/monthly-summary` | roles: Super Admin, HR Operations; perm: employees:read | 3570 |
| Attendance Analytics | `/attendance/analytics` | roles: Super Admin; perm: attendance:read | 3600 |
| Company Planning Calendar | `/admin/weekly-plans/calendar` | roles: CEO, Super Admin, HR Operations; perm: weekly_plans:read | 3608 |
| HR Calendar | `/hr-calendar` | perm: hr_calendar:read | 3619 |
| HR Reminders | `/hr-reminders` | perm: hr_reminders:read | 3632 |
| Company Calendar | `/admin/company-calendar` | roles: Super Admin, HR Resourcing; perm: attendance:read | 3639 |
| Private Calendars | `/admin/private-calendars` | roles: CEO, Super Admin, HR Resourcing; perm: attendance:read | 3648 |
| Attendance Exceptions | `/attendance/exceptions` | roles: Super Admin; perm: attendance:read | 3657 |
| Device User Mapping | `/attendance/device-user-mapping` | perm: employees:update | 3665 |
| Attendance Policies | `/attendance/policies` | perm: employees:update | 3672 |
| Holiday Calendar | `/attendance/holiday-calendar` | roles: Super Admin, HR Operations; perm: employees:read | 3679 |

**`payrollManagementPageItems`** (line 3697, 7 cards)

| Label | Href | Gate | Line |
|---|---|---|---|
| Payroll Report | `/payroll` | roles: Super Admin, HR Operations; not: CEO; perm: payroll:read | 3699 |
| CEO Payroll View | `/admin/m-payroll` | roles: CEO, Super Admin; perm: payroll:read | 3712 |
| Payroll Copilot | `/admin/payroll-copilot` | roles: CEO, Super Admin; not: CEO; perm: payroll:read | 3720 |
| Insurance Wages | `/admin/payroll-copilot/insurance-wages` | roles: CEO, Super Admin; not: CEO; perm: payroll:read | 3729 |
| Payslips Center | `/admin/payslips-center` | roles: Super Admin, CEO, HR Operations; perm: payslips:read | 3738 |
| Deductions | `/admin/deductions` | not: Finance Manager; perm: deductions:read | 3754 |
| Daily Deductions | `/admin/daily-deductions` | perm: deductions:read | 3782 |

**`archivedMarketingPageItems`** (line 3809, 1 cards)

| Label | Href | Gate | Line |
|---|---|---|---|
| Archived ROI Tracking | `/admin/archived-marketing-requests` | roles: Super Admin, CEO, SFE Manager, Financial Advisor | 3811 |

**`marketingRoiPageItems`** (line 3829, 19 cards)

| Label | Href | Gate | Line |
|---|---|---|---|
| ROI Tracker | `/admin/marketing-roi-tracker` | roles: Super Admin, CEO, SFE Manager, Marketing Manager, Product Manager, Group Product Manager, Financial Advisor | 3836 |
| ROI Dashboard | `/admin/sales-marketing-intelligence` | roles: Super Admin, CEO, SFE Manager | 3859 |
| PM Product Master | `/admin/pm-products` | roles: Super Admin, CEO, SFE Manager; perm: employee_profile:read | 3868 |
| Market Awareness | `/admin/market-awareness` | roles: Super Admin, CEO, Marketing Manager, Group Product Manager, Finance Manager; perm: market_awareness:read | 3876 |
| Marketing Functions | `/admin/marketing-functions` | roles: Super Admin, CEO; perm: marketing_functions:read | 3884 |
| Field Visit Feedback | `/admin/marketing-feedback` | roles: Super Admin, CEO; perm: marketing_field_feedback:read | 3892 |
| Visual Aids | `/admin/visual-aids` | roles: Super Admin, Marketing Manager, Group Product Manager; perm: visual_aids:update | 3900 |
| ROI Tracking | `/admin/marketing-requests/roi-tracking` | roles: Super Admin | 3908 |
| Manager Scorecard | `/admin/marketing-requests/manager-scorecard` | roles: Super Admin, CEO, SFE Manager | 3922 |
| Doctor-List Check | `/admin/marketing-requests/list-check` | roles: Super Admin, CEO, SFE Manager, Marketing Manager | 3930 |
| CEO Approvals | `/admin/marketing-requests/ceo-approvals` | roles: Super Admin, CEO, Marketing Manager | 3939 |
| Finance Ageing | `/admin/marketing-requests/finance-ageing` | roles: Super Admin, CEO, Finance Manager | 3948 |
| Marketing ROI Report | `/admin/marketing-roi-report` | roles: Super Admin, CEO | 3955 |
| Marketing Coverage Report | `/admin/marketing-requests/coverage-report` | roles: Super Admin, CEO, SFE Manager | 3962 |
| Customer Validation | `/admin/marketing-requests/validation` | roles: District Manager, Super Admin, SFE Manager | 3969 |
| Marketing Requests | `/admin/marketing-requests` | roles: District Manager, Super Admin, SFE Manager | 3979 |
| All Marketing Requests | `/admin/marketing-requests/all` | roles: Super Admin, SFE Manager | 3999 |
| Bulk Upload | `/admin/marketing-requests/bulk-upload` | roles: Super Admin | 4006 |
| Marketing Control | `/admin/marketing-requests/control` | roles: Super Admin | 4013 |

**`recruitmentHiringPageItems`** (line 4025, 9 cards)

| Label | Href | Gate | Line |
|---|---|---|---|
| Recruitment | `/recruitment` | roles: Super Admin, HR Operations, HR Resourcing; perm: recruitment:read | 4027 |
| CV Database | `/cv-database` | roles: Super Admin, HR Operations, HR Resourcing; perm: recruitment:read | 4035 |
| Hiring Documents | `/hiring-documents` | roles: Super Admin, HR Operations, HR Resourcing; perm: employee_documents:read | 4057 |
| HR Forms | `/hiring-pack` | roles: Super Admin, HR Operations, HR Resourcing; perm: employee_documents:read | 4065 |
| Business Cards | `/business-cards` | roles: Super Admin, HR Operations, HR Resourcing; perm: employee_documents:read | 4073 |
| Job Offers | `/offers` | roles: Super Admin, HR Operations, HR Resourcing; perm: offers:read | 4081 |
| Inbound Intake Health | `/recruitment/intake-health` | roles: Super Admin, HR Operations, HR Resourcing; perm: recruitment:read | 4103 |
| Missing Contact Details | `/recruitment/contact-review` | roles: Super Admin, HR Operations, HR Resourcing; perm: recruitment:read | 4111 |
| WhatsApp Replies | `/recruitment/whatsapp-replies` | roles: Super Admin, HR Operations, HR Resourcing; perm: recruitment:read | 4123 |

**`peopleManagementPageItems`** (line 4136, 18 cards)

| Label | Href | Gate | Line |
|---|---|---|---|
| Record Gaps | `/employees/record-gaps` | perm: employees:read | 4140 |
| Employees | `/employees` | roles: Super Admin, HR Operations; perm: employees:read | 4147 |
| CV Lookup | `/cv-lookup` | roles: Super Admin, HR Operations; perm: cv_lookup:read | 4183 |
| Vacancies Report | `/reports/vacancies` | not: Marketing Manager; perm: vacancies:read | 4195 |
| Contract Renewal | `/contracts` | perm: contracts:read | 4203 |
| Resignations | `/resignations` | not: Finance Manager; perm: resignations:read | 4210 |
| Mailbox Revocation | `/mailbox-offboarding` | perm: mailbox_offboarding:read | 4225 |
| New Hire Mailboxes | `/new-hire-mailboxes` | perm: mailbox_offboarding:read | 4232 |
| Device Custody | `/devices` | perm: company_devices:read | 4239 |
| Managed Google Play | `/devices/managed-play` | perm: company_devices:approve | 4253 |
| Rep Tablets | `/devices/tablets` | perm: company_devices:approve | 4262 |
| Tablet Dashboard | `/devices/tablets/dashboard` | perm: company_devices:approve | 4274 |
| Retention Register | `/retention` | perm: retention:read | 4281 |
| Weekly / Monthly Plans | `/admin/weekly-plans` | roles: Super Admin; perm: weekly_plans:read | 4288 |
| Company Vacations | `/admin/vacation-report` | roles: Super Admin, HR Operations; perm: leave:read | 4298 |
| Company Activity Report | `/admin/company-activity-report` | roles: Super Admin, HR Operations; perm: leave:read | 4315 |
| HR Support Requests | `/admin/support-requests` | roles: Super Admin, HR Operations, HR Resourcing; perm: support_requests:read | 4331 |
| Business Card Requests | `/admin/business-card-requests` | roles: Super Admin, HR Operations, HR Resourcing; perm: business_card_requests:read | 4339 |

**`outstationExpensesPageItems`** (line 4353, 6 cards)

| Label | Href | Gate | Line |
|---|---|---|---|
| Expense Command Center | `/admin/outstation/expense-command` | roles: Super Admin, CEO; perm: outstation:read | 4361 |
| Expense Requests | `/admin/outstation/expense-command?tab=queue` | roles: Super Admin; perm: outstation:approve | 4372 |
| Add Manual Expense | `/admin/outstation/expense-command?tab=queue&action=create-manager-expense` | roles: Super Admin; perm: outstation:approve | 4384 |
| Expenses Dashboard | `/admin/outstation/expenses/dashboard` | roles: Super Admin; perm: expenses:read | 4394 |
| Historical Upload | `/admin/outstation/expenses` | roles: Super Admin; perm: expenses:read | 4407 |
| Outstation Policy | `/admin/outstation/policy` | roles: Super Admin; perm: outstation:update | 4415 |

**`fieldCoachingPageItems`** (line 4431, 4 cards)

| Label | Href | Gate | Line |
|---|---|---|---|
| Coaching Skills Survey | `/coaching/skills-survey` | perm: coaching_skills_survey:read | 4435 |
| Coaching Evaluations | `/coaching` | perm: coaching:read | 4442 |
| Coaching Analytics | `/coaching/analytics` | not: Marketing Manager; perm: coaching:read | 4452 |
| Resigned Evaluations | `/coaching/archived` | perm: coaching:create | 4464 |

**`probationPageItems`** (line 4484, 4 cards)

| Label | Href | Gate | Line |
|---|---|---|---|
| Probation Cases | `/probation` | not: Marketing Manager, CEO; perm: probation:read | 4486 |
| Probation Dashboard | `/probation/dashboard` | roles: Super Admin, Training Manager, Marketing Manager, SFE Manager, HR Operations; perm: probation:read | 4494 |
| Probation Analytics | `/probation/analytics` | roles: Super Admin, Training Manager, Marketing Manager, SFE Manager, HR Resourcing; perm: probation:read | 4505 |
| Probation Settings | `/admin/probation-settings` | roles: Super Admin; perm: probation:update | 4514 |

**`crmPageItems`** (line 4523, 27 cards)

| Label | Href | Gate | Line |
|---|---|---|---|
| CRM Workspace | `/admin/crm` | roles: Super Admin, SFE Manager | 4525 |
| Double Visit Analytics | `/admin/double-visit-analytics` | perm: double_visit_analytics:read | 4533 |
| Field Compliance | `/admin/field-workforce-compliance` | perm: hr_calendar:read | 4542 |
| Field Activity | `/admin/field-activity` | perm: double_visit_analytics:read | 4559 |
| Double Visit Integrity | `/admin/double-visit-data-integrity` | roles: Super Admin, SFE Manager | 4573 |
| Brick Coverage | `/admin/brick-coverage` | roles: Super Admin, SFE Manager, CEO | 4606 |
| Reps List | `/admin/reps-list` | roles: Super Admin, CEO, National Sales Manager, SFE Manager, Regional Manager, District Manager | 4632 |
| KPIs | `/admin/kpis` | roles: Super Admin, SFE Manager, CEO, HR Resourcing | 4652 |
| Plan Verification | `/admin/plan-verification` | roles: Super Admin, CEO, Regional Manager, District Manager | 4674 |
| Doctor List Changes | `/admin/doctor-list-changes` | roles: Super Admin, SFE Manager; perm: crm_contact_lists:update | 4686 |
| Phoenix CRM | `/admin/field-crm` | roles: Super Admin, CEO, SFE Manager, Training Manager; perm: phoenix_crm:read | 4705 |
| Location Integrity | `/admin/phoenix-crm/integrity` | roles: Super Admin, SFE Manager; perm: phoenix_crm:read | 4734 |
| Master List | `/admin/phoenix-crm/master-list` | roles: Super Admin, CEO; perm: phoenix_crm:read | 4745 |
| Duplicate Customers | `/admin/phoenix-crm/duplicates` | roles: Super Admin, SFE Manager; perm: phoenix_crm:read | 4761 |
| Visit Report | `/admin/phoenix-crm/visit-report` | roles: Super Admin, SFE Manager; perm: phoenix_crm:read | 4775 |
| Double Visit Requests | `/admin/phoenix-crm/double-visit-requests` | roles: Super Admin, CEO, SFE Manager; perm: phoenix_crm:read | 4789 |
| My Map | `/admin/phoenix-crm/my-map` | roles: Super Admin, CEO, SFE Manager; perm: phoenix_crm:read | 4801 |
| Refused Readings | `/admin/phoenix-crm/refused-readings` | roles: Super Admin, SFE Manager; perm: phoenix_crm:read | 4818 |
| Visits Held for SFE | `/admin/phoenix-crm/far-visit-holds` | roles: Super Admin, SFE Manager; perm: phoenix_crm:read | 4831 |
| Visits archive | `/admin/phoenix-crm/visits-archive` | roles: Super Admin, SFE Manager; perm: phoenix_crm:read | 4843 |
| Place Checks | `/admin/field-crm/validation-reviews` | roles: Super Admin, SFE Manager; perm: phoenix_crm:approve | 4860 |
| Visit Recording | `/admin/field-crm/visit-recording` | roles: Super Admin; perm: phoenix_crm:update | 4871 |
| Rep Exceptions | `/admin/field-crm/rep-exceptions` | roles: Super Admin, SFE Manager; perm: phoenix_crm:approve | 4883 |
| Polyclinic Caps | `/admin/field-crm/venue-caps` | roles: Super Admin, SFE Manager; perm: phoenix_crm:approve | 4895 |
| New Hire Accounts | `/admin/field-crm/new-hire-accounts` | roles: Super Admin, SFE Manager; perm: phoenix_crm:approve | 4906 |
| Load a Customer List | `/admin/phoenix-crm/list-template` | roles: Super Admin, SFE Manager; perm: phoenix_crm:approve | 4927 |
| Customer Links | `/admin/customer-links` | perm: customer_identity:read | 4949 |

**`pharmacovigilancePageItems`** (line 4966, 2 cards)

| Label | Href | Gate | Line |
|---|---|---|---|
| Reports Dashboard | `/admin/report-it` | roles: Super Admin | 4968 |
| Report It | `/admin/report-it/new` | open to any role that reaches the shell | 4975 |

**`directOrdersPageItems`** (line 4986, 12 cards)

| Label | Href | Gate | Line |
|---|---|---|---|
| Direct Orders | `/admin/direct-orders` | perm: direct_orders:create | 4988 |
| Direct Orders Report | `/admin/direct-orders/report` | perm: direct_orders:read | 4995 |
| Bonus & Discount Caps | `/admin/direct-orders/caps` | roles: Super Admin, SFE Manager, CEO; perm: direct_orders:read | 5002 |
| Pharmacy Registry | `/admin/direct-orders/pharmacies` | roles: Super Admin, SFE Manager; perm: direct_orders:read | 5010 |
| Pharmacy Validation | `/admin/direct-orders/validations` | roles: Super Admin, SFE Manager; perm: direct_orders:read | 5020 |
| Held Desk | `/admin/direct-orders/held` | roles: Super Admin; perm: direct_orders:read | 5030 |
| Returned Ageing | `/admin/direct-orders/returned` | roles: Super Admin; perm: direct_orders:read | 5040 |
| Approval Exceptions | `/admin/direct-orders/approval-exceptions` | roles: Super Admin; perm: direct_orders:read | 5050 |
| Duplicate Cleanup | `/admin/direct-orders/cleanup` | roles: Super Admin, SFE Manager; perm: direct_orders:read | 5061 |
| Per-rep Counters | `/admin/direct-orders/rep-counters` | roles: Super Admin, CEO, SFE Manager, National Sales Manager, Regional Manager, District Manager; perm: direct_orders:read | 5072 |
| Pharmacy Variances | `/admin/direct-orders/pharmacy-variances` | roles: Super Admin, SFE Manager, CEO; perm: direct_orders:read | 5084 |
| Direct Reconciliation | `/admin/direct-orders/reconciliation` | roles: Super Admin, SFE Manager, CEO; perm: direct_orders:read | 5092 |

## B. Role-aware navigation mechanics

1. Mode. `resolveNavigationMode` (`src/lib/auth/permissions.ts:2060`): guest or scope "none" gives employee-portal; CEO gives admin; `isPortalShellRole` gives portal; everything else admin. It never returns "hr". `resolveShellNavigationMode` (`shell-mode.ts`) returns "hr" only when `proxy.ts` set `x-phoenix-shell: hr` for a `/hr/*` request. `app/(admin)/layout.tsx` redirects portal-mode viewers to their twin (`resolvePortalTwin`) or `PORTAL_HOME`.
2. Portal-shell roles (`portal-shell-roles.ts`): Employee, Medical Rep, District Manager, Regional Manager, National Sales Manager, Product Manager, Group Product Manager, Marketing Manager, Training Manager, Manager. Everyone else is admin shell.
3. Visibility per item (`navigationItemVisible`, in this order): `excludedRoles` (never waived); page fence `isPageFencedForRole`; `permissions` (ORed list, never waived, Super Admin included); `roles` (waived for Super Admin). `permissionAllowed` treats an undefined lookup key as allowed, so a mistyped permission key fails open.
4. Per section (`getSections`): `gate` chain (promoted bands chain the hub row's gate with each card's gate), then `dedupeSectionsByHref` (first occurrence wins; this decides F-NAV-004), then `labelByRole`.
5. Presentation: `flatSidebarRoles` is SFE Manager (headings blanked, one flat list); `sectionDrawerRoles` are the three HR seats; Super Admin and CEO get the 12-domain layer.
6. Landing (`landing.ts`): Finance Manager `/admin/finance-command-center`; SFE Manager `/admin/sfe-command-center`; Financial Advisor `/workspace/marketing-requests/inbox`; Training Manager `/employee-portals/training-manager`; HR Operations, Resourcing and Administration `/hr/admin/hr-command-center`; CEO `/admin/ceo-command-center`; other portal roles `/employee-portals`; Super Admin and retired roles `/admin`. `app/page.tsx` and `app/overview/page.tsx` are redirect-only.
7. Checked by script (`aa.mjs`): `admin_access:read` is held by the admin-shell roles; Finance Manager, Financial Advisor and the dormant HR Advisory seat lack it, which is the root of F-NAV-003.
8. The portal gates by about 100 `show...Tab` flags from `resolveEmployeePortalNavVisibility`. Approximate per-role portal rails (script assumes optional capabilities true): Medical Rep 13 sections / 42 items; District Manager 15 / 63; Regional Manager 15 / 62; National Sales Manager 15 / 71; Product Manager 15 / 62; Training Manager 12 / 40.

## C. Route-versus-navigation reconciliation

Method: `routes.mjs` enumerated every `page.tsx` under `app/` (516 URLs including `/` and `/overview`); `classify.mjs` collected every href from the admin seeds, hub arrays, portal catalog, portal layout sidebar, HR seeds, workspace tabs (`personal-workspace-nav.ts`) and the portal bottom-bar registry, normalised `/hr/x` to `/x`, and matched dynamic segments by regex. `inbound.mjs` searched the source for every route string to find in-page links and redirects.

| Question | Count |
|---|---|
| Distinct navigation destinations, all sources | 366 |
| C.1 Navigation hrefs pointing at no existing page (dead) | 0 |
| C.2 Routes with no navigation entry | 152 |
| C.3 of those: dynamic or detail children | 55 |
| token, public or print pages | 15 |
| legacy redirect stubs | 46 |
| reached only by an in-page link | 24 |
| under a listed parent | 1 |
| apparently orphaned | 11 |

Caveats: template-literal hrefs and hrefs built from variables were not resolved, so a few dead hrefs could hide there. `/hr/x` has no folder of its own and was normalised before matching.

Apparently orphaned (11): ten portal mirrors of admin tools left behind when the Talent Acquisition portal role was retired (`/employee-portals/account-activation`, `cv-database`, `hiring-documents`, `hiring-pack`, `intake-health`, `offers`, `recruitment/screening`, `resignations`, `support-requests`, `vacation-control`; most carry a code comment calling them orphaned surface; seven are on `ORPHANED_PORTAL_MIRRORS` in `tests/recruitment-hub-portal-coverage.test.ts`), and `/admin/crm-integrity`, a deliberate bookmark pointer after iReports360 was retired on 2026-11-07. See F-NAV-008.

Full lists:

#### C.3a Dynamic or detail children of a listed parent (55)

- `/admin/approvals/excuse/[id]` under `/admin/approvals/excuse`
- `/admin/approvals/plan/[id]` under `/admin/approvals/plan`
- `/admin/approvals/vacation/[id]` under `/admin/approvals/vacation`
- `/admin/company-activity-report/[hrId]` under `/admin/company-activity-report`
- `/admin/customer-links/[masterId]` under `/admin/customer-links`
- `/admin/direct-orders/[id]` under `/admin/direct-orders`
- `/admin/field-crm/day/[seatId]/[date]` under `/admin/field-crm`
- `/admin/field-crm/manager-day/[seatId]/[date]` under `/admin/field-crm`
- `/admin/field-workforce-compliance/visits/[hrId]/[date]` under `/admin/field-workforce-compliance`
- `/admin/kpis/call-rate/[rep]` under `/admin/kpis`
- `/admin/marketing-feedback/[id]` under `/admin/marketing-feedback`
- `/admin/marketing-requests/[requestId]/view-sales` under `/admin/marketing-requests`
- `/admin/marketing-requests/customer-dossier/[requestId]` under `/admin/marketing-requests`
- `/admin/marketing-requests/validated-customers/[id]` under `/admin/marketing-requests/validated-customers`
- `/admin/reps-list/call-rate/[rep]` under `/admin/reps-list`
- `/admin/reps-plans/[rep]`
- `/coaching/[id]` under `/coaching`
- `/coaching/[id]/edit` under `/coaching`
- `/coaching/skills-survey/[hrId]` under `/coaching/skills-survey`
- `/contracts/recommend/[hrId]` under `/contracts`
- `/customer-360/[subjectId]` under `/customer-360`
- `/customer-360/accounts/[hubId]` under `/customer-360`
- `/customer-360/doctors/[hubId]` under `/customer-360`
- `/customer-360/marketing-customer/[customerId]` under `/customer-360`
- `/employee-360/[hrId]` under `/employee-360`
- `/leave-management/vacation-decision/[id]` under `/leave-management`
- `/probation/cases/[caseId]` under `/probation`
- `/recruitment/candidate/[id]` under `/recruitment`
- `/sales/customer-directory/[distributor]/[clientCode]` under `/sales/customer-directory`
- `/workspace/marketing-requests/decision/[requestId]` under `/workspace/marketing-requests`
- `/employee-portals/approvals/excuse/[id]` under `/employee-portals/approvals/excuse`
- `/employee-portals/approvals/plan/[id]` under `/employee-portals/approvals/plan`
- `/employee-portals/approvals/vacation/[id]` under `/employee-portals/approvals/vacation`
- `/employee-portals/coaching-skills-survey/[hrId]` under `/employee-portals/coaching-skills-survey`
- `/employee-portals/coaching/[id]` under `/employee-portals/coaching`
- `/employee-portals/contracts/recommend/[hrId]`
- `/employee-portals/direct-orders/[id]` under `/employee-portals/direct-orders`
- `/employee-portals/employee-360/[hrId]` under `/employee-portals/employee-360`
- `/employee-portals/field-crm/[module]` under `/employee-portals/field-crm`
- `/employee-portals/field-crm/day/[seatId]/[date]` under `/employee-portals/field-crm`
- `/employee-portals/field-crm/manager-day/[seatId]/[date]` under `/employee-portals/field-crm`
- `/employee-portals/kpis/call-rate/[rep]` under `/employee-portals/kpis/call-rate`
- `/employee-portals/marketing-feedback/[id]` under `/employee-portals/marketing-feedback`
- `/employee-portals/marketing-requests/[requestId]/view-sales` under `/employee-portals/marketing-requests`
- `/employee-portals/marketing-requests/customer-dossier/[requestId]` under `/employee-portals/marketing-requests`
- `/employee-portals/marketing-requests/decision/[requestId]` under `/employee-portals/marketing-requests`
- `/employee-portals/outstation-review/[id]`
- `/employee-portals/probation/feedback/[dvDayId]` under `/employee-portals/probation`
- `/employee-portals/recruitment/candidate/[id]`
- `/employee-portals/reps-list/call-rate/[rep]` under `/employee-portals/reps-list`
- `/employee-portals/reps-plans/[rep]`
- `/employee-portals/team-calendar/visits/[hrId]/[date]` under `/employee-portals/team-calendar`
- `/employee-portals/training-manager/field-coaching/[id]` under `/employee-portals/training-manager/field-coaching`
- `/employee-portals/training-manager/field-coaching/[id]/edit` under `/employee-portals/training-manager/field-coaching`
- `/marketing-requests/[requestId]`

#### C.3b Token, public and print pages (15)

- `/`
- `/join/[token]`
- `/login`
- `/overview`
- `/password-reset`
- `/password-setup/[token]`
- `/print/candidate-application/[id]`
- `/print/candidate-record/[id]`
- `/print/whatsapp-application/[sessionId]`
- `/privacy`
- `/share/direct-orders/[token]`
- `/share/interview-calendar/[token]`
- `/share/territory/[token]`
- `/terms`
- `/whatsapp-connect`

#### C.3c Legacy redirect stubs (46)

- `/admin/action-center` (referenced in src/lib/needs-you/types.ts)
- `/admin/approvals/stuck` (referenced in src/lib/approvals/orphaned-requests.ts)
- `/admin/approvals/vacation-day-work` (referenced in src/lib/navigation/portal-twins.ts)
- `/admin/cron-control`
- `/admin/data-health`
- `/admin/doctor-coverage`
- `/admin/doctor-coverage-settings`
- `/admin/doctor-list`
- `/admin/email-notifications` (referenced in src/lib/notifications/email-control-center.ts)
- `/admin/error-monitor` (referenced in src/components/admin/synthetic-journeys-dashboard.tsx)
- `/admin/monitoring`
- `/admin/outstation/heatmaps`
- `/admin/outstation/requests`
- `/admin/phoenix-crm` (referenced in src/lib/admin/role-coverage/registry.ts)
- `/admin/rep-doctor-lists`
- `/admin/reps-plans` (referenced in src/lib/crm/reps-plans-access.ts)
- `/admin/system-issues` (referenced in src/components/admin/synthetic-journeys-dashboard.tsx)
- `/admin/visit-entry`
- `/admin/workflow-registry`
- `/coaching/import` (referenced in src/lib/navigation/portal-twins.ts)
- `/coaching/new` (referenced in src/lib/navigation/portal-twins.ts)
- `/hiring-pack/bank-account-letter` (referenced in src/lib/hiring-pack/bank-account-letter.ts)
- `/reports/vacancies/empty-seats` (referenced in src/components/reports/vacancies-report.tsx)
- `/sales/weekly/branch-mapping` (referenced in src/lib/security/access-registry.ts)
- `/sales/weekly/missing`
- `/sales/weekly/missing-products`
- `/sales/weekly/product-mapping` (referenced in src/lib/security/access-registry.ts)
- `/workspace/organogram` (referenced in src/lib/workspace/personal-workspace-nav.ts)
- `/employee-portals/actions`
- `/employee-portals/direct-orders/report` (referenced in src/lib/navigation/module-catalog.ts)
- `/employee-portals/doctor-coverage`
- `/employee-portals/doctor-coverage-settings`
- `/employee-portals/marketing-feedback/new` (referenced in app/employee-portals/marketing-feedback/page.tsx)
- `/employee-portals/payroll`
- `/employee-portals/phoenix-crm` (referenced in src/lib/navigation/portal-twins.ts)
- `/employee-portals/reps-plans` (referenced in src/lib/crm/reps-plans-access.ts)
- `/employee-portals/training-manager/create-coaching-report`
- `/employee-portals/vacancies/empty-seats` (referenced in src/lib/navigation/portal-twins.ts)
- `/employee-portals/visits/confirmations`
- `/employee-portals/visits/doctor-list` (referenced in src/lib/navigation/portal-twins.ts)
- `/employee-portals/visits/for-reps`
- `/employee-portals/visits/log`
- `/employee-portals/visits/plan`
- `/employee-portals/visits/plan-reviews`
- `/employee-portals/visits/vacation-day-requests` (referenced in src/lib/navigation/portal-twins.ts)
- `/employee/outstation/new`

#### C.3d Reached only by an in-page link (no rail, hub or tab row) (24)

- `/admin/direct-orders/new` <- app/employee-portals/direct-orders/new/page.tsx (+1 more)
- `/admin/field-crm/district-manager-plans` <- src/lib/employee-portal/regional-team-reports.ts (+1 more)
- `/admin/field-crm/team-visits` <- src/lib/employee-portal/regional-team-reports.ts (+1 more)
- `/admin/field-crm/weekly-sheet` <- src/lib/crm/weekly-sheet-summary.ts (+1 more)
- `/admin/field-sales/dsm-performance` <- src/components/admin/ceo-command-center.tsx (+1 more)
- `/admin/field-sales/med-reps-performance` <- src/components/admin/ceo-command-center.tsx
- `/admin/field-sales/source-of-sales` <- src/components/admin/ceo-command-center.tsx (+1 more)
- `/admin/field-sales/weekly-sales` <- src/components/admin/ceo-command-center.tsx (+1 more)
- `/admin/profile` <- src/components/layout/topbar.tsx
- `/recruitment/previous` <- src/components/recruitment/workspace/role-workspace.tsx (+1 more)
- `/workspace/vacancies` <- src/components/employee-portal/employee-portal-dashboard.tsx (+1 more)
- `/employee-portals/approvals/early-bird` <- src/lib/early-birds/notify.ts
- `/employee-portals/contact-review` <- app/(admin)/recruitment/contact-review/page.tsx (+1 more)
- `/employee-portals/contracts` <- app/(admin)/contracts/page.tsx (+1 more)
- `/employee-portals/direct-orders/new` <- src/lib/employee-portal/portal-quick-actions.ts (+2 more)
- `/employee-portals/district-manager-plans` <- src/lib/employee-portal/regional-team-reports.ts (+1 more)
- `/employee-portals/employees` <- src/components/offers/offer-composer.tsx (+4 more)
- `/employee-portals/marketing-requests/roi-tracking` <- src/components/employee-portal/dashboards/marketing-manager-command-center.tsx (+1 more)
- `/employee-portals/my-list` <- app/employee-portals/reps-list/page.tsx
- `/employee-portals/recruitment` <- src/components/employees/employee-management.tsx (+2 more)
- `/employee-portals/team-visits` <- src/lib/employee-portal/regional-team-reports.ts (+2 more)
- `/employee-portals/training-manager/field-coaching/archived` <- app/employee-portals/training-manager/field-coaching/page.tsx
- `/employee-portals/weekly-sheet` <- src/lib/crm/weekly-sheet-summary.ts (+1 more)
- `/marketing-requests` <- src/lib/marketing-requests/notification-link.ts (+1 more)

#### C.3e Under a listed parent with no inbound link of their own (1)

- `/workspace/marketing-requests/inbox` under `/workspace/marketing-requests`

#### C.3f Apparently orphaned (11)

- `/admin/crm-integrity` registry-only hits: []
- `/employee-portals/account-activation` registry-only hits: []
- `/employee-portals/cv-database` registry-only hits: []
- `/employee-portals/hiring-documents` registry-only hits: []
- `/employee-portals/hiring-pack` registry-only hits: []
- `/employee-portals/intake-health` registry-only hits: []
- `/employee-portals/offers` registry-only hits: []
- `/employee-portals/recruitment/screening` registry-only hits: []
- `/employee-portals/resignations` registry-only hits: []
- `/employee-portals/support-requests` registry-only hits: []
- `/employee-portals/vacation-control` registry-only hits: []

## D. Navigation depth and findability for five roles

Click counts assume the rail is open and the person knows the page's name.

| Role | Landing | Rail | To reach a typical page | Findability notes |
|---|---|---|---|---|
| Super Admin | `/admin` | 12 domains, 58 sections, 235 rows | Open a domain drawer then click a row: 2 clicks. Or sidebar search or Cmd+K: type then click | Largest rail by far (F-NAV-002). Leave approvals appear in three places; direct orders in rail, hub and approvals; Monthly Closing sits inside a 5-row band, not alone (F-NAV-004). Only 24 pages are reachable by in-page link alone (F-NAV-022) |
| HR Operations | `/hr/admin/hr-command-center` | hr rail, 9 sections drawers, 40 items | Drawer then row: 2 clicks | `/hr/business-cards` appears three times and interview calendar three times in the HR rail (F-NAV-021). The logo returns to `/hr/workspace`, not the landing (F-NAV-003) |
| Medical Rep | `/employee-portals` | portal sidebar, about 13 sections, 42 items | Section then row: 2 clicks; bottom bar for the top destinations | Portal catalog and sidebar disagree (F-NAV-001). Own search and breadcrumbs exist; pages reached from a Phoenix CRM band are deepest |
| District Manager | `/employee-portals` | about 15 sections, 63 items, an Approvals Hub band and Team Performance | 2 clicks | Approvals inside the portal use the portal's own badge switch (F-NAV-010) |
| CEO | `/admin/ceo-command-center` | 38 sections, 85 rows, Approvals Hub with 9 rows | 1 click from the command centre cards, otherwise 2 | Logo goes to the command centre (special-cased). `/admin/field-sales/*` pages are only reachable from CEO command-centre cards |

Cross-role observations: only the portal has breadcrumbs (F-NAV-020); several single-item sections repeat their heading in the row, wasting a level; objects reachable from several places include employee records, leave approvals (Leave and Excuse Approvals, Vacation Approvals, Leave Management), and direct orders.

## E. Approvals, action centre and Needs You

### E.1 Surfaces

| Surface | Route | Code | What it holds |
|---|---|---|---|
| Leave, Excuse and Plan Approvals | `/admin/approvals/vacation`, `/excuse`, plan | `src/lib/approvals-hub/` | Dedicated inboxes (migrated deep links bounce here via `MIGRATED_DEEPLINK_BASES`) |
| Expense Approvals | `/admin/outstation/expense-approvals` | outstation | Super Admin only; `OTHER_APPROVALS_MOVED_OUT` keeps it out of Other Approvals |
| Other Approvals | `/admin/approvals-hub` | `src/lib/action-center/` | Residual: resignation, contract_renewal and similar; also My Requests and History |
| Marketing Inbox, Awareness Inbox | marketing routes | marketing | Module-owned inboxes; the hub carries one line each (module-memory lock) |
| Stuck Approvals | `/admin/approvals/stuck` | `approvals-hub` | Requests waiting past their limit |
| Needs You | Super Admin board | `needsYouAdapters`, `src/lib/needs-you/sources.ts:1360` | 26 adapters, 8-second per-source timeout, heavy and light lanes |
| Bell | topbar | `in-app-notifications-bell.tsx`, `/api/notifications/in-app` | Notifications |
| Workflow Control | `/admin/workflow-control` | `definitions.ts` | Static read-only map of 8 domains; `/admin/workflow-registry` redirects here |
| Legacy | `/admin/action-center`, `/employee-portals/actions` | | Redirects |

Badges: `ApprovalNavBadge` maps 11 `navBadge` keys to endpoints through `/api/approvals/badge-counts`; the Other Approvals badge counts from two light loaders.

### E.2 Workflow map

Registry-consulting modules (DB `workflow_registry_modules`): `leave_requests` (a legacy alias), `coaching_reports`, `marketing_requests`, `outstation_expenses`, `resignations`, `probation` (hybrid), `contracts`, offers, `payroll_batches` (hybrid), `direct_orders`, and recruitment through `recruitment/db.ts`.

Code-only transition tables (not governed by the registry):

| Table | File and line | Note |
|---|---|---|
| `WEEKLY_PLAN_TRANSITIONS` | `src/lib/weekly-planning/workflow.ts:36` | Code-only |
| `EMPLOYEE_PLAN_TRANSITIONS` | `plan-v1.ts:310` | Code-only |
| `MARKET_AWARENESS_TRANSITIONS` | `src/lib/market-awareness/workflow.ts:42` | Its registry key constant is exported but unused |
| `payrollTransitions` | `src/lib/payroll/workflow.ts:16` | Hybrid with the registry |
| `CAIRO_ZONE_TRANSITIONS` | | Not a workflow |

`docs/workflow-and-route-architecture.md` omits direct orders and market awareness.

## 4. Findings

### F-NAV-001 The portal has two hand-maintained navigation lists that have drifted
- Severity High, class Architecture, confidence VERIFIED.
- Files: `src/components/employee-portal/employee-portal-layout.tsx:339-759`; `src/config/system-navigation.ts:1706-2284`; `src/lib/employee-portal/navigation.ts`; `tests/employee-portal-nav-catalog-sync.test.ts`.
- Description: the sidebar a person sees (16 sections, 91 items) is built in the layout; the catalog (11 sections, 87 items) feeds the command palette, tab titles and module locks. Eighteen sidebar destinations are missing from the catalog, and 12 catalog hrefs are not in the sidebar.
- Evidence: scripted comparison (`portal.mjs`); `navigation.ts` itself says a catalog entry does not put a link in the portal; the sync test records the gaps in `portalCatalogRecordedRoutes` rather than closing them.
- Root cause: two sources of truth grew separately and the test ratchets the drift instead of removing it.
- Impact: a new portal page gets a sidebar link but no tab title or lock mapping; a catalog entry can promise a page no one can reach.
- Fix: generate the sidebar from the catalog (flags attached to catalog rows), or generate the catalog from the layout.
- Side effects: tab titles and module locks change for the 18 pages; needs an owner pass on which of the 12 catalog-only rows to delete.
- Complexity: L.
- Acceptance: one list; sync test asserts equality with an empty allowance list.
- Regression tests: extend `employee-portal-nav-catalog-sync.test.ts` to fail on any difference.

### F-NAV-002 The Super Admin rail is 235 rows in 58 sections while the governing document says 47
- Severity Medium, class UX, confidence VERIFIED.
- Files: `system-navigation.ts:5838-5904` (`promoteHubRows`); `docs/navigation-restructure.md`.
- Description: since the 2026-09-05 promotion every hub card is a rail row. Mitigations exist (12 domains, search, Cmd+K, favourites), but the document still describes a 47-row rail.
- Evidence: per-role dump, Super Admin 58/235/280.
- Root cause: ruling 10 (Layer 1 is Approvals plus Organogram only) pre-dates the later promotion ruling; the doc was never updated.
- Impact: new staff cannot learn the layout from the doc; the rail is long for the one role that sees it all.
- Fix: update the doc to the measured structure; add a test that fails when the doc's stated count is wrong, or drop the count from the doc.
- Side effects: none.
- Complexity: S.
- Acceptance: the doc states current counts and how they are verified.
- Regression tests: a doc-sync assertion in `tests/nav-hub-promotion.test.ts`.

### F-NAV-003 The sidebar logo and the landing page disagree for several seats
- Severity Medium, class Defect, confidence VERIFIED.
- Files: `src/components/layout/sidebar.tsx` (`SidebarBrand`, about 1513-1560); `src/lib/auth/landing.ts`.
- Description: in admin mode the logo goes to `/admin/access`, with only CEO and SFE Manager special-cased in `commandCenterHomeRoles`. Finance Manager and Financial Advisor lack `admin_access:read`, so the logo leads to a refusal. In HR mode the logo goes to `/hr/workspace` while landing is `/hr/admin/hr-command-center`.
- Evidence: `aa.mjs` output of permission and landing per role; read of the logo code.
- Root cause: two separate home maps.
- Impact: the first thing a Finance Manager clicks after landing sends them to an error card.
- Fix: have the logo read `resolveLandingPathForRole`.
- Side effects: HR seats' logo changes target.
- Complexity: S.
- Acceptance: for every role the logo href equals its landing path.
- Regression tests: a role-sweep unit test comparing both functions.
- **19 November 2026 — the same cause reaches refusals, seen live.** In the production role sweep
  (continuation, section 14.3) a refused page sent each office seat to one of five places, each written
  into the page: `/admin`, `/employee-portals` (`app/(admin)/admin/workflow-control/page.tsx:16`,
  `email-templates/page.tsx:18`, `finance-command-center/page.tsx:20`), `/admin/admin-tools`
  (`view-as-seat/page.tsx:18`), `/admin/access`, or the seat's landing page. A CEO or Finance Manager refused
  Workflow Control or Email Templates is first sent to the employee portal, the wrong shell. Nothing opens
  that should not. The fix widens to: every refusal and the logo read `resolveLandingPathForRole`.

### F-NAV-004 Monthly Closing is "alone" for some roles and inside a band for others
- Severity Medium, class Inconsistency, confidence VERIFIED.
- Files: `system-navigation.ts:1399` (`sales-source-of-sales`), `:1540` (`monthly-closing`); `active-path.ts` `dedupeSectionsByHref`; `tests/navigation-ruling-11-analytics.test.ts:127-148`.
- Description: ruling 1 says Monthly Closing stands alone. For Super Admin and SFE Manager `dedupeSectionsByHref` keeps `/sales/monthly-closing` in the 5-row "Closing & Achievement" band, so the standalone section is dropped. CEO sees it alone. Finance Manager sees a "Monthly Closing" row pointing to `/admin/analytics/monthly-closing/details`, a different page.
- Evidence: `mc.mjs` output. The test skips a role when the section is absent (`if (!resolved) continue`), so the dropped section is not caught.
- Root cause: first-wins dedupe plus a test that cannot see a missing section.
- Impact: ruling 1 is not met for the two roles that use Monthly Closing most; this report does not propose reversing the ruling.
- Fix: decide which surface carries the single row for those roles and make the test assert presence per role.
- Side effects: band loses one row for Super Admin.
- Complexity: S.
- Acceptance: for each role that can see `/sales/monthly-closing`, a one-row Monthly Closing section exists.
- Regression tests: invert the `continue` into an assertion for the roles that hold the permission.

### F-NAV-005 About 19 destinations are listed more than once
- Severity Medium, class Duplication, confidence VERIFIED.
- Files: `system-navigation.ts` (script `dups.mjs`).
- Description: examples are `/admin/weekly-plans/calendar`, `/recruitment/mr-hiring` (two rail sections), `/admin/pm-products`, `/workspace/*` requests, `/admin/approvals/vacation` and `/admin/approvals/excuse` (Leave Approvals and Vacation Approvals), `/resignations`, `/admin/payslips-center`, `/admin/field-workforce-compliance`, `/admin/vacation-report`, `/admin/company-activity-report`, `/admin/direct-orders`, `/sales/monthly-closing`, `/admin/report-it/new`, `/admin/notification-confidence`, `/leave-management/vacation-report`. The HR rail repeats within itself (`/hr/business-cards` x3, interview calendar x3, hiring-documents, hiring-pack and payslips-center x2).
- Evidence: `dups.json`.
- Root cause: hub promotion adds rows without removing the hand-authored rows that already pointed at the same page.
- Impact: longer rails; `dedupeSectionsByHref` hides some copies silently depending on role, making the rail differ per role for no stated reason.
- Fix: one owner row per destination; make a repeat an explicit alias list in the config.
- Side effects: some bands shrink.
- Complexity: M.
- Acceptance: a test lists allowed repeats; any other repeat fails.
- Regression tests: new unique-href test over all rails.

### F-NAV-006 The same label points at different pages, and the same page carries different labels
- Severity Medium, class Inconsistency, confidence VERIFIED.
- Files: `system-navigation.ts`.
- Description: "Leave Management" (`/admin/finance-leave-management` vs `/leave-management`); "Fingerprint Report" (`/workspace/fingerprint-report` vs `/attendance/fingerprint-report`, in admin and HR); "Monthly Closing" (`/sales/monthly-closing` vs `/admin/analytics/monthly-closing/details`). Different labels for one page: Planning Calendar / Company Planning Calendar; D.Orders Approvals / Direct Orders; Deduction Disputes / Deductions; Daily Forecast / Phoenix CRM (`/admin/field-crm`); `/admin/outstation/expense-command` has three labels.
- Evidence: `dups.json`.
- Root cause: labels typed per row with no shared name registry.
- Impact: search and Cmd+K return near-identical results with different destinations.
- Fix: one label per destination from a registry; disambiguate the three same-label pairs.
- Side effects: labels staff are used to change.
- Complexity: M.
- Acceptance: no label maps to two destinations in one role's rail.
- Regression tests: label-uniqueness per role.

### F-NAV-007 "Approvals Hub" names three different things, and the folder names are inverted
- Severity Medium, class Naming, confidence VERIFIED.
- Files: `src/lib/action-center/`, `src/lib/approvals-hub/`, `app/(admin)/admin/approvals-hub/page.tsx`.
- Description: "Approvals Hub" is a rail section, a domain and a page; the page at `/admin/approvals-hub` is the residual inbox labelled "Other Approvals". The code folder `action-center` backs that page and `approvals-hub` backs the dedicated inboxes.
- Evidence: page and library reads.
- Root cause: successive migrations moved content without renaming.
- Impact: new developers edit the wrong folder; the page title and rail label disagree.
- Fix: rename the page route or retitle it; leave folder renames to a later move.
- Side effects: bookmarks (keep redirects).
- Complexity: M.
- Acceptance: one name per surface in UI and docs.
- Regression tests: none needed beyond redirect test.

### F-NAV-008 Ten portal pages are orphaned mirrors of admin tools
- Severity Medium, class Dead code, confidence VERIFIED.
- Files: the ten listed in section C; `tests/recruitment-hub-portal-coverage.test.ts` (`ORPHANED_PORTAL_MIRRORS`).
- Description: pages with no navigation entry and no in-page link, left after the Talent Acquisition portal role was retired. Only seven are on the test list.
- Evidence: `classify.json` orphan list; code comments.
- Root cause: role retirement removed the links but not the pages.
- Impact: live routes with their own permission surface that nobody maintains.
- Fix: redirect each to its admin twin, then delete after a retention window; add the other three to the list meanwhile.
- Side effects: external bookmarks.
- Complexity: S.
- Acceptance: the orphan list equals the set of orphaned pages computed by script.
- Regression tests: a script-backed route-orphan test.

### F-NAV-009 Admin and portal section ids collide
- Severity Medium, class Data integrity, confidence LIKELY.
- Files: `system-navigation.ts` (admin and portal arrays); `/admin/sidebar-layout`.
- Description: `approvals-hub`, `leave-management`, `payroll` and `pharmacovigilance` exist as ids in both arrays. Saved layouts are keyed by section id.
- Evidence: id comparison script; the key is not namespaced in the layout code that was read.
- Root cause: ids are only unique per array.
- Impact: a personal layout saved in one mode could reorder or hide a section in the other.
- Fix: namespace saved keys by mode.
- Side effects: existing saved layouts need a migration or a reset.
- Complexity: M.
- Acceptance: ids unique across all arrays or keys prefixed.
- Regression tests: unique-id test across arrays.

### F-NAV-010 The portal's badge switch is hand-written and covers 7 of 11 keys
- Severity Low, class Duplication, confidence VERIFIED.
- Files: `employee-portal-layout.tsx:~901-909` (`RowNavBadge`); `nav-badge.tsx`.
- Description: the shared `ApprovalNavBadge` handles 11 keys; the portal copy handles 7.
- Evidence: reading both. The shared file's own header comment documents this risk.
- Root cause: copy instead of reuse.
- Impact: a badge added to the shared map silently never shows in the portal.
- Fix: use `ApprovalNavBadge` in the portal.
- Side effects: extra requests if the batch endpoint is not shared.
- Complexity: S.
- Acceptance: one badge component.
- Regression tests: key-parity test.

### F-NAV-011 Deduction disputes are not a Needs You adapter
- Severity Medium, class Gap, confidence LIKELY.
- Files: `src/lib/needs-you/sources.ts:1360`.
- Description: calendar disputes are an adapter; the Deduction Disputes queue (which has a rail badge) is not. Dispute Center and `/admin/vacation-day-work` should be checked too.
- Evidence: adapter list read; the badge exists in the rail.
- Root cause: adapters were added per request.
- Impact: the Super Admin board can show empty while money-affecting disputes wait.
- Fix: add an adapter on the same loader the badge uses.
- Side effects: board gets longer; respect the lane rule (do not widen lanes).
- Complexity: S.
- Acceptance: board count equals the badge count.
- Regression tests: parity test between badge keys and adapters.

### F-NAV-012 Workflow Control names a registry module that does not exist
- Severity Low, class Data, confidence LIKELY.
- Files: `src/lib/workflow-control/definitions.ts` lines 372, 417, 458, 588.
- Description: `registryModuleKey: "employee_lifecycle"` matches no seeded module (real keys are resignations, probation, contracts, offers). The field is not consumed elsewhere.
- Evidence: grep; DB rows were not read.
- Root cause: a planned grouping key never created.
- Impact: harmless today; misleads anyone wiring the map to the registry.
- Fix: use the real keys or remove the field.
- Side effects: none.
- Complexity: S.
- Acceptance: every key resolves to a seeded module.
- Regression tests: key-exists test against the seed list.

### F-NAV-013 Workflow Control and the architecture doc cover only part of the workflow estate
- Severity Medium, class Documentation gap, confidence VERIFIED.
- Files: `definitions.ts`; `docs/workflow-and-route-architecture.md`.
- Description: the map has 8 domains; direct orders (registry-governed), market awareness, excuses, weekly plans and disputes are absent. The doc omits direct orders and market awareness. Five transition tables live only in code (section E.2).
- Evidence: greps of both files.
- Root cause: map is hand-written and static.
- Impact: the "single place to see every workflow" is not that.
- Fix: add the missing domains, or label the page as partial.
- Side effects: none.
- Complexity: M.
- Acceptance: every registry module and every code table appears or is declared out of scope.
- Regression tests: coverage test against `workflow_registry_modules` seeds.

### F-NAV-014 The Needs You doc says 22 sources; the registry holds 26
- Severity Low, class Documentation, confidence VERIFIED.
- Files: `docs/needs-you.md`; `sources.ts:1360`.
- Fix: update the text or remove the number. Complexity S. Acceptance: doc count matches `needsYouAdapters.length`.

### F-NAV-015 `docs/navigation-restructure.md` is stale
- Severity Low, class Documentation, confidence VERIFIED.
- Description: written 2026-08-30; cites a 3,033-line config, 299 hrefs, a 47-row rail and "hr inert"; the config is now 5,904 lines, the HR shell is live, and the rail section is "Approvals Hub".
- Fix: add a dated status block; keep the eleven rulings untouched. Complexity S.

### F-NAV-016 Finance Manager is both allowed and excluded on two rows
- Severity Low, class Dead rule, confidence VERIFIED.
- Files: `system-navigation.ts` (Leave Approvals and Excuse Approvals rows).
- Description: Finance Manager is listed in `roles` and in `excludedRoles`; the exclusion wins, so the grant is dead.
- Fix: remove the dead grant. Complexity S. Test: no row lists a role in both.

### F-NAV-017 The domain layer's comments say eleven; there are twelve
- Severity Low, class Documentation. File `sidebar-domains.ts` lines 29 and 65. Fix: change the text. Complexity S.

### F-NAV-018 A comment says the CEO lands on `/admin/sales-command`
- Severity Low, class Documentation. File `permissions.ts` near line 2060; code lands on `/admin/ceo-command-center`. Fix: change the comment. Complexity S.

### F-NAV-019 Two empty `field-crm` layouts remain
- Severity Low, class Dead code. Files: the two `field-crm/layout.tsx` files render only `RetiredTouchTrailCleanup`, scheduled for deletion. Fix: delete after the cleanup window. Complexity S.

### F-NAV-020 Only the portal has breadcrumbs
- Severity Medium, class UX, confidence VERIFIED.
- Description: admin pages show an eyebrow in the page hero as text; `BackToPreviousPage` is used by two CRM components only. With 235 rows and deep hub bands, an admin page does not say where it sits.
- Fix: derive a breadcrumb from the section and domain in the page hero. Complexity M. Acceptance: every admin page in the rail shows domain, section and page. Test: render test over the hero.

### F-NAV-021 The HR rail repeats rows within itself
- Severity Low, class Duplication. `/hr/business-cards` x3, interview calendar x3, three others x2 (see F-NAV-005). Fix: as F-NAV-005. Complexity S.

### F-NAV-022 Twenty-four pages are reachable only through an in-page link
- Severity Low, class Findability, confidence VERIFIED.
- Description: includes `/admin/field-sales/*` (four pages, from `ceo-command-center.tsx`), `/admin/profile` (topbar), `/admin/field-crm/team-visits`, `district-manager-plans`, `weekly-sheet`, `/employee-portals/approvals/early-bird`, `/marketing-requests`, `/recruitment/previous`, the portal contact-review and contracts pages. Most are intentional drill-downs; none is findable by search or Cmd+K.
- Fix: add palette-only entries for the ones a role needs by name. Complexity S.

## 5. Cross-module integrations

- Navigation reads permissions (`permissionMatrix`, `buildPermissionLookup`) and the page-fence list; a permission rename silently changes the rail (undefined key allowed).
- Badges read approvals, leave, excuse, plan, disputes and marketing loaders through `/api/approvals/badge-counts`.
- Landing reads `portal-shell-roles` and `landing.ts`; portal twins map admin URLs to portal pages.
- Needs You adapters read sales, payroll, HR, leave and marketing modules and are bound by the 8-second per-source timeout.
- The workflow registry (DB) is consulted by leave, coaching, marketing, outstation, resignations, probation, contracts, offers, payroll and direct orders.
- The command palette reads the same config and `hub-card-sections.ts`.

## 6. End-to-end workflows

1. Role lands: sign in, `app/page.tsx` redirects through `landing.ts`; the shell mode is set by role or `/hr/*` header; the rail is resolved by `getSections` then grouped by `sidebar-domains.ts`.
2. Approver works an item: badge on the rail row, open the dedicated inbox or the residual Other Approvals inbox, act, badge refreshes; if the item is stuck, it shows in Stuck Approvals; the Super Admin also sees it on Needs You if an adapter exists (F-NAV-011).
3. Portal user finds a page: sidebar, own search or breadcrumbs; bottom bar for top destinations.
4. Legacy link: old action-center or portal actions URL redirects; migrated deep links bounce to the dedicated inbox.

## 7. Duplicated or conflicting business rules

- Two portal nav lists (F-NAV-001).
- Two home maps, logo and landing (F-NAV-003).
- Two badge components (F-NAV-010).
- Approval routing split across the registry and five code-only tables (section E.2).
- Same label, different page (F-NAV-006).

## 8. Owner-locked decision records

Rulings from `docs/navigation-restructure.md`, with the part of the cluster each governs. None is proposed for reversal.

| Ruling | Governs |
|---|---|
| 1 Sales is 5 blocks; Monthly Closing alone; Targets alone | Sales rail bands; F-NAV-004 reports an enforcement gap only |
| 2 Direct Orders separate from Sales; Direct Order Exceptions is not an approval | Approvals section row "D.Orders Approvals" |
| 3 Marketing Requests its own module, ROI folded in | Marketing rows and the one-line hub entry |
| 4 Payroll and Expenses separate | Payroll and expense sections |
| 5 Weekly and Monthly Plans not under Attendance and Leave | Plans rows |
| 6 Field Force splits visits from coaching; Early Birds with Field Force | Field Force bands |
| 7 Workforce Compliance and Double Visit not training-manager-only | Their gates |
| 8 Attendance separate from Leave | Time and Leave domain |
| 9 New HR module | HR rail |
| 10 Layer 1 is Approvals plus Organogram only | Rail top level (see F-NAV-002 for the doc, not the ruling) |
| 11 No analytics module, no sales analytics | Pinned by `navigation-ruling-11-analytics.test.ts` |

Module-memory locks respected: Marketing keeps its own inbox; Needs You amber rows were a scheduling defect so lanes are never widened (F-NAV-011 asks for an adapter, not a wider lane); the Other Approvals badge counts from two light loaders; the portal landing never waits for a card; a rail row left alone by search is no hub; square edges and fits-the-screen rules.

## 9. Not inspected

- Runtime and browser behaviour (clicks, screenshots, 375px layout).
- Database rows of `workflow_registry_modules` and saved sidebar layouts.
- Template-literal and computed hrefs.
- Portal flag resolution beyond the script's approximation (optional capabilities assumed true).
- `docs/architecture.md`, and the `workspace`, `overview`, `dashboard`, `ceo`, `company-activity-report`, `reports`, `activity` and `support-requests` lib folders (line counts only).
- The `app/api` routes for approvals, approvals-hub, navigation and support beyond counts.
