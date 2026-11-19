# Phoenix — system health scorecard

**Audit date:** 13 November 2026 · **Baseline:** `origin/main` at `10e3a1486a6d7422940c555ad0ef7d1c05f6a118` ·
read-only; nothing was changed.

**These scores are assessments, not measurements.** Each one is a judgement placed on a stated scale from
the evidence listed beside it. Two people reading the same evidence could differ by several points. Where
the evidence was not enough to judge, the dimension is marked **Not Fully Assessed** and no score is given.

> **19 November 2026.** The scores below are still the 13 November reading, with three changes. The
> continuation (`PHOENIX_AUDIT_CONTINUATION_2026-11-19.md`) added evidence for Security and Performance,
> recorded in sections 3.8 and 3.9. Its browser pass and role sweep on production (section 14 there) give
> **Mobile Experience a provisional 62, Low confidence** (section 3.6), and raise **Security's confidence
> to High** with its score unchanged (section 3.8). Production's own record of page times (section 15
> there) gives **Performance a provisional 52, Medium confidence** (section 3.9). The other dimensions
> were not re-scored.

## 1. The scorecard

| # | Dimension | Score | Confidence | One-line reading |
| --- | --- | --- | --- | --- |
| 1 | Overall Architecture | **62** / 100 | Medium | A sound domain-first layout whose own rules are not yet enforced |
| 2 | Module Structure | **60** / 100 | Medium | 157 modules with clear purposes; five shared records each have more than one home |
| 3 | Cross-Module Integration | **58** / 100 | Medium | The main flows work; the hand-offs between modules are best-effort |
| 4 | UI Consistency | **55** / 100 | Medium (code only) | The locked look is pinned by tests; the building blocks are rebuilt page by page |
| 5 | Navigation and Discoverability | **66** / 100 | High | No dead link in 366 destinations; duplicates, two portal lists and few breadcrumbs |
| 6 | Mobile Experience | **62** / 100 (provisional, 19 Nov) | Low | The 12 riskiest admin pages fit at 375 pixels; the rep portal and Phoenix CRM were not laid out |
| 7 | Database Integrity | **52** / 100 | High | Row-level security is nearly everywhere; keys are mostly unprotected and recovery is thin |
| 8 | Security and Authorization | **68** / 100 | High (Medium at the audit) | The server-side boundary held in every route opened and every seat viewed; logging, tokens and two open doors need work |
| 9 | Performance | **52** / 100 (provisional, 19 Nov) | Medium | Taps inside the app are fast; more than half of the portal's full page loads miss the usual lines, and one in ten waits 8 to 11 seconds |
| 10 | Reliability | **57** / 100 | Medium | A retrying outbox and job heartbeats exist; several money and approval paths bypass them |
| 11 | Maintainability | **48** / 100 | High | 28 files of 3,000 lines or more, many private copies of shared helpers |
| 12 | Testing Coverage | **50** / 100 | Medium | A large suite and a firm gate; most tests check the wording of the code, not its behaviour |
| 13 | Operational Readiness | **60** / 100 | Medium | A release gate, a health endpoint and drain monitoring; no point-in-time recovery |
| 14 | Scalability | **55** / 100 | Low | Runs well as one instance; several parts assume there will only ever be one |

**Across the twelve scored dimensions the mean is 58.** That number is a summary of twelve judgements and
should be read as "working, with confirmed structural weaknesses", not as a grade. (19 November: with
Mobile Experience's provisional 62 and Performance's provisional 52, all fourteen are scored; the mean is
57.5, which rounds to 58.)

**No Critical finding was recorded.** Of 211 findings, 20 are High, 107 Medium and 84 Low; 150 are
verified, 46 likely and 15 unverified (on 19 November: 215 findings, 165 verified, 45 likely, 2 unverified,
3 refuted). Three were raised to the top priority because of what they touch:
the held-salary record (F-PAY-002), database recovery (F-DB-011) and a leaver's mail passwords (F-COM-003).

## 2. Scoring methodology

Each dimension is placed in one of five bands and then positioned inside the band.

| Band | Score | What it means |
| --- | --- | --- |
| Strong | 85 to 100 | Meets its own stated standard; nothing confirmed above Low |
| Sound | 70 to 84 | Works and is controlled; confirmed weaknesses are bounded and known |
| Working, with structural weaknesses | 55 to 69 | Does its job today; confirmed weaknesses would cost more as the system grows |
| Significant gaps | 40 to 54 | Confirmed gaps that affect correctness, safety or the cost of every change |
| Failing | 0 to 39 | Does not do its job |

The position inside a band is set by three things, in this order:

1. **Positive evidence** — what was read and found to be in place (a test that pins a rule, a control that
   held in every case opened).
2. **Confirmed findings** — their number and severity in the dimension. Verified findings count in full,
   likely findings count for less, unverified findings do not move a score.
3. **Coverage** — how much of the dimension could be inspected. Thin coverage lowers confidence, not the
   score; where coverage was too thin to judge at all, the dimension is Not Fully Assessed.

**Confidence** is High where the evidence was counted from the code or read from the production catalogue;
Medium where it rests on sampling; Low where it rests on reasoning from the design.

**What the scores do not include.** No page was opened in a browser, no load was applied, no response time
was measured, and line-level test coverage was not computed. 108 of 157 modules are marked Partial in the
inventory: read in code, not exercised.

## 3. Dimension records

### 3.1 Overall Architecture — 62

- **Current assessment.** The system has one clear idea — business rules live in a domain folder and
  screens call them — and most of the code follows it. The idea is stated but not enforced, so it has
  leaked at the edges.
- **Supporting evidence.** 149 domain folders and files under `src/lib/`; 1,256 route handlers; one
  permission matrix of 19 roles by 70 resources. Against that: 34 files under `app/` open the database
  themselves at 39 sites (F-ENG-003); 15 domain files import from the component layer (F-ENG-002); 28 files
  are 3,000 lines or longer (F-ENG-001); a workflow registry governs nine state machines while five more
  live only in code (F-NAV-013).
- **Confidence.** Medium — the counts are exact; the judgement of their weight is not.
- **Main weaknesses.** No test enforces the layering; very large files in money and approval paths;
  superseded layers still present (DR-01 to DR-11).
- **Target.** 72 after waves 1 and 2 (boundary rules as tests); 82 after wave 5 (files split, one registry).
  Recommendations REC-001 to REC-006.

### 3.2 Module Structure — 60

- **Current assessment.** Modules are recognisable and their purposes are clear. Five shared records each
  have more than one home, which is where screens start to disagree.
- **Supporting evidence.** 157 modules in 10 business clusters (`PHOENIX_SYSTEM_INVENTORY.md`). Two plan
  stores read by eight or more modules (F-CRM-008); three sales import entry points (F-SAL-003); the
  customer master spread over five folders with nine name-matching functions (F-SAL-010); probation on two
  data models joined by a mirror (F-HR-005); at least six comment stores (F-COM-011); leave read directly by
  about forty files (F-HR-007).
- **Confidence.** Medium.
- **Main weaknesses.** Duplicate stores; no owner folder per shared record.
- **Target.** 70 after wave 3; 80 after wave 5. Recommendations REC-003, REC-007 to REC-011.

### 3.3 Cross-Module Integration — 58

- **Current assessment.** The ten main business workflows were traced end to end and each completes
  (`PHOENIX_MODULE_DEPENDENCY_MAP.md`, section 10). The steps that pass work from one module to the next
  are mostly separate writes with nothing that notices when one is missed.
- **Supporting evidence.** Hiring is a chain of independent writes with no reconciler (F-HR-002, F-RCT-008);
  a resignation is marked completed before the employee is changed (F-HR-003); an expense approved after
  its month was published is picked up by no later run (F-PAY-011 (likely)); five sales readers compute their own
  figures beside the closing, with no scheduled check among 50 scheduled routes (F-SAL-001 (verified 19 Nov)); publishing a
  closing does not refresh two dashboards (F-SAL-009 (likely)).
- **Confidence.** Medium — flows were read from code, not run.
- **Main weaknesses.** Best-effort hand-offs; no reconciliation report; the sales-truth rule is not proven
  month by month.
- **Target.** 72 after wave 3; 82 after wave 5. Recommendations REC-027 to REC-031, REC-065, REC-076.

### 3.4 UI Consistency — 55

- **Current assessment.** The look is locked and the locks are real: the square-edge, fits-the-screen and
  one-form rules are pinned by tests (F-UXS-018). Underneath, each page builds its own dialogs, tables and
  empty states.
- **Supporting evidence.** No shared dialog: 45 files declare a dialog role, 22 use the shared hook
  (F-UXS-001). 58 uses of the browser's own confirm box, three in the payroll dashboard (F-UXS-002). 157
  files draw a raw table (F-UXS-003). 14 of 516 pages set a title (F-UXS-007). 11 error boundaries for 516
  pages and no not-found page (F-ENG-009, F-UXS-008).
- **Confidence.** Medium for the code counts. The rendered result was not seen: no page was opened.
- **Main weaknesses.** Missing shared primitives; accessibility wiring thin; destructive actions confirmed
  by a browser box.
- **Target.** 68 after the dialog and confirm work; 82 after wave 4. Recommendations REC-019 to REC-026.

### 3.5 Navigation and Discoverability — 66

- **Current assessment.** Everything listed can be reached and nothing listed is broken. The structure is
  larger than it needs to be and is declared in more than one place.
- **Supporting evidence.** 366 distinct destinations, none dead. The admin rail holds 66 sections and 251
  rows in 12 drawers; the portal sidebar is built from one list (16 sections, 91 rows) while the
  configuration holds another (11 sections, 87 rows) (F-NAV-001). About 19 destinations are listed twice
  (F-NAV-005). 152 pages have no navigation row; 11 appear orphaned (F-NAV-008). Breadcrumbs exist only in
  the portal (F-NAV-020). The drawer layer contradicts four of the owner's eleven rulings in places
  (F-NAV-004).
- **Confidence.** High — the navigation was read in full and counted.
- **Main weaknesses.** Two sources for the portal menu; duplicates; no test that a page has a row.
- **Target.** 78 after one catalogue; 88 after the sixteen areas and breadcrumbs. Recommendations REC-012 to
  REC-018; `PHOENIX_PROPOSED_STRUCTURE.md`.

### 3.6 Mobile Experience — Not Fully Assessed at the audit; provisional 62 on 19 November

- **Why no score.** This dimension is about what a person sees and can do on a phone. No page was opened in
  a browser during the audit — the local interface gave no answer on three attempts — so nothing was
  measured at phone width. A score would be a guess. The assessment covers the web application in a phone
  browser only.
- **What the code shows.** Two card helpers for phone width are used in 75 and 47 files. 35 pages show no
  table or phone treatment in the code graph (F-UXS-016 (unverified)). The offline visit queue has no
  service worker, a two-hour cap and no queue for managers or place validations (F-CRM-005 (likely)). Two
  very large forms are filled on phones (F-MKT-015 (likely)).
- **What is needed to score it.** A browser pass of every listed page at 375 pixels wide, per role, with
  the measured scroll width recorded.
- **Target.** Every page measured, with scroll width equal to the viewport. Recommendations REC-070 to
  REC-073.
- **19 November 2026 — provisional score 62, Low confidence.** Twelve of the 27 pages the code graph
  feared for were opened in production at 375 and 1440 pixels (continuation, section 14). All twelve fit:
  no sideways page scroll, `main` exactly the window's width, nothing in the content scrolling sideways.
  The one sideways scroll is 4 pixels inside the admin menu drawer on two pages. Corners draw square as
  rendered. So the riskiest pages by the code's own reading are sound, and the fits-the-screen ratchets
  hold where they were checked. What keeps the score at 62 and the confidence Low: the pages a rep uses on
  a phone every day — the portal and Phoenix CRM — were not laid out at 375 pixels; the offline visit queue
  has no service worker, a two-hour cap and no queue for managers (F-CRM-005 (likely)); two very large
  forms are filled on phones (F-MKT-015 (likely)); and touch targets, contrast and focus order were not
  read. The score firms up when the portal and CRM pages are measured as a rep.
- **19 November 2026 — phone page times** (continuation, section 15). On the portal a phone's median full
  load looks ready in 3.3 seconds, against 3.1 on a larger device, and a tap takes 0.18 seconds. The score
  is unchanged: these times measure speed, not layout.

### 3.7 Database Integrity — 52

- **Current assessment.** Access to tables is well guarded. The data's own consistency is protected by the
  application rather than by the database, and the route back from a mistake is short.
- **Supporting evidence.** Read from the production catalogue, read-only: 559 tables, 570 functions,
  3,833 MB. 564 columns named for the employee id in 330 tables; 81 carry a foreign key (F-DB-001). 228
  tables have no foreign key in either direction. No point-in-time recovery; seven daily backups and an
  hourly snapshot job for a named set of tables (F-DB-011). 156 snapshot schemas holding 755 tables, the
  oldest reaching 90 days on 24 November 2026 (F-DB-002). The migration ledger holds 1,549 rows against
  1,194 files (F-DB-010). Three tables without row-level security (F-DB-008).
- **Confidence.** High.
- **Main weaknesses.** Unprotected keys; multi-step money changes that are not atomic; no change history
  for the employee record or deduction decisions; recovery.
- **Target.** 65 after wave 1 (recovery, history, atomic money changes); 80 after foreign keys on the money,
  leave and attendance tables. Recommendations REC-036 to REC-041.

### 3.8 Security and Authorization — 68

- **Current assessment.** The boundary that matters — the server-side check before a change — was present
  in every mutating route that was opened. The weaknesses are around it: what is logged, how link tokens
  are stored, and two doors that are open wider than intended.
- **Supporting evidence.** 833 mutating routes; no route was found without a server-side check. 199 of
  them make the check inside the service, not the route file; 14 of those services were opened, plus a
  sample of 74 routes (F-PLT-002, F-PLT-003). Gaps: the safety-report submit route checks sign-in only
  (F-MKT-001) and reads are not logged (F-MKT-002); any signed-in account can message any employee
  (F-COM-004); payroll bank-file downloads write no audit row (F-PAY-001); share-link tokens are stored in
  clear (F-MKT-012 (likely), F-SAL-006 (likely)); the step that removes a leaver's mail passwords cannot run (F-COM-003). No
  confirmed case of a role reading data it is not meant to read (`PHOENIX_ROLE_ACCESS_MATRIX.md`, section 6).
- **Confidence.** Medium — the conclusion rests on a sample; 185 delegating services were not opened, and
  live permission overrides are database rows that were not read.
- **Main weaknesses.** Traceability of sensitive reads and downloads; token storage; checks placed where
  they cannot be reviewed.
- **Target.** 78 after wave 1; 88 after the route wrapper and the guard-order test. Recommendations REC-051
  to REC-059, REC-063, REC-080.
- **19 November 2026.** The sample limit is gone: all 352 mutating route files with no permission call in
  the file were traced to their first write, and none is unguarded or checks after the write (242 check a
  permission or role, 24 are limited to the caller's own record, 82 verify a secret, 4 check something
  other than the registry declares). The live overrides, locks and grants were read and widen no role.
  Five of the gaps named above are fixed on `main`: F-MKT-001, F-MKT-002, F-COM-004, F-PAY-001 and
  F-COM-003. One new gap: the Early Birds decision checks district scope, not the approve permission
  (F-CRM-016, Medium), and the access registry is not applied at run time (F-PLT-013, Low). Token storage
  (F-MKT-012, F-SAL-006) is unchanged. This evidence supports a higher score and High confidence at the
  next re-score.
- **19 November 2026 — the role sweep, on production.** Eight seats were viewed read-only through the Super
  Admin's View as seat: CEO, Finance Manager, HR Operations, HR Administration, HR Resourcing, SFE Manager,
  one Medical Rep and one District Manager (continuation, section 14.2). No seat opened a page outside its
  role; the View as seat page refused every seat; the two portal seats were turned away from all nine
  admin pages before the page was built. Refused office seats land in one of five places, two of them the
  wrong shell — a navigation defect, not an access one (F-NAV-003). With the sample limit gone and the
  boundary seen holding live, **confidence rises to High.** The score stays at 68: by section 5, it moves
  when the fixed gaps are verified in production, and the refusal of a change was not tested live.

### 3.9 Performance — Not Fully Assessed at the audit; provisional 52 on 19 November

- **Why no score.** No page load, response time or bundle size was measured. Only the database side was
  observed.
- **What the database shows.** Since 1 November 2026: 18,309 full scans reading 1.89 billion rows on the
  visits table; 46,429 full scans on the customers table; 11,972 and 14,031 on two sales tables (F-DB-003).
  404 unused indexes and 12 duplicates (F-DB-005). Paths that make up to 2,000 calls in sequence (F-SAL-004).
  A recording upload that holds up to 256 MB in memory twice (F-COM-006 (likely)).
- **What the code suggests.** Nearly every component is rendered in the browser (F-ENG-008 (likely)).
- **What is needed to score it.** Response times for the twenty most-used pages per role, bundle sizes per
  route, and the slow-query log for a full working week.
- **Target.** Full-scan counters on the four tables down by 90%; a measured budget per page. Recommendations
  REC-042 to REC-046.
- **19 November 2026 — the database side, measured.** Since 1 November: 22.2 hours of database time, a
  99.46% table cache hit rate, 29 of 200 connections in use, and no statement above 3.81% of database
  time. The full-table reads have not fallen: in the six days since the audit the four hot tables were read
  in full for another 2.7 billion rows, 1.67 billion of them on CRM visits (F-DB-003). The sales-versus-
  target pile-up caused 504s on 18 November and is now capped (F-SAL-011). On the database side alone the
  reading would be **64, Low confidence**. It is not a score for the dimension and is not counted in the
  mean, because pages and response times were still not measured.
- **19 November 2026 — a few page times, read in passing during the browser pass** (continuation, section
  14.4; not a measurement set). Finance Command Center's complete HTML: 1.85 seconds. The rep portal
  overview fetched on its own: 2.3 seconds for a Medical Rep, 5.5 seconds for a District Manager. Built
  nine times at once: 17.4 seconds each for the rep and past 28 seconds for the District Manager — the
  overview's server work does not overlap well, which points at the same heavy reads as F-DB-003. Still
  no score.
- **19 November 2026 — provisional score 52, Medium confidence.** Production keeps an hourly record of how
  long each page takes for the people using it, with no names (continuation, section 15). Over 14 days it
  holds 8,597 full page loads and 4,090 taps inside the app. Taps are fast: 0.12 to 0.32 seconds at the
  median on every busy page. Full loads are not. On the portal the median wait for the server's first byte
  is 1.7 to 2.0 seconds against a usual line of 0.8, and the median time for the page to look ready is 3.1
  to 3.3 seconds against 2.5, so more than half of loads miss both. One load in ten waits 8 to 9 seconds
  for the page, and 10.7 on the portal overview (F-PLT-014). Phones are barely slower than larger devices,
  so most of the wait is the server's work for each page: the full-table reads above. What holds the score
  at the top of its band: fast taps, a database with headroom, and 237 KB of compressed script on the
  sign-in page. The confidence is Medium, not High: the record covers 360 of the 533 pages, the office
  sections and the deeper portal pages are never timed (F-PLT-015), and the script size of each signed-in
  page was not measured.

### 3.10 Reliability — 57

- **Current assessment.** The machinery for reliable delivery exists — an outbox that retries, a drain
  monitor, heartbeats on scheduled jobs. Some of the most important paths do not use it.
- **Supporting evidence.** Held-salary balances are rebuilt from a log row whose write may fail silently,
  and the reader returns empty on a failed read (F-PAY-002). Approval emails for leave, offers and CEO
  approvals are sent outside the outbox (F-COM-001 (likely)). One daily request runs more than 22 jobs (F-COM-008 (likely)).
  48 of 50 scheduled routes record a heartbeat (F-PLT-005). A dispute decision is five or six separate
  writes (F-PAY-005). 4 of 52 files calling outside services set no time limit (F-ENG-019).
- **Confidence.** Medium — failure paths were read, not provoked.
- **Main weaknesses.** Silent failure in a money record; direct sends; non-atomic changes; long job chains.
- **Target.** 72 after waves 1 and 2; 84 after wave 3. Recommendations REC-038, REC-047 to REC-050.

### 3.11 Maintainability — 48

- **Current assessment.** The system can be changed, and is changed many times a day, but each change
  costs more than it should because of file size and repeated helpers.
- **Supporting evidence.** 28 files of 3,000 lines or more; the largest services are 10,785 and 9,200 lines
  (F-ENG-001). The employee-id normaliser exists in at least sixteen private copies and the working-day
  rule in at least six (F-HR-009, F-HR-008). Three money rounding conventions (F-PAY-006 (likely)). 178 uses of the
  untyped escape and 89 suppressed hook warnings (F-ENG-006, F-ENG-007). Validation is hand-written while
  the schema library is unused (F-ENG-004). 232 documents organised by incident; 299 scripts with no index
  (F-ENG-018, F-ENG-017).
- **Confidence.** High — these are counts.
- **Main weaknesses.** File size; duplicated rules; documentation that explains history rather than the
  system.
- **Target.** 58 after shared helpers and schemas; 72 after the file splits. Recommendations REC-004,
  REC-060 to REC-064, REC-086.

### 3.12 Testing Coverage — 50

- **Current assessment.** There is a large suite and a firm gate: nothing reaches production without the
  required checks. What most tests check is the text of the code.
- **Supporting evidence.** 2,853 test files. 2,081 read source text; 535 import no application code
  (F-ENG-010 (likely)). Eleven domain folders are named by no test (F-ENG-011 (likely)). 23 browser specs. The runner is
  serial (F-ENG-012). The route test proves a guard is written in a file, not that it runs before the first
  write (F-PLT-002).
- **Confidence.** Medium — the counts are exact; line-level coverage was not computed, and the effect of
  text-reading tests is judged, not measured.
- **Main weaknesses.** Behaviour of money and access paths is thinly tested; refactoring is blocked by
  tests that pin wording.
- **Target.** 65 after behaviour tests on the money and access paths; 78 after the guard harness and a
  per-role browser smoke. Recommendations REC-078 to REC-082.

### 3.13 Operational Readiness — 60

- **Current assessment.** Releases are controlled and the running system reports its own state. Recovery
  from a data mistake, and noticing a release that did not happen, are the weak points.
- **Supporting evidence.** A release gate holds a new version until its checks have passed; a health
  endpoint reports the serving revision; the outbox reports drain health. Against that: no point-in-time
  recovery (F-DB-011); a build that fails after its checks pass leaves the old version serving with no
  alert (F-ENG-014); the repository cannot rebuild the schema (F-DB-010); the mailbox work drives a
  vendor's console pages from inside the web container (F-COM-019, F-COM-020).
- **Confidence.** Medium — the hosting dashboard and the scheduler's dashboard were not opened.
- **Main weaknesses.** Recovery; silent non-deploy; hand-offs with no morning report.
- **Target.** 72 after the recovery decision and a rehearsed restore; 82 after the reconciliation report
  and the alerts. Recommendations REC-036, REC-041, REC-076, REC-082.

### 3.14 Scalability — 55

- **Current assessment.** The system serves its company well as a single running instance. Several parts
  would misbehave with two, and the largest tables only grow.
- **Supporting evidence.** The sender's overlap guard, two rate limiters, the employee directory cache and
  the permission cache live in one process (F-COM-012, F-PLT-012, F-PLT-004). 201 notice types and 111
  policy keys with no registry (F-COM-002). The attendance feed depends on one machine and one shared token
  (F-HR-022 (verified 19 Nov)). Visits, punches and import rows are never archived.
- **Confidence.** Low — no load was applied and growth was not measured over time.
- **Main weaknesses.** Per-process state; no archive rule; one-machine dependencies.
- **Target.** 65 after shared state and the notice registry; 78 after an archive rule based on a quarter of
  growth figures. Recommendations REC-083 to REC-087.

## 4. Targets at a glance

| Dimension | Today | After waves 1 and 2 | After wave 5 |
| --- | --- | --- | --- |
| Overall Architecture | 62 | 72 | 82 |
| Module Structure | 60 | 62 | 80 |
| Cross-Module Integration | 58 | 62 | 82 |
| UI Consistency | 55 | 58 | 82 |
| Navigation and Discoverability | 66 | 66 | 88 |
| Mobile Experience | 62 (provisional, 19 Nov) | Measured | Every page fits at 375 pixels |
| Database Integrity | 52 | 65 | 80 |
| Security and Authorization | 68 | 80 | 88 |
| Performance | 52 (provisional, 19 Nov) | A budget set for every page | Budgets met |
| Reliability | 57 | 72 | 84 |
| Maintainability | 48 | 55 | 72 |
| Testing Coverage | 50 | 65 | 78 |
| Operational Readiness | 60 | 72 | 82 |
| Scalability | 55 | 60 | 78 |

The targets are what the recommendations would support if carried out and verified; they are aims, not
forecasts. The waves are defined in `PHOENIX_FOLLOW_UP_SESSIONS.md`.

## 5. How to re-score

Re-run the counts named in each record's evidence line, read the production catalogue again, and complete
the two missing passes — a browser pass at desktop and phone width per role, and a week of response-time
and slow-query figures. A dimension moves up a band only when its High findings are closed and verified in
production, not when the change is merged.
