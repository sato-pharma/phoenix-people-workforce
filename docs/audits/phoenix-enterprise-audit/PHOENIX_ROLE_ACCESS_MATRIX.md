# Phoenix — role-to-module access matrix

**Audit date:** 13 November 2026 · **Baseline:** origin/main at 10e3a1486a6d7422940c555ad0ef7d1c05f6a118 · read-only; no permission, role or policy was changed.

Sources: the cluster records in `docs/audits/phoenix-enterprise-audit/modules/` (cited by file and section, or by finding ID) and five source files opened to confirm single points (cited as `path:line`). Roles only; no person is named.

## 1. How access is decided

1. **Sign-in and session.** A person signs in with a login id and password. The server sets a signed, http-only session cookie tied to a session row, and sign-in is throttled per account and per address (platform.md PLT-02). Each request resolves one identity: role, record scope, and whether a test persona or a seat view is active (platform.md §5).
2. **Roles.** 19 roles: 18 assignable plus the retired HR Advisory seat, kept in the list by a locked rule (platform.md PLT-03, §8).
3. **Permission matrix.** 70 resources and 7 actions (read, create, update, delete, approve, export, import). Section 3 prints the compiled defaults. At run time the table `role_permission_overrides` is merged over them with a 30-second cache per process. **That table is live data and was not read in this audit**, so every cell here is a default, not a statement about production today. Hard boundaries and the portal's minimum permissions cannot be overridden (platform.md PLT-03).
4. **Scopes.** The matrix says what a role may do; the scope says whose records. The records name seven scopes (self, team, hierarchy, line, company, none, system). Company: Super Admin, CEO, Finance Manager, HR Operations. Team: District Manager, Manager. Hierarchy: Regional Manager. Line: National Sales Manager, Product Manager, Group Product Manager, Marketing Manager. Self: every other role (`src/lib/auth/permissions.ts:2086-2122`). `system` belongs to internal jobs only; the Super Admin is `company`, and so is bound by the matrix, by overrides and by module locks (platform.md PLT-03). Sales, payroll and expenses have their own scope functions, which do not always agree with the general one (`permissions.ts:2310-2350`, `2353-2378`, `2379-2410`).
5. **Seat fences and View as Seat.** Two HR seats are fenced out of pages their keys would open (HR Resourcing 19 paths, HR Administration 11). The Super Admin can view the application as a seat, read-only (platform.md PLT-04).
6. **Navigation is convenience; the server check is the boundary.** A rail row shows when role, permission and page fence allow it; hiding it protects nothing, because the page and the API assert again (navigation-shell.md §B.3; platform.md §5). One rail detail fails open: an undefined permission key counts as allowed, so a mistyped key shows the row. The server still decides.
7. **Role-name gates.** Some routes check a role name or a named list instead of a matrix key (for example the CEO email tools, distribution lists, Workflow Control and the Automated Payroll actors). An override in the access screen does not move these (platform.md §7.1; payroll-money.md PAY-01).
8. **The database.** The application uses the service role at 2,671 call sites against 7 user-scoped ones, and the service role bypasses row-level security. For an application request the server check is therefore the only fence (F-PLT-003). Row-level security is a second fence around the application, not behind it: it is on for 556 of 559 application tables, and the anonymous browser role holds no table privilege (database.md §1; F-DB-008, F-DB-009).

**Measured (platform.md §3.2).** Of 833 route files with a mutating handler, 665 resolve the caller's session context; the other 168 were each classified (scheduled jobs, webhooks, token and credential routes, routes behind a named `require` helper). Of the 665, 466 (665 less 199) carry a permission assertion in the route file and **199 assert inside the service the route calls** (F-PLT-002; 14 of those services were opened and each held the assertion; about 185 were not opened). In a hand sample of 74 routes the guard came before the first body read or write every time. **No mutating route without a server-side check was found.**

## 2. The roles

Shell: `admin`, `HR` (the admin pages under the `/hr` address) or `portal` (navigation-shell.md §B.1, §B.2; `src/lib/auth/portal-shell-roles.ts:20-31`). Landing: `src/lib/auth/landing.ts:13-42`. Scope: `permissions.ts:2086-2122`, with the sales and expenses scope in brackets where it differs. The last column is derived from the grants in section 3.

| Role | Shell | Landing page | Record scope | What the seat is for |
|---|---|---|---|---|
| Employee | portal | `/employee-portals` | self | Self-service: profile, leave, pay, claims |
| Medical Rep | portal | `/employee-portals` | self | Field visits, plans and customer lists |
| District Manager | portal | `/employee-portals` | team | First-line field manager |
| Regional Manager | portal | `/employee-portals` | hierarchy | Second-line field manager |
| National Sales Manager | portal | `/employee-portals` | line | Head of a sales line |
| Product Manager | portal | `/employee-portals` | line | Marketing functions sheet, field feedback, coaching |
| Group Product Manager | portal | `/employee-portals` | line | Approves marketing functions and awareness |
| SFE Manager | admin, flat rail | `/admin/sfe-command-center` | self (sales, expenses: company) | Weekly sales, CRM checks, plans |
| Training Manager | portal | `/employee-portals/training-manager` | self (expenses: line) | Coaching reports and skills surveys |
| Marketing Manager | portal | `/employee-portals` | line | Awareness, marketing functions, visual aids |
| Finance Manager | admin | `/admin/finance-command-center` | company (expenses: self) | Company-wide finance reading |
| Financial Advisor | admin | `/workspace/marketing-requests/inbox` | self | Marketing finance step; finance payroll files |
| HR Advisory (retired) | admin | `/admin` | self | Retired; cannot be assigned |
| HR Operations | HR | `/hr/admin/hr-command-center` | company | Employee records, attendance, leave, payroll inputs |
| HR Resourcing (shown as Talent Acquisition) | HR | `/hr/admin/hr-command-center` | self | Recruitment, candidates, offers |
| HR Administration (shown as HR Operations Specialist) | HR | `/hr/admin/hr-command-center` | self | Employee documents, HR daily report |
| Manager | portal | `/employee-portals` | team | Head Office team manager |
| CEO | admin | `/admin/ceo-command-center` | company | Executive reading, selected approvals |
| Super Admin | admin | `/admin` | company | Configuration, money decisions, administration |

## 3. Role by resource matrix

Copied in full from platform.md §3.1, with its legend and its "facts read from the matrix" paragraph.

Source: `permissionMatrix` (the compiled default matrix after hard boundaries, HR-function composition and portal minimums). It does not include rows from `role_permission_overrides` (a live table not read here). Letters: R read, C create, U update, D delete, A approve, X export, I import. Empty cell means no grant. Roles: Emp Employee, MR Medical Rep, DM District Manager, RM Regional Manager, NSM National Sales Manager, PM Product Manager, GPM Group Product Manager, SFE SFE Manager, Trn Training Manager, Mkt Marketing Manager, Fin Finance Manager, FA Financial Advisor, HRAdv HR Advisory (retired), HROp HR Operations, HRRes HR Resourcing (shown as Talent Acquisition), HRAd HR Administration (shown as HR Operations Specialist), Mgr Manager, CEO, SA Super Admin. Scopes (`scopeForRole`): company = Super Admin, CEO, Finance Manager, HR Operations; team = District Manager, Manager; hierarchy = Regional Manager; line = National Sales Manager, Product Manager, Group Product Manager, Marketing Manager; self = all other roles.

Facts read from the matrix: Super Admin holds 67 of 70 resources (not `spotlight_self`, `performance_card_self`, `account_activation`) and `delete` only on Super Admin rows plus SFE Manager on `leave`; ten resources are Super Admin only (`admin`, `communication`, `admin_access`, `system_cleanup`, `permission_admin`, `mailbox_monitor`, `user_admin`, `user_activity`, `synthetic_journeys`, `customer_identity`); `account_activation` is granted to nobody (F-PLT-010); the retired HR Advisory holds only the self-service create on support and business-card requests; CEO holds 43 resources, all a subset of Super Admin's; `approve` is held outside Super Admin and CEO on 12 resources.

| Resource | Emp | MR | DM | RM | NSM | PM | GPM | SFE | Trn | Mkt | Fin | FA | HRAdv | HROp | HRRes | HRAd | Mgr | CEO | SA |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| admin |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  | RCUDAXI |
| spotlight |  |  |  |  |  |  |  |  |  |  |  |  |  |  | RX |  |  | RX | RX |
| spotlight_self |  | RX | RX |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| performance_card_self |  | X |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| incentive | R | R | R | R | R | R | R | R | R | R | R | R |  | R | R | R | R | R | R |
| milestones |  |  |  |  |  |  |  |  |  |  |  |  |  |  | RX |  |  |  | RX |
| customer_identity |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  | RUX |
| overview |  |  |  |  |  |  |  | R |  |  |  |  |  | R | R | R |  | R | R |
| admin_access |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  | R |
| system_cleanup |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  | RCUDAXI |
| imports |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  | R | RCUDAXI |
| sales | RX | RX | RX | RX | RX | RX | RX | RIX |  | RX | RX |  |  |  |  |  | RX | RX | RCUDAXI |
| weekly_sales |  | RX | RX | RX | RX | RX | RX | RCUDAXI |  | RX |  |  |  |  |  |  |  | RX | RCUDAXI |
| direct_orders |  |  | RCUAX | RCUAX | RCUAX | RCUX | RCUX | RXA |  |  | RX |  |  |  |  |  |  | RAX | RCUDAXI |
| payroll | RX | RX | RX | RX | RX | RX | RX | RX | RX | RX | RX |  |  | RX |  |  | RX | RX | RCUDAXI |
| deductions |  |  |  |  |  |  |  |  |  |  | RX |  |  | R |  |  |  | RX | RCUDAXI |
| double_visit_analytics |  |  | RX | RX | RX | RX | RX | RX | RX | RX |  |  |  |  |  |  | RX | RX | RCUDAXI |
| rep_product_achievement |  |  |  |  |  |  |  |  | RX |  |  |  |  |  |  |  |  |  | RX |
| field_absence |  |  |  |  | R |  |  | R |  |  |  |  |  |  |  |  |  | R | R |
| weekly_plans |  |  | RCUA | RCUA | RCU | RCU | RCU | RCU | RCU | RCU | RX |  |  | R | R | R | RA | RAX | RCUDAXI |
| expenses | RX | RX | RX | RX | RX | RX | RX | RX | RX | RX | R |  |  |  |  |  | RX | RX | RCUDAXI |
| market_awareness |  |  |  |  | RAX | RCX | RCAX | RX |  | RCAX | RUX |  |  |  |  |  |  | RAX | RCUDAXI |
| marketing_functions |  |  |  |  |  | RCUX | RAX |  |  | RAX |  |  |  |  |  |  |  | RX | RCUDAXI |
| marketing_field_feedback |  |  |  |  | R | RCU | RX |  |  | RX |  |  |  |  |  |  |  | RX | RCUDAXI |
| employees |  |  |  |  |  |  |  |  |  |  |  |  |  | RCUXI |  | RUXI |  |  | RCUDAXI |
| team |  |  | RX | RX | RX |  |  |  | R |  |  |  |  |  |  |  | RX | RX | RCUDAXI |
| offers |  |  |  |  |  |  |  |  |  |  |  |  |  |  | RCUX |  |  |  | RCUDAXI |
| probation | R | R | RX | RX | RX | R | R | R | RX | R |  |  |  | R | R |  | R | R | RCUDAXI |
| resignations |  |  |  |  |  |  |  |  |  |  | R |  |  | RCUX |  | RU |  | RX | RCUDAXI |
| contracts |  |  |  |  |  |  |  |  |  |  |  |  |  | RCUX |  | RU |  | RX | RCUDAXI |
| coaching | R | R | R | R | R | RCU | RCU | R | RCU | R |  |  |  | R |  |  | R | R | RCUDAXI |
| coaching_skills_survey |  |  | RCU | R | R |  |  | R | RU |  |  |  |  |  |  |  |  | R | RCU |
| communication |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  | RCUDAXI |
| user_admin |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  | RCUDAXI |
| permission_admin |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  | RCUDAXI |
| workflow_registry |  |  |  |  |  |  |  |  |  |  | R |  |  |  |  |  |  | R | RCUDAXI |
| employee_documents |  |  |  |  |  |  |  |  |  |  |  |  |  | RCUX |  | RCUX |  |  | RCUDAXI |
| employee_profile | RU | RU | RU | RU | RU | RU | RU | RU | RU | RU | RU | RU |  | RU | RU | RU | RU | RUX | RCUDAXI |
| vacancies |  |  | RX | RX | RX | R | R |  | R | R |  |  |  | RC | RX | R |  | RX | RCUDAXI |
| organogram |  |  | R | R | R | R | R | R | R | R | R |  |  | R | R | R | R | RX | RCUDAXI |
| hr_calendar |  |  |  |  |  |  |  | R |  |  |  |  |  | R | R | R |  |  | RCUDAXI |
| payslips | RX | RX | RX | RX | RX | RX | RX | RX | RX | RX | RX | RX |  | RX | RX | RX | RX | RX | RCUDAXI |
| outstation | RC | RC | RCX | RCX | RCX | RC | RC | RC | RC | RC |  |  |  |  |  |  | RC | RX | RCUDAXI |
| leave | RCU | RCU | RCAX | RCAX | RCAX | RCAU | RCAU | RCUDAXI | RCAX | RCAU | RCXUA | RC |  | RCUX | RC | RC | RCAX | RCAX | RCUDAXI |
| support_requests | C | C | C | C | C | C | C | C | C | C | C | C | C | RCUX | RCUX | C | C | C | RCUX |
| business_card_requests | C | C | C | C | C | C | C | C | C | C | C | C | C | RCUX | RCUX | C | C | C | RCUX |
| recruitment |  |  |  |  |  |  |  |  |  |  |  |  |  |  | RCUAXI |  |  |  | RCUDAXI |
| candidates |  |  |  |  |  |  |  |  |  |  |  |  |  |  | RCUDXI |  |  |  | RCUDAXI |
| cv_lookup |  |  |  |  |  |  |  |  |  |  |  |  |  | R | R |  |  |  | R |
| account_activation |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| hiring_interviews |  |  | RU | RU | RU | RU | RU |  |  | RU |  |  |  |  | RU |  | RU | RU | RCUDAXI |
| report_it | RC | RC | RC | RC | RC | RC | RC | RC | RC | RC | RCX | RC |  | RC | RC | RC | RC | RCX | RCUDAXI |
| attendance | R | R | RCUDX | RCUDX | RCUDX | R | R | RCUDX | R | R | RX | R |  | RCUX | R | R | RCUDX | RX | RCUDAXI |
| crm_visits | R | R | R | R | R | RU | RU | RU | R | RU | R | R |  |  | R |  | R | R | RU |
| crm_plans |  |  | RA | RA |  |  |  |  |  |  |  |  |  |  |  |  |  | R | RA |
| crm_visit_entry |  | RCD | RCDA | RA | RA |  |  |  |  |  |  |  |  |  |  |  |  |  | RU |
| crm_contact_lists |  | RC | RA | RA | RA |  |  | RU |  |  |  |  |  |  |  |  |  |  | RU |
| early_birds |  | R | RA | R | R | R | R | R | R | R |  |  |  |  | R |  |  | R | RA |
| user_activity |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  | RX |
| synthetic_journeys |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  | R |
| mailbox_monitor |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  | RCUDAXI |
| mailbox_offboarding |  |  |  |  |  |  |  |  |  |  |  |  |  | RCUX |  |  |  | RX | RCUDAXI |
| retention |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  | RX | RCUDAXI |
| territory |  |  | R | R | R |  |  | R |  |  |  |  |  |  |  |  |  | R | RCUDAXI |
| company_devices |  |  |  |  |  |  |  |  |  |  |  |  |  | RCUX |  |  |  | RX | RCUDAXI |
| phoenix_crm |  | RC | RCA | RA | RA | R | R | RA | R | R |  |  |  |  |  |  |  | R | RCUA |
| visual_aids |  | R | R | R | R |  | RCU |  |  | RCU |  |  |  |  |  |  |  |  | RCU |
| production_planning |  |  |  |  |  |  |  |  |  |  | RX |  |  |  |  |  |  | RCUX | RCUX |
| hr_reminders |  |  |  |  |  |  |  |  |  |  |  |  |  | RCUD | RCUD | RCUD |  |  | RCUD |
| hr_ops_reports |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  | RU |  |  | RUA |

**Reading note on `delete`.** The copied paragraph says `delete` sits only on Super Admin rows plus SFE Manager on `leave`. The table shows more: outside the Super Admin, D also appears on `weekly_sales` (SFE Manager), `attendance` (District, Regional and National Sales Managers, SFE Manager, Manager), `crm_visit_entry` (Medical Rep, District Manager), `candidates` (HR Resourcing) and `hr_reminders` (the three HR seats). The narrower fact holds: SFE Manager is the only role besides the Super Admin with `delete` on `leave`. The paragraph's other counts were re-counted from the table and agree.

## 4. Role by module

Rows are the sixteen areas of the audit's proposed structure. Every cell, and every row of the feed table below it, is derived from section 3, so it is a default and carries the limits of section 10.

Rule, applied to the union of a role's letters over the row's resources: **Full** = approve with create or update; **Decide** = approve only; **Work** = create or update, on own or team records; **Read** = read or export only; **Self** = own records only; blank = no grant. `Self` is shown only where a source confirms the own-record limit: the sales, payroll and expenses scope functions (`permissions.ts:2310-2410`), the Report It rule that only export holders read every report (marketing-orders.md MKT-09), and the two self-service rows. Elsewhere the matrix does not say whether a read stops at the caller's own records; each service decides (for example `canSeeEmployee`, people-hr.md HR-07).

| Module | Emp | MR | DM | RM | NSM | PM | GPM | SFE | Trn | Mkt | Fin | FA | HRAdv | HROp | HRRes | HRAd | Mgr | CEO | SA |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Home | Self | Self | Self | Self | Self | Self | Self | Read | Self | Self | Self | Self |  | Read | Read | Read | Self | Read | Read |
| Approvals |  |  | Decide | Decide | Decide | Decide | Decide | Decide | Decide | Decide | Decide |  |  |  | Decide |  | Decide | Decide | Decide |
| My Requests | Self | Self | Self | Self | Self | Self | Self | Self | Self | Self | Self | Self | Self | Self | Self | Self | Self | Self | Self |
| People | Read | Read | Read | Read | Read | Read | Read | Read | Read | Read | Read |  |  | Work | Work | Work | Read | Read | Full |
| Hiring |  |  | Work | Work | Work | Work | Work |  | Read | Work |  |  |  | Work | Full | Read | Work | Work | Full |
| Time and Leave | Work | Work | Full | Full | Full | Full | Full | Full | Full | Full | Full | Work |  | Work | Work | Work | Full | Full | Full |
| Payroll | Self | Self | Self | Self | Self | Self | Self | Self | Self | Self | Read | Self |  | Read | Self | Self | Self | Read | Full |
| Expenses | Self | Self | Work | Work | Work | Work | Work | Work | Work | Work | Self |  |  |  |  |  | Work | Read | Full |
| Sales | Self | Self | Read | Read | Read | Read | Read | Full | Read | Read | Read |  |  |  | Read |  | Read | Read | Full |
| Direct Orders |  |  | Full | Full | Full | Work | Work | Decide |  |  | Read |  |  |  |  |  |  | Decide | Full |
| Field Force | Read | Work | Full | Full | Full | Work | Work | Full | Work | Work | Read | Read |  | Read | Read | Read | Decide | Decide | Full |
| Marketing |  |  |  |  | Decide | Work | Full | Read |  | Full | Work |  |  |  |  |  |  | Decide | Full |
| Safety (pharmacovigilance) | Self | Self | Self | Self | Self | Self | Self | Self | Self | Self | Work | Self |  | Self | Self | Self | Self | Work | Full |
| Production Planning |  |  |  |  |  |  |  |  |  |  | Read |  |  |  |  |  |  | Work | Work |
| Master Data |  |  | Read | Read | Read |  |  | Read |  |  |  |  |  |  |  |  |  | Read | Full |
| Platform |  |  |  |  |  |  |  |  |  |  | Read |  |  | Work |  |  |  | Read | Full |

| Module row | Resources that feed it | Note |
|---|---|---|
| Home | `overview`, `employee_profile` | Read with `overview`, Self with the own profile only |
| Approvals | any resource on which the role holds `approve` | see section 7 |
| My Requests | `create` on `leave`, `outstation`, `support_requests`, `business_card_requests`, `report_it` | |
| People | `employees`, `employee_documents`, `contracts`, `resignations`, `probation`, `organogram`, `team`, `retention`, `hr_reminders`, `hr_ops_reports`, `milestones`, `hr_calendar`; the two request queues where read | Employee and Medical Rep: `probation` alone |
| Hiring | `recruitment`, `candidates`, `cv_lookup`, `offers`, `vacancies`, `hiring_interviews`, `account_activation` | managers' Work is `hiring_interviews` update |
| Time and Leave | `leave`, `attendance`, `field_absence` | Work for self-scope roles is their own requests |
| Payroll | `payroll`, `payslips`, `deductions`, `incentive` | Self by the payroll scope |
| Expenses | `expenses`, `outstation` | Self by the expenses scope |
| Sales | `sales`, `weekly_sales`, `rep_product_achievement`, `spotlight`, `spotlight_self`, `performance_card_self` | Self by the sales scope |
| Direct Orders | `direct_orders` | |
| Field Force | `phoenix_crm`, `crm_visits`, `crm_plans`, `crm_visit_entry`, `crm_contact_lists`, `early_birds`, `double_visit_analytics`, `coaching`, `coaching_skills_survey`, `weekly_plans`, `visual_aids` | plans sit here by ruling 5 (navigation-shell.md §8) |
| Marketing | `market_awareness`, `marketing_functions`, `marketing_field_feedback` | marketing requests have no resource |
| Safety (pharmacovigilance) | `report_it` | Self unless export is held |
| Production Planning | `production_planning` | plus a named list of people (sales.md SAL-15) |
| Master Data | `customer_identity`, `imports`, `territory` | |
| Platform | `admin`, `admin_access`, `system_cleanup`, `permission_admin`, `user_admin`, `user_activity`, `synthetic_journeys`, `mailbox_monitor`, `communication`, `workflow_registry`, `company_devices`, `mailbox_offboarding` | HR Operations: the last two alone |

Access this matrix cannot show, because it does not run on a matrix key:

- **Marketing requests.** Each rung is decided by its assigned approver, never by the requester; Finance rungs go by role and control is the Super Admin's (marketing-orders.md MKT-01).
- **Automated Payroll.** Building, confirming and publishing a run is the Super Admin's alone. The finance sheet and bank files are open to CEO, Financial Advisor, Finance Manager and Super Admin by a named role set (payroll-money.md PAY-01; `src/lib/automated-payroll/permissions.ts:17-25`), so the Financial Advisor's Payroll cell understates what that seat reads.
- **Excuses.** Decided by the requester's direct manager, whatever that manager's role (people-hr.md HR-19).
- **Leave acknowledgement.** HR acknowledges an approved leave as a separate step (people-hr.md §6 B); HR Operations holds no `approve` letter, so its Approvals cell is blank.
- **Named grants.** Production Planning grants and Report It read-all grants (F-MKT-009) are database rows and were not read.

## 5. Per-role sheets

Two findings apply to every signed-in role and are not repeated below. Any signed-in account can message any employee and tick the email option, with no permission check and no rate limit (F-COM-004, VERIFIED). The Report It submit route checks sign-in only, not `report_it:create` (F-MKT-001, VERIFIED); in the default matrix every role except the retired HR Advisory seat already holds that grant, so in defaults the finding changes the outcome only for that seat or for a role denied by an override (derived from section 3).

The "Authorized modules" line is generated from section 4; Home and My Requests, which nearly every role holds, are left out of it. Actions and restrictions are read from section 3, and approval steps from section 7, where each is cited; other sources are cited in the line. "None found" means none found in the default matrix or in the records.

### Employee
- **Authorized modules:** Work: Time and Leave. Read: People, Field Force. Self: Payroll, Expenses, Sales, Safety.
- **Authorized actions:** Update own profile; create leave, expense, support, business-card and safety requests; read and export own pay, expenses and sales.
- **Restricted operations:** No approve, delete or import; no hiring, direct-order, marketing, master-data or platform resource.
- **Relevant workflows:** Leave; Head Office excuse; expense claim; own deduction dispute and calendar review request.
- **Missing legitimate access:** None found.
- **Excessive access:** None found.
- **Recommended experience improvements:** One portal navigation list instead of two that have drifted (F-NAV-001).

### Medical Rep
- **Authorized modules:** Work: Time and Leave, Field Force. Read: People. Self: Payroll, Expenses, Sales, Safety.
- **Authorized actions:** As Employee, plus: create visits, delete own visit entries, file contact-list requests; read own spotlight sheet and weekly sales.
- **Restricted operations:** No approve anywhere; no direct-order or marketing resource.
- **Relevant workflows:** Visit with live photo; week plan; place validation; list change; marketing spend request (crm-field.md §6; marketing-orders.md §6).
- **Missing legitimate access:** None found. Not reconciled: marketing-orders.md §6 has a rep raising a direct order; section 3 gives this role no `direct_orders:create`.
- **Excessive access:** None found.
- **Recommended experience improvements:** As Employee; the rail is about 13 sections and 42 rows (navigation-shell.md §B.8).

### District Manager
- **Authorized modules:** Full: Time and Leave, Direct Orders, Field Force. Decide: Approvals. Work: Hiring, Expenses. Read: People, Sales, Master Data. Self: Payroll, Safety.
- **Authorized actions:** Approve leave, weekly and CRM plans, visit entries, contact lists, Early Birds, direct orders; create and update direct orders, plans, team attendance.
- **Restricted operations:** Never decides an excuse; place checks read-only; no expense approval.
- **Relevant workflows:** First decision on field leave and on a rep's week plan; list-change answers; direct-order ladder.
- **Missing legitimate access:** None found.
- **Excessive access:** None found.
- **Recommended experience improvements:** Portal badges cover 7 of 11 keys (F-NAV-010); team-visit and plan pages only by in-page link (F-NAV-022).

### Regional Manager
- **Authorized modules:** Full: Time and Leave, Direct Orders, Field Force. Decide: Approvals. Work: Hiring, Expenses. Read: People, Sales, Master Data. Self: Payroll, Safety.
- **Authorized actions:** As District Manager, but no create on visit entries; Early Birds and the skills survey are read-only.
- **Restricted operations:** Never decides an excuse; no marketing resource.
- **Relevant workflows:** Second decision in the field leave chain; direct-order ladder.
- **Missing legitimate access:** None found.
- **Excessive access:** None found.
- **Recommended experience improvements:** As District Manager.

### National Sales Manager
- **Authorized modules:** Full: Time and Leave, Direct Orders, Field Force. Decide: Approvals, Marketing. Work: Hiring, Expenses. Read: People, Sales, Master Data. Self: Payroll, Safety.
- **Authorized actions:** Approve leave, direct orders, visit entries, contact lists, market awareness; create and update weekly plans.
- **Restricted operations:** No approve on `weekly_plans` or `crm_plans`; no marketing functions.
- **Relevant workflows:** Third decision in the field leave chain; direct-order ladder; awareness chain; own manager plan.
- **Missing legitimate access:** None found.
- **Excessive access:** None found.
- **Recommended experience improvements:** Widest portal rail, about 15 sections and 71 rows (navigation-shell.md §B.8).

### Product Manager
- **Authorized modules:** Full: Time and Leave. Decide: Approvals. Work: Hiring, Expenses, Direct Orders, Field Force, Marketing. Read: People, Sales. Self: Payroll, Safety.
- **Authorized actions:** Keep the marketing functions sheet and field feedback; create awareness activities, direct orders, coaching reports; approve leave.
- **Restricted operations:** No approve on direct orders, awareness or marketing functions.
- **Relevant workflows:** Marketing functions sheet; awareness activity; leave of direct reports.
- **Missing legitimate access:** None found.
- **Excessive access:** None found.
- **Recommended experience improvements:** F-NAV-001.

### Group Product Manager
- **Authorized modules:** Full: Time and Leave, Marketing. Decide: Approvals. Work: Hiring, Expenses, Direct Orders, Field Force. Read: People, Sales. Self: Payroll, Safety.
- **Authorized actions:** Approve marketing functions, awareness and leave; create awareness activities and direct orders; maintain visual aids.
- **Restricted operations:** No approve on direct orders; cannot create or update marketing functions.
- **Relevant workflows:** Awareness chain; marketing functions approval.
- **Missing legitimate access:** None found.
- **Excessive access:** None found.
- **Recommended experience improvements:** F-NAV-001.

### SFE Manager
- **Authorized modules:** Full: Time and Leave, Sales, Field Force. Decide: Approvals, Direct Orders. Work: Expenses. Read: People, Marketing, Master Data. Self: Payroll, Safety.
- **Authorized actions:** Every action on `weekly_sales` and `leave`; import sales; approve direct orders and Phoenix CRM items; create, update and delete attendance.
- **Restricted operations:** Closing publish and lock stay with the Super Admin; no hiring or platform resource.
- **Relevant workflows:** Second decision on a rep's week plan; off-plan visits; place checks; list-change answers.
- **Missing legitimate access:** None found.
- **Excessive access:** None confirmed. For review: the only role besides the Super Admin with `delete` on `leave` (section 3); no record explains or disputes it.
- **Recommended experience improvements:** Flat rail of 87 rows, headings blanked (navigation-shell.md §A, §B.5); no admin breadcrumbs (F-NAV-020).

### Training Manager
- **Authorized modules:** Full: Time and Leave. Decide: Approvals. Work: Expenses, Field Force. Read: People, Hiring, Sales. Self: Payroll, Safety.
- **Authorized actions:** Create and update coaching reports and the skills survey; approve leave; read team, probation and double-visit analytics.
- **Restricted operations:** No `sales` or `weekly_sales` grant; no direct-order or marketing resource.
- **Relevant workflows:** Coaching report; double-visit feedback for probation cases (people-hr.md §6 A); own manager plan.
- **Missing legitimate access:** None found.
- **Excessive access:** None found.
- **Recommended experience improvements:** Archived field-coaching page only by in-page link (navigation-shell.md §C.3d).

### Marketing Manager
- **Authorized modules:** Full: Time and Leave, Marketing. Decide: Approvals. Work: Hiring, Expenses, Field Force. Read: People, Sales. Self: Payroll, Safety.
- **Authorized actions:** Approve awareness, marketing functions and leave; create awareness activities; maintain visual aids.
- **Restricted operations:** No direct-order resource; no weekly-plan approval.
- **Relevant workflows:** Awareness chain; marketing functions approval; CEO approvals list for marketing requests (marketing-orders.md §3).
- **Missing legitimate access:** None found.
- **Excessive access:** None found.
- **Recommended experience improvements:** ROI tracking page only by in-page link (navigation-shell.md §C.3d).

### Finance Manager
- **Authorized modules:** Full: Time and Leave. Decide: Approvals. Work: Marketing, Safety. Read: People, Payroll, Sales, Direct Orders, Field Force, Production Planning, Platform. Self: Expenses.
- **Authorized actions:** Read and export payroll, deductions (Daily Deductions only, payroll-money.md PAY-04), sales, direct orders, weekly plans; read every safety report; download payroll finance files.
- **Restricted operations:** Shut out of outstation and company-wide expenses by owner decision (`permissions.ts:2398-2404`); not a plan approver.
- **Relevant workflows:** Finance rungs of marketing requests; notified at payroll Part 1 confirm (payroll-money.md §6).
- **Missing legitimate access:** None found.
- **Excessive access:** None confirmed. Section 3 grants `leave` approve while both approval rows allow and exclude the seat, exclusion winning (F-NAV-016); the records do not say which is intended. Bank-file downloads leave no audit row (F-PAY-001).
- **Recommended experience improvements:** The sidebar logo leads to a refusal: the seat lacks `admin_access:read` (F-NAV-003).

### Financial Advisor
- **Authorized modules:** Work: Time and Leave. Read: Field Force. Self: Payroll, Safety.
- **Authorized actions:** Nine resources; the marketing finance step and payroll finance files come from role sets outside the matrix (section 4).
- **Restricted operations:** No approve letter; no sales, people or platform resource.
- **Relevant workflows:** Marketing request finance step, where the seat lands (`landing.ts:15-16`).
- **Missing legitimate access:** None found.
- **Excessive access:** None found. Bank-file downloads leave no audit row (F-PAY-001).
- **Recommended experience improvements:** The logo leads to a refusal (F-NAV-003); the landing inbox has no navigation entry (navigation-shell.md §C.3e).

### HR Advisory (retired)
- **Authorized modules:** My Requests only.
- **Authorized actions:** Create a support request and a business-card request.
- **Restricted operations:** Everything else; the role is refused on user create or edit (platform.md §6.6).
- **Relevant workflows:** None.
- **Missing legitimate access:** None found. The seat is retired by a locked rule (platform.md §8).
- **Excessive access:** None found. `account_activation`, which only this seat held, is granted to nobody and its page is dead (F-PLT-010).
- **Recommended experience improvements:** None; it lacks `admin_access:read` while landing on `/admin` (navigation-shell.md §B.7), which matters only if an account still carries the role.

### HR Operations
- **Authorized modules:** Work: People, Hiring, Time and Leave, Platform. Read: Payroll, Field Force. Self: Safety.
- **Authorized actions:** Create, update, import and export employees; contracts, resignations, documents; leave and attendance records; devices; mailbox offboarding; request queues.
- **Restricted operations:** No approve letter; payroll writes, deduction decisions and tablet actions stay with the Super Admin (`permissions.ts:2368-2370`).
- **Relevant workflows:** Add employee after an accepted offer; HR acknowledgement of leave; resignation record; weekly attendance review (people-hr.md §6).
- **Missing legitimate access:** None found.
- **Excessive access:** None today. Employee edit rides on `employees:update` with no per-record scope check (F-HR-025, LIKELY); nothing leaks while only company-wide seats hold it.
- **Recommended experience improvements:** The logo returns to `/hr/workspace`, not the landing (F-NAV-003); the HR rail repeats rows (F-NAV-021).

### HR Resourcing (shown as Talent Acquisition)
- **Authorized modules:** Full: Hiring. Decide: Approvals. Work: People, Time and Leave. Read: Sales, Field Force. Self: Payroll, Safety.
- **Authorized actions:** Every action but delete on `recruitment`; create, update, delete, import candidates; compose offers and park them; request queues.
- **Restricted operations:** Cannot approve an offer; fenced from 19 pages (platform.md PLT-04); no employee-record resource.
- **Relevant workflows:** Requisition to offer; interview calendar.
- **Missing legitimate access:** None found.
- **Excessive access:** None found. Noted in a decision record: a fence hides the page, not every data path behind a shared API (platform.md §8).
- **Recommended experience improvements:** As HR Operations.

### HR Administration (shown as HR Operations Specialist)
- **Authorized modules:** Work: People, Time and Leave. Read: Hiring, Field Force. Self: Payroll, Safety.
- **Authorized actions:** Update, import, export employees (no create); create and update documents; update contracts and resignations; build the HR daily report.
- **Restricted operations:** Cannot decide the HR daily report; fenced from 11 pages (platform.md PLT-04).
- **Relevant workflows:** HR daily and weekly report: the specialist confirms, the HR Manager decides (people-hr.md HR-06).
- **Missing legitimate access:** None found.
- **Excessive access:** None today. F-HR-025 (LIKELY) as for HR Operations; the fence note as for HR Resourcing.
- **Recommended experience improvements:** As HR Operations.

### Manager
- **Authorized modules:** Full: Time and Leave. Decide: Approvals, Field Force. Work: Hiring, Expenses. Read: People, Sales. Self: Payroll, Safety.
- **Authorized actions:** Approve leave and weekly plans; create, update, delete team attendance; record interview results.
- **Restricted operations:** No direct-order, marketing or CRM-entry resource.
- **Relevant workflows:** Direct-manager decision on office leave and excuses.
- **Missing legitimate access:** None found.
- **Excessive access:** None found.
- **Recommended experience improvements:** F-NAV-001.

### CEO
- **Authorized modules:** Full: Time and Leave. Decide: Approvals, Direct Orders, Field Force, Marketing. Work: Hiring, Safety, Production Planning. Read: People, Payroll, Expenses, Sales, Master Data, Platform.
- **Authorized actions:** 43 resources, all within the Super Admin's; approve leave, weekly plans, direct orders, awareness; create and update production plans.
- **Restricted operations:** None of the ten Super-Admin-only resources; no delete or import; payroll, deductions and expenses read-only.
- **Relevant workflows:** CEO rung on marketing requests; direct-order ladder; probation decision (not confirmed, see section 7).
- **Missing legitimate access:** None found.
- **Excessive access:** None found. ROI refresh names Super Admin and CEO in code, not a matrix key (F-MKT-010).
- **Recommended experience improvements:** Four field-sales pages only from command-centre cards (F-NAV-022); Monthly Closing placement differs by role (F-NAV-004).

### Super Admin
- **Authorized modules:** Full: People, Hiring, Time and Leave, Payroll, Expenses, Sales, Direct Orders, Field Force, Marketing, Safety, Master Data, Platform. Decide: Approvals. Work: Production Planning.
- **Authorized actions:** 67 of 70 resources; sole holder of ten (section 8); sole decider of the money and exit decisions in section 7.
- **Restricted operations:** Bound by the matrix, overrides and module locks; a seat-view or preview session cannot decide (payroll-money.md PAY-01).
- **Relevant workflows:** Every approval in section 7; role and override changes (platform.md §6.6); closing publish and lock.
- **Missing legitimate access:** None found. The seat lacks only two self-service sheets and the dead `account_activation` (F-PLT-010).
- **Excessive access:** None found. Fingerprint-deduction decisions are gated by role name, not a `deductions` key (F-HR-013), so the access screen does not govern them.
- **Recommended experience improvements:** Rail of 235 rows (F-NAV-002); no admin breadcrumbs (F-NAV-020); deduction disputes absent from Needs You (F-NAV-011, LIKELY).

## 6. Access observations, classified

Each observation carries exactly one class. Where access itself is correct and the weakness lies in how the restriction is built or recorded, the class is "Intentionally restricted" and the weakness is stated beside it. Confidence is the finding's own.

| Observation | Source | Class | What holds, and what is weak |
|---|---|---|---|
| 152 of 516 pages have no navigation entry. Of these, 117: detail pages (55), token, public and print pages (15), redirect stubs (46), a landing inbox (1) | navigation-shell.md §C.3a-c, e | Intentionally restricted | Reached from a listed parent, by token, by redirect or by landing |
| 24 more are reached only by an in-page link | F-NAV-022 (VERIFIED) | Intentionally restricted | Most are intended drill-downs; none is findable by search |
| 1 more, `/admin/crm-integrity`, is a bookmark pointer | navigation-shell.md §C | Intentionally restricted | Deliberate, after a retirement |
| The last 10 are portal mirrors of admin tools, with no entry and no link | F-NAV-008 (VERIFIED) | Accessible through an unintended route | Live by typed address only; each keeps its own permission surface |
| 12 portal catalog destinations absent from the sidebar | F-NAV-001 (VERIFIED) | Incorrectly hidden | Candidate only: which of the 12 should exist is left to the owner |
| Logo sends Finance Manager and Financial Advisor to a refusal, and HR seats to a page that is not their landing | F-NAV-003 (VERIFIED) | Inaccessible due to a navigation defect | The home page is reachable; the link is wrong |
| Finance Manager both allowed and excluded on two approval rows | F-NAV-016 (VERIFIED) | Intentionally restricted | Exclusion wins; the row grant is dead |
| `account_activation` granted to no role | F-PLT-010 (VERIFIED) | Intentionally restricted | Dead resource and page left by the retired seat |
| Report It submit checks sign-in only | F-MKT-001 (VERIFIED) | Missing appropriate authorization checks | A role denied `report_it:create` can still post |
| Any signed-in account can message any employee, with email | F-COM-004 (VERIFIED) | Missing appropriate authorization checks | No permission, no rate limit |
| Employee edit has no per-record scope check | F-HR-025 (LIKELY) | Missing appropriate authorization checks | Nothing leaks while only company-wide seats hold the grant |
| Marketing bulk upload parses the file before the Super Admin check | F-PLT-006 (LIKELY) | Missing appropriate authorization checks | Refusal comes after the parse |
| Embedded sign-up exchange takes no session | F-PLT-008 (LIKELY) | Missing appropriate authorization checks | Public by documented design; per-address limit only |
| Seat fences are page-grain | platform.md §8 (decision record) | Accessible through an unintended route | A hand-made request with the seat's key can reach data behind a shared API; owner-locked, not a defect |
| Read-all grant on patient reports is handed out in the database by hand | F-MKT-009 (VERIFIED) | Accessible through an unintended route | No screen, no audit row, no review list |
| A failed first load of overrides serves compiled defaults | F-PLT-004 (VERIFIED cold start, LIKELY multi-instance) | Accessible through an unintended route | Could briefly re-grant what an override revoked |
| Fingerprint-deduction decisions behind a role-name check | F-HR-013 (VERIFIED) | Intentionally restricted | Super Admin only, as ruled; outside the matrix |
| ROI refresh names two roles in code | F-MKT-010 (VERIFIED) | Intentionally restricted | Super Admin and CEO only; outside the matrix |
| Mutating routes that assert in the service, not the route file (199) | F-PLT-002 (VERIFIED); cluster views F-MKT-016, F-PAY-013 (VERIFIED), F-RCT-011 (LIKELY) | Intentionally restricted | Every service opened held the check; about 185 were not opened and no test proves the rest |
| Reads of patient reports are not logged | F-MKT-002 (VERIFIED) | Intentionally restricted | Read-all is limited to export holders and named grants; no trail of who opened what |
| Payroll bank files and finance sheets download with no audit row | F-PAY-001 (VERIFIED) | Intentionally restricted | Limited to four finance-viewer roles; no trail, no rate limit |
| Tablet wipe and lock need `company_devices:approve` | F-COM-021 (VERIFIED; screen part UNVERIFIED) | Intentionally restricted | Super Admin only in effect; no second-person confirmation |
| Public territory preview link | F-SAL-006 (LIKELY) | Intentionally restricted | Token link by design; token stored in clear, no rate limit |
| Three tables without row-level security; 40 functions executable by the anonymous role | F-DB-008, F-DB-009 (VERIFIED) | Intentionally restricted | No browser role holds a table privilege, so neither is exposed today |
| Service role at 2,671 call sites | F-PLT-003 (VERIFIED, accepted state) | Intentionally restricted | The server check has no database backstop |

**No case of "Exposed to an unauthorized role" was confirmed.** No record shows a role, under the default matrix, reading data it is not meant to read; the two confirmed gaps are missing checks on create (F-MKT-001) and on send (F-COM-004). **No case of "Incorrectly hidden" was confirmed either**; the one row in that class is a candidate awaiting the owner's pass. All 366 navigation destinations point at an existing page (navigation-shell.md §C).

## 7. Approval authority and delegation

| What is approved | Who decides | Source |
|---|---|---|
| Leave, field staff | District Manager, then Regional Manager, then National Sales Manager; then HR acknowledges | people-hr.md §6 B, HR-17 |
| Leave, office staff | the direct manager, then HR acknowledges; the HR team has one approval | people-hr.md §6 B |
| Excuse (half day, Head Office) | the direct manager only; District and Regional Managers never decide | people-hr.md HR-19 |
| Rep's week plan and edit requests | District Manager, then SFE Manager | crm-field.md §6 |
| Weekly and manager plans | `weekly_plans:approve`: District Manager, Regional Manager, Manager, CEO, Super Admin; Finance seats are not plan approvers | section 3; `src/config/system-navigation.ts:256` |
| Off-plan visit; place check | SFE Manager; Super Admin or SFE Manager (District Managers read) | crm-field.md §3, §6 |
| Expense claim | **Super Admin alone** | payroll-money.md PAY-08; navigation-shell.md §E.1 |
| Direct order | the ladder; `approve` held by District, Regional and National Sales Managers, SFE Manager, CEO, Super Admin. Finance booking: one named person or the Super Admin | marketing-orders.md MKT-06, §8 |
| Marketing request | the approver assigned to each rung, never the requester; then the CEO rung and Finance | marketing-orders.md MKT-01, §6 |
| Market awareness | per-step decider; `approve` held by National Sales Manager, Group Product Manager, Marketing Manager, CEO, Super Admin | marketing-orders.md MKT-08 |
| Offer | Talent Acquisition parks it; **Super Admin alone** approves | recruitment.md §6 |
| Payroll steps | build, Part 1 confirm, Part 2 confirm, publish: **Super Admin alone**; legacy batch approve needs `payroll:approve`, held by that role alone | payroll-money.md PAY-01, PAY-02 |
| Resignation | HR creates; **Super Admin alone** decides; CEO reads | people-hr.md HR-07 |
| Deductions and deduction disputes | **Super Admin alone** (accept, reject or reduce) | payroll-money.md PAY-04, PAY-06 |
| Private-calendar review request; fingerprint day decision | **Super Admin alone** | people-hr.md HR-24; F-HR-013 |
| HR daily report | `hr_ops_reports:approve`: **Super Admin alone** | people-hr.md HR-06; section 3 |
| Monthly closing publish, lock, unlock | **Super Admin alone**, with `sales:import` | sales.md SAL-04 |
| Tablet wipe, lock, enrolment | `company_devices:approve`: **Super Admin alone** | F-COM-021 |

Not confirmed: people-hr.md §6 A says the Super Admin and the CEO decide a probation case, while section 3 gives `probation:approve` to the Super Admin only; the gate behind the CEO's decision was not traced.

**Delegation.** No delegation, deputy or acting-approver logic was found in the records. What exists instead: the Super Admin can reassign a stuck excuse approver (people-hr.md HR-19); a leave approver can decide from a signed email link, which is another channel and not another person (people-hr.md §6 B); a Stuck Approvals board lists requests past their limit (navigation-shell.md §E.1); a returned direct order whose requester has left is closed by the Super Admin (marketing-orders.md §6). Two duties rest on one named person each, with no deputy (marketing-orders.md §8). Approval routing is split between a database registry and five code-only transition tables (navigation-shell.md §E.2), and deduction disputes are not on the Needs You board (F-NAV-011, LIKELY).

## 8. Administrative privileges

- **Ten Super-Admin-only resources** (section 3): `admin`, `admin_access`, `user_admin`, `permission_admin`, `system_cleanup`, `communication`, `mailbox_monitor`, `user_activity`, `synthetic_journeys`, `customer_identity`. They cover user and role administration, override editing, the cleanup centre, the communication console, the monitoring of company mailboxes, activity control and forced sign-out, synthetic journeys and customer identity (platform.md PLT-13; communication-devices.md).
- **View as Seat.** Read-only. It starts only from a real Super Admin session with no test persona and no seat view active; the token is signed and bound to that login and session; mutations are refused, and such a session cannot decide a payroll step (platform.md PLT-04; payroll-money.md PAY-01).
- **Test personas.** Test accounts whose writes outside Phoenix CRM run in full and save nothing; managed by the Super Admin (platform.md PLT-04).
- **Override editing.** At `/admin/access`, behind `user_admin` and `permission_admin`. Each change writes an audit row and takes effect within 30 seconds per instance; the retired role is refused (platform.md PLT-03, §6.6). Weakness: F-PLT-004.
- **Module locks.** Temporary, per account, Super Admin only; they fail open if the lock table cannot be read (platform.md §3).
- **Developer sign-in as any role** exists only in a development build on a loopback address (platform.md §8, decision record).

## 9. Least-privilege statement

This audit recommends **no widening of any restricted function**. Every navigation change it proposes (F-NAV-001, F-NAV-003, F-NAV-020, F-NAV-022) moves or adds a link and keeps the page's present server check: a page that refuses a role today refuses it afterwards. No recommendation asks anyone to approve on another person's behalf.

Recommendations that tighten access or strengthen a restriction, by finding:

- Add a missing check or limit: F-MKT-001, F-COM-004, F-HR-025, F-PLT-006, F-PLT-008.
- Bring role-name gates under the matrix: F-HR-013, F-MKT-010.
- Prove the check in delegating services: F-PLT-002, F-MKT-016, F-PAY-013, F-RCT-011.
- Fail closed when overrides cannot load: F-PLT-004.
- Record sensitive reads and grants: F-MKT-002, F-MKT-009, F-PAY-001, F-COM-021.
- Remove dead grants and pages: F-NAV-016, F-PLT-010, F-NAV-008.
- Close database gaps: F-DB-008, F-DB-009, F-SAL-006; and, as an owner decision, F-PLT-003.

## 10. Limits

- **Overrides not read.** `role_permission_overrides`, module locks, Production Planning grants and Report It read-all grants are live rows; every cell here is the compiled default.
- **No browser role sweep.** No page was opened as any role; the local server did not answer. What a role sees is stated from the navigation configuration and the records.
- **Portal rails approximated.** Portal visibility runs on about 100 flags; the counts assume optional capabilities are on (navigation-shell.md §B.8, §9).
- **Services not opened.** About 185 of the 199 delegating routes (F-PLT-002); computed link addresses were not resolved (navigation-shell.md §C).
- **Derived content.** Section 4, the last column of section 2 and the per-role module lines are derived from section 3 by the stated rule.
- **Not reconciled.** The `delete` sentence in the copied paragraph (section 3 note); who raises a direct order (Medical Rep sheet); the CEO's probation decision (section 7).
