---
paths:
  - "src/lib/employees/change-history*.ts"
  - "src/components/employees/employee-change-history-card.tsx"
  - "app/api/employees/*/change-history/**"
  - "tests/{employee-change-history,employee-and-deduction-history}*"
  - "supabase/migrations/*change_log*"
---

# Module memory — Employees — the change history: the two logs and the panel that reads them

**Scope:** The employee record's and the salary's append-only change logs, the views that name who changed what and how it arrived, and the Employee Master's Change History panel.

Loaded because this session opened a file of this module (or the module-memory hook matched the work). **It binds exactly like AGENTS.md.** A rule or fact learned here goes into **Rules** below, in the same PR as the work; if a rule changed, EDIT its line — never add a second one that contradicts it. How it all works — the 1,200-byte bullet limit, the first-bold-span rule, the notes and the fold: `docs/module-memory.md`.

<!-- module-memory:rules:begin — hand-written; add this module's rules here -->
## Rules

Moved out of `employees` on 19 Nov 2026 so its pointer stays under the margin. The rule that every database write names the signed-in person for these logs stays in `employees`, because it binds every write.

- 🔒 **Every change to an employee record is kept by a database trigger since 2026-11-13** (`public.employee_change_log`, `20261113151738`): which columns changed, before and after, who (the `x-phoenix-actor-*` headers `upsertEmployee` already sends; none = `unattributed`). Salary figures and personal identifiers are named in `masked_fields` and never stored — since `20261114020715` that includes the address parts, birth place, the Kaab Elamaal issuer/date/refund and the CV and photo paths, and since `20261114024807` `exit_reason` and `bank_name`; the view turns a login-only actor into a name through `app_auth_users`, never by reading the login id as an hr id. Append-only by `ENABLE ALWAYS` refusal trigger (the salary log's since `20261119072427`), service role only; read it through `v_employee_change_log`, never write it from code. Since `20261119035258` it and `employee_salary_change_log` record how a write arrived: `write_channel` (`api`/`database_job`/`direct_sql`), `write_db_user`, `write_application`, `write_api_role`, `write_api_path` — never a header value; NULL = before 19 Nov. Pinned by `tests/employee-and-deduction-history.test.ts`.
- 🔒 **THE PANEL'S CHANGE HISTORY: THE DIRECTORY'S DOOR, AND NO PAY (NOT EVEN THAT IT MOVED) WHERE THE MASTER HIDES PAY** (owner, 19 Nov 2026: "Build the screen"). `GET /api/employees/:hrId/change-history`: signed in, `employees` read, then `canSeeEmployee`. `changeHistoryIncludesMoney` follows `isSalaryRedactedForViewer` and shuts HR Advisory outright; without pay the salary log is never read and pay fields leave the record log. A masked field reads "Changed, value not kept"; ids leave as names. Read-only. `src/lib/employees/change-history*.ts`, card `employee-change-history-card.tsx`. Pinned by `tests/employee-change-history.test.ts`.
- 🔒 **A SCHEDULED JOB'S CHANGE IS LOGGED UNDER THE JOB'S NAME, NEVER "NO PERSON RECORDED"** (owner, 19 Nov 2026: "Name scheduled jobs"; `20261119132416`). `assertCronAuthorized` remembers the name each route gives it (`rememberRequestJob`, first name kept, only on its two admitting paths); that request's `/rest/v1` writes send `x-phoenix-actor-job`; both logs store `actor_job` with `actor_source` 'job'. A person always wins — app and trigger both drop the job when a person header is set. The panel reads "Scheduled job: <name>": a morning job by its `daily-jobs.ts` name, the fan-out as "Morning jobs", others as the route in words. A new scheduled route that skips the shared guard is logged unattributed. Pinned by both history tests and the real-Next probe.
- **A changed value is read as Before and After, with the changed words marked** (25 Dec 2026, item 218; `src/lib/text/word-diff.ts`, our own code, no library). Two values with no word in common are shown unmarked. Pinned by `tests/names-and-word-diff.test.ts`.

<!-- module-memory:rules:end -->

**Memory notes (0):** none filed under this module yet.
