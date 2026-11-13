# Engineering, tests, CI and technical debt — cluster record (prefix ENG)

Audited 13 November 2026 against `origin/main` at `10e3a1486a6d7422940c555ad0ef7d1c05f6a118`.
Every count below was produced by a search of the repository at that commit; none was taken from a
document. Nothing was built, typechecked or run — see section 9.

## 1. Cluster summary

This cluster is not a product module. It is the machinery every module stands on: the code layout,
the compiler and lint settings, the test suite, the continuous-integration pipeline, the scripts and
the documentation.

| Measure | Count |
| --- | --- |
| TypeScript lines in `src` + `app` | 1,568,348 |
| Pages outside `app/dev` | 516 |
| API route handlers | 1,256 |
| Domain folders and files in `src/lib` | 149 |
| Component folders | 85 |
| Unit and integration test files | 2,853 (2,856 imports in the runner) |
| End-to-end specs | 23, plus a synthetic-journeys suite |
| Migration files | 1,194, plus 63 loose `.sql` files directly under `supabase/` |
| GitHub workflows | 24 |
| Entries in `scripts/` · package scripts | 299 · 138 |
| Documentation files in `docs/` | 232 |
| Runtime dependencies · dev dependencies | 47 · 20 |

**Overall condition.** The discipline is unusually strong for a system built this fast: `strict`
TypeScript, zero `@ts-ignore` or `@ts-expect-error`, five TODO markers in 1.5 million lines, a test
file for almost every change, and a release gate that refuses to serve a commit whose checks did not
pass. The weakness is structural, not careless: the code base has grown by addition. Twenty-eight
files exceed 3,000 lines, eleven `service.ts` files exceed 2,000, almost every interactive screen is
a client component, input validation is hand-written in each handler, and three quarters of the
tests assert on the text of the source rather than on behaviour. Each of those makes the next
change slower and riskier than it needs to be.

## 2. Module records

### ENG-01 — Code layout and layering

- **Location:** `app/` (routes), `src/lib/<domain>/` (business logic), `src/components/` (screens),
  `src/config/` (settings, navigation), `lib/utils.ts` (one stray file at the root).
- **Purpose:** the "domain-first" rule in `CLAUDE.md` — pages and handlers call domain services and
  never re-implement business rules.
- **State:** the rule holds almost everywhere. Only 34 files under `app/` call the
  database client directly (39 call sites, against 2,632 in `src`). Fifteen domain files import from
  the component layer, which is the wrong direction.
- **Problems:** F-ENG-001, F-ENG-002, F-ENG-003, F-ENG-013. **Audit status:** Audited (static).

### ENG-02 — Type safety and lint

- **Location:** `tsconfig.json`, `eslint.config.mjs`.
- **State:** `strict: true`; 178 uses of `any` (170 in `src`, 8 in `app`), concentrated in the two
  CRM domains (46 in `src/lib/crm`, 31 in `src/lib/phoenix-crm`); 180 `eslint-disable` comments, of
  which 47 silence `react-hooks/set-state-in-effect`, 44 `no-explicit-any`, 42
  `react-hooks/exhaustive-deps` and 38 `no-img-element`; 49 `console.log`.
- **Problems:** F-ENG-006, F-ENG-007. **Audit status:** Audited (static).

### ENG-03 — Input validation and error handling

- **Location:** every `route.ts`; `src/lib/http/api-errors.ts`.
- **State:** `zod` is declared as a runtime dependency and imported nowhere in `src` or `app`.
  Request bodies are cast (`(await request.json()) as {…}`) and checked by hand. Errors are mapped
  to status codes by matching the start of the message text (`"Forbidden:"`, the word
  "authentication") in a helper repeated per route file.
- **Problems:** F-ENG-004, F-ENG-005. **Audit status:** Partial — the pattern was read in a sample
  of handlers and confirmed by the repository-wide import count, not handler by handler.

### ENG-04 — Rendering model and feedback states

- **Location:** `app/**/loading.tsx`, `error.tsx`; `src/components/`.
- **State:** 888 of 1,054 component files are client components; 13 of 731 files under `app`.
  `next/dynamic` appears in 26 files. 192 `loading.tsx`, 11 error boundaries (one of them
  `global-error.tsx`), no `not-found.tsx` anywhere.
- **Problems:** F-ENG-008, F-ENG-009. **Audit status:** Audited (static); bundle sizes not measured.

### ENG-05 — Test suite

- **Location:** `tests/`, `tests/run-tests.ts`, `tests/e2e/`, `tests/synthetic/`.
- **State:** a hand-rolled runner — every test file exports a function that `run-tests.ts` imports
  and calls; there is no discovery, so an unregistered file never runs (a wiring test guards this).
  Of 2,853 files, 2,081 read repository source as text, 2,236 import application code, 1,546 do
  both, and 58 mention a database client. CI runs the suite in two parts of about 3.3 minutes each.
- **Problems:** F-ENG-010, F-ENG-011, F-ENG-012. **Audit status:** Partial — counted and sampled,
  not run.

### ENG-06 — Continuous integration and release

- **Location:** `.github/workflows/` (24 files), `ci.yml` (1,349 lines).
- **State:** jobs `validate`, `static`, `unit` (two parts), `checks`, `release-gate`, `full-e2e`.
  The two required checks are `validate` and `checks`. A merge to `main` deploys; the new container
  stays un-ready until `release-gate` records the checks as passed for that commit. The production
  build is deliberately outside the gate.
- **Problems:** F-ENG-014, F-ENG-015. **Audit status:** Audited (read); no run was triggered.

### ENG-07 — Migrations and schema management

- **Location:** `supabase/migrations/` (1,194 files), `supabase/*.sql` (63 loose files).
- **State:** migrations are applied by hand through the database tooling, never by a deploy; the
  ledger holds 1,549 rows against 1,194 files (see F-DB-010 in `database.md`).
- **Problems:** F-ENG-016, F-DB-010. **Audit status:** Partial — counted; individual migrations not
  read.

### ENG-08 — Scripts, tooling and documentation

- **Location:** `scripts/` (299 entries), `package.json` (138 scripts), `docs/` (232 files).
- **State:** a large operational toolbox with no index; documentation is extensive and current but
  organised by incident and by date rather than by reader.
- **Problems:** F-ENG-017, F-ENG-018. **Audit status:** Partial — counted and sampled.

### ENG-09 — External-call hygiene

- **Location:** every `src/lib` file that calls an outside service.
- **State:** 52 domain files make an outbound HTTP call; 48 carry a timeout or abort signal, four do
  not.
- **Problems:** F-ENG-019. **Audit status:** Audited (static).

## 3. Feature list

This cluster has no user-facing features. The system-level capabilities it provides, all of which
must survive any restructuring:

| Capability | Module | Who relies on it | Where | Notes |
| --- | --- | --- | --- | --- |
| Required checks on every pull request | ENG-06 | everyone | `ci.yml` `validate`, `checks` | the merge verdict |
| Release gate — a commit serves only after its checks passed | ENG-06 | every employee | `ci.yml` `release-gate`, `/api/readyz` | fails by not shipping |
| Contract gates before a push | ENG-06 | developers | `scripts/check-contracts.mjs` | about 8 seconds |
| Test-wiring guard | ENG-05 | developers | `tests/test-wiring-complete.test.ts` | an unregistered test fails CI |
| Hang watch on the sharded runner | ENG-05 | developers | `docs/testing.md` | names the stuck test |
| End-to-end and synthetic journeys | ENG-05 | operations | `tests/e2e`, `synthetic-journeys.yml` | scheduled, not per-PR |
| Drift checks (deploy, migrations, secrets, staging HR, origin certificate) | ENG-06 | operations | five workflows | scheduled |
| Weekly code scanning and a security scan | ENG-06 | operations | `codeql-weekly.yml`, `security-scan.yml` | |
| Urgent deploy route | ENG-06 | owner only | `urgent-deploy.yml` | one named phrase arms it |
| Emergency host and fallback image | ENG-06 | operations | `emergency-host.yml`, `fallback-image.yml` | continuity |
| Staging migration workflow | ENG-07 | developers | `staging-migrate.yml` | |
| Module memory build and fold | ENG-08 | developers | `scripts/module-memory/` | generated blocks |
| Development-only preview pages | ENG-01 | developers | `app/dev/*` (3 pages) | each returns not-found in production |

## 4. Findings

### F-ENG-001 — High — Architecture — VERIFIED — the largest files are too large to change safely

- **Files:** `src/lib/marketing-requests/service.ts` (10,785 lines), `src/lib/direct-orders/service.ts`
  (9,200), `src/lib/outstation/service.ts` (7,842), `src/lib/vacation/service.ts` (7,592),
  `src/components/recruitment/recruitment-workspace.tsx` (6,457), `src/config/system-navigation.ts`
  (5,904).
- **Description:** 28 files are 3,000 lines or longer, 38 are 2,000–2,999 and 178 are 1,000–1,999.
  Eleven files named `service.ts` exceed 2,000 lines.
- **Evidence:** line counts at the baseline commit.
- **Root cause:** each new rule was added to the file that already held the workflow; nothing forces
  a split.
- **Business impact:** a change to one rule in a 10,000-line file cannot be reviewed against the
  rest of it; two sessions editing the same file collide; a reader cannot find which function owns a
  rule. This is where regressions come from in a system changed about 46 times a day.
- **Recommended fix:** split by responsibility, one file at a time, behind the existing exports
  (reads · state transitions · notifications · exports · permissions), with no behaviour change and
  the existing tests left green. Start with the two largest.
- **Possible side effects:** source-text tests that name a file path or a line of code will fail
  when the code moves (F-ENG-010) — they must be moved with it, never deleted.
- **Complexity:** High. **Acceptance:** no file in `src/lib` over 2,500 lines; every public export
  unchanged; suite green without loosening an assertion. **Regression tests:** the existing suite,
  plus one import-surface test per split service.

### F-ENG-002 — Medium — Architecture — VERIFIED — fifteen domain files import from the component layer

- **Files:** `src/lib/action-center/service.ts`, `approval-history-outcome.ts`, `decided-for-me.ts`;
  `src/lib/approvals-hub/service.ts`; `src/lib/coaching/analytics-options.ts`;
  `src/lib/direct-orders/service.ts`; `src/lib/early-birds/decisions.ts`, `notify.ts`;
  `src/lib/employee-portal/native-module-directory.ts`; `src/lib/hiring-documents/file-source-badge.ts`;
  `src/lib/market-awareness/badge.ts`; `src/lib/marketing-requests/service.ts`;
  `src/lib/navigation/module-catalog.ts`; `src/lib/needs-you/sources.ts`;
  `src/lib/recruitment/page-reads.ts`.
- **Description:** business logic depends on screen code. Whatever these files pull in (types,
  labels, tone maps) lives on the wrong side of the boundary.
- **Business impact:** a server-only service can drag client code into a server bundle, and a
  visual change can break a business rule.
- **Recommended fix:** move the shared types and label maps into the domain folder (or
  `src/lib/shared/`), import them from both sides, then add a lint rule that forbids
  `@/components` imports under `src/lib`.
- **Complexity:** Low. **Acceptance:** zero such imports; the lint rule fails on a new one.

### F-ENG-003 — Medium — Architecture — VERIFIED — 34 route and page files reach the database directly

- **Files:** by folder — `app/api/admin` 6, `app/api/sales` 4, `app/api/notifications` 3,
  `app/api/share` 2, `app/api/employees` 2, `app/api/approvals-hub` 2, and one each in
  `app/employee-portals/probation`, `app/api/vacations`, `app/api/vacation`, `app/api/report-it`,
  `app/api/readyz`, `app/api/probation`, `app/api/mcp-source`, `app/api/marketing`,
  `app/api/imports`, `app/api/hiring-pack`, `app/api/errors`, `app/api/dev-auth`,
  `app/api/attendance`, `app/(admin)/attendance`, `app/(admin)/admin`.
- **Description:** these bypass the domain layer the two-rule standard in `CLAUDE.md` requires.
  `app/api/report-it/submit/route.ts:47-65` is one example — the submitter lookup is written in the
  handler.
- **Business impact:** small today (34 files, 39 call sites), but each one is a rule living where nobody
  looks for it.
- **Recommended fix:** move each query into its domain service; add a contract gate that fails on
  `getSupabaseAdmin(` under `app/`, with `readyz` as the one named exception.
- **Complexity:** Low.

### F-ENG-004 — High — Reliability / Security — VERIFIED — no schema validation at the API boundary

- **Files:** `package.json:196` (`zod` declared); zero imports in `src` or `app`.
- **Description:** every handler casts the request body to a type and checks fields by hand, or
  passes it to a domain function that checks what it remembers to check. There is no shared,
  declarative statement of what each of the 1,256 endpoints accepts.
- **Evidence:** repository-wide import search; `app/api/report-it/submit/route.ts:38-41` casts
  `payload` to an object and forwards it.
- **Business impact:** an unexpected field type reaches the database or a calculation; the failure
  is a 500 or a silently wrong row rather than a clear 400. The comment block at
  `app/api/report-it/submit/route.ts:48-55` records exactly this class of silent failure reaching
  production code.
- **Recommended fix:** adopt the dependency already installed. Define one schema per request body
  beside its domain function, parse at the top of the handler, return a uniform 400 with the field
  name. Start with every handler that writes money, leave, payroll or an employee record.
- **Possible side effects:** a client that today sends a loosely-shaped body will start receiving
  400 — roll out behind logging-only mode first.
- **Complexity:** High (volume, not difficulty). **Acceptance:** every mutating handler parses its
  body through a schema; a contract gate fails on `await request.json()) as` in a mutating handler.

### F-ENG-005 — Medium — Code quality — VERIFIED — status codes are chosen by matching error-message text

- **Files:** `app/api/report-it/submit/route.ts:19-28` (the pattern, repeated per route file).
- **Description:** a 403 is returned when the message starts with `"Forbidden:"`, a 401 when it
  contains the word "authentication", otherwise 400. Rewording a message changes the status code,
  and a genuine server fault is reported as a client error.
- **Recommended fix:** typed error classes (`ForbiddenError`, `AuthenticationError`,
  `ValidationError`, `NotFoundError`) thrown by the domain layer and one shared
  `toErrorResponse()` in `src/lib/http/`; unknown errors become 500 and are reported.
- **Complexity:** Medium. **Acceptance:** one helper; no per-file `isForbidden`.

### F-ENG-006 — Low — Code quality — VERIFIED — `any` is concentrated in the two CRM domains

- **Files:** `src/lib/crm` (46 uses), `src/lib/phoenix-crm` (31), `src/lib/recruitment` (11),
  `src/lib/sales` (9), `src/lib/outstation` (6).
- **Description:** 178 uses in all — low for the size — but 77 sit in the code that computes visits,
  coverage and KPIs, where a wrong shape becomes a wrong figure on a manager's board.
- **Recommended fix:** generate database row types once (`generate_typescript_types`) and replace
  the casts in the CRM read paths first.
- **Complexity:** Medium.

### F-ENG-007 — Medium — Code quality — VERIFIED — 89 suppressed React-hook warnings

- **Files:** 47 `react-hooks/set-state-in-effect` and 42 `react-hooks/exhaustive-deps`
  suppressions across `src/components`.
- **Description:** each one is a place where a screen sets state from an effect or reads a stale
  value on purpose. Some are correct; together they are the usual source of "the screen showed the
  old number until I refreshed".
- **Recommended fix:** review them screen by screen; replace state-from-effect with derived values
  or a keyed remount; keep only the suppressions that carry a written reason.
- **Complexity:** Medium. **Confidence note:** the count is VERIFIED; that any individual
  suppression hides a defect is UNVERIFIED.

### F-ENG-008 — Medium — Performance — LIKELY — nearly every component is a client component

- **Files:** 888 of 1,054 files under `src/components` open with the client directive;
  `next/dynamic` is used in only 26 files.
- **Description:** the server renders the page shell, then ships the whole interactive tree. Very
  large client files (`recruitment-workspace.tsx` 6,457 lines) are loaded whole.
- **What would confirm it:** a bundle analysis of the production build and a timing read on a
  mid-range phone — neither was run (section 9).
- **Business impact:** slower first load for field staff on mobile data.
- **Recommended fix:** measure first; then split the heaviest workspaces by tab with dynamic
  imports and move read-only tables to server components.
- **Complexity:** Medium.

### F-ENG-009 — Medium — UX / Reliability — VERIFIED — 11 error boundaries for 516 pages, and no not-found page

- **Files:** `app/error.tsx`, `app/global-error.tsx`, `app/(admin)/error.tsx`,
  `app/(admin)/admin|attendance|leave-management|payroll|sales/error.tsx`,
  `app/employee-portals/error.tsx`, `app/payslips/error.tsx`,
  `app/employee/outstation/new/error.tsx`. No `not-found.tsx` exists.
- **Description:** loading states are well covered (192 files); failure states are not. A fault deep
  in Recruitment, CRM or Marketing falls through to the section-wide boundary and replaces the
  whole workspace. A mistyped or stale link shows the framework's default not-found screen, outside
  the house identity.
- **Recommended fix:** one branded `not-found.tsx` per shell (admin, portal, public); an error
  boundary per major module with a retry and a link back to the module home.
- **Complexity:** Low.

### F-ENG-010 — High — Reliability — LIKELY — most tests pin source text, which blocks refactoring

- **Files:** 2,081 of 2,853 test files call `readFileSync` on a repository path; 535 do so without
  importing any application code.
- **Description:** a source-text test passes when a string is present in a file. It proves the rule
  was written, not that it works, and it fails when correct code is moved or reformatted.
- **Evidence:** counts by search; the pattern is deliberate and documented (pins on protected
  rules), and many such pins are legitimate guards on owner-locked wording.
- **What would confirm the size of the problem:** classifying each file as pin, behaviour or both by
  reading its assertions — not done.
- **Business impact:** the suite gives less protection than its size suggests, and it makes the
  splits in F-ENG-001 expensive, because every moved function breaks pins.
- **Recommended fix:** do not delete pins. For each domain being restructured, first add behaviour
  tests for its rules, then convert path-and-string pins to pins on exported behaviour.
- **Complexity:** High.

### F-ENG-011 — Medium — Reliability — LIKELY — eleven domain folders have no test that names them

- **Files:** `src/lib/conversations`, `devices`, `employee-lifecycle`, `geocoding`, `google-maps`,
  `hr-calendar`, `incentives`, `observability`, `pharmacy-master`, `qr`,
  `sales-marketing-intelligence`.
- **Description:** no test file path or import mentions these folder names. They may be covered
  under another name; `incentives` in particular holds an owner-protected file.
- **What would confirm it:** a coverage run — not permitted in this audit.
- **Recommended fix:** confirm with a coverage report, then add behaviour tests where the gap is
  real, `incentives` and `employee-lifecycle` first.
- **Complexity:** Medium.

### F-ENG-012 — Low — Reliability — VERIFIED — the test runner is hand-rolled and serial by construction

- **Files:** `tests/run-tests.ts` (2,856 imports).
- **Description:** every test is imported into one process and registered by hand. It works, and a
  wiring test stops a forgotten registration, but there is no per-test filter, no watch mode and no
  isolation between files beyond what the sharded runner adds.
- **Recommended fix:** keep it — replacing it is not worth the risk — but generate the import list
  from the folder so the registration step cannot be forgotten at all.
- **Complexity:** Low.

### F-ENG-013 — Low — Code quality — VERIFIED — a stray root `lib/` folder beside `src/lib/`

- **Files:** `lib/utils.ts` (the only file).
- **Recommended fix:** move it under `src/lib/` and update the alias. **Complexity:** Low.

### F-ENG-014 — Medium — Reliability — VERIFIED — the production build is not part of the release gate

- **Files:** `.github/workflows/ci.yml:1098-1131`.
- **Description:** the gate requires lint, typecheck and the suite. A change that typechecks but
  fails to build is caught only when the host builds it — the old version keeps serving, silently.
- **Owner context:** this is the owner's recorded decision of 4 November 2026 ("Tests only"), taken
  for CI cost. It is listed here as a known trade-off, not as a defect to reverse; see section 8.
- **Recommended fix:** none to the gate. Add a cheap alert when a `main` commit's deploy has not
  reached `/api/healthz` within a set time, so a silent non-ship is noticed.
- **Complexity:** Low.

### F-ENG-015 — Low — Code quality — VERIFIED — the CI definition is 1,349 lines, most of it narrative

- **Files:** `.github/workflows/ci.yml`.
- **Description:** the file carries the history of every incident inline. The reasoning is valuable;
  its position makes the pipeline hard to read and easy to break.
- **Recommended fix:** move the narrative to `docs/testing.md` and leave one-line pointers.
- **Complexity:** Low.

### F-ENG-016 — Medium — Database — VERIFIED — 63 loose SQL files sit beside the migrations folder

- **Files:** `supabase/20260509_*.sql`, `supabase/20260510_*.sql` and others directly under
  `supabase/`.
- **Description:** these are early schema scripts outside `supabase/migrations/`. Nothing states
  whether each was applied, superseded or abandoned.
- **Business impact:** a rebuild of the schema from the repository cannot be trusted, which matters
  because production has no point-in-time recovery (F-DB-011).
- **Recommended fix:** classify each file (applied and superseded · never applied · still needed),
  move them to `supabase/archive/` with a one-line status each. Do not delete.
- **Complexity:** Low.

### F-ENG-017 — Low — Code quality — VERIFIED — 299 scripts and 138 package scripts with no index

- **Files:** `scripts/`, `package.json`.
- **Recommended fix:** a generated `scripts/README.md` (name · one-line purpose · reads or writes
  production · last changed); retire one-off repair scripts into `scripts/archive/`.
- **Complexity:** Low.

### F-ENG-018 — Low — Code quality — VERIFIED — documentation is organised by incident, not by reader

- **Files:** `docs/` (232 files).
- **Description:** rules, accounts and history are all present and current, but a person who is not
  the author cannot find "how does leave approval work" without knowing which incident wrote it.
- **Recommended fix:** one generated index per module that links its rules file, its account and its
  tests; this audit's module records can seed it.
- **Complexity:** Low.

### F-ENG-019 — Low — Reliability — VERIFIED — four outbound integrations have no timeout

- **Files:** `src/lib/zoom/meetings.ts:90,147,189,200,224`; `src/lib/outstation/places-autocomplete.ts`;
  `src/lib/outstation/review-map-image.ts`; `src/lib/sales/master-map/sheets-client.ts`.
- **Description:** 48 of 52 domain files that call an outside service pass an abort signal or a
  timeout; these four do not, so a stalled provider holds the request until the platform kills it.
- **Recommended fix:** one shared `fetchWithTimeout` in `src/lib/http/` and use it in all four.
- **Complexity:** Low.

## 5. Cross-module integrations

| Source → Destination | Shared information | Trigger | Implementation | Failure scenario | Authorization boundary |
| --- | --- | --- | --- | --- | --- |
| CI → Production host | commit verdict | push to `main` | `release-gate` job; `/api/readyz` | red CI — old version keeps serving, silently | repository secrets |
| Repository → Database | schema | a person applies a migration | database tooling, by hand | a deploy that needs a migration nobody applied | database credentials |
| Scheduler → API | cron calls | cron-job.org | 50 handlers under `app/api/cron` | a job stops and nothing alarms unless its own health read is watched | shared cron secret |
| Tests → Source text | file contents | every CI run | `readFileSync` in 2,081 test files | a correct refactor fails the suite | none |

## 6. End-to-end workflows

**A change reaching employees.** A branch is pushed → a pull request runs `validate` and `checks` →
the owner merges by number → `main` runs the same checks and `release-gate` records the pass → the
host builds and starts the new container → `/api/readyz` answers ready only when the gate recorded
that commit → `/api/healthz` reports the new revision. Any schema change is applied separately, by
hand, before or after.

## 7. Duplicated or conflicting rules

- Error-to-status mapping is repeated per route file (F-ENG-005).
- Request-body checks are repeated per handler with no shared schema (F-ENG-004).
- Chromium discovery for PDF rendering exists in more than one place (see F-RCT-002 in
  `recruitment.md`).

## 8. Owner-locked — decision records

- **The production build is outside the release gate** (owner, 4 November 2026, "Tests only"). Noted
  risk: a commit that passes the checks and fails to build does not ship and says nothing. The
  mitigation proposed in F-ENG-014 leaves the decision untouched.
- **Typechecks, builds and full test runs are not run on the development laptop**; the pull
  request's CI is the verdict. Noted consequence: this audit ran none of them (section 9).
- **The scheduled pull-request merger is removed and is not to be rebuilt.** No recommendation here
  proposes automation of merges.

## 9. Not inspected, and why

- **No build, typecheck, lint, test run or coverage report was executed** — the standing rules
  forbid them on this machine and the audit brief forbids changing anything. Every statement about
  performance, bundle size and test coverage is therefore static and is labelled LIKELY or
  UNVERIFIED where it depends on a run.
- **Individual migrations and the 63 loose SQL files** were counted, not read.
- **The 299 scripts** were counted and sampled by name; none was read end to end or run.
- **Dependency freshness and known vulnerabilities** were not checked (no audit command was run);
  the weekly code-scanning and security-scan workflows exist but their latest results were not read.
- **The frozen top-level application folder** was not opened, by standing rule.
