---
paths:
  - "src/lib/resignations/**"
  - "src/components/resignations/**"
  - "app/**/resignations/**"
  - "src/lib/retention/leaving*"
  - "src/components/retention/leaving*"
  - "app/**/retention/leaving/**"
  - "tests/{*resignation*,when-people-leave*}"
  - "supabase/migrations/*resignation*"
---

# Module memory — Resignations — completing an exit, the seat it frees, and the When People Leave page

**Scope:** The resignation workflow's own mechanics: the order Complete runs in and what a failed step leaves, the date a resigner's seat falls vacant, and the clearance checklist a resignation no longer opens. And who counts as a leaver on When People Leave (/retention/leaving).

Loaded because this session opened a file of this module (or the module-memory hook matched the work). **It binds exactly like AGENTS.md.** A rule or fact learned here goes into **Rules** below, in the same PR as the work; if a rule changed, EDIT its line — never add a second one that contradicts it. How it all works — the 1,200-byte bullet limit, the first-bold-span rule, the notes and the fold: `docs/module-memory.md`.

<!-- module-memory:rules:begin — hand-written; add this module's rules here -->
## Rules

Split out of `employees` on 2026-11-13 (its pointer passed the 4,000-byte margin); `employees` still loads beside this file for every resignation path.

- 🔴 **A RESIGNATION VACATES THE AU SEAT ON `last working day + 1`, NEVER ON THE LAST WORKING DAY ITSELF** — `au.occupancy_history` is read half-open (`effective_from <= d < effective_to`), so the date handed to `au.resign_occupant` is the first day the person is NOT in the seat, exactly as the hire and transfer writers already treat it. All three resignation writers (`public.phx_resign_employee_and_open_vacancy`, `public.phx_vacate_au_seats_for_employee`, `public.phx_decline_offer_and_open_vacancy`) passed the last worked day until 20261012142941, which put that day inside the VACANT span — invisible until it is a MONTH END, because achievement resolves each seat as of the period end and then credits the whole month to nobody. A null date still means "vacate from today", never tomorrow. Pinned by `tests/au-resignation-vacates-day-after-last-working-day.test.ts`. The 51 boundaries written before it were CORRECTED on production 2026-10-12 on his word — pre-image `au_backup_20261012.occupancy_resign_boundary` — moving 10 (seat, period) pairs from nobody to the person who worked the month.

- 🔴 **COMPLETING A RESIGNATION ENDS THE EMPLOYEE FIRST AND STAMPS "COMPLETED" LAST** (REC-028, 2026-11-13). `completeResignationInOrder` re-checks the row is still Approved, then runs lifecycle → sign-in → vacancy link → seat, then the optimistic-locked stamp. A failed step leaves it **Approved**, answers HR with a 409 naming the step, logs `resignation_complete_step_failed`, and **pressing Complete again is safe** — every step is a re-assertion. The steps tolerate only their own schema object being absent (`isMissingTableError` / `isMissingColumnOfTable` / `isMissingFunctionError`), never an error that merely mentions it; the vacancy link must not bump `updated_at` (the stamp's lock). Never stamp first again. Pinned by `tests/resignation-complete-order.test.ts`.

- 🔴 **A RESIGNATION OPENS NO CLEARANCE CHECKLIST ANY MORE — THE CLEARANCE MODULE WAS REMOVED ON 2026-09-01 AND ITS TRIGGER ON 2026-10-19** (owner, 2026-10-19: "Stop the trigger"). The 34 checklists it opened in between (238 pending items, none ever ready or released) stay as history and say NOTHING about a leaver's settlement; clearance is the signed paper (HR Forms, إخلاء طرف موظف). Never read an open `hr_clearance_checklists` row as an unsettled leaver, and never recreate the trigger without a screen that closes what it opens. Migration `20261019153000_resignation_stops_opening_a_clearance_checklist.sql`, pinned in `tests/hr-retention-register.test.ts` (6b).
- 🔴 **THE DAILY RESIGNATION REMINDER IS SENT UNDER `resignations` AND NAMES THE LEAVER AS `subjectHrId` — DROP EITHER AND IT BREAKS SILENTLY** (owner, 19 Nov 2026: "fix the resignation reminder's policy"). Under the singular `resignation` the `resignations.*` row never reached it, and its own `["email", "push"]` decided; now the row decides (in-app, email, Telegram, push), like every resignation notice. Its people are still its own `resignation_sla_reminder` list, one notice each. `resignations` is in `employeeSubjectWorkflowModules` (`system.ts`), so an email that names no employee is refused for good — moving the module without the subject would have stopped its email. Pinned by `tests/resignation-reminder-policy.test.ts`. Account: `docs/notifications-phase-2.md`, section 2a.
- 🔴 **THE SAME PERSON CAN BE RESIGNED AGAIN FOR THE SAME DAY AFTER A CANCEL — `vacancyCodeFromEmployee` STEPS OVER A CANCELLED VACANCY'S CODE, AND REFUSES ANY OTHER HOLDER IN WORDS** (owner, 17 Dec 2026: "I marked PD-0013 as resignation and she is showing in organogram"). The code is built from the HR id and the last working day, is unique, and a cancelled resignation keeps its cancelled vacancy, so the second entry died on a hidden "duplicate key" and the person stayed active, on the chart and on payroll. An open or filled holder is the same exit pressed twice: 409, never a second vacancy. Pinned by `tests/resignation-cancel-restore.test.ts`.
- 🔴 **A RESIGNATION EXPIRES THE RESIGNATION RISK BOARD AT ONCE** (17 Dec 2026) — the board is remembered for two hours and nothing busted its tag, so a leaver stayed named on it. `RETENTION_RISK_CACHE_TAG` goes with `employees` and `resignations` in `invalidateExecutiveDashboardCache`; never with `leave`, which would re-run the whole CRM scan on every decision. Pinned by `tests/dashboard-invalidation-behaviour.test.ts`.
- 🔴 **"HOW MANY PEOPLE LEFT" IS ANSWERED BY `buildLeavingData` (`src/lib/retention/leaving.ts`), NEVER BY COUNTING LAST WORKING DAYS** (26 Dec 2026: the owner was told 110 in twelve months; it was 103 since 30 April). A `declined_offer` carries a last working day and never worked one; a record whose last day is before its first was never worked; an earlier record of somebody working under a newer one is a move (`continuous-service.ts`); somebody serving notice is still here. 🔴 **Phoenix holds no leaver before 30 April 2026** (`LEAVER_RECORDS_START`), so no window and no joining month starts earlier: the missing ones would read as people who stayed. A joining month whose people have not all had three months is "Too early", never a number. The page `/retention/leaving` stands on `retention:read`, the Super Admin and the CEO, because it names who left each manager. Pinned by `tests/when-people-leave.test.ts`.
<!-- module-memory:rules:end -->

**Memory notes (0):** none filed under this module yet.
