# Phoenix — follow-up sessions

**Audit date:** 13 November 2026 · **Baseline:** `origin/main` at `10e3a1486a6d7422940c555ad0ef7d1c05f6a118`.

**None of these sessions was started.** This audit changed nothing. Each session below is a plan for
separate, approved work: it groups the findings and recommendations that belong together, says what must be
true before it starts, and ends with a prompt that can be copied as it stands.

## 1. The fourteen sessions, in the order they should run

| Order | Session | Wave | Findings | Recommendations | Highest priority | Estimated size |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | S03 — Database integrity and recovery | 1 · Critical risk reduction | 12 | 5 | P0 | 3 to 4 weeks, in slices; the recovery decision itself is one day |
| 2 | S02 — Money integrity — payroll, deductions, disputes, collections | 1 · Critical risk reduction | 13 | 4 | P0 | 4 to 5 weeks |
| 3 | S01 — Security and authorization hardening | 1 · Critical risk reduction | 26 | 8 | P0 | 5 to 6 weeks, in slices |
| 4 | S12 — Testing and continuous integration | 2 · Structural foundation | 5 | 4 | P1 | 5 to 7 weeks; the money and access paths first |
| 5 | S07 — API boundary — validation, errors, shared guards | 2 · Structural foundation | 16 | 4 | P1 | 8 to 10 weeks, spread; one week for the money routes |
| 6 | S04 — Notification and communication reliability | 2 · Structural foundation | 12 | 5 | P1 | 4 to 5 weeks |
| 7 | S05 — Workflow and hand-off fixes | 3 · Integration and workflow | 17 | 10 | P1 | 7 to 9 weeks, in slices |
| 8 | S06 — Sales truth and data consistency | 3 · Integration and workflow | 9 | 8 | P1 | 6 to 8 weeks; the truth check itself is 3 to 4 days |
| 9 | S08 — Navigation restructuring | 4 · Navigation and interface | 18 | 7 | P1 | 5 to 6 weeks |
| 10 | S09 — Interface standardization | 4 · Navigation and interface | 19 | 9 | P1 | 10 to 12 weeks, spread across the pages as they are touched |
| 11 | S13 — Phone-width (web) experience | 4 · Navigation and interface | 3 | 4 | P2 | 5 to 7 weeks |
| 12 | S10 — Performance optimization | 5 · Performance, scalability and maintainability | 15 | 6 | P1 | 6 to 8 weeks, spread; the indexes are 3 to 5 days |
| 13 | S11 — Technical debt — file splits, layering, dead code | 5 · Performance, scalability and maintainability | 35 | 9 | P1 | 12 to 16 weeks, in slices of 2 to 4 days |
| 14 | S14 — Operations, observability and housekeeping | 5 · Performance, scalability and maintainability | 11 | 4 | P2 | 3 to 4 weeks |

**Why this order.** Wave 1 closes what could lose money, access or data today. Wave 2 lays the foundation later
work depends on: behaviour tests, one API boundary and a notification pipeline that can be trusted. Wave 3
makes the hand-offs between modules reliable and proves the sales truth; it is placed ahead of the navigation
work because it carries confirmed money and people findings. Wave 4 changes what people see, once the system
underneath is stable. Wave 5 removes the measured causes of slowness and pays down structural debt, which is
safe only once the tests from wave 2 exist. One slice can be pulled forward at any time because it depends on
nothing: the indexes for the four hot tables (REC-042, three to five days).

**Rules common to every session**

- Start by confirming each finding still holds on the current `main`; drop any that is already fixed and say so.
- One branch from `origin/main` in its own working folder; stage only the session's files.
- The pull request's own checks are the verdict. Nothing is merged without the owner's word, by number.
- A session larger than one pull request ships in the slices its record names — each slice complete with its
  tests and its documentation, never a feature in instalments.
- Every existing function, address and access check is preserved; `PHOENIX_FEATURE_PRESERVATION_MATRIX.md`
  is the checklist.
- A change to a page gets a browser look at desktop and at 375 pixels; a change to access, payroll, HR or
  sales gets a role sweep with denial paths.
- Estimated sizes are engineering time for one person and are estimates.

## 2. Session records

### S03 — Database integrity and recovery

**Execution order:** 1 of 14 · **Wave:** 1 — Critical risk reduction · **Estimated size:** 3 to 4 weeks, in slices; the recovery decision itself is one day

**1. Objective.** Make the production database recoverable to a known point, let it protect its own keys, and make the repository able to rebuild it.

**2. Related findings (12: P0 1 · P1 4 · P2 5 · P3 2).** F-DB-011, F-DB-001, F-DB-002, F-HR-001, F-PAY-003, F-DB-007, F-DB-010, F-DB-013, F-ENG-016, F-SAL-005 (likely), F-DB-005, F-DB-006.

**Recommendations carried out (5).** REC-036, REC-037, REC-039, REC-040, REC-041.

**3. Scope.** In: recovery set-up and a rehearsed restore; the snapshot-schema, empty-table and index review; foreign keys on the employee key for money, leave and attendance tables; history tables for the employee record and deduction decisions; a schema baseline. Out: any change to what a table means; dropping anything the owner has not decided; partitioning (measured first, in S10).

**4. Files and modules.**

| Recommendation | Where the work is |
| --- | --- |
| REC-036 | Provider configuration; the snapshot job; a written, rehearsed restore procedure. |
| REC-037 | Migrations; the id helper. |
| REC-039 | Two migrations; read views in Employee 360 and the deductions screen. |
| REC-040 | A review sheet; migrations. |
| REC-041 | `supabase/`; one scheduled comparison. |

**5. Prerequisites.**

- The owner chooses the recovery option on the database provider's add-ons screen. It carries a recurring cost and is not decided in chat.
- An orphan count per table before each foreign key is added.
- A full inventory and export before any drop.

**6. Implementation work.**

| Step | Priority | Recommendation | What is done |
| --- | --- | --- | --- |
| 1 | P0 | REC-036 — Close the recovery gap on the database that pays people | Two options, both the owner's to choose on the database provider's add-ons screen and never in chat: switch on point-in-time recovery, or widen the hourly snapshot set to every money and people table and rehearse a restore into a scratch project. |
| 2 | P1 | REC-037 — Let the database protect the employee key | Normalise on write in one function, add a check constraint, then add foreign keys table by table, money and leave tables first, each after an orphan count. |
| 3 | P1 | REC-039 — Keep a change history for the employee record and for deduction decisions | An append-only history table for each, written by a database trigger so no code path can skip it. |
| 4 | P1 | REC-040 — Decide the snapshot schemas, empty tables and unused indexes — by record, not by sweep | A dated review: per schema keep, export or drop, decided by the owner; the same for empty tables; duplicate indexes dropped first as the safe win. |
| 5 | P2 | REC-041 — Make the repository able to reproduce the production schema | Capture a schema baseline, compare it to production in a scheduled check, file or archive the 63 loose files, and bring the edge function's source in. |

**7. Risks.**

- A foreign key added over existing orphan rows fails or blocks writes — count and repair first, add as not-valid and validate after.
- A snapshot dropped in error cannot be recovered — production has no point-in-time recovery. Export before drop; never a sweep.
- A history trigger on a hot table adds write cost — measure on staging first.

**8. Regression testing.**

- A restore rehearsed into a scratch project and timed.
- A test per history table: an edit by each known route produces a row.
- The schema comparison between a scratch build and production reports no difference.
- Role sweep on Employee 360 and the deductions screen after the history views are added.

**9. Acceptance criteria.**

- REC-036: A restore to a named minute is rehearsed and timed, or the snapshot set is shown to cover every money and people table.
- REC-037: The money, leave and attendance tables all carry the foreign key; the orphan count is zero and stays zero.
- REC-039: An edit by any route produces a history row with who, when, before and after.
- REC-040: Every snapshot schema past 90 days has a recorded decision before anything is dropped.
- REC-041: A scratch database built from the repository matches production's catalogue.

**10. Execution order.** Number 1 of 14. Within the session, the steps run in the order of the table above — highest priority first.

**Copy-ready prompt**

```text
Phoenix follow-up session S03 — Database integrity and recovery.

Read first, in docs/audits/phoenix-enterprise-audit/: the S03 record in PHOENIX_FOLLOW_UP_SESSIONS.md; the records of REC-036, REC-037, REC-039, REC-040, REC-041 in PHOENIX_60_PLUS_RECOMMENDATIONS.md; and the findings listed for S03 in PHOENIX_AUDIT_FIX_BACKLOG.md, section 3. PHOENIX_FEATURE_PRESERVATION_MATRIX.md is the checklist of what must still work.

Objective: Make the production database recoverable to a known point, let it protect its own keys, and make the repository able to rebuild it.

Before changing anything: confirm each finding still holds on the current main. Drop any that is already fixed and say so. Check the prerequisites in the session record; where one is a decision of mine that I have not given, ask me as a multiple-choice question and carry on with the steps that do not depend on it.

Do, in this order:
1. REC-036 — Close the recovery gap on the database that pays people. Done when: A restore to a named minute is rehearsed and timed, or the snapshot set is shown to cover every money and people table.
2. REC-037 — Let the database protect the employee key. Done when: The money, leave and attendance tables all carry the foreign key; the orphan count is zero and stays zero.
3. REC-039 — Keep a change history for the employee record and for deduction decisions. Done when: An edit by any route produces a history row with who, when, before and after.
4. REC-040 — Decide the snapshot schemas, empty tables and unused indexes — by record, not by sweep. Done when: Every snapshot schema past 90 days has a recorded decision before anything is dropped.
5. REC-041 — Make the repository able to reproduce the production schema. Done when: A scratch database built from the repository matches production's catalogue.

Limits:
- Announce every destructive or bulk production change in plain words before running it.
- Do not drop a schema, table or index without a recorded owner decision.
- Staging cannot rehearse a production shape — verify against the production catalogue, read-only.
- Keep every existing function, address and access check. Widen no audience.
- Scope is: In: recovery set-up and a rehearsed restore; the snapshot-schema, empty-table and index review; foreign keys on the employee key for money, leave and attendance tables; history tables for the employee record and deduction decisions; a schema baseline. Out: any change to what a table means; dropping anything the owner has not decided; partitioning (measured first, in S10).

Prove it: A restore rehearsed into a scratch project and timed. A test per history table: an edit by each known route produces a row. The schema comparison between a scratch build and production reports no difference. Role sweep on Employee 360 and the deductions screen after the history views are added.

Ship: one branch from origin/main in its own working folder; one pull request per slice, each complete with its tests and documentation; the pull request's checks are the verdict. Do not merge — I merge by number. Report what was done, what was dropped as already fixed, and what is waiting on me.
```

### S02 — Money integrity — payroll, deductions, disputes, collections

**Execution order:** 2 of 14 · **Wave:** 1 — Critical risk reduction · **Estimated size:** 4 to 5 weeks

**1. Objective.** Make every payroll, deduction, dispute and collection change whole, traceable and impossible to lose silently.

**2. Related findings (13: P0 1 · P1 2 · P2 6 · P3 4).** F-PAY-002, F-MKT-005, F-PAY-005, F-HR-010 (likely), F-HR-011, F-MKT-006 (likely), F-PAY-004 (likely), F-PAY-011 (likely), F-RCT-005, F-PAY-014 (likely), F-PAY-015 (verified 19 Nov), F-PAY-016, F-PAY-017 (likely).

**Recommendations carried out (4).** REC-047, REC-038, REC-029, REC-035.

**3. Scope.** In: the held-salary record; atomic database functions for multi-step money changes; the late-approved expense carry-forward mechanism; the cancel and re-approve guards. Out: any change to a formula, rate or amount; any correction of a past balance; the two protected payroll files.

**4. Files and modules.**

| Recommendation | Where the work is |
| --- | --- |
| REC-047 | `src/lib/automated-payroll/`, a migration. |
| REC-038 | The services named in the findings; migrations for the functions. |
| REC-029 | `src/lib/outstation/`, the run's expense step. |
| REC-035 | `src/lib/automated-payroll/`, `src/lib/outstation/`. |

**5. Prerequisites.**

- The owner sets the carry-forward rule for late-approved expenses on the payroll screen.
- A read-only reconciliation of existing holds against the log, reported before anything is written.

**6. Implementation work.**

| Step | Priority | Recommendation | What is done |
| --- | --- | --- | --- |
| 1 | P0 | REC-047 — Make the held-salary record impossible to lose silently | Write the hold to its own table inside the same transaction as the hold decision; make the reader fail loudly instead of returning empty; reconcile existing holds against the log once. |
| 2 | P1 | REC-038 — Make every multi-step money or status change one atomic operation | Move each into one database function with a row lock or a version check; the caller gets all or nothing. |
| 3 | P2 | REC-029 — Carry an expense approved after the month was published into the next run | A carry-forward rule and a visible "approved, not yet in a run" list. The rule itself is the owner's to set on the payroll screen, not in code review. |
| 4 | P3 | REC-035 — Guard the two payroll steps that can be repeated or undone too late | Record "bank files downloaded" and block cancel after it without an explicit override; make the push idempotent. |

**7. Risks.**

- A change in the payroll run path can move what a person is paid — every change needs a before-and-after comparison on a copied run.
- A new lock can deadlock two approvers — test with two callers.
- A past balance found wrong during reconciliation must be reported, not corrected.

**8. Regression testing.**

- For each atomic operation: force a failure after the first write and find nothing changed.
- Two callers at once produce one winner.
- A full run on copied data gives the same net pay for every person before and after.
- Role sweep: Finance Manager, Financial Advisor, Super Admin, and a role that must be refused.

**9. Acceptance criteria.**

- REC-047: A forced failure of the write aborts the hold; a forced read failure shows an error, not an empty list.
- REC-038: For each operation a test forces a failure after the first write and finds nothing changed; a two-caller test produces one winner.
- REC-029: A late-approved claim appears in the list and in the next run.
- REC-035: Cancel after download is refused; a second approve changes nothing.

**10. Execution order.** Number 2 of 14. Within the session, the steps run in the order of the table above — highest priority first.

**Copy-ready prompt**

```text
Phoenix follow-up session S02 — Money integrity — payroll, deductions, disputes, collections.

Read first, in docs/audits/phoenix-enterprise-audit/: the S02 record in PHOENIX_FOLLOW_UP_SESSIONS.md; the records of REC-047, REC-038, REC-029, REC-035 in PHOENIX_60_PLUS_RECOMMENDATIONS.md; and the findings listed for S02 in PHOENIX_AUDIT_FIX_BACKLOG.md, section 3. PHOENIX_FEATURE_PRESERVATION_MATRIX.md is the checklist of what must still work.

Objective: Make every payroll, deduction, dispute and collection change whole, traceable and impossible to lose silently.

Before changing anything: confirm each finding still holds on the current main. Drop any that is already fixed and say so. Check the prerequisites in the session record; where one is a decision of mine that I have not given, ask me as a multiple-choice question and carry on with the steps that do not depend on it.

Do, in this order:
1. REC-047 — Make the held-salary record impossible to lose silently. Done when: A forced failure of the write aborts the hold; a forced read failure shows an error, not an empty list.
2. REC-038 — Make every multi-step money or status change one atomic operation. Done when: For each operation a test forces a failure after the first write and finds nothing changed; a two-caller test produces one winner.
3. REC-029 — Carry an expense approved after the month was published into the next run. Done when: A late-approved claim appears in the list and in the next run.
4. REC-035 — Guard the two payroll steps that can be repeated or undone too late. Done when: Cancel after download is refused; a second approve changes nothing.

Limits:
- Do not edit src/lib/payroll/policy.ts or src/lib/incentives/scheme-2026.ts.
- Do not change, pay, hold or re-date any amount — report what the reconciliation finds and name the screen where it is decided.
- Keep every existing function, address and access check. Widen no audience.
- Scope is: In: the held-salary record; atomic database functions for multi-step money changes; the late-approved expense carry-forward mechanism; the cancel and re-approve guards. Out: any change to a formula, rate or amount; any correction of a past balance; the two protected payroll files.

Prove it: For each atomic operation: force a failure after the first write and find nothing changed. Two callers at once produce one winner. A full run on copied data gives the same net pay for every person before and after. Role sweep: Finance Manager, Financial Advisor, Super Admin, and a role that must be refused.

Ship: one branch from origin/main in its own working folder; one pull request per slice, each complete with its tests and documentation; the pull request's checks are the verdict. Do not merge — I merge by number. Report what was done, what was dropped as already fixed, and what is waiting on me.
```

### S01 — Security and authorization hardening

**Execution order:** 3 of 14 · **Wave:** 1 — Critical risk reduction · **Estimated size:** 5 to 6 weeks, in slices

**1. Objective.** Close the confirmed gaps in access, traceability and retention, without widening any audience.

**2. Related findings (26: P0 1 · P1 4 · P2 4 · P3 17).** F-COM-003, F-COM-004, F-MKT-001, F-MKT-002, F-PAY-001, F-COM-005 (likely), F-HR-013, F-MKT-009, F-RCT-004, F-COM-014, F-COM-015, F-COM-017 (verified 19 Nov), F-COM-023, F-DB-008, F-DB-009, F-HR-025 (likely), F-MKT-010, F-MKT-012 (likely), F-NAV-016, F-PLT-004, F-PLT-007, F-PLT-008 (likely), F-PLT-009, F-PLT-011, F-RCT-016, F-SAL-006 (likely).

**Recommendations carried out (8).** REC-052, REC-051, REC-053, REC-054, REC-055, REC-057, REC-059, REC-058.

**3. Scope.** In: the safety-report permission and read log; the leaver mail-password step; the messaging permission and limit; payroll download logging; link tokens; role-name checks; fail-closed overrides and outer defences; retention rules. Out: any new access for any role; the row-level-security design as a whole; provider account settings beyond the three tables named.

**4. Files and modules.**

| Recommendation | Where the work is |
| --- | --- |
| REC-052 | `src/lib/mailbox-offboarding/`. |
| REC-051 | `src/lib/report-it/`, its routes, one admin screen, the audit table. |
| REC-053 | `app/api/messages/route.ts`, `src/lib/messages/`. |
| REC-054 | `src/lib/automated-payroll/run-service.ts` and its download route. |
| REC-055 | The five token stores. |
| REC-057 | The four sites. |
| REC-059 | The recordings store, the outbox table, two scheduled jobs. |
| REC-058 | `src/lib/auth/permissions.ts`, `proxy.ts`, migrations for policies and grants. |

**5. Prerequisites.**

- The owner calibrates the mail provider's console controls, or is present while it is done.
- Owner decisions: who may message whom; who owns safety reports; the retention period per content type.
- A per-function review before any anonymous execute right is revoked.

**6. Implementation work.**

| Step | Priority | Recommendation | What is done |
| --- | --- | --- | --- |
| 1 | P0 | REC-052 — Finish the step that removes a leaver's mail app passwords | Calibrate the four controls against the provider console, switch the step on, and add a report of leavers whose passwords are still present. |
| 2 | P1 | REC-051 — Bring patient safety data up to the standard its sensitivity needs | Assert the permission on submit; log every read; manage the read-all grant on a Super Admin screen with an audit row. No audience is widened. |
| 3 | P1 | REC-053 — Put a permission and a rate limit on internal messaging | A messaging permission, recipient scope by role, a per-sender limit, and an audit row. |
| 4 | P1 | REC-054 — Log and limit every download of payroll bank files and finance sheets | An audit row per download with who, when and which run; a limit; a visible download history on the run. |
| 5 | P2 | REC-055 — Hash stored link tokens, expire them, and limit lookups | Store a hash; give each link an expiry; rate-limit by address; re-hash old passcodes on next use. |
| 6 | P2 | REC-057 — Replace role-name checks with permissions, and check the record as well as the role | Named permissions for the two actions; a scope check on employee edit; resolve the contradictory rows. No audience is widened. |
| 7 | P2 | REC-059 — Write retention rules for sensitive stored content | A stated period per content type, set by the owner, and a purge job that reports what it removed. |
| 8 | P3 | REC-058 — Fail closed, and tighten the outer defences | Refuse to serve permissions that could not be loaded; narrow the policy; add a common-password check; enable row-level security on the three tables; revoke anonymous execute where no public route needs it. |

**7. Risks.**

- Hashing link tokens invalidates links already sent — they must be reissued once, with notice.
- Revoking an execute right from a function a public page uses breaks that page — check every caller first.
- Failing closed on unreadable overrides can lock people out during a database incident — keep a Super Admin path.

**8. Regression testing.**

- For each changed route: a call with no session and a call with a role lacking the permission are both refused, with no write.
- A read of a safety report and a payroll download each write an audit row.
- A role sweep across Super Admin, CEO, HR, Finance, Marketing, a manager and a representative, denial paths included.
- The database advisor reports no table without row-level security.

**9. Acceptance criteria.**

- REC-052: The step runs on a test mailbox; the report lists zero leavers with a live app password.
- REC-051: A read writes an audit row; a grant change writes one; a role without the permission is refused on submit.
- REC-053: A sender past the limit is refused; a role without the permission is refused.
- REC-054: Each download appears in the run's history.
- REC-055: No token column holds a usable value; expired links are refused.
- REC-057: No authorisation decision compares a role name outside the permission layer.
- REC-059: Each store has a written period and a job that enforces it.
- REC-058: An unreadable override table yields an error, not the defaults; the advisor reports no table without row-level security.

**10. Execution order.** Number 3 of 14. Within the session, the steps run in the order of the table above — highest priority first.

**Copy-ready prompt**

```text
Phoenix follow-up session S01 — Security and authorization hardening.

Read first, in docs/audits/phoenix-enterprise-audit/: the S01 record in PHOENIX_FOLLOW_UP_SESSIONS.md; the records of REC-052, REC-051, REC-053, REC-054, REC-055, REC-057, REC-059, REC-058 in PHOENIX_60_PLUS_RECOMMENDATIONS.md; and the findings listed for S01 in PHOENIX_AUDIT_FIX_BACKLOG.md, section 3. PHOENIX_FEATURE_PRESERVATION_MATRIX.md is the checklist of what must still work.

Objective: Close the confirmed gaps in access, traceability and retention, without widening any audience.

Before changing anything: confirm each finding still holds on the current main. Drop any that is already fixed and say so. Check the prerequisites in the session record; where one is a decision of mine that I have not given, ask me as a multiple-choice question and carry on with the steps that do not depend on it.

Do, in this order:
1. REC-052 — Finish the step that removes a leaver's mail app passwords. Done when: The step runs on a test mailbox; the report lists zero leavers with a live app password.
2. REC-051 — Bring patient safety data up to the standard its sensitivity needs. Done when: A read writes an audit row; a grant change writes one; a role without the permission is refused on submit.
3. REC-053 — Put a permission and a rate limit on internal messaging. Done when: A sender past the limit is refused; a role without the permission is refused.
4. REC-054 — Log and limit every download of payroll bank files and finance sheets. Done when: Each download appears in the run's history.
5. REC-055 — Hash stored link tokens, expire them, and limit lookups. Done when: No token column holds a usable value; expired links are refused.
6. REC-057 — Replace role-name checks with permissions, and check the record as well as the role. Done when: No authorisation decision compares a role name outside the permission layer.
7. REC-059 — Write retention rules for sensitive stored content. Done when: Each store has a written period and a job that enforces it.
8. REC-058 — Fail closed, and tighten the outer defences. Done when: An unreadable override table yields an error, not the defaults; the advisor reports no table without row-level security.

Limits:
- Never widen an audience to make a test pass.
- Do not print a secret, a token or a password in a log, a test or the pull request.
- No destructive security testing against production.
- Keep every existing function, address and access check. Widen no audience.
- Scope is: In: the safety-report permission and read log; the leaver mail-password step; the messaging permission and limit; payroll download logging; link tokens; role-name checks; fail-closed overrides and outer defences; retention rules. Out: any new access for any role; the row-level-security design as a whole; provider account settings beyond the three tables named.

Prove it: For each changed route: a call with no session and a call with a role lacking the permission are both refused, with no write. A read of a safety report and a payroll download each write an audit row. A role sweep across Super Admin, CEO, HR, Finance, Marketing, a manager and a representative, denial paths included. The database advisor reports no table without row-level security.

Ship: one branch from origin/main in its own working folder; one pull request per slice, each complete with its tests and documentation; the pull request's checks are the verdict. Do not merge — I merge by number. Report what was done, what was dropped as already fixed, and what is waiting on me.
```

### S12 — Testing and continuous integration

**Execution order:** 4 of 14 · **Wave:** 2 — Structural foundation · **Estimated size:** 5 to 7 weeks; the money and access paths first

**1. Objective.** Replace reliance on tests that read source text with tests that run behaviour, starting where money and access are decided, so that later refactoring is safe.

**2. Related findings (5: P1 1 · P2 2 · P3 2).** F-ENG-010 (likely), F-ENG-011 (likely), F-PLT-002, F-ENG-012, F-ENG-015.

**Recommendations carried out (4).** REC-078, REC-079, REC-080, REC-081.

**3. Scope.** In: behaviour tests for payroll run, deductions, disputes, collections, leave approval, hire and exit; one test per untested domain folder; a guard-before-write harness for mutating routes; a parallel runner; a per-role browser smoke. Out: weakening or deleting any lock test; changing the release gate.

**4. Files and modules.**

| Recommendation | Where the work is |
| --- | --- |
| REC-078 | `tests/`, registered in `tests/run-tests.ts`. |
| REC-079 | The eleven folders. |
| REC-080 | `tests/`, the access registry. |
| REC-081 | `tests/run-tests.ts`, `tests/e2e/`, the pipeline file. |

**5. Prerequisites.**

- A test database or fixtures that never touch production data.
- S07's route wrapper helps the guard harness but is not required to start.

**6. Implementation work.**

| Step | Priority | Recommendation | What is done |
| --- | --- | --- | --- |
| 1 | P1 | REC-078 — Write behaviour tests for the money and access paths before refactoring anything | For payroll run, deductions, disputes, collections, leave approval, hire and exit: tests that call the function and check the result. Retire a text test only when a behaviour test covers its rule; never weaken a lock test. |
| 2 | P2 | REC-079 — Cover the eleven domain folders no test names | One behaviour test per folder on its main rule. |
| 3 | P2 | REC-080 — Test that the guard runs before the first write, not that it is written in the file | A harness that calls each mutating route with no session and with a role lacking the permission, and expects refusal with no database write. |
| 4 | P3 | REC-081 — A parallel test runner and a per-role browser smoke | Shard-aware parallel running; a short browser smoke per role on its landing and three main pages at desktop and phone width. |

**7. Risks.**

- A behaviour test that writes to the production database — local runs point at production; tests must use fixtures or the staging project.
- Retiring a text test that was the only pin on a locked rule — retire one only when a behaviour test covers the same rule.

**8. Regression testing.**

- Each new test is proved by breaking the rule it guards and watching its own assertion fail.
- Every new file is registered in `tests/run-tests.ts`; an unregistered test never runs.
- The suite total is read before and after ("ran X of Y").

**9. Acceptance criteria.**

- REC-078: Each listed path has a behaviour test that fails when its rule is broken on purpose.
- REC-079: Every folder under `src/lib/` is named by at least one behaviour test.
- REC-080: Every mutating route is exercised twice and refused twice.
- REC-081: The smoke runs for every role and fails when a landing page is broken on purpose.

**10. Execution order.** Number 4 of 14. Within the session, the steps run in the order of the table above — highest priority first.

**Copy-ready prompt**

```text
Phoenix follow-up session S12 — Testing and continuous integration.

Read first, in docs/audits/phoenix-enterprise-audit/: the S12 record in PHOENIX_FOLLOW_UP_SESSIONS.md; the records of REC-078, REC-079, REC-080, REC-081 in PHOENIX_60_PLUS_RECOMMENDATIONS.md; and the findings listed for S12 in PHOENIX_AUDIT_FIX_BACKLOG.md, section 3. PHOENIX_FEATURE_PRESERVATION_MATRIX.md is the checklist of what must still work.

Objective: Replace reliance on tests that read source text with tests that run behaviour, starting where money and access are decided, so that later refactoring is safe.

Before changing anything: confirm each finding still holds on the current main. Drop any that is already fixed and say so. Check the prerequisites in the session record; where one is a decision of mine that I have not given, ask me as a multiple-choice question and carry on with the steps that do not depend on it.

Do, in this order:
1. REC-078 — Write behaviour tests for the money and access paths before refactoring anything. Done when: Each listed path has a behaviour test that fails when its rule is broken on purpose.
2. REC-079 — Cover the eleven domain folders no test names. Done when: Every folder under `src/lib/` is named by at least one behaviour test.
3. REC-080 — Test that the guard runs before the first write, not that it is written in the file. Done when: Every mutating route is exercised twice and refused twice.
4. REC-081 — A parallel test runner and a per-role browser smoke. Done when: The smoke runs for every role and fails when a landing page is broken on purpose.

Limits:
- Never re-pin or "fix" the Office rule lock test.
- Do not put the production build back in the release gate — the 4 November 2026 decision stands.
- Keep every existing function, address and access check. Widen no audience.
- Scope is: In: behaviour tests for payroll run, deductions, disputes, collections, leave approval, hire and exit; one test per untested domain folder; a guard-before-write harness for mutating routes; a parallel runner; a per-role browser smoke. Out: weakening or deleting any lock test; changing the release gate.

Prove it: Each new test is proved by breaking the rule it guards and watching its own assertion fail. Every new file is registered in tests/run-tests.ts; an unregistered test never runs. The suite total is read before and after ("ran X of Y").

Ship: one branch from origin/main in its own working folder; one pull request per slice, each complete with its tests and documentation; the pull request's checks are the verdict. Do not merge — I merge by number. Report what was done, what was dropped as already fixed, and what is waiting on me.
```

### S07 — API boundary — validation, errors, shared guards

**Execution order:** 5 of 14 · **Wave:** 2 — Structural foundation · **Estimated size:** 8 to 10 weeks, spread; one week for the money routes

**1. Objective.** Give the API one boundary: every body validated by a schema, every error one shape, every access check visible in the route file, every upload checked by content.

**2. Related findings (16: P1 1 · P2 6 · P3 9).** F-ENG-004, F-ENG-005, F-PLT-003, F-RCT-007 (likely), F-RCT-009, F-RCT-011 (likely), F-UXS-004, F-COM-022 (likely), F-CRM-007, F-DB-012, F-MKT-016, F-PAY-013, F-PLT-006 (likely), F-RCT-012 (likely), F-RCT-013, F-SAL-013.

**Recommendations carried out (4).** REC-060, REC-056, REC-061, REC-063.

**3. Scope.** In: schemas for mutating routes, money, people and access first; typed errors; the route wrapper; one upload helper and bucket limits. Out: changing what any route does; changing any permission.

**4. Files and modules.**

| Recommendation | Where the work is |
| --- | --- |
| REC-060 | 833 mutating routes over time; the form kit. |
| REC-056 | 76 upload routes through one helper; bucket settings. |
| REC-061 | A shared error module; route handlers over time. |
| REC-063 | The 199 route files. |

**5. Prerequisites.**

- S12's guard harness makes the wrapper change provable.

**6. Implementation work.**

| Step | Priority | Recommendation | What is done |
| --- | --- | --- | --- |
| 1 | P1 | REC-060 — Validate every request body against a schema at the API boundary | One schema per mutating route, shared with its form; start with money, people and access routes. |
| 2 | P2 | REC-056 — Check uploaded files by their content and size at the door | One upload helper that checks the leading bytes and the size before storage; bucket limits to match. |
| 3 | P2 | REC-061 — One error shape, and status codes that do not depend on message text | Typed errors carrying their own status; one response helper. |
| 4 | P2 | REC-063 — Put the access check where a reader can see it: one wrapper in the route file | A route wrapper that names the permission and resolves the caller; the service keeps its own check. |

**7. Risks.**

- A schema stricter than today's behaviour rejects input a screen still sends — log rejections on staging before enforcing.
- A status code changed by the new error shape breaks a screen that matched the old one.
- A content check that refuses a valid file from an older spreadsheet program.

**8. Regression testing.**

- A list of routes without a schema, empty for money, people and access.
- No handler inspects message text to choose a status (test).
- A renamed file of another type is refused by every upload route.
- The route-registry test reads the permission from every mutating route file.

**9. Acceptance criteria.**

- REC-060: Every money, people and access route parses its body with a schema; a test lists routes without one.
- REC-056: A renamed file of another type is refused by every upload route.
- REC-061: No handler inspects message text to pick a status.
- REC-063: Every mutating route declares its permission in the route file; the registry test reads it.

**10. Execution order.** Number 5 of 14. Within the session, the steps run in the order of the table above — highest priority first.

**Copy-ready prompt**

```text
Phoenix follow-up session S07 — API boundary — validation, errors, shared guards.

Read first, in docs/audits/phoenix-enterprise-audit/: the S07 record in PHOENIX_FOLLOW_UP_SESSIONS.md; the records of REC-060, REC-056, REC-061, REC-063 in PHOENIX_60_PLUS_RECOMMENDATIONS.md; and the findings listed for S07 in PHOENIX_AUDIT_FIX_BACKLOG.md, section 3. PHOENIX_FEATURE_PRESERVATION_MATRIX.md is the checklist of what must still work.

Objective: Give the API one boundary: every body validated by a schema, every error one shape, every access check visible in the route file, every upload checked by content.

Before changing anything: confirm each finding still holds on the current main. Drop any that is already fixed and say so. Check the prerequisites in the session record; where one is a decision of mine that I have not given, ask me as a multiple-choice question and carry on with the steps that do not depend on it.

Do, in this order:
1. REC-060 — Validate every request body against a schema at the API boundary. Done when: Every money, people and access route parses its body with a schema; a test lists routes without one.
2. REC-056 — Check uploaded files by their content and size at the door. Done when: A renamed file of another type is refused by every upload route.
3. REC-061 — One error shape, and status codes that do not depend on message text. Done when: No handler inspects message text to pick a status.
4. REC-063 — Put the access check where a reader can see it: one wrapper in the route file. Done when: Every mutating route declares its permission in the route file; the registry test reads it.

Limits:
- The service keeps its own check when the wrapper is added — never remove the inner check.
- Keep every existing function, address and access check. Widen no audience.
- Scope is: In: schemas for mutating routes, money, people and access first; typed errors; the route wrapper; one upload helper and bucket limits. Out: changing what any route does; changing any permission.

Prove it: A list of routes without a schema, empty for money, people and access. No handler inspects message text to choose a status (test). A renamed file of another type is refused by every upload route. The route-registry test reads the permission from every mutating route file.

Ship: one branch from origin/main in its own working folder; one pull request per slice, each complete with its tests and documentation; the pull request's checks are the verdict. Do not merge — I merge by number. Report what was done, what was dropped as already fixed, and what is waiting on me.
```

### S04 — Notification and communication reliability

**Execution order:** 6 of 14 · **Wave:** 2 — Structural foundation · **Estimated size:** 4 to 5 weeks

**1. Objective.** Make every notice traceable and retried, every scheduled job visible, and the sender safe to run on more than one instance.

**2. Related findings (12: P1 2 · P2 6 · P3 4).** F-COM-001 (likely), F-COM-002, F-COM-007 (verified 19 Nov), F-COM-008 (likely), F-COM-010, F-COM-019, F-COM-020, F-HR-012, F-COM-012, F-HR-021 (verified 19 Nov), F-PLT-005, F-PLT-012.

**Recommendations carried out (5).** REC-048, REC-084, REC-049, REC-075, REC-083.

**3. Scope.** In: approval-path sends through the outbox; a re-queue action; job splitting and heartbeats; a database-backed drain lock and shared limiters; a notification-type registry; the mailbox robots in their own worker. Out: who is told what, and by which channel; any new email; any bulk or test send.

**4. Files and modules.**

| Recommendation | Where the work is |
| --- | --- |
| REC-048 | `src/lib/notifications/`, the four direct senders. |
| REC-084 | `src/lib/notifications/`. |
| REC-049 | `app/api/cron/**`, the scheduler's job list. |
| REC-075 | `src/lib/mailbox-*`, the console driver, a worker service. |
| REC-083 | The outbox drain, the rate limiters, two caches. |

**5. Prerequisites.**

- A hosting decision by the owner for the robot worker.
- The list of scheduled jobs on the external scheduler, read from its dashboard.

**6. Implementation work.**

| Step | Priority | Recommendation | What is done |
| --- | --- | --- | --- |
| 1 | P1 | REC-048 — Send every approval-path message through the outbox, with a re-queue and an alert | Queue them like every other notice; add a re-queue action; record WhatsApp sends in the same ledger. No change to who is told or by which channel. |
| 2 | P1 | REC-084 — A registry of notification types | One registry file; every send names a registered type; a screen lists them with their recipients and channels. |
| 3 | P2 | REC-049 — Split the long scheduled jobs and give every job a heartbeat | One route per job or a step budget with resume; every job records a heartbeat that the existing monitor reads. |
| 4 | P2 | REC-075 — Reduce the mailbox work's dependence on a vendor's console pages | Run the robots in their own small worker with the sandbox on; add a daily self-test that reports a layout change before a real job meets it. |
| 5 | P3 | REC-083 — Move per-process state to shared state before a second instance is ever needed | A database-backed lock for the drain; shared counters; a cache-invalidation signal. |

**7. Risks.**

- Moving a send into the outbox can delay an approval email by one drain cycle — state the delay.
- Splitting a daily job changes its order — some jobs depend on an earlier one.
- A test send reaches real people and mirrors to the admin channel — use the forced-testing mode on staging only.

**8. Regression testing.**

- A forced provider failure is retried and visible.
- Two instances in a test: one drains.
- Every scheduled route records a heartbeat; a missed one raises the existing alarm.
- A send with an unregistered type fails a test.

**9. Acceptance criteria.**

- REC-048: No approval-path send bypasses the outbox; a forced provider failure is retried and visible.
- REC-084: A send with an unregistered type fails a test.
- REC-049: Every scheduled route has a heartbeat; no route runs more than one unbounded job.
- REC-075: The web container launches no browser; the self-test reports daily.
- REC-083: Two instances run in a test; one drains.

**10. Execution order.** Number 6 of 14. Within the session, the steps run in the order of the table above — highest priority first.

**Copy-ready prompt**

```text
Phoenix follow-up session S04 — Notification and communication reliability.

Read first, in docs/audits/phoenix-enterprise-audit/: the S04 record in PHOENIX_FOLLOW_UP_SESSIONS.md; the records of REC-048, REC-084, REC-049, REC-075, REC-083 in PHOENIX_60_PLUS_RECOMMENDATIONS.md; and the findings listed for S04 in PHOENIX_AUDIT_FIX_BACKLOG.md, section 3. PHOENIX_FEATURE_PRESERVATION_MATRIX.md is the checklist of what must still work.

Objective: Make every notice traceable and retried, every scheduled job visible, and the sender safe to run on more than one instance.

Before changing anything: confirm each finding still holds on the current main. Drop any that is already fixed and say so. Check the prerequisites in the session record; where one is a decision of mine that I have not given, ask me as a multiple-choice question and carry on with the steps that do not depend on it.

Do, in this order:
1. REC-048 — Send every approval-path message through the outbox, with a re-queue and an alert. Done when: No approval-path send bypasses the outbox; a forced provider failure is retried and visible.
2. REC-084 — A registry of notification types. Done when: A send with an unregistered type fails a test.
3. REC-049 — Split the long scheduled jobs and give every job a heartbeat. Done when: Every scheduled route has a heartbeat; no route runs more than one unbounded job.
4. REC-075 — Reduce the mailbox work's dependence on a vendor's console pages. Done when: The web container launches no browser; the self-test reports daily.
5. REC-083 — Move per-process state to shared state before a second instance is ever needed. Done when: Two instances run in a test; one drains.

Limits:
- Never fire a bulk email, a test send or any real outbound email from production.
- Do not change a recipient list — ask who receives it.
- Keep every existing function, address and access check. Widen no audience.
- Scope is: In: approval-path sends through the outbox; a re-queue action; job splitting and heartbeats; a database-backed drain lock and shared limiters; a notification-type registry; the mailbox robots in their own worker. Out: who is told what, and by which channel; any new email; any bulk or test send.

Prove it: A forced provider failure is retried and visible. Two instances in a test: one drains. Every scheduled route records a heartbeat; a missed one raises the existing alarm. A send with an unregistered type fails a test.

Ship: one branch from origin/main in its own working folder; one pull request per slice, each complete with its tests and documentation; the pull request's checks are the verdict. Do not merge — I merge by number. Report what was done, what was dropped as already fixed, and what is waiting on me.
```

### S05 — Workflow and hand-off fixes

**Execution order:** 7 of 14 · **Wave:** 3 — Integration and workflow · **Estimated size:** 7 to 9 weeks, in slices

**1. Objective.** Make the hand-offs between modules complete or self-repairing, and bring every approval path under one registry and one interface.

**2. Related findings (17: P1 3 · P2 11 · P3 3).** F-HR-002, F-HR-003, F-RCT-008, F-COM-016 (likely), F-COM-024, F-HR-004 (likely), F-HR-005, F-HR-006 (verified 19 Nov), F-MKT-004 (likely), F-MKT-007, F-NAV-011 (likely), F-NAV-013, F-RCT-003, F-RCT-010 (likely), F-ENG-019, F-HR-024 (likely), F-NAV-012 (likely).

**Recommendations carried out (10).** REC-027, REC-028, REC-005, REC-010, REC-031, REC-032, REC-033, REC-034, REC-050, REC-074.

**3. Scope.** In: the hire hand-off and its reconciler; the exit order; the workflow registry; one approvals interface; the safety-report lifecycle; one probation model and one vacancy model; outbound time limits. Out: who approves what; Marketing's own inbox, which stays; any change to a locked HR or CRM rule.

**4. Files and modules.**

| Recommendation | Where the work is |
| --- | --- |
| REC-027 | `src/lib/employees/`, the offer acceptance path, the new-hire account and mailbox services. |
| REC-028 | `src/lib/resignations/service.ts` (a migration for the function). |
| REC-005 | `src/lib/workflow-control/`, the five code-only tables, `workflow_registry_modules` rows (a migration). |
| REC-010 | `src/lib/probation/` and its tables (a migration). |
| REC-031 | `src/lib/needs-you/sources.ts`, the outbox. |
| REC-032 | The approval inboxes; the notification call sites. |
| REC-033 | `src/lib/report-it/`, a migration. |
| REC-034 | `src/lib/recruitment/` requisition and seat files. |
| REC-050 | The four files; a shared helper. |
| REC-074 | `src/lib/probation/`, the hire hand-off. |

**5. Prerequisites.**

- S02's atomic-operation pattern.
- Owner decisions: whether automatic probation covers every role; the safety-report recipient.
- The vacancy disagreement reproduced with live data before any change.
- Recommendations from other sessions that these depend on: REC-038 (S02), REC-051 (S01).

**6. Implementation work.**

| Step | Priority | Recommendation | What is done |
| --- | --- | --- | --- |
| 1 | P1 | REC-027 — Make the hire hand-off complete or self-repairing | Record each hand-off step as a row with a status; a reconciler retries or raises the unfinished ones to HR. |
| 2 | P1 | REC-028 — Complete a resignation in the right order | Change the employee first, mark completed last, inside one database function; raise a visible item on failure. |
| 3 | P2 | REC-005 — Put every state machine under the one workflow registry | Register weekly plans, employee plans and market awareness; make the remaining marketing and payroll transitions consult the registry; make the map list every registered machine. |
| 4 | P2 | REC-010 — Run probation on one data model | Choose the case model as the record, turn the second into a view of it, and remove the mirror. |
| 5 | P2 | REC-031 — Every waiting decision reaches an attention surface | Add a light dispute source to the board without widening its lanes, and a re-queue action and alert for a stopped approval email. |
| 6 | P2 | REC-032 — One approvals interface, and one way for a module to raise an approval | One approval row and action set, one function to raise an approval. Marketing keeps its own inbox. Who approves does not change. |
| 7 | P2 | REC-033 — Give a safety report a lifecycle and an owner | Statuses (received, under assessment, closed), a notice to the responsible person, and a due-date view. Who that person is, is the owner's decision. |
| 8 | P2 | REC-034 — One vacancy model, so that accepting an offer cannot be blocked by a disagreement | Confirm the case with data, then make the seat model the record and the other a view of it. |
| 9 | P2 | REC-050 — A time limit on every call to an outside service | One shared fetch helper with a default limit and one retry policy. |
| 10 | P2 | REC-074 — Confirm whether automatic probation should cover every role | Ask the owner; if intended for all, open the case from the hire hand-off for every role. |

**7. Risks.**

- The probation model merge touches milestone emails — the Day 30, 60 and 75 notices must keep their single recipient.
- Registry migrations change which transitions are legal — snapshot every state machine first.
- A reconciler that retries a mailbox or account step can create duplicates — every step must be idempotent.

**8. Regression testing.**

- A forced failure at each hire step leaves a visible, retryable item.
- A forced failure in exit leaves the resignation not completed.
- Every transition table has a registry entry (test).
- Role sweep across each approver seat and a requester, denial paths included.

**9. Acceptance criteria.**

- REC-027: A forced failure at each step leaves a visible, retryable item and no silent gap.
- REC-028: A forced failure leaves the resignation not completed.
- REC-005: Every transition table in code has a registry entry; the map lists all of them; a test fails when a new table is added without one.
- REC-010: No mirror write remains; the tracker and the case read the same rows.
- REC-031: An open dispute and a stopped approval email each appear on a board.
- REC-032: Every approval type renders with the shared row and is raised through the one function.
- REC-033: A new report notifies the named owner and its status can be followed to closed.
- REC-034: The blocking case is reproduced, then no longer occurs.
- REC-050: A test finds no outbound call without a limit.
- REC-074: The decision is recorded; the behaviour matches it.

**10. Execution order.** Number 7 of 14. Within the session, the steps run in the order of the table above — highest priority first.

**Copy-ready prompt**

```text
Phoenix follow-up session S05 — Workflow and hand-off fixes.

Read first, in docs/audits/phoenix-enterprise-audit/: the S05 record in PHOENIX_FOLLOW_UP_SESSIONS.md; the records of REC-027, REC-028, REC-005, REC-010, REC-031, REC-032, REC-033, REC-034, REC-050, REC-074 in PHOENIX_60_PLUS_RECOMMENDATIONS.md; and the findings listed for S05 in PHOENIX_AUDIT_FIX_BACKLOG.md, section 3. PHOENIX_FEATURE_PRESERVATION_MATRIX.md is the checklist of what must still work.

Objective: Make the hand-offs between modules complete or self-repairing, and bring every approval path under one registry and one interface.

Before changing anything: confirm each finding still holds on the current main. Drop any that is already fixed and say so. Check the prerequisites in the session record; where one is a decision of mine that I have not given, ask me as a multiple-choice question and carry on with the steps that do not depend on it.

Do, in this order:
1. REC-027 — Make the hire hand-off complete or self-repairing. Done when: A forced failure at each step leaves a visible, retryable item and no silent gap.
2. REC-028 — Complete a resignation in the right order. Done when: A forced failure leaves the resignation not completed.
3. REC-005 — Put every state machine under the one workflow registry. Done when: Every transition table in code has a registry entry; the map lists all of them; a test fails when a new table is added without one.
4. REC-010 — Run probation on one data model. Done when: No mirror write remains; the tracker and the case read the same rows.
5. REC-031 — Every waiting decision reaches an attention surface. Done when: An open dispute and a stopped approval email each appear on a board.
6. REC-032 — One approvals interface, and one way for a module to raise an approval. Done when: Every approval type renders with the shared row and is raised through the one function.
7. REC-033 — Give a safety report a lifecycle and an owner. Done when: A new report notifies the named owner and its status can be followed to closed.
8. REC-034 — One vacancy model, so that accepting an offer cannot be blocked by a disagreement. Done when: The blocking case is reproduced, then no longer occurs.
9. REC-050 — A time limit on every call to an outside service. Done when: A test finds no outbound call without a limit.
10. REC-074 — Confirm whether automatic probation should cover every role. Done when: The decision is recorded; the behaviour matches it.

Limits:
- Never approve, accept or override on anyone's behalf while testing — use fixtures.
- Do not fold marketing approvals into the general inbox.
- Keep every existing function, address and access check. Widen no audience.
- Scope is: In: the hire hand-off and its reconciler; the exit order; the workflow registry; one approvals interface; the safety-report lifecycle; one probation model and one vacancy model; outbound time limits. Out: who approves what; Marketing's own inbox, which stays; any change to a locked HR or CRM rule.

Prove it: A forced failure at each hire step leaves a visible, retryable item. A forced failure in exit leaves the resignation not completed. Every transition table has a registry entry (test). Role sweep across each approver seat and a requester, denial paths included.

Ship: one branch from origin/main in its own working folder; one pull request per slice, each complete with its tests and documentation; the pull request's checks are the verdict. Do not merge — I merge by number. Report what was done, what was dropped as already fixed, and what is waiting on me.
```

### S06 — Sales truth and data consistency

**Execution order:** 8 of 14 · **Wave:** 3 — Integration and workflow · **Estimated size:** 6 to 8 weeks; the truth check itself is 3 to 4 days

**1. Objective.** Prove that every sales and target figure agrees with the published closing, and give plans, customers and imports one source each.

**2. Related findings (9: P1 1 · P2 8).** F-SAL-001 (verified 19 Nov), F-CRM-008, F-MKT-011 (likely), F-PAY-007, F-PAY-008 (refuted 19 Nov), F-SAL-002, F-SAL-003, F-SAL-009 (likely), F-SAL-010.

**Recommendations carried out (8).** REC-065, REC-007, REC-008, REC-009, REC-030, REC-066, REC-069, REC-077.

**3. Scope.** In: the scheduled truth check; one import front door; one customer matcher; one plan store; cache refresh on publish; the stored incentive figure; the upload fingerprint; pharmacy-code re-resolution. Out: the Office rule; the incentive curve; adding or removing a carve-out; mapping Head Office products.

**4. Files and modules.**

| Recommendation | Where the work is |
| --- | --- |
| REC-065 | The five readers; one scheduled comparison. |
| REC-007 | `src/lib/weekly-planning/`, `src/lib/phoenix-crm/` plan files, their readers. |
| REC-008 | `src/lib/sales/` import services and their routes. |
| REC-009 | The five folders named in SAL-13. |
| REC-030 | The closing publish path and the two caches. |
| REC-066 | `src/lib/incentives/` readers (not the protected scheme file); a migration. |
| REC-069 | The import service; one column (a migration). |
| REC-077 | `src/lib/marketing-requests/` and the pharmacy code sync. |

**5. Prerequisites.**

- Owner decision DR-02 on the single plan store.
- The truth check is run and read before any reader is changed.

**6. Implementation work.**

| Step | Priority | Recommendation | What is done |
| --- | --- | --- | --- |
| 1 | P1 | REC-065 — A scheduled check that every sales reader agrees with the published closing | First measure: for each published month, compare each reader with the closing and report the differences. Then either point the reader at the closing or record it as a deliberate exception. Weekly Sales, Marketing ROI and the Business Review pack stay the exceptions they are. |
| 2 | P2 | REC-007 — Choose one plan store for the field force | Decide the single store (decision record DR-02), point every reader at it through one read function, and keep the other read-only for history. |
| 3 | P2 | REC-008 — Give sales imports one front door | Route all three through one import service that applies the rules once; keep the three screens. |
| 4 | P2 | REC-009 — One customer master, with one name-matching function | Keep one name-folding function and one customer read service; point Sales, Field Force, Marketing and Direct Orders at them. |
| 5 | P2 | REC-030 — When a closing is published, refresh everything that shows its figures | Publish emits one event that clears the dependent caches. |
| 6 | P2 | REC-066 — Store the incentive figure a person was shown | Snapshot the shown figure with its inputs at publish; confirm the rep and manager paths read the same source. The incentive scheme file itself is protected and is not touched. |
| 7 | P2 | REC-069 — Keep the fingerprint of every uploaded sales file | Store the fingerprint with the import; warn on a repeat; show the source file on the closing's audit view. |
| 8 | P2 | REC-077 — Re-resolve pharmacy codes when the master changes | Re-resolve unresolved rows when the master changes, and report what changed. |

**7. Risks.**

- Pointing a reader at the closing changes a figure someone already saw — report the difference first, change second.
- The Business Review pack reads the live engine on purpose and must not be "fixed" back.
- A price correction restates every published month by design; the check must compare value, not flag that.

**8. Regression testing.**

- A monthly report shows zero unexplained difference per reader per published month.
- The same file through each import screen gives identical rows.
- A table of sample customer names gives one answer from every caller.
- Role sweep on closing, weekly and the dashboards.

**9. Acceptance criteria.**

- REC-065: A monthly report shows zero unexplained difference between each reader and the published closing.
- REC-007: Every plan reader goes through one function; a plan saved once appears on every screen that shows plans.
- REC-008: One function applies the money rules; a test loads the same file through each screen and gets identical rows.
- REC-009: One exported matcher; a table of sample names gives the same answer from every caller.
- REC-030: After a publish, both dashboards read the new figures on the next load.
- REC-066: A past month's shown figure can be read back unchanged.
- REC-069: A repeated file is flagged; each import row shows its file's fingerprint.
- REC-077: An unresolved row resolves after its code is added to the master.

**10. Execution order.** Number 8 of 14. Within the session, the steps run in the order of the table above — highest priority first.

**Copy-ready prompt**

```text
Phoenix follow-up session S06 — Sales truth and data consistency.

Read first, in docs/audits/phoenix-enterprise-audit/: the S06 record in PHOENIX_FOLLOW_UP_SESSIONS.md; the records of REC-065, REC-007, REC-008, REC-009, REC-030, REC-066, REC-069, REC-077 in PHOENIX_60_PLUS_RECOMMENDATIONS.md; and the findings listed for S06 in PHOENIX_AUDIT_FIX_BACKLOG.md, section 3. PHOENIX_FEATURE_PRESERVATION_MATRIX.md is the checklist of what must still work.

Objective: Prove that every sales and target figure agrees with the published closing, and give plans, customers and imports one source each.

Before changing anything: confirm each finding still holds on the current main. Drop any that is already fixed and say so. Check the prerequisites in the session record; where one is a decision of mine that I have not given, ask me as a multiple-choice question and carry on with the steps that do not depend on it.

Do, in this order:
1. REC-065 — A scheduled check that every sales reader agrees with the published closing. Done when: A monthly report shows zero unexplained difference between each reader and the published closing.
2. REC-007 — Choose one plan store for the field force. Done when: Every plan reader goes through one function; a plan saved once appears on every screen that shows plans.
3. REC-008 — Give sales imports one front door. Done when: One function applies the money rules; a test loads the same file through each screen and gets identical rows.
4. REC-009 — One customer master, with one name-matching function. Done when: One exported matcher; a table of sample names gives the same answer from every caller.
5. REC-030 — When a closing is published, refresh everything that shows its figures. Done when: After a publish, both dashboards read the new figures on the next load.
6. REC-066 — Store the incentive figure a person was shown. Done when: A past month's shown figure can be read back unchanged.
7. REC-069 — Keep the fingerprint of every uploaded sales file. Done when: A repeated file is flagged; each import row shows its file's fingerprint.
8. REC-077 — Re-resolve pharmacy codes when the master changes. Done when: An unresolved row resolves after its code is added to the master.

Limits:
- Do not touch the locked region of the Office allocation file or its lock test.
- Never publish or republish a month — that is the owner's act.
- Never add units of different products; totals above one product are by value.
- Keep every existing function, address and access check. Widen no audience.
- Scope is: In: the scheduled truth check; one import front door; one customer matcher; one plan store; cache refresh on publish; the stored incentive figure; the upload fingerprint; pharmacy-code re-resolution. Out: the Office rule; the incentive curve; adding or removing a carve-out; mapping Head Office products.

Prove it: A monthly report shows zero unexplained difference per reader per published month. The same file through each import screen gives identical rows. A table of sample customer names gives one answer from every caller. Role sweep on closing, weekly and the dashboards.

Ship: one branch from origin/main in its own working folder; one pull request per slice, each complete with its tests and documentation; the pull request's checks are the verdict. Do not merge — I merge by number. Report what was done, what was dropped as already fixed, and what is waiting on me.
```

### S08 — Navigation restructuring

**Execution order:** 9 of 14 · **Wave:** 4 — Navigation and interface · **Estimated size:** 5 to 6 weeks

**1. Objective.** Declare every destination once and re-cut the menus into the sixteen areas, with every address, gate and function unchanged.

**2. Related findings (18: P1 1 · P2 10 · P3 7).** F-NAV-001, F-NAV-002, F-NAV-003, F-NAV-004, F-NAV-005, F-NAV-006, F-NAV-007, F-NAV-008, F-NAV-009 (likely), F-NAV-020, F-UXS-007, F-NAV-010, F-NAV-014, F-NAV-015, F-NAV-017, F-NAV-018, F-NAV-021, F-NAV-022.

**Recommendations carried out (7).** REC-012, REC-013, REC-014, REC-015, REC-016, REC-017, REC-018.

**3. Scope.** In: one navigation catalogue for all three rails; the sixteen areas; duplicates and labels; the approvals name; logo and landing; breadcrumbs and titles; the page-has-a-row test; the governing document. Out: any route change without a redirect; any permission change; the portal identity banner.

**4. Files and modules.**

| Recommendation | Where the work is |
| --- | --- |
| REC-012 | `src/config/system-navigation.ts`, `employee-portal-layout.tsx`, `src/lib/employee-portal/navigation.ts`, the badge components. |
| REC-013 | `sidebar-domains.ts` and the catalogue. |
| REC-014 | The catalogue. |
| REC-015 | Labels; `src/lib/approvals-hub/`, `src/lib/action-center/`. |
| REC-016 | The shell and `landing.ts`. |
| REC-017 | The three shells; a shared page header. |
| REC-018 | One test; one document. |

**5. Prerequisites.**

- A per-role snapshot of every reachable destination today, saved as the baseline.
- `PHOENIX_PROPOSED_STRUCTURE.md`, Parts B, D and E, and the owner's answers to decisions P-1 to P-5.

**6. Implementation work.**

| Step | Priority | Recommendation | What is done |
| --- | --- | --- | --- |
| 1 | P1 | REC-012 — Declare every destination once — one navigation catalogue for all three rails | Make one catalogue (address, label, area, gate, badge) the only source for the admin rail, the HR rail, the portal sidebar, its bottom bar, the palette and the badges. |
| 2 | P2 | REC-013 — Re-cut the drawer layer into the sixteen areas, finishing the eleven rulings | Apply `PHOENIX_PROPOSED_STRUCTURE.md` Part B and D: sixteen areas, sixteen sections change drawer, no address or gate changes. |
| 3 | P2 | REC-014 — Remove duplicate rows and shared labels, and pin both by test | One row and one label per destination per rail; a test that fails on a duplicate or on one label with two addresses. |
| 4 | P2 | REC-015 — Use one name for approvals | Name the area "Approvals", the residual inbox "Other Approvals", and rename the folders to match. |
| 5 | P2 | REC-016 — Make the logo link and the landing page the same place for every seat | Read the logo link from the same landing rule. |
| 6 | P2 | REC-017 — Breadcrumbs and page titles in all three shells | One page shell that takes the title and breadcrumb from the catalogue; detail pages add their record name. |
| 7 | P2 | REC-018 — Add the missing guard: every page has a navigation row or a written reason | A test listing every page as listed, detail-of, public, redirect or in-page-only; bring `docs/navigation-restructure.md` up to date. |

**7. Risks.**

- A row lost for one role in the move — the per-role snapshot is the guard.
- A ruling broken by a well-meant merge — the eleven rulings are tests and must stay green.
- Hiding a link is not access control — the server check is untouched and must stay so.

**8. Regression testing.**

- For every role, reachable destinations are identical before and after.
- The ruling tests and the dead-link test are green; the new page-has-a-row test is green.
- A browser look at desktop and at 375 pixels for each shell, no sideways scroll.
- Role sweep across all nineteen roles on landing and three main pages.

**9. Acceptance criteria.**

- REC-012: The layout holds no list of its own; for every role the rail equals the agreed snapshot.
- REC-013: Per-role reachable destinations are identical before and after; the ruling tests are green; desktop and phone-width (web) look done.
- REC-014: The test is green with an empty exemption list.
- REC-015: The label appears on one thing only.
- REC-016: For each role, logo destination equals landing.
- REC-017: Every page shows a title and a breadcrumb back to its parent.
- REC-018: The test fails when a new page is added with no row and no reason.

**10. Execution order.** Number 9 of 14. Within the session, the steps run in the order of the table above — highest priority first.

**Copy-ready prompt**

```text
Phoenix follow-up session S08 — Navigation restructuring.

Read first, in docs/audits/phoenix-enterprise-audit/: the S08 record in PHOENIX_FOLLOW_UP_SESSIONS.md; the records of REC-012, REC-013, REC-014, REC-015, REC-016, REC-017, REC-018 in PHOENIX_60_PLUS_RECOMMENDATIONS.md; and the findings listed for S08 in PHOENIX_AUDIT_FIX_BACKLOG.md, section 3. PHOENIX_FEATURE_PRESERVATION_MATRIX.md is the checklist of what must still work.

Objective: Declare every destination once and re-cut the menus into the sixteen areas, with every address, gate and function unchanged.

Before changing anything: confirm each finding still holds on the current main. Drop any that is already fixed and say so. Check the prerequisites in the session record; where one is a decision of mine that I have not given, ask me as a multiple-choice question and carry on with the steps that do not depend on it.

Do, in this order:
1. REC-012 — Declare every destination once — one navigation catalogue for all three rails. Done when: The layout holds no list of its own; for every role the rail equals the agreed snapshot.
2. REC-013 — Re-cut the drawer layer into the sixteen areas, finishing the eleven rulings. Done when: Per-role reachable destinations are identical before and after; the ruling tests are green; desktop and phone-width (web) look done.
3. REC-014 — Remove duplicate rows and shared labels, and pin both by test. Done when: The test is green with an empty exemption list.
4. REC-015 — Use one name for approvals. Done when: The label appears on one thing only.
5. REC-016 — Make the logo link and the landing page the same place for every seat. Done when: For each role, logo destination equals landing.
6. REC-017 — Breadcrumbs and page titles in all three shells. Done when: Every page shows a title and a breadcrumb back to its parent.
7. REC-018 — Add the missing guard: every page has a navigation row or a written reason. Done when: The test fails when a new page is added with no row and no reason.

Limits:
- Do not edit src/components/employee-portal/identity-card.tsx.
- Do not merge Payroll with Expenses, Attendance with Leave, or Direct Orders with Sales, and do not create an analytics area.
- phoenix_app_shell=1 stays defaulted to false.
- Keep every existing function, address and access check. Widen no audience.
- Scope is: In: one navigation catalogue for all three rails; the sixteen areas; duplicates and labels; the approvals name; logo and landing; breadcrumbs and titles; the page-has-a-row test; the governing document. Out: any route change without a redirect; any permission change; the portal identity banner.

Prove it: For every role, reachable destinations are identical before and after. The ruling tests and the dead-link test are green; the new page-has-a-row test is green. A browser look at desktop and at 375 pixels for each shell, no sideways scroll. Role sweep across all nineteen roles on landing and three main pages.

Ship: one branch from origin/main in its own working folder; one pull request per slice, each complete with its tests and documentation; the pull request's checks are the verdict. Do not merge — I merge by number. Report what was done, what was dropped as already fixed, and what is waiting on me.
```

### S09 — Interface standardization

**Execution order:** 10 of 14 · **Wave:** 4 — Navigation and interface · **Estimated size:** 10 to 12 weeks, spread across the pages as they are touched

**1. Objective.** Give the interface one of each building block, so that the locked look and accessible behaviour are met by construction.

**2. Related findings (19: P1 2 · P2 7 · P3 10).** F-UXS-001, F-UXS-002, F-ENG-009, F-UXS-003, F-UXS-005, F-UXS-010, F-UXS-011, F-UXS-012, F-UXS-017, F-COM-021, F-MKT-014 (refuted 19 Nov), F-RCT-015 (verified 19 Nov), F-SAL-014 (verified 19 Nov), F-UXS-006 (likely), F-UXS-008, F-UXS-009, F-UXS-014, F-UXS-015 (likely), F-UXS-018.

**Recommendations carried out (9).** REC-019, REC-020, REC-021, REC-022, REC-023, REC-025, REC-026, REC-024, REC-067.

**3. Scope.** In: one dialog; the confirm dialog on destructive and money actions; one table shell; form-kit accessibility; error boundaries and a not-found page; shared states; keyboard access; tokens, formatters and single primitives; data-age lines. Out: any change to the look itself; any second form style.

**4. Files and modules.**

| Recommendation | Where the work is |
| --- | --- |
| REC-019 | `src/components/ui/`, the ~60 overlays. |
| REC-020 | 58 sites; the confirm dialog. |
| REC-021 | `src/components/ui/`, 157 files over time. |
| REC-022 | `src/components/ui/form-kit.tsx`, `form-tokens.ts`. |
| REC-023 | `app/**/error.tsx`, `app/not-found.tsx`. |
| REC-025 | The files listed in F-UXS-010. |
| REC-026 | `src/styles/tokens.css`, `src/components/ui/`. |
| REC-024 | `src/components/ui/`. |
| REC-067 | The ROI pages. |

**5. Prerequisites.**

- The dialog comes first; the confirm dialog depends on it.
- A running interface for the browser checks.

**6. Implementation work.**

| Step | Priority | Recommendation | What is done |
| --- | --- | --- | --- |
| 1 | P1 | REC-019 — One dialog component for every overlay | Build one dialog on the existing hook and move the overlays to it in batches. |
| 2 | P1 | REC-020 — Replace the browser's confirm box on destructive and money actions | Use the one real confirm dialog, with the consequence stated and the action named on the button; payroll, deductions and deletions first. |
| 3 | P2 | REC-021 — One table shell | A shared table that applies the fixed layout, the column groups and the card switch; move tables as their pages are touched. |
| 4 | P2 | REC-022 — Wire labels, errors and unsaved-change protection into the form kit | Have the one form kit link label, hint and error to the field, and offer leave-page protection as an option. |
| 5 | P2 | REC-023 — Error boundaries for every area, and a not-found page | One boundary per area and per workspace, and a not-found page with a way back. |
| 6 | P2 | REC-025 — Keyboard access for clickable elements | Turn them into buttons or links; add the lint rule. |
| 7 | P2 | REC-026 — Close the gaps in the design system: tokens, one formatter, one of each primitive, one wording list | Lint against raw sizes and colours; one date and number helper; one of each primitive; a short wording list for actions. |
| 8 | P3 | REC-024 — Shared empty, loading and error states | Three shared components and a rule that an unavailable source says so. |
| 9 | P3 | REC-067 — Show the age of the data on every return-on-investment and dashboard page | Check each page in a browser; add an "as of" line where missing. |

**7. Risks.**

- Restoring polish from history re-rounds corners — measure computed corner radius.
- A converted table that scrolls sideways — fit by merging columns, never by shrinking type.
- A confirm dialog that changes the order of a payroll action.

**8. Regression testing.**

- No file outside the shared component declares a dialog role; no browser confirm call remains.
- Measured: no sideways scroll at desktop or 375 pixels on converted pages; corner radius zero.
- The form-design ratchet stays at zero.
- Keyboard walk-through of each converted overlay.

**9. Acceptance criteria.**

- REC-019: No file outside the shared component declares a dialog role.
- REC-020: A search for the browser confirm call returns nothing.
- REC-021: New tables use the shell (lint rule); measured: no horizontal scroll at desktop or phone width on converted pages.
- REC-022: Every field built with the kit has a programmatic label and error link.
- REC-023: Each top-level area has a boundary; a wrong address shows the not-found page inside the shell.
- REC-025: The accessibility lint rule passes with no exemption.
- REC-026: The lint rules pass on changed files; one primitive of each kind remains.
- REC-024: Converted pages show the three states distinctly.
- REC-067: Every such page carries an "as of" time in Cairo local time.

**10. Execution order.** Number 10 of 14. Within the session, the steps run in the order of the table above — highest priority first.

**Copy-ready prompt**

```text
Phoenix follow-up session S09 — Interface standardization.

Read first, in docs/audits/phoenix-enterprise-audit/: the S09 record in PHOENIX_FOLLOW_UP_SESSIONS.md; the records of REC-019, REC-020, REC-021, REC-022, REC-023, REC-025, REC-026, REC-024, REC-067 in PHOENIX_60_PLUS_RECOMMENDATIONS.md; and the findings listed for S09 in PHOENIX_AUDIT_FIX_BACKLOG.md, section 3. PHOENIX_FEATURE_PRESERVATION_MATRIX.md is the checklist of what must still work.

Objective: Give the interface one of each building block, so that the locked look and accessible behaviour are met by construction.

Before changing anything: confirm each finding still holds on the current main. Drop any that is already fixed and say so. Check the prerequisites in the session record; where one is a decision of mine that I have not given, ask me as a multiple-choice question and carry on with the steps that do not depend on it.

Do, in this order:
1. REC-019 — One dialog component for every overlay. Done when: No file outside the shared component declares a dialog role.
2. REC-020 — Replace the browser's confirm box on destructive and money actions. Done when: A search for the browser confirm call returns nothing.
3. REC-021 — One table shell. Done when: New tables use the shell (lint rule); measured: no horizontal scroll at desktop or phone width on converted pages.
4. REC-022 — Wire labels, errors and unsaved-change protection into the form kit. Done when: Every field built with the kit has a programmatic label and error link.
5. REC-023 — Error boundaries for every area, and a not-found page. Done when: Each top-level area has a boundary; a wrong address shows the not-found page inside the shell.
6. REC-025 — Keyboard access for clickable elements. Done when: The accessibility lint rule passes with no exemption.
7. REC-026 — Close the gaps in the design system: tokens, one formatter, one of each primitive, one wording list. Done when: The lint rules pass on changed files; one primitive of each kind remains.
8. REC-024 — Shared empty, loading and error states. Done when: Converted pages show the three states distinctly.
9. REC-067 — Show the age of the data on every return-on-investment and dashboard page. Done when: Every such page carries an "as of" time in Cairo local time.

Limits:
- The fits-the-screen, square-edge, one-form and no-ellipsis rules are locked.
- Exports the owner exempted from the house identity stay exempt.
- Keep every existing function, address and access check. Widen no audience.
- Scope is: In: one dialog; the confirm dialog on destructive and money actions; one table shell; form-kit accessibility; error boundaries and a not-found page; shared states; keyboard access; tokens, formatters and single primitives; data-age lines. Out: any change to the look itself; any second form style.

Prove it: No file outside the shared component declares a dialog role; no browser confirm call remains. Measured: no sideways scroll at desktop or 375 pixels on converted pages; corner radius zero. The form-design ratchet stays at zero. Keyboard walk-through of each converted overlay.

Ship: one branch from origin/main in its own working folder; one pull request per slice, each complete with its tests and documentation; the pull request's checks are the verdict. Do not merge — I merge by number. Report what was done, what was dropped as already fixed, and what is waiting on me.
```

### S13 — Phone-width (web) experience

**Execution order:** 11 of 14 · **Wave:** 4 — Navigation and interface · **Estimated size:** 5 to 7 weeks

**1. Objective.** Make every page work at phone width in a browser, and stop a visit being lost to a bad connection.

**2. Related findings (3: P2 2 · P3 1).** F-CRM-005 (likely), F-UXS-016 (unverified), F-MKT-015 (likely).

**Recommendations carried out (4).** REC-070, REC-071, REC-072, REC-073.

**3. Scope.** In: measuring the 35 pages and fixing those that fail; the offline visit queue; stepping the two large forms; one width helper and a width check. Out: anything outside the web application.

**4. Files and modules.**

| Recommendation | Where the work is |
| --- | --- |
| REC-070 | The 35 pages. |
| REC-071 | `src/components/phoenix-crm/` outbox files. |
| REC-072 | The two forms. |
| REC-073 | `src/components/ui/`, one end-to-end spec. |

**5. Prerequisites.**

- A running interface and the per-role smoke from S12.
- An owner decision on the supported offline window.
- S09's table shell and card view.
- Recommendations from other sessions that these depend on: REC-081 (S12).

**6. Implementation work.**

| Step | Priority | Recommendation | What is done |
| --- | --- | --- | --- |
| 1 | P2 | REC-070 — Measure the 35 pages with no phone treatment, and fix the ones that fail | Measure each at 375 pixels wide; convert failures to the shared card view. |
| 2 | P2 | REC-071 — Harden the offline visit queue | Decide the supported offline window with the owner; persist the queue until sent; extend it to manager entries and place validations; show what is waiting. |
| 3 | P3 | REC-072 — Break the very large phone forms into steps | Measure first; then step them with the one form design's wizard, which the safety form's parent already uses. |
| 4 | P3 | REC-073 — One phone-width helper and a width check for new pages | One helper; an end-to-end check that fails when a new page scrolls sideways at 375 pixels. |

**7. Risks.**

- The 02:00 day rule for visits is locked — a queued visit must keep the day it was made.
- A queued entry sent twice on reconnect — sends must be idempotent.
- The representative's blind view and its four exceptions must not be widened by a phone layout.

**8. Regression testing.**

- Measured scroll width equals the viewport on all 35 pages at 375 pixels.
- An entry made offline is sent once on reconnect, with its original day.
- A phone-width walk-through of both forms with saved progress.

**9. Acceptance criteria.**

- REC-070: Measured scroll width equals the viewport on all 35 at 375 pixels.
- REC-071: An entry made offline is sent on reconnect after any delay within the agreed window.
- REC-072: Each form passes a phone-width walk-through with no sideways scroll and saved progress between steps.
- REC-073: The check runs on every listed page and fails on a deliberately broken one.

**10. Execution order.** Number 11 of 14. Within the session, the steps run in the order of the table above — highest priority first.

**Copy-ready prompt**

```text
Phoenix follow-up session S13 — Phone-width (web) experience.

Read first, in docs/audits/phoenix-enterprise-audit/: the S13 record in PHOENIX_FOLLOW_UP_SESSIONS.md; the records of REC-070, REC-071, REC-072, REC-073 in PHOENIX_60_PLUS_RECOMMENDATIONS.md; and the findings listed for S13 in PHOENIX_AUDIT_FIX_BACKLOG.md, section 3. PHOENIX_FEATURE_PRESERVATION_MATRIX.md is the checklist of what must still work.

Objective: Make every page work at phone width in a browser, and stop a visit being lost to a bad connection.

Before changing anything: confirm each finding still holds on the current main. Drop any that is already fixed and say so. Check the prerequisites in the session record; where one is a decision of mine that I have not given, ask me as a multiple-choice question and carry on with the steps that do not depend on it.

Do, in this order:
1. REC-070 — Measure the 35 pages with no phone treatment, and fix the ones that fail. Done when: Measured scroll width equals the viewport on all 35 at 375 pixels.
2. REC-071 — Harden the offline visit queue. Done when: An entry made offline is sent on reconnect after any delay within the agreed window.
3. REC-072 — Break the very large phone forms into steps. Done when: Each form passes a phone-width walk-through with no sideways scroll and saved progress between steps.
4. REC-073 — One phone-width helper and a width check for new pages. Done when: The check runs on every listed page and fails on a deliberately broken one.

Limits:
- Web application only.
- Do not change what a representative can see.
- Keep every existing function, address and access check. Widen no audience.
- Scope is: In: measuring the 35 pages and fixing those that fail; the offline visit queue; stepping the two large forms; one width helper and a width check. Out: anything outside the web application.

Prove it: Measured scroll width equals the viewport on all 35 pages at 375 pixels. An entry made offline is sent once on reconnect, with its original day. A phone-width walk-through of both forms with saved progress.

Ship: one branch from origin/main in its own working folder; one pull request per slice, each complete with its tests and documentation; the pull request's checks are the verdict. Do not merge — I merge by number. Report what was done, what was dropped as already fixed, and what is waiting on me.
```

### S10 — Performance optimization

**Execution order:** 12 of 14 · **Wave:** 5 — Performance, scalability and maintainability · **Estimated size:** 6 to 8 weeks, spread; the indexes are 3 to 5 days

**1. Objective.** Remove the measured causes of slow screens and protect the heavy reads.

**2. Related findings (16: P1 1 · P2 12 · P3 3).** F-DB-003, F-COM-006 (likely), F-CRM-002 (likely), F-CRM-006 (likely), F-CRM-010 (likely), F-CRM-012 (likely), F-DB-004, F-ENG-008 (likely), F-MKT-003, F-PLT-001, F-SAL-004, F-UXS-013, F-CRM-009, F-HR-020, F-SAL-011 (verified 19 Nov), F-PLT-014 (new 19 Nov).

**Recommendations carried out (6).** REC-042, REC-043, REC-044, REC-045, REC-046, REC-087.

**3. Scope.** In: indexes for the four hot tables; slow functions; calls in loops; caps and single-flight on heavy reads; server rendering where a page only shows data; a growth report for large tables. Out: partitioning or archiving before the growth report is read; any change to a figure.

**4. Files and modules.**

| Recommendation | Where the work is |
| --- | --- |
| REC-042 | Migrations; a few queries in `src/lib/phoenix-crm/` and `src/lib/sales/`. |
| REC-043 | The functions named in F-DB-004. |
| REC-044 | The files named in the findings. |
| REC-045 | `app/**`, `src/components/**`. |
| REC-046 | The five paths named. |
| REC-087 | A growth report; later, partitioning or archive tables. |

**5. Prerequisites.**

- The slow-query log and the scan counters read before and after.
- A bundle measurement per route before any rendering change.

**6. Implementation work.**

| Step | Priority | Recommendation | What is done |
| --- | --- | --- | --- |
| 1 | P1 | REC-042 — Index the four hottest tables for the way they are actually read | Read the slow-query log for the exact predicates, then add the matching indexes or rewrite the predicate that cannot use one; measure before and after. |
| 2 | P2 | REC-043 — Fix the database functions that run slow or hit their time limit | Take the worst by total time, read the plan, fix or pre-compute. |
| 3 | P2 | REC-044 — Remove database calls made one at a time inside loops | Batch the writes and reads; pass lists to one call. |
| 4 | P2 | REC-045 — Render on the server where a page only shows data, and lighten the client bundles | Measure bundle size per route; move read-only pages to server rendering; load heavy panels on demand. |
| 5 | P2 | REC-046 — Protect the heavy reads with caps and single-flight | One computation shared by concurrent callers; page-size caps; a cache and rate limit on the public count; stream the upload. |
| 6 | P3 | REC-087 — An archive rule for the large append-only tables | Measure growth per table for a quarter; then agree which tables move rows older than a set age to an archive that reports can still read. |

**7. Risks.**

- An index build on a large table locks writes unless built concurrently.
- A cached figure served after its source changed — tie every cache to the publish event from S06.
- Server rendering a page that relied on browser-only state.

**8. Regression testing.**

- Scan counters on the four tables fall by at least 90% over a comparable week.
- Each heavy read has a stated cap and a test for it.
- The named loop paths make a constant number of calls.
- Measured script size for the representative's start page before and after.

**9. Acceptance criteria.**

- REC-042: Full-scan counters on the four tables fall by at least 90% over a comparable week.
- REC-043: No function in the list exceeds its limit over a week.
- REC-044: The named paths make a constant number of calls regardless of row count.
- REC-045: Measured script size for the rep's start page falls by an agreed amount.
- REC-046: Each path has a stated cap and a test for it; the public count is served from cache.
- REC-087: A growth report exists and a decision is recorded per table.

**10. Execution order.** Number 12 of 14. Within the session, the steps run in the order of the table above — highest priority first.

**Copy-ready prompt**

```text
Phoenix follow-up session S10 — Performance optimization.

Read first, in docs/audits/phoenix-enterprise-audit/: the S10 record in PHOENIX_FOLLOW_UP_SESSIONS.md; the records of REC-042, REC-043, REC-044, REC-045, REC-046, REC-087 in PHOENIX_60_PLUS_RECOMMENDATIONS.md; and the findings listed for S10 in PHOENIX_AUDIT_FIX_BACKLOG.md, section 3. PHOENIX_FEATURE_PRESERVATION_MATRIX.md is the checklist of what must still work.

Objective: Remove the measured causes of slow screens and protect the heavy reads.

Before changing anything: confirm each finding still holds on the current main. Drop any that is already fixed and say so. Check the prerequisites in the session record; where one is a decision of mine that I have not given, ask me as a multiple-choice question and carry on with the steps that do not depend on it.

Do, in this order:
1. REC-042 — Index the four hottest tables for the way they are actually read. Done when: Full-scan counters on the four tables fall by at least 90% over a comparable week.
2. REC-043 — Fix the database functions that run slow or hit their time limit. Done when: No function in the list exceeds its limit over a week.
3. REC-044 — Remove database calls made one at a time inside loops. Done when: The named paths make a constant number of calls regardless of row count.
4. REC-045 — Render on the server where a page only shows data, and lighten the client bundles. Done when: Measured script size for the rep's start page falls by an agreed amount.
5. REC-046 — Protect the heavy reads with caps and single-flight. Done when: Each path has a stated cap and a test for it; the public count is served from cache.
6. REC-087 — An archive rule for the large append-only tables. Done when: A growth report exists and a decision is recorded per table.

Limits:
- Never run a local production build or typecheck to measure — read CI and production figures.
- Keep every existing function, address and access check. Widen no audience.
- Scope is: In: indexes for the four hot tables; slow functions; calls in loops; caps and single-flight on heavy reads; server rendering where a page only shows data; a growth report for large tables. Out: partitioning or archiving before the growth report is read; any change to a figure.

Prove it: Scan counters on the four tables fall by at least 90% over a comparable week. Each heavy read has a stated cap and a test for it. The named loop paths make a constant number of calls. Measured script size for the representative's start page before and after.

Ship: one branch from origin/main in its own working folder; one pull request per slice, each complete with its tests and documentation; the pull request's checks are the verdict. Do not merge — I merge by number. Report what was done, what was dropped as already fixed, and what is waiting on me.
```

### S11 — Technical debt — file splits, layering, dead code

**Execution order:** 13 of 14 · **Wave:** 5 — Performance, scalability and maintainability · **Estimated size:** 12 to 16 weeks, in slices of 2 to 4 days

**1. Objective.** Pay down structural debt — layering, file size, duplicate helpers and superseded code — without changing behaviour.

**2. Related findings (35: P1 3 · P2 19 · P3 13).** F-ENG-001, F-MKT-008, F-RCT-001, F-COM-009, F-COM-011, F-CRM-001, F-CRM-004, F-ENG-002, F-ENG-003, F-ENG-007, F-HR-007, F-HR-008, F-HR-009, F-HR-017, F-PAY-006 (likely), F-PAY-009, F-PAY-010 (likely), F-PAY-012, F-RCT-002, F-RCT-006 (likely), F-SAL-007, F-SAL-008, F-COM-018 (verified 19 Nov, partly fixed #557), F-CRM-003, F-CRM-013, F-CRM-014, F-CRM-015 (refuted 19 Nov), F-ENG-006, F-ENG-013, F-HR-016, F-HR-018, F-HR-023, F-NAV-019, F-PLT-010, F-RCT-014 (likely).

**Recommendations carried out (9).** REC-004, REC-001, REC-002, REC-003, REC-006, REC-011, REC-062, REC-064, REC-068.

**3. Scope.** In: the two layering rules; one owner folder per shared record, leave first; splitting the largest files; decision-record retirements; one comment store; shared helpers; type and hook debt; exports on the workbook kit. Out: any behaviour change; anything without a behaviour test in place first; any retirement without the owner's recorded decision.

**4. Files and modules.**

| Recommendation | Where the work is |
| --- | --- |
| REC-004 | The 28 files; their tests. |
| REC-001 | `app/**` (34 files), the owning folders under `src/lib/`, one new contract test. |
| REC-002 | 15 files, one lint rule. |
| REC-003 | `src/lib/vacation/` and its ~40 readers first; a per-table ownership test. |
| REC-006 | The files named in DR-01 to DR-11. |
| REC-011 | The six stores named in F-COM-011. |
| REC-062 | The copies named in the findings. |
| REC-064 | `src/lib/phoenix-crm/`, `src/lib/crm/`. |
| REC-068 | `src/lib/export/`, the 44 builders. |

**5. Prerequisites.**

- S12's behaviour tests for the path being split — no split without them.
- Owner decisions on DR-01 to DR-11, one at a time.
- Owner confirmation of the money rounding rule before the three conventions are merged.
- Recommendations from other sessions that these depend on: REC-078 (S12).

**6. Implementation work.**

| Step | Priority | Recommendation | What is done |
| --- | --- | --- | --- |
| 1 | P1 | REC-004 — Split the largest files, one at a time, behind tests that prove unchanged behaviour | Split by responsibility (state changes, money rules, reads, exports, notifications), money and approval files first. Each split is its own change with behaviour tests written before the move. |
| 2 | P2 | REC-001 — Make it a tested rule that pages and route files never open the database themselves | Move the 39 call sites into functions of the owning domain folder, then add a test that fails when a file under `app/` imports the database client. |
| 3 | P2 | REC-002 — Stop domain code importing from the component layer | Move the shared constants and types those 15 files need into the domain or a neutral folder; add a lint rule forbidding the import direction. |
| 4 | P2 | REC-003 — Give each business area one owner folder, and let other areas read it only through that folder's functions | For leave first, then employees, plans and customers: publish a small set of read functions from the owner folder, move the readers to them, and forbid direct table reads outside the owner by test. |
| 5 | P2 | REC-006 — Retire superseded layers only through recorded decisions | For each candidate: log calls for one monthly cycle, put the result to the owner as a decision record, then remove or keep. Nothing is removed on a reading of the code alone. |
| 6 | P2 | REC-011 — One comment-and-thread store | Introduce one conversation service keyed by record type and id; move the stores one at a time, keeping their history. |
| 7 | P2 | REC-062 — One helper each for the employee id, the working day, the Cairo date and money rounding | One exported helper each; replace the copies; a test forbids new private copies. The rounding rule itself is confirmed by the owner before the copies are merged. |
| 8 | P2 | REC-064 — Pay down the type and hook-warning debt where it is concentrated | Type the CRM boundary objects; resolve or justify each suppression. |
| 9 | P2 | REC-068 — Build every export on the one workbook kit | Move exports to the kit as they are touched. The exports the owner exempted from the house identity stay exempt. |

**7. Risks.**

- A split that changes behaviour in a money file — behaviour tests green before and after, same commit range.
- Merging rounding conventions changes amounts at half-piastre boundaries.
- Removing a "dead" path that an outside caller still uses — log calls for a full monthly cycle first.

**8. Regression testing.**

- Behaviour tests green before and after every split.
- The layering lint rules and the no-private-copy test pass with no exemption.
- A status added in the leave owner folder changes every reader (test).
- A sample of payslips recomputed before and after the rounding change, differences listed.

**9. Acceptance criteria.**

- REC-004: No file over 1,500 lines in the money and approval paths; every split merged with its behaviour tests green before and after.
- REC-001: The new test is green with zero exemptions, and fails when one direct call is put back.
- REC-002: The lint rule passes with no exemption.
- REC-003: Outside the owner folder, no file names the leave table; a status added in one place changes every reader.
- REC-006: Every record DR-01 to DR-11 is marked kept or retired with the owner's decision and date.
- REC-011: New record types need no new table; the unread count is computed by one function.
- REC-062: One definition of each; a search finds no private copy.
- REC-064: The count falls to an agreed number and a lint rule holds it.
- REC-068: New exports use the kit (lint rule).

**10. Execution order.** Number 13 of 14. Within the session, the steps run in the order of the table above — highest priority first.

**Copy-ready prompt**

```text
Phoenix follow-up session S11 — Technical debt — file splits, layering, dead code.

Read first, in docs/audits/phoenix-enterprise-audit/: the S11 record in PHOENIX_FOLLOW_UP_SESSIONS.md; the records of REC-004, REC-001, REC-002, REC-003, REC-006, REC-011, REC-062, REC-064, REC-068 in PHOENIX_60_PLUS_RECOMMENDATIONS.md; and the findings listed for S11 in PHOENIX_AUDIT_FIX_BACKLOG.md, section 3. PHOENIX_FEATURE_PRESERVATION_MATRIX.md is the checklist of what must still work.

Objective: Pay down structural debt — layering, file size, duplicate helpers and superseded code — without changing behaviour.

Before changing anything: confirm each finding still holds on the current main. Drop any that is already fixed and say so. Check the prerequisites in the session record; where one is a decision of mine that I have not given, ask me as a multiple-choice question and carry on with the steps that do not depend on it.

Do, in this order:
1. REC-004 — Split the largest files, one at a time, behind tests that prove unchanged behaviour. Done when: No file over 1,500 lines in the money and approval paths; every split merged with its behaviour tests green before and after.
2. REC-001 — Make it a tested rule that pages and route files never open the database themselves. Done when: The new test is green with zero exemptions, and fails when one direct call is put back.
3. REC-002 — Stop domain code importing from the component layer. Done when: The lint rule passes with no exemption.
4. REC-003 — Give each business area one owner folder, and let other areas read it only through that folder's functions. Done when: Outside the owner folder, no file names the leave table; a status added in one place changes every reader.
5. REC-006 — Retire superseded layers only through recorded decisions. Done when: Every record DR-01 to DR-11 is marked kept or retired with the owner's decision and date.
6. REC-011 — One comment-and-thread store. Done when: New record types need no new table; the unread count is computed by one function.
7. REC-062 — One helper each for the employee id, the working day, the Cairo date and money rounding. Done when: One definition of each; a search finds no private copy.
8. REC-064 — Pay down the type and hook-warning debt where it is concentrated. Done when: The count falls to an agreed number and a lint rule holds it.
9. REC-068 — Build every export on the one workbook kit. Done when: New exports use the kit (lint rule).

Limits:
- Never delete a document, sheet or snapshot.
- Do not edit the four protected files.
- One slice, one pull request; never a sweep across unrelated modules.
- Keep every existing function, address and access check. Widen no audience.
- Scope is: In: the two layering rules; one owner folder per shared record, leave first; splitting the largest files; decision-record retirements; one comment store; shared helpers; type and hook debt; exports on the workbook kit. Out: any behaviour change; anything without a behaviour test in place first; any retirement without the owner's recorded decision.

Prove it: Behaviour tests green before and after every split. The layering lint rules and the no-private-copy test pass with no exemption. A status added in the leave owner folder changes every reader (test). A sample of payslips recomputed before and after the rounding change, differences listed.

Ship: one branch from origin/main in its own working folder; one pull request per slice, each complete with its tests and documentation; the pull request's checks are the verdict. Do not merge — I merge by number. Report what was done, what was dropped as already fixed, and what is waiting on me.
```

### S14 — Operations, observability and housekeeping

**Execution order:** 14 of 14 · **Wave:** 5 — Performance, scalability and maintainability · **Estimated size:** 3 to 4 weeks

**1. Objective.** Make gaps and outages visible the next morning, and make the system readable by someone new.

**2. Related findings (12: P2 2 · P3 10).** F-ENG-014, F-HR-022 (verified 19 Nov), F-COM-013, F-CRM-011, F-ENG-017, F-ENG-018, F-HR-014, F-HR-015, F-HR-019, F-MKT-013 (unverified), F-SAL-012, F-PLT-015 (new 19 Nov).

**Recommendations carried out (4).** REC-076, REC-082, REC-085, REC-086.

**3. Scope.** In: the nightly hand-off reconciliation report; the not-deployed alert; the punch-feed outage alarm; documentation by module and a script index. Out: any automatic repair — the report is read-only.

**4. Files and modules.**

| Recommendation | Where the work is |
| --- | --- |
| REC-076 | One scheduled read-only job; one Needs You source. |
| REC-082 | One scheduled check of the health endpoint's revision. |
| REC-085 | The local agent, its ingest route, the daily deduction job. |
| REC-086 | `docs/`, `scripts/`. |

**5. Prerequisites.**

- S05's hand-off records make the reconciliation exact; before then it reads the tables directly.
- The punch-feed set-up confirmed on site.

**6. Implementation work.**

| Step | Priority | Recommendation | What is done |
| --- | --- | --- | --- |
| 1 | P2 | REC-076 — A nightly reconciliation of the hand-offs between modules | One nightly read-only report: joiners with no account, leavers with a live mailbox or device, approved claims in no run, completed resignations with an active employee, holds with no ledger row. |
| 2 | P2 | REC-082 — Report a failed production build without making it a gate again | Keep the decision. Add a cheap alert when a `main` commit's deploy has not become the serving revision within a set time. |
| 3 | P2 | REC-085 — Make the attendance punch feed survive the loss of one machine | Confirm the set-up; add a "no punches received" alarm that holds deduction candidates for the affected days; rotate the token on a schedule. |
| 4 | P3 | REC-086 — Organise the documentation and scripts by reader | One page per module (what it does, its rules, its tables, its jobs) generated from the module rule files; a script index; fix the stale statements. |

**7. Risks.**

- An alarm that fires every night is ignored — tune on a week of data before switching it on.
- Holding deduction candidates during a feed outage changes what Finance sees — state it on the deductions screen.

**8. Regression testing.**

- Each seeded gap appears in the report; clean data gives an empty report.
- A commit that fails to deploy raises one alert.
- A simulated feed outage raises the alarm and produces no deduction candidate.

**9. Acceptance criteria.**

- REC-076: The report lists each seeded gap in a test and is empty on clean data.
- REC-082: A commit that fails to deploy raises one alert.
- REC-085: A simulated outage raises the alarm and produces no deduction candidate.
- REC-086: Every module in the inventory has a page; every script is listed with one line.

**10. Execution order.** Number 14 of 14. Within the session, the steps run in the order of the table above — highest priority first.

**Copy-ready prompt**

```text
Phoenix follow-up session S14 — Operations, observability and housekeeping.

Read first, in docs/audits/phoenix-enterprise-audit/: the S14 record in PHOENIX_FOLLOW_UP_SESSIONS.md; the records of REC-076, REC-082, REC-085, REC-086 in PHOENIX_60_PLUS_RECOMMENDATIONS.md; and the findings listed for S14 in PHOENIX_AUDIT_FIX_BACKLOG.md, section 3. PHOENIX_FEATURE_PRESERVATION_MATRIX.md is the checklist of what must still work.

Objective: Make gaps and outages visible the next morning, and make the system readable by someone new.

Before changing anything: confirm each finding still holds on the current main. Drop any that is already fixed and say so. Check the prerequisites in the session record; where one is a decision of mine that I have not given, ask me as a multiple-choice question and carry on with the steps that do not depend on it.

Do, in this order:
1. REC-076 — A nightly reconciliation of the hand-offs between modules. Done when: The report lists each seeded gap in a test and is empty on clean data.
2. REC-082 — Report a failed production build without making it a gate again. Done when: A commit that fails to deploy raises one alert.
3. REC-085 — Make the attendance punch feed survive the loss of one machine. Done when: A simulated outage raises the alarm and produces no deduction candidate.
4. REC-086 — Organise the documentation and scripts by reader. Done when: Every module in the inventory has a page; every script is listed with one line.

Limits:
- The drain alarm is never email.
- No new email without asking who receives it.
- Keep every existing function, address and access check. Widen no audience.
- Scope is: In: the nightly hand-off reconciliation report; the not-deployed alert; the punch-feed outage alarm; documentation by module and a script index. Out: any automatic repair — the report is read-only.

Prove it: Each seeded gap appears in the report; clean data gives an empty report. A commit that fails to deploy raises one alert. A simulated feed outage raises the alarm and produces no deduction candidate.

Ship: one branch from origin/main in its own working folder; one pull request per slice, each complete with its tests and documentation; the pull request's checks are the verdict. Do not merge — I merge by number. Report what was done, what was dropped as already fixed, and what is waiting on me.
```

## 3. What the sessions do not cover

- **Decisions that are the owner's alone.** The recovery option (REC-036), the plan store (DR-02), the
  retirement records DR-01 to DR-11, the money rounding rule, the late-expense rule, the offline window,
  who may message whom, who owns safety reports, and retention periods. Each session asks for its own.
- **Anything not audited.** The limits of this audit are listed in `PHOENIX_AUDIT_PROGRESS.md`; the
  findings marked UNVERIFIED start with a measurement, not a change.
- **The positive record F-UXS-018** needs no session.
