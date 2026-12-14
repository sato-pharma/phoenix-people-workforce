---
paths:
  - "src/lib/vacation/{calculations,report-display,service,types}.ts"
  - "src/lib/deductions/leave-balance*.ts"
  - "src/components/vacation/vacation-report{,-kit}.tsx"
  - "app/**/vacation-report/**"
  - "tests/{deductions-leave-balance,vacation-balance-reserves-pending,continuous-service}*"
---

# Module memory — Leave balance — how it is worked out, charged and shown on the Vacation Report

**Scope:** A person's annual leave balance: the leave periods and the debt carried across a rollover, continuous service for a re-hire, the deduction days charged to the balance from Deductions, and what the Vacation Report's Balance column and the portal's Annual leave left tile show.

Loaded because this session opened a file of this module (or the module-memory hook matched the work). **It binds exactly like AGENTS.md.** A rule or fact learned here goes into **Rules** below, in the same PR as the work; if a rule changed, EDIT its line — never add a second one that contradicts it. How it all works — the 1,200-byte bullet limit, the first-bold-span rule, the notes and the fold: `docs/module-memory.md`.

<!-- module-memory:rules:begin — hand-written; add this module's rules here -->
## Rules

Split out of `time-off` on 9 Dec 2026, when the carried-debt rule below took its injected pointer to 4,123 of the 4,000 bytes
`tests/module-memory.test.ts` holds. **`time-off` keeps every glob it had**, so a vacation file loads BOTH files; the approval chain,
the punches and the calendars stay there.

- 🔴 **A VACATION BALANCE IS RECOMPUTED, never read from a snapshot** — INSERT the missing days; a back-dated PAID insert RE-SEQUENCES every later row. **Never UNPAID — those zeros are deliberate** — and skip leavers (owner). `salary_records.unpaid_vacations` is a SECOND path that has really taken money: price it by `unpaid_duration_days`, never by dates. `vacation-balance-is-recomputed-live-snapshots-are-display-only`

- 🔴 **A RE-HIRED PERSON'S LEAVE COUNTS FROM THEIR FIRST RECORD'S HIRE DATE, THROUGH `continuous-service.ts`, NEVER BY MOVING `employees.hire_date`** (owner, 2026-11-05, Omayma Wael El Habashy: AI-0009 → PD-0039, from 17 Aug 2026). Payroll puts a person in a month by `hire_date`, and 17 Aug on PD-0039 put her in the open October run twice. The link also gives her portal the earlier record's payslips and vacations; payroll never imports it. Pinned by `tests/continuous-service.test.ts`.

- 🔒 **A DEDUCTION COUNTED IN DAYS CAN BE TAKEN FROM ANNUAL LEAVE INSTEAD OF SALARY, AND THE COMMENT THE SUPER ADMIN WRITES IS WHAT THE EMPLOYEE READS** (owner, 2026-10-09). Annual only; 🔴 the WHOLE deduction comes off and the balance may go BELOW ZERO (owner, 2026-12-09): no salary split, no empty-balance refusal; the comment is REQUIRED. 🔴 `LEAVE_BALANCE_CATEGORIES` (`deductions/types.ts`) is the ONE list of the four; a second copy is the drift. Days land in `attendance_annual_balance_charges` as `source = 'deductions'`, the weekly review's own ledger; a return is a NEGATIVE row. 🔴 `recordDecision` refuses a charged row without `viaLeaveBalance`; an already-cleared row charges and stays cleared. 🔴 It charges the ACCRUED days inside the first six months; `allowFirstSixMonths` is the DEDUCTIONS read's alone and must never appear in `vacation/service.ts`. 🔴 The Report's Balance carries the accrued figure for EVERY first-six-months row, charged or not, so a charge SUBTRACTS; it counts EVERY balance pool, flags a failed read, accrues by COMPLETED month. 🔴 The portal tile reads `requestableAnnualLeaveDays`: 0 until eligible, never below 0.
- 🔴 Someone who has **LEFT** is **SAID, never refused** (owner, 2026-10-09: *allow it, but say he has left*) — the preview carries `employeeHasLeft`/`lastWorkingDate` from `hasDepartedEmployment` (resigned · terminated · not_renewed, NEVER the complement of active), the employee read keeps NO status filter, and the dialog AND the already-charged row name the last working day. 🔴 That row never opens the dialog, so it reads its own preview — a notice hung off `preview` there without it is a dead branch. 🔴 **A CHARGED LEAVER NOW GETS A ROW** (owner, 2026-10-09) — `loadVacationReportData` adds the departed people whose NET annual-balance days inside their OWN current period are above zero, from a second `getEmployeeDirectoryRows({ includeInactive: true })` read that passes the access filter; the row says `Left the company on <day>` through `reviewFlags`, which already reaches the table, both cards and the CSV.
- 🔴 `visibleEmployeeHrIds` stays on the ACTIVE list (it decides which REQUESTS a viewer sees), the summary stays on the ACTIVE workforce — **HIS OWN, confirmed 2026-10-09: *keep the entitlements summary counting active employees only*** (its first figure is literally `activeEmployees`, and counting the charged leavers would move a headcount he reads every month to surface a few rows that are already on the tab) — and the charges section reads the WIDER list so a leaver's charge is not dropped, is named, and SAYS the person has left (beside the name, never in the employee's own self view). Account: `docs/deductions-leave-balance-charges.md`. Pinned by `tests/deductions-leave-balance.test.ts`.

- 🔴 **THE VACATION REPORT'S BALANCE TAKES OFF A DEBT LEFT AT A LEAVE-PERIOD ROLLOVER, THROUGH THE ONE FOLD REQUEST PRICING USES** (2026-12-09). `carriedVacationDebtDays` and `pastVacationBalancePeriods` (`calculations.ts`) are the only copy of max(0, debt + used − entitlement): `getDeferredDebtFromPreviousPeriods` hands the fold each period's days as read, `buildEmployeeEligibilityRows` hands it the rows it already holds; never a second copy, and never the reading walk once per report row (three reads per past period per person). Used stays THIS period's days; the debt is `annualCarriedDebtDays` and a review flag, "N days owed from an earlier leave period". A finished period earns its full 15 or 21, so a first-year balance below zero is not yet a debt. Account: `docs/deductions-leave-balance-charges.md`. Pinned by `tests/deductions-leave-balance.test.ts` §11.
- 🔒 **THE VACATION REPORT PAGE IS BUILT FROM `vacation-report-kit.tsx`, AND THE KIT FROM THE ADMIN DEPTH TOKENS — NEVER A HAND-DRAWN BOX, A GRADIENT BAR OR A TINTED COUNTER** (owner, 2026-12-09: "from scratch premium polish, the page is awful"). A panel opens with the dark band (`ReportPanel`), counters are `AdminStatCard` compact, bars are flat colour, trays are recessed. The register comes BEFORE the deductions list, which opens with its first ten and prints them all. 🔴 A panel band is a `div`, never `<header>`: the page print stylesheet hides every `header`. The table Balance cell reads through `annualBalanceLabel` like the cards. Look only: every figure and word stays in `vacation-report.tsx` and `src/lib/vacation`.
<!-- module-memory:rules:end -->

**Memory notes (0):** none filed under this module yet.
