# Testing

## Overview

Phoenix Workforce has two test layers:

- **90+ unit/integration tests** validating domain logic
- **18+ Playwright E2E specs** covering browser workflows

## Unit / Integration Tests

Located in `tests/*.test.ts`. Each file exports a named run function (e.g., `runPayrollWorkflowTests`) using `node:assert/strict`.

### Running

```bash
pnpm run test           # one process, every test, in order — opt-in serial run
pnpm run test:sharded   # the same suite, CPU/memory-bounded shards; CI and remote-check use this
```

This executes `tests/run-tests.ts`, which imports and runs all registered test functions. Tests run with Node.js `--experimental-strip-types` (requires Node 24+ — the repo's `engines.node` floor).

`test:sharded` (`scripts/run-tests-sharded.mjs`) runs that same runner once per CPU with
`PHX_TEST_SHARD=<i>/<n>`, which makes `runTest` execute only the calls `tests/shard-deal.ts` deals to
shard i — the known slow tests placed first, the rest on the least-loaded shard (plain round-robin
until 2026-10-23, which left the then ~115 s unknown-flag test's shard ~80 s behind the others;
that test is ~12 s since the same day — below). Measured 2026-10-06 on 2
vCPU: serial 213s, two shards 129s. 🔴 **Its point is the REFUSAL, not the speed** — each shard
prints `PHX_SHARD_RESULT shard=i/n seen=S ran=R` from an exit handler, and the parent fails unless
every shard reported, all saw the same S, and the R's sum to it. Without that, a bad divisor or a
shard that died quietly turns into a smaller suite reporting success, which is worse than no
sharding. Every shard still IMPORTS every test file (three set `PHOENIX_AUTH_SECRET` at import
time), so more shards than CPUs costs more than it buys.

#### The hang watch

🔴 **A test that never ends stops its shard within three minutes and is named — it no longer holds the
job to its timeout.** On 31 Oct 2026 two pull requests each waited 20 minutes on one `unit` job (runs
41158200199 and 41160751493): a test in shard 4/4 was waiting on a `globalThis.fetch` an earlier test had
replaced and never restored, the job hit `timeout-minutes`, and the log named no test. Now, in a sharded
run, `runTest` prints `PHX_TEST_START <id> <name>` before each test and `PHX_TEST_END <id>` after it (in a
`finally`, so a failed test ends too, and through the real `process.stdout.write` taken before any test
runs, so a test that captures stdout cannot silence them). The parent, `scripts/run-tests-sharded-shard.mjs`,
reads them, hides them from the log, and kills the shard when a test is still running after
`PHX_TEST_HANG_SECONDS` (default 180 — fifteen times the slowest test) or when the shard goes that long
without starting a test or exiting. The run then fails with one line naming the test, e.g.
`shard 4/4 was stopped: "…" was still running after 180s with no result`. **The clock is the parent's, on
`node:timers` and `node:perf_hooks`:** the hung child is the process whose timers or fetch may be broken,
so a deadline inside it can be the thing that never fires. The unit job's own `timeout-minutes` (12) is
only the backstop behind it. Pinned by `tests/run-tests-sharded.test.ts` cases 15–17, including real
children that hang and one that does not.

### The suite's slowest test, and the harness that cut it

`tests/unknown-flag-gates.test.ts` probes **every** script that parses argv — 118 of them — with a
bogus `--zzz-not-a-flag` through `PHX_FLAG_GATE_PROBE`, and until 2026-10-23 it did that by spawning
one `node --experimental-strip-types` process per script. **The start-up cost, not the gates, was the
test:** 75,909 ms on CI (run 39997087765, shard 3) and 110.5 s on the owner's laptop, against 16.2 s
for the next slowest test in the whole suite — so one test was ~15% of a shard's wall clock.

`tests/support/flag-gate-probe-driver.mjs` answers the probes in **shared** processes instead: a few
groups, each importing its share of the pinned scripts in one process, rewriting `process.argv[1]` so
every gate still judges a bare command line as its own, and the gate still exits inside the script so
no script body ever runs. A script the groups cannot answer for — ESM caches a module once, so a
second question to the same file would be answered from cache — falls back to its own spawn, and the
test fails rather than skips if any pinned gate goes unanswered. Measured after: **12,047 ms** on CI
(run 39998004516, shard 1) and 33.0 s on the laptop.

🔴 **The driver may not know what a passing probe looks like.** The test asserts that the driver file,
comments stripped, contains no `GATE-` literal at all — otherwise a driver that printed the expected
lines itself would make every gate "pass" without running one. Two break proofs cover the two paths:
widening a script's own `known` list to accept the bogus flag turns the test red naming that file,
both for a script answered in process (`scripts/check-schema-shape.ts`) and for one answered through
the spawn fallback (`scripts/validate-railway-production-secrets.mjs`).

**Group width is read from free memory** — `min(4, availableParallelism, freemem / 900 MB)` — because
four groups once took this laptop's free RAM from 2,065 MB to 273 MB, and `mem-watchdog.ps1` reaps a
node job under 500 MB: a reaped probe reports nothing, which is indistinguishable from a lost gate.
Grouping is contiguous blocks of a kind-then-path sort (25.1 / 25.8 / 26.2 s over three runs),
measured against a round robin (29.3 / 40.6 s) and a weight-balanced split (39.3 s, rejected).
`NODE_COMPILE_CACHE` was measured and made it worse; dropping the strip-types loader per probe is
worth ~50 ms and is not the lever.

**The same cure for a test that starts one hook many times** (15 Dec 2026). `tests/secret-scan-push-guard.test.ts`
started `bash-guard.mjs` 131 times, 4.7 s of its 6.5 s on the spare laptop (12.7 s in all on CI).
`tests/support/bash-guard-driver.mjs` runs the real guard file from the top for every case in one process: 3.0 s on
the same laptop. An empty answer means "allowed", so a guard that ends without its own `process.exit()` is an error
and never an answer, and section 5b of the test starts the hook for real six times and holds both to the same answer.

**`tests/support/shared-bash-guard.ts` is the parent half, for any test that drives the guard** (`sharedBashGuard`, and
`startBashGuard` for the real starts every such test keeps). `tests/local-typecheck-guard.test.ts` went from 3.0 s to
0.4 s on the spare laptop. `tests/merge-cooldown-guard.test.ts` went from 8.0 s to 0.5 s, and 6 s of that was not
starts: C10 waits 1.5 s before it asks GitHub again, in four cases. `skipPauses` fires that wait at once and reports
it, so the test still fails if the guard stops waiting. Time a slow test before choosing the cure.

### Adding a Test

1. Create `tests/your-feature.test.ts`
2. Export an async function: `export async function runYourFeatureTests() { ... }`
3. Use `node:assert/strict` for assertions
4. Import domain code directly with `.ts` extensions (e.g., `../src/lib/domain/service.ts`)
5. Wire the function into `tests/run-tests.ts` by adding a `runTest()` call
6. Run `pnpm run test` to verify

A file that skips step 5 never runs. `tests/test-wiring-complete.test.ts` fails CI when any
`tests/*.test.ts` is not imported **and** called by `run-tests.ts`; since 2026-09-30
`.claude/hooks/test-registration-check.mjs` gives the same verdict earlier — right after a session
writes or edits the file — using the guard's own two regexes (pinned equal by
`tests/test-registration-check.test.ts`).

### Behaviour tests against the in-memory database (REC-078 / REC-079, phase 2, 19 Nov 2026)

A test that proves a rule a database write rests on CALLS the code and asserts what it did — never a
regex over its source. `tests/support/postgrest-stand-in.ts` is the one way to do that here:

- `withPostgrestStandIn(standIn, body)` points the REAL admin client (`getSupabaseAdmin()`) at an
  address nothing listens on and answers it from tables held in memory. `standIn.tables` holds the
  rows; `failReads` / `failWrites` answer a table with a failure; `rpc` plays a database function
  (a plain value is a 200 body, `{ status, body }` anything else); `unknownRpc` answers the rest.
- Every request is recorded in order (`seen`): `writesTo(seen, table)`, `rpcCalls(seen, name)` and
  `writtenRow(entry)` read it, so a test asserts what was written, in what order, and that a refusal
  wrote nothing. A read never creates a table, so "nothing changed" is a `deepEqual` of the world.
- Nothing leaves the machine: any other host is recorded as `outbound` and answered 503 (or what the
  test's own `outbound` says that service answers, still from memory: Phoenix Support's sender tries a 503
  again with real pauses, so its suites set `telegramRefusesOnce`), and
  `http`, `https`, `net` and `tls` throw while a body runs. No environment file is read. The
  Supabase settings, fetch, the sockets and the permission, module-lock and directory caches are put
  back afterwards — after a quiet spell, so work the code left running (`void notify(…)`) finishes
  against the stand-in, never against whatever the environment points at.
- It understands eq, neq, is, in, gt, gte, lt, lte, like, ilike, cs, `not.`, `or=(…)`/`and=(…)`,
  multi-column order, limit/offset, counts, single-row answers, insert, upsert on `on_conflict`,
  update and delete. A filter it does not know is answered 400 with its name, so a test never passes
  by reading rows the code did not ask for.
- `registryModuleRow(moduleKey, actions)` seeds one `workflow_registry_modules` row. The older
  modules (leave, resignations, probation, contracts) fail CLOSED on a missing row, so a test that
  drives their decisions seeds the rule it relies on.

`tests/stubs/next-cache.ts` records revalidation while `watchNextCacheForTests()` is armed (and can
make each call throw, the way Next does outside a request scope), so a cache-busting rule is run too.

What phase 2 added on it: the leave decision (`tests/leave-decision-behaviour.test.ts`), completing a
resignation (`tests/resignation-complete-behaviour.test.ts`), the hire hand-off ledger and its retry
against a database (`tests/hire-handoff-database-behaviour.test.ts`), the permission overrides and
cold start (`runPermissionOverrideBehaviourTests` in `tests/payroll-ledger-and-permission-behaviour.test.ts`),
role landing (`tests/role-landing-behaviour.test.ts`), and one test for each of the seven `src/lib`
folders no test imported (dashboard, employee-lifecycle, finance, operations, overview,
support-requests, visits-report). Each was broken on purpose and its own assertion seen to fire.

Source pins retired because a behaviour test now runs the same rule (each retirement is commented in
place, naming the test that replaced it):

- `tests/hr-atomic-writes.test.ts` §5 — the reads of `applyVacationDecisionSequential` and
  `applyVacationDecisionLegacy` for the single call, the 409 mapping in both branches, Sick leave's
  step values and the event/audit order; on the second pass (19 Nov 2026) also Sick leave's
  finality, the override column's `hrIdForStorage` and the decision route's 409 — now run by the
  same test's §6–§8 (the stalled-approver override, Sick leave's final HR approval, and the real
  route called through the dev sign-in headers). The SQL pins, the whitelist check and the pin that
  no path in the service decides a step by a separate update stay.
- `tests/resignation-complete-order.test.ts` §7 — the reads of `runResignationWorkflow`'s text for
  the ordered path and the absent inline stamp, and on the second pass the route's answer, now run
  by `tests/resignation-complete-behaviour.test.ts` §4.
- `tests/org-tree-cache-invalidation.test.ts` — the reads of `invalidateExecutiveDashboardCache` for
  the org-tree branch, its `{ expire: 0 }` and its try/catch. The read-tag, seat-transfer and
  hub-imports pins stay.

Not retired, on purpose: the hire DOOR pins in `tests/hire-handoff-steps.test.ts` (`doorTests`) — that
Add Employee and the joining form wrap each follow-up step in the ledger. Driving either door against
the stand-in means a signed offer link, the organogram seat check, a new HR id, the employee save,
photo storage, login provisioning and two announcements; the ledger and the retry under them are run
by `tests/hire-handoff-database-behaviour.test.ts`, and the doors stay read until one of them is
driven whole.

A real route handler is called in-process with `devAuthRequest(method, path, { role, hrId }, body)`
and `withPostgrestStandIn(…, { env: DEV_AUTH_ENV })`; `RATE_LIMIT_ALLOWS` answers the shared limiter.

No lock test was touched: the Office golden-rule lock, the form-design and square-edge ratchets and
every other ratchet are exactly as they were.

#### Every `src/lib` folder is imported by a test

`tests/src-lib-folder-test-coverage.test.ts` fails, naming the folder, when a folder under `src/lib/`
is imported by no file under `tests/`. Only a real import counts — a static or dynamic `import`, or
an `export … from` — by path or `@/lib/` alias. An `import type` does not (the runner erases it),
nor does a path in a comment, a string or a `readFileSync` (that proves wording, not behaviour). It
found a seventh folder the first count missed: `visits-report`, named until then only by a type
import. A folder that genuinely cannot be exercised would go in its `EXEMPT` list with the reason;
the list is empty.

### Filtering Tests

There is no per-test filter flag, and `PHX_TEST_SHARD` is not one — it splits the suite by position,
not by name. To isolate a test temporarily, comment out other `runTest()` lines in
`tests/run-tests.ts`. Remember to restore them before committing.

### Path Alias

Tests use a custom alias loader (`tests/alias-loader.mjs`) that resolves the `@/*` path alias to both `./*` and `./src/*`.

## E2E Tests (Playwright)

Located in `tests/e2e/*.spec.ts`. Configuration in `playwright.config.ts`.

### Running

```bash
# Smoke test (login only)
pnpm run test:e2e:smoke

# Full suite
pnpm run test:e2e

# Install browsers first if needed
npx playwright install --with-deps chromium
```

### Auth Setup

The E2E suite has an auth `setup` project that signs in and stores browser state. Subsequent specs reuse this authenticated state.

### Data-Bearing Tests

Specs named `*.data-bearing.spec.ts` only run when these environment variables are set:

- `PLAYWRIGHT_DATA_USER_HRID`
- `PLAYWRIGHT_DATA_USER_PASSWORD`

These test against real data and require valid credentials.

## AI evals (promptfoo, on demand — never in CI)

`evals/` holds a [promptfoo](https://www.promptfoo.dev) suite that asks: are the answers of **Phoenix
Support's assistant** (`src/lib/support-bot/assistant.ts`) and of **CV screening** (`extractCvFieldsFromBytes`,
`src/lib/recruitment/cv-extraction.ts`) as good as they were? Run it after changing a prompt, a model, the
guide pages or the CV schema, and compare.

```bash
node scripts/ai-evals.mjs                          # every case (19), through promptfoo 0.128.0
node scripts/ai-evals.mjs --filter-pattern cv-     # vetted promptfoo flags pass through (-o results.json, --repeat 3, …)
node scripts/ai-evals.mjs -- --any-promptfoo-flag  # any other promptfoo flag goes after a bare --
node scripts/ai-evals.mjs --case cv-ar-accountant  # one case without promptfoo: the answer and each check
node scripts/ai-evals.mjs --list                   # the case ids
```

- **It needs an AI key**: `OPENAI_API_KEY` or `ANTHROPIC_API_KEY`, from the environment or `.env.local`.
  Every case asks a real model, so every run costs a few cents; nothing is cached (`--no-cache`).
- **It is not in CI and not in the required checks** — no workflow runs it, and
  `tests/ai-evals-suite.test.ts` fails if one ever names it. promptfoo is not a dependency either: the script
  fetches it at one exact version (`PROMPTFOO_VERSION` in `scripts/ai-evals.mjs`).
- **Through the one AI door.** The only provider is `evals/providers/phoenix-door.mjs`, which calls the app's
  own code: the desk's request (`supportAssistantRequest`) sent by `createOpenAiResponseText` and read back by
  `parseSupportAssistantAnswer`, and the real CV read on a `.docx` made from the case (`forceModel: true`, so a
  model really reads it). Never a promptfoo `openai:`/`anthropic:` provider and never a model-graded check —
  every grader is a plain function in `evals/graders.mjs`.
- **It writes nothing.** The script hands the eval the AI keys and nothing that reaches the database, a mailer,
  Telegram or Langfuse, and sets `PHOENIX_TEST_SUITE=1` and `NODE_ENV=test` so the AI telemetry and the error
  log stay silent; the provider refuses to run otherwise. The support bot's two database steps (the daily AI
  ceiling and the AI-use row) are left out on purpose.
- **Made-up fixtures only** (`evals/cases/`): invented names, `example.com` e-mails, no phone numbers, no
  national IDs, links on a made-up host. The guide mode is handed every rep page as written in the code (the
  owner's own edits live in the database and are not read).
- Adding a case: append it to `evals/cases/support-bot.mjs` or `evals/cases/cv-screening.mjs` with at least
  two checks; `tests/ai-evals-suite.test.ts` (in the ordinary suite, no AI) checks the shape.

## Dead code, accessibility and page speed (Knip, axe-core, Lighthouse)

Knip lists code nothing uses (`pnpm run report:dead-code`, a report that never gates). axe-core runs inside
the four fit harnesses, and in the browser pane as `window.__axe()`. Lighthouse reads production's page
speed once a day inside the synthetic journeys, numbers only. The full account is in
[dev-quality-tools.md](dev-quality-tools.md).

## Test Categories

| Category | Examples |
|---|---|
| Payroll & salary | payroll-engine-hardening, payroll-workflow, salary-allowance-policy |
| Auth & security | auth-session, access-governance-hardening, login-page-hardening |
| Employee lifecycle | employee-access-provisioning, employee-import-seat-validation |
| Sales & reporting | sales-source-of-truth, sales-period, sales-role-mapping |
| Leave & vacation | vacation-calculations, vacation-module, leave-source-of-truth |
| Coaching | coaching-scoring, coaching-permissions, coaching-analytics |
| Expenses & outstation | medical-rep-expenses, outstation-policy-classification |
| Workflow & registry | workflow-registry, workflow-registry-enforcement, workflow-control |
| Phase validation | phase13-33 (staging/production validation smoke tests, registered in `run-tests.ts`) |

## CI Integration

CI runs **two** required checks, `validate` and `checks`, both from `.github/workflows/ci.yml`.
🔴 **Read the list from `branches/main/protection/required_status_checks`, not from this table** — it
has now been wrong three times, the names changed on 2026-09-27, and the count changed again on
2026-09-29. A gate counting passes against a number from a doc waits forever for checks that are gone.

🔴 **A pull request's check list IS those two and nothing else.** `mobile` and `secret-scan` were
demoted from protection on 2026-09-29 and taken off `pull_request` in the same change — they had to
move together, because a required check whose job no longer reports leaves every PR waiting on
"Expected" for ever. So their absence from a PR is CORRECT, and neither can stop a bad merge on your
behalf: they surface on `main`, a schedule or a dispatch, which makes them fix-forward detectors
rather than gates.

| Check | Workflow | What it runs |
|---|---|---|
| `validate` | ci.yml | The production **build** and the Playwright **login smoke test**, on `main` and a dispatch. 🔴 **A pull request never builds** (owner, 2026-11-05: "Yes, skip the PR build" — CI is one self-hosted machine and Railway builds every merge, keeping the old version serving if that build fails): on a PR the job is one step that says so and concludes success. 🔴 **It is NOT a job called `test` and must not become one** — that is a retired check name, and a job protection does not require reads exactly like one that gates (#3950). Since 2026-10-19 it no longer carries the structural checks or the suite: they moved to `static` and `unit` so they run beside the build, not in front of it. |
| `static` | ci.yml | Structural checks (routes, migrations, sql-backups, deductions contract, stale-domains), `pnpm audit`, ESLint, `next typegen`, the type gate and the tree-reuse dry run — in parallel with `validate` and `unit`. Not a required name: `checks` gates on it. |
| `unit` | ci.yml | The **unit/integration suite**, as a matrix of four parallel jobs of two shards each (two until 2026-12-15, when the public repository's minutes stopped being a cost), on every event. Each leg writes a coverage record. 🔴 **So a NEW pinned test belongs in this suite; which job runs it is ci.yml's business, not yours.** Not a required name: `checks` gates on it. |
| `checks` | ci.yml | **The gate over `static` and `unit`** — green only when both are literally `success` AND the `unit-coverage-N` records (one per part) add up to every test the runner declares (`scripts/ci-unit-coverage.mjs`). It runs even when a job it needs failed, so a red leg is reported rather than hidden behind a skipped gate. 🔴 **`lint`, `typecheck` and `test` were separate jobs until 2026-09-27 (#4527)** and those three names **no longer exist as check names**, so a gate waiting for them waits forever. 🔴 **The typecheck is TypeScript 7 since 2026-10-06** — the `typescript-native` alias in package.json, which pnpm links `.bin/tsc` to. Nothing names the version, so `--checkers 1` is passed as the tell that the alias survives: TypeScript 5 refuses the flag. `docs/ci-self-hosted-runner.md`, "The typecheck moved to TypeScript 7". |
**Not required, and not on a pull request either — corrected 2026-09-30.** The `mobile` and `secret-scan` rows below used to
sit in the table above as required checks. Both were demoted on 2026-09-29 and taken off
`pull_request` in the same change, so neither reports on a PR at all:

| Reports on | Workflow | What it runs |
|---|---|---|
| `mobile` | ci.yml | `npm ci` and `npm run typecheck` over the Expo app's own npm lockfile, which sits outside the pnpm workspace. **Added 2026-09-18 (#3974)** after #3970 found that lockfile could not be installed without `--legacy-peer-deps` and nothing in CI would have noticed. 🔴 It carries `if: github.event_name != 'pull_request'` — so a red result here is a fix-forward, never something that stopped a merge. |
| `library-warnings` | security-scan.yml | **The library warning that would block the next deploy, told overnight (owner, 31 Dec 2026).** Asks the deploy gate's own question (`AUDIT_ARGS` in `scripts/ci-dependency-audit.mjs`) over `main`'s lockfile and Telegrams him the library and its safe version; a night npm did not answer is told as "could not run", never as clear. Requested 20:17 UTC, starts about 02:00-05:00 Cairo. `test_alert` on a dispatch sends one TEST message and runs no scan. `scripts/nightly-library-warnings.mjs`, pinned by `tests/nightly-library-warnings.test.ts`. **The same job then asks whether Next.js published a security fix we lack (owner, 31 Dec 2026),** from the security page of its own repository: `pnpm audit` and Dependabot read GitHub's public feed, which still did not have the five high fixes of 16.5.2 sixteen days after they came out. The ranges there are typed by hand, so they are read as intervals and `fixed in 16.3.?` is settled by release dates; replayed over all 87 notices it names exactly the eight fixes 16.5.1 lacked and none on 16.5.3. An unreadable page is told as "could not run". `scripts/nightly-next-security.mjs`, pinned by `tests/nightly-next-security.test.ts`. |
| `secret-scan` | security-scan.yml | gitleaks (pinned v8.30.1, checksum-verified), two legs. **The tree:** the checked-out tree, `--no-git --redact`, ~13s. **The history (since 2026-10-26):** the step unshallows the clone, fetches every ref GitHub holds (branches, all ~6,500 pull-request heads, the ~1,400 backup refs, tags) and runs `gitleaks git --log-opts=--all` over every commit (~17,000, ~70s), because a key deleted from the tree is still readable in any commit on the remote. Old harmless findings are pinned BY CONTENT in `.gitleaks-baseline` (`<sha256 of the value>  <rule>  <file>`, applied by `scripts/secret-scan/apply-baseline.mjs` to a raw report kept in `$RUNNER_TEMP`); a different value in the same place is still reported. 🔴 Since 10 Dec 2026 `.gitleaksignore` stays EMPTY: its commit-keyed lines all died in the 27 Nov force-push that re-numbered every commit, and the scan reported six known-harmless values as leaks for 12 nights (`tests/secret-scan-baseline.test.ts`). Either leg's finding fires the Telegram alert, naming which leg. 🔴 **Not blocking, on two counts:** `security-scan.yml` has no `pull_request` trigger, and since 2026-09-30 the scanning step carries `continue-on-error`, so a finding is reported while the job concludes success — a red suite there would withhold the production deploy of whatever commit is `main` HEAD when the schedule fires. |

`.github/workflows/security-scan.yml` was deleted on 2026-08-08 by #1889 and restored the same day by
#1894, which also removed the `--exit-code 0` that had made gitleaks incapable of failing (40
consecutive green runs that proved nothing). 🔴 **It no longer runs on a PR at all** — the trigger was
removed on 2026-09-29 and the same gitleaks moved into `bash-guard.mjs` clause C12, which refuses the
push instead, earlier and closer to the author. What remains is the daily 20:17 UTC run over `main` (moved from 05:17 on 2026-10-16)
plus a dispatch. Semgrep's `sast-scan` **is** in the file (its own job, deliberately never a required
check); an earlier version of this paragraph said SAST "no longer runs at all", which is wrong.
Neither one gates a merge, so a finding from either has already shipped by the time you read it.

🔴 **These two are no longer the only detection, and `security_and_analysis` is no longer null**
(corrected 13 Nov 2026, integration audit finding ISS-057; this paragraph said both until then). The
repository is **public**, and GitHub's own scanning is on for it. Read live on 13 Nov 2026 with
`gh api repos/sato-pharma/phoenix-people-workforce --jq .security_and_analysis`: secret scanning,
push protection, non-provider patterns and validity checks are `enabled`, and Dependabot security
updates are `enabled` (switched on that day). Code scanning reports too: the audit counted 92 open
alerts, 72 rated high, and nothing gates on them (ISS-022, triaged in its own session). Read the
settings again before relying on this paragraph — it is a dated reading, like the one it replaces.

There is no longer a separate `preview-smoke` job — the login smoke test moved into `validate`. The
full Playwright E2E suite runs only on manual `workflow_dispatch` (the `full-e2e` job).

**The copy-paste report (owner, 2026-11-20: "add jscpd as a report-only check on changed files").**
On every run, `static` runs `node scripts/ci-duplicates-report.mjs --base HEAD^1`: jscpd 5
(the Rust engine, devDependency pinned exactly) scans `src/` and `app/`, builds a baseline from
`HEAD^1` with the same settings (a pull request's base side of the merge commit; on a push to `main`,
the commit before the merge), and the script reports only the clones absent from it — the blocks THIS
change copied — as up to ten warning annotations plus a job-summary table. 🔴 **No event condition on
the step:** `tests/ci-tree-reuse-dryrun.test.ts` refuses a `static` step that runs on one event only,
because a PR run must run every work step a push run does. The
~1,000 copied blocks already on `main` (1,012 in `app/api` alone, measured that day) are never listed.
🔴 **It never gates:** the script always exits 0, the step is `continue-on-error` with its own
4-minute timeout, and a scan that read under 1,000 files, a report it does not understand, a missing
binary or a bad base ref each print "could not run" — never "no new copies". 🔴 **It matches tokens,
not meaning:** a payroll, leave or sales rule rewritten in other words is invisible to it, so the
domain-first rule is still the reviewer's job. jscpd 4 (JavaScript) ran out of memory at a 448 MB cap
on ~230k lines here; jscpd 5 did the same slice in 1.2 s at a 214 MB peak. Pinned by
`tests/ci-duplicates-report.test.ts`.

🔴 **`main` branch protection requires TWO checks green before a merge can land — `validate` and
`checks` — not the 6 this paragraph claimed until 2026-09-30.** There is no required human review
(solo owner), and per AGENTS.md §3 a merge to `main` then deploys to production as soon as that
commit's checks finish. So the merge gate and the deploy gate are the same two checks, which is why a
gate hard-coded to a count from a doc does not merely wait — it waits for checks that no longer exist.
**Count passes against `branches/main/protection/required_status_checks`, read live.**

### Reading the contract gates before the push

🔴 **MOST OF WHAT REDDENS `validate/Test` IS NOT THE PR'S OWN FEATURE TEST — IT IS A WHOLE-REPO
CONTRACT GATE THE CHANGE HAD NOTHING TO DO WITH, AND UNTIL 13 OCT 2026 THE ONLY WAY TO MEET ONE WAS
TO PUSH AND WAIT.** Measured that day on `ci.yml` / `pull_request`: **12.1%** of runs failed over
4-8 Oct, **20.0%** over 9-11 Oct, and **40.5%** over 12 Oct 00:00 - 13 Oct 06:00 (46 failed and 24
cancelled of 173 runs). Of the 106 failed runs since 9 Oct the failing step was `validate/Test` 94
times, `checks/Typecheck` 17, `checks/Lint` 5 and `validate/Check migrations` 4.

Four things together made those gates invisible before a push: a local typecheck is denied outright
(`bash-guard.mjs` C8), the unit suite runs only on the box (~125s) or in the PR's own `validate`
(~210s), `tests/run-tests.ts` has **no per-test filter** — only `PHX_TEST_SHARD=<i>/<n>` — and,
until 26 Oct 2026, `runTest` **rethrew at the first failure**, so one red gate reported on a prefix
of the suite and the next push found a second gate (it now carries on — see the 26 Oct note below).

**`pnpm run check:contracts` answers in about 8 seconds**, and reports every gate instead of
stopping at the first. The eleven it runs, with the failing CI jobs each caused between 9 and
13 Oct 2026:

| Gate | Red CI jobs |
| --- | --- |
| `AGENTS.md long hooks cite their account in docs/` | 23 |
| `access registry coverage` | 8 |
| `Nothing this app shows anybody assumes its subject is a man` (neutral wording) | 6 |
| `no source-pinning test strips comments unsafely` (the comment-strip ratchet) | 6 |
| `hydration-safe Cairo text` | 5 |
| `portal route skeleton` | 4 |
| `Module memory (owner, 2026-10-02; self-managing since 2026-12-21)` | 3 |
| `every runTest( call in this very file is ("a name", aRunFunction)` | 3 — in `checks/Typecheck`, not `Test` |
| `audit entity types` | named among the 12 Oct reds |
| `test wiring is complete` | fires on exactly the push that adds a test file |
| `the Office-allocation board row` | one of the reds — and the one that needed a refactor to get in (below) |

**It is optional and never a gate.** It starts nothing, refuses nothing and blocks no push — the
owner ruled *"keep the pre-push test as a rule, no guard"* on 2026-10-04 — and the PR's own
`validate` + `checks` remain the verdict.

**Four more joined on 23 Oct 2026, from a second reading of the reds.** The failing-test lines of
126 red PR runs between 8 and 23 Oct (all of 19-23 Oct, every third of 8-18 Oct) showed:

- **27 (21%)** were red only on checks this script already ran.
- **20 (16%)** were red only on ten tests that kept turning unrelated PRs red but were not in the table.

The owner chose to add the ones that fit the offline rule, and four of the ten do:

| Gate | PRs it turned red in that sample |
| --- | --- |
| `recruitment and the ATS carry the owner's premium polish` | 3 |
| `the employee portal carries the owner's premium polish` | 2 |
| `heredoc backslash damage sweep` | 2 |
| `hr ids are stored in canonical casing everywhere` | 2 |

The other six stay with the PR's own CI:

- `every script that PARSES arguments refuses the one it has never heard of` (6 PRs) spawns every
  argument-parsing script and ran past five minutes on the laptop.
- `HR function governance` (5), `sidebar labels never clip` (3), `Phoenix CRM edges` (3) and the
  `malformed uuid id guards` (2) reach `@/lib/supabase/server`, so they are not offline. (The
  sidebar test's missing-width half became a gate on 26 Oct — below.)
- The `crm integrity board` signboard case (3) is a feature test, not a repo-wide one.

**Two more joined on 26 Oct 2026, by splitting two of the tests left out.** All 187 failed jobs of
18-25 Oct 2026, read by cause:

- **28** were gates this script already ran — and since the 23 Oct reminder on every push, **1**.
- **25** were type errors in the PR's own code (`checks/Typecheck`), which only CI finds here.
- **10 jobs on 8 branches** were the unknown-flag test: 9 of its 11 messages were a new
  `refuseUnknownFlags` gate missing from its `PINNED` list — the branch did the right thing and
  forgot the list.
- **9 jobs on 6 branches** were the CRM manager-plan test, and every branch among them that never
  touched Phoenix CRM (the calendar, CRM team statistics, the admin delete) was red on its
  whole-tree scans: a migration or reader naming a manager-plan table.
- 7 were the dependency audit finding a new advisory (working as designed), 5 runner memory kills
  (since fixed), 4 sidebar labels, and 3 each Phoenix CRM edges, HR function governance and the offer
  PDF runtime. About 60 were one-off feature tests of the PR itself.

Each of the two was split: a source half that loads nothing but Node and the comment stripper,
registered on its own, is now a gate; the rest still runs only in the PR's own CI (the probes that
spawn every gated script, and the manager-plan rules that import `src/lib/phoenix-crm/server`).

| Gate | Red CI jobs, 18-25 Oct |
| --- | --- |
| `the unknown-flag source ratchets` (`tests/unknown-flag-gates.test.ts`) | 10, on 8 branches |
| `the CRM manager-plan source scans` (`tests/phoenix-crm-manager-plan-source.test.ts`) | 9, on 6 branches |

**Three more joined the same day: the reds that were a forgotten step.** The 4 sidebar jobs and the
3 offer-PDF jobs above were not bugs. Each was one step a branch skipped:

- **The sidebar (4 jobs on 4 branches, every one the missing-width message).** A label was added
  without re-running the measure script. No label was ever too wide. The missing-width check needs
  only the nav sections and the snapshot. It could not run offline for one reason:
  `system-navigation.ts` read one list, `adminShellEmployeeRoles`, as a value from `permissions.ts`,
  which pulls the Supabase client in. That list now lives in `src/lib/auth/admin-shell-roles.ts`,
  which has no runtime imports, and `permissions.ts` re-exports it. The check runs alone as
  `tests/sidebar-label-snapshot.test.ts`, and its failure names the worktree command as well as
  `pnpm run ui:measure-sidebar-labels`. The no-clip half still needs the permission matrix, so it
  stays in `tests/sidebar-label-width.test.ts`.
- **The offer-PDF runtime (3 jobs on 2 branches).** puppeteer-core moved in `pnpm-lock.yaml`, but
  the production image's own pin in `infra/runtime-extras/` did not. This happened in the weekly
  dependency refresh of 25 Oct, and twice in Dependabot's 25.13.0 bump. Neither could run
  `node scripts/sync-runtime-extras.mjs`.
  - The gate catches it before a push.
  - `lockfile.yml` now runs that script in both modes and returns its two files. So do
    `remote-check.mjs lockfile` and the weekly refresh.
  - Dependabot ignores puppeteer-core and sharp: it can never run the script, so every PR it
    opens for either is red by construction.
  - `dockerfile-reproducible` pins the same two versions from file text. It joined beside the
    offer-PDF gate.

| Gate | Red CI jobs, 18-25 Oct |
| --- | --- |
| `sidebar label snapshot has a measured width for every label in its own shell` | 4, on 4 branches |
| `offer PDF runtime (the image's puppeteer pin matches package.json …` | 3, on 2 branches |
| `the production image is built from pinned inputs` | 0. The suite stopped at the offer-PDF gate first |

🔴 **AND THE SUITE NO LONGER STOPS AT ITS FIRST RED.** `runTest` records a failure — `FAIL <name>`
and its error, where it happens — sets `process.exitCode = 1` and carries on, and the end of the run
lists every failure again, indented so `scripts/run-tests-sharded-plan.mjs` does not read them
twice. Until 26 Oct it rethrew: that week 21 branches went red twice or more in a row, and on 8 of
them the next red was a DIFFERENT test that had been hiding behind the first (two branches took four
rounds). A red run ends itself five seconds after its summary, so a test that failed with a server
or timer still open cannot hang the job. **Read the first failure first** — a test that fails before
it restores a mocked global can redden the ones after it.

**There is no hook that runs this script before a push, deliberately.** A pre-push hook's warning
reaches the session only after the push has run, so it cannot stop the red run it warns about. Only
a refusal could stop it, and the 2026-10-04 ruling rules out a refusal.

#### The lint and migration reds, the typecheck it cannot reach

`validate/Test` was 94 of the 106 failed runs, but it was not all of them, so the check reaches the
other red steps as far as each honestly can. **Two tool gates** run beside the eleven contract
gates, alongside the shards, each one the CI step's own code rather than a copy of it.

🔴 **ALL 5 OF THE `checks/Lint` REDS WERE ESLINT *ERRORS* ON FILES THE PR HAD CHANGED** — 3 ×
`react-hooks/set-state-in-effect` ("Calling setState synchronously within an effect"), 1 × "Cannot
create components during render", 1 × five counts of `@typescript-eslint/no-explicit-any`. Not one
was elsewhere in the repo, which is what makes the branch's own diff the whole exposure. So the
first tool gate is ESLint over the files this branch changed,
with `--quiet` so it reports **errors only**. That is exactly what reddens the step, and it also
makes the known single-file trap inert, because "Unused eslint-disable directive" is a *warning*.
Measured on 20 changed files: **6.4s cold, ~3s warm**. ESLint here is not type-aware
(`eslint.config.mjs` sets no `project`), which is the only reason per-file linting is cheap at all.
It is a **separate list** from `CONTRACT_GATES` deliberately: a lint run is not one of the suite's
exported functions, and folding it in would have meant loosening the invariant that every contract
gate is the suite's own code.

🔴 **THE 4 `validate/Check migrations` REDS ARE ANSWERED IN FULL, NOT SAMPLED — THE GATE SPAWNS THE
STEP'S OWN SCRIPT.** CI's step is `pnpm run check:migrations`, which is
`node scripts/check-migrations.mjs`, and the tool gate runs that exact file: there is no second copy
of the filename rule, the duplicate-timestamp list, the `DROP TABLE` annotation rule or the
`GRANT … ON ALL TABLES` refusal to drift from it. Measured **465–490 ms** standalone and ~0.6–1.4 s
beside the shards, on 867 migrations. `tests/check-contracts.test.ts` holds `package.json`'s
`check:migrations`, `ci.yml`'s step and the gate's own constant to the same path, so a renamed step
or a moved script fails the suite instead of leaving this gate reproducing something that no longer
gates anything.

Three readings it deliberately does not flatten:

- **Exit 0 is a PASS even with warnings**, exactly as in CI — a `DROP TABLE` with no `-- SAFE:`
  annotation warns and passes, and this repo has 8 such warnings today. Exit 1 is a FAIL. Anything
  else, or a signal, is **SKIP — no verdict**, never a pass.
- **The detail printed is the LAST `[migration-check]` line**, the count summary. A real run opens
  with the cross-branch note and prints a WARN line per warning in between, so a first-match read
  would report "compared against origin/main …" as the step's verdict.
- **The cross-branch timestamp check fails open**, in the script itself: no `origin/main` in the
  object store (a shallow CI checkout, a fresh clone) and it is skipped rather than failed. That is
  the right call there and worth knowing here — a local tree that has not fetched since the
  colliding migration merged still gets a green gate, which is why the script names the commit it
  compared against and how old it was.

🔴 **THE TYPECHECK IS THE ONE IT MOSTLY CANNOT REACH, AND IT SAYS SO ON EVERY RUN.** Of the 17
`checks/Typecheck` reds, **3** were the one shape a source gate can see — `TS2554 Expected 2
arguments, but got 4` / `got 1` in `tests/run-tests.ts`, where a `git rerere`-replayed merge of that
5,400-line file folds the tail of one registration into the head of the next, so **two tests stop
running while both names and both imports survive**, `test-wiring-complete` still passes, and
`pnpm run test` type-checks nothing and reports success. `tests/run-tests-registration-shape.test.ts`
pins that call shape — accepting a single- **or** double-quoted name and a name concatenated with
`+`, because 68 of the registrations are one of those and a stricter gate would have called every
one of them an offender. The other **14** were ordinary type errors across `src/` and `app/`
(TS18047, TS2741, TS2322, TS2559, TS2366, TS2345, TS2339, TS2769), and only a compiler finds one of
those. So the run ends by naming `node scripts/remote-check.mjs typecheck` (it reads the PR's `static` job on GitHub): a
check that read as *"the types are fine"* while covering 3 of 17 would be worse than no check,
because a green run would buy a confidence it has not earned.

Six decisions in it that should not be "fixed" back:

- 🔴 **Each gate is the suite's OWN exported run function, imported** (`CONTRACT_GATES` in
  `scripts/check-contracts-gates.mjs`). A gate re-implemented here would drift from the one that
  actually gates the merge, and then a PASS would be a lie. `tests/check-contracts.test.ts` holds
  every entry against `tests/run-tests.ts` by export **and** by the opening of its registered name,
  so a renamed or retired gate fails in the suite rather than leaving the script importing nothing.
- 🔴 **No `--env-file-if-exists=.env.local`.** That flag is what makes `pnpm run test` run against
  **production** Supabase; a check a session is encouraged to run on every branch must not load
  production credentials. `coverage` omits it for the same reason.
- 🔴 **cwd is pinned to the repo root.** `access-registry-coverage` resolves `app/api` from
  `process.cwd()` and the AGENTS.md and neutral-wording gates read by relative path — so a run from
  a subdirectory would not fail, it would measure a smaller tree and **PASS**.
- 🔴 **It is NOT in the `ci` script.** `tests/ci-gate-parity.test.ts` requires every `check:*` named
  in `ci` to appear literally in a `.github/workflows/*.yml` file, so adding it there without a
  workflow step reddens `validate` — and a CI step would be waste, since the sharded suite already
  runs all eleven.
- 🔴 **It shards, and the parent REFUSES a run it cannot prove complete.** Serial it took 20.3s cold
  and 16.9s warm on the owner's laptop; three shards bring it to **8.1s**. Each shard prints
  `PHX_CONTRACT_RESULT shard=i/n ran=<slugs>` from an `exit` handler, and a missing line, a gate run
  twice, a gate no shard ran, a killed shard or a non-zero exit that names no failing gate is **NO
  VERDICT (exit 2), never a pass** — because a bad divisor is otherwise a smaller run reporting
  success, the lesson `scripts/run-tests-sharded.mjs` was built on. The shard count is bounded by
  free memory as well as CPUs (`MAX_CONTRACT_SHARDS` 3), since free RAM here is routinely under
  2.5 GB and `mem-watchdog.ps1` reaps a node job under 500 MB free.
- 🔴 **The lint cache lives OUTSIDE the repo, keyed by the checkout.** An earlier draft wrote
  `.eslintcache-contracts` into the repo root — not the gitignored name, so it showed up as an
  untracked file in `git status` — and one cache shared between worktrees would hand one tree's
  results to another, since every worktree carries the same file names. It goes in the OS temp
  directory under a hash of the checkout's own path, and the ESLint child's memory is reserved out
  of the shard budget before the shards are counted, because it runs alongside them.

#### Nothing is left out any more — and the last one in was fixed, not excused

**The Office-allocation board row** (`tests/needs-you-office-allocation-drift.test.ts`) was the one
candidate the first version could not take. It imported `src/lib/needs-you/sources.ts` — ~30
`@/lib/**` imports including `@/lib/admin/service`, whose head is `getSupabaseAdmin` from
`@/lib/supabase/server`. Nothing reaches the network at import time (the client is built inside the
call), but a Supabase client and `@/lib/env` land in the process, which is the one thing every gate
here must not do.

🔴 **THE FIX WAS NOT TO LOOSEN THE OFFLINE RULE, AND NOT TO COPY THE ASSERTIONS EITHER** — the two
shortcuts that would have made the gate's PASS stop meaning what `validate`'s PASS means. What moved
was the code: the pure function the test exercises now lives in
`src/lib/needs-you/office-allocation-drift-items.ts`, **byte-identical to the block that was in
`sources.ts`**, and the two helpers it shares with every other adapter (`ageDaysSince`, `plural`)
live in `src/lib/needs-you/item-fields.ts` so there is still exactly one definition of each. That
module's whole import graph is `sales/office-distributor` → `sales/contracts`, plus the import-free
`needs-you/types` and `needs-you/item-fields`. The adapter itself — owner-only, two periods, bounded
— is **read from `sources.ts` as source text**, which is what the test already did for everything
else it pins about it; the registry listing is read the same way. Measured: **34 ms**, and the gate
behaves identically in `validate`, where it also still runs. Nothing it checked was changed, added
or dropped.

🔴 **AND THE OFFLINE TRIPWIRE IN `tests/check-contracts.test.ts` IS NOW TRANSITIVE, BECAUSE A NARROW
WRAPPER MODULE DEFEATS A TWO-LEVEL WALK.** It used to read a gate's first-level imports plus one hop
through a `../src/…` module — enough while every gate imported its subject directly, and useless the
moment a gate reaches its subject through a wrapper, since a service import added one level *below*
that wrapper would have put `getSupabaseAdmin` back in the process with the check still green. It now
walks every specifier it can resolve (`@/…` exactly as `tests/alias-loader.mjs` resolves it, relative
hops from the importing file, a `seen` set for cycles) and names the whole trail, so a breach says
which hop introduced it: proved by adding a Supabase import to `item-fields.ts` — two hops down,
invisible to the old walk — and watching the assertion fire with
`…drift.test.ts -> ../src/lib/needs-you/office-allocation-drift-items.ts -> ./item-fields imports @/lib/supabase/server`.
It is still not a proof of purity: a bare package or a dynamic `await import(…)` is beyond any source
walk, so judge a new gate by reading it.

### Before every push: the PR's own CI is the verdict; there is no pre-push suite run (owner, 2026-10-19)

🔴 **THE CI BOX IS RETIRED, AND WITH IT THE PRE-PUSH SUITE RUN (owner, 2026-10-19: _"retire the hetzner box and do not use it fucken again because it is the source of slowness"_).** `node scripts/remote-check.mjs` now asks GitHub: it needs the commit on origin, reads that commit's PR run by sha (or starts one with `--dispatch`; or, with `--pr <number>`, reads that PR's own run for its head commit from any folder, for a PR whose worktree is already gone, 15 Dec 2026) and grades each stage from the jobs' own steps. GitHub can only run a commit origin already holds, so the 2026-10-12 step *"a push that ADDS a test file runs `remote-check test` first"* cannot exist any more. What stands in its place: `node scripts/check-contracts.mjs` (~8s, local) finds the repo-wide gates a new test file trips — 4 of the 25 red PR runs on 12 Oct were the comment-strip ratchet — and the PR's three parallel `unit` jobs run the suite. The push guard still says the note back for a push that adds a test file, naming `check-contracts`, and never refuses over the suite. 🔴 **AND SINCE 2026-10-23 IT SAYS A SHORT `check-contracts` LINE BEFORE EVERY PUSH, NOT ONLY A TEST-FILE ONE** — asked whether to widen it, the owner chose _"warn on every push"_. One line, naming `node scripts/check-contracts.mjs` and what it costs (about 8 seconds), never a refusal, and **satisfiable rather than noise**: a clean full run of that script records a per-commit pass under `<git-common-dir>/phx-check-contracts/<sha>.json` (`scripts/lib/check-contracts-record.mjs`, the one module the writer and the hook's reader share), and the next push of that exact commit says nothing. The record is honest by construction — written only for a CLEAN working tree, because the gates read the tree and not the commit, and only when no tool gate was SKIPPED, because a partial run has not seen every gate — and **every other outcome CLEARS whatever that commit held**, so a stale pass can never silence the line. `PHX_PUSH_CHECK_OFF=1` (or `$env:PHX_PUSH_CHECK_OFF=1;`) stands it down for one push, and the short line never repeats a command the test-file note already named. **Everything below this paragraph is the box-era account, kept for its evidence: where it says "the box", read "retired".**

#### The changed tests before the PR (owner, 2026-12-20)

🔴 **ONE PRE-PR RUN IS BACK, AND IT IS SMALL ON PURPOSE.** Asked how Phoenix PRs should be tested on the office PC before
CI, the owner chose _"Changed tests only"_ over a full run (the office PC takes about 43 minutes for all four shards, one
run at a time, which is the slowness he retired the box for) and over leaving it to CI. Before `gh pr create`, run once,
in the background:

    & ~/.claude/scripts/spare-test-one.ps1 -Changed -Path '<the worktree>'

It picks, against the branch's merge base with `origin/main` (commits, uncommitted edits and new files alike): every
test file the branch changed, every test file that imports a source or test-helper file the branch changed (matched by
the path's tail, so `../src/lib/x`, `@/lib/x` and `./helpers/x` all count; an `index` file also by its folder), and
`scripts/check-contracts.mjs` first. All of it runs in ONE fresh folder on the spare the hour picks (the office PC
Sun–Thu 09:00–16:59 Cairo, the home spare otherwise), through `spare-test.ps1` unchanged. `-DryRun` lists what it would
run and runs nothing.

| Exit | Meaning | Then |
| --- | --- | --- |
| 0 | every picked test and the contract gates passed, on a spare or on this laptop (the last line says which) | open the PR |
| 1 | a test or a gate failed | fix it on the branch first; the FAIL line names the test file |
| 5 | nothing was proven: no spare was free in time (a full run holds the lock ~43 minutes; `-WaitMinutes` changes the limit) and this laptop did not run them either | open the PR; CI answers |
| 6 | no spare answered, and the change is too wide for this laptop | open the PR; CI answers |
| 7 | more than 300 tests affected (measured 20 Dec 2026: one line added to `src/lib/auth/permissions.ts` reaches 318) | open the PR; CI's four shards answer |

A changed test file that `tests/run-tests.ts` never calls is named as `NOT REGISTERED`, because it would run nowhere.

**A few tests do not wait for a busy spare (owner, 2026-12-31: _"Run small tests here"_).** PR 1834 waited eleven minutes
for one test and got no answer. A change that reaches at most 20 tests (53% of the last 120 merges) now waits ONE minute;
when no spare took it, the same tests and the contract gates run on the main laptop, in the checkout as it is, at low
priority. It starts only with 3,000 MB free, one such run at a time, and stops itself under 1,900 MB or after 6 minutes
(measured on a 19-test change with the gates: about three minutes, 951 MB at most). A stopped run is exit 5, never a failed
test, and its last line says how many tests had passed; a test that did fail before the stop is exit 1. The session's own
keys and tokens are left out, as on the spares. With less memory free at the start, or more than 20 tests, it waits the ten
minutes for the spare as before. This is the one test run the main laptop makes for a PR; a full run still never happens there.

🔴 **EVERY RUN ON EITHER SPARE WAITS IN ARRIVAL ORDER (owner, 2026-12-20: _"Make it fair"_).** Until then each waiting run
retried the one test lock on its own and the quickest won, so with Phoenix and AEGIS sessions queuing all afternoon a
run could wait its whole limit and test nothing (four proof runs did, 14:30-17:28). Now each waiting run holds a ticket
named by when it arrived (`queue\` on the office PC, `~/phoenix/queue` on the home spare) and only the oldest live one
may take the lock; a ticket whose run died is removed by the next waiter. The wait line says how many are ahead. Same
code in `office-spare-test.ps1`, `aegis-office-test.ps1` and `spare-test.ps1`; tested 20 Dec 2026 (the office block on a Windows laptop, the home block on the home spare) with
five runs a second apart and one killed while waiting: the other four took the lock in arrival order, no ticket left.

🔴 **IT IS NOT A GATE AND NEVER BECOMES ONE** — the 2026-10-04 ruling (_"keep the pre-push test as a rule, no guard"_)
stands: no hook starts it or refuses a push or a PR over it, and the PR's own `validate` + `checks` remain the verdict.
A test that depends on another test's side effect can pass alone and fail in the suite; the suite is the truth.

🔴 **ONE STEP CAME BACK, FOR ONE KIND OF PUSH (owner, 2026-10-12: _"make remote-check test mandatory
before a push that adds a test file"_).** A push whose commits add a `tests/**.test.ts(x)` file runs
`node scripts/remote-check.mjs test` first — once, in the background — and pushes on its
`remote-check: PASS — <sha9>`. Every other push is unchanged: commit, push, open the PR.

**What was measured on 12 Oct 2026**, the day he asked: **26 of the 59 PR CI runs that finished went
red — 44%, against 19-23% on 7-11 Oct and 6% on the 6th** — and 116 minutes of wall clock went into
red runs. Grouped by what actually failed, **13 of the 25 were repo-wide contract gates that had
nothing to do with the change being shipped**: 6 the AGENTS.md/rules hook-length gate
(`agents-long-hooks-cite-docs`, which read `56 of 540 hooks exceed 1200 bytes` mid-morning until
#5779 at 14:49 Cairo), **4 the zero-tolerance `comment-strip-ratchet`, which fires on a newly added
test file that strips comment lines by hand instead of importing `stripComments`** — those four are
the ones that no longer reach CI at all: on his instruction the same evening
(*"fix the comment-strip ratchet so new test files use the shared stripper"*),
`.claude/hooks/comment-strip-guard.mjs` refuses the shape at the Write or Edit that introduces it and
names the import, sharing ONE detector with the ratchet
(`.claude/hooks/lib/comment-strip-shapes.mjs`; account: `docs/hook-dispatcher.md`) — 2 the API
reverse-guard backlog and 1 the access registry. Seven were the PR's own new assertions, three the
typecheck and two the same migration rule twice. Four branches ate 16 of the 25, one of them going
red seven times on a different gate each round — serial discovery, because the PR run was the first
thing that ever looked. The suite answers all of that in ~125s on the box; `validate` answers it only
after the push, ~3 minutes later and one CI round each time.

🔴 **AND IT IS A RULE, NOT A GUARD — `push-typecheck-guard.mjs` REMINDS AND NEVER REFUSES OVER THE
SUITE.** Offered exactly that hook on 2026-10-04, the owner answered _"keep the pre-push test as a
rule, no guard"_, and that ruling stands until he lifts it in his own words: never build, propose or
"just suggest" one. What the hook does instead, when the pushed commits add a test file and hold no
`test` PASS for that sha: it prints the rule, the files it saw and the command, and allows the push.
The 2026-10-23 widening is the same shape — a note on every push, no new deny arm. Pinned by
`tests/push-typecheck-guard.test.ts`, whose cases fail if the deny arm ever grows past the typecheck, and
whose contracts cases fail if the short line goes quiet for a commit that has proved nothing, speaks on the
strength of a parent's pass or a dirty-tree record, or is said twice in one push.

The 2026-10-08 account follows — every line of it still holds for every other push.

🔴 **The 2026-10-04 standing step was RETIRED on 2026-10-08** by the owner's performance-recovery plan.
Measured from 1,230 session transcripts: on 4-8 Oct sessions spent **6.5 session-hours a day** in
`remote-check` and **17.6 hours** in foreground loops polling its output, because one 7.7 GB box
served ~9 sessions one run at a time (lint alone took 182s cold), while the hosted PR CI it ran in
front of queues in 2-3 seconds and answers in ~3 minutes. The trade-off is stated plainly: the PR red
rate fell from 24% to 10.5% while the step stood, and some of that may come back as red PR runs —
which block nothing but their own merge, never `main`.

What replaces it:

- **Commit, push, open the PR.** Its `validate` + `checks` are the verdict. From 2026-10-08 a PR that
  touched a ROUTE or a BUILD-CONFIG file also built (`scripts/ci-build-risk.mjs`); since 2026-11-05 **a
  pull request never builds** (owner: "Yes, skip the PR build" — CI is one self-hosted machine, and
  Railway builds every merge and keeps the old version serving if that build fails). A build break is
  caught by `main`'s build, or earlier by `remote-check all`.
- **`remote-check` when an earlier answer is worth it — once, with `run_in_background: true`,** acting
  on the completion notification (confirmed to arrive in the Desktop app the same day). Exit 0 PASS,
  1 FAIL, 2-9 NO VERDICT; only `remote-check: PASS|FAIL — <sha9>` naming the sha you pushed counts, and
  a NO VERDICT is never a pass. `bash-guard.mjs` **C14** refuses a foreground poll loop,
  **C15** a foreground run of a check stage (`lockfile` passes), and **C16** a foreground sleep that waits
  on a background task's `tasks/<id>.output` file — the harness notifies when it ends (measured 8 Oct
  2026: ~1 session-hour and 50 session-minutes in 6 hours).
- **One result per sha, reused.** A run that ends in a printed PASS or FAIL records each stage in
  `<git-common-dir>/phx-remote-check/<sha>.json`. The push guard only READS it — it refuses a push
  solely when that record holds a typecheck FAIL for the exact commit, and starts nothing. A recorded
  `test` PASS for the exact sha is also what satisfies the 2026-10-12 rule above, so a re-push of the
  same commit never re-runs the suite.
- **A busy or unreachable box never bills by default:** with an open PR it reads that PR's run by sha;
  without one it ends NO VERDICT (exit 6). `--actions`/`--urgent` still dispatch on request.

The 2026-10-04 account follows, kept for its evidence.

`node scripts/remote-check.mjs test` runs the unit suite on the preview box against the **committed**
sha using the same `test:sharded` runner as CI, with its CPU/memory ceiling and coverage refusal.
This also applies to the test stage inside `remote-check.mjs all`. Nothing runs on the laptop and
the box run consumes no Actions minutes; actual time depends on available capacity. A push follows only a final
`remote-check: PASS — <sha>` for that exact sha. `all` (lint, typecheck, suite, build — ~7 min) replaces it when the
change adds a route, a file or a member of a closed union, because the suite runs with
`--experimental-strip-types` and cannot see a type error. A docs-only push is not exempt: the module
memory check and the AGENTS.md/CLAUDE.md size budgets run in the suite, and a docs-only PR has broken
`main` — and the first run of this very step, on the PR that introduced it, failed
`AGENTS.md long hooks cite their account in docs/` on an over-long rule line, which CI would have
spent a full round finding. A backgrounded run's notification reports the shell's exit status, so
read the output file's last line.

**Why.** The friction notes of the 2026-09-17..10-03 sessions (49 on disk, 42 with a written note) show
where red CI came from on Claude's own code: 8 sessions a pinned or source-guard test that went stale
or oversized (6) or a defect in the new test (2), 3 a type error. A typecheck hook would have seen
none of the eight. Each red push costs a second full CI run (~14 billable minutes, `ci-self-hosted-runner.md`).
This is **behavioral, not hook-enforced** — a guard that refused `git push` would also stop the
scheduled fold and every session when the box is unreachable. If the box does not answer, say so and
push; never wait on it.

### A rule-recomputing script runs from a tree on `origin/main`

A script that recomputes a business rule — the store-split net, the split half of the publication
drift — brings **its own copy of the rule** to the comparison, so the checkout it runs in is one of
its inputs. The primary checkout's local `main` is never fast-forwarded, which makes it the worst
tree on the machine for this and the easiest one to be sitting in.

Measured on 2026-10-09. Three store-split rulings merged between 19:16 and 19:29 Cairo and were live
on production at 19:39:58 (#5685's twelve warehouse stems, #5687's طاى جروب, #5689's `تامين`
government word). At 19:35 a session ran `backfill-attribution-store-split.ts --apply 2026-09` in
the primary, still at `077e838dd`, and wrote **423 net rows** computed by pre-merge code — Pedia 87
/ Anti Infective 47 / CNS 289, against the 53 and 309 that current code gives. The figure reached the
owner before it was caught. The same tree had already read `DRIFTED — 213 cells / 45,021.99 EGP`
minutes after a correct rebuild. Nothing downstream could have caught either: the split preserves
every line's unit total, so the units-based publication drift check reads clean by construction.

`scripts/lib/tree-is-current.ts` is the answer, called by `backfill-attribution-store-split.ts`,
`check-store-split-drift.ts` and `check-closing-publication-drift.ts` before they build a
production client.

- **It tests ancestry, not equality.** `origin/main` must be an ancestor of HEAD, so a feature
  branch carrying an unmerged rule change still runs — a guard that refused those would be switched
  off within a day.
- **It fetches `origin/main` first** (best effort, 20s): the local remote-tracking ref can itself be
  hours old, and a comparison against a stale ref is the same defect wearing a check.
- **A behind tree exits 69** (EX_UNAVAILABLE, distinct from the 64 an unknown flag answers with),
  naming both shas, how many commits are missing, `node scripts/new-session.mjs <task>` as the way
  out, and the stand-down.
- **It fails open only when git cannot answer at all** — no `origin/main` ref, no git — and says so
  loudly, so a clone without a remote stays usable.
- **`PHX_STALE_TREE_OK=1 <cmd>`** stands it down for one deliberate pre-merge run, printing that
  the numbers carry this tree's code rather than main's.

Pinned by `tests/store-split-stale-tree-guard.test.ts`, which builds a real bare remote and a clone
genuinely one commit behind it, and was proven by breaking it three ways — dropping the fetch,
allowing a behind tree, and unwiring the call from `check-store-split-drift.ts` — each of which
fired its own headline assertion.

### Waiting for the gate: allow-list `SUCCESS`, never deny-list the unfinished states

Measured 2026-10-02 on one pull request, three false verdicts in roughly ten minutes — every one in
the same direction, claiming the run had finished when it had not, and two of them relayed to the
owner as a reason to merge.

**The first shape.** A loop whose condition was "does any row say `pending`?" The window right after
a push has no check runs at all yet — longer when that push CANCELS the previous run before GitHub
creates the next, which is what happens when fixups land a minute apart. In that window
`gh pr checks` prints `no checks reported on the '<branch>' branch` and exits **non-zero**. An empty
list contains no row saying `pending`, so the condition was satisfied and the loop reported the pull
request settled. Two separate watchers did this inside the same minute, both naming a head whose
`ci.yml` run was still `in_progress`.

**The second shape, which is the instructive one.** The rewrite asked branch protection for the
required check names and required each to be *present and not `PENDING`*. It printed
`ALL REQUIRED GREEN` on a run that was still going, because `gh pr checks --json name,state` returns
`QUEUED` and `IN_PROGRESS` as well as `PENDING` — and a deny-list naming only `PENDING` treats the
other two as finished. Fixing the empty-list hole had not fixed the bug; it had only moved it, because
both versions enumerated the states that mean *wait*, and there was always one more.

**The third shape, found in `scripts/wait-pr.mjs` on 2026-10-20 (#6194, head `e580286fe`).** The
script allow-listed nothing at all on the NAMES: it filtered `gh pr checks` down to the required
names *that had a row*, then called the gate green when none of those rows was pending. The required
`checks` job only starts after `static` and the `unit` jobs finish, so for most of a run it has
**no row**, and the script printed `GREEN on e580286fe: validate=pass` and exited 0 with `static` still
running and `mergeStateStatus` BLOCKED — a session merging on that notification would have merged
unverified code. A required context that is not in the listing is an unfinished check, so
`requiredRows()` now gives every required name a row (`absent` when it has none), and green means
**every one of those rows is `pass`**; `skipping`, `cancel` and any bucket the script has not met also
keep it waiting. Pinned by case 10 of `tests/wait-pr.test.ts`.

**The fourth shape: the pull request is not open at all.** A CLOSED, unmerged PR keeps answering like an
open one — its branch still takes pushes, its `headRefOid` stays frozen at the sha it closed on, and
`gh pr checks` keeps listing that sha's finished runs. On 2026-10-04 `wait-pr.mjs 5305 --green` printed
`GREEN on 12f73de35: validate=pass checks=pass` for a roll-up that had closed unmerged twenty minutes
earlier; every line of it was true and none of it said the PR was dead. The script now reads `state`
with `mergedAt` on every poll (a roll-up can close the PR mid-wait) and ends a closed PR at **exit 5**,
`CLOSED without merging`, never grading its checks. A state it cannot read is not "closed" — it falls
through and keeps waiting. `--ship` was already safe: `verify-shipped.mjs` answers NOT MERGED for any
state but MERGED. A closed PR is not lost work either — a roll-up that carried its commits closes it —
so read whether `main` holds its files before acting. Pinned by case 11 of `tests/wait-pr.test.ts`.

**So the rule is about the shape, not the state names.** Read the required contexts live from
`branches/main/protection/required_status_checks` (never from a doc — see the paragraph above), and
treat the gate as green **only when every one of them is literally `SUCCESS`**. Absent, `QUEUED`,
`IN_PROGRESS`, `PENDING`, `NEUTRAL`, `SKIPPED` on a required context, and an unreadable or empty list
all mean keep waiting; `FAILURE` is red. A watcher built this way can only ever be wrong toward "not
finished yet", which costs a minute of waiting. The deny-list is wrong in the direction that hands
the owner a merge approval for a pull request nothing has verified.

Two practical notes. `gh pr checks` exits non-zero both when the list is empty **and** when any check
is failing, so a wrapper that treats a non-zero exit as an error will throw on the very result it was
watching for — capture the output and branch on the states, not on the exit code. And a check that
protection does not require (`mobile`, `full-e2e`) reading `skipping` is not a failure and not a
gate; only the required contexts decide.

## `AGENTS.md` — the full wording condensed out on 2026-10-08

AGENTS.md loads on every request and again after every compaction, so on 2026-10-08 these lines were shortened to their rule. Nothing was dropped: each block below is the wording as it stood, word for word, and the rule it carries is still in AGENTS.md. Search here for the evidence, the owner's words and the measurements behind a rule.

### §7 — What gates a change

`check:harden` and the `ask-before-validation` hook are retired at the owner's instruction. Do not
reintroduce them or invent a replacement — no "quick subset" of lint + typecheck before pushing, no
`pnpm run ci` as a pre-push ritual. 🔴 **No step stands in front of the push any more: commit, push,
open the PR, and its checks are the verdict** (owner, 2026-10-08, retiring the 2026-10-04 "remote-check
test before every push"). `node scripts/remote-check.mjs <check>` is optional and READS the PR's GitHub run since 2026-10-19 — once, with
`run_in_background: true`, acting on the notification, never a poll loop or a foreground run (bash-guard C14, C15) — and
`.claude/hooks/push-typecheck-guard.mjs` only reads a recorded verdict for the exact sha, refusing
solely on a recorded typecheck FAIL (`docs/testing.md`, "Before every push"). The two
**required** checks — `validate` (the build on a PR whose diff can change it, and on non-PR events the build and login smoke) and `checks` (the gate over the parallel `static` — the `check:*` contracts, audit, lint, `next typegen`, typecheck — and `unit`, **the unit suite**) — run on the PR head commit
and block the merge if either is red. (Until 2026-10-19 the contracts and the suite sat inside `validate` and `checks`; the history below describes that layout.) 🔴 **THE UNIT SUITE MOVED BACK INTO `validate` ON 2026-09-30, FOR
WALL CLOCK, AND IT IS STILL INSIDE A REQUIRED CHECK.** `checks` ran typecheck (111s) then the suite
(97s) in SERIES on one runner — 80% of a PR's ~260s wait — while `validate` sat on ~37s of work since
the build was gated off pull requests. Beside the typecheck instead of behind it, a PR is ~163s.
🔴 **It is NOT a job called `test`, and must not become one:** that is a retired check name, and a job
protection does not require reads on a PR exactly like one that gates (#3950). `lint`, `typecheck` and
`test` still do not exist as check names. A doc naming any of them as a job or a check name is stale —
but **a pinned test now belongs in `validate`, not `checks`**.

### §7 — Never take "pinned by a required check" on trust; the local typecheck deny

🔴 **NEVER TAKE "PINNED BY A REQUIRED CHECK" ON TRUST, AND NEVER COUNT TO A NUMBER A DOC GAVE YOU —
read the protection API.** Both halves cost real incidents: the 2026-09-17 split left `test` OUT of
protection until 09-18, so every locked-rule test went red without blocking a merge; and the
2026-09-27 rename left 19 places in this repo telling sessions to wait for six checks that can never
all report again. 🔴 **The 2026-09-29 drop was DELIBERATE, not rot** — `mobile` and `secret-scan`
left protection minutes before #4800 took them off the pull request, and the two HAD to move
together: **a required check whose job no longer reports leaves every PR on "Expected — waiting for
status" and nothing can ever merge.** So demoting a check and un-wiring its job are ONE change in
one window, never two — either half alone is a permanent block or the 2026-09-17 shape. Only this
doc lagged, and `node scripts/check-required-checks.mjs` is what catches that lag. `pnpm run ci` is
opt-in: run it **only when the owner names it**.

🔴 **A LOCAL TYPECHECK IS NOW DENIED MECHANICALLY — `bash-guard.mjs` C8, live 2026-09-25 — in every
spelling**, including `pnpm/npm/yarn run typecheck`, `npx`/`pnpm exec tsc --noEmit`,
`node …/typescript/bin/tsc`, `lib/tsc.js`, `.bin/tsc`, a quoted node path, and any script whose body
resolves to one. It had to become a hook because the rule above did not hold on its own: a reaped
typecheck prints **nothing** and exits non-zero, which a session cannot tell from a typo, so it tries
another spelling — **23 of 23 node jobs the memory watchdog killed in its surviving log window were a
typecheck**, six of them inside ten minutes. `PHX_TYPECHECK_OK=1 <cmd>` (`$env:PHX_TYPECHECK_OK=1;`
in PowerShell) stands it down for one command you will sit and watch. Pinned by
`tests/local-typecheck-guard.test.ts`.
