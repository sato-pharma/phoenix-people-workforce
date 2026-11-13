# Phoenix — current and proposed structure

**Audit date:** 13 November 2026 · **Baseline:** `origin/main` at `10e3a1486a6d7422940c555ad0ef7d1c05f6a118` ·
read-only; nothing was changed. **Everything in Parts B to F is a design proposal.** No menu, route,
permission or file was touched.

Sources: `modules/navigation-shell.md` (the complete navigation record, sections A to E),
`src/config/sidebar-domains.ts`, `src/config/system-navigation.ts`, `docs/navigation-restructure.md`
(the owner's eleven rulings) and the nine business cluster records. Module IDs point at
`PHOENIX_SYSTEM_INVENTORY.md`; finding IDs at `PHOENIX_AUDIT_FIX_BACKLOG.md`; `REC-` IDs at
`PHOENIX_60_PLUS_RECOMMENDATIONS.md`; `FP-` IDs at `PHOENIX_FEATURE_PRESERVATION_MATRIX.md`.

## The short answer

The structure does not need to be rebuilt. The twelve-drawer layer added over the admin rail is
sound, every navigation link resolves to a real page, and most of the owner's eleven rulings are
pinned by tests. What the structure needs is **five corrections and three shared patterns**:

1. Finish the rulings where the drawer layer still contradicts them — Field Coaching and Early Birds
   sit under Time and Leave (ruling 6), Expenses sit inside the Payroll drawer (ruling 4), Direct
   Orders share a drawer with the CRM boards (ruling 2), Monthly Closing and Targets share one
   heading (ruling 1), and Weekly and Monthly Plans sit under People.
2. Give the field force one home. Its screens are spread over three drawers today.
3. Give drug-safety reporting its own restricted area instead of a band inside Marketing.
4. Gather the account, mailbox and device work that follows a person from hire to exit.
5. Remove the duplicates: about 19 destinations listed twice, one label on different pages, three
   things called "Approvals Hub".

And the three patterns: **one navigation catalogue** feeding all three rails, **one approvals
interface**, and **one detail-page layout** with breadcrumbs for every record.

---

## PART A — Current structure

### A.1 Three rails over one set of pages

| Rail | Who gets it | Size today | Source |
| --- | --- | --- | --- |
| Admin | Super Admin, CEO, Finance Manager, Financial Advisor, SFE Manager and the other admin-shell seats | 66 sections, 251 rows, 235 distinct destinations; grouped into 12 drawers. The Super Admin sees 58 sections and 235 rows | `adminNavigationSectionSeeds` after hub promotion; `sidebar-domains.ts` |
| HR | HR Operations, HR Resourcing, HR Administration | 11 sections, 72 rows, 65 destinations | `hrNavigationSectionSeeds`; `/hr/x` is a rewrite of `/x` |
| Portal | Employee, Medical Rep, District, Regional and National Sales Managers, Product and Group Product Managers, Marketing Manager, Training Manager, Manager | Two lists: 16 sections and 91 rows as built in the layout, 11 sections and 87 rows in the catalogue | `employee-portal-layout.tsx` and `system-navigation.ts` (F-NAV-001) |

Across every source there are 366 distinct destinations and **none points at a missing page**.
Of the 516 pages, 152 have no navigation row: 55 are detail pages under a listed parent, 15 are
token, public or print pages, 46 are legacy redirects, 24 are reached only from a link inside
another page, 1 sits under a listed parent with no inbound link, and 11 appear orphaned
(`modules/navigation-shell.md`, section C).

### A.2 The admin rail — twelve drawers

| Drawer | Headings inside it | Sections (ids) |
| --- | --- | --- |
| Overview | Dashboards · Explore | `command-center` · `organogram`, `employee-360`, `customer-360`, `company-activity-report` |
| Approvals Hub | Inboxes | `approvals-hub` |
| Requests | My Requests | `my-requests` |
| People | Employee Records · HR Reports · Plans & Support · Candidate CVs · Probation Tools · Recognition | `hub-people-management`, `finance-resignations` · `hub-people-reports`, `people-management` · `hub-people-plans` · `hub-people-cv-lookup` · `hub-probation-tools`, `ceo-probation` · `people-milestones-module` |
| Hiring | Recruitment & Hiring · CV Pipeline · Hiring Managers | `hub-recruitment-hiring` · `hub-recruitment-pipeline`, `recruitment-hiring` · `ceo-recruitment-candidates` |
| Time & Leave | Attendance Reports · Calendars · Attendance Setup · Leave · Field Coaching | `attendance-management`, `finance-fingerprint-report` · `attendance-management-calendars`, `ceo-company-calendar` · `attendance-management-setup` · `leave-management`, `finance-leave-management`, `vacation-sources` · `field-coaching`, `early-birds` |
| Payroll | Payroll Management · Expense Desk · Expense Records · Automation | `payroll`, `finance-payslips-center` · `expenses-outstation` · `expenses-outstation-records` · `automated-payroll` |
| Sales | Closing & Achievement · Sales Imports · Sales Mapping · Sales Integrity · Targets & Closing · Weekly Sales | `sales-source-of-sales` · `sales-sos-imports` · `sales-sos-mapping` · `sales-sos-integrity` · `sales-vs-target-module`, `sales-targets-module`, `monthly-closing`, `sales-spotlight-module`, `pm-product-master` · `sales-weekly-module` |
| Orders & CRM | Order Desk · Direct Order Pharmacies · Direct Order Setup · CRM Boards · CRM Data Quality · Field Evidence · Toll Manufacturing | `sales-direct-orders` · `sales-direct-orders-pharmacies` · `sales-direct-orders-setup` · `crm` · `crm-integrity` · `verified-captures` · `production-planning` |
| Marketing | ROI · Requests & Inbox · Validation & Control · Pharmacovigilance | `hub-marketing-roi` · `hub-marketing-requests`, `workspace-marketing-requests` · `hub-marketing-control` · `hub-pharmacovigilance`, `pharmacovigilance` |
| Platform | Platform Health · Email & Notifications · Data & Maintenance · My Tools · Access Control · Comms Templates | `admin-tools` · `admin-tools-comms` · `admin-tools-data` · `admin-tools-personal` · `access-communication` · `access-communication-templates` |
| Master Data | Master Data · Customers Database | `master-data` · `hub-customers-database` |

All 66 section ids are placed in exactly one drawer (`modules/navigation-shell.md`, section A.3).
The row-by-row content of every section, with its address and gate, is in section A.1 and A.2 of
that record.

### A.3 The HR rail — eleven sections

Overview (1 row) · People (15) · Recruitment (12) · WhatsApp & Posts (6) · Employee Requests (3) ·
Attendance & Calendars (13) · Leave Management (3) · Payroll (4) · Probation (3) · Performance (7) ·
My Requests (5).

### A.4 The portal rail — sixteen sections as built

Training Manager (5 rows) · Phoenix CRM (5) · My Workspace (10) · Social (4) · Approvals Hub (6) ·
Sales Data (6) · Performance (9) · Forecast & Target (3) · Recruitment (4) · Field Work (10) ·
KPIs (4) · Marketing & ROI (11) · Payroll (3) · Outstation Expenses (5) · Leaves Management (4) ·
Other (2). Each row is shown or hidden by one of about 100 per-role flags.

### A.5 The second layer — hub pages

Twenty-one card lists hold 193 cards over 189 destinations. Since the owner's ruling of 5 September
2026 a hub row in the rail is replaced by its cards, shown as headed bands; that is what took the
Super Admin's rail to 235 rows. **That ruling is not proposed for reversal** (see Part F, decision
P-1).

### A.6 Approvals and attention surfaces

Leave, Excuse and Plan inboxes (`/admin/approvals/*`); Expense Approvals; the residual Other
Approvals inbox with My Requests and History (`/admin/approvals-hub`); the Marketing Inbox and
Awareness Inbox, which Marketing keeps as its own; Stuck Approvals; the Super Admin's Needs You
board (26 sources); the notification bell; and the read-only Workflow Control map
(`modules/navigation-shell.md`, section E).

### A.7 The code structure behind the menu

| Layer | Today |
| --- | --- |
| Pages | 516 under `app/`, in three shells |
| Endpoints | 1,256 handlers under `app/api/` |
| Business logic | 149 domain folders and files under `src/lib/` |
| Components | 85 folders, 1,054 files under `src/components/` |
| Module boundaries | By folder name and convention; 34 page and route files reach the database directly, 15 domain files import from the component layer (F-ENG-002, F-ENG-003) |

The 157 modules found are listed with their current location in `PHOENIX_SYSTEM_INVENTORY.md`,
section 3.

---

## PART B — Proposed structure

### B.1 Sixteen areas, one vocabulary for all three rails

The proposal keeps the drawer layer and re-cuts it from twelve drawers to sixteen areas. Four of the
new areas exist because a ruling says the work is separate (Expenses, Direct Orders) or because the
people and the access are different (Field Force, Safety). The same sixteen names are used in the
admin rail, the HR rail and the portal, each role seeing only its own.

| # | Area | What it is for | Sub-areas | Seen by (unchanged gates) |
| --- | --- | --- | --- | --- |
| 1 | **Home** | Where the day starts for this seat | The seat's command centre · Needs You (Super Admin) · Explore: Employee 360, Customer 360, Company Activity | Every role, each with its own landing |
| 2 | **Organogram** | The company structure | One row of its own (ruling 10) | As today |
| 3 | **Approvals** | Everything waiting for this seat's decision | Leave · Excuse · Plans · Expenses · Direct Orders · Other · Stuck. Marketing keeps its own inbox and shows one line here | Approvers |
| 4 | **My Requests** | What this seat has asked for | Submitted · History · New request (leave, excuse, business card, support, expense) | Everyone |
| 5 | **People** | The employee record from hire to exit | Employee Records (employees, record gaps, contracts, resignations, retention) · Probation · HR Reports and Reminders · Recognition · Requests and Support · **Accounts, Mailboxes and Devices** | HR seats, CEO, Super Admin |
| 6 | **Hiring** | From an inbound CV to a signed offer and joining papers | Pipeline and candidates · CV tools and CV Lookup · Interviews · Offers · Joining documents · Job posts · WhatsApp inbox | HR Resourcing, hiring managers, Super Admin |
| 7 | **Time and Leave** | Attendance and leave, kept as two separate sub-areas (ruling 8) | Attendance (reports, disputes, setup) · Leave (management, sources, balances) · Calendars | HR seats, managers, Finance (read) |
| 8 | **Payroll** | Paying people | Payroll run · Payslips · Deductions and Disputes · Incentives · Automation · My Pay (portal) | Finance, CEO, HR Operations (read), Super Admin; everyone for own pay |
| 9 | **Expenses** | Outstation and expense claims, apart from Payroll (ruling 4) | Expense Desk · Expense Records · Policy | Claimants, approvers, Finance, Super Admin |
| 10 | **Sales** | Five blocks, exactly (ruling 1) | Source of Sales (imports, mapping, integrity, territory) · Weekly Sales · Sales vs Target (with Spotlight and the Business Review pack) · **Targets** (alone) · **Monthly Closing** (alone) | Sales seats, SFE, Finance, CEO, Super Admin |
| 11 | **Direct Orders** | Direct orders, apart from Sales (ruling 2) | Order Desk · Pharmacies · Collections and Reconciliation · Setup (caps) · Exceptions (not an approval) | Sales managers, SFE, Finance, CEO, Super Admin |
| 12 | **Field Force** | The reps' work in the field | Visits (Phoenix CRM boards, lists, KPIs and ranks) · Plans (week and month) · Coaching (ride-alongs, double visit, skills survey) · Early Birds · Compliance · Data Quality · Field Evidence | Reps, field managers, SFE, Training, CEO, Super Admin |
| 13 | **Marketing** | Marketing spend and its return | Requests and Inbox · ROI (folded in, ruling 3) · Validation and Control · Market Awareness · Monthly Functions and Field Feedback · Visual Aids | Marketing seats, Finance, CEO, Super Admin |
| 14 | **Safety** | Drug-safety reporting — patient data | Report It (submit) · Reports Dashboard (restricted) · Training Evidence | Everyone can submit; reading stays restricted exactly as today |
| 15 | **Production Planning** | Toll manufacturing plan | One row of its own | Super Admin, CEO, Finance Manager |
| 16 | **Master Data** | The catalogues every report reads | Customers and Pharmacies · Areas, Bricks and Territories (reference) · Products · Distributors | Master-data keepers, Super Admin |
| — | **Platform** | Running the system | Health · Access Control · Email and Notifications · Templates · Data and Maintenance · Workflow Control · My Tools | Super Admin |

Platform is the seventeenth row and is listed apart because only the Super Admin sees it. No area
is an "analytics" area and no label uses the word as a module name (ruling 11).

### B.2 What changes inside the areas

| Change | Detail | Why |
| --- | --- | --- |
| Field Force becomes an area | Takes `crm`, `crm-integrity`, `verified-captures` from Orders & CRM; `field-coaching`, `early-birds` from Time & Leave; the Weekly / Monthly Plans row from People | Ruling 6, ruling 5; one home for one audience |
| Direct Orders becomes an area | Takes `sales-direct-orders`, `sales-direct-orders-pharmacies`, `sales-direct-orders-setup` | Ruling 2 |
| Expenses becomes an area | Takes `expenses-outstation`, `expenses-outstation-records` out of the Payroll drawer | Ruling 4 says "totally separate" |
| Sales is re-headed as exactly five blocks | Source of Sales absorbs the Imports, Mapping and Integrity headings; Targets and Monthly Closing each stand alone for every role | Ruling 1; closes F-NAV-004 |
| Safety becomes an area | Takes `hub-pharmacovigilance`, `pharmacovigilance` from Marketing, and the training-evidence page | Different audience, different access, patient data (F-MKT-001, F-MKT-002, F-MKT-009) |
| Accounts, Mailboxes and Devices band inside People | New Hire Mailboxes, Mailbox Revocation, Mailbox Monitor, Device Custody, tablets, email signature | These follow the person's lifecycle; today they are split between People and Platform |
| CV Lookup moves to Hiring | From People · Candidate CVs | It is a hiring tool |
| Production Planning stands alone | From Orders & CRM · Toll Manufacturing | It is neither an order nor a CRM screen |
| Product master moves to Master Data | From Sales · Targets & Closing | It is a catalogue |
| "Approvals" is one name | The drawer, the residual inbox and the portal band stop sharing the label "Approvals Hub" for three different things | F-NAV-007 |

### B.3 Three shared patterns

**One navigation catalogue.** Every destination is declared once — address, label, area, sub-area,
gate — and the admin rail, the HR rail, the portal sidebar, the portal bottom bar, the command
palette and the breadcrumbs are all read from it. This removes the second portal list (F-NAV-001),
the hand-written badge switch (F-NAV-010) and the label drift (F-NAV-006).

**One approvals interface.** Every approval — leave, excuse, plan, expense, direct order, offer,
resignation, contract, payroll step — appears as the same row with the same actions (open, approve,
return, reject, comment), whichever inbox it sits in. Marketing keeps its own inbox, as locked. A
decision still belongs to the seat that owns it today; nothing here changes who approves.

**One detail-page layout.** An employee, a candidate, a customer, an order, a request, a payroll
run: each opens as the same frame — title, status, breadcrumb, the record's tabs, and a "Related"
strip linking to the same person or customer in the other areas. This is how cross-module entry
points are added without adding menu rows.

### B.4 Role dashboards

Each seat already lands on its own page (eight landing rules in `src/lib/auth/landing.ts`). The
proposal keeps every landing and makes Home the single name for it, fixes the logo link so that it
always returns to the same page as the landing (F-NAV-003), and shows on each Home the same three
blocks in the same order: what needs me, what I asked for, my numbers.

### B.5 Search, notifications and depth

- **Search.** The admin palette, the admin sidebar search and the portal command bar become one
  search reading the catalogue, available in all three shells, returning only what the seat may open.
- **Notifications.** The bell stays; a notifications page lists everything it has shown, by area,
  so a missed notice can be found again.
- **Depth.** Every page is at most two clicks from the rail today, and stays so. The 24 pages
  reachable only from an in-page link each gain a breadcrumb back to their parent (F-NAV-022).

### B.6 The code structure that should follow the menu

The proposal does not move folders for its own sake. It asks for one rule: each of the sixteen areas
has one owner folder under `src/lib/`, other areas read it through that folder's exported
functions, and pages and routes never open the database themselves. The first steps are the
boundary rules in REC-001 to REC-006; the large-file splits come later and are sized in
`PHOENIX_FOLLOW_UP_SESSIONS.md`, session S11.

---

## PART C — Comparison

| Aspect | Today | Proposed |
| --- | --- | --- |
| Admin drawers | 12 | 16 areas plus Platform |
| Navigation lists to maintain | 4 (admin, HR, portal catalogue, portal layout) | 1 catalogue, three views |
| Field force screens | In three drawers (Orders & CRM, Time & Leave, People) | One area |
| Expenses | Inside the Payroll drawer | Own area |
| Direct orders | Shares a drawer with CRM | Own area |
| Sales headings | Six, with Monthly Closing and Targets under one | Five, with each alone |
| Drug-safety reporting | A band inside Marketing | Own restricted area |
| Mailbox and device work | Split between People and Platform | One band inside People |
| Destinations listed twice | About 19 (F-NAV-005) | 0, enforced by a test |
| Same label on different pages | Several (F-NAV-006) | 0, enforced by a test |
| Things named "Approvals Hub" | 3 (F-NAV-007) | 1, named "Approvals" |
| Breadcrumbs | Portal only (F-NAV-020) | All three shells |
| Search | Three separate tools | One |
| Logo link | Differs from the landing for several seats (F-NAV-003) | Always the landing |
| Pages with no way back | 24 in-page-only pages | Breadcrumb on each |
| Routes | 516 pages, 1,256 handlers | **Unchanged** |
| Access gates | Role, permission and page fence per row | **Unchanged** |
| Hub promotion (cards shown as bands) | Owner ruling of 5 September 2026 | **Unchanged** |

---

## PART D — Migration mapping

### D.1 Every admin section — where it goes

| Section id | Heading today | Drawer today | Proposed area · sub-area | Moves? |
| --- | --- | --- | --- | --- |
| `command-center` | Dashboards | Overview | Home | Renamed drawer only |
| `organogram` | Explore | Overview | Organogram (own row) | No |
| `employee-360` | Explore | Overview | Home · Explore | No |
| `customer-360` | Explore | Overview | Home · Explore; also linked from Master Data · Customers | No |
| `company-activity-report` | Explore | Overview | Home · Explore (its second listing under HR Reports is removed) | Duplicate removed |
| `approvals-hub` | Inboxes | Approvals Hub | Approvals | Renamed "Approvals" |
| `my-requests` | My Requests | Requests | My Requests | No |
| `hub-people-management` | Employee Records | People | People · Employee Records; the mailbox and device rows go to People · Accounts, Mailboxes and Devices | Split inside People |
| `finance-resignations` | Employee Records | People | People · Employee Records | No |
| `hub-people-reports` | HR Reports | People | People · HR Reports | No |
| `people-management` | Compliance | People | People · HR Reports | No |
| `hub-people-plans` | Plans & Support | People | Weekly / Monthly Plans → Field Force · Plans; Support and Business Card requests → People · Requests and Support | **Yes** (one row) |
| `hub-people-cv-lookup` | Candidate CVs | People | Hiring · CV tools | **Yes** |
| `hub-probation-tools` | Probation Tools | People | People · Probation | No |
| `ceo-probation` | Probation Tools | People | People · Probation | No |
| `people-milestones-module` | Recognition | People | People · Recognition | No |
| `hub-recruitment-hiring` | Recruitment & Hiring | Hiring | Hiring · Pipeline, Offers, Joining documents; Business Cards → People · Requests and Support | One row |
| `hub-recruitment-pipeline` | CV Pipeline | Hiring | Hiring · Pipeline | No |
| `recruitment-hiring` | CV Tools | Hiring | Hiring · CV tools | No |
| `ceo-recruitment-candidates` | Hiring Managers | Hiring | Hiring · Interviews | No |
| `attendance-management` | Attendance Reports | Time & Leave | Time and Leave · Attendance | No |
| `finance-fingerprint-report` | Attendance Reports | Time & Leave | Time and Leave · Attendance | No |
| `attendance-management-calendars` | Calendars | Time & Leave | Time and Leave · Calendars; HR Reminders → People · HR Reports | One row |
| `ceo-company-calendar` | Calendars | Time & Leave | Time and Leave · Calendars | No |
| `attendance-management-setup` | Attendance Setup | Time & Leave | Time and Leave · Attendance (setup) | No |
| `leave-management` | Leave | Time & Leave | Time and Leave · Leave | No |
| `finance-leave-management` | Leave | Time & Leave | Time and Leave · Leave (one "Leave Management" label, not two) | Label merged |
| `vacation-sources` | Leave | Time & Leave | Time and Leave · Leave | No |
| `field-coaching` | Field Coaching | Time & Leave | Field Force · Coaching | **Yes** |
| `early-birds` | Field Coaching | Time & Leave | Field Force · Early Birds | **Yes** |
| `payroll` | Payroll Management | Payroll | Payroll · Payroll run, Deductions and Disputes | No |
| `finance-payslips-center` | Payroll Management | Payroll | Payroll · Payslips | No |
| `automated-payroll` | Automation | Payroll | Payroll · Automation | No |
| `expenses-outstation` | Expense Desk | Payroll | Expenses · Expense Desk | **Yes** |
| `expenses-outstation-records` | Expense Records | Payroll | Expenses · Expense Records | **Yes** |
| `sales-source-of-sales` | Closing & Achievement | Sales | Sales · Source of Sales | Heading |
| `sales-sos-imports` | Sales Imports | Sales | Sales · Source of Sales (imports) | Heading |
| `sales-sos-mapping` | Sales Mapping | Sales | Sales · Source of Sales (mapping, territory) | Heading |
| `sales-sos-integrity` | Sales Integrity | Sales | Sales · Source of Sales (integrity) | Heading |
| `sales-vs-target-module` | Targets & Closing | Sales | Sales · Sales vs Target | Heading |
| `sales-targets-module` | Targets & Closing | Sales | Sales · Targets (alone) | Heading |
| `monthly-closing` | Targets & Closing | Sales | Sales · Monthly Closing (alone) | Heading |
| `sales-spotlight-module` | Targets & Closing | Sales | Sales · Sales vs Target (Spotlight) | Heading |
| `pm-product-master` | Targets & Closing | Sales | Master Data · Products | **Yes** |
| `sales-weekly-module` | Weekly Sales | Sales | Sales · Weekly Sales | No |
| `sales-direct-orders` | Order Desk | Orders & CRM | Direct Orders · Order Desk | **Yes** |
| `sales-direct-orders-pharmacies` | Direct Order Pharmacies | Orders & CRM | Direct Orders · Pharmacies | **Yes** |
| `sales-direct-orders-setup` | Direct Order Setup | Orders & CRM | Direct Orders · Setup, Collections and Reconciliation | **Yes** |
| `crm` | CRM Boards | Orders & CRM | Field Force · Visits | **Yes** |
| `crm-integrity` | CRM Data Quality | Orders & CRM | Field Force · Data Quality; double-visit rows → Coaching; Field Compliance → Compliance | **Yes** |
| `verified-captures` | Field Evidence | Orders & CRM | Field Force · Field Evidence | **Yes** |
| `production-planning` | Toll Manufacturing | Orders & CRM | Production Planning (own row) | **Yes** |
| `hub-marketing-roi` | ROI | Marketing | Marketing · ROI | No |
| `hub-marketing-requests` | Requests & Inbox | Marketing | Marketing · Requests and Inbox | No |
| `workspace-marketing-requests` | Requests & Inbox | Marketing | Marketing · Requests and Inbox | No |
| `hub-marketing-control` | Validation & Control | Marketing | Marketing · Validation and Control | No |
| `hub-pharmacovigilance` | Pharmacovigilance | Marketing | Safety · Report It, Reports Dashboard | **Yes** |
| `pharmacovigilance` | Pharmacovigilance | Marketing | Safety | **Yes** |
| `admin-tools` | Platform Health | Platform | Platform · Health | No |
| `admin-tools-comms` | Email & Notifications | Platform | Platform · Email and Notifications | No |
| `admin-tools-data` | Data & Maintenance | Platform | Platform · Data and Maintenance, Workflow Control | No |
| `admin-tools-personal` | My Tools | Platform | Platform · My Tools | No |
| `access-communication` | Access Control | Platform | Platform · Access Control | No |
| `access-communication-templates` | Comms Templates | Platform | Platform · Templates | No |
| `master-data` | Master Data | Master Data | Master Data | No |
| `hub-customers-database` | Customers Database | Master Data | Master Data · Customers and Pharmacies | No |

All 66 sections are accounted for. Sixteen change drawer; the rest keep their place or change
only a heading. **No address changes.**

### D.2 The HR rail

| Section today | Proposed |
| --- | --- |
| Overview | Home |
| People | People (Employee Records; Accounts, Mailboxes and Devices) |
| Recruitment | Hiring |
| WhatsApp & Posts | Hiring · Job posts and WhatsApp inbox |
| Employee Requests | People · Requests and Support |
| Attendance & Calendars | Time and Leave · Attendance, Calendars (the repeated business-card and interview-calendar rows are listed once, F-NAV-021) |
| Leave Management | Time and Leave · Leave |
| Payroll | Payroll |
| Probation | People · Probation |
| Performance | Field Force and Sales rows, each under its own area name |
| My Requests | My Requests |

### D.3 The portal rail

| Section today | Proposed |
| --- | --- |
| My Workspace | Home |
| Approvals Hub | Approvals |
| Phoenix CRM, Field Work, KPIs | Field Force (Visits, Plans, Coaching, Early Birds) |
| Training Manager | Field Force · Coaching (the seat's own rows first) |
| Sales Data, Performance, Forecast & Target | Sales (Source of Sales, Sales vs Target, Targets, Monthly Closing as the seat may see them) |
| Marketing & ROI | Marketing |
| Payroll | Payroll · My Pay |
| Outstation Expenses | Expenses |
| Leaves Management | Time and Leave · Leave |
| Recruitment | Hiring |
| Social | Home · Social |
| Other | Safety · Report It; Production Planning; the rest under their own area |

The ten portal pages that mirror admin tools and have no entry (F-NAV-008) are decision record
DR-06 in the preservation matrix; they stay reachable until decided.

### D.4 Modules and features

- **Every module:** the "Proposed home" column of the module register in
  `PHOENIX_SYSTEM_INVENTORY.md`, section 3, gives the area and sub-area for all 157 modules.
- **Every feature:** the "Proposed location" column of `PHOENIX_FEATURE_PRESERVATION_MATRIX.md`,
  section 3, gives it for every listed feature.
- **Pages with no navigation row:** they follow their parent module; none is removed.

---

## PART E — Business justification

| Change | Usability | Consistency | Maintainability |
| --- | --- | --- | --- |
| Field Force as one area | A field manager finds visits, plans, coaching and Early Birds together instead of in three drawers | Same area name in the admin rail and the portal | One owner for field rules; closes the gap between ruling 6 and the drawer layer |
| Direct Orders alone | The order desk is no longer beside unrelated CRM boards | Matches ruling 2 at every level | Order-desk changes stop touching CRM navigation |
| Expenses alone | A claimant and an approver see claims without opening Payroll | Matches ruling 4 at every level | Expense and payroll gates are no longer mixed in one drawer |
| Five sales blocks | Monthly Closing and Targets are each one click and never hidden inside another band | One rule for every role (F-NAV-004) | A single test can pin the five blocks |
| Safety area | Anyone can find where to report; the restricted dashboard is not presented as a marketing page | Patient data is labelled as such | Access rules for safety data live in one place (REC-051) |
| Accounts, Mailboxes and Devices | HR follows a joiner or leaver through accounts, mailbox and device in one place | Lifecycle steps appear in lifecycle order | The off-boarding chain becomes visible end to end (F-COM-003) |
| One catalogue | Labels and rows are the same wherever a page is listed | No second list to drift | One file to change, one test to run (F-NAV-001) |
| One approvals interface | An approver learns one screen | Same actions and wording on every decision | Three ways of raising an approval notice become one (F-COM-024) |
| One detail layout and breadcrumbs | People always know where they are and how to go back | Same frame for every record | 516 pages share one page shell instead of hand-built headers (F-UXS-007) |
| One search | The same search everywhere | Results respect the seat's access | Three tools become one |

What is deliberately **not** proposed: an analytics area (ruling 11), merging Attendance with Leave
(ruling 8), folding Marketing's inbox into the general one, undoing hub promotion, or showing any
row to a wider audience.

---

## PART F — Transition safety

### F.1 Principles

1. **Navigation only.** The restructuring changes which heading a row sits under. It changes no
   route, no permission, no page fence and no server-side check. Hiding or moving a link is not a
   security change in this system; the server check is the boundary.
2. **No address changes.** Bookmarks, emailed links and notification links keep working. If a route
   is ever renamed later, the old one redirects, as the existing legacy redirects do.
3. **Same gate on every row.** A moved row carries its `roles`, `excludedRoles`, `permissions` and
   page fence unchanged.
4. **One step at a time, each reversible.** Every step is a change to the drawer layer or the
   catalogue and can be reverted by reverting one file.

### F.2 Steps

| Step | What happens | Proof before it ships |
| --- | --- | --- |
| 1. Record the baseline | For every role, list the destinations it can reach today | A stored snapshot per role |
| 2. Add the guard tests | Every page has a navigation row or a named reason for having none; no destination listed twice; no label on two pages; the eleven rulings pinned | Tests fail when broken on purpose |
| 3. Build the catalogue beside today's lists | The catalogue produces the same three rails as today | Row-for-row equality with step 1, per role |
| 4. Switch the portal to the catalogue | The second portal list is removed | Per-role portal rail equal to the built sidebar of step 1, differences listed and decided |
| 5. Re-cut the drawers | Twelve drawers become sixteen areas, one area per release | Per-role reachable set unchanged; role sweep with the affected seats; desktop and phone-width (web) look |
| 6. Remove duplicates and fix labels | The 19 double listings and the shared labels | Reachable set unchanged |
| 7. Breadcrumbs, one search, logo link | Shell changes | Browser look at desktop and phone-width (web) |
| 8. Tell the people it affects | A short "what moved" note per role, shown once in the shell | Wording agreed by the owner |

### F.3 Decisions that belong to the owner

| Decision | Question | Default if not decided |
| --- | --- | --- |
| P-1 | Hub promotion stays. Should setup-only pages (policies, caps, mappings) be allowed to sit as tabs inside their parent page to shorten the Super Admin's rail? | Leave the rail as it is |
| P-2 | Should Time and Leave stay one drawer with two sub-areas, or become two drawers? | One drawer, two sub-areas, as built today |
| P-3 | Is "Safety" the right name for the drug-safety area? | Keep "Pharmacovigilance" as the label |
| P-4 | Should the Business Review pack sit under Sales vs Target, or on Home for the seats that read it? | Leave where it is today |
| P-5 | The decision records DR-01 to DR-11 in the preservation matrix | Everything stays |

### F.4 What could go wrong, and the guard

| Risk | Guard |
| --- | --- |
| A row loses its gate when it moves | Step 2 test compares gates before and after; the server check is untouched in any case |
| A role loses sight of a page it uses | Step 1 snapshot compared after every step |
| The portal's two lists disagree on what a role should see | Differences are listed and decided, not resolved by picking one list |
| A locked ruling is undone by accident | The rulings are pinned by tests before any drawer is re-cut |
| People cannot find a moved row | One search over the catalogue; "what moved" note; old headings kept as search words |
